// Every live source, normalized to one item shape:
// { id, kind, severity (3 high, 2 medium, 1 info), title, detail, lat?, lon?, updated?, source, url? }
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { kmBetween } from './geo.mjs';

export const SEATTLE = [47.6062, -122.3321];
const HEADERS = { 'User-Agent': 'headsup-seattle-demo/0.1' };

export async function getJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...HEADERS, ...options.headers },
    signal: AbortSignal.timeout(options.timeout ?? 9000),
  });
  if (!response.ok) throw new Error(`${new URL(url).hostname} answered ${response.status}`);
  return response.json();
}

const clean = text => String(text ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

async function roads() {
  const query = new URLSearchParams({
    where: '1=1', geometry: '-122.55,47.30,-122.00,47.85', geometryType: 'esriGeometryEnvelope',
    inSR: '4326', outSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: '*',
    orderByFields: 'LastModifiedDate DESC', f: 'json',
  });
  const data = await getJson(`https://data.wsdot.wa.gov/arcgis/rest/services/TravelInformation/TravelInfoRoadAlerts/MapServer/0/query?${query}`);
  if (data.error) throw new Error('WSDOT rejected the query');
  return data.features.map(({ attributes: a, geometry: g }) => ({
    id: `hwy-${a.OBJECTID}`,
    kind: 'road',
    severity: a.RoadClosedFlag === '1' || a.RoadClosedFlag === 1 ? 3 : a.EventPriorityID <= 2 ? 3 : 2,
    title: `${a.Road} ${a.RoadDirection ?? ''} ${a.EventCategoryDescription ?? ''}`.replace(/\s+/g, ' ').trim(),
    detail: clean(a.HeadlineMessage),
    lat: g?.y,
    lon: g?.x,
    updated: new Date(a.LastModifiedDate).toISOString(),
    source: 'WSDOT',
    url: 'https://wsdot.com/travel/real-time/map/',
  }));
}

async function cityStreets() {
  const data = await getJson('https://web.seattle.gov/Travelers/api/Map/Data?zoomId=13&type=1');
  const now = Date.now();
  return data.Features.flatMap(feature => feature.Incidents
    .filter(i => !(Date.parse(i.StartDateTime) > now) && !(Date.parse(i.EndDateTime) < now))
    .map(i => ({
      id: `city-${i.Id}`,
      kind: 'road',
      severity: /closed/i.test(i.Description) ? 2 : 1,
      title: clean(`${i.Type}: ${i.StartLocationDescription ?? ''}`),
      detail: clean(i.Description),
      lat: feature.PointCoordinate[0],
      lon: feature.PointCoordinate[1],
      source: 'Seattle DOT',
      url: 'https://web.seattle.gov/travelers/',
    })));
}

async function collisions() {
  // Only road collisions. Medical and home calls are private and irrelevant to travel.
  const since = new Date(Date.now() - 3 * 3600_000).toLocaleString('sv-SE', { timeZone: 'America/Los_Angeles' }).replace(' ', 'T');
  const query = new URLSearchParams({
    $where: `datetime > '${since}' AND starts_with(type, 'MVI')`, $order: 'datetime DESC', $limit: '25',
  });
  const data = await getJson(`https://data.seattle.gov/resource/kzjm-xkqj.json?${query}`);
  return data.map(c => ({
    id: `crash-${c.incident_number}`,
    kind: 'incident',
    severity: /freeway/i.test(c.type) ? 3 : 2,
    title: /freeway/i.test(c.type) ? 'Freeway collision' : 'Vehicle collision',
    detail: `${c.address}, reported ${c.datetime.slice(11, 16)}`,
    lat: Number(c.latitude),
    lon: Number(c.longitude),
    source: 'Seattle Fire 911',
    url: 'https://web.seattle.gov/sfd/realtime911/',
  }));
}

async function transit() {
  const data = await getJson('https://s3.amazonaws.com/kcm-alerts-realtime-prod/alerts_enhanced.json');
  const now = Date.now() / 1000;
  return data.entity
    .filter(({ alert }) => (alert.active_period ?? []).some(p => (p.start ?? 0) <= now && (p.end ?? Infinity) >= now))
    .map(({ id, alert }) => ({
      id: `bus-${id}`,
      kind: 'transit',
      severity: alert.severity_level === 'SEVERE' ? 3 : alert.severity_level === 'WARNING' ? 2 : 1,
      title: clean(alert.short_header_text?.translation?.[0]?.text ?? alert.header_text?.translation?.[0]?.text).slice(0, 110),
      detail: clean(alert.header_text?.translation?.[0]?.text),
      updated: alert.last_modified_timestamp ? new Date(alert.last_modified_timestamp * 1000).toISOString() : undefined,
      source: 'King County Metro',
      url: 'https://kingcounty.gov/en/dept/metro/travel-options/bus/service-advisories',
    }))
    .sort((a, b) => b.severity - a.severity || String(b.updated).localeCompare(String(a.updated)))
    .slice(0, 30);
}

async function weather() {
  const [lat, lon] = SEATTLE;
  const point = await getJson(`https://api.weather.gov/points/${lat},${lon}`);
  const [hourly, alerts] = await Promise.all([
    getJson(point.properties.forecastHourly),
    getJson(`https://api.weather.gov/alerts/active?point=${lat},${lon}`),
  ]);
  const hours = hourly.properties.periods.slice(0, 12).map(p => ({
    id: `wx-${p.number}`,
    kind: 'weather',
    severity: (p.probabilityOfPrecipitation?.value ?? 0) >= 60 || p.temperature <= 34 ? 2 : 1,
    title: `${p.temperature}°${p.temperatureUnit} ${p.shortForecast}`,
    detail: `${p.probabilityOfPrecipitation?.value ?? 0}% chance of rain, wind ${p.windSpeed} ${p.windDirection}`,
    updated: p.startTime,
    ends: p.endTime,
    source: 'National Weather Service',
    url: 'https://www.weather.gov/sew/',
  }));
  const warnings = alerts.features.map((f, i) => ({
    id: `wxalert-${i}`,
    kind: 'weather',
    severity: /Severe|Extreme/.test(f.properties.severity) ? 3 : 2,
    title: f.properties.event,
    detail: clean(f.properties.headline),
    updated: f.properties.sent,
    source: 'National Weather Service',
    url: 'https://www.weather.gov/sew/',
  }));
  return [...warnings, ...hours];
}

function tavilyKey() {
  if (process.env.TAVILY_API_KEY) return process.env.TAVILY_API_KEY;
  return JSON.parse(readFileSync(join(homedir(), '.tavily', 'config.json'), 'utf8')).api_key;
}

export async function webSearch(query, prefix, kind, extra = {}) {
  const data = await getJson('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tavilyKey()}` },
    body: JSON.stringify({ query, max_results: 6, ...extra }),
    timeout: 15_000,
  });
  // Search returns other places too ("Washington" the city, not the state). Keep pages that name Seattle.
  return data.results.filter(r => /seattle/i.test(`${r.title} ${r.content}`)).map((r, i) => ({
    id: `${prefix}-${i + 1}`,
    kind,
    severity: 1,
    title: clean(r.title).slice(0, 110),
    detail: clean(r.content).replace(/[#*|]+/g, ' ').slice(0, 320),
    source: new URL(r.url).hostname.replace(/^www\./, ''),
    url: r.url,
  }));
}

const today = () => new Date().toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'long', day: 'numeric', year: 'numeric' });
const events = () => webSearch(`Seattle events today ${today()}`, 'event', 'event');
// Old closure articles read as live ones, so only take the past week.
const parkingNews = () => webSearch(`Seattle parking restrictions street closures today ${today()}`, 'park', 'parking', { time_range: 'week' });

