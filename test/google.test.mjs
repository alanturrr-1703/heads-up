import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { createGoogleCalendar, parseCalendar, publicLookup } from '../lib/google.mjs';

const fake = 'https://calendar.google.com/calendar/ical/demo%40example.invalid/private-test/basic.ics';
const from = new Date('2026-03-07T16:00:00Z');
const calendar = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0',
  ...events.flatMap(fields => ['BEGIN:VEVENT', ...fields, 'END:VEVENT']), 'END:VCALENDAR', ''].join('\r\n');
const daily = ['UID:one', 'SUMMARY:Morning', 'LOCATION:First',
  'DTSTART;TZID=America/Los_Angeles:20260301T090000', 'DTEND;TZID=America/Los_Angeles:20260301T100000', 'RRULE:FREQ=DAILY'];

test('Google expands a series across daylight saving and keeps only timed places inside 48 hours', async () => {
  const feed = calendar(daily,
    ['UID:all', 'DTSTART;VALUE=DATE:20260308', 'DTEND;VALUE=DATE:20260309', 'LOCATION:Office', 'RRULE:FREQ=DAILY'],
    ['UID:cancel', 'STATUS:CANCELLED', 'DTSTART:20260307T200000Z', 'DTEND:20260307T210000Z', 'LOCATION:Office'],
    ['UID:no-place', 'DTSTART:20260307T200000Z', 'DTEND:20260307T210000Z'],
    ['UID:ongoing', 'DTSTART:20260307T153000Z', 'DTEND:20260307T163000Z', 'LOCATION:Hall\\, Seattle'],
    ['UID:ended', 'DTSTART:20260307T150000Z', 'DTEND:20260307T160000Z', 'LOCATION:Office']);
  const events = await parseCalendar(feed, from);
  assert.deepEqual(events.map(e => e.start), ['2026-03-07T15:30:00.000Z', '2026-03-07T17:00:00.000Z', '2026-03-08T16:00:00.000Z']);
  assert.deepEqual(events[0], { title: 'Busy', location: 'Hall, Seattle', start: '2026-03-07T15:30:00.000Z', end: '2026-03-07T16:30:00.000Z' });
});

test('Google honors exceptions, moved visits and cancelled instances', async () => {
  const moved = ['UID:one', 'RECURRENCE-ID;TZID=America/Los_Angeles:20260308T090000',
    'SUMMARY:Moved', 'LOCATION:Second', 'DTSTART:20260308T190000Z', 'DTEND:20260308T193000Z'];
  const series = [...daily, 'EXDATE;TZID=America/Los_Angeles:20260307T090000'];
  assert.deepEqual(await parseCalendar(calendar(series, moved), from),
    [{ title: 'Moved', location: 'Second', start: '2026-03-08T19:00:00.000Z', end: '2026-03-08T19:30:00.000Z' }]);
  assert.deepEqual(await parseCalendar(calendar(series, [...moved, 'STATUS:CANCELLED']), from), []);
});

test('empty feeds are valid, incomplete feeds fail, and titles cannot insert map markup', async () => {
  assert.deepEqual(await parseCalendar(calendar(), from), []);
  await assert.rejects(parseCalendar(calendar(daily).replace('END:VEVENT', ''), from));
  const [event] = await parseCalendar(calendar(['UID:markup', 'SUMMARY:<b>Visit</b>', 'LOCATION:Hall',
    'DTSTART:20260307T170000Z', 'DTEND:20260307T180000Z']), from);
  assert.doesNotMatch(event.title, /</);
  assert.match(event.title, /Visit/);
});

function reply(statusCode, body, headers = {}) {
  return (url, options, onResponse) => {
    assert.equal(url.protocol, 'https:');
    assert.equal(options.lookup, publicLookup);
    assert.ok(options.signal instanceof AbortSignal);
    const response = Object.assign(Readable.from([Buffer.from(body)]), { statusCode, headers });
    queueMicrotask(() => onResponse(response));
    return new EventEmitter();
  };
}

