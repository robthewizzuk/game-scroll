// Kit test part "speed": node scripts/kit-test.mjs speed   (every part: npm run kit-test)
import assert from 'node:assert/strict';
globalThis.window ??= globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {};   // what the kits it loads ask of a page

// phone class and frame rate (src/kit/speed.js), the screen's rate, and the battery and heat reading they go by
{
  const { heatOf, judge } = await import('../../src/kit/power.js');
  assert.equal(heatOf({ platform: 'android', thermal: 0, headroom: .4 }), 0, 'cool');
  assert.equal(heatOf({ platform: 'android', thermal: 2, headroom: -1 }), 1, 'Android moderate is warm');
  assert.equal(heatOf({ platform: 'android', thermal: 1, headroom: 1.02 }), 2, 'headroom 1 means throttling soon');
  assert.equal(heatOf({ platform: 'ios', thermal: 2 }), 2, 'iPhone serious is hot');
  // a computer's (the desktop app: macOS thermal state, the processor's speed limit on macOS and Windows)
  const { desktopHeat } = await import('../../src/kit/power.js');
  assert.deepEqual(desktopHeat({ thermal: 'nominal', limit: null }), { heat: 0, thermal: 0, headroom: null }, 'a cool Mac');
  assert.deepEqual(desktopHeat({ thermal: 'fair', limit: null }), { heat: 1, thermal: 1, headroom: null }, 'macOS fair is warm, as an iPhone\'s');
  assert.equal(desktopHeat({ thermal: 'serious' }).heat, 2, 'serious is hot'); assert.equal(desktopHeat({ thermal: 'critical' }).heat, 2);
  assert.deepEqual(desktopHeat({ thermal: 'unknown', limit: 100 }), { heat: 0, thermal: null, headroom: null }, 'Windows at full speed: cool, no thermal state');
  assert.equal(desktopHeat({ thermal: 'unknown', limit: 90 }).heat, 1, 'a processor slowed a little: warm');
  assert.equal(desktopHeat({ thermal: 'unknown', limit: 60 }).heat, 2, 'below three quarters: hot');
  assert.equal(desktopHeat(null).heat, 0, 'nothing said: cool');
  assert.deepEqual(desktopHeat({ thermal: 'unknown', headroom: .5 }), { heat: 0, thermal: null, headroom: .5 }, 'Linux: a chip at 70 C of 100 is cool, its headroom kept for the heat plan');
  assert.equal(desktopHeat({ headroom: .9 }).heat, 1, 'a headroom of .85 or more is warm'); assert.equal(desktopHeat({ headroom: 1.02 }).heat, 2, '1 or more hot');
  const p = { heat: 0, saver: false, level: .5, charging: false, saving: false, why: '' };
  assert.equal(judge(p, 0), false, 'nothing to save for');
  p.level = .15; assert.equal(judge(p, 1000), true, 'low battery'); assert.equal(p.why, 'the battery is low');
  p.charging = true; assert.equal(judge(p, 30000), true, 'held a minute after the reason goes');
  assert.equal(judge(p, 62000), false, 'then lets go');
  p.saver = true; judge(p, 70000); assert.equal(p.why, 'battery saver is on');
  { const q = { heat: 0, saver: false, level: .8, charging: true, saving: false, why: '', ahead: true }; judge(q, 200000); assert.equal(q.why, 'the phone is heating up', 'the heat model seeing it coming is a reason to save'); }
  // the battery's draw: microamps or milliamps, either sign, nothing while charging
  const { wattsOf } = await import('../../src/kit/power.js');
  assert.ok(Math.abs(wattsOf({ current: -1200000, voltage: 4000 }) - 4.8) < 1e-9, 'microamps draining (negative): 4.8 W');
  assert.ok(Math.abs(wattsOf({ current: 1200, voltage: 4000 }) - 4.8) < 1e-9, 'milliamps (a Samsung) read the same');
  assert.equal(wattsOf({ current: -1200000, voltage: 4000, charging: true }), null, 'nothing while charging');
  assert.equal(wattsOf({ voltage: 4000 }), null, 'no current, no watts');

  // the heat model (src/kit/heat.js): fitted from noisy headroom windows of a made-up phone, it finds where each load settles
  {
    const { HeatModel, holdable, heat, WARM, LOOK } = await import('../../src/kit/heat.js');
    const { power } = await import('../../src/kit/power.js');
    const real = { b: .25, a: .2, c: .1 };   // per minute: u 1 settles at 1.2, u .5 at .8, idle at .4; τ 4 min
    const R = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
    const gauss = () => Math.sqrt(-2 * Math.log(R() + 1e-12)) * Math.cos(2 * Math.PI * R());
    const m = new HeatModel(); let h = .45, last = h;
    for (let i = 0; i < 160; i++) {   // 40 minutes of 15 s windows, the load changing every 2 minutes
      const u = [.4, 1, .7, 1.3, .2][Math.floor(i / 8) % 5];
      for (let k = 0; k < 15; k++) h += (real.a * u - real.b * h + real.c) / 60;   // one second at a time
      const seen = h + gauss() * .01; m.add(last, seen, u, 15); last = seen;
    }
    assert.ok(m.ok, `fitted: ${JSON.stringify(m.pack().th)}`);
    for (const u of [.5, 1, 1.3]) assert.ok(Math.abs(m.steady(u) - (real.a * u + real.c) / real.b) < .08, `load ${u} settles near ${((real.a * u + real.c) / real.b).toFixed(2)}: ${m.steady(u).toFixed(3)}`);
    assert.ok(Math.abs(1 / m.b - 4) < 1.2, `time constant near 4 min: ${(1 / m.b).toFixed(2)}`);
    const t = m.secsTo(.5, 1, WARM); assert.ok(t > 0 && t < Infinity && Math.abs(m.at(.5, 1, t) - WARM) < 1e-6, 'the time to the warm line lands on it');
    assert.equal(m.secsTo(.5, .3, WARM), Infinity, 'a light load never gets there');
    // the holdable tier: CPU .3 and chip .6 on high (tier 2); each tier's chip work by its pixels
    const px = [.5, .85, 1.3, 2], rel = t2 => px[t2] / px[2];
    assert.equal(holdable(m, .15, .3, rel, 2), 2, 'high holds (settles near .76), ultra would not (.89)');
    assert.equal(holdable(m, .1, .2, t2 => px[t2] / px[1], 1), 2, 'a light game on medium may climb to high, which it holds');
    assert.equal(holdable(m, .6, 1, rel, 2), 1, 'never more than one tier under the one measured');
    assert.equal(holdable(new HeatModel(), .3, .6, rel, 2), 3, 'not fitted yet: no cap');
    // live: a phone heading for warm at full load is stepped down before it gets there, and stays down while full quality would heat it
    heat.reset({ th: [real.b, real.a, real.c], P: [1e-4, 0, 0, 0, 1e-4, 0, 0, 0, 1e-4], n: 30 }); power.heat = 0;
    let now = 1e6, hh = .55;
    const win = u => { for (let k = 0; k < 15; k++) hh += (real.a * u - real.b * hh + real.c) / 60; now += 15000; heat.step({ h: hh, u, dt: 15, now }); };
    let firstAhead = null;
    for (let i = 0; i < 40 && firstAhead == null; i++) { win(1.4); if (heat.ahead) firstAhead = hh; }
    assert.ok(firstAhead != null && firstAhead < WARM, `stepped down ahead, at headroom ${firstAhead?.toFixed(3)} (warm at ${WARM})`);
    assert.ok(heat.secs < LOOK, 'it said when');
    assert.equal(power.why, 'the phone is heating up', 'and power saving starts for it');
    for (let i = 0; i < 4; i++) win(.6);   // the cut load: lighter, but full quality would still heat it
    assert.ok(heat.ahead, 'held while full quality would still get warm soon');
    for (let i = 0; i < 60; i++) win(.6);
    assert.ok(heat.ahead === (heat.secs < LOOK), 'lets go only once full quality wouldn\'t reach warm for a while');
    heat.reset(); power.heat = 0;
    heat.oledForce = 1; assert.equal(heat.oled(), 1, 'OLED dimming pinned on'); heat.oledForce = null; heat.oled(1e12);
  }

  // the screen's rate (src/kit/screenrate.js): a game asks for the slowest rate its frames fit evenly (at least 60),
  // unknown rates ask for nothing
  const { pickRate, screen } = await import('../../src/kit/screenrate.js');
  assert.equal(pickRate([60, 120], 60), 60, 'a 60 fps game asks for 60');
  assert.equal(pickRate([60, 90, 120, 144], 30), 60, 'and so does one at 30: two refreshes a frame');
  assert.equal(pickRate([1, 10, 24, 30, 60, 120], 30), 60, 'never below 60');
  assert.equal(pickRate([60, 90, 120, 144], 120), 120, 'a 120 fps game on a 144 Hz screen: 120');
  assert.equal(pickRate([90, 144], 60), 144, 'no rate its frames fit evenly: the fastest');
  assert.equal(pickRate([], 60), 0, 'rates unknown: no wish');
  // HDR (screenrate.js): the window asks for HDR once HDR frames have drawn a moment, lets go a moment after the last;
  // a view's highlights go as far past white as the screen can show now, at most 2x
  {
    const { askHdr, hdrShown, holdHdr, hdrRoom, HDR_CAP } = await import('../../src/kit/screenrate.js');
    assert.equal(await (await import('../../src/kit/screenrate.js')).nativeHdr(10), false, 'off Android the phone is not asked whether the screen is HDR');
    const sent = [], send = o => { sent.push(o.on ? o.headroom : 0); };
    assert.equal(askHdr(0, send), false, 'no HDR frames: no ask'); assert.equal(sent.length, 0, 'and nothing sent (never asked)');
    hdrShown(10); assert.equal(askHdr(20, send), false, 'one frame is a card scrolled past');
    for (let t = 20; t <= 300; t += 16) hdrShown(t);
    assert.equal(askHdr(300, send), true, 'frames for a moment: asked'); assert.deepEqual(sent, [HDR_CAP], 'with room for 2x');
    askHdr(316, send); assert.equal(sent.length, 1, 'asked once, not every refresh');
    assert.equal(askHdr(1000, send), true, 'a short pause keeps it'); assert.equal(askHdr(2000, send), false, 'let go after the last frame');
    assert.deepEqual(sent, [HDR_CAP, 0]);
    const { screen: scr0, readScreen } = await import('../../src/kit/screenrate.js');
    assert.equal(scr0.asks, 2, 'the HDR check can say how many times the window was asked'); assert.equal(scr0.held, null, 'and nothing held where no phone says');
    await readScreen();
    holdHdr(4); askHdr(2100, send); assert.equal(sent.at(-1), 4, 'the HDR check holds it with room for 4x');
    holdHdr(0); askHdr(2200, send); assert.equal(sent.at(-1), 0, 'and lets go when closed');
    assert.equal(hdrRoom(0, false), HDR_CAP, 'not Android: the browser and system fit it to the screen');
    assert.equal(hdrRoom(0, true), 1, 'Android that does not say its headroom: nothing past white');
    assert.equal(hdrRoom(1, true), 1, 'a screen with no room now (before the window is HDR, bright sun): none');
    assert.equal(hdrRoom(1.6, true), 1.6, 'what the screen has'); assert.equal(hdrRoom(5, true), HDR_CAP, 'at most 2x');
    const { hdrFull } = await import('../../src/kit/screenrate.js');
    hdrFull(true); assert.equal(hdrRoom(3.93, true), 3.93, 'full screen: all the Fold offers'); assert.equal(hdrRoom(6, true), 4, 'up to 4x');
    assert.equal(askHdr(2300, send), false); hdrShown(2400); for (let t = 2400; t <= 2700; t += 16) hdrShown(t);
    askHdr(2700, send); assert.equal(sent.at(-1), 4, 'the window asks for 4x in full screen');
    hdrFull(false); askHdr(2716, send); assert.equal(sent.at(-1), 2, 'and 2x again back in the feed'); assert.equal(hdrRoom(3.93, true), 2);
    const { srgbEnc } = await import('../../src/kit/hd3d-gpu.js');
    assert.ok(Math.abs(srgbEnc(1) - 1) < 1e-9, 'paper white is 1'); assert.ok(Math.abs(srgbEnc(2) - 1.353) < .001, '2x the light is 1.35 encoded, not 2');
  }
  const sp = await import('../../src/kit/speed.js');
  const ng = { id: 'kt-ng', era: 'nextgen', fps: 60 }, flat = { id: 'kt-2d', fps: 30 };
  assert.equal(sp.screenWant(ng), 0, 'no rates known (the web): no wish');
  screen.rates = [60, 120]; screen.top = 120; sp.speed.klass = 'top';
  assert.equal(sp.screenWant(ng), 60, 'a 60 fps 3D game asks the screen for 60');
  assert.equal(sp.screenWant({ id: 'kt-ng30', era: 'nextgen', fps: 30 }), 60, 'and one locked at 30 too');
  assert.equal(sp.screenWant(flat), 60, 'a 30 fps 2D game asks for 60');
  assert.equal(sp.screenWant({ id: 'kt-2d-fast' }), 120, 'a 2D game at the screen\'s rate asks for 120');
  screen.rates = []; screen.top = 0; sp.speed.klass = null;
  for (let i = 0, t = 1000; i < 40; i++) sp.tick(t += 1000 / 120);
  assert.equal(sp.screenHz(), 120, 'the screen measures as 120 Hz');
  // a busy chip holds back refreshes (here two in three gaps are a refresh long): still a 120 Hz screen (the
  // middle gap read it as 60 on the Fold, 2026-11-13)
  for (let i = 0, t = 3000; i < 60; i++) sp.tick(t += (i % 3 ? 2 : 1) * 1000 / 120);
  assert.equal(sp.screenHz(), 120, 'refreshes the page did not get are not the screen\'s rate');

  // a phone's 3D game is locked at 60, or at 30 where its maker asks or the phone can't hold 60 (Rob, 2026-11-22:
  // "games always run at locked 30 or 60 depending on what the developer wants"); nothing is made between
  {
    sp.speed.klass = 'top';
    const g = { id: 'kt-lock', era: 'nextgen' }, g30 = { id: 'kt-lock30', era: 'nextgen', fps: 30 }, ar = { id: 'kt-lock-ar', era: 'ar' }, two = { id: 'kt-lock-2d' };
    assert.equal(sp.fpsFor(g), 60, 'a 3D game on a 120 Hz phone: 60, not the screen\'s rate');
    assert.equal(sp.fpsFor(ar), 60, 'an AR game too');
    assert.equal(sp.fpsFor(g30), 30, 'a game whose maker says fps: 30 is locked at 30');
    assert.equal(sp.stepDown(g30), false, 'and has nowhere lower to go');
    assert.equal(sp.fpsFor(two), 120, 'a 2D game keeps the screen\'s rate');
    assert.equal(sp.stepDown(g), true); assert.equal(sp.fpsFor(g), 30, 'a 3D game the phone can\'t hold at 60 steps down to 30');
    assert.equal(sp.stepUp(g), false, 'and keeps 30: a rate that goes back and forth is not a locked one');
    assert.equal(sp.fpsFor(g), 30, 'still 30');
    assert.equal(sp.stepDown(g), false, 'nothing below 30');
    sp.settledFor(g.id).fpsAt -= 25 * 3600 * 1000;
    assert.equal(sp.fpsFor(g), 60, 'a day later the step is let go and the game tries 60 again');
    sp.settle(g.id, { fps: 30 }); sp.setFpsPick(60);
    assert.equal(sp.fpsFor(g), 60, 'a rate the player pins in Settings wins over the step');
    assert.equal(sp.fpsFor(g30), 30, 'but never above the game\'s own');
    sp.setFpsPick(120); assert.equal(sp.fpsFor(g), 120, 'pinned 120: the player\'s choice'); assert.equal(sp.stepDown(g), false, 'and a pinned rate is not stepped');
    sp.setFpsPick('auto');
    assert.equal(sp.stepDown(two), true); assert.equal(sp.fpsFor(two), 60, 'a 2D game steps 120 to 60');
    assert.equal(sp.stepUp(two), true); assert.equal(sp.fpsFor(two), 120, 'and back up: the lock is for 3D games');
    // a round's own 30 (holdRound: the 3D kit, with a lower tier waiting for the round's end and the frames still late)
    { const h = { id: 'kt-hold', era: 'nextgen' };
      assert.equal(sp.holdRound(h), true); assert.equal(sp.fpsFor(h), 30, 'the rest of the round at a steady 30');
      screen.rates = [60, 120]; screen.top = 120; assert.equal(sp.screenWant(h), 60, 'on a screen asked for 60 Hz'); screen.rates = []; screen.top = 0;
      assert.equal(sp.fpsFor(ar), 60, 'that game only');
      assert.equal(sp.settledFor(h.id)?.fps, undefined, 'and not remembered');
      assert.equal(sp.holdRound(h), false, 'already at 30: nothing changes');
      assert.equal(sp.holdRound(null), true); assert.equal(sp.fpsFor(h), 60, 'let go at the round\'s end: 60 is tried again');
      assert.equal(sp.holdRound(null), false);
      assert.equal(sp.holdRound(two), false, 'a 2D game is not held'); assert.equal(sp.holdRound(g30), false, 'nor one already locked at 30');
      sp.setFpsPick(60); assert.equal(sp.holdRound(h), false, 'nor a rate the player pinned'); sp.setFpsPick('auto');
      sp.speed.desktop = true; assert.equal(sp.holdRound(h), false, 'nor a computer, which steps by whole refreshes and back'); sp.speed.desktop = false; }
    sp.speed.klass = 'low'; assert.equal(sp.fpsFor({ id: 'kt-lock-low', era: 'nextgen' }), 30, 'a low phone\'s 3D games are locked at 30');
    sp.speed.klass = null;
    for (const k of ['frameGenFor', 'frameGenPick', 'setFrameGenPick', 'frameGenStatus', 'thirtyFor', 'frameLate']) assert.equal(sp[k], undefined, `frame generation is gone: no ${k}`);
    assert.ok(!('between' in sp.speed) && !('forceFrameGen' in sp.speed), 'and the feed has no made frame to show');
  }

  // where a game settled is kept for a day, then it starts from the phone's class again
  sp.settle('kt-old', { tier: 0, lvl: 3, fps: 30 });
  assert.equal(sp.settledFor('kt-old').fps, 30, 'a game\'s settled quality is remembered');
  sp.settledFor('kt-old').at -= 25 * 3600 * 1000;
  assert.equal(sp.settledFor('kt-old'), null, 'a day later it is forgotten');
  // the 3D's own steps became twice as fine (hd3d.js LEVELS): a step saved before that is the same size at twice its number
  { const now = Date.now(), f = sp.fresh({ a: { v: 2, at: now, tier: 1, lvl: 1, out: 1 }, b: { v: 1, at: now, tier: 1 }, c: { v: 3, at: now, tier: 0, lvl: 3 }, d: { v: 2, at: now, tier: 2 } }, now);
    assert.ok(f.a.lvl === 2 && f.a.v === 3 && f.a.out === 1 && f.a.tier === 1 && !f.b && f.c.lvl === 3 && f.d.tier === 2 && f.d.lvl === undefined, 'steps saved under the last meaning are read across, older ones forgotten: ' + JSON.stringify(f)); }
  sp.settle('kt-v1', { tier: 0, lvl: 3 }); sp.settledFor('kt-v1').v = 1;
  assert.equal(sp.settledFor('kt-v1'), null, 'where a game settled under an older meaning of the steps is forgotten');
  // a step down in frame rate is let go a day after it was taken, though the picture changed since (each change dates the entry)
  // The simulated screen is 120 Hz. A low phone defaults to 60 after expiry.
  const prevClass = sp.speed.klass; sp.speed.klass = 'low';
  const stepped = { id: 'kt-step' };
  sp.settle(stepped.id, { tier: 1, fps: 30 }); assert.equal(sp.fpsFor(stepped), 30, 'a game stepped down to 30 runs at 30');
  sp.settledFor(stepped.id).fpsAt -= 25 * 3600 * 1000; sp.settle(stepped.id, { tier: 0 });
  assert.equal(sp.fpsFor(stepped), 60, 'a day after the step it is let go, though the tier changed since');
  assert.equal(sp.settledFor(stepped.id).tier, 0, 'and the rest is kept');
  sp.speed.klass = prevClass;
  // a computer (the Mac and Windows app, src/desktop.js): its class from its graphics chip as a desktop browser names it,
  // screens up to 360 Hz, Auto at the screen's own rate, and 3D games stepping down a whole number of refreshes at a time
  const DESK = {
    'ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)': 'top', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)': 'top',
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'top', 'ANGLE (AMD, AMD Radeon RX 6800 XT (0x000073BF) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'top',
    'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics (0x000056A0) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'top', 'ANGLE (Qualcomm, Qualcomm(R) Adreno(TM) X1-85 GPU (0x36334330) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'top',
    'ANGLE (ATI Technologies Inc., AMD Radeon Pro 5500M OpenGL Engine, OpenGL 4.1)': 'top',
    'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'mid', 'ANGLE (Intel Inc., Intel(R) Iris(TM) Plus Graphics 655, OpenGL 4.1)': 'mid',
    'ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'mid', 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001681) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'mid',
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)': 'low', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)': 'low', '': 'top',
  };
  for (const [n, k] of Object.entries(DESK)) assert.equal(sp.classifyDesktop(n), k, n || '(no name)');
  assert.equal(sp.classify(Object.keys(DESK)[0], '', 8, 8, false, false), 'mid', 'the phone rule reads a Mac as a mid-range iPhone (why computers have their own)');
  assert.equal(sp.classify(Object.keys(DESK)[2], '', 4, 8, false, true), 'mid', 'a computer with four cores or less: one class lower');
  // a phone's class from its chip: a plain Mali-G715 (the Pixel 10a's) is mid, the Immortalis chips of its family top
  for (const [n, k] of [['Mali-G715', 'mid'], ['Mali-G710', 'mid'], ['Mali-G57', 'low'], ['Mali-G720', 'top'], ['Immortalis-G715', 'top'], ['Mali-G720-Immortalis MC12', 'top'], ['Adreno (TM) 830', 'top'], ['Adreno (TM) 650', 'mid']]) assert.equal(sp.classify(n, '', 8, 8, true, false), k, n);
  // ray tracing that loses the graphics chip is put down to the tracing (src/kit/trace-guard.js): off for the session whoever
  // asks, and noted on the phone for this build, so it does not trace by itself after the next start
  {
    const wasLS = globalThis.localStorage, m = new Map();
    globalThis.localStorage = { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
    try {
      const tg = await import('../../src/kit/trace-guard.js');
      tg.traceAgain();
      assert.ok(tg.traceMay(false) && tg.traceMay(true) && tg.traceOff() === '', 'a phone that never lost its chip may trace');
      tg.traceDrew(false); assert.equal(tg.traceLostChip(), false, 'a chip lost while reflections came from the screen is not the tracing\'s doing');
      assert.ok(tg.traceMay(false) && !m.has('gs_trace_lost'), 'and nothing is switched off or noted');
      tg.traceDrew(true); assert.equal(tg.traceLostChip(), true, 'a chip lost while the last frame was ray traced is');
      assert.ok(!tg.traceMay(false) && !tg.traceMay(true) && tg.traceOff() === 'lost' && tg.TRACE.told, 'tracing is off for the session, also for a test or the tour that asks for it');
      assert.equal(tg.traceLostChip(), false, 'the next loss, with the tracing off, is not counted against it again');
      const note = JSON.parse(m.get('gs_trace_lost')); assert.ok(note.build === 'dev' && note.n === 1 && note.at > 0, 'and it is noted on the phone for this build');
      // the next start of the app: the session's switch is new, the note is still there
      tg.TRACE.lost = tg.TRACE.told = false;
      assert.ok(!tg.traceMay(false) && tg.traceMay(true) && tg.traceOff() === 'before', 'after a restart it does not trace by itself, and still tries when asked outright');
      tg.traceDrew(true); tg.traceLostChip(); assert.equal(JSON.parse(m.get('gs_trace_lost')).n, 2, 'a second loss on the same build is counted');
      tg.TRACE.lost = false; m.set('gs_trace_lost', JSON.stringify({ build: 'an older build', n: 3, at: 1 }));
      assert.ok(tg.traceMay(false) && tg.traceOff() === '', 'an updated app tries again by itself');
      tg.traceAgain();
    } finally { globalThis.localStorage = wasLS; }
  }
  const { chipLabel } = await import('../../src/kit/gpu.js');
  assert.equal(chipLabel(Object.keys(DESK)[0]), 'Apple M2 Pro'); assert.equal(chipLabel(Object.keys(DESK)[2]), 'NVIDIA GeForce RTX 4070', 'the chip\'s name for the reports');
  for (const [f, want] of [[146, 144], [166, 165], [238, 240], [74.4, 75], [61, 60], [118, 120], [355, 360]]) assert.equal(sp.snapHz(f, true), want, `a computer's ${f} Hz`);
  assert.equal(sp.snapHz(238, false), 144, 'a phone keeps its own steps');
  assert.equal(sp.evenRate(144, 60), 72, '144 Hz near 60: 72 (two refreshes a frame)'); assert.equal(sp.evenRate(60, 60), 60); assert.equal(sp.evenRate(165, 60), 82.5); assert.equal(sp.evenRate(144, 30), 36);
  assert.equal(sp.rateBelow(144, 144), 72); assert.equal(sp.rateBelow(144, 72), 48); assert.equal(sp.rateBelow(240, 240), 120); assert.equal(sp.rateBelow(60, 60), 30);
  assert.equal(sp.rateBelow(60, 30), 0, 'nothing below 30'); assert.equal(sp.rateAbove(144, 48), 72); assert.equal(sp.rateAbove(144, 72), 144); assert.equal(sp.rateAbove(144, 144), Infinity);
  sp.speed.desktop = true; sp.speed.klass = 'top';
  for (let i = 0, t = 9000; i < 60; i++) sp.tick(t += 1000 / 144);
  assert.equal(sp.screenHz(), 144, 'a 144 Hz computer screen measures as 144');
  const d2 = { id: 'kt-desk-2d' }, d3 = { id: 'kt-desk-3d', era: 'nextgen' };
  assert.equal(sp.fpsFor(d2), 144, 'a 2D game runs at the computer screen\'s own rate (a phone stops at 120)');
  assert.equal(sp.fpsFor(d3), 144, 'and a 3D game on a top computer');
  assert.equal(sp.stepDown(d3), true); assert.equal(sp.fpsFor(d3), 72, 'stepping down: two refreshes a frame, not 60 on 144 Hz');
  assert.equal(sp.stepDown(d3), true); assert.equal(sp.fpsFor(d3), 48, 'then three');
  assert.equal(sp.stepUp(d3), true); assert.equal(sp.fpsFor(d3), 72, 'and back up a refresh at a time');
  assert.equal(sp.stepUp(d3), true); assert.equal(sp.fpsFor(d3), 144, 'to the screen\'s rate');
  sp.speed.klass = 'mid'; assert.equal(sp.fpsFor({ id: 'kt-desk-mid', era: 'nextgen' }), 72, 'a mid computer\'s 3D games: near 60 in whole refreshes');
  // a laptop on its battery (src/kit/power.js onBattery, from the desktop app): 3D near 60 and 2D near 120 at most, as a phone
  {
    const { power: pw } = await import('../../src/kit/power.js');
    sp.speed.klass = 'top'; pw.onBattery = true;
    assert.equal(sp.autoFps({ id: 'kt-bat-3d', era: 'nextgen' }), 72, 'on its battery a top laptop\'s 3D game: near 60 (72 on 144 Hz)');
    assert.equal(sp.autoFps({ id: 'kt-bat-2d' }), 144, 'a 2D game keeps a 144 Hz screen (one refresh a frame is the nearest to 120)');
    for (let i = 0, t = 20000; i < 80; i++) sp.tick(t += 1000 / 240);
    assert.equal(sp.autoFps({ id: 'kt-bat-2d' }), 120, 'and on a 240 Hz screen 120');
    pw.onBattery = false; assert.equal(sp.autoFps({ id: 'kt-bat-2d' }), 240, 'plugged in: the screen\'s rate');
    for (let i = 0, t = 40000; i < 80; i++) sp.tick(t += 1000 / 144);
    sp.speed.klass = 'mid';
  }
  // a games handheld (desktop/device.cjs) is the desktop app: a 'mid' one (a Steam Deck) plays as a phone: 3D locked at 60
  // (30 where it can't hold 60), 2D at 120, steps 60 -> 30. A 'top' one (a ROG Ally) plays as a computer held near 60 in
  // 3D (Rob's Ally, 2026-11-16: 30 a second at a quarter busy), 2D at the screen's rate, steps in whole refreshes, on
  // its battery as when plugged in
  {
    const { power: pw } = await import('../../src/kit/power.js');
    sp.speed.handheld = 'mid'; sp.speed.klass = 'top';
    assert.ok(!sp.computer() && !sp.bigHandheld(), 'a mid handheld is not played as a computer');
    const h3 = { id: 'kt-hand-3d', era: 'nextgen' };
    assert.equal(sp.fpsFor(h3), 60, 'a mid handheld\'s 3D game: 60, as a top phone\'s');
    assert.equal(sp.fpsFor({ id: 'kt-hand-2d' }), 120, 'its 2D games: 120, as a phone\'s');
    assert.equal(sp.stepDown(h3), true); assert.equal(sp.fpsFor(h3), 30, 'stepping down as a phone does: 60 to 30');
    assert.equal(sp.stepUp(h3), false); assert.equal(sp.fpsFor(h3), 30, 'and locked there, as a phone\'s');
    sp.speed.handheld = 'top'; sp.speed.klass = 'top';
    assert.ok(sp.computer() && sp.bigHandheld(), 'a top handheld is played as a computer');
    const t3 = { id: 'kt-hand-top-3d', era: 'nextgen' };
    assert.equal(sp.fpsFor(t3), 72, 'its 3D games: near 60 in whole refreshes (72 on this 144 Hz screen; 60 on an Ally\'s 120)');
    assert.equal(sp.fpsFor({ id: 'kt-hand-top-2d' }), 144, 'its 2D games: the screen\'s rate');
    assert.equal(sp.stepDown(t3), true); assert.equal(sp.fpsFor(t3), 48, 'stepping down in whole refreshes, as a computer');
    assert.equal(sp.stepUp(t3), true); assert.equal(sp.fpsFor(t3), 72, 'back up');
    pw.onBattery = true; assert.equal(sp.fpsFor(t3), 72, 'on its battery: the same'); pw.onBattery = false;
    sp.speed.handheld = null; sp.speed.klass = 'top';
    assert.ok(sp.computer() && sp.fpsFor({ id: 'kt-hand-pc', era: 'nextgen' }) === 144, 'the same desktop app on a computer: the screen\'s own rate');
  }
  // which computer the desktop app is on (desktop/device.cjs): handhelds by model, Steam's games mode, the pads Steam stands
  // in for, and how much bigger the app is drawn there
  {
    const { createRequire } = await import('node:module');
    const dv = createRequire(import.meta.url)('../../desktop/device.cjs');
    const HH = [
      [{ vendor: 'ASUSTeK COMPUTER INC.', product: 'ROG Ally X RC72LA_RC72LA', board: 'RC72LA', cpu: 'AMD Ryzen Z1 Extreme w/ Radeon 780M Graphics' }, 'rog-ally-x', 'top'],
      [{ vendor: 'ASUSTeK COMPUTER INC.', product: 'ROG Ally RC71L_RC71L', board: 'RC71L', cpu: 'AMD Ryzen Z1 Extreme w/ Radeon 780M Graphics' }, 'rog-ally', 'top'],
      [{ vendor: 'ASUSTeK COMPUTER INC.', product: 'ROG Ally RC71L_RC71L', board: 'RC71L', cpu: 'AMD Ryzen Z1 w/ Radeon 740M Graphics' }, 'rog-ally', 'mid'],
      [{ vendor: 'ASUSTeK COMPUTER INC.', product: 'ROG Xbox Ally X RC73XA', board: 'RC73XA', cpu: 'AMD Ryzen AI Z2 Extreme' }, 'rog-xbox-ally-x', 'top'],
      [{ vendor: 'ASUSTeK COMPUTER INC.', product: 'ROG Xbox Ally RC73YA', board: 'RC73YA', cpu: 'AMD Ryzen Z2 A' }, 'rog-xbox-ally', 'mid'],
      [{ vendor: 'Valve', product: 'Jupiter', board: 'Jupiter', cpu: 'AMD Custom APU 0405' }, 'steam-deck', 'mid'],
      [{ vendor: 'Valve', product: 'Galileo', board: 'Galileo', cpu: 'AMD Custom APU 0932' }, 'steam-deck-oled', 'mid'],
      [{ vendor: 'LENOVO', product: '83E1', board: 'LNVNB161216', cpu: 'AMD Ryzen Z1 Extreme' }, 'legion-go', 'top'],
      [{ vendor: 'ONE-NETBOOK', product: 'ONEXPLAYER X1', board: 'X1', cpu: 'AMD Ryzen Z1 Extreme' }, 'handheld', 'top'],
    ];
    for (const [f, id, k] of HH) { const h = dv.handheldOf(f); assert.ok(h && h.id === id && h.klass === k, `${f.product}: ${id} ${k} (got ${JSON.stringify(h)})`); }
    for (const f of [{ vendor: 'LENOVO', product: '21KC', cpu: 'AMD Ryzen 7 7840U w/ Radeon 780M Graphics' }, { vendor: 'Dell Inc.', product: 'XPS 13 9340', cpu: 'Intel(R) Core(TM) Ultra 7 155H' }, {}]) assert.equal(dv.handheldOf(f), null, `a laptop is not a handheld: ${f.product || '(nothing)'}`);
    assert.ok(dv.gamescopeIn({ XDG_CURRENT_DESKTOP: 'gamescope' }) && dv.gamescopeIn({ GAMESCOPE_WAYLAND_DISPLAY: 'gamescope-0' }) && !dv.gamescopeIn({ XDG_CURRENT_DESKTOP: 'KDE' }), 'Steam\'s games mode from the environment');
    assert.deepEqual(dv.ignoredPads('0x045e/0x028e,0x0b05/0x1abe, junk'), [{ vendor: '045e', product: '028e' }, { vendor: '0b05', product: '1abe' }], 'the pads Steam stands in for');
    assert.deepEqual([1080, 800, 640, 2160, 0].map(dv.zoomFor), [1.75, 1.25, 1, 3, 1], 'drawn bigger in the games mode: a 1080p handheld 1.75 times, a Steam Deck 1.25');
    // Linux heat and battery from the kernel's files (Electron says neither there): the hottest chip against the temperature it slows at
    {
      const h = dv.headroomOf([{ chip: 'amdgpu', temp: 70, crit: 0 }, { chip: 'k10temp', temp: 91, crit: 0 }, { chip: 'nvme', temp: 99, crit: 0 }]);
      assert.deepEqual(h, { headroom: .85, temp: 91, chip: 'k10temp' }, 'the processor at 91 C of 100 is warm (.85); a disk is not a chip that slows the game');
      assert.equal(dv.headroomOf([{ chip: 'amdgpu', temp: 75, crit: 110 }]).headroom, .5, 'a chip\'s own crit is its line');
      assert.equal(dv.headroomOf([{ chip: 'amdgpu', temp: 30, crit: 0 }]).headroom, 0, 'cold is 0');
      assert.equal(dv.headroomOf([]), null, 'no chip says: null');
      assert.equal(dv.onBatteryOf([{ type: 'Battery', status: 'Discharging' }, { type: 'Mains', online: '0' }]), true, 'a handheld unplugged');
      assert.equal(dv.onBatteryOf([{ type: 'Battery', status: 'Charging' }, { type: 'Mains', online: '1' }]), false, 'plugged in');
      assert.equal(dv.onBatteryOf([{ type: 'Battery', status: 'Discharging', scope: 'Device' }]), false, 'a controller\'s battery is not the computer\'s');
      assert.equal(dv.onBatteryOf([]), false, 'a desktop PC');
      // the files as a ROG Ally shows them
      const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs'), { tmpdir } = await import('node:os');
      const root = mkdtempSync(tmpdir() + '/gs-sys-'), put = (f, v) => { mkdirSync(f.slice(0, f.lastIndexOf('/')), { recursive: true }); writeFileSync(f, v + '\n'); };
      put(`${root}/hwmon/hwmon3/name`, 'amdgpu'); put(`${root}/hwmon/hwmon3/temp1_input`, '62000');
      put(`${root}/hwmon/hwmon5/name`, 'k10temp'); put(`${root}/hwmon/hwmon5/temp1_input`, '94000');
      put(`${root}/hwmon/hwmon1/name`, 'acpitz'); put(`${root}/hwmon/hwmon1/temp1_input`, '99000');
      put(`${root}/power_supply/BAT0/type`, 'Battery'); put(`${root}/power_supply/BAT0/status`, 'Discharging'); put(`${root}/power_supply/ACAD/type`, 'Mains'); put(`${root}/power_supply/ACAD/online`, '0');
      const l = await dv.linuxPower(root); rmSync(root, { recursive: true, force: true });
      assert.deepEqual(l, { headroom: .9, temp: 94, chip: 'k10temp', battery: true }, `an Ally's files: the processor at 94 C, on its battery (got ${JSON.stringify(l)})`);
    }
    const { keepPads } = await import('../../src/kit/gamepad.js');
    const steam = { id: 'Microsoft X-Box 360 pad (STANDARD GAMEPAD Vendor: 045e Product: 028e)' }, ally = { id: 'ASUS (STANDARD GAMEPAD Vendor: 0b05 Product: 1abe)' };
    assert.deepEqual(keepPads([steam, ally], ['0b05:1abe']), [steam], 'the handheld\'s own pad is left out where Steam stands in for it');
    assert.deepEqual(keepPads([ally], ['0b05:1abe']), [ally], 'unless it is all there is');
    const { nearestIn, stickCurve } = await import('../../src/padnav.js');
    const R = [{ x: 0, y: 100, w: 50, h: 30 }, { x: 100, y: 0, w: 50, h: 30 }, { x: 200, y: 100, w: 50, h: 30 }, { x: 0, y: 200, w: 250, h: 30 }];
    const at = { x: 100, y: 100, w: 50, h: 30 };
    assert.deepEqual(['left', 'up', 'right', 'down'].map(d => nearestIn(d, at, R)), [0, 1, 2, 3], 'a controller moves to the button that way');
    assert.equal(nearestIn('up', R[1], R.slice(0, 1)), -1, 'and nowhere where there is none');
    assert.ok(stickCurve(1) === 1 && stickCurve(-1) === -1 && Math.abs(stickCurve(.5)) < .35, 'a gentle start on the stick for aiming');
  }
  sp.speed.desktop = false; sp.speed.klass = null;
  for (let i = 0, t = 20000; i < 60; i++) sp.tick(t += 1000 / 120);
  assert.equal(sp.screenHz(), 120, 'back on a phone\'s 120 Hz screen');
  // automatic 3D quality: Rob's Fold reports (2026-11-10) averaged 57 fps at 60 but dropped a frame 3 times a second
  const B = 1000 / 60;
  assert.equal(sp.qualityVerdict(B * 1.3, 0, B), 'slow', 'a slow average steps down');
  assert.equal(sp.qualityVerdict(1000 / 57, 3, B), 'slow', 'a good average with frames a refresh late steps down');
  assert.equal(sp.qualityVerdict(B, 1, B), 'ok', 'one late frame in a window (a hitch) is not enough');
  assert.equal(sp.qualityVerdict(B, 1, B) === 'fast', false, 'and is never room to climb');
  assert.equal(sp.qualityVerdict(B, 0, B), 'fast', 'on the beat with none late: room to climb');
  console.log('speed: battery and heat, the screen\'s rate (also with a busy chip), 3D games locked at 60 or 30 on a phone with nothing made between, a computer\'s whole refreshes, handhelds, stutter-aware quality that starts afresh after a day ok');
}
