// WebGPU shader replay across whole browser restarts. Run with
// CHANNEL=chrome node scripts/light-texts.cjs on a WebGPU machine, or omit
// CHANNEL to use Chromium's software adapter.
// Compare raw pixels at each size, including a new material added after the
// light grid shrinks and Three has updated the sun's colour for this frame.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { dev } = require('./lib/serve.cjs');

async function draw({ mode, change }) {
  const [{ default: gs, loadParts }, { setGpuPick, prepareGPU }, { TEXTS, textStats, openTexts, textsRead, saveTexts }, { NOWAIT }] =
    await Promise.all(['/src/gamescroll.js', '/src/kit/gpu.js', '/src/kit/texts.js', '/src/kit/nowait.js'].map(s => import(s)));
  const kept = mode !== 'original' && mode !== 'bypass', lit = [], errors = [];
  Object.assign(TEXTS, { liveLights: mode !== 'original', poolTexts: mode !== 'original', on: kept, code: 'light-check', audit: 0, verify: mode === 'audit' });
  NOWAIT.shareAir = mode !== 'original';
  const { KitLampsNode } = await import('/src/kit/lamps-gpu.js');
  KitLampsNode.reference = mode === 'original';
  const { formula } = await import('/src/kit/light-formula.js');
  formula.inline = mode === 'original';
  NOWAIT.on = false;   // every mesh must draw on the frame under comparison
  TEXTS.log = (b, notes, hit) => {
    const nodes = [...b.nodes], grid = nodes.find(n => n.isClusteredLightsNode), sun = nodes.find(n => n.type === 'DirectionalLightNode');
    if (grid && sun) lit.push({ name: b.material.name, key: notes.fp1, hit: !!hit, audit: !!notes.check,
      size: grid._bufferSize?.toArray(), color: sun.color.toArray(), nodes: nodes.length });
  };
  setGpuPick('webgpu'); await loadParts();
  const gpu = await prepareGPU();
  if (!gpu) throw new Error('WebGPU did not start');
  gpu.r.backend.device.addEventListener('uncapturederror', e => errors.push(e.error.message));
  if (kept) { openTexts('light-check'); await textsRead('light-check'); }
  const T = gs.THREE;
  Object.assign(window.__hd, { force: 2, upscale: false, grain: 0, spread: false, hold: false, still: false, occlude: false });
  // Change the order of the scene lights' IDs relative to the atlas node.
  if (change) for (let i = 0; i < 1500; i++) new T.Object3D();
  const v = new gs.hd.HDView({ bg: '#0a0a15', fog: 0, env: .08, amb: .03 });
  v.cam.position.set(0, 4, 9); v.cam.lookAt(0, 1, 0); v.cam.updateMatrixWorld();
  const sun = gs.hd.sun(change ? '#c01922' : '#fff2d8', change ? 1.25 : 2, 18, [-.45, 1, .35]);
  v.scene.add(sun, sun.target); v.sun = sun; sun.follow(0, 0, 0);
  const floor = new T.Mesh(new T.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), gs.hd.pbr('#777', { rough: .9 }));
  floor.material.name = 'floor'; floor.receiveShadow = true; v.scene.add(floor);
  const trim = new T.Mesh(new T.BoxGeometry(1.8,.5,.4), new T.MeshBasicMaterial({ color:'#fa637d' }));
  trim.position.set(-2,.25,1); trim.material.name = 'trim'; v.scene.add(trim);
  v.lampLights(12); v.placeLamps([{ x: 1, y: 3, z: 2, col: '#44f', reach: 10, i: 8, shadow: true, shape:'headlamp' },
    { x: -1.5, y: 1, z: -1, col: '#3c7', i: 6, reach: 9 }], 0, 1, 3, 0);
  v.air({ haze: 0 });
  const canvas = document.createElement('canvas'), x = canvas.getContext('2d', { willReadFrequently: true });
  const frame = async (w, h, count = 5) => {
    canvas.width = w; canvas.height = h;
    for (let i = 0; i < count; i++) {
      v.t = 0; v.render(x, w, h); x.getImageData(0, 0, 1, 1);
      await new Promise(r => requestAnimationFrame(r));
    }
    const sha = await crypto.subtle.digest('SHA-256', x.getImageData(0, 0, w, h).data);
    return [...new Uint8Array(sha)].map(n => n.toString(16).padStart(2, '0')).join('');
  };
  const w = change ? 192 : 240, h = change ? 256 : 320;
  const first = await frame(288, 384), second = await frame(w, h);
  const m = new T.Mesh(gs.hd.rbox(2, 2, 2), gs.hd.pbr('#eecca5', { rough: .3, metal: .55, clear: .4 }));
  m.position.set(.5, 1, 0); m.rotation.y = .4; m.castShadow = m.receiveShadow = true; m.material.name = 'late'; v.scene.add(m);
  const third = await frame(w, h);
  // Exercise every pattern in one session. Keeping the camera fixed makes
  // each comparison independent of animation, antialiasing and jitter.
  const shapes = [], pixels = [];
  if (mode === 'original' || mode === 'bypass') {
    const { SHAPES } = await import('/src/kit/lamps.js');
    const lights = SHAPES.map(shape => ({ dir:[0,-1,.15], angle:.7, shape }));
    lights.push({ tube: [-2, 2, 0] }, { rect: { w: 3, h: 1, normal: [0,-1,0] } });
    for (const spot of lights) {
      // rank below one skips the wall-clock fade when a lamp changes.
      v.placeLamps([{ x:1, y:3, z:2, col:'#b4cdff', rank:.5, reach:10, i:35, ...spot }], 0, 1, 3, 0);
      shapes.push(await frame(w, h, 2));
      const bytes = x.getImageData(0, 0, w, h).data;
      let data = '';
      for (let k = 0; k < bytes.length; k += 8192) data += String.fromCharCode(...bytes.subarray(k, k+8192));
      pixels.push(btoa(data));
    }
  }
  if (mode === 'seed') await saveTexts(true);
  const { hits, audits, wrong, saves, off, again, why, front } = textStats();
  return { hits, audits, wrong, saves, off, again, why, front, lit, errors, shapes, pixels, shots: [first, second, third] };
}

