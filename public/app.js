const $ = id => document.getElementById(id);
const token = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const clock = iso => new Date(iso).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' });

/** Build DOM without innerHTML, so nothing from a public feed is ever parsed as markup. */
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'onclick') node.addEventListener('click', value);
    else if (value !== undefined) node.setAttribute(key, value);
  }
  node.append(...children.filter(c => c !== undefined && c !== null));
  return node;
}
const link = (url, text) => /^https?:\/\//.test(url ?? '') ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text) : el('span', {}, text);

const KINDS = [['all', 'All'], ['road', 'Roads'], ['incident', 'Collisions'], ['transit', 'Buses'], ['event', 'Events'], ['parking', 'Parking'], ['weather', 'Weather alerts']];
const PLACES = ['Lumen Field', 'Climate Pledge Arena', 'Pike Place Market', 'Sea-Tac Airport', 'University of Washington'];

const map = window.L ? L.map('map', { scrollWheelZoom: false }).setView([47.6062, -122.3321], 11) : undefined;
const liveLayer = map && L.layerGroup().addTo(map);
const tripLayer = map && L.layerGroup().addTo(map);
if (map) {
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
}

const tone = severity => token(severity === 3 ? '--stop' : severity === 2 ? '--warn' : '--accent');

function popup(item) {
  return el('div', {}, el('strong', {}, item.title), el('br'), item.detail, el('br'), link(item.url, item.source));
}

function dot(item, layer, radius = 6) {
  return L.circleMarker([item.lat, item.lon], { radius, color: tone(item.severity), fillColor: tone(item.severity), fillOpacity: 0.85, weight: 2 })
    .bindPopup(popup(item)).addTo(layer);
}

function focusItem(item) {
  if (!map || !item.lat) return;
  $('map').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  map.setView([item.lat, item.lon], 15);
  L.popup().setLatLng([item.lat, item.lon]).setContent(popup(item)).openOn(map);
}

let feed = { items: [], sources: [] };
// What is on screen now. Polling only redraws when something changed, so popups and reading are not interrupted.
const shown = { feed: '', day: '', brief: '' };
const changed = (part, data) => {
  const next = JSON.stringify(data);
  if (shown[part] === next) return false;
  shown[part] = next;
  return true;
};
let filter = 'all';

function renderFeed() {
  const shown = feed.items
    .filter(i => (filter === 'all' ? i.kind !== 'weather' || i.id.startsWith('wxalert') : i.kind === filter && (filter !== 'weather' || i.id.startsWith('wxalert'))))
    .sort((a, b) => b.severity - a.severity);
  $('items').replaceChildren(...shown.slice(0, 45).map(item => el('li', { 'data-severity': item.severity },
    el('h3', {}, item.lat ? el('button', { type: 'button', onclick: () => focusItem(item) }, item.title) : item.title),
    el('p', {}, item.detail.length > 220 ? `${item.detail.slice(0, 217)}...` : item.detail),
    el('p', { class: 'from' }, link(item.url, item.source)),
  )));
  if (!shown.length) $('items').append(el('li', {}, el('p', {}, 'Nothing reported in this category right now.')));

  $('hours').replaceChildren(...feed.items.filter(i => i.kind === 'weather' && !i.id.startsWith('wxalert')).slice(0, 8)
    .map(h => el('li', {}, el('strong', {}, h.title.split(' ')[0]), `${clock(h.updated)}, ${h.title.split(' ').slice(1).join(' ')}`)));

  if (map) {
    liveLayer.clearLayers();
    for (const item of feed.items) if (item.lat && (filter === 'all' || item.kind === filter)) dot(item, liveLayer, 5);
  }
}

async function refresh() {
  try {
    const response = await fetch('/api/live');
    if (!response.ok) throw new Error();
    feed = await response.json();
    const up = feed.sources.filter(s => s.ok).length;
    const down = feed.sources.filter(s => !s.ok).map(s => s.name);
    $('health').textContent = `${up} of ${feed.sources.length} live sources answering, checked ${clock(new Date().toISOString())}${down.length ? `. Not answering: ${down.join(', ')}` : ''}`;
    if (changed('feed', feed.items)) renderFeed();
  } catch {
    $('health').textContent = 'Lost the connection to the live feeds. Retrying in a minute.';
  }
}

/** Buttons and links that show where a claim came from. */
const proofs = (ids, sources) => el('div', { class: 'proof' }, ...ids.slice(0, 3).map(id => {
  const item = sources[id];
  return item.lat
    ? el('button', { type: 'button', title: item.detail, onclick: () => focusItem(item) }, `Show on map: ${item.source}`)
    : link(item.url, item.source);
}));
const claims = (list, sources) => el('ul', { class: 'reasons' }, ...list.map(c => el('li', {}, el('p', {}, c.text), proofs(c.sourceIds, sources))));

