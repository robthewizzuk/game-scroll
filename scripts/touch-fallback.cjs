// node scripts/touch-fallback.cjs [simple|tilt|garden|beat|goals ...]  (Playwright, CHANNEL=chrome optional)
// A signed stream on loopback, fresh touch contexts, no device permissions or network services.
// Observe actual frames and pointer input. Only the clock for the precise beat boundaries is stepped.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { generateKeyPairSync } = require('node:crypto');
const { once } = require('node:events');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { chromium, devices } = require('playwright');
const { preview } = require('./lib/serve.cjs');

async function build(work, host, files) {
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const games = join(work, 'games'), app = join(work, 'app');
  const env = { ...process.env, GS_RELEASE: '1', GS_CATALOGUE_MODE: 'signed', VITE_3D_SPLIT: '1', VITE_WEB: '0',
    VITE_GAMES_URL: host, VITE_HEARTS_URL: '', VITE_CATALOGUE_KEY: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };
  const run = (args, opts = {}) => execFileSync(process.execPath, args, { cwd: resolve(__dirname, '..'), env: { ...env, ...opts }, stdio: 'inherit' });
  run(['scripts/build-games.mjs', games]);
  run(['scripts/sign-catalogue.mjs', games, '--release'], { CATALOGUE_SIGNING_KEY: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  run(['node_modules/vite/bin/vite.js', 'build', '--outDir', app, '--emptyOutDir', '--logLevel', 'error']);
  const manifest = JSON.parse(readFileSync(join(games, 'manifest.json')));
  for (const f of ['catalogue.json', ...manifest.games.map(g => g.file)]) files.set('/' + f, readFileSync(join(games, f)));
  return preview({ configFile: false, build: { outDir: app }, preview: { host: '127.0.0.1' } });
}

function phone(granted) {
  Object.defineProperty(navigator, 'gpu', { value: undefined });
  Object.defineProperty(navigator, 'vibrate', { value: undefined });
  const f = window.phone = { asks: [], tracks: [], active: () => f.tracks.filter(t => t.readyState === 'live').map(t => t.kind).sort() };
  const events = ['deviceorientation', 'deviceorientationabsolute', 'devicemotion'], sets = events.map(() => new Set());
  f.listening = () => sets.map(s => s.size);
  for (const [key, op] of [['addEventListener', 'add'], ['removeEventListener', 'delete']]) {
    const old = window[key];
    window[key] = function (name, fn, options) {
      sets[events.indexOf(name)]?.[op](fn);
      return old.call(this, name, fn, options);
    };
  }
  for (const key of ['DeviceMotionEvent', 'DeviceOrientationEvent']) {
    const ctor = window[key] ||= class {};
    ctor.requestPermission = async function () {
      f.asks.push(key);
      if (!navigator.userActivation.isActive) throw Error('gesture lost');
      return granted ? 'granted' : 'denied';
    };
  }
  f.orient = (gamma, beta, alpha = 0) => dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha, beta, gamma }));
  let hidden = false;
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  f.visible = value => { hidden = !value; document.dispatchEvent(new Event('visibilitychange')); };
  navigator.mediaDevices.getUserMedia = async options => {
    f.asks.push(options.audio ? 'mic' : 'camera');
    if (!granted) throw new DOMException('fixture denial', 'NotAllowedError');
    const late = options.video && f.delayCamera;
    if (late) {
      f.delayCamera = false;
      await new Promise(resolve => { f.releaseCamera = resolve; });
    }
    let stream;
    if (options.audio) {
      // A synthetic gust into a MediaStream only. Never route noise to the speakers.
      const a = f.audio ||= new AudioContext(), dest = a.createMediaStreamDestination();
      const src = a.createBufferSource(), filter = a.createBiquadFilter(), boost = a.createGain();
      src.buffer = a.createBuffer(1, a.sampleRate, a.sampleRate);
      const samples = src.buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      filter.frequency.value = 280; boost.gain.value = 4;
      src.loop = true;
      src.connect(filter).connect(boost).connect(dest);
      src.start();
      stream = dest.stream;
    } else {
      const canvas = document.createElement('canvas'), c = canvas.getContext('2d');
      canvas.width = 320; canvas.height = 240;
      stream = canvas.captureStream(24);
      const paint = () => {
        c.fillStyle = '#6999aa'; c.fillRect(0, 0, 320, 240);
        if (stream.active) requestAnimationFrame(paint);
      };
      paint();
    }
    f.tracks.push(...stream.getTracks());
    if (late) f.lateTrack = stream.getTracks()[0];
    return stream;
  };
}

