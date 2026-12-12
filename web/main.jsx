import { Accordion, AccordionContent, AccordionItem, AccordionTrigger, Button, Steps, StepsItem } from '@openuidev/react-ui';
import '@openuidev/react-ui/index.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './app.css';
import './google.css';
import { Pet } from './Pet.jsx';
import { ClaudeKey } from './Key.jsx';
import { DayCalendar } from './DayCalendar.jsx';

const zone = 'America/Los_Angeles';
const clock = iso => new Date(iso).toLocaleTimeString('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' });
const dayKey = date => new Date(date).toLocaleDateString('en-US', { timeZone: zone });
const dayName = iso => {
  if (dayKey(iso) === dayKey(Date.now())) return 'today';
  if (dayKey(iso) === dayKey(Date.now() + 86_400_000)) return 'tomorrow';
  return new Date(iso).toLocaleDateString('en-US', { timeZone: zone, weekday: 'long' });
};
const TOLL_PAGE = 'https://wsdot.wa.gov/travel/roads-bridges/toll-roads-bridges-tunnels';
const safe = url => /^https?:\/\//.test(url ?? '');

const SOON = 12 * 60;

/** Time left is what matters, so say that first and the clock time second. */
function countdown(leaveBy, now) {
  const minutes = Math.round((Date.parse(leaveBy) - now) / 60_000);
  if (minutes <= 0) return 'Leave now';
  if (minutes < 60) return `Leave in ${minutes}\u00a0min`;
  // Non-breaking spaces keep the number and its unit on one line.
  if (minutes < SOON) return `Leave in ${Math.floor(minutes / 60)}\u00a0h\u00a0${minutes % 60}\u00a0min`;
  return `Leave ${clock(leaveBy)} ${dayName(leaveBy)}`;
}

async function getJson(url, options) {
  const response = await fetch(url, options).catch(() => { throw new Error('Cannot reach Heads Up. Check that it is running.'); });
  const data = await response.json().catch(() => undefined);
  if (!response.ok || !data) throw new Error(data?.error ?? 'No answer. Try again.');
  return data;
}

function usePoll(load, ms, key) {
  const [state, setState] = useState({});
  const run = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++run.current;
    try {
      const data = await load();
      if (mine === run.current) setState({ data });
    } catch (error) {
      if (mine === run.current) setState(old => ({ ...old, error: error.message || 'No answer.' }));
    }
  }, [key]);
  useEffect(() => {
    setState({});
    refresh();
    const timer = setInterval(refresh, ms);
    return () => clearInterval(timer);
  }, [refresh, ms]);
  const retry = () => { setState({}); refresh(); };
  return { ...state, refresh, retry };
}

/** The browser's position. Resolves to nothing if the person declines or it takes too long. */
const whereAmI = new Promise(resolve => {
  if (!navigator.geolocation) return resolve();
  setTimeout(resolve, 8000);
  navigator.geolocation.getCurrentPosition(
    p => resolve({ lat: p.coords.latitude.toFixed(3), lon: p.coords.longitude.toFixed(3) }),
    () => resolve(), { timeout: 7000, maximumAge: 300_000 });
});

function Source({ item, onShow }) {
  if (!item) return null;
  if (item.lat) return <button type="button" className="source" onClick={() => onShow(item)}>Map: {item.source}</button>;
  return safe(item.url) ? <a className="source" href={item.url} target="_blank" rel="noopener noreferrer">{item.source}</a> : <span className="source">{item.source}</span>;
}

const LEVELS = { 1: 'Worth knowing', 2: 'Important', 3: 'Critical' };

/** Two links to the same page are one link. Two places from one feed get numbers. */
function sourcesFor(ids, sources) {
  const seen = new Map();
  const names = {};
  for (const item of ids.map(id => sources[id]).filter(Boolean)) {
    const key = item.lat ? `${item.lat},${item.lon}` : item.url ?? item.source;
    if (seen.has(key) || seen.size === 3) continue;
    names[item.source] = (names[item.source] ?? 0) + 1;
    seen.set(key, names[item.source] > 1 ? { ...item, source: `${item.source} ${names[item.source]}` } : item);
  }
  return [...seen.values()];
}

