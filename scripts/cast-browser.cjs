// npm run build:bundled && CHANNEL=chrome node scripts/cast-browser.cjs [--webgpu]
// Use a new browser for each backend. Solis starts on the middle meshes,
// then cut the real chase camera to close detail at the same quality.
// --webgpu also starts a fresh round at high quality with close detail.
// --switch checks new rounds in the same app after changing the preferred
// renderer, including reuse of the already loaded body on the second Play.
// --street compares the live crowd to a local bake and tries a damaged file.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { gzipSync, gunzipSync } = require('node:zlib');
const { chromium, devices } = require('playwright');
const { preview } = require('./lib/serve.cjs');
const { play } = require('./lib/first-move.cjs');

const outDir = process.env.OUT || 'dist';
function expected(file) {
  const raw = gunzipSync(readFileSync(join(outDir, 'assets', file)));
  const { piece } = JSON.parse(raw.toString('utf8', 4, raw.readUInt32LE(0) + 4));
  assert(piece.strands.layered && piece.strands.count > 0);
  return { strip: piece.strips.at.length, strand: piece.strands.count };
}
const street = process.argv.includes('--street');
// A person keeps its twin and gear callbacks for the whole round. Verify
// that they don't also keep the large paint buffers replaced by slim().
async function watchPaint(page) {
  await page.evaluate(async () => {
    const { default: gs, loadParts } = await __gs.gs();
    await loadParts(['THREE']);
    const proto = gs.THREE.BufferGeometry.prototype, set = proto.setAttribute;
    const seen = new WeakSet(), people = [];
    proto.setAttribute = function (name, attr) {
      const a = this.attributes;
      if (name === 'gsThin' && a.skinWeight?.array instanceof Float32Array && !seen.has(a.position)) {
        seen.add(a.position);   // all three levels start with the same lists
        const keys = ['normal', 'skinWeight', 'skinIndex'];
        if (typeof Float16Array !== 'undefined') keys.push('color');
        people.push({ body: new WeakRef(this), scratch: keys.map(k => new WeakRef(a[k].array)) });
      }
      return set.call(this, name, attr);
    };
    window.endPaintWatch = () => { proto.setAttribute = set; return people; };
  });
}

async function checkPaint(page) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('HeapProfiler.collectGarbage');
    const { live, retained } = await page.evaluate(() => {
      const people = window.endPaintWatch().filter(row => row.body.deref());
      delete window.endPaintWatch;
      return { live: people.length, retained: people.flatMap(p => p.scratch).filter(r => r.deref()).length };
    });
    assert(live >= 2, 'measured paint lists on live people');
    assert.equal(retained, 0, 'superseded paint lists survived collection');
  } finally { await session.detach(); }
}

