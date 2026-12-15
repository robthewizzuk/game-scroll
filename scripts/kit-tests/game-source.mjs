// The release writer, dev feed, PR sample and example finder must agree even when a game
// renames its imports locally, hides code in a string, or uses a feature with a fallback.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectGame } from '../lib/game-source.mjs';
import { partsOfGame } from '../lib/game-reach.mjs';
import { uses } from '../examples.mjs';
import { withRequirements } from '../build-games.mjs';
import { API_FEATURES, hasAll } from '../../src/game-modules.js';

const paths = src => inspectGame(src).needs['gamescroll.js'] || [];
const api = src => inspectGame(src).needs['@api'] || [];
const game = id => readFileSync(new URL('../../src/games/' + id + '.js', import.meta.url), 'utf8');
const rejects = (src, why) => assert.throws(() => inspectGame(src, 'trial.js'), why);

// Release diagnostics use only the exported game's store leaderboard.
assert.equal(inspectGame('const x = { board: true }; export default { make() {} };').leaderboard, undefined);
assert.deepEqual(inspectGame(`const id = "day", flag = true;
  export default { shop: [{id: 'other'}], id, title: "Day", ["board"]: flag, make() {} }`).leaderboard,
  { id: 'day', title: 'Day' });

// Five root destructures previously missed and two claims made only in comments.
for (const [id, expected] of Object.entries({
  'auction-snipe': ['art', 'art.face', 'art.item', 'art.name'],
  'till-rush': ['art', 'art.face'],
  'sevens-cards': ['art', 'art.face', 'art.name'],
  'card-lanes': ['tweak'], 'sling-smash': ['tweak'],
})) {
  const src = game(id), names = paths(src), hits = uses(id, src), kits = partsOfGame(src);
  for (const key of expected) {
    assert.ok(names.includes(key) && kits.has(key.split('.')[0]) && hits.some(h => h.part === 'gs.' + key), id + ' ' + key);
  }
}
assert.ok(!paths(game('long-shadow')).includes('characters.Reactions'));
assert.ok(!paths(game('tavern-dice')).includes('physics3d'));

const sample = [
  "import /* one */ gs \n from '../gamescroll.js';",
  "const label = '❄️ gs.physics3d api.save() import(\"no.js\")'; // gs.vision",
  "const name = 'art', root = gs, { [name]: { item: draw }, tweak: tune } = root;",
  "const { Physics: Body } = gs[`physics`];",
  "function make(ctx) {",
  "  const p = new Body({});",
  "  p.rope(); draw(); tune();",
  "  const state = ctx, { save: write } = state; write(ctx['load']());",
  "  const label = `gs.vision ${gs.util.clamp(1, 0, 1)}`;",
  "  function local(ctx, gs, p) { ctx.location(); gs.vision.Face(); p.other(); }",
  "  { let draw = () => {}; draw(); }",
  "}",
  "export default { make };",
].join('\n');
const info = inspectGame(sample);
assert.deepEqual(info.imports, ['../gamescroll.js']);
assert.deepEqual(info.needs, { 'gamescroll.js': ['art', 'art.item', 'physics', 'physics.Physics', 'tweak', 'util.clamp'], '@api': ['save', 'load'] });
assert.deepEqual(info.uses, []);
assert.deepEqual(info.examples.filter(e => e.line === 8).map(e => e.part).sort(), ['gs.art.item', 'gs.physics.Physics.rope', 'gs.tweak']);
assert.ok(!info.examples.some(e => e.line === 11 || e.line === 12));
assert.deepEqual(partsOfGame(sample), new Set(['art', 'physics', 'tweak', 'util']));
assert.deepEqual(uses('sample', sample), info.examples);
assert.deepEqual(paths("gs.hd.HD.tier; gs.models.human.need(); gs.palettes.PAL[pal];"), ['hd.HD', 'models.human', 'palettes.PAL']);
assert.deepEqual(paths('function use() { k.face(); } const k = gs.art;'), ['art', 'art.face']);
assert.deepEqual(paths('let k; k = gs.art; k.face();'), ['art', 'art.face']);
assert.deepEqual(paths('let k; ({ art: k } = gs); k.face();'), ['art', 'art.face']);
assert.deepEqual(api('const start = ({loadLocal: read, saveLocal: put}) => put(read()); export default { make: start }'), ['saveLocal', 'loadLocal']);
assert.deepEqual(api('function first(a){const b=a; second(b)} function second({clearSave}) {clearSave()} export default {make:ctx=>first(ctx)}'), ['clearSave']);
assert.deepEqual(api('function make(a){function local(a){a.save()} return a.score(0)}'), []);
assert.deepEqual(api('function make(a){function inner(){return arguments[0]} inner(1); return arguments.length && a.save()}'), ['save']);
rejects('export default {make(...args){ args[0].save() }}', /named parameter/);
rejects('export default {make(){ (()=>arguments[0].save())() }}', /named parameter/);
rejects('function helper(x,...args){args[1].save()} function make(a){helper(1,2,a)}', /named parameter/);
rejects('function make(a){a.save();a={}}', /parameter changes value/);
assert.deepEqual(api("const def={make(ctx){ctx.save()}}; export {def as 'default'}"), ['save']);
rejects("const def={make(ctx){ctx.location()}}; export {def as 'default'}", /add location/);
assert.deepEqual(api('function start(x){x.save()} export default {...opts, make: a=>start(a,...extra)}'), ['save']);
rejects('function start(x){x.location()} export default {make: a=>start(...[],a)}', /before any spread/);
rejects('const opts={make(ctx){ctx.location()}}; export default {make(){},...opts}', /put make after/);
rejects('const k=String("make"); export default {make(){},[k]:a=>a.location()}', /put make after/);
rejects('function launch(ctx){ctx.location()} export default {get make(){return launch}}', /statically named/);
rejects('const game={make(){}};const alias=game;alias.make=a=>a.location();export default game', /replacing/);
rejects('const game={make(){}};game[which]=a=>a.location();export default game', /replacing/);
assert.deepEqual(api('const game={make(x){x.load()}};game.title="Changed";export default game'), ['load']);

