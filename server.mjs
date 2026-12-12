import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import Anthropic from '@anthropic-ai/sdk';
import { liveFeed } from './lib/feeds.mjs';
import { TripError, briefTrip } from './lib/brief.mjs';

const PORT = Number(process.env.PORT ?? 4173);
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

function send(response, status, body, type = 'application/json') {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function readBody(request) {
  let raw = '';
  for await (const chunk of request) {
    raw += chunk;
    if (raw.length > 2000) throw new TripError('That request is too long.');
  }
  return JSON.parse(raw);
}

createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  try {
    if (request.method === 'GET' && FILES[path]) {
      const [file, type] = FILES[path];
      return send(response, 200, await readFile(new URL(`public/${file}`, import.meta.url)), type);
    }
    if (request.method === 'GET' && path === '/api/live') return send(response, 200, await liveFeed());
    if (request.method === 'POST' && path === '/api/trip') {
      if (request.headers['content-type'] !== 'application/json') return send(response, 415, { error: 'Send JSON.' });
      const { from, to, arrive } = await readBody(request);
      const valid = text => typeof text === 'string' && text.trim().length > 1 && text.length <= 120;
      if (!valid(from) || !valid(to)) throw new TripError('Fill in both From and To.');
      return send(response, 200, await briefTrip({ from: from.trim(), to: to.trim(), arrive }));
    }
    send(response, 404, { error: 'Not found.' });
  } catch (error) {
    if (error instanceof TripError || error instanceof SyntaxError) return send(response, 400, { error: error.message });
    console.error(error.message);
    const noKey = error instanceof Anthropic.AuthenticationError || /authentication|apiKey|api key/i.test(error.message);
    send(response, 502, { error: noKey ? 'Claude is not signed in on the server yet.' : 'A live service did not answer. Try again.' });
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Heads Up at http://127.0.0.1:${PORT}`));