/** Light yellow to bold red by how serious it is. The word says it too, so colour is not the only cue. */
function Claims({ list, sources, onShow }) {
  return <ul className="alerts">{list.map(claim => <li key={claim.text} data-level={claim.level}>
    <p><strong>{LEVELS[claim.level]}.</strong> {claim.text}</p>
    <div className="sources">{sourcesFor(claim.sourceIds, sources).map((item, i) => <Source key={i} item={item} onShow={onShow} />)}</div>
  </li>)}</ul>;
}

function Fold({ value, title, children }) {
  return <AccordionItem value={value}>
    <AccordionTrigger text={title} />
    <AccordionContent><div className="fold">{children}</div></AccordionContent>
  </AccordionItem>;
}

function directions(trip) {
  const query = new URLSearchParams({ api: '1', travelmode: 'driving', destination: trip.location });
  // Without an origin, Google Maps starts from where the phone is.
  if (trip.origin) query.set('origin', trip.origin);
  return `https://www.google.com/maps/dir/?${query}`;
}

function Focus({ trip, now, sources, onShow }) {
  const wait = Math.round((Date.parse(trip.leaveBy) - now) / 60_000);
  const late = wait <= 0;
  // A clash is worked out in code, and nothing is more serious than not being able to leave.
  const alerts = trip.clash ? [{ text: trip.clash, level: 3, sourceIds: [] }, ...trip.reasons] : trip.reasons;
  return <article className="answer" key={trip.location + trip.start}>
    <p className="what"><strong>{trip.title}</strong> {clock(trip.start)} {dayName(trip.start)}</p>
    <h1 className="count" data-late={late || undefined}>{countdown(trip.leaveBy, now)}</h1>
    <p className="at">{late ? `Was due ${clock(trip.leaveBy)}. ` : wait < SOON && `At ${clock(trip.leaveBy)}. `}{trip.driveMinutes} min drive + {trip.bufferMinutes} min spare from {trip.from}.</p>
    {!late && <p>Start getting ready at <strong>{clock(Date.parse(trip.leaveBy) - 10 * 60_000)}</strong>.</p>}
    {alerts.length
      ? <section aria-label="Heads up for this trip"><Claims list={alerts} sources={sources} onShow={onShow} /></section>
      : <p>Nothing in the way.</p>}
    {trip.steps?.length > 0 && <Steps>{trip.steps.map((step, i) => <StepsItem key={step} number={i + 1} title={step} details={null} />)}</Steps>}
    <Button variant="primary" size="large" onClick={() => window.open(directions(trip), '_blank', 'noopener')}>Open directions</Button>
  </article>;
}

function OnTheWay({ trip, onShow }) {
  return <>
    <p>{trip.tolls.length ? <>{trip.tolls.join('. ')}. <a href={TOLL_PAGE} target="_blank" rel="noopener noreferrer">Toll rates</a></> : 'No tolls.'}</p>
    {trip.onRoute?.length
      ? <ul className="claims">{trip.onRoute.map(item => <li key={item.id}><p>{item.detail}</p><div className="sources"><Source item={item} onShow={onShow} /></div></li>)}</ul>
      : trip.onRoute && <p>No lane closures or collisions reported.</p>}
    <p className="quiet">{trip.driveMinutes} min is without traffic. {trip.bufferMinutes} min spare added.</p>
  </>;
}

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => {
  const chosen = document.documentElement.dataset.openuiTheme;
  return chosen ? chosen === 'dark' : darkQuery.matches;
};
// Quiet basemaps, one per theme, so the route is the only thing that stands out.
// Stadia serves 127.0.0.1 and localhost without a key. A hosted copy needs one.
const tileUrl = () => `https://tiles.stadiamaps.com/tiles/alidade_smooth${isDark() ? '_dark' : ''}/{z}/{x}/{y}{r}.png`;

