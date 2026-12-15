// Kit test part "texts": node scripts/kit-test.mjs texts   (every part: npm run kit-test)
// Shader text kept between starts (src/kit/texts.js). The real thing is proved in a browser on WebGPU
// (scripts/texts-check.cjs); here its rules are checked with a made-up builder that has three's stages.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { TEXTS, TEXT_STATS, keepTexts, _t } = await import('../../src/kit/texts.js');

// three.js: the revision the store was proved on is the one installed (after an update of three, prove it again:
// npm run build:bundled && node scripts/texts-check.cjs --all, then set TEXTS.proved)
{
  const rev = JSON.parse(readFileSync(new URL('../../node_modules/three/package.json', import.meta.url), 'utf8')).version.split('.')[1];
  assert.equal(TEXTS.proved, rev, `three.js is now r${rev}: the kept shader texts were proved on r${TEXTS.proved}, and stay off until they are proved again (scripts/texts-check.cjs --all, then TEXTS.proved in src/kit/texts.js)`);
}

// the build's code version (vite.config.js codeVersion): any shared file counts, a game does not
{
  const { codeVersion } = await import('../../vite.config.js'), read = f => readFileSync(f, 'utf8');
  const now = codeVersion(), plus = name => codeVersion(f => read(f) + (f.endsWith(name) ? '\n// a line more' : ''));
  assert.match(JSON.parse(now.__GS_CODE__), /^[0-9a-f]{16}$/);
  assert.deepEqual(codeVersion(), now, 'the same from the same files');
  for (const f of ['kit/hd3d.js', 'kit/texts.js', 'kit/models/wear.js', 'main.js', 'gamescroll.js']) assert.notEqual(plus(f).__GS_CODE__, now.__GS_CODE__, `a line added to src/${f} is another version`);
}