async function checkStreet(page, damaged) {
  const report = await page.evaluate(async () => {
    const { default: gs } = await __gs.gs();
    const live = [...__hdView.scene.userData.gsPosed].find(c => c.folk?.length === 6);
    const local = new gs.props.Crowd(null, { of: live.folk, moves: live.moves, street: true });
    const buffers = new Set();
    const same = (x, y, name) => {
      if (x.constructor !== y.constructor || x.length !== y.length) throw new Error('Shape changed at ' + name);
      for (let i = 0; i < x.length; i++) if (!Object.is(x[i], y[i])) throw new Error(name + ' changed at ' + i);
    };
    try {
      same(live.tex.image.data, local.tex.image.data, 'pose texture');
      let derived = 0;
      live.kinds.forEach((k, i) => {
        const direct = local.kinds[i];
        same(k.own, direct.own, 'own levels');
        same(k.body.geo.index.array, direct.body.geo.index.array, 'shadow');
        if (k.levels.length !== direct.levels.length) throw new Error('Level count changed');
        k.levels.forEach((lv, j) => {
          const ref = direct.levels[j];
          const details = l => [l.base, l.px, l.tris, l.draws, JSON.stringify(l.geo.groups)];
          same(details(lv), details(ref), 'level ' + j);
          same(lv.geo.index.array, ref.geo.index.array, 'triangles');
          for (const [name, a] of Object.entries(ref.geo.attributes)) {
            if (!a.data?.isInstancedInterleavedBuffer) same(lv.geo.attributes[name].array, a.array, name);
          }
          if (!k.own.includes(j)) { derived++; buffers.add(lv.geo.index.array.buffer); }
        });
      });
      return { derived, buffers: buffers.size };
    } finally { local.dispose(); }
  });
  assert(report.derived > 6, 'the six street figures have simplified levels');
  assert.equal(report.buffers, damaged ? report.derived : 1, 'a checked table shares its bytes, a miss simplifies locally');
  console.log(JSON.stringify({ street: damaged ? 'corrupt' : 'bundled', ...report }));
}
async function test(url, gpu, tier = 1, changeBackend = false, damaged = false) {
  const browser = await chromium.launch({
    channel: process.env.CHANNEL || undefined,
    args: gpu || changeBackend ? ['--enable-gpu'] : ['--enable-gpu', '--disable-webgpu'],
  });
  try {
    const page = await browser.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
    const errors = [], layers = [], bodies = [], tables = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', r => { if (/\/cast-street-.*\.bin$/.test(r.url())) tables.push(r.url()); });
    if (damaged) await page.route('**/cast-street-*.bin', async route => {
      const raw = gunzipSync(await (await route.fetch()).body());
      raw[raw.length - 8] ^= 1;
      await route.fulfill({ body: gzipSync(raw), contentType: 'application/octet-stream' });
    });
    page.on('response', response => {
      const file = new URL(response.url()).pathname.split('/').pop();
      if (!/^cast-.*-(body|strands)\.bin$/.test(file)) return;
      if (!response.ok()) errors.push(file + ' ' + response.status());
      (file.endsWith('-body.bin') ? bodies : layers).push(file);
    });
    await page.addInitScript(() => {
      document.addEventListener('click', event => {
        if (!event.target.closest('button.play')) return;
        const card = window.__gs.active;
        const frame = () => {
          if (card.failed || card.dropped) return;
          if (card.state === 'playing') window.firstCast = card.game.inspect().leads;
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }, true);
    });
    await page.goto(url);
    await page.waitForFunction(() => window.__gs);
    if (!gpu) await page.evaluate(() => __gs.setGpuPick('webgl'));
    await page.evaluate(async level => {
      const { default: gs, loadParts } = await __gs.gs();
      await loadParts(['hd', 'camera']);
      const proto = gs.camera.CameraRig.prototype, update = proto.update;
      proto.update = function (...args) {
        if (__gs.active?.def.id === 'solis-bay') window.rig = this;
        return update.apply(this, args);
      };
      __hd.force = level;
    }, tier);
    if (!gpu && !damaged) await watchPaint(page);
    const sample = await play(page, 'solis-bay', { immediate: true, exercise: true });
    assert.equal(sample.backend, gpu ? 'webgpu' : 'webgl');
    assert(!sample.gate.required, 'started with all required work complete');
    const read = () => page.evaluate(() => __gs.active.game.inspect().leads);
    const start = await page.evaluate(() => window.firstCast);
    assert.equal(start.length, 2);
    assert.equal(start[0].level, tier === 2 ? 0 : 1);
    assert.equal(bodies.length, 2);
    assert.equal(new Set(bodies).size, 2);
    assert.equal(layers.length, gpu ? 2 : 0);
    assert.equal(new Set(layers).size, layers.length);
    assert.equal(tables.length, 1, 'a single request for the street cast across make retries');
    const counts = bodies.map(expected);
    const check = (leads, strands = gpu) => {
      for (let i = 0; i < leads.length; i++) {
        const l = leads[i];
        assert(l.bodyVertices > 0 && l.stripVertices > 0, 'complete body and WebGL strips');
        const match = counts.find(c => c.strip === l.stripVertices);
        assert(match, 'strip size matches an opening sculpt');
        assert.equal(l.strandVertices, strands ? match.strand : 0);
      }
    };
    check(start);
    if (street) await checkStreet(page, damaged);
    if (tier === 2) {
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ backend: sample.backend, tier, start, strandFiles: layers.length }));
      return start;
    }
    const change = async (distance, level) => {
      await page.evaluate(d => {
        window.rig.to('chase', 0, { distance: d, height: d < 3 ? 1.55 : 2.3, look: 1.35, lag: 0 });
      }, distance);
      await page.waitForFunction(value => __gs.active.game.inspect().leads[0].level === value, level);
      const figures = await read();
      check(figures);
      return figures;
    };
    const close = await change(1.9, 0);
    assert(close[0].bodyVertices > start[0].bodyVertices, 'close camera uses the full mesh');
    const far = await change(5.8, 1);
    assert.equal(far[0].bodyVertices, start[0].bodyVertices);
    if (!gpu && !damaged) await checkPaint(page);
    assert.equal(layers.length, gpu ? 2 : 0, 'camera changes do not cause another read');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ backend: sample.backend, tier, start, close, far, strandFiles: layers.length }));
    if (changeBackend) {
      for (const backend of ['webgpu', 'webgl']) {
        await page.evaluate(() => __gs.only('ant-trail', true, true));
        await page.waitForFunction(() => __gs.active?.def.id === 'ant-trail');
        await page.evaluate(name => {
          window.firstCast = null;
          __gs.setGpuPick(name);
          __hd.force = 2;
        }, backend);
        const next = await play(page, 'solis-bay', { immediate: true, exercise: true });
        assert.equal(next.backend, backend);
        const leads = await page.evaluate(() => window.firstCast);
        check(leads, backend === 'webgpu');
        assert.equal(leads[0].level, 0);
        assert.equal(leads[0].bodyVertices, close[0].bodyVertices);
        assert.equal(layers.length, 2, 'only WebGPU requested both detail layers');
        assert.equal(bodies.length, 2, 'no duplicate base reads');
        assert.deepEqual(errors, []);
        console.log(JSON.stringify({ restart: backend, leads, strandFiles: layers.length }));
      }
    }
    return close;
  } finally { await browser.close(); }
}

(async () => {
  const { server, url } = await preview({ build: { outDir } });
  try {
    await test(url, false, 1, process.argv.includes('--switch'));
    if (street) await test(url, false, 1, false, true);
    if (process.argv.includes('--webgpu')) {
      const close = await test(url, true);
      const high = await test(url, true, 2);
      assert.deepEqual(high[0], close[0], 'high-tier startup and camera cuts show the same full detail');
    }
  } finally { await server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