// Observe the native game-resolution canvas before the retro screen is presented.
// Never call draw/update a second time or write to the game's own data.
function observe() {
  const s = __gs.active, g = s.game, ctx = s.ctx, f = window.phone;
  const draw = g.draw, update = g.update;
  let last;
  f.time = 0; f.frame = 0;
  g.update = function (dt) { f.time += dt; return update.call(this, dt); };
  g.draw = function (...args) {
    f.rects = []; f.lines = []; f.sprites = [];
    const value = draw.apply(this, args);
    f.frame++;
    return value;
  };
  f.rects = []; f.lines = []; f.sprites = [];
  const watch = (name, cb) => {
    const original = ctx[name];
    ctx[name] = function (...args) { cb(...args); return original.apply(this, args); };
  };
  watch('fillRect', (x, y, w, h) => f.rects.push([x, y, w, h, ctx.fillStyle]));
  watch('drawImage', (_, x, y, w, h) => { if ((w === 10 || w === 8) && h === w) f.sprites.push([x, y]); });
  watch('moveTo', (x, y) => { last = [x, y]; });
  watch('lineTo', (x, y) => { if (last) f.lines.push([...last, x, y]); });
  watch('createRadialGradient', (_, __, ___, x, y, r) => { if (r === 11) f.ball = [x, y]; });
}

async function fixture(page, url) {
  const cdp = await page.context().newCDPSession(page);
  const wait = (fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout });
  let opened, screen;
  const xy = ([x, y]) => [screen.x + x * screen.sx, screen.y + y * screen.sy];
  const tap = point => page.touchscreen.tap(...xy(point));
  const button = async selector => {
    // The Play button pulses continuously, so Playwright's stable-box check would never finish.
    const box = await page.locator(selector).boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };
  const touch = (type, point) => {
    const [x, y] = point ? xy(point) : [];
    return cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ x, y }] : [] });
  };
  const open = async (id, play = true) => {
    if (opened) await page.evaluate(id => __gs.only(id, true, true), id);
    else await page.goto(url + '?only=' + id);
    opened = true;
    await wait(id => window.__gs?.active?.def?.id === id, id, 90000);
    if (!play) return;
    await button('#feed .slide .overlay button.play:visible');
    await wait(() => __gs.active.failed || (__gs.active.state === 'playing' && !__gs.active.starting), null, 90000);
    screen = await page.evaluate(() => {
      const s = __gs.active, r = s.canvas.getBoundingClientRect();
      if (s.failed) throw Error('failed to play ' + s.def.id);
      return { x: r.left, y: r.top, sx: r.width / s.w, sy: r.height / s.h, w: s.w, h: s.h, badge: s.api.scoreArea() };
    });
    await page.evaluate(observe);
    await wait(() => phone.frame > 1);
    return screen;
  };
  const leave = async () => {
    await wait(() => __gs.playTraces().at(-1)?.timing.afterInput != null);
    await open('stack', false);
    const idle = await page.evaluate(() => {
      const before = [phone.listening(), phone.active()];
      phone.visible(false); phone.visible(true);
      return [before, [phone.listening(), phone.active()]];
    });
    for (const state of idle) assert.deepEqual(state, [[0, 0, 0], []], 'no motion listeners or live camera/mic tracks after leaving or returning to foreground');
  };
  const pause = async () => {
    await page.evaluate(() => { phone.visible(false); phone.visible(true); });
    await wait(() => __gs.active.paused);
  };
  const resume = async () => {
    await button('.pause-ov .play:visible');
    await wait(() => !__gs.active.paused);
  };
  return { page, open, leave, pause, resume, tap, wait, down: p => touch('touchStart', p), move: p => touch('touchMove', p), up: () => touch('touchEnd') };
}