async function settings(t) {
  const dir = await mkdtemp(join(tmpdir(), 'google-cal-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, '.env');
  await writeFile(file, 'HOME_ADDRESS=Fremont\n');
  return file;
}

test('save verifies first, returns only status and count, reuses the read, and removes only its own setting', async t => {
  const file = await settings(t);
  const at = h => new Date(Date.now() + h * 3600_000).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z/, 'Z');
  const feed = calendar(['UID:next', 'LOCATION:Hall', 'RRULE:FREQ=DAILY', 'DTSTART:' + at(2), 'DTEND:' + at(3)]);
  let calls = 0;
  const get = (...args) => {
    calls++;
    return reply(200, feed)(...args);
  };
  const google = createGoogleCalendar({ file, get });
  assert.deepEqual(await google.status(), { connected: false });
  const saved = await google.save(fake);
  assert.deepEqual(saved, { connected: true, count: 2 });
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.ok((await readFile(file, 'utf8')).includes(fake));
  assert.equal((await google.read()).events.length, 2);
  assert.equal(calls, 1);
  const restarted = createGoogleCalendar({ file, get });
  assert.ok((await restarted.read()).ok);
  assert.equal(calls, 2);
  const broken = createGoogleCalendar({ file, get: reply(200, '<html>not a feed</html>') });
  await assert.rejects(broken.save(fake.replace('test', 'replacement')), /calendar/i);
  assert.ok((await readFile(file, 'utf8')).includes(fake));
  assert.deepEqual(await google.remove(), { connected: false });
  assert.equal(await readFile(file, 'utf8'), 'HOME_ADDRESS=Fremont\n');
  assert.deepEqual(await google.read(), { ok: false, events: [] });
});

test('a Google redirect rechecks the destination and keeps one deadline for the whole transfer', async t => {
  const file = await settings(t);
  const signals = [];
  const get = (...args) => {
    signals.push(args[1].signal);
    return signals.length === 1
      ? reply(302, '', { location: fake.replace('-test', '-other') })(...args)
      : reply(200, calendar())(...args);
  };
  assert.deepEqual(await createGoogleCalendar({ file, get }).save(fake), { connected: true, count: 0 });
  assert.equal(signals.length, 2);
  assert.equal(signals[0], signals[1]);
});

test('never request untrusted addresses, even via redirects, or write secrets on failure', async t => {
  const file = await settings(t);
  for (const url of [fake.replace('https:', 'http:'), fake.replace('calendar.google.com', 'localhost'),
    fake.replace('calendar.google.com', 'calendar.google.com.evil.invalid'), fake.replace('calendar.google.com', '127.0.0.1'),
    fake.replace('calendar.google.com', '[::1]'), fake.replace('calendar.google.com', '169.254.169.254'),
    fake.replace('calendar.google.com', '10.1.2.3'), fake.replace('calendar.google.com', 'username@calendar.google.com'),
    fake + '\nOTHER=1', fake + '#fragment', fake.replace('private-test', 'public')]) {
    let calls = 0;
    const google = createGoogleCalendar({ file, get: (...args) => {
      calls++;
      return reply(302, '', { location: url })(...args);
    } });
    await assert.rejects(google.save(url));
    assert.equal(calls, 0);
    await assert.rejects(google.save(fake));
    assert.equal(calls, 1);
  }
  for (const get of [reply(403, fake), reply(200, 'x'.repeat(8 * 1024 * 1024 + 1)),
    reply(200, calendar(), { 'content-length': '99999999' }), () => { throw new Error(fake); }]) {
    const google = createGoogleCalendar({ file, get });
    await assert.rejects(google.save(fake), error => !error.message.includes('private-test'));
  }
  assert.equal(await readFile(file, 'utf8'), 'HOME_ADDRESS=Fremont\n');
});

test('the socket lookup rejects private DNS answers and returns the checked public IP', async () => {
  const lookup = address => new Promise((resolve, reject) => {
    publicLookup('calendar.google.com', {}, (err, ip) => err ? reject(err) : resolve(ip),
      (host, options, cb) => cb(null, address, address.includes(':') ? 6 : 4));
  });
  for (const ip of ['127.0.0.1', '10.0.0.1', '169.254.0.2', '192.168.1.1', '172.17.0.1', '::1', '::ffff:127.0.0.1', 'fc00::1', 'fe80::1']) {
    await assert.rejects(lookup(ip));
  }
  assert.equal(await lookup('8.8.8.8'), '8.8.8.8');
});
