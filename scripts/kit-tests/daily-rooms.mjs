// Exercise the actual puzzle and the same tick-only playback used to
// verify a daily best. Rendering and the app are covered by daily-ghost.cjs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

globalThis.window = globalThis;
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
const { loadParts } = await import('../../src/gamescroll.js');
await loadParts(['tiles', 'effects', 'rounds', 'pixel', 'replay', 'tick']);
const { default: game } = await import('../../src/games/echo-loop.js');
const { runReplay } = await import('../../src/replay-session.js');
const hash = createHash('sha256').update(readFileSync(new URL('../../src/games/echo-loop.js', import.meta.url))).digest('hex');
globalThis.OffscreenCanvas ??= class { getContext() { return { fillRect() {} }; } };

// Each entry gives the number of ticks and a list of [tick, column, row]
// taps. A tick on its own presses Rewind. In rooms 4 and 6 the runner
// waits beside a door for the other echoes before heading to the exit.
const routes = [
  [285, [[0,8,2], [110], [138,5,6]]],
  [404, [[0,1,1], [103], [131,9,1], [234], [262,5,7]]],
  [679, [[0,1,4], [55], [83,9,1], [293], [321,9,7]]],
  [986, [[0,7,3], [66], [94,5,2], [112,1,1], [255], [283,7,2], [331,9,1], [514], [542,2,3], [784,9,7]]],
  [752, [[0,1,1], [48], [76,1,5], [124], [152,8,2], [284], [312,1,7]]],
  [926, [[0,4,1], [55], [83,4,2], [150,9,1], [254], [282,3,3], [348,1,5], [560], [588,3,3], [654,5,6], [859,9,6]]],
  [1034, [[0,1,4], [55], [83,4,1], [243], [271,9,3], [548], [576,1,7]]],
  [467, [[0,5,5], [36], [64,1,1], [173], [201,9,1], [310], [338,5,7]]],
];
assert.equal(routes.length, game.dailyRoute.rooms);
for (const [room, [ticks, taps]] of routes.entries()) {
  const route = { room, rules: game.dailyRoute.rules };
  const inputs = taps.flatMap(([tick, col, row]) => {
    const [x, y] = col == null ? [151, 167] : [col * 16 + 8, row * 16 + 24];
    return [[tick, 'down', x, y, 0], [tick + 1, 'up', x, y, 0]];
  });
  const { tape, final } = await runReplay(game, { hash, route, ticks, inputs, hz: 0 });
  assert.equal(final.simulation.room, room);
  assert.equal(final.simulation.solved, true, 'Daily room ' + (room + 1));
  assert.equal(final.score, 0);
  assert.equal((await runReplay(game, { hash, tape, hz: 0 })).ok, true);
}
