import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutDay } from '../web/timeline.js';

const stop = (leave, start, end) => ({ leaveBy: `2026-12-12T${leave}:00-08:00`, start: `2026-12-12T${start}:00-08:00`, end: end && `2026-12-12T${end}:00-08:00` });

test('a stop you must leave for early drops to a second row', () => {
  const day = layoutDay([stop('17:10', '17:30', '19:00'), stop('18:45', '19:00', '21:00')]);
  assert.equal(day.rows, 2);
  assert.ok(day.blocks.every(b => b.left >= 0 && b.left + b.width <= 100.001));
  assert.equal(layoutDay([stop('09:40', '10:00'), stop('12:40', '13:00')]).rows, 1);
});
