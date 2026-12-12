import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeKey, saveKey } from '../lib/key.mjs';

const fake = `sk-ant-${'a'.repeat(40)}`;

test('a key is checked, saved owner-only beside other settings, and removed cleanly', async () => {
  const before = process.env.ANTHROPIC_API_KEY;
  const file = join(await mkdtemp(join(tmpdir(), 'key-')), '.env');
  await writeFile(file, 'HOME_ADDRESS=Fremont\n');
  await assert.rejects(saveKey('nope\nX=1', { file, check: () => {} }), /not a Claude API key/);
  await assert.rejects(saveKey(fake, { file, check: () => Promise.reject(Object.assign(new Error(), { status: 401 })) }), /rejected/);
  await saveKey(fake, { file, check: () => {} });
  assert.equal(await readFile(file, 'utf8'), `HOME_ADDRESS=Fremont\nANTHROPIC_API_KEY=${fake}\n`);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  await removeKey({ file });
  assert.equal(await readFile(file, 'utf8'), 'HOME_ADDRESS=Fremont\n');
  if (before) process.env.ANTHROPIC_API_KEY = before;
});