function MapView({ trip, sources, shown }) {
  const node = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const bounds = useRef(null);
  const [theme, setTheme] = useState(isDark());

  useEffect(() => {
    if (!window.L) return;
    map.current = L.map(node.current, { scrollWheelZoom: false }).setView([47.6062, -122.3321], 12);
    const base = L.tileLayer(tileUrl(), { maxZoom: 19, attribution: '&copy; Stadia Maps &copy; OpenMapTiles &copy; OpenStreetMap' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    const retheme = () => { base.setUrl(tileUrl()); setTheme(isDark()); };
    const attribute = new MutationObserver(retheme);
    attribute.observe(document.documentElement, { attributes: true, attributeFilter: ['data-openui-theme'] });
    darkQuery.addEventListener('change', retheme);
    // Leaflet only loads tiles for the size it last saw, so tell it when the box changes.
    const size = new ResizeObserver(() => {
      map.current.invalidateSize();
      if (bounds.current) map.current.fitBounds(bounds.current, { padding: [48, 48], animate: false });
    });
    size.observe(node.current);
    return () => { attribute.disconnect(); darkQuery.removeEventListener('change', retheme); size.disconnect(); map.current.remove(); };
  }, []);

  const signature = trip ? `${trip.location}|${trip.start}` : '';
  useEffect(() => {
    if (!layer.current) return;
    layer.current.clearLayers();
    map.current.closePopup();
    bounds.current = null;
    if (!trip) return;
    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue('--accent').trim();
    const paper = css.getPropertyValue('--on-accent').trim();
    const route = L.polyline(trip.route, { color: accent, weight: 6 }).addTo(layer.current);
    for (const item of [...(trip.onRoute ?? []), ...Object.values(sources)]) {
      if (item.lat && item.kind !== 'parking') L.circleMarker([item.lat, item.lon], { radius: 7, color: paper, weight: 2, fillColor: accent, fillOpacity: 1 }).bindTooltip(item.title).addTo(layer.current);
    }
    L.circleMarker(trip.route[0], { radius: 7, color: accent, weight: 4, fillColor: paper, fillOpacity: 1 }).bindTooltip('Start').addTo(layer.current);
    L.circleMarker(trip.route.at(-1), { radius: 11, color: paper, weight: 3, fillColor: accent, fillOpacity: 1 }).bindTooltip(trip.title, { permanent: true, direction: 'top', offset: [0, -10] }).addTo(layer.current);
    bounds.current = route.getBounds();
    map.current.fitBounds(bounds.current, { padding: [48, 48], animate: false });
  }, [signature, theme]);

  useEffect(() => {
    if (!map.current || !shown?.lat) return;
    map.current.setView([shown.lat, shown.lon], 15);
    // Text nodes only, so nothing from a public feed is parsed as markup.
    const body = document.createElement('p');
    body.textContent = shown.detail;
    L.popup().setLatLng([shown.lat, shown.lon]).setContent(body).openOn(map.current);
    node.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [shown]);

  return <div id="map" ref={node} />;
}

const KINDS = [['road', 'Roads'], ['incident', 'Crashes'], ['transit', 'Transit'], ['event', 'Events'], ['parking', 'Parking']];

function Feed({ data, onShow }) {
  const [kind, setKind] = useState('road');
  const [count, setCount] = useState(5);
  const down = data?.sources.filter(s => !s.ok).map(s => s.name) ?? [];
  const items = (data?.items.filter(i => i.kind === kind) ?? []).sort((a, b) => b.severity - a.severity);
  return <>
    <div className="filters" role="group" aria-label="Kind of update">
      {KINDS.map(([id, label]) => <button key={id} type="button" aria-pressed={id === kind} onClick={() => { setKind(id); setCount(5); }}>{label}</button>)}
    </div>
    {down.length > 0 && <p role="status">Not answering: {down.join(', ')}.</p>}
    <ul className="claims">{items.slice(0, count).map(item => <li key={item.id}>
      <p>{item.detail.length > 140 ? `${item.detail.slice(0, 140).replace(/\s+\S*$/, '')} …` : item.detail}</p>
      <div className="sources"><Source item={item} onShow={onShow} /></div>
    </li>)}</ul>
    {data && !items.length && <p>Nothing reported.</p>}
    {items.length > count && <button type="button" className="source" onClick={() => setCount(count + 5)}>Show 5 more</button>}
  </>;
}

function Elsewhere({ onResult }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const soon = new Date(Date.now() + 2 * 3600_000);
  soon.setMinutes(0, 0, 0);
  const submit = async event => {
    event.preventDefault();
    const { from, to, arrive } = Object.fromEntries(new FormData(event.target));
    setBusy(true);
    setError('');
    try {
      if (!(Date.parse(arrive) > Date.now())) throw new Error('Pick an arrival time in the future.');
      const start = new Date(arrive).toISOString();
      const trip = await getJson('/api/trip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to, arrive: start }) });
      onResult({ ...trip, title: to, location: to, from, origin: from, start }, trip.sources);
    } catch (failure) {
      setError(failure.message);
    }
    setBusy(false);
  };
  return <form onSubmit={submit}>
    <label>From<input name="from" defaultValue="Capitol Hill, Seattle" maxLength="120" required /></label>
    <label>To<input name="to" defaultValue="Lumen Field" maxLength="120" required /></label>
    <label>Arrive by<input name="arrive" type="datetime-local" required defaultValue={new Date(soon.getTime() - soon.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)} /></label>
    <Button type="submit" variant="secondary" size="large" disabled={busy}>{busy ? 'Checking, about 15 seconds' : 'Check trip'}</Button>
    {error && <p role="alert" className="clash">{error}</p>}
  </form>;
}

const THEMES = ['auto', 'light', 'dark'];

function ThemeSwitch() {
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') ?? 'auto');
  useEffect(() => {
    if (theme === 'auto') delete document.documentElement.dataset.openuiTheme;
    else document.documentElement.dataset.openuiTheme = theme;
    localStorage.setItem('theme', theme);
  }, [theme]);
  return <button type="button" className="theme" onClick={() => setTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length])}>
    Theme: {theme}
  </button>;
}

const SOURCES = { mac: 'Mac Calendar', google: 'Google Calendar', claude: 'Claude Code calendar' };
const ACCOUNTS = 'x-apple.systempreferences:com.apple.Internet-Accounts-Settings.extension';

// The callback always returns to 127.0.0.1, even if setup began on localhost.
const googleReturn = new URLSearchParams(location.search).get('google');
if (['connected', 'retry', 'setup'].includes(googleReturn)) {
  localStorage.setItem('calendar', 'google');
  history.replaceState(null, '', '/');
}

function GoogleSignIn({ configured, busy }) {
  const [edit, setEdit] = useState(!configured || googleReturn === 'setup');
  return <>
    {configured && <button className="source" type="button" onClick={() => setEdit(!edit)}>
      {edit ? 'Use saved client' : 'Change Google client'}
    </button>}
    <form className="google-calendar" method="post" action="/api/google/signin" autoComplete="off">
      {edit && <>
        <ol>
          <li>Enable the <a href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com" target="_blank" rel="noopener noreferrer">Google Calendar API</a>.</li>
          <li>Set the <a href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noopener noreferrer">OAuth consent screen</a> to <strong>Testing</strong>. Add yourself as a test user.</li>
          <li>Create a <a href="https://console.cloud.google.com/auth/clients/create" target="_blank" rel="noopener noreferrer">Desktop app client</a>.</li>
          <li>Paste its ID and secret below.</li>
          <li>Press <strong>Sign in with Google</strong>.</li>
        </ol>
        <label>Client ID<input name="clientId" type="password" autoComplete="off" spellCheck="false" maxLength="340" required /></label>
        <label>Client secret<input name="clientSecret" type="password" autoComplete="off" spellCheck="false" maxLength="300" required /></label>
      </>}
      <Button type="submit" variant="primary" size="large" disabled={busy}>Sign in with Google</Button>
    </form>
  </>;
}

function GoogleCalendar({ day, onChange }) {
  const [saved, setSaved] = useState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(googleReturn === 'setup' ? 'Could not save the client. Check the ID and secret.' : '');
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    getJson('/api/google').then(setSaved, failure => setError(failure.message));
    return () => { active.current = false; };
  }, []);

  async function change(form) {
    setBusy(true);
    setError('');
    try {
      const options = form ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: new FormData(form).get('url') }),
      } : { method: 'DELETE' };
      const result = await getJson(saved.signedIn ? '/api/google/signin' : '/api/google', options);
      // A slow verification must not switch back from a different calendar.
      if (!active.current) return;
      form?.reset();
      if (result.revoked === false) setError('Signed out on this Mac. Remove access in your Google Account too.');
      setSaved(form ? result : await getJson('/api/google'));
      if (active.current) onChange();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const count = day?.calendarCount ?? saved?.count;
  let status = saved?.signedIn ? 'Signed in. Checking your primary calendar.' : 'Checking Google Calendar.';
  if (day?.allowed === false) status = saved?.signedIn
    ? 'Could not read your primary calendar. Check the Calendar API or sign out and try again.'
    : 'Google Calendar did not answer. Check the address or try again in a minute.';
  else if (count !== undefined) status = `Connected. ${count} timed ${count === 1 ? 'event' : 'events'} with a location in the next 48 hours.`;
  return <>
    {!saved && !error && <p role="status">Checking Google Calendar.</p>}
    {error && <p className="clash" role="alert">{error}</p>}
    {saved?.connected && <>
      <p role="status"><strong>{status}</strong></p>
      <button type="button" className="source" disabled={busy} onClick={() => change()}>{saved.signedIn ? 'Sign out' : 'Remove iCal link'}</button>
    </>}
    {saved?.connected === false && <>
      {saved.configured !== undefined && <GoogleSignIn configured={saved.configured} busy={busy} />}
      <details className="google-link" open={saved.configured === undefined}>
        <summary>Use a private iCal link</summary>
        <ol>
          <li>Open <a href="https://calendar.google.com/calendar/u/0/r/settings" target="_blank" rel="noopener noreferrer">Google Calendar settings</a> and choose your calendar.</li>
          <li>Under <strong>Integrate calendar</strong>, copy <strong>Secret address in iCal format</strong>.</li>
          <li>Paste it below and press Save.</li>
        </ol>
        <form className="google-calendar" onSubmit={event => { event.preventDefault(); change(event.currentTarget); }}>
          <label>Secret iCal address<input name="url" type="password" autoComplete="off" spellCheck="false" maxLength="1800" required /></label>
          <Button type="submit" variant="primary" size="large" disabled={busy}>{busy ? 'Checking calendar' : 'Save'}</Button>
        </form>
      </details>
    </>}
    <p className="quiet">Read only. Event titles stay on this Mac. We share places and times to plan trips.</p>
  </>;
}

