import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kmBetween, kmToRoute, leaveBy } from '../lib/geo.mjs';

const route = [[47.60, -122.33], [47.62, -122.33]];

test('a closure beside the road is near, one across town is not', () => {
  assert.ok(kmToRoute([47.61, -122.3302], route) < 0.05);
  assert.ok(kmToRoute([47.61, -122.38], route) > 3);
});

test('distance past the end of the route is measured to the endpoint', () => {
  assert.ok(Math.abs(kmToRoute([47.63, -122.33], route) - kmBetween([47.63, -122.33], [47.62, -122.33])) < 1e-9);
});

test('leave-by subtracts drive time and buffer', () => {
  assert.equal(leaveBy(new Date('2026-12-12T19:00:00Z'), 20, 25).toISOString(), '2026-12-12T18:15:00.000Z');
});