// a made-up builder with three's stages: setup makes the nodes, analyze and generate register what takes a slot,
// and the text is written from the constants
const N = (type, o = {}) => ({ isNode: true, type, updateType: 'none', updateBeforeType: 'none', updateAfterType: 'none', name: '', ...o });
let writes = 0;
class Builder {
  constructor(parts, material = { type: 'MeshStandardMaterial', roughness: .5, metalness: 0, side: 0, transparent: false }) {
    if (parts.madeFrom) parts = parts.madeFrom;   // (made again from its object and its renderer, as three makes one)
    Object.assign(this, { parts, material, object: { type: 'Mesh', receiveShadow: true, madeFrom: parts }, geometry: { attributes: { position: { itemSize: 3, array: new Float32Array(3) } } }, camera: {}, context: {}, scene: {} });
    this.renderer = R0;
    this.nodes = new Set(); this.sequentialNodes = new Set(); this.flowNodes = { vertex: [], fragment: [] };
    this.uniforms = { index: 0, made: [] }; this.attributes = []; this.bufferAttributes = []; this.chaining = [];
    this.updateNodes = []; this.updateBeforeNodes = []; this.updateAfterNodes = [];
    this.buildStage = null; this.shaderStage = null; this.sorted = false; this.objectSpecific = false; this.hardwareClipping = false;
  }
  setBuildStage(s) { this.buildStage = s; } setShaderStage(s) { this.shaderStage = s; }
  getUniformFromNode(n, type, stage, name = null) { for (const u of this.uniforms.made) if (u.node === n) return u; const u = { name: name || 'nodeUniform' + this.uniforms.index, type, node: n, stage: stage ?? this.shaderStage }; this.uniforms.index++; this.uniforms.made.push(u); return u; }
  getAttribute(name, type) { for (const a of this.attributes) if (a.name === name) return a; const a = { name, type }; this.attributes.push(a); return a; }
  getBufferAttributeFromNode(n, type, name = null) { for (const a of this.bufferAttributes) if (a.node === n) return a; const i = this.uniforms.index++, a = { name: name || 'nodeAttribute' + i, type, node: n }; this.bufferAttributes.push(a); return a; }
  sortBindingGroups() { this.sorted = true; }
  get uniformGroups() { return { object: { uniforms: this.uniforms.made.filter(u => u.type !== 'texture').map(u => ({ name: u.name, nodeUniform: u })) } }; }
  getBindings() { return [{ name: 'object', bindings: [{ isNodeUniformsGroup: true, visibility: 7, uniforms: this.uniforms.made.filter(u => u.type !== 'texture').map(u => ({ name: u.name + (this.parts.firstBy || ''), nodeUniform: u })) }, ...this.uniforms.made.filter(u => u.type === 'texture').map(u => ({ isSampledTexture: true, visibility: this.parts.vis || (u.stage === 'vertex' ? 1 : 2) }))] }]; }
  buildUpdateNodes() { for (const n of this.nodes) if (n.updateType !== 'none') this.updateNodes.push(n); for (const n of this.sequentialNodes) { if (n.updateBeforeType !== 'none') this.updateBeforeNodes.push(n); if (n.updateAfterType !== 'none') this.updateAfterNodes.push(n); } }
  _stages() {
    for (const n of this.parts.nodes) this.nodes.add(n);
    this.flowNodes.fragment.push(this.parts.nodes[this.parts.nodes.length - 1]);
    return [['analyze', this.parts.analyze], ['generate', this.parts.generate]];
  }
  _code() { writes++; this.sortBindingGroups(); this.vertexShader = 'v:' + this.attributes.map(a => a.name).join(); this.fragmentShader = 'f:' + [...this.nodes].filter(n => n.isConstNode).map(n => n.value).join() + ':' + this.uniforms.made.map(u => u.name).join() + (this.parts.salt || ''); this.buildUpdateNodes(); }
  build() { for (const [st, f] of this._stages()) { this.setBuildStage(st); this.setShaderStage('fragment'); f?.(this); } this.setBuildStage(null); this.setShaderStage(null); this._code(); return this; }
  async buildAsync() { for (const [st, f] of this._stages()) { this.setBuildStage(st); this.setShaderStage('fragment'); f?.(this); await null; } this.setBuildStage(null); this.setShaderStage(null); this._code(); return this; }
}
const W = { REVISION: TEXTS.proved, WGSLNodeBuilder: Builder }, dev = { features: new Set(['a']), limits: {}, addEventListener(k, f) { this.onErr = f; } };
const R0 = { getRenderTarget: () => null, getMRT: () => null, backend: { device: dev } };
TEXTS.code = 'test'; TEXTS.audit = 0;
keepTexts(R0, W);
assert.equal(TEXT_STATS.off, '', 'the store is on');
const outOf = b => JSON.stringify([b.vertexShader, b.fragmentShader, b.sorted, b.uniforms.made.map(u => [u.name, u.type, u.stage, [...b.nodes].indexOf(u.node)]), b.attributes, b.bufferAttributes.map(a => [a.name, a.type, [...b.nodes].indexOf(a.node)]), b.updateNodes.map(n => [...b.nodes].indexOf(n)), b.uniforms.index]);

// a shader's parts: a uniform colour, a constant, a picture, a list of numbers a point, a node updated each frame
const tex = (o = {}) => ({ isTexture: true, minFilter: 1006, magFilter: 1006, wrapS: 1001, type: 1009, format: 1023, colorSpace: '', image: { width: 64 }, ...o });
const graph = (o = {}) => {
  const colour = N('UniformNode', { isInputNode: true, nodeType: 'color', value: { isColor: true, r: o.r ?? 1, g: 0, b: 0 } }), k = N('ConstNode', { isInputNode: true, isConstNode: true, nodeType: 'float', value: o.k ?? .5 });
  const map = N('TextureNode', { isInputNode: true, nodeType: 'vec4', value: tex(o.tex) }), time = N('UniformNode', { isInputNode: true, nodeType: 'float', value: o.t ?? 0, updateType: 'frame' });
  const buf = N('BufferAttributeNode', { isBufferAttributeNode: true, bufferType: 'vec3', value: new Float32Array(o.n ?? 6) }), inner = N('ConstNode', { isInputNode: true, isConstNode: true, nodeType: 'float', value: o.inner ?? 2 });
  const mul = N('OperatorNode', { op: '*', aNode: colour, bNode: k, cNode: inner }), out = N('OperatorNode', { op: '+', aNode: mul, bNode: map, cNode: time, dNode: buf });
  return { nodes: [colour, k, map, time, buf, mul, out], colour, k, map, time, buf, inner };
};
const early = o => { const g = graph(o); return { ...g, salt: o?.salt, generate: b => { b.getUniformFromNode(g.colour, 'color', 'fragment'); b.getAttribute('position', 'vec3'); b.getUniformFromNode(g.map, 'texture', 'fragment', 'map'); b.getBufferAttributeFromNode(g.buf, 'vec3'); b.getUniformFromNode(g.time, 'float', 'vertex'); } }; };

