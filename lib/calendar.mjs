// Reads this Mac's Calendar through a tiny signed helper app, so macOS asks for consent once.
import { execFile } from 'node:child_process';
import { access, copyFile, mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const app = join(root, '.cache', 'Heads Up.app');
const binary = join(app, 'Contents', 'MacOS', 'calendar-reader');
const output = join(root, '.cache', 'calendar.json');

async function build() {
  try {
    await access(binary);
  } catch {
    await mkdir(join(app, 'Contents', 'MacOS'), { recursive: true });
    await copyFile(join(root, 'lib', 'calendar-Info.plist'), join(app, 'Contents', 'Info.plist'));
    await run('swiftc', ['-O', join(root, 'lib', 'calendar.swift'), '-o', binary], { timeout: 120_000 });
    await run('codesign', ['--force', '--sign', '-', app]);
  }
}

async function read() {
  if (process.platform !== 'darwin') return { ok: false, events: [] };
  await build();
  // Never serve the last run's events if the helper dies without writing.
  await rm(output, { force: true });
  await run('open', ['-W', '-n', app, '--args', output], { timeout: 90_000 });
  const data = JSON.parse(await readFile(output, 'utf8'));
  return { ok: data.ok, events: data.events ?? [] };
}

let cache;

/** Re-read at most every 45 seconds, so a new event shows up within a minute. */
export function readCalendar() {
  // While a read is still running (say, waiting on the consent box), everyone shares it.
  if (cache && Date.now() - cache.at < 45_000) return cache.promise;
  const entry = { at: Infinity };
  entry.promise = read().then(
    result => {
      entry.at = Date.now();
      return result;
    },
    error => {
      cache = undefined;
      console.error(`Calendar failed: ${error.message}`);
      return { ok: false, events: [] };
    },
  );
  cache = entry;
  return entry.promise;
}

/** A made-up day for people without events. The screen always labels it as a sample. */
export function sampleCalendar(now = new Date()) {
  const first = new Date(now.getTime() + 3 * 3600_000);
  first.setMinutes(0, 0, 0);
  const at = minutes => new Date(first.getTime() + minutes * 60_000).toISOString();
  return {
    ok: true,
    events: [
      { title: 'Dinner', location: 'Pike Place Market, Seattle', start: at(0), end: at(75) },
      { title: 'Show', location: 'Climate Pledge Arena, 334 1st Avenue North, Seattle', start: at(90), end: at(240) },
      { title: 'Pick up a friend', location: 'Seattle-Tacoma International Airport', start: at(19 * 60), end: at(20 * 60) },
    ],
  };
}
