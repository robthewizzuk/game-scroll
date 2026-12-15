// Read-only probes for the 15 December 2026 engine review.
// Run from a checkout root with dependencies installed and dist-games/manifest.json built.
// This process uses an in-memory storage stub. It does not contact a browser or a cloud service.
// The small AST walker describes this catalogue. It is deliberately separate from the production scanner.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseSync } from 'rolldown/utils';

const source = f => import(pathToFileURL(resolve('src', f)));
const read = f => readFileSync(f, 'utf8');
const db = new Map();
let full = false;
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem(key) { return db.get(key) ?? null; },
  setItem(key, val) {
    if (full && key === 'gs_saves') throw new DOMException('Full', 'QuotaExceededError');
    db.set(key, String(val));
  },
} });

async function saveProbes() {
  const { savesFor, localSavesFor, SAVE_MAX } = await source('saves.js');
  const { progress } = await source('kit/progress.js');
  const slot = savesFor('example');
  slot.save({ turn: 1 });
  full = true;
  const accepted = slot.save({ turn: 2 });
  full = false;
  console.log('Quota failure', { accepted, ram: slot.load(), persisted: JSON.parse(db.get('gs_saves')).example.d });
  const old = savesFor('versioned'), current = savesFor({ id: 'versioned', save: { version: 2 } });
  current.save({ turn: 7 });
  const overwrite = old.save({ turn: 4 });
  const before = current.load();
  old.clearSave();
  console.log('Old client', { overwrite, before, afterClear: current.load() });
  // Test only the version guard in the local slot, without an IndexedDB implementation.
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined });
  const v2 = localSavesFor({ id: 'offline', save: { version: 2 } });
  const v1 = localSavesFor('offline');
  v2.saveLocal({ turn: 7 });
  const localOverwrite = v1.saveLocal({ turn: 4 });
  const localBefore = v2.loadLocal();
  v1.clearLocal();
  console.log('Old client local slot in memory', { localOverwrite, localBefore, afterClear: v2.loadLocal() });
  for (const [id, a, b] of [['ab', 1, 2], ['ba', 2, 1]]) {
    for (const d of [a, b]) progress.merge({ saves: { [id]: { t: 100, d } } });
    console.log('Equal timestamps', id, savesFor(id).load());
  }
  const data = { s: '界'.repeat(4000) }, text = JSON.stringify(data);
  console.log('Limit units', { SAVE_MAX, codeUnits: text.length, utf8: Buffer.byteLength(text), accepted: savesFor('unicode').save(data) });
}

async function ownershipProbes() {
  const { ownedBy, release } = await source('kit/cleanup.js');
  const { UI, loadUI } = await source('kit/ui.js');
  const { NavMesh3D, loadNav3D } = await source('kit/nav3d.js');
  const { Mesh, BoxGeometry } = await import('three');
  await Promise.all([loadUI(), loadNav3D()]);
  const owner = {};
  const panel = ownedBy(owner, () => new UI(320, 480, { children: [{ id: 'label' }] }));
  const level = new Mesh(new BoxGeometry(20, 0.2, 20));
  const maps = ownedBy(owner, () => Array.from({ length: 5 }, () => new NavMesh3D([level])));
  const live = () => maps.map(map => !map.gone);
  console.log('Five maps retained by caller', live());
  release(owner);
  console.log('After releasing owner', { maps: live(), uiRoot: !!panel.root });
  for (const map of maps) if (!map.gone) map.destroy();
  if (panel.root) panel.free();
  level.geometry.dispose();
}

// Keep the input sequence in sync with scripts/kit-tests/sculpt-core.mjs.
async function numericProbe() {
  const c = await source('kit/models/sculpt-core.js');
  if (!await c.coreReady) throw Error('The sculptor Wasm failed to load');
  const wasm = c.core();
  let seed = 12345, differences = 0, max = 0, first = null, nonzero = 0;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function value() {
    const k = random();
    return k < .04 ? 0 : k < .06 ? -0 : (random() - .5) * 10 ** (random() * 36 - 18);
  }
  for (let i = 0; i < 300000; i++) {
    const a = value(), b = value();
    value(); // Third coordinate in the hypot test
    random(); random(); random(); random(); // Scale and three coordinates in the field test
    if (a && b) nonzero++;
    const js = Math.atan2(a, b), compiled = wasm.atan2_(a, b);
    if (Object.is(js, compiled)) continue;
    differences++;
    max = Math.max(max, Math.abs(js - compiled));
    first ??= { a, b, js, compiled };
  }
  console.log('atan2', { nonzero, differences, max, first });
}