async function loadBrief() {
  try {
    const response = await fetch('/api/brief');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    if (!changed('brief', data)) return;
    $('brief').replaceChildren(el('div', { class: 'brief' },
      el('h2', {}, data.headline),
      el('p', { class: 'math' }, `Claude read ${data.checked} live items at ${clock(data.at)}.`),
      claims(data.points, data.sources),
    ));
  } catch (error) {
    shown.brief = '';
    $('brief').replaceChildren(el('p', { class: 'error' }, error.message || 'No briefing yet. Retrying shortly.'));
    setTimeout(loadBrief, 20_000);
  }
}

const WORDS = { clear: "You're clear", leave_early: 'Leave early', rethink: 'Rethink this one' };
const TOLL_PAGE = 'https://wsdot.wa.gov/travel/roads-bridges/toll-roads-bridges-tunnels';
const dayName = iso => {
  const day = date => new Date(date).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles' });
  if (day(iso) === day(Date.now())) return 'today';
  if (day(iso) === day(Date.now() + 86_400_000)) return 'tomorrow';
  return new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'long' });
};

function drawRoute(trip, sources) {
  if (!map) return;
  tripLayer.clearLayers();
  const route = L.polyline(trip.route, { color: token('--accent'), weight: 5, opacity: 0.9 }).addTo(tripLayer);
  for (const item of [...(trip.onRoute ?? []), ...Object.values(sources)]) if (item.lat) dot(item, tripLayer, 9);
  for (const lot of trip.garages ?? []) dot({ ...lot, severity: 1 }, tripLayer, 6);
  if (trip.to) L.marker(trip.to).bindPopup(el('strong', {}, trip.title)).addTo(tripLayer);
  map.fitBounds(route.getBounds(), { padding: [40, 40] });
}

const tollLine = tolls => tolls.length
  ? el('p', {}, `${tolls.join('. ')}. `, link(TOLL_PAGE, 'Current rates'))
  : el('p', {}, 'No tolls on this route.');

const section = (title, ...body) => el('div', { class: 'extra' }, el('h3', {}, title), ...body);

