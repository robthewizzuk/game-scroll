// Kit test part "pick-games": node scripts/kit-test.mjs pick-games   (every part: npm run kit-test)
// The PR check's sample of games for shared code (scripts/pick-games.mjs --changed, scripts/lib/game-reach.mjs): a
// change plays the games it reaches, a change every game reaches plays every style, and nothing is missed because
// src/gamescroll.js was read wrong.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { partMap, partsOfGame, reached, gameUses, gameFiles } = await import('../lib/game-reach.mjs');
const PICK = fileURLToPath(new URL('../pick-games.mjs', import.meta.url)), ROOT = fileURLToPath(new URL('../../', import.meta.url));
const pick = (...files) => execFileSync(process.execPath, [PICK, '3', ...(files.length ? ['--changed', ...files] : [])], { cwd: ROOT, encoding: 'utf8' }).trim().split(/\s+/).filter(Boolean);
const src = id => readFileSync(new URL(`../../src/games/${id}.js`, import.meta.url), 'utf8');

// (read by scripts/lib/game-reach.mjs as text: named here so that kit-test --changed runs this part when they change)
for (const u of [new URL('../../src/gamescroll.js', import.meta.url), new URL('../../src/gs-3d.js', import.meta.url), new URL('../../src/gs-action.js', import.meta.url),
  new URL('../../src/gs-light.js', import.meta.url), new URL('../../src/gs-view.js', import.meta.url), new URL('../../src/gs-world.js', import.meta.url),
  new URL('../../src/gs-play.js', import.meta.url), new URL('../../src/gs-smart.js', import.meta.url)]) assert.ok(readFileSync(u, 'utf8').length > 0);

// every part of gs is found, with its module, and every part a game names is one of them (else a change to it would
// play none of the games that use it)
{
  const { parts, group } = partMap();
  for (const p of ['sound', 'gfx', 'physics', 'brains', 'tick', 'prefs', 'hd', 'toon', 'city', 'models', 'props', 'ai', 'combat', 'cards', 'hear', 'sketch', 'icons'])
    assert.ok(parts[p]?.size > 0, `gs.${p} has the files it is made of (${parts[p]?.size})`);
  assert.equal(group.city, '3d'); assert.equal(group.combat, 'action'); assert.equal(group.sound, 'core');
  assert.ok(parts.toon.has('src/kit/toon3d.js') && parts.bricks.has('src/kit/bricks.js') && parts.tabletop.has('src/kit/tabletop.js'));
  assert.ok(parts.city.has('src/kit/town3d.js') && parts.characters.has('src/kit/reactions.js') && parts.destruction.has('src/kit/structure.js'), 'the second module of each combined part is included');
  for (const file of ['src/gs-light.js', 'src/gs-view.js', 'src/gs-world.js', 'src/gs-3d.js']) {
    const r = reached([file]);
    assert.ok(!r.all && r.groups.has('3d') && gameUses(src('bumper-bowl'), r) && !gameUses(src('stack'), r), file);
  }
  assert.ok(parts.city.has('src/kit/city.js') && parts.hd.has('src/kit/hd3d.js') && parts.physics.has('src/kit/physics2d.js'), 'each part reaches its own module');
  assert.ok(!parts.brains.has('src/kit/hd3d-gpu.js'), 'a 2D part does not reach the 3D renderer that src/kit/gpu.js loads only for a 3D view');
  const unknown = new Set();
  for (const f of gameFiles()) for (const p of partsOfGame(src(f.slice(0, -3)))) if (!(p in parts)) unknown.add(`${f}: gs.${p}`);
  assert.deepEqual([...unknown], [], 'every part a game names is known');
}

// what reaches what
{
  assert.match(reached(['src/gamescroll.js']).all, /every game/, 'gamescroll.js is loaded for every game');
  assert.match(reached(['src/main.js']).all, /app's/, 'the app reaches every game');
  const city = reached(['src/kit/city.js']);
  assert.ok(!city.all && city.parts.has('city') && !city.parts.has('gfx'), 'the city kit reaches gs.city, not the 2D drawing');
  assert.equal(reached(['src/gamescroll.d.ts', 'src/detail-tour.js']).parts.size, 0, 'the types and the test tour reach no game');
  assert.ok(gameUses(src('solis-bay'), city) && !gameUses(src('long-shadow'), city) && !gameUses(src('pup-school'), city), 'Solis Bay uses the city kit, Long Shadow and Pup School do not');
}

// the sample
{
  const all = pick(), app = pick('src/main.js'), city = pick('src/kit/city.js'), none = pick('src/gamescroll.d.ts');
  assert.ok(all.length >= 20 && all.every(id => gameFiles().includes(id + '.js')), `the whole sample is drawn from current games (${all.length})`);
  assert.deepEqual(app, all, 'a change to the app plays the whole sample');
  assert.ok(city.length > 0 && city.length < all.length && city.includes('solis-bay') && !city.includes('pup-school'), `a city change plays the games that reach it (${city.join(' ')})`);
  assert.deepEqual(none, [], 'a change to the types alone plays no game');
}

// Large catalogue changes spread the expensive checks without losing or duplicating any game.
{
  const deal = (...args) => execFileSync(process.execPath, [PICK, '--deal', 'auto', ...args],
    { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').map(line => line.split(' '));
  const ids = gameFiles().map(f => f.slice(0, -3));
  const jobs = deal(...ids, ids[0], '--edited', ...ids);
  assert.equal(jobs.length, 16);
  assert.deepEqual(jobs.flat().sort(), [...ids].sort());
  assert.deepEqual(deal('stack', '--edited', 'stack'), [['stack']]);
  const small = ids.filter(id => !/era:/.test(src(id))).slice(0, 14);
  assert.ok(deal(...small, '--edited', ...small).length > deal(...small).length);
}