async function simple({ page, open, wait, tap, down, move, up }) {
  const ant = await open('ant-trail');
  const [hill, crumb] = await page.evaluate(() => {
    const nest = phone.rects.findIndex(([, , w, h]) => w === 24 && h === 8);
    const [x, y] = phone.rects[nest];
    // The ants can reach any crumb. Prefer a short trail away from the spider in the upper right.
    const pieces = phone.rects.slice(nest).filter(([, , w, h]) => w === 2 && h === 2);
    pieces.sort(([a, b], [c, d]) => Math.hypot(a - x, b - y) - Math.hypot(c - x, d - y));
    return [[x + 12, y + 4], pieces[0].slice(0, 2)];
  });
  assert(Math.min(hill[1], crumb[1]) > ant.badge.bottom);
  await down(hill);
  for (let i = 1; i <= 8; i++) await move(hill.map((p, k) => p + (crumb[k] - p) * i / 8));
  await up();
  await wait(() => __gs.active.score >= 1);
  console.log('Ant Trail delivered food by touch', hill, crumb);

  const { w, h, badge } = await open('arrow-maze');
  const side = Math.floor(Math.min(w - 8, h - 34) / 6);
  const x = Math.round((w - side * 6) / 2) + 3 * side + (side >> 1), y = 14 + 3 * side + (side >> 1);
  assert(y > badge.bottom);
  await wait(() => phone.time >= 1.2);
  const arrow = () => page.evaluate(([x, y]) => {
    const [[a, b]] = phone.rects.filter(([a, b, w, h]) => w === 1 && h === 1 && Math.abs(x - a) <= 3 && Math.abs(y - b) <= 3);
    return [(x - a) / 3, (y - b) / 3];
  }, [x, y]);
  const turn = async point => {
    // The browser can draw several frames while the tap is in transit.
    // Count from the touch that reached this canvas, including for Reset.
    await page.evaluate(() => {
      phone.tapFrame = null;
      __gs.active.canvas.addEventListener('pointerdown', () => { phone.tapFrame = phone.frame; }, { once: true });
    });
    await tap(point);
    await wait(() => phone.tapFrame !== null && phone.frame > phone.tapFrame + 2);
    return arrow();
  };
  const initial = await arrow(), rotated = await turn([x, y]);
  assert.equal(Math.hypot(...initial), 1);
  assert.deepEqual(rotated, [-initial[1] || 0, initial[0]]);
  assert.deepEqual(await turn([w / 2 - 28, 14 + side * 6 + 11]), initial);
  console.log('Arrow Maze turned a tile and restored it', initial, rotated);

  const parts = () => page.evaluate(async () => {
    const m = await __gs.gs();
    return ['toon', 'hd', 'models', 'ai', 'hear', 'phoneai'].filter(p => m.partsReady([p]));
  });
  assert.deepEqual(await parts(), [], 'the simple cards should not start 3D or AI kits');
  assert.deepEqual(await page.evaluate(() => performance.getEntriesByType('resource').map(e => e.name)
    .filter(n => /(?:onnx|mediapipe|tensorflow|gs-(?:3d|light|world|view|smart)-|\.tflite|\.task\b)/i.test(n))), []);
  assert.deepEqual(await page.evaluate(() => [phone.listening(), phone.asks, __gs.gpuMade()]), [[0, 0, 0], [], false]);

  for (const sign of [1, -1]) {
    const card = await open('bumper-bowl');
    await page.evaluate(async () => {
      const proto = (await __gs.gs()).default.toon.View.prototype;
      phone.car = null;
      if (phone.watching) return;
      phone.watching = true;
      const put = proto.put;
      proto.put = function (kind, p, opts) {
        if (kind === 'car0') phone.car = [p[0], opts.ry];
        return put.apply(this, arguments);
      };
    });
    await wait(() => phone.car);
    const origin = await page.evaluate(() => phone.car[0]);
    const point = [card.w / 2, card.h * .72];
    assert(point[1] > card.badge.bottom);
    await down(point);
    await move([point[0] + sign * 35, point[1]]);
    await wait(([start, dir]) => (phone.car[0] - start) * dir > 1 && Math.cos(phone.car[1]) * dir > .95, [origin, sign]);
    await up();
    assert.deepEqual(await parts(), ['toon']);
    assert(await page.evaluate(() => !__gs.gpuMade() && __gs.gl3d().calls > 0));
    console.log('Bumper Bowl steered in WebGL', await page.evaluate(() => phone.car));
    await open('stack', false);
  }
}

