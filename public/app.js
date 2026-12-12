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
    renderFeed();
  } catch {
    $('health').textContent = 'Lost the connection to the live feeds. Retrying in a minute.';
  }
}

function renderVerdict(trip) {
  const words = { clear: "You're clear", leave_early: 'Leave early', rethink: 'Rethink this one' };
  const reasons = trip.reasons.map(reason => el('li', {},
    el('p', {}, reason.text),
    el('div', { class: 'proof' }, ...reason.sourceIds.slice(0, 3).map(id => {
      const item = trip.sources[id];
      return item.lat
        ? el('button', { type: 'button', title: item.detail, onclick: () => focusItem(item) }, `Show on map: ${item.source}`)
        : link(item.url, item.source);
    })),
  ));
  $('answer').replaceChildren(el('div', { class: 'verdict', 'data-level': trip.verdict },
    el('h2', {}, `${words[trip.verdict]}. Leave by`),
    el('span', { class: 'leave' }, clock(trip.leaveBy)),
    el('p', {}, trip.headline),
    el('p', { class: 'math' }, `${trip.driveMinutes} min drive plus ${trip.bufferMinutes} min buffer. Checked ${trip.checked} of ${trip.scanned} live items.`),
    reasons.length ? el('ul', { class: 'reasons' }, ...reasons) : undefined,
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
setInterval(refresh, 60_000);
