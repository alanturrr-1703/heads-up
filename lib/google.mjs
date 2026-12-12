// Only the Google Calendar secret iCal endpoint. The address grants read access.
import { lookup } from 'node:dns';
import { chmod, readFile, stat, writeFile } from 'node:fs/promises';
import { get as httpsGet } from 'node:https';
import { parseEnv } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import ipaddr from 'ipaddr.js';

const ENV = new URL('../.env', import.meta.url);
const MAX_BYTES = 8 * 1024 * 1024;
const BAD_ADDRESS = 'Paste the Secret address in iCal format from Google Calendar.';
const BAD_FEED = 'Could not read that Google calendar. Check the secret address and try again.';

// npm start loads .env. Never pass Google credentials to Claude or other child processes.
const googleKeys = ['GOOGLE_CALENDAR_ICAL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN'];
for (const name of googleKeys) delete process.env[name];

export class CalendarError extends Error {}

function googleURL(value) {
  if (typeof value !== 'string' || /[\r\n\\#?]/.test(value)) throw new CalendarError(BAD_ADDRESS);
  const url = URL.parse(value.trim());
  if (!url || url.origin !== 'https://calendar.google.com' || url.username || url.password ||
      // A calendar made public has its own address; both are Google's and hold the same feed.
      !/^\/calendar\/ical\/[^/]+\/(private-[\w-]+|public)\/basic\.ics$/.test(url.pathname)) {
    throw new CalendarError(BAD_ADDRESS);
  }
  return url;
}

// Check the very address used by the socket, without a second DNS resolution.
export function publicLookup(host, options, done, resolve = lookup) {
  resolve(host, options, (error, address, family) => {
    if (error || !ipaddr.isValid(address) || ipaddr.parse(address).range() !== 'unicast') {
      return done(new CalendarError(BAD_FEED));
    }
    done(null, address, family);
  });
}

async function download(url, get) {
  const signal = AbortSignal.timeout(10_000);
  for (let hop = 0; hop <= 3; hop++) {
    const response = await new Promise((resolve, reject) => {
      get(url, { agent: false, autoSelectFamily: false, lookup: publicLookup, signal }, resolve).on('error', reject);
    });
    try {
      const { statusCode, headers } = response;
      if ([301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
        url = googleURL(new URL(headers.location, url).href);
        continue;
      }
      if (statusCode !== 200 || Number(headers['content-length']) > MAX_BYTES) throw new CalendarError(BAD_FEED);
      let bytes = 0;
      const chunks = [];
      for await (const chunk of response) {
        bytes += chunk.length;
        if (bytes > MAX_BYTES) throw new CalendarError(BAD_FEED);
        chunks.push(chunk);
      }
      return Buffer.concat(chunks).toString('utf8');
    } finally {
      response.destroy();
    }
  }
  throw new CalendarError(BAD_FEED);
}

const field = value => typeof value === 'string' ? value.trim() : value?.val?.trim() ?? '';

async function expand(text, from) {
  const { sync, expandRecurringEvent } = await import('node-ical');
  const to = new Date(from.getTime() + 48 * 3600_000);
  const events = [];
  const entries = Object.values(sync.parseICS(text));
  if (!entries.some(entry => entry.type === 'VCALENDAR' && entry.version === '2.0')) throw new CalendarError(BAD_FEED);
  for (const event of entries) {
    if (event.type !== 'VEVENT' || event.status === 'CANCELLED' || event.start?.dateOnly) continue;
    for (const item of expandRecurringEvent(event, { from, to, expandOngoing: true })) {
      const { start, end } = item;
      if (item.isFullDay || start.dateOnly || item.event.status === 'CANCELLED' || start >= to || end <= from) continue;
      const location = field(item.event.location ?? event.location);
      if (!location) continue;
      // The map treats tooltip strings as HTML. Keep invitation text inert there too.
      const title = field(item.summary).replaceAll('<', '‹') || 'Busy';
      events.push({ title, location, start: start.toISOString(), end: end.toISOString() });
    }
  }
  return events.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

// A short file can describe millions of recurrences. Keep parsing off the server's
// event loop, bound its lifetime and suppress parser diagnostics containing event data.
if (!isMainThread && workerData?.googleFeed) {
  parentPort.postMessage(await expand(workerData.googleFeed, workerData.from));
}

export async function parseCalendar(text, from = new Date()) {
  text = text.trim();
  if (!/^BEGIN:VCALENDAR\r?\n/i.test(text) || !/\nEND:VCALENDAR$/i.test(text)) throw new CalendarError(BAD_FEED);
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { googleFeed: text, from }, stdout: true, stderr: true, execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 128 },
  });
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new CalendarError(BAD_FEED)), 5000);
      worker.once('message', resolve);
      worker.once('error', () => reject(new CalendarError(BAD_FEED)));
      worker.once('exit', () => {
        clearTimeout(timer);
        reject(new CalendarError(BAD_FEED));
      });
    });
  } finally {
    await worker.terminate();
  }
}

async function settings(file) {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw new CalendarError('Could not read the calendar settings on this Mac.');
  }
}

export async function calendarSettings(file = ENV) {
  try {
    const env = parseEnv(await settings(file));
    // A manually created .env may still have the shell's default permissions.
    if (googleKeys.some(key => env[key]) && ((await stat(file)).mode & 0o777) !== 0o600) await chmod(file, 0o600);
    return env;
  } catch {
    throw new CalendarError('Could not read the private calendar settings on this Mac.');
  }
}

export async function storeCalendarSettings(changes, file = ENV) {
  const current = await settings(file);
  const lines = current.split('\n').filter(line => {
    const key = line.match(/^\s*(?:export\s+)?(\w+)\s*=/)?.[1];
    return !Object.hasOwn(changes, key);
  });
  if (lines.at(-1) === '') lines.pop();
  for (const [key, value] of Object.entries(changes)) {
    if (value) lines.push(`${key}=${value}`);
  }
  try {
    await chmod(file, 0o600).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await writeFile(file, lines.length ? lines.join('\n') + '\n' : '', { mode: 0o600 });
  } catch {
    throw new CalendarError('Could not save the calendar settings on this Mac.');
  }
}

export function createGoogleCalendar({ file = ENV, get = httpsGet } = {}) {
  let cache;
  const address = async () => (await calendarSettings(file)).GOOGLE_CALENDAR_ICAL;
  const load = async url => {
    try {
      return await parseCalendar(await download(url, get));
    } catch {
      throw new CalendarError(BAD_FEED);
    }
  };
  return {
    async status() {
      return { connected: Boolean(await address()) };
    },
    async save(value) {
      const url = googleURL(value);
      const events = await load(url);
      await storeCalendarSettings({ GOOGLE_CALENDAR_ICAL: url.href }, file);
      cache = { url: url.href, at: Date.now(), events: Promise.resolve(events) };
      return { connected: true, count: events.length };
    },
    async remove() {
      await storeCalendarSettings({ GOOGLE_CALENDAR_ICAL: '' }, file);
      cache = undefined;
      return { connected: false };
    },
    async read() {
      const url = await address();
      if (!url) return { ok: false, events: [] };
      try {
        if (cache?.url !== url || Date.now() - cache.at >= 45_000) {
          cache = { url, at: Date.now(), events: load(googleURL(url)) };
        }
        return { ok: true, events: await cache.events };
      } catch {
        return { ok: false, events: [] };
      }
    },
  };
}

export const googleCalendar = createGoogleCalendar();
