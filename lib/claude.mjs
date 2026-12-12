// One door to Claude. With ANTHROPIC_API_KEY set it uses the API; without it, the Claude Code CLI
// already signed in on this machine. Switching later means adding the key to .env, nothing else.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-opus-5-5';
const TIMEOUT = 45_000;

let client;

async function viaApi(system, content, schema) {
  // The SDK waits ten minutes by default, far longer than anyone watching the screen.
  // The key can be added or changed from the screen while the server runs.
  if (client?.apiKey !== process.env.ANTHROPIC_API_KEY) client = new Anthropic({ timeout: TIMEOUT, maxRetries: 0 });
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 8000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content }],
  });
  if (response.stop_reason !== 'end_turn') throw new Error(`Claude stopped early: ${response.stop_reason}`);
  return JSON.parse(response.content.find(block => block.type === 'text').text);
}

/** Runs the signed-in claude CLI and returns what it printed. Never outlives the time limit. */
export function runClaude(args, input, ms) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  // The CLI always uses its own sign-in: an API key would cut it off from the account's connectors.
  delete env.ANTHROPIC_API_KEY;
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { cwd: tmpdir(), env });
    let out = '';
    let errors = '';
    // Rejects here too: a helper process holding the pipes open would delay 'close' for ever.
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Claude did not answer within ${ms / 1000} s`));
    }, ms);
    child.stdout.on('data', data => (out += data));
    child.stderr.on('data', data => (errors += data));
    child.stdin.on('error', () => {});
    child.on('error', error => {
      clearTimeout(timer);
      reject(new Error(`Claude did not start: ${error.message}`));
    });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ out, errors, code });
    });
    child.stdin.end(input);
  });
}

async function viaCli(system, content, schema) {
  // No tools, MCP servers, hooks or memory: text from public feeds can only ever become words.
  const args = [
    '-p', '--safe-mode', '--strict-mcp-config', '--tools', '', '--disable-slash-commands', '--no-session-persistence',
    '--model', MODEL, '--effort', 'low', '--output-format', 'json',
    '--system-prompt', system, '--json-schema', JSON.stringify(schema),
  ];
  const { out, errors, code } = await runClaude(args, content, TIMEOUT);
  try {
    const result = JSON.parse(out);
    if (result.is_error || !result.structured_output) throw new Error(result.result || 'no answer');
    return result.structured_output;
  } catch (error) {
    throw new Error(`Claude did not answer (CLI exit ${code}): ${error.message} ${errors.slice(0, 200)}`);
  }
}

export function askClaude(system, content, schema) {
  if (!process.env.ANTHROPIC_API_KEY) return viaCli(system, content, schema);
  // A key with no credit or no access must not blank the screen while the sign-in still works.
  return viaApi(system, content, schema).catch(error => {
    console.error(`Claude API failed, using the Claude Code sign-in: ${error.message}`);
    return viaCli(system, content, schema);
  });
}