// Track common literal member and destructuring patterns. Shadowed parameter aliases
// are scoped to their functions. Reassignments and arbitrary data flow are out of scope.
function inspect(file, code) {
  const { program, errors } = parseSync(file, code);
  assert.equal(errors.length, 0, file);
  const paths = new Set(), api = new Set(), unknown = [], seen = new Set();
  const prop = (k, computed) => !computed && k.type === 'Identifier' ? k.name :
    k.type === 'Literal' && typeof k.value === 'string' ? k.value : null;
  function name(n, scope) {
    if (!n) return;
    if (n.type === 'ChainExpression') return name(n.expression, scope);
    if (n.type === 'Identifier') return scope.get(n.name);
    if (n.type === 'MemberExpression') {
      const root = name(n.object, scope), key = prop(n.property, n.computed);
      if (root && key) return root + '.' + key;
    }
  }
  function record(path, optional = false) {
    if (!path) return;
    const [root, part, member] = path.split('.');
    if (root === 'api' && part) api.add(part);
    if (root === 'gs' && part) paths.add(member && !optional ? part + '.' + member : part);
    if (path === 'Math.random') seen.add('random');
  }
  function bind(id, path, scope) {
    if (!id) return;
    if (id.type === 'Identifier') { scope.set(id.name, path); return; }
    if (id.type === 'AssignmentPattern') return bind(id.left, path, scope);
    if (id.type !== 'ObjectPattern') return;
    for (const p of id.properties) {
      if (p.type === 'RestElement') { if (path) unknown.push(p.start); continue; }
      const key = prop(p.key, p.computed), next = path && key ? path + '.' + key : null;
      record(next);
      bind(p.value, next, scope);
    }
  }
  function visit(n, env) {
    if (!n || typeof n !== 'object') return;
    let scope = n.type === 'BlockStatement' ? new Map(env) : env;
    if (['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(n.type)) {
      scope = new Map(env);
      for (const p of n.params) bind(p, p.name === 'api' ? 'api' : null, scope);
    }
    if (n.type === 'VariableDeclarator') {
      const path = name(n.init, scope);
      visit(n.init, scope);
      bind(n.id, path, scope);
      return;
    }
    if (n.type === 'MemberExpression') {
      if (n.computed && !prop(n.property, true) && /^(?:gs(?:\.\w+)?|api)$/.test(name(n.object, scope) || '')) unknown.push(n.start);
      record(name(n, scope), n.optional);
      if (prop(n.property, n.computed) === 'fillText') seen.add('text');
    }
    if (n.type === 'Literal' && /^Arrow(Left|Right|Up|Down)$/.test(n.value)) seen.add('arrows');
    for (const child of Object.values(n)) if (child && typeof child === 'object') visit(child, scope);
  }
  visit(program, new Map([['gs', 'gs'], ['api', 'api'], ['Math', 'Math']]));
  return { paths: [...paths].sort(), api, unknown, seen };
}

async function catalogueProbes() {
  const fixtures = [
    ['const { art } = gs; art.item(1) // gs.physics3d', ['art', 'art.item']],
    ["const { tweak: K } = gs; K('Feel',{});", ['tweak']],
    ['const { art: {face:f} }=gs; f(2)', ['art', 'art.face']],
    ["const A=gs['art'];A.face(2); function x(A){return A.other}", ['art', 'art.face']],
    ['const ms=gs.moves; new ms.Moves();', ['moves', 'moves.Moves']],
    ['const p=gs.prefs?.motion ?? 1', ['prefs']],
    ["// gs.art\nlet c='gs.ar';", []],
  ];
  for (const [s, paths] of fixtures) assert.deepEqual(inspect('fixture.js', s).paths, paths);
  const { games } = JSON.parse(read('dist-games/manifest.json'));
  const { sensorsOf, API_FEATURES, hasAll, gsNeeds } = await source('game-modules.js');
  globalThis.window ??= globalThis;
  globalThis.addEventListener ??= () => {};
  globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
  const { default: gs, loadParts } = await source('gamescroll.js');
  await loadParts();
  const counts = Object.fromEntries(Object.keys(gs).sort().map(key => [key, 0]));
  const stats = { games: games.length, mismatches: 0, save: 0, random: 0, fixed: 0, fixedRandom: 0, text: 0, arrows: 0 };
  for (const { id, needs, meta } of games) {
    const file = 'src/games/' + id + '.js', s = read(file), current = needs['gamescroll.js'] || [];
    const { paths, api, unknown, seen } = inspect(file, s);
    assert.deepEqual(gsNeeds(s), current, 'Rebuild dist-games for ' + id);
    assert.ok(hasAll(gs, paths), id);
    for (const key of new Set(paths.map(x => x.split('.')[0]))) counts[key]++;
    const added = paths.filter(x => !current.includes(x) && !current.some(y => y.startsWith(x + '.')));
    const removed = current.filter(x => !paths.includes(x));
    const features = API_FEATURES.filter(k => api.has(k)).sort();
    const apiChanged = JSON.stringify(features) !== JSON.stringify([...(needs['@api'] || [])].sort());
    const sensorsChanged = JSON.stringify(sensorsOf(paths)) !== JSON.stringify(sensorsOf(current));
    if (unknown.length || added.length || removed.length || apiChanged || sensorsChanged) {
      console.log(id, { added, removed, unknown, apiChanged, sensorsChanged });
      stats.mismatches++;
    }
    if (api.has('save')) stats.save++;
    if (meta.tick) stats.fixed++;
    if (meta.tick && seen.has('random')) stats.fixedRandom++;
    for (const k of seen) stats[k]++;
  }
  console.log('Games per part', JSON.stringify(counts));
  console.log(stats);
}

// Cold, neutral all-games feed. Count declared loading groups in prefixes of
// the real ranker output. This measures possible work, never elapsed time.
async function feedProbes() {
  const { rankQueue } = await source('recommend.js');
  const { rng } = await source('kit/math.js');
  const { games } = JSON.parse(read('dist-games/manifest.json'));
  const file = 'src/gamescroll.js';
  const { program, errors } = parseSync(file, read(file));
  assert.equal(errors.length, 0, file);
  const groups = program.body.flatMap(n => n.declarations || []).find(n => n.id?.name === 'GROUPS').init;
  const parts = groups.properties.find(p => p.key.value === '3d').value.properties.find(p => p.key.name === 'parts');
  const all3D = new Set(parts.value.elements.map(p => p.value));
  const smaller = new Set(['toon', 'bricks', 'hd', 'ar', 'physics3d', 'tabletop', 'THREE']);
  const flags = new Map();
  for (const { id, needs } of games) {
    const used = (needs['gamescroll.js'] || []).map(p => p.split('.')[0]).filter(k => all3D.has(k));
    flags.set(id, used.some(k => !smaller.has(k)) ? 2 : used.length ? 1 : 0);
  }
  const signals = {
    rating: () => 0, mine: () => ({}), seen: () => null, session: () => [],
    global: () => null, hearts: () => 0, now: () => 0,
  };
  const catalogue = games.map(g => g.meta);
  const windows = [1, 2, 6, 8, 14].map(n => ({ n, any3D: 0, world: 0, later3DOnly: 0 }));
  const trials = 10000;
  for (let seed = 1; seed <= trials; seed++) {
    const order = rankQueue(catalogue, catalogue, signals, rng(seed));
    let i = 0, level = 0;
    for (const w of windows) {
      while (i < w.n) level = Math.max(level, flags.get(order[i++].id));
      if (level > 0) w.any3D++;
      if (level === 2) w.world++;
      if (level > 0 && flags.get(order[0].id) === 0) w.later3DOnly++;
    }
  }
  console.log('Neutral feed', { trials, windows });
}

await saveProbes();
await ownershipProbes();
await numericProbe();
await catalogueProbes();
await feedProbes();
