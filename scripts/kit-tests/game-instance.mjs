// A bundled retry must reset a game's module-scope variables, as a fresh
// streamed evaluation does, without tying a world to the catalogue.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gameInstance } from '../lib/game-instance.mjs';

const head = "import gs from '../gamescroll.js';\n";
const file = 'test-game.js';
const body = head + `// Unicode in the hint and comments 🐋
const __gsDefinition = 'a';
let world;
export default /* split line */
{ era: 'board', make: () => world, title: 'Méduse', resize: () => __gsDefinition };
world = { steps: 0, size: gs.size }; // code after the export`;
const code = gameInstance(body, file);
assert(code && code.includes('let world;'));
const src = code.replace("'../gamescroll.js'", "'data:text/javascript,export default {size:7}'");
const bundle = await import('data:text/javascript,' + encodeURIComponent(src));
const one = bundle.__gsCopy();
one.make().steps++;
assert.equal(one.make().steps, 1);
assert.equal(one.resize(), 'a');
for (const next of [bundle.default, bundle.__gsCopy()]) {
  assert.notEqual(next.make(), one.make());
  assert.deepEqual(next.make(), { steps: 0, size: 7 });
  assert.equal(next.title, 'Méduse');
}
for (const extra of ['export const x = 1;', 'await Promise.resolve();', 'import other from "./extra.js";']) {
  assert.equal(gameInstance(body + '\n' + extra, file), null);
}
assert.equal(gameInstance(body.replace("'board'", "'pocket'"), file), null);
const flat = body.replace("'board'", "'pocket'") + '\nexport function resize() { return ++world.steps; }';
const maker = gameInstance(flat, file, { maker: true });
const copied = await import('data:text/javascript,' + encodeURIComponent(
  maker.replace("'../gamescroll.js'", "'data:text/javascript,export default {size:9}'")));
assert.equal(copied.resize(), 1);
assert.equal(copied.default.make().steps, 1, 'the original helper still reads the exported game');
assert.deepEqual(copied.__gsCopy().make(), { steps: 0, size: 9 }, '2D recordings have independent module state');
for (const id of ['block-fit', 'echo-loop', 'merge-drop', 'spell-school', 'pocket-kart']) {
  const path = 'src/games/' + id + '.js';
  assert(gameInstance(readFileSync(path, 'utf8'), path, { maker: true }), id);
}
for (const id of ['carrom', 'long-shadow', 'parcel-dash', 'solis-bay']) {
  const path = 'src/games/' + id + '.js';
  assert(gameInstance(readFileSync(path, 'utf8'), path), id);
}