function Connect({ source, day, error, sample, onPick, onSample, onGoogleChange }) {
  const status = () => {
    if (sample) return 'Showing a sample day. Pick your calendar.';
    if (!day) return error ?? 'Checking. Up to a minute.';
    if (!day.allowed) return source === 'mac' ? 'Access is off.' : 'No calendar found in Claude Code.';
    const n = day.events.length;
    return `Connected. ${n} ${n === 1 ? 'event' : 'events'} with a place in 48 hours.`;
  };
  return <section className="connect" aria-label="Connect your calendar">
    <div className="filters" role="group" aria-label="Calendar to use">
      {Object.entries(SOURCES).map(([id, label]) => <button key={id} type="button" aria-pressed={id === source} onClick={() => onPick(id)}>{label}</button>)}
    </div>
    {(source !== 'google' || sample) && <p role="status"><strong>{status()}</strong></p>}
    {source === 'google' && !sample && <GoogleCalendar day={day} onChange={onGoogleChange} />}
    {source === 'mac' && <ol>
          <li><a href={ACCOUNTS}>Add your Google account to this Mac</a>, Calendars on.</li>
          <li>Give an event a place.</li>
          <li>Wait one minute. It appears here.</li>
        </ol>}
    {source === 'claude' && <ol>
          <li><a href="https://claude.ai/settings/connectors" target="_blank" rel="noopener noreferrer">Connect Google Calendar in Claude</a>.</li>
          <li>Turn claude.ai connectors on in Claude Code.</li>
          <li>Give an event a place.</li>
        </ol>}
    {!sample && <button type="button" className="source" onClick={onSample}>Show a sample day</button>}
  </section>;
}

