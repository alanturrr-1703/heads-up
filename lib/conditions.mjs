// What it will be like at the place, at the time: weather, air quality, daylight.
import { getJson } from './feeds.mjs';

const zone = 'America/Los_Angeles';
const localHour = date => date.toLocaleString('sv-SE', { timeZone: zone }).replace(' ', 'T').slice(0, 13);
// Open-Meteo returns Seattle wall-clock strings, so format them without going through Date.
const clockText = local => {
  const [h, m] = local.slice(11, 16).split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

const airWord = aqi => (aqi <= 50 ? 'good' : aqi <= 100 ? 'moderate' : aqi <= 150 ? 'unhealthy if sensitive' : 'unhealthy');

async function weather([lat, lon], when) {
  const point = await getJson(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`);
  const hourly = await getJson(point.properties.forecastHourly);
  const p = hourly.properties.periods.find(h => Date.parse(h.startTime) <= when && Date.parse(h.endTime) > when);
  if (!p) return undefined;
  const rain = p.probabilityOfPrecipitation?.value ?? 0;
  return {
    kind: 'weather', severity: rain >= 60 || p.temperature <= 34 ? 2 : 1,
    title: `${p.temperature}°${p.temperatureUnit}, ${p.shortForecast}`,
    detail: `${rain}% chance of rain, wind ${p.windSpeed} ${p.windDirection}`,
    source: 'National Weather Service', url: 'https://www.weather.gov/sew/',
  };
}

async function air([lat, lon], when) {
  const data = await getJson(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&hourly=us_aqi&timezone=${zone}&forecast_days=3`);
  const i = data.hourly.time.findIndex(t => t.startsWith(localHour(when)));
  const aqi = data.hourly.us_aqi[i];
  if (i < 0 || aqi == null) return undefined;
  return { kind: 'air', severity: aqi > 100 ? 2 : 1, title: `Air quality ${aqi}, ${airWord(aqi)}`, detail: 'US air quality index forecast', source: 'Open-Meteo', url: 'https://open-meteo.com/' };
}

async function daylight([lat, lon], when) {
  const data = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=sunrise,sunset&timezone=${zone}&forecast_days=3`);
  const i = data.daily.time.indexOf(localHour(when).slice(0, 10));
  if (i < 0) return undefined;
  const at = when.toLocaleString('sv-SE', { timeZone: zone }).replace(' ', 'T').slice(0, 16);
  const dark = at < data.daily.sunrise[i] || at >= data.daily.sunset[i];
  return {
    kind: 'daylight', severity: 1,
    title: dark ? 'Dark when you arrive' : 'Daylight when you arrive',
    detail: `Sunset ${clockText(data.daily.sunset[i])}`,
    source: 'Open-Meteo', url: 'https://open-meteo.com/',
  };
}

/** A source that fails is left out; it never blocks the answer. */
export async function conditionsAt(point, when, n) {
  const results = await Promise.allSettled([weather(point, when), air(point, when), daylight(point, when)]);
  return results.flatMap(r => (r.status === 'fulfilled' && r.value ? [{ ...r.value, id: `${r.value.kind}-at-${n}` }] : []));
}
