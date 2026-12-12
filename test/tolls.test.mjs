import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tollsOn } from '../lib/tolls.mjs';

test('the 520 bridge is a toll, the same road past the bridge is not', () => {
  assert.deepEqual(tollsOn([{ ref: 'SR 520', line: [[47.643, -122.30], [47.638, -122.22]] }]), ['SR 520 bridge toll']);
  assert.deepEqual(tollsOn([{ ref: 'SR 520', line: [[47.66, -122.13], [47.67, -122.12]] }]), []);
});

test('a surface street over the tunnel is not the tunnel', () => {
  assert.deepEqual(tollsOn([{ ref: '', line: [[47.60, -122.335], [47.615, -122.345]] }]), []);
});