function App() {
  const [source, setSource] = useState(() => {
    const saved = localStorage.getItem('calendar');
    return Object.hasOwn(SOURCES, saved) ? saved : 'mac';
  });
  // A calendar link saved on this machine is used without anyone picking it.
  useEffect(() => {
    if (!localStorage.getItem('calendar')) getJson('/api/google').then(state => state.connected && setSource('google'), () => {});
  }, []);
  const [connecting, setConnecting] = useState(['connected', 'retry', 'setup'].includes(googleReturn));
  const [sample, setSample] = useState(() => new URLSearchParams(location.search).has('sample'));
  const [picked, setPicked] = useState(0);
  const [manual, setManual] = useState();
  const [shown, setShown] = useState();
  const [now, setNow] = useState(Date.now());
  const day = usePoll(async () => getJson(`/api/day?${new URLSearchParams({ ...(await whereAmI), source, ...(sample ? { sample: '1' } : {}) })}`), 60_000, `${source}${sample}`);
  const brief = usePoll(() => getJson('/api/brief'), 5 * 60_000, 'brief');
  const live = usePoll(() => getJson('/api/live'), 60_000, 'live');
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  // Each trip leaves from the person's position unless it follows straight on from another event.
  const events = (day.data?.events ?? []).map(e => ({ ...e, origin: e.from === 'your location' ? '' : e.from }));
  const trip = manual?.trip ?? events[picked] ?? events[0];
  // The one thing that matters most right now follows Pip around: a clash beats everything.
  const clash = !manual && events.find(e => e.clash)?.clash;
  const note = trip && [...(clash ? [{ text: clash, level: 3 }] : []), ...(trip.reasons ?? [])].sort((a, b) => b.level - a.level)[0];
  const sources = manual?.sources ?? day.data?.sources ?? {};
  const empty = Boolean(day.data) && !trip;
  const skipped = (!manual && day.data?.skipped) || [];
  const show = item => setShown({ ...item });
  const sampleDay = on => { setSample(on); setPicked(0); setManual(); };
  const pick = id => {
    localStorage.setItem('calendar', id);
    setSource(id);
    if (id === 'google') setConnecting(true);
    sampleDay(false);
  };
  // Keep the form mounted while the first day loads, including an empty day.
  const googleOpen = source === 'google' && !sample && (connecting || empty);
  const googleChanged = () => { setConnecting(true); sampleDay(false); day.retry(); };

  const cityPoints = brief.data
    ? <Claims list={brief.data.points} sources={brief.data.sources} onShow={show} />
    : <p>{brief.error ?? 'Reading the feeds.'}</p>;

  return <>
    <header className="top">
      <a className="brand" href="/">Heads Up</a>
      {sample && <p className="sample">Sample day <button type="button" className="source" onClick={() => sampleDay(false)}>Use my calendar</button></p>}
      <div className="tools">
        {!empty && <button type="button" className="source" aria-expanded={connecting} onClick={() => setConnecting(!connecting)}>Connect calendar</button>}
        <ClaudeKey />
        <ThemeSwitch />
      </div>
    </header>
    {(googleOpen || (connecting && !empty)) && <Connect source={source} day={day.data} error={day.error} sample={sample} onPick={pick} onGoogleChange={googleChanged} onSample={() => { sampleDay(true); setConnecting(false); }} />}
    <main className="shell" data-ready={day.data ? '' : undefined}>
      <section className="focus" aria-live="polite">
        {manual && <button type="button" className="source" onClick={() => setManual()}>Back to my day</button>}
        {/* A clash later in the day belongs on the first screen, not behind a fold. */}
        {!manual && events.map((e, i) => e.clash && e !== trip
          ? <button key={e.start} type="button" className="clashbar" onClick={() => setPicked(i)}><strong>Critical.</strong> {e.clash}</button>
          : null)}
        {trip ? <Focus trip={trip} now={now} sources={sources} onShow={show} />
          : day.data ? <article className="answer">
              <h1 className="count">{day.data.allowed === false ? 'Connect your calendar.' : 'Nothing to leave for.'}</h1>
              {!googleOpen && <Connect source={source} day={day.data} sample={sample} onPick={pick} onSample={() => sampleDay(true)} />}
              <h2>Around town</h2>
              {cityPoints}
            </article>
          : day.error ? <article className="answer"><p role="alert">{day.error}</p><Button variant="primary" onClick={day.retry}>Try again</Button></article>
          : <article className="answer" aria-busy="true"><p className="what">Checking your day. About 20 seconds.</p><div className="skeleton tall" /><div className="skeleton" /><div className="skeleton" /></article>}
        {skipped.map(s => <p key={s.title + s.why} className="quiet">Not checked: {s.title}. {s.why}.</p>)}
        {day.error && day.data && !manual && <p role="status" className="quiet">Not updating. Last checked {clock(day.data.at)}.</p>}

      </section>

      <section className="stage" aria-label="Route map"><MapView trip={trip} sources={sources} shown={shown} /><DayCalendar events={manual ? [] : events} picked={trip} now={now} onPick={e => setPicked(events.indexOf(e))} /><Pet items={live.data?.items} trip={trip} note={note} /></section>

      <section className="more">
        <Accordion type="multiple" variant="clear">
          {trip && <Fold value="way" title="On the way"><OnTheWay trip={trip} onShow={show} /></Fold>}
          {trip && <Fold value="there" title="When you get there">
            {trip.conditions?.map(c => <p key={c.id}><strong>{c.title}.</strong> {c.detail}</p>)}
            {[trip.bring, trip.parking, trip.transit].filter(Boolean).map(text => <p key={text}>{text}</p>)}
          </Fold>}
          {!manual && events.length > 1 && <Fold value="stops" title="Other stops">
            <ul className="stops">{events.slice(0, 8).map((e, i) => <li key={e.location + e.start}>
              <button type="button" aria-pressed={e === trip} onClick={() => { setPicked(i); window.scrollTo({ top: 0 }); }}>
                <strong>{e.title}</strong><span>Leave {clock(e.leaveBy)} {dayName(e.leaveBy)}</span>
              </button>
            </li>)}</ul>
          </Fold>}
          <Fold value="city" title={empty ? 'All updates' : 'Around town'}>{trip && cityPoints}<Feed data={live.data} onShow={show} /></Fold>
          <Fold value="other" title="Check another place"><Elsewhere onResult={(result, found) => { setManual({ trip: result, sources: found }); window.scrollTo({ top: 0 }); }} /></Fold>
        </Accordion>
      </section>
    </main>
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
