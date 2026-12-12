// The Claude API key, added from the screen. Kept in .env (gitignored, owner-only) and never sent back.
import { chmod, readFile, writeFile } from 'node:fs/promises';
import Anthropic from '@anthropic-ai/sdk';
import { TripError } from './brief.mjs';

const ENV = new URL('../.env', import.meta.url);

async function saveEnv(key, file) {
  const current = await readFile(file, 'utf8').catch(() => '');
  const lines = current.split('\n').filter(line => line && !line.startsWith('ANTHROPIC_API_KEY='));
  if (key) lines.push(`ANTHROPIC_API_KEY=${key}`);
  await writeFile(file, lines.length ? `${lines.join('\n')}\n` : '', { mode: 0o600 });
  await chmod(file, 0o600);
}

export const keyStatus = () => ({ usingKey: Boolean(process.env.ANTHROPIC_API_KEY) });

const checkWithAnthropic = key => new Anthropic({ apiKey: key, maxRetries: 0, timeout: 10_000 }).models.list({ limit: 1 });

export async function saveKey(value, { check = checkWithAnthropic, file = ENV } = {}) {
  const key = typeof value === 'string' ? value.trim() : '';
  // The shape check also keeps newlines out of the .env file.
  if (!/^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(key)) throw new TripError('That is not a Claude API key. It starts with sk-ant-.');
  try {
    await check(key);
  } catch (error) {
    throw new TripError(error.status === 401 || error.status === 403 ? 'Claude rejected that key.' : 'Could not reach Claude to check the key. Try again.');
  }
  await saveEnv(key, file);
  process.env.ANTHROPIC_API_KEY = key;
  return keyStatus();
}

export async function removeKey({ file = ENV } = {}) {
  await saveEnv('', file);
  delete process.env.ANTHROPIC_API_KEY;
  return keyStatus();
}
