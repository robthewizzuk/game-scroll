// An optimized Studio and a store app both set import.meta.env.PROD.
// Exercise the real Vite replacements in memory, with no app output.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { build } from 'vite';

const entry = resolve(import.meta.dirname, 'actor-fixture.js');
const source = `
  import { ActorBudget, Crowd } from '../../src/kit/ai.js';
  import { ownedRound, release } from '../../src/kit/cleanup.js';
  import { actorSnapshots } from '../../src/kit/actor-inspect.js';
  const card = {};
  const [budget, crowd] = ownedRound(card, () => [new ActorBudget(), new Crowd({ link: false })]);
  crowd.add(3, 7);
  crowd.update(1/60);
  let calls = 0;
  budget.update(1/60, [{ id: 9 }], { perceive() { calls++; return 'wait'; } });
  const read = () => import.meta.env.MODE === 'bundled' ? actorSnapshots(card) : [];
  export const result = {
    calls, traces: [budget.trace, crowd.trace], saved: Object.hasOwn(budget.rows.get(9), 'decision'),
    groups: read().map(g => [g.name, g.tick, g.agents[0].decision]),
  };
  release(card);
  export const after = read();
`;
for (const mode of ['bundled', 'production']) {
  const [{ output }] = await build({
    mode, configFile: false, logLevel: 'error',
    build: { write: false, lib: { entry, formats: ['es'] }, rolldownOptions: { output: { codeSplitting: false } } },
    plugins: [{
      name: 'actor-fixture',
      resolveId(id) { if (id === entry) return entry; },
      load(id) { if (id === entry) return source; },
    }],
  });
  const js = output.find(c => c.type === 'chunk');
  const { result, after } = await import('data:text/javascript;base64,' + Buffer.from(js.code).toString('base64'));
  const inspect = mode === 'bundled';
  assert.equal(js.code.includes('lastJob'), inspect, 'only Studio should ship the steering snapshot');
  assert.equal(js.code.includes('goal blocked'), inspect, 'only Studio should classify a failed route');
  assert.deepEqual(result, {
    calls: 1, traces: [inspect, inspect], saved: inspect,
    groups: inspect ? [['Actors', 1, 'wait'], ['Crowd', 1, '']] : [],
  }, mode);
  assert.deepEqual(after, [], 'release drops all inspection groups');
}