let garageCache;
export async function garagesNear(point, count = 5) {
  garageCache ??= getJson(`https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Public_Garages_and_Parking_Lots/FeatureServer/1/query?${new URLSearchParams({ where: '1=1', outFields: 'OBJECTID,FAC_NAME,DEA_FACILITY_ADDRESS,DEA_STALLS', outSR: '4326', f: 'json', resultRecordCount: '2000' })}`)
    .catch(error => { garageCache = undefined; throw error; });
  const data = await garageCache;
  return data.features
    .filter(f => f.geometry && f.attributes.FAC_NAME && f.attributes.DEA_FACILITY_ADDRESS && Number(f.attributes.DEA_STALLS) >= 40)
    .map(({ attributes: a, geometry: g }) => ({
      id: `lot-${a.OBJECTID}`,
      kind: 'parking',
      severity: 1,
      title: a.FAC_NAME.replace(/\s+/g, ' ').trim(),
      detail: `${a.DEA_STALLS} stalls, ${a.DEA_FACILITY_ADDRESS.split(',')[0]}`,
      lat: g.y,
      lon: g.x,
      km: kmBetween(point, [g.y, g.x]),
      source: 'Seattle licensed lots',
    }))
    .sort((a, b) => a.km - b.km)
    .slice(0, count);
}

// name, loader, seconds to cache
const SOURCES = [
  ['Highways', roads, 60],
  ['City streets', cityStreets, 60],
  ['Collisions', collisions, 60],
  ['Buses', transit, 60],
  ['Weather', weather, 300],
  ['Events', events, 900],
  ['Parking news', parkingNews, 900],
];

const cache = new Map();

function load([name, loader, seconds]) {
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < seconds * 1000) return hit.promise;
  const at = Date.now();
  const promise = loader().then(
    items => ({ name, ok: true, fetchedAt: new Date().toISOString(), items }),
    error => {
      cache.delete(name);
      console.error(`${name} failed: ${error.message}`);
      return { name, ok: false, fetchedAt: new Date().toISOString(), items: [] };
    },
  );
  cache.set(name, { at, promise });
  return promise;
}

/** One failed source never takes down the others; it is reported as not ok. */
export async function liveFeed() {
  const results = await Promise.all(SOURCES.map(load));
  return {
    sources: results.map(({ name, ok, fetchedAt, items }) => ({ name, ok, fetchedAt, count: items.length })),
    items: results.flatMap(r => r.items),
  };
}