// Availability checks must guard the method itself. An optional receiver can still exist
// on a phone missing its method. Optional sensor access still needs disclosure and preloading.
assert.deepEqual(api('api?.save({}); api.load?.(null);'), ['save']);
assert.deepEqual(api('api.save?.({}); api.save({});'), ['save']);
// Previous readers can run the v2 boards using their explicit completion
// fallback. The function's optional marker is not an extra required API.
for (const id of ['tower-four', 'carrom']) assert.deepEqual(api(game(id)), ['save', 'load', 'clearSave'], id);
assert.deepEqual(paths('gs.prefs?.motion ?? 1'), ['prefs']);
assert.deepEqual(paths('gs.device?.startMic()'), ['device.startMic']);
const optional = inspectGame("const {device: d} = gs; d['startCamera']?.(); gs.device.tilt?.(); api.ahead?.() ?? null;");
assert.deepEqual(optional.needs, { 'gamescroll.js': ['device'] });
assert.deepEqual(optional.optional, ['api.ahead', 'gs.device.startCamera', 'gs.device.tilt']);
assert.deepEqual(optional.uses, ['camera', 'motion']);
assert.deepEqual(inspectGame('const {device:{startMic:listen}}=gs; listen();').uses, ['mic']);
const location = inspectGame("const level = 'coarse';\nexport default { location: level, make({ watchLocation: watch }) { watch(); } };");
assert.deepEqual(location.needs, { '@api': ['watchLocation'] });
assert.equal(location.locationLine, 2);
assert.equal(location.location, 'coarse');
rejects("const decoy = {location:'coarse'}; export default {make(p){p['location']?.()}}", /add location/);
rejects("export default {make(){},location:'street'}", /location must be/);
rejects('const {ar:{ARView:View}}=gs; new View(); // v.input() and v.calibrating', /AR games must/);
assert.deepEqual(inspectGame('const v = new gs.ar.ARView(); if(!v.calibrating) v.input?.();').uses, ['camera', 'motion']);

// Refuse an ambiguous requirement at the source line. Never silently publish a partial list.
for (const src of ['gs[x]', 'const a = gs.device; a[x]()', 'const {[x]: y}=gs', 'api[x]()', "let k='device'; k='vision'; gs[k]"])
  rejects(src, /fixed property name/);
for (const src of ['const copy={...gs}', 'const { ...rest }=gs', 'let k=gs.art; k=gs.device', 'const x = gs.art; const box={x}', 'function make(a){return ()=>a}', 'const k=flag?gs.device:gs.art'])
  rejects(src, /alias|properties/);
for (const src of ["import {gs} from '../gamescroll.js'", "import x from '../gamescroll.js'", "import 'third-party'", "import '../wallet.js'", "import './other.js'", "import('../other.js')", "export * from '../app.js'", "require('third-party')"])
  rejects(src, /import|re-export|require/);
rejects('// ❄️\nconst missing = ;', /trial\.js:2:/);
rejects('api.future()', /register/);

// The v1 reader walks the existing module and @api paths and ignores extra metadata.
// Keep a previous client lacking a new method and a same-name behavioural change.
const old = { 'gamescroll.js': { prefs: {} }, '@api': { save: true } };
const accepts = needs => Object.entries(needs).every(([key, names]) => !!old[key] && hasAll(old[key], names));
assert.ok(!accepts(inspectGame('gs.prefs.future()').needs));
assert.ok(accepts(inspectGame('gs.prefs.future?.() ?? 1').needs));
assert.ok(accepts(inspectGame('api.future?.() ?? 1').needs));
const save = inspectGame('api.save({})').needs;
assert.ok(accepts(save));
assert.throws(() => withRequirements(save, ['futureBehavior']), /unregistered/);
API_FEATURES.push('futureBehavior');
try {
  const upgraded = withRequirements(save, ['futureBehavior', 'save']);
  assert.deepEqual(upgraded['@api'], ['save', 'futureBehavior']);
  assert.ok(!accepts(upgraded));
  assert.ok(accepts(save));
} finally { API_FEATURES.pop(); }
