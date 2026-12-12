import assert from 'node:assert/strict';
import { test } from 'node:test';
import { webSearch } from '../lib/feeds.mjs';

process.env.TAVILY_API_KEY = 'test';
const date = new Date('2026-12-12T20:00:00Z');
const query = 'Climate Pledge Arena Seattle parking closures December 12 2026';
const page = n => ({ url: `https://arena.test/${n}`, title: 'Seattle parking December 12', content: `Snippet ${n}` });

function tavily(t, results, extract) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return url.endsWith('/search') ? Response.json({ results }) : extract();
  });
  return calls;
}

test('venue passages follow search order, even when Extract answers in reverse', async t => {
  const passage = 'Seattle parking at the north entrance. '.repeat(24);
  const calls = tavily(t, [
    { ...page(0), title: 'Portland parking' }, page(1), page(2), page(3),
  ], () => Response.json({ results: [
    { url: page(2).url, raw_content: '<b>Seattle</b>  garage opens at noon.' },
    { url: page(1).url, raw_content: passage },
  ] }));
  const timeouts = t.mock.method(AbortSignal, 'timeout');
  const items = await webSearch(query, 'near2', 'event', { date });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, 'https://api.tavily.com/extract');
  assert.deepEqual(calls[1].body.urls, [page(1).url, page(2).url]);
  assert.equal(calls[1].body.query, query);
  assert.equal(calls[1].body.chunks_per_source, 1);
  assert.equal(timeouts.mock.calls.at(-1).arguments[0], 4000);
  assert.deepEqual(items[0], {
    id: 'near2-1', kind: 'event', severity: 1, title: page(1).title,
    detail: passage.slice(0, 700), source: 'arena.test', url: page(1).url,
  });
  assert.deepEqual(items.slice(1).map(i => i.detail), ['Seattle garage opens at noon.', 'Snippet 3']);
});

test('parking news keeps the missing source and upgrades only the matching URL', async t => {
  const calls = tavily(t, [page(1), page(2)], () => Response.json({
    failed_results: [{ url: page(1).url, error: 'Unavailable' }],
    results: [{ url: page(2).url, raw_content: 'Seattle garage opens at noon.' }],
  }));
  const items = await webSearch(query, 'park', 'parking', { date, time_range: 'week' });
  assert.equal(calls[0].body.time_range, 'week');
  assert.deepEqual(items.map(i => i.detail), ['Snippet 1', 'Seattle garage opens at noon.']);
});

test('a Seattle title dated today cannot revive stale, overnight or out-of-town passages', async t => {
  const passages = ['Seattle closure December 10, 2026', 'Seattle overnight closure', 'Portland garage', '  ', null];
  const calls = tavily(t, [page(1)], () => Response.json({
    results: [{ url: page(1).url, raw_content: passages.shift() }],
  }));
  for (let i = 0; i < 5; i++) {
    const [item] = await webSearch(query, 'event-near', 'event', { date });
    assert.equal(item.detail, 'Snippet 1');
  }
  assert.equal(calls.length, 10);
});

test('failed, malformed and empty extractions preserve the original snippet', async t => {
  const replies = [
    () => { throw new DOMException('Timed out', 'TimeoutError'); },
    () => new Response('', { status: 503 }),
    () => new Response('bad json'),
    () => Response.json({ results: [] }),
    () => Response.json({ results: [null] }),
  ];
  const calls = tavily(t, [page(1)], () => replies.shift()());
  for (let i = 0; i < 5; i++) {
    const [item] = await webSearch(query, 'near1', 'event', { date });
    assert.equal(item.detail, 'Snippet 1');
  }
  assert.equal(calls.length, 10);
});

test('citywide events and empty venue searches skip Extract', async t => {
  const calls = tavily(t, [page(1)], () => Response.json({ results: [] }));
  await webSearch(query, 'event', 'event', { date });
  await webSearch(query, 'near1', 'event', { date: new Date('2026-12-20T20:00:00Z') });
  assert.equal(calls.length, 2);
});
