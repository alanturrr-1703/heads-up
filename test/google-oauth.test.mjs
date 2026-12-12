import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { createGoogleOAuth } from '../lib/google-oauth.mjs';

const client = { clientId: '123-test.apps.googleusercontent.com', clientSecret: 'GOCSPX-test' };
const scope = 'https://www.googleapis.com/auth/calendar.events.readonly';
const redirect = 'http://127.0.0.1:4178/api/google/callback';
const start = Date.parse('2026-12-12T20:00:00Z');
const tokens = { access_token: 'access-example', expires_in: 3600, refresh_token: '1//refresh-example', scope };

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'heads-up-oauth-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, '.env');
  await writeFile(file, 'HOME_ADDRESS=Fremont\n');
  let time = start;
  const calls = [];
  const replies = [];
  const fetch = async (url, options) => {
    calls.push({ url: new URL(url), ...options });
    return replies.shift();
  };
  const open = () => createGoogleOAuth({ file, port: 4178, fetch, now: () => time });
  const google = open();
  const begin = async (values = client) => new URL(await google.begin(values)).searchParams;
  const complete = async () => {
    const state = (await begin()).get('state');
    replies.push(Response.json(tokens));
    await google.callback(new URLSearchParams({ state, code: 'temporary' }));
  };
  return { file, calls, replies, google, open, begin, complete, advance: ms => { time += ms; } };
}

test('desktop consent uses PKCE and one short-lived state, rejecting missing, wrong and repeated values', async t => {
  const { google, calls, replies, advance, begin } = await setup(t);
  const url = new URL(await google.begin(client));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  const params = url.searchParams;
  for (const [key, value] of Object.entries({ client_id: client.clientId, response_type: 'code', redirect_uri: redirect,
    scope, access_type: 'offline', prompt: 'consent', code_challenge_method: 'S256' })) assert.equal(params.get(key), value);
  assert.ok(!url.href.includes(client.clientSecret));
  const state = params.get('state');
  assert.match(state, /^[\w-]{43,}$/);
  const callback = query => google.callback(new URLSearchParams(query));
  for (const query of ['code=X', 'state=no&code=X', 'state=' + state + '&state=no&code=X']) {
    await assert.rejects(callback(query), /state/i);
  }
  assert.equal(calls.length, 0);
  replies.push(Response.json(tokens));
  const valid = { state, code: 'temporary' };
  await callback(valid);
  await assert.rejects(callback(valid), /state/i);
  assert.equal(calls.length, 1);
  const { body, url: target, method } = calls[0];
  assert.equal(target.href, 'https://oauth2.googleapis.com/token');
  assert.equal(method, 'POST');
  const verifier = body.get('code_verifier');
  assert.match(verifier, /^[\w-]{43,128}$/);
  assert.equal(createHash('sha256').update(verifier).digest('base64url'), params.get('code_challenge'));
  for (const [key, value] of Object.entries({ client_id: client.clientId, client_secret: client.clientSecret,
    grant_type: 'authorization_code', code: valid.code, redirect_uri: redirect })) assert.equal(body.get(key), value);
  replies.push(new Response(null));
  await google.signOut();
  const next = (await begin({})).get('state');
  assert.notEqual(next, state);
  advance(11 * 60_000);
  await assert.rejects(callback({ state: next, code: 'expired' }), /state/i);
  assert.equal(calls.length, 2);
});

test('only private settings persist, restart refreshes, sign out removes and revokes the refresh token', async t => {
  const { google, file, open, complete, calls, replies } = await setup(t);
  await assert.rejects(google.begin({ ...client, clientSecret: 'bad\nOTHER=value' }));
  await complete();
  assert.deepEqual(await google.status(), { configured: true, signedIn: true });
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  const settings = async () => parseEnv(await readFile(file, 'utf8'));
  const expected = { HOME_ADDRESS: 'Fremont', GOOGLE_CLIENT_ID: client.clientId, GOOGLE_CLIENT_SECRET: client.clientSecret };
  assert.deepEqual(await settings(), { ...expected, GOOGLE_REFRESH_TOKEN: tokens.refresh_token });
  const restarted = open();
  replies.push(Response.json({ access_token: 'renewed', expires_in: 3600 }), Response.json({ items: [] }));
  assert.deepEqual(await restarted.read(), { ok: true, events: [] });
  assert.equal(calls[1].body.get('grant_type'), 'refresh_token');
  assert.equal(calls[1].body.get('refresh_token'), tokens.refresh_token);
  assert.equal(calls[2].headers.Authorization, 'Bearer renewed');
  replies.push(new Response(null));
  assert.deepEqual(await restarted.signOut(), { revoked: true });
  assert.deepEqual(await settings(), expected);
  assert.deepEqual(await restarted.status(), { configured: true, signedIn: false });
  assert.equal(calls[3].url.href, 'https://oauth2.googleapis.com/revoke');
  assert.equal(calls[3].method, 'POST');
  assert.equal(calls[3].body.get('token'), tokens.refresh_token);
  assert.equal(await restarted.read(), undefined);
});