// the first build is three's own, and is kept; the same parts again take the kept text and register the same things in the same order
{
  const a = new Builder(early()).build(); assert.equal(writes, 1); assert.equal(TEXT_STATS.kept, 1, 'kept');
  const b = new Builder(early()).build();
  assert.equal(writes, 1, 'the second build wrote nothing'); assert.equal(TEXT_STATS.hits, 1); assert.equal(TEXT_STATS.early, 1, 'and skipped the checking too');
  assert.equal(outOf(b), outOf(a), 'a replay gives three what the real build gave it');
  assert.equal(b.buildStage, null); assert.equal(b.shaderStage, null);
  const c = await new Builder(early()).buildAsync(); assert.equal(writes, 1); assert.equal(outOf(c), outOf(a), 'the same through three\'s build in steps');
}
// what a text is written from is in the fingerprint; what is only filled in each frame is not
{
  const hits = TEXT_STATS.hits, same = o => { const w = writes; new Builder(early(o)).build(); return writes === w; };
  assert.ok(same({ r: .2 }), 'a uniform\'s value: the same text'); assert.ok(same({ t: 99 }), 'the time: the same text'); assert.ok(same({ n: 600 }), 'a longer list of points: the same text');
  assert.ok(same({ tex: { image: { width: 2048 } } }), 'a bigger picture: the same text');
  assert.equal(TEXT_STATS.hits, hits + 4);
  assert.ok(!same({ k: .75 }), 'another constant: another text'); assert.ok(!same({ inner: 3 }), 'another constant in a node not built yet: another text');
  assert.ok(!same({ tex: { minFilter: 1003, magFilter: 1003 } }), 'a picture filtered another way: another text'); assert.ok(!same({ tex: { isDepthTexture: true } }), 'a depth picture: another text');
  const w = writes; new Builder(early(), { type: 'MeshStandardMaterial', roughness: .9, metalness: 0, side: 0, transparent: false }).build(); assert.equal(writes, w, 'a material\'s amount is a uniform');
  new Builder(early(), { type: 'MeshStandardMaterial', roughness: .5, metalness: .3, side: 0, transparent: false }).build(); assert.equal(writes, w + 1, 'a material\'s switch going on is another text');
  new Builder(early(), { type: 'MeshStandardMaterial', roughness: .5, metalness: 0, side: 2, transparent: false }).build(); assert.equal(writes, w + 2, 'so is its side');
  const b = new Builder(early()); b.geometry.attributes.position = { itemSize: 3, array: new Int16Array(3), normalized: true }; b.build(); assert.equal(writes, w + 3, 'points held as short whole numbers: another text');
  const made = () => { const x = new Builder(early()); x._stages(); return x; }, p = _t.print(made()), q = _t.print(made());
  assert.equal(p[0], q[0], 'the same parts made twice: the same fingerprint (no id, no order of making, in it)');
}
// a node three makes while it checks and gives a slot while it writes: kept at the later stop too
{
  const mk = () => { const g = graph({ k: 31 }), late = N('UniformNode', { isInputNode: true, nodeType: 'float', value: 1 }); return { ...g, analyze: b => { b.nodes.add(late); }, generate: b => { b.getUniformFromNode(late, 'float', 'fragment'); b.getUniformFromNode(g.colour, 'color', 'fragment'); } }; };
  const was = { ...TEXT_STATS }, a = new Builder(mk()).build(), w = writes, b = new Builder(mk()).build();
  assert.equal(writes, w, 'not written again'); assert.equal(TEXT_STATS.early, was.early, 'at the later stop'); assert.equal(outOf(b), outOf(a));
}
// what the writing leaves on a node is put back by a replay (three marks a picture's node "compared" while it writes, and reads the mark later)
{
  const mk = () => { const g = graph({ k: 21 }); return { ...g, generate: b => { b.getUniformFromNode(g.map, 'texture', 'fragment', 'map'); g.map._samplerComparison = true; g.buf.name = 'nodeAttribute7'; } }; };
  const a = mk(), b = mk(), w = (new Builder(a).build(), writes); new Builder(b).build();
  assert.equal(writes, w, 'used'); assert.equal(b.map._samplerComparison, true, 'the mark is on the replayed node'); assert.equal(b.buf.name, 'nodeAttribute7');
  const mk2 = () => { const g = graph({ k: 22 }); return { ...g, generate: b => { g.map.helper = N('ConstNode'); } }; };
  const u = TEXT_STATS.unfit; new Builder(mk2()).build(); assert.equal(TEXT_STATS.unfit, u + 1, 'a node given another node while the text is written: never kept'); assert.match(TEXT_STATS.unfits.join(), /helper was given a node/);
  class Thing {}
  const mk3 = () => { const g = graph({ k: 23 }); g.map.reference = new Thing(); return { ...g, generate: b => { g.time.value = 5; g.colour.value = { isColor: true, r: 0, g: 1, b: 0 }; g.map.reference = new Thing(); } }; };
  const k = TEXT_STATS.kept; new Builder(mk3()).build(); assert.equal(TEXT_STATS.kept, k + 1, 'an input filled in meanwhile, or a link moved to another thing of its kind, is not a change');
}
// a uniform three makes while it checks: kept at the later stop (the writing is skipped, the checking is not)
{
  const mk = () => { const g = graph({ k: 11 }), late = N('UniformNode', { isInputNode: true, nodeType: 'float', value: 1 }); return { ...g, analyze: b => { b.nodes.add(late); b.getUniformFromNode(late, 'float', 'fragment'); }, generate: b => { b.getUniformFromNode(g.colour, 'color', 'fragment'); } }; };
  const was = { ...TEXT_STATS }, a = new Builder(mk()).build(), w = writes, b = new Builder(mk()).build();
  assert.equal(writes, w, 'not written again'); assert.equal(TEXT_STATS.hits, was.hits + 1); assert.equal(TEXT_STATS.early, was.early, 'at the later stop'); assert.equal(outOf(b), outOf(a));
}
// a uniform three makes while it writes, or a node whose updates begin then: never kept, always three's own build
{
  const mk = () => { const g = graph({ k: 12 }), late = N('UniformNode', { isInputNode: true, nodeType: 'float', value: 1 }); return { ...g, generate: b => { b.nodes.add(late); b.getUniformFromNode(late, 'float', 'fragment'); } }; };
  const was = { ...TEXT_STATS }; new Builder(mk()).build(); const w = writes; new Builder(mk()).build();
  assert.equal(writes, w + 1, 'written each time'); assert.equal(TEXT_STATS.unfit, was.unfit + 2); assert.equal(TEXT_STATS.kept, was.kept);
  const mk2 = () => { const g = graph({ k: 13 }); return { ...g, generate: b => { g.k.updateType = 'render'; } }; };
  new Builder(mk2()).build(); const w2 = writes; new Builder(mk2()).build(); assert.equal(writes, w2 + 1, 'a node that starts to be updated while the text is written: never kept');
  const mk3 = () => { const g = graph({ k: 14 }); return { ...g, generate: b => { b.objectSpecific = true; } }; };
  new Builder(mk3()).build(); const w3 = writes; new Builder(mk3()).build(); assert.equal(writes, w3 + 1, 'a build\'s switch set while the text is written: never kept');
}
// left-out fields are in no fingerprint, wherever they stand among the others (the kit hangs its scene on a lights node
// before or after three hangs its listeners; three's debug label of a shadow holds the light's id)
{
  const fpOf = f => { const g = graph({ k: 41 }); f(g); const b = new Builder(g); b._stages(); return _t.print(b)[0]; };
  const a = fpOf(g => { g.map.gsScene = {}; g.map._listeners = {}; g.map.object3d = null; }), b = fpOf(g => { g.map._listeners = { a: 1 }; g.map.object3d = { isObject3D: true }; g.map.gsScene = { other: true }; });
  assert.equal(a, b, 'book-keeping in another order: the same fingerprint');
  const lab = id => fpOf(g => { g.nodes.unshift(N('InspectorNode', { isInspectorNode: true, name: `Shadow [ ID: ${id} ] / Depth` })); });
  assert.equal(lab(40), lab(118), 'a debug label: the same fingerprint');
  assert.notEqual(fpOf(g => { g.map.name = 'a'; }), fpOf(g => { g.map.name = 'b'; }), 'any other node\'s name is in it');
}
// A build only needs the names of skipped fields. The compact snapshots
// still have to match the right values across a field reorder or addition.
{
  let reads = 0;
  const mk = (drop = false) => {
    const g = graph({ k: drop ? 47 : 46 });
    Object.defineProperty(g.map, 'stackTrace', { enumerable: true, configurable: true, get() { reads++; return []; } });
    g.map.channel = 1;
    g.map.mode = 'default';
    return { ...g, generate: () => {
      delete g.map.channel;
      g.map.channel = 2;
      g.map.sampled = true;
      if (drop) delete g.map.stackTrace;
    } };
  };
  const a = mk(), b = mk();
  new Builder(a).build();
  const w = writes;
  new Builder(b).build();
  assert.equal(writes, w);
  assert.equal(b.map.channel, 2);
  assert.equal(b.map.mode, 'default');
  assert.equal(b.map.sampled, true);
  const u = TEXT_STATS.unfit;
  new Builder(mk(true)).build();
  assert.equal(TEXT_STATS.unfit, u + 1, 'even a skipped field disappearing rules out replay');
  assert.equal(reads, 0, 'bookkeeping values are never copied into a snapshot');
}
// Three's common node prefix can be stored once. Changed or missing fields in it still count.
{
  class Op {
    constructor(assignable, label) {
      Object.assign(this, { nodeType: null, updateType: 'none', updateBeforeType: 'none', updateAfterType: 'none',
        name: '', global: false, parents: false, assignable, isNode: true, type: 'OperatorNode', op: label });
    }
  }
  const make = (assignable, label, change) => {
    const node = new Op(assignable, label);
    const b = new Builder({ nodes: [node], generate() { change(node); } });
    return { node, b };
  };
  for (const assignable of [true, false]) {
    const first = make(assignable, '*', n => { n.name = 'tint'; n.assignable = !assignable; n.op = '+'; });
    first.b.build();
    const replay = make(assignable, '*', () => assert.fail('expected a replay'));
    replay.b.build();
    assert.deepEqual(replay.node, first.node, 'replay restores changes in the prefix and the remaining fields');
  }
  const fp = extra => { const { b, node } = make(true, '-', () => {}); Object.assign(node, extra); b._stages(); return _t.print(b)[0]; };
  for (const extra of [{ assignable: false }, { global: true }, { name: 'lit' }, { nodeType: 'int' }, { parents: true }, { op: '/' }])
    assert.notEqual(fp({}), fp(extra), 'a different prefix or tail still changes the fingerprint');
  assert.equal(fp({ isInspectorNode: true }), fp({ isInspectorNode: true, name: 'light 42' }), 'the inspector label is still ignored');
  const unfit = TEXT_STATS.unfit;
  make(false, 'missing', n => { delete n.parents; }).b.build();
  assert.equal(TEXT_STATS.unfit, unfit + 1, 'losing a prefix field rules out replay');
}
// Two merged prop pools can use identical WGSL while keeping entirely separate GPU buffers.
{
  const pool = (count, { access = 'readOnly', merged = true, storage = true, side = 0, key = 'gsMerged' } = {}) => {
    const value = { isBufferAttribute: true, isStorageBufferAttribute: storage, itemSize: 4, array: new Float32Array(count * 4) };
    const n = N('StorageBufferNode', { isInputNode: true, isStorageBufferNode: storage, value, access, bufferCount: count });
    const b = new Builder({ nodes: [n], generate(builder) { builder.getUniformFromNode(n, 'vec4', 'vertex'); } },
      { type: 'MeshStandardMaterial', side, shadowSide: count === 8 ? 2 : null, emissiveIntensity: count === 8 ? 0 : 1,
        positionNode: n, setupPosition() {}, customProgramCacheKey() { return 'base|' + key + count + '|gsair'; } });
    b.object.userData = { gsMerged: merged };
    return b;
  };
  const a = pool(8).build(), w = writes, b = await pool(16).buildAsync();
  assert.equal(writes, w, 'the second pool reused the first colour shader text');
  assert.equal(b.uniforms.made[0].node.value.array.length, 64);
  assert.notEqual(a.uniforms.made[0].node.value, b.uniforms.made[0].node.value, 'the new pool has its own live bindings');
  const fp = b => { b._stages(); return _t.print(b)[0]; };
  assert.notEqual(fp(pool(0)), fp(pool(8)), 'zero changes storage node identity');
  assert.notEqual(fp(pool(8, { side: 2 })), fp(pool(8)), 'the visible side is still a shader switch');
  for (const opts of [{ merged: false }, { access: 'readWrite' }, { storage: false }, { key: 'other' }])
    assert.notEqual(fp(pool(16, opts)), fp(pool(32, opts)), 'other shaders do not inherit pool capacity sharing');
  TEXTS.poolTexts = false;
  assert.notEqual(fp(pool(8)), fp(pool(32)), 'pool sharing can be turned off');
  TEXTS.poolTexts = true;
}
// values with no name in a block many shaders share are laid out by their ids: the order of the ids is in the
// fingerprint (two lights met the other way round: another text), the ids themselves are not
{
  const fpOf = (ia, ib, o = {}) => { const g = graph({ k: 42 }), shared = { shared: true }; g.nodes.unshift(N('UniformNode', { isUniformNode: true, isInputNode: true, nodeType: 'color', value: 1, groupNode: shared, id: ia, ...o }), N('UniformNode', { isUniformNode: true, isInputNode: true, nodeType: 'color', value: 2, groupNode: shared, id: ib })); const b = new Builder(g); b._stages(); return _t.print(b)[0]; };
  assert.equal(fpOf(10, 20), fpOf(300, 4000), 'made in the same order in another run: the same fingerprint');
  assert.notEqual(fpOf(10, 20), fpOf(20, 10), 'made the other way round: another');
  assert.equal(fpOf(10, 20, { groupNode: { shared: false } }), fpOf(20, 10, { groupNode: { shared: false } }), 'a value of the shader\'s own block: its id is nothing');
  assert.equal(fpOf(10, 20, { name: 'sunColour' }), fpOf(20, 10, { name: 'sunColour' }), 'nor a named one\'s: names come first');
}
// a block many shaders share is one object, with the names its first builder gave the members: whose it is this run
// is nothing to a kept text, which is compared by this shader's own names
{
  const mk = firstBy => { const g = graph({ k: 43 }); return { ...g, firstBy, generate: b => { b.getUniformFromNode(g.colour, 'color', 'fragment'); } }; };
  new Builder(mk('')).build(); const w = writes; new Builder(mk('_ofAnother')).build();
  assert.equal(writes, w, 'used'); assert.equal(TEXT_STATS.off, '');
}
// a clustered lights node: a lamp more or less in its grid is the same text; another light outside the grid is not
{
  const L = (type, o = {}) => ({ isObject3D: true, isLight: true, type, castShadow: false, ...o });
  const fpOf = (grid, own) => { const g = graph({ k: 44 }); g.nodes.unshift(N('LightsNode', { isClusteredLightsNode: true, _lights: [...own, ...grid], materialLights: own, clusteredLights: grid, _lightSortOrder: grid.map((_, i) => i) })); const b = new Builder(g); b._stages(); return _t.print(b)[0]; };
  const sun = L('DirectionalLight', { castShadow: true }), lamp = () => L('PointLight');
  assert.equal(fpOf([lamp(), lamp()], [sun]), fpOf([lamp(), lamp(), lamp()], [sun]), 'a lamp more in the grid: the same');
  assert.notEqual(fpOf([lamp()], [sun]), fpOf([lamp()], [sun, L('SpotLight', { castShadow: true })]), 'a shadowed light more: another');
  assert.notEqual(fpOf([lamp()], [sun]), fpOf([], [sun]), 'no lamps at all: another');
}
// Only the values Three fills per frame can change without changing the shader.
{
  const { Color, DirectionalLight, Vector2 } = await import('three');
  const fp = n => {
    const g = graph({ k: 45 }); g.nodes.unshift(n);
    const b = new Builder(g); b._stages(); return _t.print(b)[0];
  };
  const dir = (r, gain = 1, updateType = 'frame') => {
    const color = new Color(r, .8, .2);
    const aNode = N('UniformNode', { isUniformNode: true, isInputNode: true, value: color });
    const bNode = N('ConstNode', { isConstNode: true, isInputNode: true, value: gain });
    const colorNode = N('OperatorNode', { op: '*', aNode, bNode });
    return N('DirectionalLightNode', { isAnalyticLightNode: true, light: new DirectionalLight(), color, colorNode, updateType });
  };
  assert.equal(fp(dir(.25)), fp(dir(.75)), 'sun colour is current frame data');
  assert.notEqual(fp(dir(.25)), fp(dir(.25, 2)), 'constants in the sun graph are still code');
  const shadow = dir(.25); shadow.light.castShadow = true;
  assert.notEqual(fp(dir(.25)), fp(shadow), 'shadow switches are still code');
  assert.notEqual(fp(dir(.25, 1, 'none')), fp(dir(.75, 1, 'none')), 'leave other update modes alone');
  const grid = (x, o = {}) => N('LightsNode', {
    isClusteredLightsNode: true, tileSize: 16, _isWebGLBackend: false, _bufferSize: new Vector2(x, 256),
    _gridDimensions: N('UniformNode', { isUniformNode: true, isInputNode: true, value: new Vector2(x / 16, 16) }),
    _compute: N('ComputeNode', { isComputeNode: true, count: x }), _lightIndexes: N('StorageBufferNode', { bufferCount: 512 }),
    ...o
  });
  assert.equal(fp(grid(128)), fp(grid(256)), 'a resize within the same grid storage reuses the material text');
  for (const opts of [{ tileSize: 8 }, { _lightIndexes: N('StorageBufferNode', { bufferCount: 1024 }) }, { _compute: null }])
    assert.notEqual(fp(grid(128)), fp(grid(128, opts)), 'grid layout and storage are still part of the fingerprint');
  for (const opts of [{ _isWebGLBackend: true }, { _gridDimensions: null }])
    assert.notEqual(fp(grid(128, opts)), fp(grid(256, opts)), 'only the known WebGPU grid qualifies');
  TEXTS.liveLights = false;
  assert.notEqual(fp(grid(128)), fp(grid(256)));
  assert.notEqual(fp(dir(.25)), fp(dir(.75)));
  TEXTS.liveLights = true;
}
// A shadow pass can finish while an async material build yields. Its temporary
// flags must never become assignments in a retained shader (Long Shadow).
{
  const { splitShadowNode } = await import('../../src/kit/hd3d-gpu.js');
  const { DirectionalLight } = await import('three/webgpu');
  const scene = draw => {
    const g = graph({ k: 46 }), shadow = splitShadowNode(new DirectionalLight());
    g.nodes.unshift(shadow);
    return { ...g, analyze() {
      if (!draw) return;
      shadow.gsKeep = shadow.gsPart = true;
      shadow.gsKeep = shadow.gsPart = false;
    } };
  };
  const { audits, wrong, kept } = TEXT_STATS;
  await new Builder(scene(true)).buildAsync();
  assert.equal(TEXT_STATS.kept, kept + 1);
  TEXTS.verify = true;
  await new Builder(scene(false)).buildAsync();
  TEXTS.verify = false;
  assert.equal(TEXT_STATS.audits, audits + 1);
  assert.equal(TEXT_STATS.wrong, wrong, 'a frame arriving between stages leaves the same state');
}
// Three shares the scene's directional light across materials. Exercise its
// actual setup call while a previously set-up material waits for generation.
{
  const { DirectionalLight, DirectionalLightNode } = await import('three/webgpu');
  const { splitShadowNode } = await import('../../src/kit/hd3d-gpu.js');
  const scene = (receive, other, k) => {
    const g = graph({ k }), light = new DirectionalLight();
    light.castShadow = true; light.shadow.shadowNode = splitShadowNode(light);
    const node = new DirectionalLightNode(light);
    const setup = receiveShadow => node.setup({ renderer: { shadowMap: { enabled: true } },
      object: { receiveShadow }, context: {}, lightsNode: { setupDirectLight() {} } });
    setup(true); setup(receive);
    g.nodes.unshift(node);
    return { ...g, node, analyze() {
      if (other === 'new') node.colorNode = N('OperatorNode');
      else if (other === 'changed') { setup(!receive); node.baseColorNode = N('UniformNode'); }
      else if (other) setup(!receive);
    } };
  };
  for (const receive of [true, false]) {
    const k = receive ? 47 : 48, { kept, audits, wrong, hits } = TEXT_STATS;
    await new Builder(scene(receive, false, k)).buildAsync();
    assert.equal(TEXT_STATS.kept, kept + 1);
    TEXTS.verify = true;
    await new Builder(scene(receive, true, k)).buildAsync();
    TEXTS.verify = false;
    assert.equal(TEXT_STATS.audits, audits + 1);
    assert.equal(TEXT_STATS.wrong, wrong, 'another material selecting its own colour cannot invalidate this shader');
    const again = scene(receive, false, k), selected = again.node.colorNode;
    await new Builder(again).buildAsync();
    assert.equal(TEXT_STATS.hits, hits + 1);
    assert.equal(again.node.colorNode, selected, 'a replay never switches the light to the other material');
  }
  const before = TEXT_STATS.unfit;
  await new Builder(scene(true, 'new', 49)).buildAsync();
  await new Builder(scene(false, 'changed', 50)).buildAsync();
  assert.equal(TEXT_STATS.unfit, before + 2, 'a new selection or graph is still unsafe to replay');
}
// a builder of a renderer the store was not given (the Classic Console one shares three's builder): three's own, untouched
{
  const was = TEXT_STATS.builds, other = new Builder(early()); other.renderer = { getRenderTarget: () => null, getMRT: () => null, backend: {} };
  const w = writes; other.build(); assert.equal(writes, w + 1, 'written by three'); assert.equal(TEXT_STATS.builds, was, 'and not counted'); assert.equal(other.gsT, undefined);
}
// a kept text that does not fit after all (its slots come out another way): the store goes off, and that build is
// three's own, on the same builder, as if nothing had been tried
{
  const mk = vis => { const g = graph({ k: 51 }); return { ...g, vis, generate: b => { b.getUniformFromNode(g.colour, 'color', 'fragment'); b.getUniformFromNode(g.map, 'texture', 'fragment', 'map'); } }; };
  const a = new Builder(mk(2)).build(), w = writes, warn = console.warn; let said = ''; console.warn = m => { said += m; };
  const b0 = new Builder(mk(3)), m0 = b0.material, b = b0.build(); console.warn = warn;
  assert.equal(writes, w + 1, 'written by three'); assert.equal(TEXT_STATS.again, 1); assert.match(TEXT_STATS.off, /slots came out another way/); assert.match(said, /off until the next update/);
  assert.equal(outOf(b), outOf(a), 'and what three is given is what its own build gives'); assert.equal(b.uniforms.made.length, 2, 'nothing registered twice'); assert.equal(b, b0); assert.equal(b.material, m0, 'with the material three gave it');
  const k = TEXT_STATS.kept; TEXT_STATS.off = ''; new Builder(early()).build(); assert.equal(TEXT_STATS.kept, k + 1, 'every kept text went with it');   // (on again, for the parts below)
}
// the check's mode: a kept text is written again and compared, and a text that came out different is counted
{
  TEXTS.verify = true;
  const was = { ...TEXT_STATS }, w = writes; new Builder(early()).build();
  assert.equal(writes, w + 1, 'written again'); assert.equal(TEXT_STATS.audits, was.audits + 1); assert.equal(TEXT_STATS.wrong, was.wrong, 'and the same');
  new Builder(early({ salt: '!' })).build();   // (the same parts, another text: something the fingerprint cannot see)
  assert.equal(TEXT_STATS.wrong, was.wrong + 1, 'a text that differs is counted'); assert.match(TEXT_STATS.why.join(), /fragment text differs/); assert.equal(TEXT_STATS.off, '', 'the check only counts');
  const changed = value => {
    const g = graph({ k: 53 });
    new Builder({ ...g, generate: () => { g.map.stamp = value; } }).build();
  };
  changed('initial'); changed('different'); changed(N('UniformNode'));
  assert.equal(TEXT_STATS.wrong, was.wrong + 3);
  assert.match(TEXT_STATS.why.join(), /nodes differs \(TextureNode.stamp\)/);
  assert.match(TEXT_STATS.why.join(), /no longer fits a replay \(TextureNode.stamp was given a node\)/);
  TEXTS.verify = false;
}
// in the app, one kept text in TEXTS.audit is checked that way, and one difference turns the store off
{
  TEXTS.audit = 1;
  const w = writes; new Builder(early()).build(); assert.equal(writes, w + 1, 'audited: written by three'); assert.equal(TEXT_STATS.off, '');
  const warn = console.warn; console.warn = () => {}; new Builder(early({ salt: '!' })).build(); console.warn = warn;
  assert.match(TEXT_STATS.off, /not what three writes now/, 'a difference turns the store off');
  const h = TEXT_STATS.hits; new Builder(early()).build(); new Builder(early()).build(); assert.equal(TEXT_STATS.hits, h, 'off: every build is three\'s own');
}
console.log('texts ok');
