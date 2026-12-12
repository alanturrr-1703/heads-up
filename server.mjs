import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { liveFeed } from './lib/feeds.mjs';
import { TripError, briefTrip, cityBrief } from './lib/brief.mjs';
import { planDay } from './lib/day.mjs';
import { keyStatus, removeKey, saveKey } from './lib/key.mjs';
import { CalendarError, googleCalendar } from './lib/google.mjs';
import { googleOAuth } from './lib/google-oauth.mjs';

const PORT = Number(process.env.PORT ?? 4173);
const HOME = process.env.HOME_ADDRESS ?? 'Capitol Hill, Seattle';
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

function send(response, status, body, type = 'application/json') {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function readText(request) {
  let raw = '';
  for await (const chunk of request) {
    raw += chunk;
    if (raw.length > 2000) throw new TripError('That request is too long.');
  }
  return raw;
}

async function readBody(request) {
  const raw = await readText(request);
  try {
    return JSON.parse(raw);
  } catch {
    // JSON.parse errors may quote part of a submitted secret.
    throw new TripError('Send valid JSON.');
  }
}

function redirect(response, location) {
  response.writeHead(303, { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  response.end();
}

// All settings update the same .env file. Serialize writes so none get lost.
let settingsQueue = Promise.resolve();
function changeSetting(change) {
  const result = settingsQueue.then(change);
  settingsQueue = result.catch(() => {});
  return result;
}

// Nothing should reach this, but one stray rejection must not take the demo down.
process.on('unhandledRejection', error => console.error(error?.message ?? error));

createServer(async (request, response) => {
  try {
    const { pathname: path, searchParams } = new URL(request.url, 'http://localhost');
    // The API serves calendar data, so answer only to this machine's own address (stops DNS rebinding).
    if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(request.headers.host)) return send(response, 403, { error: 'Open this on 127.0.0.1.' });
    if (request.method === 'GET' && FILES[path]) {
      const [file, type] = FILES[path];
      return send(response, 200, await readFile(new URL(`public/${file}`, import.meta.url)), type);
    }
    if (request.method === 'GET' && path === '/api/live') return send(response, 200, await liveFeed());
    if (request.method === 'GET' && path === '/api/brief') return send(response, 200, await cityBrief());
    if (request.method === 'GET' && path === '/api/day') {
      // The browser's own position, if the person allowed it. Ignored unless it is around Seattle.
      const [lat, lon] = [Number(searchParams.get('lat')), Number(searchParams.get('lon'))];
      const here = lat > 46.8 && lat < 48.4 && lon > -123.2 && lon < -121.4 ? [lat, lon] : undefined;
      return send(response, 200, await planDay({ home: HOME, here, sample: searchParams.has('sample'), source: searchParams.get('source') }));
    }
    if (request.method === 'GET' && path === '/api/google/callback') {
      response.setHeader('Referrer-Policy', 'no-referrer');
      try {
        await changeSetting(() => googleOAuth.callback(searchParams));
        return redirect(response, '/?google=connected');
      } catch {
        return send(response, 400, '<!doctype html><meta charset="utf-8"><title>Heads Up</title><p>Google sign-in failed or expired.</p><a href="/?google=retry">Return to Connect calendar</a>', 'text/html; charset=utf-8');
      }
    }
    if (path === '/api/google/signin') {
      // A plain form can POST from another site. Require this exact local origin.
      if (request.headers.origin !== 'http://' + request.headers.host) return send(response, 403, { error: 'Not allowed.' });
      if (request.method === 'DELETE') return send(response, 200, await changeSetting(googleOAuth.signOut));
      if (request.method !== 'POST' || request.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') {
        return send(response, 415, { error: 'Use the Google sign-in form.' });
      }
      const form = new URLSearchParams(await readText(request));
      const credentials = { clientId: form.get('clientId'), clientSecret: form.get('clientSecret') };
      try {
        return redirect(response, await changeSetting(() => googleOAuth.begin(credentials)));
      } catch {
        return redirect(response, '/?google=setup');
      }
    }
    if (path === '/api/key' || path === '/api/google') {
      const origin = request.headers.origin;
      if (origin && ![`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`].includes(origin)) return send(response, 403, { error: 'Not allowed.' });
      const google = path === '/api/google';
      if (request.method === 'GET') {
        if (!google) return send(response, 200, keyStatus());
        const oauth = await googleOAuth.status();
        return send(response, 200, { ...oauth, connected: oauth.signedIn || (await googleCalendar.status()).connected });
      }
      if (request.method === 'DELETE') return send(response, 200, await changeSetting(google ? googleCalendar.remove : removeKey));
      if (request.method === 'POST' && request.headers['content-type'] === 'application/json') {
        const body = await readBody(request);
        return send(response, 200, await changeSetting(() => google ? googleCalendar.save(body?.url) : saveKey(body?.key)));
      }
    }
    if (request.method === 'POST' && path === '/api/trip') {
      if (request.headers['content-type'] !== 'application/json') return send(response, 415, { error: 'Send JSON.' });
      const { from, to, arrive } = (await readBody(request)) ?? {};
      const valid = text => typeof text === 'string' && text.trim().length > 1 && text.length <= 120;
      if (!valid(from) || !valid(to)) throw new TripError('Fill in both From and To.');
      return send(response, 200, await briefTrip({ from: from.trim(), to: to.trim(), arrive }));
    }
    send(response, 404, { error: 'Not found.' });
  } catch (error) {
    if (error instanceof TripError || error instanceof CalendarError || error instanceof SyntaxError) return send(response, 400, { error: error.message });
    console.error(error.message);
    const claude = error.message.startsWith('Claude');
    send(response, 502, { error: claude ? 'Claude did not answer. Try again in a moment.' : 'A live service did not answer. Try again.' });
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Heads Up at http://127.0.0.1:${PORT}`);
  // Have the first briefing ready before anyone opens the page.
  cityBrief().catch(error => console.error(error.message));
  planDay({ home: HOME, sample: false })
    // An empty calendar means the sample day is what gets shown next, so have that ready too.
    .then(day => day.events.length || planDay({ home: HOME, sample: true }))
    .catch(error => console.error(error.message));
});