// Reconstruct the route from the actual walls drawn on screen. Follow the
// centres of each straight run, compensating for momentum with the last frame.
function mazePath({ w, lines }) {
  const left = (w - 7 * 46) / 2, pos = n => [left + (n % 7) * 46 + 23, 115 + Math.floor(n / 7) * 46];
  const blocked = new Set(lines.map(([a, b, x, y]) => [(a + x) / 2, (b + y) / 2].join(',')));
  const prev = new Map([[0, null]]);
  for (const [n] of prev) {
    for (const d of [1, 7, -1, -7]) {
      const k = n + d;
      if (k < 0 || k >= 77 || prev.has(k)) continue;
      const [a, b] = pos(n), [x, y] = pos(k);
      if (Math.hypot(x - a, y - b) !== 46 || blocked.has([(x + a) / 2, (y + b) / 2].join(','))) continue;
      prev.set(k, n);
    }
  }
  assert.equal(prev.size, 77, 'all cells are reachable');
  const path = [];
  for (let n = 76; n != null; n = prev.get(n)) path.unshift(n);
  return path.filter((n, i) => n && n - path[i - 1] !== path[i + 1] - n).map(pos);
}

async function tilt({ page, open, wait, tap, down, up, leave }, granted) {
  const { w, h } = await open('tilt-maze');
  const path = mazePath(await page.evaluate(() => ({ w: __gs.active.w, lines: phone.lines })));
  const [x, y] = await page.evaluate(() => phone.ball);
  const direction = [Math.sign(path[0][0] - x), Math.sign(path[0][1] - y)];
  if (granted) {
    await wait(() => phone.listening().every(n => n === 1));
    await tap([w / 2, h / 2]);
    const value = await page.evaluate(async ([dx, dy]) => {
      const d = (await __gs.gs()).default.device;
      phone.orient(0, 60); phone.orient(30 * dx, 60 + 30 * dy);
      return d.tilt();
    }, direction);
    assert.deepEqual(value, { x: direction[0], y: direction[1] });
    await wait(([x, y]) => Math.hypot(phone.ball[0] - x, phone.ball[1] - y) > 18, [x, y]);
    assert.deepEqual(await page.evaluate(async () => {
      const d = (await __gs.gs()).default.device;
      d.calibrateTilt(); phone.orient(8, 47);
      return d.tilt();
    }), { x: 0, y: 0 });
    console.log('Tilt Maze responded to orientation, then recalibrated');
  } else {
    assert.equal(await page.evaluate(async () => (await __gs.gs()).default.device.tilt()), null);
    assert.deepEqual(await page.evaluate(() => phone.listening()), [0, 0, 0]);
    await down([w / 2, h / 2]);
    const result = await page.evaluate(async route => {
      const s = __gs.active, rect = s.canvas.getBoundingClientRect(), id = [...s.input.pointers.keys()][0];
      let i = 0, last = phone.ball, t = phone.time;
      const axis = (dist, v) => {
        const target = Math.sign(dist) * Math.min(185, Math.sqrt(1300 * Math.abs(dist)));
        return Math.max(-1, Math.min(1, (target - v) * .018));
      };
      const deadline = performance.now() + 60000;
      while (!s.score && s.state === 'playing' && phone.time < 31 && performance.now() < deadline) {
        await new Promise(requestAnimationFrame);
        const dt = phone.time - t;
        if (dt <= 0) continue;
        const [x, y] = phone.ball;
        if (i + 1 < route.length && Math.hypot(x - route[i][0], y - route[i][1]) < 8) i++;
        const dx = axis(route[i][0] - x, (x - last[0]) / dt), dy = axis(route[i][1] - y, (y - last[1]) / dt);
        const clientX = rect.x + rect.width * (.5 + dx * 50 / s.w), clientY = rect.y + rect.height * (.5 + dy * 50 / s.h);
        s.canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: id, pointerType: 'touch', clientX, clientY, buttons: 1, bubbles: true }));
        last = phone.ball; t = phone.time;
      }
      return { score: s.score, corners: i, seconds: +t.toFixed(2) };
    }, path);
    await up();
    assert.equal(result.score, 1, JSON.stringify(result));
    console.log('Tilt Maze touch-only route completed', result);
  }
  assert((await page.evaluate(() => phone.asks)).includes('DeviceMotionEvent'));
  if (granted) await afterOver({ page, wait });
  await leave();
}

