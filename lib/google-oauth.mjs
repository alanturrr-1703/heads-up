import { createHash, randomBytes } from 'node:crypto';
import { CalendarError, calendarSettings, storeCalendarSettings } from './google.mjs';

const SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly';
const TOKEN = 'https://oauth2.googleapis.com/token';
const EVENTS = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const FAILED = 'Google sign-in failed. Check the Desktop app client and try again.';
const random = () => randomBytes(32).toString('base64url');

function visit(item, from, to) {
  const start = Date.parse(item.start?.dateTime);
  const end = Date.parse(item.end?.dateTime);
  const location = item.location?.trim();
  if (item.status === 'cancelled' || !location || !(start < to && end > from && end > start)) return;
  // Leaflet interprets tooltip strings as HTML.
  const title = item.summary?.trim().replaceAll('<', '‹') || 'Busy';
  return { title, location, start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}

export function createGoogleOAuth({ file, port = Number(process.env.PORT ?? 4173), fetch = globalThis.fetch, now = Date.now } = {}) {
  const redirect = `http://127.0.0.1:${port}/api/google/callback`;
  const settings = () => calendarSettings(file);
  const store = changes => storeCalendarSettings(changes, file);
  const post = (url, data) => fetch(url, {
    method: 'POST', body: new URLSearchParams(data), redirect: 'error', signal: AbortSignal.timeout(10_000),
  });
  let pending;
  let access;

  async function status() {
    const env = await settings();
    return {
      configured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
      signedIn: Boolean(env.GOOGLE_REFRESH_TOKEN),
    };
  }

  async function begin({ clientId, clientSecret }) {
    const env = await settings();
    if (env.GOOGLE_REFRESH_TOKEN) throw new CalendarError('Sign out before switching accounts.');
    const replacing = Boolean(clientId || clientSecret);
    const id = replacing ? clientId?.trim() : env.GOOGLE_CLIENT_ID;
    const secret = replacing ? clientSecret?.trim() : env.GOOGLE_CLIENT_SECRET;
    if (!id || !/^[\w-]{1,300}\.apps\.googleusercontent\.com$/.test(id) || !secret || !/^[\w.-]{1,300}$/.test(secret)) {
      throw new CalendarError('Paste the client ID and secret from your Desktop app.');
    }
    if (replacing) await store({ GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret });
    const state = random();
    const verifier = random();
    pending = { state, verifier, id, expires: now() + 10 * 60_000 };
    const params = new URLSearchParams({
      client_id: id, redirect_uri: redirect, response_type: 'code', scope: SCOPE,
      access_type: 'offline', prompt: 'consent', state, code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    });
    return 'https://accounts.google.com/o/oauth2/v2/auth?' + params;
  }

  async function exchange(env, grant) {
    const response = await post(TOKEN, {
      client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...grant,
    });
    if (!response.ok) throw new CalendarError(FAILED);
    const data = await response.json();
    if (!data.access_token || !(data.expires_in > 0) || (data.scope && data.scope !== SCOPE)) throw new CalendarError(FAILED);
    return data;
  }

  function remember(data, refresh) {
    access = { token: data.access_token, refresh, expires: now() + data.expires_in * 1000 - 60_000 };
    return access.token;
  }

  async function callback(query) {
    const attempt = pending;
    if (!attempt || query.getAll('state').length !== 1 || query.get('state') !== attempt.state || now() >= attempt.expires) {
      throw new CalendarError('Invalid or expired sign-in state. Start again from Connect calendar.');
    }
    pending = undefined; // Consume before any asynchronous work, including failed exchanges.
    if (query.has('error') || query.getAll('code').length !== 1 || !query.get('code')) throw new CalendarError(FAILED);
    try {
      const env = await settings();
      if (env.GOOGLE_CLIENT_ID !== attempt.id || env.GOOGLE_REFRESH_TOKEN) throw new CalendarError(FAILED);
      const data = await exchange(env, {
        grant_type: 'authorization_code', code: query.get('code'), code_verifier: attempt.verifier, redirect_uri: redirect,
      });
      if (!data.refresh_token || !/^[\w.~+/=-]+$/.test(data.refresh_token)) throw new CalendarError(FAILED);
      await store({ GOOGLE_REFRESH_TOKEN: data.refresh_token });
      remember(data, data.refresh_token);
    } catch {
      // Never include provider bodies, codes, or parsing errors in browser responses or logs.
      throw new CalendarError(FAILED);
    }
  }

  async function read() {
    const env = await settings();
    const refresh = env.GOOGLE_REFRESH_TOKEN;
    if (!refresh) return undefined; // The private iCal link may be in use instead.
    try {
      const renew = async () => remember(await exchange(env, { grant_type: 'refresh_token', refresh_token: refresh }), refresh);
      let token = access?.refresh === refresh && access.expires > now() ? access.token : await renew();
      const from = now();
      const to = from + 48 * 3600_000;
      const params = new URLSearchParams({
        timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(),
        singleEvents: 'true', orderBy: 'startTime', fields: 'nextPageToken,items(status,summary,location,start,end)',
      });
      const events = [];
      const signal = AbortSignal.timeout(15_000);
      let retried = false;
      while (true) {
        const response = await fetch(EVENTS + '?' + params, {
          headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal,
        });
        if (response.status === 401 && !retried) {
          retried = true;
          token = await renew();
          continue;
        }
        if (!response.ok) throw new CalendarError(FAILED);
        const page = await response.json();
        for (const item of page.items ?? []) {
          const event = visit(item, from, to);
          if (event) events.push(event);
        }
        if (!page.nextPageToken) break;
        params.set('pageToken', page.nextPageToken);
      }
      if ((await settings()).GOOGLE_REFRESH_TOKEN !== refresh) return { ok: false, events: [] };
      return { ok: true, events };
    } catch {
      return { ok: false, events: [] };
    }
  }

  async function signOut() {
    pending = access = undefined;
    const token = (await settings()).GOOGLE_REFRESH_TOKEN;
    if (!token) return { revoked: true };
    await store({ GOOGLE_REFRESH_TOKEN: '' });
    try {
      return { revoked: (await post('https://oauth2.googleapis.com/revoke', { token })).ok };
    } catch {
      return { revoked: false };
    }
  }

  return { status, begin, callback, read, signOut };
}

export const googleOAuth = createGoogleOAuth();