function eventCard(trip, sources) {
  const onRoute = trip.onRoute.length
    ? el('ul', {}, ...trip.onRoute.map(item => el('li', {},
      el('p', {}, item.detail.length > 150 ? `${item.detail.slice(0, 147)}...` : item.detail),
      el('div', { class: 'proof' }, el('button', { type: 'button', onclick: () => { drawRoute(trip, sources); focusItem(item); } }, `Show on map: ${item.source}`)))))
    : el('p', {}, 'No lane closures or collisions reported on this route.');
  return el('article', { class: 'event' },
    el('header', {}, el('h2', {}, trip.title), el('p', {}, `${clock(trip.start)} ${dayName(trip.start)}, ${trip.location}`)),
    el('div', { class: 'verdict', 'data-level': trip.verdict },
      el('h3', {}, `${WORDS[trip.verdict]}. Leave by`),
      el('span', { class: 'leave' }, clock(trip.leaveBy)),
      el('p', {}, trip.headline),
      el('p', { class: 'math' }, `${trip.driveMinutes} min drive without traffic, plus ${trip.bufferMinutes} min spare, from ${trip.from}.`),
      trip.clash ? el('p', { class: 'clash' }, trip.clash) : undefined,
      el('ul', { class: 'conditions' }, ...trip.conditions.map(c => el('li', {}, el('strong', {}, c.title), el('span', {}, c.detail)))),
      section('On your route', onRoute),
      section('Tolls', tollLine(trip.tolls)),
      trip.reasons.length ? claims(trip.reasons, sources) : undefined,
      trip.parking ? section('Parking', el('p', {}, trip.parking)) : undefined,
      trip.transit ? section('Without the car', el('p', {}, trip.transit)) : undefined,
      trip.bring ? section('Bring', el('p', {}, trip.bring)) : undefined,
    ),
    el('button', { type: 'button', class: 'show', onclick: () => { drawRoute(trip, sources); $('map').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }, 'Show this route on the map'),
  );
}

/** The browser's position. Resolves to nothing if the person declines or it takes too long. */
const whereAmI = new Promise(resolve => {
  if (!navigator.geolocation) return resolve();
  setTimeout(resolve, 8000);
  navigator.geolocation.getCurrentPosition(
    p => resolve({ lat: p.coords.latitude.toFixed(3), lon: p.coords.longitude.toFixed(3) }),
    () => resolve(), { timeout: 7000, maximumAge: 300_000 });
});

let sample = new URLSearchParams(location.search).has('sample');
let drawn = '';

const useSample = on => {
  sample = on;
  drawn = '';
  shown.day = '';
  tripLayer?.clearLayers();
  $('day').replaceChildren(el('p', { class: 'working' }, 'Checking the live feeds for each place. About 20 seconds.'));
  loadDay();
};

async function loadDay() {
  const wanted = sample;
  try {
    const query = new URLSearchParams({ ...(await whereAmI), ...(wanted ? { sample: '1' } : {}) });
    const response = await fetch(`/api/day?${query}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    if (wanted !== sample) return;
    // A sample day moves with the clock, so compare what a person would see, not raw timestamps.
    if (!changed('day', [wanted, data.allowed, data.origin, data.here, data.skipped, data.events.map(e => [e.title, e.leaveBy, e.headline])])) return;
    const parts = [];
    if (wanted) parts.push(el('div', { class: 'note' }, el('span', {}, 'Sample day, not your calendar.'), el('button', { type: 'button', onclick: () => useSample(false) }, 'Use my calendar')));
    if (data.here?.length) parts.push(el('p', { class: 'note' }, `Now at ${data.origin}: ${data.here.map(c => c.title).join('. ')}.`));
    if (!data.events.length) {
      parts.push(el('div', { class: 'empty' },
        el('p', {}, data.allowed ? 'Nothing with a place in the next 48 hours. Add a location to an event in Calendar and it shows up here within a minute.' : 'Calendar access is off. Turn on Heads Up under System Settings, Privacy and Security, Calendars.'),
        el('button', { type: 'button', onclick: () => useSample(true) }, 'Show a sample day')));
    }
    parts.push(...data.events.map(trip => eventCard(trip, data.sources)));
    for (const skip of data.skipped ?? []) parts.push(el('p', { class: 'note' }, `${skip.title}: ${skip.why.toLowerCase()}.`));
    $('day').replaceChildren(...parts);
    const first = data.events[0];
    if (first && drawn !== first.location + first.start) {
      drawn = first.location + first.start;
      drawRoute(first, data.sources);
    }
  } catch (error) {
    shown.day = '';
    $('day').replaceChildren(el('p', { class: 'error' }, error.message || 'Could not check your day. Retrying shortly.'));
  }
}

function renderVerdict(trip) {
    $('answer').replaceChildren(el('div', { class: 'verdict', 'data-level': trip.verdict },
    el('h2', {}, `${WORDS[trip.verdict]}. Leave by`),
    el('span', { class: 'leave' }, clock(trip.leaveBy)),
    el('p', {}, trip.headline),
    el('p', { class: 'math' }, `${trip.driveMinutes} min drive plus ${trip.bufferMinutes} min buffer. Checked ${trip.checked} of ${trip.scanned} live items.`),
    trip.reasons.length ? claims(trip.reasons, trip.sources) : undefined,
    section('Tolls', tollLine(trip.tolls)),
    el('div', { class: 'extra' }, el('h3', {}, 'Parking'), el('p', {}, trip.parking)),
    el('div', { class: 'extra' }, el('h3', {}, 'Without the car'), el('p', {}, trip.transit)),
  ));

  if (map) {
    tripLayer.clearLayers();
    const route = L.polyline(trip.route, { color: token('--ink'), weight: 4, opacity: 0.85 }).addTo(tripLayer);
    for (const item of Object.values(trip.sources)) if (item.lat) dot(item, tripLayer, 10);
    for (const lot of trip.garages) dot({ ...lot, severity: 1 }, tripLayer, 7);
    map.fitBounds(route.getBounds(), { padding: [32, 32] });
  }
}

$('form').addEventListener('submit', async event => {
  event.preventDefault();
  $('go').disabled = true;
  $('answer').replaceChildren(el('p', { class: 'working' }, 'Routing your drive, reading the live feeds, asking Claude. About 15 seconds.'));
  try {
    const response = await fetch('/api/trip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: $('from').value, to: $('to').value, arrive: new Date($('arrive').value).toISOString() }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    renderVerdict(data);
  } catch (error) {
    $('answer').replaceChildren(el('p', { class: 'error' }, error.message || 'That did not work. Try again.'));
  } finally {
    $('go').disabled = false;
  }
});

$('picks').append(...PLACES.map(place => el('button', { type: 'button', onclick: () => { $('to').value = place; } }, place)));
$('filters').append(...KINDS.map(([kind, label]) => el('button', {
  type: 'button', 'aria-pressed': String(kind === filter),
  onclick: event => {
    filter = kind;
    for (const button of $('filters').children) button.setAttribute('aria-pressed', 'false');
    event.currentTarget.setAttribute('aria-pressed', 'true');
    renderFeed();
  },
}, label)));

const soon = new Date(Date.now() + 2 * 3600_000);
soon.setMinutes(0, 0, 0);
$('arrive').value = new Date(soon.getTime() - soon.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

refresh();
loadDay();
loadBrief();
setInterval(loadDay, 60_000);
setInterval(refresh, 60_000);
setInterval(loadBrief, 5 * 60_000);