// Leave a finished round, then press Play on a motion-only subscriber before the old
// preview's deferred reset. That reset cannot tear down the new card's active listeners.
async function afterOver({ page, wait }) {
  await page.evaluate(async () => {
    await __gs.remote.load('swing-pump');
    phone.previous = __gs.active;
    phone.previous.api.over();
    __gs.shared('swing-pump');
  });
  await wait(() => __gs.active?.def.id === 'swing-pump' && !__gs.active.loading);
  const point = await page.evaluate(() => {
    const r = __gs.active.overlay.querySelector('.play').getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  });
  await page.touchscreen.tap(...point);
  await wait(() => __gs.active.state === 'playing');
  assert.deepEqual(await page.evaluate(() => [phone.previous.state, phone.listening()]), ['over', [1, 1, 1]], 'landed before deferred reset');
  await wait(() => phone.previous.state === 'ready');
  assert.deepEqual(await page.evaluate(() => phone.listening()), [1, 1, 1], 'previous preview reset must not stop the new motion subscription');
  const center = await page.evaluate(() => {
    const r = __gs.active.canvas.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  });
  await page.touchscreen.tap(...center);
  console.log('Swing Pump kept its motion subscription after the previous preview reset');
}

async function main() {
  const scenarios = { simple, tilt, garden, beat, goals: require('./lib/touch-goals.cjs').goals };
  const args = process.argv.slice(2), names = args.length ? args : ['simple', 'tilt', 'garden', 'beat'];
  for (const name of names) assert(Object.hasOwn(scenarios, name), 'unknown fixture ' + name);
  const work = mkdtempSync(join(tmpdir(), 'gs-touch-')), files = new Map(), errors = [];
  const host = createServer((req, res) => {
    const key = req.url.split('?')[0], data = files.get(key);
    res.writeHead(data ? 200 : 404, { 'Access-Control-Allow-Origin': '*', 'Content-Type': key.endsWith('.json') ? 'application/json' : 'text/javascript' });
    res.end(data);
  });
  let app, browser;
  try {
    host.listen(0, '127.0.0.1'); await once(host, 'listening');
    const origin = 'http://127.0.0.1:' + host.address().port;
    app = await build(work, origin, files);
    browser = await chromium.launch({ channel: process.env.CHANNEL || undefined,
      args: process.env.CHANNEL ? ['--enable-gpu'] : ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
    for (const name of names) for (const granted of ['simple', 'goals'].includes(name) ? [false] : [false, true]) {
      const page = await browser.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
      const label = name + (granted ? ' supported' : ' denied');
      const caught = [];
      try {
        page.on('pageerror', e => caught.push(e.message));
        page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) caught.push(m.text()); });
        await page.addInitScript(phone, granted);
        await page.route('**/*', route => {
          const u = new URL(route.request().url());
          return u.origin === origin || u.origin === new URL(app.url).origin || ['blob:', 'data:'].includes(u.protocol) ? route.continue() : route.abort();
        });
        await scenarios[name](await fixture(page, app.url), granted);
        assert.deepEqual(caught, []);
      } catch (error) {
        const state = await page.evaluate(() => ({
          card: window.__gs?.active?.def.id, game: window.__gs?.active?.state, time: window.phone?.time,
          asks: window.phone?.asks, listening: window.phone?.listening(), tracks: window.phone?.active(),
        })).catch(() => null);
        console.error(label, state, caught, error);
        errors.push(label);
      } finally { await page.close(); }
    }
    assert.deepEqual(errors, []);
    console.log('Signed touch fixtures OK', names.join(', '));
  } finally {
    await browser?.close();
    await app?.server.close();
    host.close();
    rmSync(work, { recursive: true, force: true });
  }
}

