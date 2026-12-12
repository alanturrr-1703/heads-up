// One door to Claude. With ANTHROPIC_API_KEY set it uses the API; without it, the Claude Code CLI
// already signed in on this machine. Switching later means adding the key to .env, nothing else.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-opus-5-5';

let client;

async function viaApi(system, content, schema) {
  client ??= new Anthropic();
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

function viaCli(system, content, schema) {
  // No tools, MCP servers, hooks or memory: text from public feeds can only ever become words.
  const args = [
    '-p', '--safe-mode', '--strict-mcp-config', '--tools', '', '--disable-slash-commands', '--no-session-persistence',
    '--model', MODEL, '--effort', 'low', '--output-format', 'json',
    '--system-prompt', system, '--json-schema', JSON.stringify(schema),
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { cwd: tmpdir(), env, timeout: 90_000 });
    let out = '';
    let errors = '';
    child.stdout.on('data', data => (out += data));
    child.stderr.on('data', data => (errors += data));
    child.stdin.on('error', () => {});
    child.on('error', error => reject(new Error(`Claude did not start: ${error.message}`)));
    child.on('close', code => {
      try {
        const result = JSON.parse(out);
        if (result.is_error || !result.structured_output) throw new Error(result.result || 'no answer');
        resolve(result.structured_output);
      } catch (error) {
        reject(new Error(`Claude did not answer (CLI exit ${code}): ${error.message} ${errors.slice(0, 200)}`));
      }
    });
    child.stdin.end(content);
  });
}

export const askClaude = (system, content, schema) => (process.env.ANTHROPIC_API_KEY ? viaApi : viaCli)(system, content, schema);
