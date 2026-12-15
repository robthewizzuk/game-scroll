import assert from 'node:assert/strict';
import { versionGame } from '../../src/game-version.js';
import { ownedBy, ownedRound, release } from '../../src/kit/cleanup.js';

globalThis.window = globalThis;
globalThis.addEventListener ||= () => {};
const saved = new Map();
let writes = 0, denied = false, unreadable = false;
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem(key) { if (unreadable) throw Error('Read unavailable'); return saved.get(key) ?? null; },
  setItem(key, value) {
    if (denied) throw Error('No storage');
    writes++; saved.set(key, value);
  },
} });
const { startDaily } = await import('../../src/daily-ghost.js');
const date = new Date(2026, 11, 15, 18);
let now = () => date;
function definition(hash = 'a', rules = 1) {
  const def = {
    id: 'test', w: 100, h: 100, tick: 60, dailyRoute: { rooms: 8, rules },
    make() {
      let room = 0, x = 0, finish;
      return {
        reset() { x = 0; finish = 0; },
        challenge(route) { room = route.room; this.route = route; },
        replayFields: ['room', 'x', 'y', 'solved'],
        inspect() { return { x: x + (this.cheat || 0), y: 2, room, solved: x === finish }; },
        down(length) { finish = length; },
        update() { x++; },
      };
    },
  };
  return hash ? versionGame(def, hash.repeat(64)) : def;
}
const def = definition();
const start = (d = def) => {
  const card = { def: d, state: 'playing' };
  card.game = ownedBy(card, () => d.make({}));
  ownedRound(card, () => card.game.reset());
  assert.ok(startDaily(card, { now }));
  return card;
};
function run(card, ticks) {
  const { game, replay } = card;
  for (let i = 0; i < 20; i++) replay.frame(1 / 60, game, 0);
  assert.equal(replay.status().state, 'waiting');
  replay.event('down', ticks, 2, 7621);
  game.down(ticks);
  for (let i = 0; i < ticks; i++) { game.update(); replay.frame(1 / 60, game, 0); }
  assert.equal(replay.status().seconds, ticks / 60);
  return replay.settled();
}
assert.equal(startDaily({ def: definition(null), game: def.make() }), false, 'no hash');
assert.equal(startDaily({ def, game: {} }), false, 'no opt in');
assert.equal(startDaily({ def: { ...def, uses: ['motion'] }, game: def.make() }), false, 'no sensor capture');
const first = start();
assert.equal(first.game.route.ghost, null);
const result = await run(first, 30);
assert.equal(result.state, 'best');
assert.equal(result.best, .5);
assert.equal(writes, 1);
const [key] = saved.keys();
const record = JSON.parse(saved.get(key));
assert.deepEqual(Object.keys(record).sort(), ['day', 'hash', 'path', 'room', 'rules', 'ticks', 'v']);
assert.ok(record.path.length <= 4096);
const again = start();
assert.equal(again.game.route.best, .5);
assert.equal(again.game.route.ghost.at(.5).x, 30);
assert.equal((await run(again, 40)).state, 'finished');
assert.equal((await run(start(), 30)).state, 'finished');
assert.equal(writes, 1);
const changed = start(); changed.game.cheat = 1;
assert.equal((await run(changed, 25)).state, 'mismatch');
assert.equal(writes, 1, 'a changed state cannot replace the real run');
unreadable = true;
assert.equal((await run(start(), 40)).state, 'unavailable');
unreadable = false;
assert.equal(start().game.route.best, .5, 'a failed read cannot overwrite a faster time');
for (const change of [
  c => { c.def.dailyRoute.rules++; },
  c => { c.def = definition('b'); },
  c => { c.game = c.def.make(); },
  c => { versionGame(c.def, 'b'.repeat(64)); },
]) {
  const card = start(definition()), checking = run(card, 23);
  change(card);
  assert.equal((await checking).state, 'interrupted', 'refuse a changed game while verifying');
}
const dropped = start(), pending = run(dropped, 24);
release(dropped);
assert.equal((await pending).state, 'interrupted');
const reset = start(), prev = run(reset, 22);
ownedRound(reset, () => reset.game.reset());
assert.equal((await prev).state, 'interrupted');
assert.equal(writes, 1);
denied = true;
assert.equal((await run(start(), 20)).state, 'unavailable');
denied = false;
assert.equal(start().game.route.best, .5);
assert.equal((await run(start(), 18)).state, 'best');
assert.equal(start().game.route.best, .3);
assert.equal(start(definition('b')).game.route.ghost, null, 'different source');
assert.equal(start(definition('a', 2)).game.route.ghost, null, 'different rules');
const other = start(), midnight = run(other, 15);
date.setDate(date.getDate() + 1);
assert.equal((await midnight).state, 'interrupted');
const tomorrow = start();
assert.notEqual(tomorrow.game.route.room, first.game.route.room);
assert.equal(tomorrow.game.route.ghost, null);
date.setDate(date.getDate() - 1);
saved.set(key, JSON.stringify({ ...record, path: 'g1;10;!,2,b' }));
assert.equal(start().game.route.ghost, null, 'corrupt path');
saved.set(key, JSON.stringify({ ...record, hash: 'b'.repeat(64) }));
assert.equal(start().game.route.ghost, null, 'wrong signature');
saved.set(key, JSON.stringify({ ...record, rules: 3 }));
assert.equal(start().game.route.ghost, null, 'wrong rules');
console.log('daily local ghost ok');
