import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const mcp = fileURLToPath(new URL('../mcp.mjs', import.meta.url));
const cli = fileURLToPath(new URL('../replay.mjs', import.meta.url));
const requests = [
  { id: 1, method: 'tools/list' },
  ...[{ file: 'case.json', set: [12] }, { file: 'case.js' }, { file: 'case.json', hz: 0 }, {}].map((args, i) =>
    ({ id: 2 + i, method: 'tools/call', params: { name: 'replay_case', arguments: args } })),
  { id: 6, method: 'tools/call', params: { name: 'play_and_watch', arguments: { id: 'echo-loop', record: 'yes' } } },
  ...[{ frames: 0 }, { taps: -1 }, { changes: ['--out'] }, { id: 'tilt-maze', record: true }].map((args, i) =>
    ({ id: 7 + i, method: 'tools/call', params: { name: 'play_and_watch', arguments: { id: 'echo-loop', ...args } } })),
];
const input = requests.map(q => JSON.stringify({ jsonrpc: '2.0', ...q })).join('\n') + '\n';
const lines = execFileSync(process.execPath, [mcp], { input, encoding: 'utf8' }).trim().split('\n');
const replies = new Map(lines.map(line => { const { id, result } = JSON.parse(line); return [id, result]; }));
assert.equal(replies.size, requests.length);
const tool = replies.get(1).tools.find(t => t.name === 'replay_case');
assert.deepEqual(tool.inputSchema.required, ['file']);
assert.equal(replies.get(1).tools.find(t => t.name === 'play_and_watch').inputSchema.properties.record.type, 'boolean');
for (let i = 2; i <= requests.length; i++) assert.equal(replies.get(i).isError, true);
assert.match(replies.get(10).content[0].text, /without sensor and location/, 'blocked before browser setup');
const malformed = spawnSync(process.execPath, [cli, 'echo-loop', '--set', 'Feel.speed={"x":3}'], { encoding: 'utf8' });
assert.equal(malformed.status, 1);
assert.match(malformed.stderr, /number, boolean/);
console.log('replay tool discovery and malformed cases ok');
