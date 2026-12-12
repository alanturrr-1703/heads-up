import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, upcoming } from '../lib/day.mjs';
import { keeper } from '../lib/keep.mjs';
import { relevant } from '../lib/feeds.mjs';
import { grounded } from '../lib/brief.mjs';
import { inEffect } from '../lib/when.mjs';
import { runClaude } from '../lib/claude.mjs';
import { claudeCalendar } from '../lib/calendar.mjs';

const dir = mkdtempSync(join(tmpdir(), 'headsup-'));
const log = join(dir, 'claude.log');
const fake = join(dir, 'claude');
writeFileSync(fake, `#!${process.execPath}
let input = '';
process.stdin.on('data', d => (input += d)).on('end', () => {
  require('node:fs').appendFileSync(${JSON.stringify(log)}, process.argv.join(' ') + input);
  console.log(JSON.stringify({ structured_output: { summary: 'ok', events: [] } }));
});
`);
chmodSync(fake, 0o755);
delete process.env.ANTHROPIC_API_KEY;
process.env.TAVILY_API_KEY = 'test';

const inHours = h => new Date(Date.now() + h * 3600_000).toISOString();
const event = (title, location, h) => ({ title, location, start: inHours(h), end: inHours(h + 1) });
const json = body => new Response(JSON.stringify(body));
const home = 'Capitol Hill, Seattle';

test('event titles never leave the machine', async () => {
  process.env.CLAUDE_BIN = fake;
  const sent = [];
  globalThis.fetch = async (url, options = {}) => {
    sent.push(decodeURIComponent(String(url)) + (options.body ?? ''));
    if (String(url).includes('nominatim')) return json([{ lat: '47.61', lon: '-122.33' }]);
    if (String(url).includes('osrm')) return json({ routes: [{ duration: 600, distance: 5000, geometry: { coordinates: [[-122.32, 47.62], [-122.33, 47.61]] }, legs: [] }] });
    return new Response('', { status: 503 });
  };
  const day = await build(upcoming([event('SECRET-ONE', '1 Test St', 3), event('SECRET-TWO', 'Lumen Field', 4)]), home);
  assert.equal(day.events.length, 2);
  assert.ok(sent.some(s => s.includes('1 Test St')));
  const everything = sent.join('\n') + readFileSync(log, 'utf8');
  assert.doesNotMatch(everything, /SECRET/);
});

test('every service down still gives a day, labelled as such', async () => {
  process.env.CLAUDE_BIN = '/usr/bin/false';
  globalThis.fetch = async () => { throw new Error('offline'); };
  const day = await build(upcoming([event('Dinner', 'Pike Place Market, Seattle', 3)]), home);
  assert.equal(day.events.length, 1);
  assert.ok(day.degraded);
  assert.ok(day.events[0].driveMinutes > 0 && Date.parse(day.events[0].leaveBy));
  assert.match(day.events[0].reasons.map(r => r.text).join(' '), /Routing is down.*AI briefing is unavailable/);
  await assert.rejects(build(upcoming([event('x', 'Nowhere Known 123', 3)]), home), /Map lookup/);
});

test('ended events are dropped and ones under way are not destinations', () => {
  const out = upcoming([event('later', 'A', 2), event('over', 'B', -3), event('now', 'C', -0.5), event('call', 'https://zoom.us/j/1', 1)]);
  assert.deepEqual(out.map(e => [e.title, e.underway]), [['now', true], ['later', false]]);
});

test('a cached answer comes back at once, survives failure, and a new key waits', async () => {
  const keep = keeper({ fresh: 0 });
  await keep('a', async () => ({ n: 1 }));
  assert.equal((await keep('a', () => Promise.reject(new Error('down')))).n, 1);
  await new Promise(done => setTimeout(done, 5));
  assert.equal((await keep('a', async () => ({ n: 2, degraded: true }))).n, 1);
  assert.equal((await keep('b', async () => ({ n: 3 }))).n, 3);
});

const noon = new Date('2026-12-12T20:00:00Z'); // Saturday 12:00 in Seattle
const night = new Date('2026-12-13T07:00:00Z'); // Saturday 23:00

test('overnight and future closures do not touch a daytime drive', () => {
  const nightly = 'Ramp closed nightly from 11 p.m. to 5 a.m.';
  assert.equal(inEffect(nightly, noon, noon), false);
  assert.equal(inEffect(nightly, night, night), true);
  assert.equal(inEffect('Closed starting Monday, Dec. 14 through Dec. 18.', noon, noon), false);
  assert.equal(inEffect('Closed until Friday, Dec. 18.', noon, noon), true);
  assert.equal(inEffect('Bridge closed, expected to reopen Dec. 20.', noon, noon), true);
  assert.equal(inEffect('From 10 p.m. Tuesday, Dec. 15 to 5 a.m. Wednesday, the ramp closes.', noon, noon), false);
  assert.equal(inEffect('Beginning Sept. 24, 2021 until further notice.', noon, noon), true);
});

test('web results about another day or city are left out', () => {
  const page = (title, content = '') => ({ title, content, url: 'https://x.test' });
  const kept = relevant([
    page('Seattle events December 12, 2026'),
    page('Seattle market guide'),
    page('Seattle festival', 'March 3, 2026'),
    page('Seattle parade recap', 'December 12, 2025'),
    page('Portland closures', 'near Seattle'),
    page('SR 520 closed overnight Dec. 11-12', 'Seattle'),
  ], noon);
  assert.deepEqual(kept.map(r => r.title), ['Seattle events December 12, 2026', 'Seattle market guide']);
});

test('a web page alone is only ever worth knowing', () => {
  assert.equal(grounded([{ text: 'x', level: 3, sourceIds: ['near1-1'] }], [{ id: 'near1-1' }])[0].level, 1);
});

test('a stuck Claude is cut off, and all-day calendar entries are skipped', async () => {
  const stuck = join(dir, 'stuck');
  writeFileSync(stuck, '#!/bin/sh\nsleep 20\n');
  chmodSync(stuck, 0o755);
  process.env.CLAUDE_BIN = stuck;
  await assert.rejects(runClaude([], '', 300), /did not answer within/);
  const calendar = join(dir, 'calendar');
  const events = [event('timed', 'A', 2), { title: 'all day', location: 'B', start: '2099-01-01', end: '2099-01-02' }];
  writeFileSync(calendar, `#!${process.execPath}\nprocess.stdin.resume().on('end', () => console.log(${JSON.stringify(JSON.stringify({ structured_output: { available: true, events } }))}));\n`);
  chmodSync(calendar, 0o755);
  process.env.CLAUDE_BIN = calendar;
  assert.deepEqual((await claudeCalendar()).events.map(e => e.title), ['timed']);
});