async function garden({ page, open, wait, tap, down, move, up, pause, resume, leave }, granted) {
  const { w, h } = await open('bubble-garden');
  await wait(() => ['denied', 'on'].includes(window.__hdView?.camState));
  const button = [w - 74, h - 59];
  assert(!(await page.evaluate(() => phone.asks.includes('mic'))), 'only ask for the mic after tapping its button');
  if (granted) {
    await wait(() => __hdView.seeing && __hdView.cal?.done);
    await down([w / 2, h / 2]);
    await move([w / 2, h / 2 + 22]);
    await up();
    await wait(() => __hdView.eyeH > 1.35);
    const done = await page.evaluate(() => {
      const b = __hdView.cal.done;
      return [b.x + b.w / 2, b.y + b.h / 2];
    });
    await tap(done);
    await wait(() => !__hdView.calibrating);
    await page.evaluate(() => { phone.eye = __hdView.eyeH; phone.orient(0, 67); });
    await wait(() => __hdView.sensor);
    assert(await page.evaluate(() => phone.eye > 1.35 && __hdView.eyeH === phone.eye), 'keep the adjusted floor through rendering');
  } else {
    assert.equal(await page.evaluate(() => __hdView.camState), 'denied');
    const yaw = await page.evaluate(() => __hdView.yaw);
    await down([w / 2, h * .45]);
    await move([w / 2 + 16, h * .45]);
    await move([w / 2 + 26, h * .45]);
    await up();
    await wait(y => Math.abs(__hdView.yaw - y) > .06, yaw);
  }
  await tap(button);
  await wait(() => phone.asks.includes('mic'));
  if (!granted) await down(button);
  await wait(() => __hdView.scene.children.some(o => o.visible && o.geometry?.parameters?.radius === .06)
    && phone.rects.some(([x, y, w, h]) => x === 14 && y === 36 && h === 8 && w < 77));
  if (!granted) await up();
  assert.deepEqual(await page.evaluate(() => phone.active()), granted ? ['audio', 'video'] : []);
  if (granted) {
    // Simulate an in-flight camera request across a pause. The old answer must
    // neither replace the resumed stream nor suppress its fresh permission request.
    await page.evaluate(() => { phone.delayCamera = true; __hdView.off(); });
    await wait(() => typeof phone.releaseCamera === 'function');
  }
  await pause();
  assert.deepEqual(await page.evaluate(() => phone.active()), []);
  await resume();
  if (granted) {
    await wait(() => __hdView.seeing);
    await page.evaluate(() => phone.releaseCamera());
    await wait(() => phone.lateTrack?.readyState === 'ended');
    assert(await page.evaluate(() => __hdView.seeing && !__hdView.calibrating && __hdView.eyeH === phone.eye));
    assert.deepEqual(await page.evaluate(() => phone.active()), ['video'], 'no surprise microphone request on resume');
    await tap(button);
    await wait(() => phone.active().includes('audio'));
  } else {
    await down(button); await up();
    assert.equal(await page.evaluate(() => phone.asks.filter(k => k === 'mic').length), 1, 'no repeated prompt after denial');
  }
  await leave();
  console.log('Bubble Garden', granted ? 'camera, floor, gyro, microphone and restart' : 'drag and hold with camera, gyro and microphone denied');
}

