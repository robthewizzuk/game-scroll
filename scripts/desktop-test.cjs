// Checks the Mac and Windows app (desktop/, Electron; guide docs/desktop.md).
//
//   npm run build:bundled && node scripts/desktop-test.cjs
//       The app as it is being worked on (desktop/main.cjs with desktop/node_modules' Electron) over the test
//       build in dist/ (every game built in): the app's address, what the page can reach, the computer's speed
//       class and frame rate, a 2D game and a Next Gen game played, gamescroll:// links, links out, and
//       that the page can't leave the app or read its files. (Linux: run it under xvfb-run.) On Linux it then opens it as a
//       ROG Ally X in Steam's games mode: full screen and the screen's size, drawn bigger, its class, real touches asked
//       of gamescope, no on-screen sticks, mouse drags that change game, Settings › Check, and the feed, Settings and a
//       touch game played with a controller alone (--no-handheld: not that).
//   node scripts/desktop-test.cjs --app "<the built app's program>"
//       A packaged app (CI, after electron-builder; games stream from the games host, as players get them):
//       it opens on its own address, streams the catalogue and a game, and its page has no errors.
//       e.g. desktop/release/mac-arm64/Game Scroll.app/Contents/MacOS/Game Scroll,
//            desktop/release/win-unpacked/Game Scroll.exe, desktop/release/linux-unpacked/game-scroll-desktop
// About a minute either way. Exit code 1 on any failure.
const { _electron, chromium } = require('playwright');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const ROOT = path.resolve(__dirname, '..'), DESK = path.join(ROOT, 'desktop');
const argv = process.argv.slice(2), appAt = argv.includes('--app') ? argv[argv.indexOf('--app') + 1] : null;
let failed = 0;
const ok = (cond, what, more = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} ${what}${more ? ' (' + more + ')' : ''}`); if (!cond) failed++; };
const watch = p => { const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errs.push(m.text()); }); return errs; };

async function dev() {
  if (!fs.existsSync(path.join(ROOT, 'dist/index.html'))) throw new Error('no dist/: run npm run build:bundled first');
  const exe = require(path.join(DESK, 'node_modules/electron'));   // (the path to its Electron)
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-desk-'));
  const app = await _electron.launch({
    executablePath: exe, args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), DESK],
    env: { ...process.env, GS_WEB: path.join(ROOT, 'dist'), GS_USER_DATA: data },
  });
  try {
    const p = await app.firstWindow(), errs = watch(p);
    await p.waitForFunction(() => window.__gs, null, { timeout: 60000 }); await p.waitForTimeout(800);
    const f = await p.evaluate(() => ({ origin: location.origin, secure: isSecureContext, desk: window.gsDesktop ? { os: gsDesktop.os, version: gsDesktop.version, open: typeof gsDesktop.onOpenUrl } : null, node: typeof require + typeof process + typeof module, info: __gs.desk() }));
    ok(f.origin === 'https://localhost' && f.secure, 'the app runs at https://localhost, a secure page (the Android app\'s address)', f.origin);
    ok(f.desk && ['mac', 'windows', 'linux'].includes(f.desk.os) && /^\d+\.\d+\.\d+$/.test(f.desk.version) && f.desk.open === 'function', 'window.gsDesktop says which computer and version', JSON.stringify(f.desk));
    ok(f.node === 'undefinedundefinedundefined', 'nothing of Node reaches the page');
    ok(f.info.desktop && ['top', 'mid', 'low'].includes(f.info.klass), 'the engine knows it is on a computer', `class ${f.info.klass}, ${f.info.hz} Hz, 2D ${f.info.auto2d} fps, 3D ${f.info.auto3d} fps`);
    ok(f.info.auto2d === f.info.hz, '2D games run at the screen\'s own rate');
    // the app's files, and nothing else of the computer's
    const files = await p.evaluate(async () => {
      const st = async u => { try { return (await fetch(u)).status; } catch (e) { return 'refused'; } };
      return { page: await st('/index.html'), up: await st('/%2e%2e/main.cjs'), up2: await st('/..%2fpackage.json'), none: await st('/no-such-file.js'), wasm: (await fetch([...performance.getEntriesByType('resource')].map(r => r.name).find(n => n.endsWith('.wasm')) || '/index.html')).headers.get('content-type') };
    });
    ok(files.page === 200 && files.none === 404, 'the app\'s own files are served, a missing one is a 404');
    ok(files.up !== 200 && files.up2 !== 200, 'files outside the app can\'t be read', `${files.up} ${files.up2}`);
    // links out of the app go to the browser; the window never leaves the app
    await app.evaluate(({ shell }) => { global.__opened = []; shell.openExternal = async u => { global.__opened.push(u); }; });
    await p.evaluate(() => { window.open('https://example.com/a'); });
    await p.evaluate(() => { const a = document.createElement('a'); a.href = 'https://example.com/b'; document.body.append(a); a.click(); a.remove(); });
    await p.waitForTimeout(600);
    const opened = await app.evaluate(() => global.__opened), wins = app.windows().length, at = await p.evaluate(() => location.origin);
    const went = new Set(opened);
    ok(went.has('https://example.com/a') && went.has('https://example.com/b') && wins === 1 && at === 'https://localhost', 'links out open in the browser, the window stays', JSON.stringify(opened));
    // the speed settings main.cjs gives Chromium: JavaScript's young space (a sweep about once a second, not several, for a 3D
    // game's ~700 KB of short-lived things a frame), and shaders without WebGPU's bounds checks (a read past an array's end
    // isn't clamped to its last element); and the heat and battery reading the engine steps down by (src/kit/power.js)
    const tune = await p.evaluate(async () => {
      const gc = await new Promise(res => {
        if (!performance.memory) return res(null);
        let last = performance.memory.usedJSHeapSize, drops = 0, keep = null; const t0 = performance.now();
        const f = now => { for (let i = 0; i < 7000; i++) keep = { x: i, y: [i, i + 1, i + 2] }; const u = performance.memory.usedJSHeapSize; if (u < last - 1e6) drops++; last = u; if (now - t0 < 5000) requestAnimationFrame(f); else res(+(drops / 5).toFixed(1)); };
        requestAnimationFrame(f);
      });
      let oob = null;
      try {
        const a = await navigator.gpu?.requestAdapter(), d = a && await a.requestDevice();
        if (d) {
          const B = GPUBufferUsage, src = d.createBuffer({ size: 256, usage: B.STORAGE | B.COPY_DST }), out = d.createBuffer({ size: 16, usage: B.STORAGE | B.COPY_SRC }), rd = d.createBuffer({ size: 16, usage: B.MAP_READ | B.COPY_DST }), k = d.createBuffer({ size: 16, usage: B.UNIFORM | B.COPY_DST });
          d.queue.writeBuffer(src, 0, new Uint32Array(64).map((_, i) => i)); d.queue.writeBuffer(k, 0, new Uint32Array([10, 0, 0, 0]));
          const m = d.createShaderModule({ code: '@group(0) @binding(0) var<storage, read> a: array<u32>; @group(0) @binding(1) var<storage, read_write> o: array<u32>; @group(0) @binding(2) var<uniform> k: vec4u; @compute @workgroup_size(1) fn main() { o[0] = a[k.x]; }' });
          const pl = d.createComputePipeline({ layout: 'auto', compute: { module: m, entryPoint: 'main' } });
          const bg = d.createBindGroup({ layout: pl.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: src, offset: 0, size: 16 } }, { binding: 1, resource: { buffer: out } }, { binding: 2, resource: { buffer: k } }] });
          const e = d.createCommandEncoder(), c = e.beginComputePass(); c.setPipeline(pl); c.setBindGroup(0, bg); c.dispatchWorkgroups(1); c.end(); e.copyBufferToBuffer(out, 0, rd, 0, 16); d.queue.submit([e.finish()]);
          await rd.mapAsync(GPUMapMode.READ); oob = new Uint32Array(rd.getMappedRange())[0]; d.destroy();
        }
      } catch (err) { oob = 'error ' + err.message; }
      return { gc, oob, power: await gsDesktop.power() };
    });
    ok(tune.gc != null && tune.gc < 2, 'JavaScript\'s young space is a computer\'s size (few sweeps of short-lived things)', `${tune.gc} a second`);
    ok(tune.oob === null || tune.oob === 10, 'shaders run without WebGPU\'s bounds checks', tune.oob === null ? 'no WebGPU here' : `index 10 of 4 read ${tune.oob}`);
    ok(tune.power && typeof tune.power.thermal === 'string' && typeof tune.power.battery === 'boolean', 'the app says the computer\'s heat and battery', JSON.stringify(tune.power));
    // a 2D game, played with the mouse
    await p.evaluate(() => __gs.only('sky-drifter', true)); await p.waitForTimeout(400);
    await p.waitForFunction(() => __gs.active && __gs.active.def.id === 'sky-drifter' && !__gs.active.loading, null, { timeout: 30000 });
    await p.evaluate(() => __gs.start());
    const r = await p.evaluate(() => { const c = __gs.active.canvas.getBoundingClientRect(); return { x: c.x, y: c.y, w: c.width, h: c.height }; });
    for (let i = 0; i < 12; i++) { await p.mouse.move(r.x + r.w * (.2 + .6 * Math.random()), r.y + r.h * (.3 + .5 * Math.random())); await p.mouse.down(); await p.waitForTimeout(120); await p.mouse.up(); }
    ok((await p.evaluate(() => __gs.active.state)) !== 'ready' && !errs.length, 'a 2D game plays with the mouse', errs.join(' | '));
    // a Next Gen game draws
    errs.length = 0;
    await p.evaluate(() => __gs.only('bunker-breakout', true));
    await p.waitForFunction(() => __gs.active && __gs.active.def.id === 'bunker-breakout' && !__gs.active.loading, null, { timeout: 90000 });
    await p.evaluate(() => __gs.start()); await p.waitForTimeout(3000);
    const hd = await p.evaluate(async () => { const H = (await __gs.gs()).default.hd.HD; return { name: H.name, rw: H.info.rw, rh: H.info.rh, gpu: __gs.desk().gpu }; }).catch(e => ({ err: e.message }));
    ok(hd.rw > 0 && !errs.length, 'a Next Gen game draws', `${hd.err || ''}${hd.name} tier, ${hd.rw} x ${hd.rh} on ${hd.gpu ? 'WebGPU' : 'WebGL'}${errs.length ? ': ' + errs.join(' | ') : ''}`);
    // gamescroll:// links (the share page's "Open in the Game Scroll app"): one while running...
    await app.evaluate(({ app }) => { app.emit('open-url', { preventDefault() {} }, 'gamescroll://game/sky-drifter'); });
    const linked = await p.waitForFunction(() => __gs.active && __gs.active.def.id === 'sky-drifter', null, { timeout: 20000 }).then(() => true, () => false);
    ok(linked, 'a gamescroll:// link opens that game');
    // the window's size and place are kept for next time
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ width: 1000, height: 760 }));
    await p.waitForTimeout(900);
    let kept = null; try { kept = JSON.parse(fs.readFileSync(path.join(data, 'window.json'), 'utf8')); } catch (_) { /* not written */ }
    ok(kept && kept.bounds && kept.bounds.width === 1000, 'the window\'s size is kept for next time', JSON.stringify(kept && kept.bounds));
  } finally { await app.close().catch(() => {}); fs.rmSync(data, { recursive: true, force: true }); }
}

// A bare X server to stand in for Steam's own under gamescope, or null where Xvfb isn't here.
async function steamServer() {
  let n = 90; while (fs.existsSync(`/tmp/.X11-unix/X${n}`) && n < 120) n++;
  let proc; try { proc = spawn('Xvfb', [`:${n}`, '-screen', '0', '640x480x24'], { stdio: 'ignore' }); } catch (_) { return null; }
  let dead = false; proc.on('error', () => { dead = true; }); proc.on('exit', () => { dead = true; });
  for (let i = 0; i < 50 && !dead && !fs.existsSync(`/tmp/.X11-unix/X${n}`); i++) await new Promise(r => setTimeout(r, 100));
  if (dead || !fs.existsSync(`/tmp/.X11-unix/X${n}`)) { try { proc.kill(); } catch (_) { /* gone */ } return null; }
  await new Promise(r => setTimeout(r, 300));
  return { name: `:${n}`, proc };
}

// A games handheld in Steam's games mode (a ROG Ally X stood in for: GS_HANDHELD, desktop/device.cjs), played with a
// controller alone (one made up in the page: navigator.getGamepads). Linux only (the handheld facts are Linux's).
async function handheld() {
  const exe = require(path.join(DESK, 'node_modules/electron'));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-hand-'));
  const steamX = await steamServer();   // (gamescope's other X server, Steam's own)
  const app = await _electron.launch({
    executablePath: exe, args: ['--no-sandbox', DESK],
    env: { ...process.env, GS_WEB: path.join(ROOT, 'dist'), GS_USER_DATA: data, GS_HANDHELD: 'ROG Ally X RC72LA_RC72LA', GS_HANDHELD_VENDOR: 'ASUSTeK COMPUTER INC.', GS_HANDHELD_CPU: 'AMD Ryzen Z1 Extreme w/ Radeon 780M Graphics', SDL_GAMECONTROLLER_IGNORE_DEVICES: '0x0b05/0x1b4c', XDG_CURRENT_DESKTOP: 'gamescope' },
  });
  try {
    const p = await app.firstWindow(), errs = watch(p);
    await p.waitForFunction(() => window.__gs, null, { timeout: 60000 }); await p.waitForTimeout(800);
    const { zoomFor } = require(path.join(DESK, 'device.cjs'));
    const scr = await app.evaluate(({ screen, BrowserWindow }) => ({ h: screen.getPrimaryDisplay().size.height, full: BrowserWindow.getAllWindows()[0].isFullScreen() }));
    const f = await p.evaluate(() => ({ dev: gsDesktop.device, dpr: devicePixelRatio, ih: innerHeight, info: __gs.desk() }));
    ok(f.dev && f.dev.handheld && f.dev.handheld.id === 'rog-ally-x' && f.dev.console, 'a ROG Ally X is known as a handheld in console mode', JSON.stringify(f.dev && f.dev.handheld));
    ok(scr.full, 'console mode opens full screen');
    ok(Math.abs(f.dpr - zoomFor(scr.h)) < .01, 'and draws the app bigger to read from a hand\'s length', `zoom ${f.dpr} on a ${scr.h} px screen, ${f.ih} px tall to the page`);
    // (its class is the model's, 'top', unless it draws in software, as the test machine does: then 'low')
    ok(f.info.handheld === 'top' && f.info.pc && f.info.auto3d === Math.round(f.info.hz / Math.max(1, Math.floor(f.info.hz / 60))), 'a top handheld plays 3D games as a computer, held near 60 (Rob\'s Ally: 30 a second at a quarter busy, as a phone)', `handheld ${f.info.handheld}, class ${f.info.klass}, 3D ${f.info.auto3d} fps, 2D ${f.info.auto2d} fps`);
    // Steam's games mode (gamescope; here a bare X server): the window is the screen's size, as the X server sees it, and
    // gamescope is asked for real touches (STEAM_TOUCH_CLICK_MODE 4 on the screen's root window: desktop/x11.cjs)
    const x11 = require(path.join(DESK, 'x11.cjs')), X = await x11.open();
    const win = async () => { const xid = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNativeWindowHandle().readUInt32LE(0)); return X.geometry(xid); };
    const fits = g => g.x === 0 && g.y === 0 && Math.abs(g.width - X.width) <= 2 && Math.abs(g.height - X.height) <= 2;
    let g = await win();
    ok(fits(g), 'its window is the whole screen, at its corner', `${g.width}×${g.height} at ${g.x},${g.y} on ${X.width}×${X.height}`);
    ok((await X.get32(X.root, 'STEAM_TOUCH_CLICK_MODE'))?.[0] === 4, 'gamescope is asked to pass touches through as touches');
    await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setBounds({ x: 200, y: 60, width: 1000, height: 700 }); });
    await p.waitForTimeout(1500); g = await win();
    ok(fits(g), 'a window moved off the screen\'s size is put back', `${g.width}×${g.height} at ${g.x},${g.y}`);
    await X.set32(X.root, 'STEAM_TOUCH_CLICK_MODE', [1]); await p.waitForTimeout(2600);
    ok((await X.get32(X.root, 'STEAM_TOUCH_CLICK_MODE'))?.[0] === 4, 'and touches again after Steam set its mouse clicks back');
    // Gamescope runs an X server for Steam and one for games, and goes by the newest write on either. Steam writes its
    // mouse clicks on its own (on Rob's Ally, after the app's first write: touches stayed a mouse). Here a second bare X
    // server stands in for Steam's: the app answers each write there with real touches on its own, at once, while
    // gamescope says the app's window has the screen, and leaves Steam's choice alone while another has it.
    if (steamX) {
      const st = await x11.open({ display: steamX.name }), id = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNativeWindowHandle().readUInt32LE(0));
      const touchAtom = await X.atom('STEAM_TOUCH_CLICK_MODE'), writes = [];
      await X.watch(X.root, e => { if (e.atom === touchAtom) writes.push(Date.now()); });
      await st.set32(st.root, 'GAMESCOPE_FOCUSED_WINDOW', [id]); await st.setText(st.root, 'GAMESCOPE_FOCUS_DISPLAY', X.display);
      await p.waitForTimeout(1200);
      const answers = [];
      for (let i = 0; i < 3; i++) {
        const t0 = Date.now(); await st.set32(st.root, 'STEAM_TOUCH_CLICK_MODE', [1]); await p.waitForTimeout(700);
        const w = writes.find(t => t >= t0); answers.push(w ? w - t0 : null);
      }
      ok(answers.every(a => a != null && a < 300) && (await X.get32(X.root, 'STEAM_TOUCH_CLICK_MODE'))?.[0] === 4, 'Steam writing mouse clicks on its own X server is answered at once with real touches', `${answers.join(', ')} ms`);
      await st.set32(st.root, 'GAMESCOPE_FOCUSED_WINDOW', [0x1234567]); await st.setText(st.root, 'GAMESCOPE_FOCUS_DISPLAY', steamX.name);
      await p.waitForTimeout(500); const n0 = writes.length;
      await st.set32(st.root, 'STEAM_TOUCH_CLICK_MODE', [1]); await p.waitForTimeout(2500);
      ok(writes.length === n0, 'and is left alone while gamescope shows another window', `${writes.length - n0} writes`);
      await st.set32(st.root, 'GAMESCOPE_FOCUSED_WINDOW', [id]); await st.setText(st.root, 'GAMESCOPE_FOCUS_DISPLAY', X.display);
      await p.waitForTimeout(400);
      ok(writes.length > n0, 'and asked for again as soon as the app has the screen back');
      st.close();
    } else console.log('     (no second X server here: Steam\'s own X server not stood in for)');
    X.close();
    const look = await p.evaluate(async () => { const gs = (await __gs.gs()).default; return { cursor: document.documentElement.classList.contains('no-cursor'), sticks: gs.controls.onScreen() }; });
    ok(look.cursor && !look.sticks, 'no pointer arrow, and no on-screen sticks or buttons (the handheld\'s own are used)', JSON.stringify(look));
    // a made-up controller: buttons by the standard layout's numbers, and the pad Steam stands in for (left out)
    await p.evaluate(() => {
      const mk = (i, id) => ({ index: i, id, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) });
      window.__pad = mk(0, 'Microsoft X-Box 360 pad (STANDARD GAMEPAD Vendor: 045e Product: 028e)');
      window.__real = mk(1, 'ASUS ROG Ally X (STANDARD GAMEPAD Vendor: 0b05 Product: 1b4c)');
      navigator.getGamepads = () => [window.__pad, window.__real];
      dispatchEvent(new Event('gamepadconnected'));
    });
    const B = { a: 0, b: 1, x: 2, y: 3, l: 4, r: 5, select: 8, start: 9, ls: 10, up: 12, down: 13, left: 14, right: 15 };
    // press on both pads, as a handheld's own buttons and Steam's stand-in both would: it must count once
    const press = async (n, ms = 90) => { for (const g of ['__pad', '__real']) await p.evaluate(([g, i]) => { window[g].buttons[i] = { pressed: true, value: 1 }; }, [g, B[n]]); await p.waitForTimeout(ms); for (const g of ['__pad', '__real']) await p.evaluate(([g, i]) => { window[g].buttons[i] = { pressed: false, value: 0 }; }, [g, B[n]]); await p.waitForTimeout(160); };
    const id = () => p.evaluate(() => __gs.active && __gs.active.def.id);
    await p.waitForFunction(() => __gs.active && !__gs.active.loading, null, { timeout: 30000 });
    // (the feed may still be making the next card: a press then does nothing, as a key's does, so up to three)
    const first = await id();
    for (let i = 0; i < 3 && await id() === first; i++) { await press('down'); await p.waitForFunction(was => __gs.active && __gs.active.def.id !== was, first, { timeout: 5000 }).catch(() => {}); }
    const second = await id();
    ok(second && second !== first, 'the d-pad moves through the feed', `${first} → ${second}`);
    // (back up: a press while the feed is still settling on the card it scrolled to does nothing, as on the way down, so up
    // to three; one that moved two games would land past the first, not on it)
    for (let i = 0; i < 3 && await id() === second; i++) { await press('up'); await p.waitForFunction(was => __gs.active && __gs.active.def.id !== was, second, { timeout: 5000 }).catch(() => {}); }
    ok(await id() === first, 'one press is one game, though two pads report it', await id());
    const liked = () => p.evaluate(() => __gs.active.el.querySelector('.like').getAttribute('aria-pressed'));
    // (the app reads the pads once a frame: a 90 ms press is missed where a frame takes longer, as a Board game's card can
    // in software graphics on the test machine, so Y is held until the heart changes, up to 1.5 s: still one press)
    const hold = async (n, until) => {
      for (const g of ['__pad', '__real']) await p.evaluate(([g, i]) => { window[g].buttons[i] = { pressed: true, value: 1 }; }, [g, B[n]]);
      const got = await p.waitForFunction(until, null, { timeout: 1500 }).then(() => true, () => false);
      for (const g of ['__pad', '__real']) await p.evaluate(([g, i]) => { window[g].buttons[i] = { pressed: false, value: 0 }; }, [g, B[n]]);
      await p.waitForTimeout(160); return got;
    };
    const l0 = await liked();
    await hold('y', `__gs.active.el.querySelector('.like').getAttribute('aria-pressed') !== ${JSON.stringify(l0)}`);
    ok(await liked() !== l0, 'Y hearts the game', `${l0} → ${await liked()}`);
    await hold('y', `__gs.active.el.querySelector('.like').getAttribute('aria-pressed') === ${JSON.stringify(l0)}`);
    // the top bar and the game's buttons: View, then → to Settings, A opens it, ↓ moves inside it, B closes it
    await press('select');
    const inBar = await p.evaluate(() => !!document.activeElement && (!!document.activeElement.closest('.top') || !!document.activeElement.closest('.slide')) && document.documentElement.classList.contains('pad-ui'));
    ok(inBar, 'View goes to the top bar, with the focus ring');
    for (let i = 0; i < 8 && !(await p.evaluate(() => document.activeElement?.id === 'settings')); i++) await press('right');
    await press('a'); await p.waitForTimeout(300);
    const open = await p.evaluate(() => !!document.querySelector('dialog.settings[open]'));
    ok(open, 'A opens Settings from there');
    const at0 = await p.evaluate(() => document.activeElement?.outerHTML.slice(0, 60));
    await press('down'); await press('down');
    const at1 = await p.evaluate(() => ({ html: document.activeElement?.outerHTML.slice(0, 60), inside: !!document.activeElement?.closest('dialog.settings') }));
    ok(at1.inside && at1.html !== at0, '↓ moves between its buttons', `${at0} → ${at1.html}`);
    const ctl = await p.evaluate(() => !!document.querySelector('dialog.settings .set-pad') && !!document.querySelector('dialog.settings .set-quit'));
    ok(ctl, 'Settings says which button does what, and has Quit');
    await press('b'); await p.waitForTimeout(300);
    ok(!(await p.evaluate(() => !!document.querySelector('dialog[open]'))), 'B closes it');
    await press('b');
    // a mouse drag on the feed (a touch gamescope made a mouse) changes game as a finger's swipe does
    await p.waitForTimeout(600);
    const m0 = await id(), vw = await p.evaluate(() => [innerWidth, innerHeight]);
    for (let i = 0; i < 3 && await id() === m0; i++) {
      await p.mouse.move(vw[0] / 2, vw[1] * .7); await p.mouse.down();
      for (let k = 1; k <= 8; k++) { await p.mouse.move(vw[0] / 2, vw[1] * (.7 - k * .05)); await p.waitForTimeout(16); }
      await p.mouse.up();
      await p.waitForFunction(was => __gs.active && __gs.active.def.id !== was, m0, { timeout: 4000 }).catch(() => {});
    }
    const m1 = await id(), playing = await p.evaluate(() => __gs.active?.state);
    ok(m1 && m1 !== m0 && playing !== 'playing', 'a mouse drag up the feed goes to the next game, and doesn\'t start one', `${m0} → ${m1}, ${playing}`);
    // Settings › Check this handheld: plain lines about touch, the screen, the graphics and the frame rate
    await p.evaluate(() => document.getElementById('settings').click()); await p.waitForTimeout(300);
    const top = await p.evaluate(() => document.querySelector('dialog.settings section')?.textContent.replace(/\s+/g, ' ').trim() || '');
    ok(/^Check this handheld/.test(top), 'Settings opens with Check this handheld at the top (Rob didn\'t find it at the bottom)', top.slice(0, 160));
    await p.evaluate(() => document.querySelector('dialog.settings .set-check')?.click());
    const lines = await p.waitForFunction(() => { const l = [...document.querySelectorAll('.hh-check .hh-lines li')]; return l.length >= 5 && l.map(x => x.textContent); }, null, { timeout: 15000 }).then(h => h.jsonValue(), () => null);
    ok(lines && lines.some(t => /passthrough/.test(t)) && lines.some(t => /^✓Screen: /.test(t)) && lines.some(t => /Played as: a computer/.test(t)), 'Settings › Check says how touch, the screen and the frame rate are', (lines || []).join(' | ').slice(0, 600));
    if (steamX) ok(lines && lines.some(t => t.includes('Touch mode on each X server') && t.includes(steamX.name)), 'and the touch mode on each of gamescope\'s X servers', (lines || []).find(t => t.includes('Touch mode on each')));
    await p.evaluate(() => document.querySelector('.hh-check')?.close());
    // a game played by touch gets a pointer: the stick moves it, A is the finger
    await p.evaluate(() => __gs.only('fly-swatter', true)); await p.waitForTimeout(400);
    await p.waitForFunction(() => __gs.active && __gs.active.def.id === 'fly-swatter' && !__gs.active.loading, null, { timeout: 30000 });
    await press('a'); await p.waitForTimeout(600);
    const taps = await p.evaluate(() => { const g = __gs.active.game, log = window.__taps = []; for (const k of ['down', 'move', 'up']) { const f = g[k]; if (f) g[k] = (...a) => { log.push([k, Math.round(a[0]), Math.round(a[1]), a[a.length - 1]]); return f.apply(g, a); }; } return __gs.active.state; });
    // (held till the pointer is past the middle, up to 2 s: pads are read once a frame, and frames come slowly here)
    await p.evaluate(() => { window.__pad.axes[0] = 1; });
    await p.waitForFunction(() => { const c = document.querySelector('.pad-cursor'); const r = c?.parentElement?.getBoundingClientRect(); return r && c.getBoundingClientRect().left > r.left + r.width * 0.6; }, null, { timeout: 2000 }).catch(() => {});
    await p.waitForTimeout(100); await p.evaluate(() => { window.__pad.axes[0] = 0; });
    await press('a', 120);
    const t = await p.evaluate(() => ({ taps: window.__taps, cur: !!document.querySelector('.pad-cursor:not([hidden])'), w: __gs.active.w, hasUp: !!__gs.active.game.up }));
    const down = t.taps.find(x => x[0] === 'down'), up = t.taps.find(x => x[0] === 'up');
    ok(taps === 'playing' && down && (up || !t.hasUp) && down[1] > t.w / 2 && t.cur, 'a touch game gets a pointer: the stick moves it and A taps', JSON.stringify(t.taps.slice(-4)));
    ok(!errs.length, 'no page errors', errs.join(' | '));
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT.replace(/(\.png)?$/, '-handheld.png') });
  } finally { await app.close().catch(() => {}); fs.rmSync(data, { recursive: true, force: true }); steamX?.proc.kill(); }
}

async function packaged() {
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(appAt, [`--remote-debugging-port=${port}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; proc.stdout.on('data', d => { out += d; }); proc.stderr.on('data', d => { out += d; });
  let b = null;
  try {
    for (let i = 0; i < 60 && !b; i++) { await new Promise(r => setTimeout(r, 1000)); b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null); }
    ok(!!b, 'the built app starts', b ? '' : out.slice(-2000));
    if (!b) return;
    let p = null;
    for (let i = 0; i < 30 && !p; i++) { p = b.contexts().flatMap(c => c.pages()).find(x => x.url().startsWith('https://localhost')); if (!p) await new Promise(r => setTimeout(r, 1000)); }
    ok(!!p, 'its window opens the app at https://localhost', b.contexts().flatMap(c => c.pages()).map(x => x.url()).join(', '));
    if (!p) return;
    const errs = watch(p);
    await p.reload(); await p.waitForLoadState('load');
    // the catalogue and the first game come from the games host (the streamed app, as players get it)
    const card = await p.waitForFunction(() => document.querySelectorAll('.slide').length > 0 && !!document.querySelector('.slide canvas'), null, { timeout: 60000 }).then(() => true, () => false);
    await p.waitForTimeout(4000);
    const f = await p.evaluate(async () => {
      let gpu = null; try { const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }); gpu = a ? `${a.info?.vendor || '?'} ${a.info?.architecture || ''} ${a.info?.description || ''}`.trim() : 'none'; } catch (e) { gpu = 'error ' + e.message; }
      return { origin: location.origin, desk: window.gsDesktop ? `${gsDesktop.os} ${gsDesktop.version} (Electron ${gsDesktop.electron}, Chrome ${gsDesktop.chrome})` : null, title: document.querySelector('.slide .title, .slide h2, .g-title')?.textContent || document.title, cards: document.querySelectorAll('.slide').length, gpu };
    });
    ok(f.origin === 'https://localhost' && !!f.desk, 'the page is the app, with window.gsDesktop', f.desk || 'no gsDesktop');
    ok(card, 'the feed streams in its games from the games host', `${f.cards} cards`);
    console.log(`     WebGPU adapter: ${f.gpu}`);
    ok(!errs.length, 'no page errors', errs.join(' | '));
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  } finally { if (b) await b.close().catch(() => {}); proc.kill(); }
}

(appAt ? packaged() : dev().then(() => process.platform === 'linux' && !argv.includes('--no-handheld') ? handheld() : null)).catch(e => { console.error(e); failed++; }).finally(() => { console.log(failed ? `${failed} check(s) failed` : 'all desktop checks passed'); process.exit(failed ? 1 : 0); });
