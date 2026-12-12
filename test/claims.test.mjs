import { test } from 'node:test';
import assert from 'node:assert/strict';
import { grounded } from '../lib/brief.mjs';

const feed = [{ id: 'a', severity: 1 }, { id: 'wxalert-0', severity: 3 }];

test('unsupported claims are dropped and the most serious comes first', () => {
  const out = grounded([
    { text: 'minor', level: 1, sourceIds: ['a'] },
    { text: 'made up', level: 3, sourceIds: ['nope'] },
    { text: 'storm', level: 1, sourceIds: ['wxalert-0'] },
  ], feed);
  assert.deepEqual(out.map(c => [c.text, c.level]), [['storm', 3], ['minor', 1]]);
});