async function beat({ page, open, wait, pause, resume, tap, leave }, calibrated) {
  await open('beat-crypt');
  const offset = await page.evaluate(async calibrated => {
    const kit = (await __gs.gs()).default.rhythm;
    if (calibrated) {
      const c = new kit.Calibrate({ bpm: 108, skip: 0 });
      for (let i = 1; i < 7; i++) { c.beat.time = i * c.beat.spb + .111; c.tap(); }
      c.finish();
    }
    const original = kit.Beat.prototype.start;
    kit.Beat.prototype.start = function () {
      phone.beat = this;
      return original.apply(this, arguments);
    };
    return kit.lag();
  }, calibrated);
  assert.equal(offset, calibrated ? .111 : 0);
  await tap([80, 85]);
  await wait(() => phone.beat?.running && __gs.soundtrack.now?.playing);
  await pause();
  const held = await page.evaluate(() => [phone.beat.time, __gs.soundtrack.now?.playing]);
  assert.equal(held[1], false, 'music should pause');
  await page.waitForTimeout(400);
  assert.deepEqual(await page.evaluate(() => [phone.beat.time, __gs.soundtrack.now?.playing]), held);
  await resume();
  await wait(t => phone.beat.time > t && __gs.soundtrack.now?.playing, held[0]);
  // Freeze only the Beat time source, to tap near a precise boundary without
  // depending on the host's sound delay, event-loop jitter or frame rate.
  await page.evaluate(() => {
    phone.beat.update = function () { this.onBeat = false; return this; };
  });
  const frame = async n => {
    const before = await page.evaluate(n => {
      phone.beat.time = n * phone.beat.spb;
      return phone.frame;
    }, n);
    await wait(b => phone.frame > b + 1, before);
    return page.evaluate(() => {
      const pips = phone.rects.filter(([, y, w, h]) => y === 3 && w === 3 && h === 5);
      return { torch: pips.filter(p => p[4] === pips[0][4]).length, hero: phone.sprites.at(-1) };
    });
  };
  const early = await frame(.85);
  const target = await page.evaluate(([x, y]) => {
    const tiles = phone.rects.filter(([, , w, h]) => w === 12 && h === 12);
    const origin = tiles.find(([a, b]) => a + 1 === x && b + 1 === y);
    const [a, b] = tiles.find(([i, j, , , color]) => color === origin[4] && Math.hypot(i + 1 - x, j + 1 - y) === 12);
    return [a + 6, b + 6];
  }, early.hero);
  const lag = offset * 108 / 60;
  await frame(1.2 + lag);
  await tap(target);
  await wait(t => phone.time > t + .16, await page.evaluate(() => phone.time));
  const moved = await frame(1.29 + lag), missed = await frame(2.29 + lag);
  assert.deepEqual([early.torch, moved.torch, missed.torch], [6, 6, 5], 'bill a miss only when its own timing window closes');
  assert.deepEqual(moved.hero, target.map(x => x - 5), 'accepted step along a visible passage');
  await leave();
  assert.equal(await page.evaluate(() => __gs.soundtrack.now?.playing === true), false);
  console.log('Beat Crypt paused, resumed and stepped', { lag: offset, torch: [early.torch, moved.torch, missed.torch] });
}

main().catch(error => { console.error(error); process.exitCode = 1; });