test('primary calendar paginates timed visits in 48 hours, skips cancellations and keeps map titles inert', async t => {
  const { google, calls, replies, complete, advance } = await setup(t);
  await complete();
  const visit = { summary: '<Meet>', location: ' Hall ', start: { dateTime: '2026-12-12T13:00:00-08:00' },
    end: { dateTime: '2026-12-12T14:00:00-08:00' } };
  replies.push(Response.json({ items: [visit, { ...visit, status: 'cancelled' }, { ...visit, location: '' },
    { ...visit, start: { date: '2026-12-12' } }, { ...visit, end: { dateTime: '2026-12-12T20:00:00Z' } },
    { ...visit, start: { dateTime: '2026-12-14T20:00:00Z' } }], nextPageToken: 'more' }),
  Response.json({ items: [{ ...visit, summary: undefined, location: 'Second' }] }));
  const result = await google.read();
  const times = { start: '2026-12-12T21:00:00.000Z', end: '2026-12-12T22:00:00.000Z' };
  assert.deepEqual(result, { ok: true, events: [
    { ...times, title: '‹Meet>', location: 'Hall' }, { ...times, title: 'Busy', location: 'Second' },
  ] });
  const { url, headers } = calls[1];
  assert.equal(url.origin + url.pathname, 'https://www.googleapis.com/calendar/v3/calendars/primary/events');
  assert.equal(headers.Authorization, 'Bearer ' + tokens.access_token);
  assert.equal(url.searchParams.get('singleEvents'), 'true');
  assert.equal(url.searchParams.get('timeMin'), '2026-12-12T20:00:00.000Z');
  assert.equal(url.searchParams.get('timeMax'), '2026-12-14T20:00:00.000Z');
  assert.equal(calls[2].url.searchParams.get('pageToken'), 'more');
  advance(3600_000);
  replies.push(Response.json({ access_token: 'fresh', expires_in: 3600 }), Response.json({ items: [] }));
  assert.deepEqual(await google.read(), { ok: true, events: [] });
  assert.equal(calls[4].headers.Authorization, 'Bearer fresh');
});

test('failed exchange consumes state, hides provider bodies and never stores a token', async t => {
  const { google, begin, replies, file } = await setup(t);
  const state = (await begin()).get('state');
  replies.push(new Response('private error text', { status: 400 }));
  const query = new URLSearchParams({ state, code: 'private-code' });
  await assert.rejects(google.callback(query), error => !/private/.test(error.message));
  await assert.rejects(google.callback(query), /state/i);
  assert.doesNotMatch(await readFile(file, 'utf8'), /REFRESH_TOKEN/);
});

test('401 retries once with a fresh token, failed revocation still signs out locally', async t => {
  const { google, replies, complete, calls } = await setup(t);
  await complete();
  replies.push(new Response(null, { status: 401 }), Response.json({ access_token: 'replacement', expires_in: 3600 }),
    new Response(null, { status: 401 }));
  assert.deepEqual(await google.read(), { ok: false, events: [] });
  assert.equal(calls.length, 4);
  replies.push(new Response(null, { status: 503 }));
  assert.deepEqual(await google.signOut(), { revoked: false });
  assert.equal((await google.status()).signedIn, false);
});

test('credentials supplied in .env become owner-only and work without another paste', async t => {
  const { google, begin, file } = await setup(t);
  await writeFile(file, `GOOGLE_CLIENT_ID=${client.clientId}\nGOOGLE_CLIENT_SECRET=${client.clientSecret}\n`);
  assert.deepEqual(await google.status(), { configured: true, signedIn: false });
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  const query = await begin({});
  assert.equal(query.get('client_id'), client.clientId);
  assert.equal(query.has('client_secret'), false);
});

test('denied consent, missing offline grant and extra scopes never connect the calendar', async t => {
  const { google, begin, replies, calls } = await setup(t);
  const denied = new URLSearchParams({ state: (await begin()).get('state'), error: 'access_denied' });
  await assert.rejects(google.callback(denied));
  await assert.rejects(google.callback(denied), /state/i);
  assert.equal(calls.length, 0);
  for (const response of [{ ...tokens, refresh_token: undefined }, { ...tokens, scope: scope + ' email' }]) {
    replies.push(Response.json(response));
    const state = (await begin({})).get('state');
    await assert.rejects(google.callback(new URLSearchParams({ state, code: 'temp' })));
    assert.equal((await google.status()).signedIn, false);
  }
});