(async () => {
  const { server, url } = await dev({ mode: 'bundled' });
  const probe = new URL('probe', url).href;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cluster-'));
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  const launch = process.env.CHANNEL ? { channel: process.env.CHANNEL, args: ['--enable-gpu'] }
    : process.platform === 'darwin' ? { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }
    : { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan'], env: { ...process.env, VK_ICD_FILENAMES: icd } };
  async function run(mode, change) {
    const c = await chromium.launchPersistentContext(dir, launch);
    try {
      const p = c.pages()[0] || await c.newPage(), errors = [];
      p.on('pageerror', e => errors.push(e.message));
      p.on('console', m => { if (m.type() === 'error' || /validation error|gpu error|invalid|not compatible/i.test(m.text())) errors.push(m.text().slice(0, 256)); });
      await p.route(probe, r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><link rel=icon href=data:,><body></body>' }));
      await p.goto(probe);
      const result = await p.evaluate(draw, { mode, change });
      const { shots, hits, audits, wrong, off, again, why } = result;
      assert.deepEqual([...errors, ...result.errors, ...why], []);
      assert.equal(off, ''); assert.equal(again + wrong, 0);
      assert.notEqual(shots[1], shots[2], 'the object added after resize must be visible');
      console.log(mode, change ? 'changed' : 'initial', hits, 'hits,', audits, 'verified, RGBA', shots.map(s => s.slice(0, 8)).join(' '));
      return result;
    } finally { await c.close(); }
  }
  try {
    const initial = await run('original', false), changed = await run('original', true);
    assert.notEqual(initial.shots[0], changed.shots[0], 'the sun changes the same-size picture');
    for (const [change, reference] of [[false, initial],[true, changed]]) {
      const candidate = await run('bypass', change);
      assert.deepEqual(candidate.shots, reference.shots);
      assert.equal(new Set(reference.shapes).size, 10, 'scene shows all shapes, a tube and a sign');
      // A separate function changes rounding where a smooth edge lands
      // between two 8-bit values. The replay checks above and below are exact.
      for (let i = 0; i < reference.shapes.length; i++) {
        const a = Buffer.from(reference.pixels[i], 'base64'), b = Buffer.from(candidate.pixels[i], 'base64');
        assert.equal(a.length, b.length);
        let count = 0, max = 0;
        for (let j = 0; j < a.length; j++) if (a[j] !== b[j]) {
          count++;
          max = Math.max(max, Math.abs(a[j] - b[j]));
        }
        assert.ok(max <= 1 && count < a.length * .001, `shape ${i}: ${count} changed channels, peak ${max}/255`);
      }
    }
    const seed = await run('seed', false);
    assert.ok(seed.saves); assert.deepEqual(seed.shots, initial.shots);
    const late = r => r.lit.find(l => l.name === 'late');
    assert.ok(late(seed) && !late(seed).hit);
    const count = name => seed.lit.find(l => l.name === name)?.nodes;
    console.log('shader nodes', { floor:count('floor'), trim:count('trim') });
    assert.ok(count('trim') < count('floor') / 2, 'unlit trim keeps decals with no direct light loop');
    for (const [mode, change] of [['audit', true], ['replay', true], ['replay', false]]) {
      const r = await run(mode, change);
      assert.ok(r.front.loaded && r.front.kept, 'loaded retained texts');
      assert.deepEqual(r.shots, change ? changed.shots : initial.shots);
      for (const name of ['floor', 'late']) {
        const l = r.lit.find(light => light.name === name);
        assert.ok(l && (mode === 'audit' ? l.audit : l.hit), mode + ' the actual ' + name + ' lighting shader');
        assert.equal(l.key, seed.lit.find(light => light.name === name).key);
      }
      if (change) {
        assert.notDeepEqual(late(r).size, late(seed).size);
        assert.notDeepEqual(late(r).color, late(seed).color);
      }
    }
    console.log('light-texts: exact replay of both rooms, eight shapes, tube and sign within one 8-bit level');
  } finally { await server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exitCode = 1; });
