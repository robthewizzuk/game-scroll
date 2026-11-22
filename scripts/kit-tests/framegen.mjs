// Kit test part "framegen": node scripts/kit-test.mjs framegen   (every part: npm run kit-test)
import assert from 'node:assert/strict';
globalThis.window ??= globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {};   // what the kits it loads ask of a page

// frame generation: a camera's turn as a picture warp (exact for any turn and zoom), and the battery and heat reading
{
  const { poseOf, homography, lerpPose, newPose } = await import('../../src/kit/framegen.js');
  const { PerspectiveCamera, Vector3 } = await import('three');
  const a = new PerspectiveCamera(60, 1.5, .1, 100), b = new PerspectiveCamera(48, 1.5, .1, 100);
  a.position.set(1, 2, 3); a.lookAt(0, 1, -5); b.position.copy(a.position); b.lookAt(4, 3, -6);
  a.updateMatrixWorld(); b.updateMatrixWorld();
  const H = homography(poseOf(a), poseOf(b)), e = H.elements;
  for (const p of [new Vector3(0, 1, -5), new Vector3(3, 2.5, -7), new Vector3(-1, 0, -2)]) {
    const na = p.clone().project(a), nb = p.clone().project(b);
    const h = [e[0] * na.x + e[3] * na.y + e[6], e[1] * na.x + e[4] * na.y + e[7], e[2] * na.x + e[5] * na.y + e[8]];
    assert.ok(Math.abs(h[0] / h[2] - nb.x) < 1e-6 && Math.abs(h[1] / h[2] - nb.y) < 1e-6, 'a turn and zoom map a point exactly');
  }
  // halfway: the turn's middle (slerp), and past the end it keeps turning the same way
  const mid = lerpPose(poseOf(a), poseOf(b), .5, newPose()), past = lerpPose(poseOf(a), poseOf(b), 1.5, newPose());
  const qa = poseOf(a).q, qb = poseOf(b).q;
  assert.ok(Math.abs(qa.angleTo(mid.q) - qb.angleTo(mid.q)) < 1e-6, 'halfway is halfway');
  assert.ok(Math.abs(qb.angleTo(past.q) - qa.angleTo(qb) * .5) < 1e-6, 'past the end keeps turning');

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
    assert.equal(power.why, 'the phone is heating up', 'and frame generation saves power for it');
    for (let i = 0; i < 4; i++) win(.6);   // the cut load: lighter, but full quality would still heat it
    assert.ok(heat.ahead, 'held while full quality would still get warm soon');
    for (let i = 0; i < 60; i++) win(.6);
    assert.ok(heat.ahead === (heat.secs < LOOK), 'lets go only once full quality wouldn\'t reach warm for a while');
    heat.reset(); power.heat = 0;
    heat.oledForce = 1; assert.equal(heat.oled(), 1, 'OLED dimming pinned on'); heat.oledForce = null; heat.oled(1e12);
  }

  // pacing: a 60 fps game on a 120 Hz screen whose refresh between real frames comes late, or not at all,
  // still shows the moment due by the clock (never back, never the same moment twice)
  const { refreshesSince } = await import('../../src/kit/framegen.js');
  const S = { at: 1000, ms: 1000 / 120, k: 0 };
  assert.equal(refreshesSince(S, 1000 + 8.6), 1, 'the next refresh');
  assert.equal(refreshesSince(S, 1000 + 16.9), 2, 'a refresh the phone skipped is counted');
  S.k = 2; assert.equal(refreshesSince(S, 1000 + 17.5), 3, 'never the same moment twice');
  assert.equal(refreshesSince({ at: 0, ms: 0, k: 4 }, 50), 5, 'no clock: the next');

  // the screen's rate (src/kit/screenrate.js): frame generation asks for whole refreshes per real frame,
  // a game without it asks for its own rate (at least 60), unknown rates ask for nothing
  const { pickRate, screen } = await import('../../src/kit/screenrate.js');
  assert.equal(pickRate([60, 120], 60, true), 120, 'frame generation: two refreshes a frame');
  assert.equal(pickRate([60, 90, 120, 144], 60, true), 120, '60 fps on a 144 Hz screen: 120 (two a frame, not 2.4)');
  assert.equal(pickRate([60, 90, 120, 144], 30, true), 120, '30 fps: four a frame');
  assert.equal(pickRate([60, 90], 60, true), 90, 'no whole number: the fastest');
  assert.equal(pickRate([60, 120], 60, false), 60, 'no frame generation: the game\'s own rate');
  assert.equal(pickRate([1, 10, 24, 30, 60, 120], 30, false), 60, 'never below 60');
  assert.equal(pickRate([60, 90, 120, 144], 120, false), 120, 'a 120 fps game on a 144 Hz screen: 120');
  assert.equal(pickRate([], 60, true), 0, 'rates unknown: no wish');
  const sp = await import('../../src/kit/speed.js');
  const ng = { id: 'kt-ng', era: 'nextgen', fps: 60 }, flat = { id: 'kt-2d', fps: 30 };
  assert.equal(sp.screenWant(ng), 0, 'no rates known (the web): no wish');
  // (Auto filling to the screen's rate, 60 made on 120 Hz, is a computer's now: a phone's Auto is checked further down)
  sp.speed.desktop = true;
  screen.rates = [60, 120]; screen.top = 120; sp.speed.gpu = true;
  assert.equal(sp.screenWant(ng), 120, 'a 60 fps 3D game with frame generation holds 120 Hz');
  assert.equal(sp.screenWant(flat), 60, 'a 30 fps 2D game asks for 60');
  assert.equal(sp.screenWant({ ...ng, frameGen: false }), 60, 'a game that turns frame generation off asks for its own rate');
  sp.setFrameGenPick('off'); assert.equal(sp.screenWant(ng), 60, 'frame generation off in Settings: its own rate');
  sp.setFrameGenPick('auto'); sp.speed.gpu = false;
  assert.equal(sp.screenWant(ng), 60, 'on WebGL (no frame generation): its own rate');
  screen.rates = []; screen.top = 0;
  // guessing ahead: one frame per real frame at most, unless the player or the game asked for ahead (Long
  // Shadow on Rob's Fold, 2026-11-12: at 30 on 120 Hz it made three guesses in a row and Wren smeared)
  for (let i = 0, t = 1000; i < 40; i++) sp.tick(t += 1000 / 120);
  assert.equal(sp.screenHz(), 120, 'the screen measures as 120 Hz');
  // a busy chip holds back refreshes (here two in three gaps are a refresh long): still a 120 Hz screen (the
  // middle gap read it as 60 on the Fold, 2026-11-13, and the beat stopped making frames between)
  for (let i = 0, t = 3000; i < 60; i++) sp.tick(t += (i % 3 ? 2 : 1) * 1000 / 120);
  assert.equal(sp.screenHz(), 120, 'refreshes the page did not get are not the screen\'s rate');
  sp.speed.gpu = true;
  const g60 = { id: 'kt-fg60', era: 'nextgen', fps: 60 }, g30 = { id: 'kt-fg30', era: 'nextgen', fps: 30 };
  assert.equal(sp.frameGenFor(g60), 'blend', 'a 60 fps game on 120 Hz: blend by default');
  assert.equal(sp.frameGenPace(g60.id), true, 'blend too full for it: each made frame gets a refresh of its own');
  assert.equal(sp.frameGenPace(g60.id), false, 'once');
  assert.equal(sp.frameGenFor(g60), 'blend', 'and it still blends');
  assert.equal(sp.frameGenPaceOf(g60, 2), 'first', 'pace first from then on');
  assert.equal(sp.frameGenSteps(g30), 4, 'a 30 fps game on 120 Hz has three frames to make');
  assert.equal(sp.frameGenFor(g30), 'blend', 'three guesses in a row are not made: blended instead');
  assert.equal(sp.frameGenFor({ ...g30, frameGen: 'ahead' }), 'ahead', 'a game that asks for ahead keeps it');
  sp.setFrameGenHow('ahead'); assert.equal(sp.frameGenFor(g30), 'ahead', 'and so does the player\'s pick in Settings');
  sp.setFrameGenHow('game');
  // the chip's times (Rob's Fold, 2026-11-13): a refresh's picture shows once all the work sent in it is done, so
  // a real frame and each made frame need a refresh each (8.3 ms at 120 Hz); unknown times: it is tried
  const fit = { id: 'kt-fit', era: 'nextgen', fps: 60 }, heavy = { id: 'kt-heavy', era: 'nextgen', fps: 60 }, light = { id: 'kt-light', era: 'nextgen', fps: 60 };
  sp.speed.game = fit; assert.equal(sp.frameGenFits(fit, 60), true, 'nothing measured yet: try it');
  assert.equal(sp.frameGenPaceOf(fit, 2), 'first', 'and pace first');
  for (let i = 0; i < 3; i++) sp.chipCost(fit.id, 6, 7.3);   // the forest: 6 ms a real frame, 7.3 a made one
  assert.equal(sp.frameGenFits(fit, 60), true, 'each fits a refresh of its own');
  assert.equal(sp.frameGenFor(fit), 'blend');
  assert.equal(sp.frameGenPaceOf(fit, 2), 'first', 'but not both in one: pace first');
  assert.equal(sp.frameGenPaceOf(fit, 1.5), 'after', '60 fps on 90 Hz: not a whole number of refreshes, after');
  sp.speed.game = heavy; for (let i = 0; i < 3; i++) sp.chipCost(heavy.id, 11, 12.6);   // the town
  assert.equal(sp.frameGenFits(heavy, 60), false, 'a real frame longer than a refresh: frames made between would come late');
  assert.equal(sp.frameGenFor(heavy), false, 'so Auto makes none');
  assert.match(sp.frameGenStatus(heavy), /longer than a refresh/, 'and Settings says why');
  screen.rates = [60, 120]; screen.top = 120;
  assert.equal(sp.screenWant(heavy), 60, 'and the screen is asked for the game\'s own rate');
  screen.rates = []; screen.top = 0;
  sp.setFrameGenPick('always'); assert.equal(sp.frameGenFor(heavy), 'blend', 'Always is the player\'s word'); sp.setFrameGenPick('auto');
  sp.speed.game = light; for (let i = 0; i < 3; i++) sp.chipCost(light.id, 3, 2);
  assert.equal(sp.frameGenPaceOf(light, 2), 'after', 'room for both in one refresh: after (the least delay)');
  assert.equal(sp.frameGenCould(light, 60), true, 'a light game could step down to frames made between');
  sp.speed.game = heavy; for (let i = 0; i < 3; i++) sp.chipCost(heavy.id, 11, null);   // (the times are the game being played's)
  assert.equal(sp.frameGenCould(heavy, 60), false, 'a heavy one keeps its sharpness steps first');
  sp.chipCost('kt-new', 5, null); sp.chipCost('kt-new', 5, null);
  assert.equal(sp.frameGenFits({ id: 'kt-new' }, 60), true, 'two reads are not enough to judge');
  // 30 → 60 (a console's way, for the mini console, Rob 2026-11-15): real frames at about 30 a second, GSFG makes the
  // rest; the frame between is made first, on the real frame's refresh, and the real frame is sent after that picture
  // is handed over (pace lead, 2026-11-22), so the made frame has a refresh of the chip and the real frame two
  sp.setFrameGenPick('thirty'); assert.equal(sp.frameGenPick(), 'thirty', 'a pick of its own');
  const g3 = { id: 'kt-thirty', era: 'nextgen' };
  assert.equal(sp.fpsFor(g3), 30, '30 → 60 on a 120 Hz screen: 30 real frames a second');
  assert.equal(sp.frameGenFor(g3), 'blend', 'blended between real frames');
  assert.equal(sp.frameGenPaceOf(g3, 4), 'lead', 'pace lead');
  assert.equal(sp.frameGenFor({ ...g3, frameGen: false }), false, 'a game that turns frame generation off keeps it off');
  screen.rates = [60, 120]; screen.top = 120;
  assert.equal(sp.screenWant(g3), 60, 'a 120 Hz screen is asked for 60');
  screen.rates = [90, 120]; screen.top = 120;
  assert.equal(sp.screenWant(g3), 120, 'one without 60 Hz: 120, a whole number of refreshes (90 would not be)');
  screen.rates = []; screen.top = 0;
  assert.equal(sp.thirtyRate(60), 30); assert.equal(sp.thirtyRate(90), 30, '90 Hz: three refreshes a real frame');
  assert.equal(sp.thirtyRate(144), 28.8, '144 Hz: five refreshes a real frame (a whole number, never 4.8)');
  sp.speed.game = heavy; for (let i = 0; i < 3; i++) sp.chipCost(heavy.id, 11, 3);
  assert.equal(sp.frameGenFits(heavy, 30), true, 'an 11 ms real frame and a 3 ms made one share two 8.3 ms refreshes');
  // (the Fold 8's forest, 2026-11-22: at 30 drawn the chip clocked down until a real frame read 20.8 ms and a made
  // one 11.4, and by those times 30 → 60 was off; the same frames take 6.6 and 5.2 ms with the chip busy)
  { const slow = { id: 'kt-clocked-down', era: 'nextgen' }; sp.speed.game = slow; for (let i = 0; i < 4; i++) sp.chipCost(slow.id, 20.8, 11.4);
    assert.equal(sp.frameGenFits(slow, 30), true, 'while 30 → 60 runs, the chip\'s times (stretched by its clock) never turn it off');
    assert.equal(sp.frameGenFor(slow), 'blend', 'so it stays on');
    assert.equal(sp.frameGenFits(slow, 30, true), false, 'only the question before the step down to 30 goes by them');
    sp.speed.game = heavy; for (let i = 0; i < 3; i++) sp.chipCost(heavy.id, 11, 3); }
  assert.equal(sp.frameGenFor(heavy), 'blend', 'so the town makes frames between at 30');
  assert.ok(sp.frameGenRoom(heavy) > 1000 / 120, 'and the quality steps may give a real frame more than one refresh');
  for (let i = 0, t = 20000; i < 80; i++) sp.tick(t += 1000 / 60);
  assert.equal(sp.screenHz(), 60, 'a 60 Hz screen');
  assert.equal(sp.frameGenFor(g3), 'blend', '30 → 60 fills a 60 Hz screen');
  assert.equal(sp.frameGenSteps(g3), 2, 'one made frame for each real one');
  assert.match(sp.frameGenStatus(g3), /draws 30 frames a second and makes 30 more \(blend, each real frame given two refreshes/, 'Settings says so');
  assert.equal(sp.frameGenPace(g3.id), false, "30 → 60 has no 'first' to fall back to: lead already gives each frame a refresh of its own");
  assert.equal(sp.frameGenPaceOf(g3, 2), 'lead', 'pace lead still');
  assert.ok(sp.frameGenRoom(g3) > 1000 / 60, 'and the real frame keeps its two refreshes of room (less the made frame)');
  // a forced run (the phone test tour's) asks the screen for what a game drawn that way gets: 60 Hz, not the fastest
  screen.rates = [60, 120]; screen.top = 120; sp.speed.forceFrameGen = 'blend';
  assert.equal(sp.screenWant(g3), 60, 'a forced 30 → 60 run on a 120 Hz screen is shown at 60');
  sp.speed.forceFrameGen = null; screen.rates = []; screen.top = 0;
  // a game whose code runs past a 60 Hz refresh (Long Shadow on the Fold, Rob 2026-11-15): before 'first', a spare
  // refresh: the screen at 120 Hz and the one frame made between shown on the middle refresh or the one after
  const g4 = { id: 'kt-thirty-slow', era: 'nextgen' };
  assert.equal(sp.frameGenOne(), true, '30 → 60 makes one frame between, whatever the screen');
  assert.equal(sp.frameGenSlack(g4.id), false, 'no spare refresh where the screen has no 120');
  screen.rates = [60, 90, 120]; screen.top = 120;
  assert.equal(sp.slackRate(), 120); assert.equal(sp.slackRate([60, 90, 144]), 0, 'only a whole number of 60s');
  sp.settle(g4.id, { fgPace: 'first' });
  assert.equal(sp.frameGenPaceOf(g4, 2), 'lead', "a 'first' kept from an older build is not for 30 → 60");
  // (a spare refresh kept from before 2026-11-22, when made frames dropped by the chip's times asked for it, is forgotten)
  sp.settle(g4.id, { fgSlack: true }); assert.equal(sp.screenWant(g4), 60, 'an old spare refresh does not count');
  assert.equal(sp.screenWant(g4), 60, 'asked for 60 at first');
  assert.equal(sp.frameGenSlack(g4.id), true, 'the frames between came late: a spare refresh');
  assert.equal(sp.frameGenSlack(g4.id), false, 'once');
  assert.equal(sp.screenWant(g4), 120, 'so the screen is asked for 120');
  assert.equal(sp.frameGenPaceOf(g4, 4), 'lead', "pace lead on the faster screen, whatever 'first' was kept from before (Parcel Dash, Rob 2026-11-15: 'first' at 120 Hz gives a real frame one 8 ms refresh)");
  assert.equal(sp.frameGenPace(g4.id, 'x'), false, "and no 'first' to fall back to there: a pause next");
  assert.equal(sp.frameGenPaceOf(g4, 4), 'lead', 'still lead');
  for (let i = 0, t = 60000; i < 80; i++) sp.tick(t += 1000 / 120);
  assert.equal(sp.fpsFor(g4), 30, 'still 30 real frames a second');
  assert.match(sp.frameGenStatus(g4), /makes 30 more \(blend, each real frame given two refreshes of the graphics chip, the screen at 120 Hz so the frame between has a spare refresh\)/, 'Settings says so');
  assert.ok(sp.frameGenRoom(g4) > 1000 / 60, 'the real frame keeps two 60 Hz refreshes of room (less the made frame), not two of 120');
  assert.equal(sp.frameGenFits(g4, 30), true, 'not judged by a 120 Hz refresh');
  {
    // GpuChain: one made frame from the middle refresh (2 of 4), or the first after it to come
    const { GpuChain: GC } = await import('../../src/kit/hd3d-gpu.js');
    const run = (ks, behind = () => false) => { const shown = [], me = { sched: { at: 0, ms: 1000 / 120, gap: 4, k: 0, first: true, D: 4, one: true, madeOne: false, tried: false }, fg: { ready: true, keep() {} }, fgWin: { made: 0, dropped: 0 }, drop: true, owe: false, r: {},
      dueMade: GC.prototype.dueMade, dropOne: GC.prototype.dropOne, behind, showAt: k => (shown.push(k), 'made') };
      for (const k of ks) GC.prototype.between.call(me, false, k * 1000 / 120 + 1); return Object.assign(shown, { me }); };
    assert.deepEqual([...run([1, 2, 3])], [2], 'shown on the middle refresh, then kept');
    assert.deepEqual([...run([1, 3])], [3], 'or the one after, when the middle one did not come');
    assert.deepEqual([...run([2, 3, 4])], [2, 4], 'and the next real frame shown on time if it is late');
    assert.equal(run([1]).me.sched.tried, false, 'a refresh before the middle is not the made frame\'s');
    assert.equal(run([1, 2]).me.sched.tried, true, 'the middle one is: its refresh came (the last of the four need not, 2026-11-22: that counted as a miss)');
    // the chip behind when the made frame is due: dropped, and tried again on the next refresh
    const late = run([2, 3], (() => { let n = 0; return () => n++ === 0; })());
    assert.deepEqual([...late], [3], 'dropped while the chip is behind, made on the next refresh once it is not');
    assert.deepEqual([late.me.fgWin.dropped, late.me.drops, late.me.r.gsDropped], [1, 1, 1], 'and counted: for the check, the report, and the chip\'s times (hd3d.js gpuTime takes no made-frame time from a spell with drops)');
    // lead (30 → 60 now): the made frame went first, on the real frame's refresh; the refreshes between show the last
    // real frame as it is, once, from the middle one (or the first after it to come), and keep nothing
    const led = (ks, n = 2, ready = true) => { const shown = []; let kept = 0; const me = { sched: { at: 0, ms: 1000 / (30 * n), gap: n, k: 0, lead: true, half: n / 2, shown: false, D: n }, fg: { ready, prev: 'last', keep() { kept++; } }, fgWin: { made: 0, dropped: 0 }, drop: true, owe: true,
      behind: () => true, showFrame: (tex, t) => shown.push([tex, t]) };
      const out = ks.map(k => GC.prototype.between.call(me, true, k * me.sched.ms + 1)); return { shown, out, kept, me }; };
    { const L = led([1]); assert.deepEqual([L.shown, L.out, L.kept], [[['last', 0]], ['real'], 0], 'at 60 Hz the refresh between shows the last real frame, whatever the chip is doing, and the newest is not kept yet'); }
    assert.deepEqual(led([1, 2, 3], 4).out, [false, 'real', false], 'at 120 Hz: from the middle refresh, once');
    assert.deepEqual(led([1, 3], 4).out, [false, 'real'], 'or the one after');
    assert.deepEqual(led([1], 2, false).out, [false], 'not before there are two real frames (the picture kept from before a cut is not shown)');
  }
  // the frames between kept failing: a pause, and then it is tried again (it used to be off until the app was closed)
  sp.speed.clock = 1e6;
  assert.equal(sp.frameGenPause(g4.id, '32% of the refreshes between didn’t come'), 30, 'half a minute the first time');
  assert.match(sp.frameGenStatus(g4), /Paused for .*tried again in 30 s.*32% of the refreshes between.*Before that: 120 Hz/, 'Settings says so, and what was tried before');
  assert.equal(sp.frameGenFor(g4), false, 'none made meanwhile');
  sp.speed.clock += 30001;
  assert.equal(sp.frameGenFor(g4), 'blend', 'then it is tried again');
  assert.equal(sp.frameGenPause(g4.id, 'x'), 120, 'a second pause in a row is two minutes');
  sp.speed.clock += 120001; assert.equal(sp.frameGenPause(g4.id, 'x'), 480, 'the third eight');
  sp.speed.clock += 480001; assert.equal(sp.frameGenPause(g4.id, 'x'), 480, 'and no longer than that');
  assert.match(sp.frameGenStatus(g4), /tried again in 8 min/);
  sp.speed.clock += 480001;
  for (let i = 0; i < 19; i++) sp.frameGenHeld(g4.id);
  assert.equal(sp.frameGenPause(g4.id, 'x'), 480, 'under a minute of holding is not enough to start short again');
  sp.speed.clock += 480001; for (let i = 0; i < 20; i++) sp.frameGenHeld(g4.id);
  assert.equal(sp.frameGenPause(g4.id, 'x'), 30, 'after a minute of its frames made and shown, a pause is short again');
  assert.equal(sp.frameGenFor(g4), false);
  screen.rates = []; screen.top = 0;
  for (let i = 0, t = 80000; i < 80; i++) sp.tick(t += 1000 / 60);
  sp.setFrameGenPick('auto');
  assert.equal(sp.frameGenFor(g3), false, 'Auto leaves a 60 Hz screen alone');
  assert.match(sp.frameGenStatus(g3), /30 → 60 fills a 60 Hz screen/, 'and Settings says which pick fills it');
  sp.setFrameGenPick('nonsense'); assert.equal(sp.frameGenPick(), 'auto', 'an unknown pick is Auto');
  for (let i = 0, t = 40000; i < 80; i++) sp.tick(t += 1000 / 120);
  assert.equal(sp.screenHz(), 120, 'back to 120 Hz');
  sp.speed.game = null; sp.speed.gpu = false; sp.speed.desktop = false;
  // Auto on a phone (Rob, 2026-11-15: "aim for 60fps without frame gen but drop to 30 fps using frame gen to hit 60 where
  // needed"): 60 drawn and nothing made; where a game can't hold 60, 30 drawn and 30 made, 30 → 60's way
  {
    const { power: pw } = await import('../../src/kit/power.js'), saving0 = pw.saving; pw.saving = false;
    sp.speed.gpu = true; sp.speed.klass = 'top'; sp.setFrameGenPick('auto');
    for (let i = 0, t = 100000; i < 80; i++) sp.tick(t += 1000 / 60);
    const ph = { id: 'kt-phone60', era: 'nextgen' };
    assert.equal(sp.autoFps(ph), 60, 'a top phone: 60 for a 3D game, not 120');
    assert.equal(sp.fpsFor(ph), 60, 'drawn at 60');
    assert.equal(sp.frameGenFor(ph), false, 'and Auto makes none');
    assert.match(sp.frameGenStatus(ph), /draws 60 frames a second itself here, so Auto makes none/, 'Settings says so');
    assert.equal(sp.frameGenReady(ph), true, 'but the scene writes its motion, so frames made between can start without a rebuild');
    screen.rates = [60, 120]; screen.top = 120;
    assert.equal(sp.screenWant(ph), 60, 'and asks the screen for 60');
    pw.saving = true; assert.equal(sp.fpsFor(ph), 30, 'saving power (warm, heating up, a low battery): 30 drawn');
    assert.equal(sp.frameGenFor(ph), 'blend', 'and 30 made'); pw.saving = false;
    assert.equal(sp.stepDown(ph), true, "it can't hold 60: a step down");
    assert.equal(sp.fpsFor(ph), 30, '30 drawn');
    assert.equal(sp.frameGenFor(ph), 'blend', 'and frame generation makes the other 30');
    assert.equal(sp.frameGenOne(ph), true, 'one made frame between each pair');
    assert.equal(sp.frameGenPaceOf(ph, 2), 'lead', 'the frame between first, each real frame given two refreshes');
    assert.equal(sp.screenWant(ph), 60, 'the screen still at 60');
    assert.match(sp.frameGenStatus(ph), /draws 30 frames a second and makes 30 more \(blend, each real frame given two refreshes of the graphics chip, it couldn’t hold 60 here\)/, 'Settings says why');
    sp.speed.game = ph; sp.frameGenPause(ph.id, 'x');
    assert.equal(sp.fpsFor(ph), 60, 'the frames between didn\'t come: back to 60, for the other steps to take over');
    assert.equal(sp.frameGenCould(ph, 30), false, 'and no frames between for it while it is paused');
    sp.speed.clock += 30001; assert.equal(sp.frameGenCould(ph, 30), true, 'half a minute later the step down to 30 with frames between may be tried again');
    const hv = { id: 'kt-phone-heavy', era: 'nextgen' }; sp.speed.game = hv;
    for (let i = 0; i < 3; i++) sp.chipCost(hv.id, 18, 6);
    assert.equal(sp.frameGenCould(hv, 30), true, 'an 18 ms real frame and a 6 ms made one fit two 60 Hz refreshes');
    for (let i = 0; i < 6; i++) sp.chipCost(hv.id, 30, 9);
    assert.equal(sp.frameGenCould(hv, 30), false, 'one that would leave a made frame no room: none');
    sp.speed.klass = 'low'; const lo = { id: 'kt-phone-low', era: 'board' };
    assert.equal(sp.fpsFor(lo), 30, 'a low phone draws its 3D at 30');
    assert.equal(sp.frameGenFor(lo), 'blend', 'with the other 30 made');
    sp.setFrameGenPick('off'); assert.equal(sp.frameGenFor(lo), false, 'unless frame generation is off in Settings'); sp.setFrameGenPick('auto');
    sp.speed.gpu = false; assert.equal(sp.frameGenFor(lo), false, 'or the game draws with WebGL');
    screen.rates = []; screen.top = 0; sp.speed.klass = null; sp.speed.game = null; pw.saving = saving0;
  }
  sp.speed.clock = null;
  // drop a made frame only while the chip is behind, by what it has finished and never by what its times predict
  // (hd3d-gpu.js GpuChain.behind): work handed over more than a 60 Hz refresh ago and still not done
  const { GpuChain } = await import('../../src/kit/hd3d-gpu.js');
  const behind = (marks, now) => GpuChain.prototype.behind.call({ marks }, now);
  assert.equal(behind([], 100), false, 'nothing handed over (or a chip that does not say): never dropped');
  assert.equal(behind([{ at: 95, done: 0 }], 100), false, 'the real frame sent 5 ms ago and not finished: as it should be');
  assert.equal(behind([{ at: 60, done: 71 }, { at: 95, done: 0 }], 100), false, 'what was sent before it is done: the chip is keeping up');
  assert.equal(behind([{ at: 79, done: 0 }, { at: 95, done: 0 }], 100), true, 'work from 21 ms ago still unfinished: behind, the made frame is dropped');
  assert.equal(behind([{ at: 84, done: 0 }], 100), false, 'under a 60 Hz refresh ago is not behind');
  assert.equal(behind([{ at: -2000, done: 0 }], 100), false, 'a mark the chip never answered (a lost device) is forgotten after a second');
  {
    // mark(): hears from the chip, tells onDone of the pictures (not of a real frame's work sent after its picture)
    const told = [], waits = [], me = { marks: [], onDone: m => told.push(m.kind), r: { backend: { device: { queue: { onSubmittedWorkDone: () => new Promise(res => waits.push(res)) } } } } };
    for (const k of ['made', 'work', 'real']) GpuChain.prototype.mark.call(me, k);
    assert.deepEqual(me.marks.map(m => !!m.done), [false, false, false]);
    waits[0](); waits[1](); await Promise.resolve(); await Promise.resolve();
    assert.deepEqual([me.marks.map(m => !!m.done), told], [[true, true, false], ['made']], 'each mark is done when the chip says so');
    for (let i = 0; i < 20; i++) GpuChain.prototype.mark.call(me, 'real');
    assert.equal(me.marks.length, 12, 'only the last few are kept');
    assert.equal(GpuChain.prototype.mark.call({ marks: [], r: {} }, 'real'), null, 'a chip that cannot say: no mark');
    // sent(): the refresh's picture went with the frame's work, unless it was sent ahead of it (lead, early)
    const kinds = (topSent, topKind) => { const got = [], mid = { busy: 0 }; GpuChain.prototype.sent.call({ topSent, topKind, midMark: mid, mark: k => got.push(k) }); return [got[0], mid.busy > 0]; };
    assert.deepEqual(kinds(true, 'made'), ['work', true], 'lead: the made frame was marked when it went; the rest is the real frame\'s work, and the made frame\'s mark knows the code ran on');
    assert.deepEqual(kinds(false, 'made'), ['made', true], "pace after: the made frame on the real frame's refresh went with it");
    assert.deepEqual(kinds(false, 'real'), ['real', true]);
  }
  {
    // lead's own refresh (GpuChain.leadFrame): the frame between is made halfway and shown; with the chip behind it is held
    const calls = [], me = (isBehind) => ({ fg: { make: (t, fill) => calls.push(['make', t, fill]) }, showMade: t => calls.push(['show', t]), fgWin: { made: 0, dropped: 0 }, r: {}, behind: () => isBehind, dropOne: GpuChain.prototype.dropOne });
    const a = me(false); assert.equal(GpuChain.prototype.leadFrame.call(a, {}), 'made');
    assert.deepEqual([calls, a.fgWin], [[['make', .5, false], ['show', .5]], { made: 1, dropped: 0 }], 'made at the middle of the pair and shown');
    const b = me(true); assert.equal(GpuChain.prototype.leadFrame.call(b, {}), 'held', 'the chip behind: nothing new on this refresh');
    assert.deepEqual([calls.length, b.fgWin, b.r.gsDropped], [2, { made: 0, dropped: 1 }, 1]);
    const c = me(true); assert.equal(GpuChain.prototype.leadFrame.call(c, { drop: false }), 'made', 'HD.fgDrop false: never dropped');
    // leadAhead (the top of the view's draw, before any of the real frame's passes): the made frame, then the pair
    // moves on, and it is marked as handed to the chip; only for the next frame of a lead pair
    const did = [], pairOf = (over = {}) => ({ fgMode: 'blend', sched: {}, lastColor: {}, owe: true, fg: { ready: true, keep: () => did.push('keep') }, leadFrame: () => (did.push('lead'), 'made'), mark: k => (did.push('mark ' + k), { kind: k }), ...over });
    const lead = { pace: 'lead', mode: 'blend' }, ahead = (me, fgo) => GpuChain.prototype.leadAhead.call(me, fgo);
    const p = pairOf(); assert.equal(ahead(p, lead), 'made');
    assert.deepEqual([did, p.owe, p.led, p.ledAsked, p.midMark], [['lead', 'keep', 'mark made'], false, 'made', true, { kind: 'made' }], 'the frame between first, then the newest real frame becomes the pair\'s last');
    did.length = 0;
    const h = pairOf({ leadFrame: () => 'held' }); assert.equal(ahead(h, lead), 'held'); assert.deepEqual(did, ['keep'], 'held with the chip behind: the pair still moves on, and nothing is marked');
    did.length = 0;
    for (const [me, fgo, why] of [[pairOf(), null, 'frame generation off'], [pairOf(), { pace: 'early', mode: 'blend' }, 'the old order'], [pairOf(), { pace: 'lead', mode: 'ahead' }, 'ahead'], [pairOf(), { ...lead, reset: true }, 'a cut'],
      [pairOf({ sched: null }), lead, 'no real frame yet'], [pairOf({ fg: { ready: false } }), lead, 'one real frame only'], [pairOf({ owe: false }), lead, 'the pair already moved on'], [pairOf({ fgMode: 'ahead' }), lead, 'the mode just changed']]) {
      me.led = 'made'; assert.equal(ahead(me, fgo), null, why); assert.deepEqual([me.led, me.ledAsked], [null, true], why + ': and what the last frame led with is forgotten');
    }
    assert.deepEqual(did, [], 'none of those makes a frame');
  }
  {
    // when pictures could have reached the screen, by when the chip finished each (speed.js onScreen: the phone test
    // tour's "ready for the next refresh" and "by the chip's finish")
    const rf = 1000 / 60, stamps = [0, 1, 2, 3, 4, 5].map(i => 1000 + i * rf);
    const mk = (kind, i, sent, done, busy = 0) => ({ kind, at: stamps[i] + sent, done: stamps[i] + done, busy: busy ? stamps[i] + busy : 0 });
    // lead holding its beat: the made frame sent a millisecond into the real frame's refresh (whose code ran on to
    // 12 ms, so that is when it is heard of), the last real frame on the refresh between
    let r = sp.onScreen([mk('made', 0, 1, 12.2, 12), mk('real', 1, 1, 13), mk('made', 2, 1, 12.1, 12), mk('real', 3, 1, 14), mk('made', 4, 1, 12.3, 12)], stamps, rf);
    assert.deepEqual([r.n, r.ok, r.unsure], [{ made: 3, real: 2 }, { made: 3, real: 2 }, 0], 'every picture ready for the next refresh');
    assert.ok(r.gaps.length === 4 && r.gaps.every(g => Math.abs(g - rf) < 1e-6), 'and a new picture every refresh');
    // the old order with the chip clocked down: the made frame done 20 ms after its refresh, so it lands on the
    // refresh the next real frame's picture lands on, and only one of the two is seen
    r = sp.onScreen([mk('real', 0, 1, 3), mk('made', 1, 1, 20), mk('real', 2, 1, 5), mk('made', 3, 1, 20), mk('real', 4, 1, 5)], stamps, rf);
    assert.deepEqual([r.n, r.ok], [{ made: 2, real: 3 }, { made: 0, real: 3 }], 'the made frames were not ready for the next refresh');
    assert.ok(r.gaps.length === 2 && r.gaps.every(g => Math.abs(g - 2 * rf) < 1e-6), '30 pictures a second on screen, though 60 were sent');
    // a picture sent before the rest of its frame is heard of when that code ends: code that ran past the refresh says nothing
    r = sp.onScreen([mk('made', 0, 1, 18.5, 18), mk('made', 2, 1, 21, 12)], stamps, rf);
    assert.deepEqual([r.n.made, r.ok.made, r.unsure], [1, 0, 1], 'not told apart from a late one, so not counted; one the chip finished well after the code did is late');
    assert.deepEqual(sp.onScreen([{ kind: 'work', at: 1001, done: 1005 }, { kind: 'real', at: 500, done: 505 }, { kind: 'real', at: 1001, done: 0 }], stamps, rf).n, { made: 0, real: 0 }, 'only pictures the chip finished, sent on a refresh of the run');
  }
  const due = (S, ready = true) => GpuChain.prototype.dueMade.call({ fg: { ready } }, S);
  assert.equal(due({ k: 1, D: 2, gap: 2, first: true }), true, 'pace first: the refresh between makes a frame');
  assert.equal(due({ k: 0, D: 2, gap: 3, first: true }), false, 'its real frame\'s own refresh never does, even after a late one');
  assert.equal(due({ k: 1, D: 1, gap: 2, first: false }), false, 'pace after: the refresh between shows the newest real frame');
  sp.speed.gpu = false;
  // where a game settled is kept for a day, then it starts from the phone's class again (how its frames are paced stays)
  sp.settle('kt-old', { tier: 0, lvl: 3, fps: 30 }); sp.settle('kt-old', { fgPace: 'first' });
  assert.equal(sp.settledFor('kt-old').fps, 30, 'a game\'s settled quality is remembered');
  sp.settledFor('kt-old').at -= 25 * 3600 * 1000;
  assert.deepEqual(sp.settledFor('kt-old'), { fgPace: 'first' }, 'a day later only how its frames are paced is left');
  sp.settle('kt-old3', { tier: 1, fgHow: 'ahead' }); sp.settledFor('kt-old3').at -= 25 * 3600 * 1000;
  assert.deepEqual(sp.settledFor('kt-old3'), { fgPace: 'first' }, 'the old switch to ahead (to make room on the real frame\'s refresh) is pace first now');
  sp.settle('kt-v1', { tier: 0, lvl: 3 }); sp.settledFor('kt-v1').v = 1;
  assert.equal(sp.settledFor('kt-v1'), null, 'where a game settled under an older meaning of the steps is forgotten');
  sp.settle('kt-old2', { tier: 1 }); sp.settledFor('kt-old2').at -= 25 * 3600 * 1000;
  assert.equal(sp.settledFor('kt-old2'), null, 'and a game with nothing lasting is forgotten');
  // a step down in frame rate is let go a day after it was taken, though the picture changed since (each change dates the entry)
  const stepped = { id: 'kt-step' };
  sp.settle(stepped.id, { tier: 1, fps: 30 }); assert.equal(sp.fpsFor(stepped), 30, 'a game stepped down to 30 runs at 30');
  sp.settledFor(stepped.id).fpsAt -= 25 * 3600 * 1000; sp.settle(stepped.id, { tier: 0 });
  assert.equal(sp.fpsFor(stepped), 60, 'a day after the step it is let go, though the tier changed since');
  assert.equal(sp.settledFor(stepped.id).tier, 0, 'and the rest is kept');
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
  // a games handheld (desktop/device.cjs) is the desktop app: a 'mid' one (a Steam Deck) plays as a phone: 3D at 60 with
  // nothing made between (30 with GSFG making the rest where it can't hold 60), 2D at 120, steps 60 -> 30. A 'top' one
  // (a ROG Ally) plays as a computer held near 60 in 3D with nothing made (Rob's Ally, 2026-11-16: 30 a second at a
  // quarter busy), 2D at the screen's rate, steps in whole refreshes, on its battery as when plugged in
  {
    const { power: pw } = await import('../../src/kit/power.js');
    sp.speed.handheld = 'mid'; sp.speed.klass = 'top';
    assert.ok(!sp.computer() && !sp.bigHandheld(), 'a mid handheld is not played as a computer');
    const h3 = { id: 'kt-hand-3d', era: 'nextgen' };
    assert.equal(sp.fpsFor(h3), 60, 'a mid handheld\'s 3D game: 60, as a top phone\'s');
    assert.equal(sp.fpsFor({ id: 'kt-hand-2d' }), 120, 'its 2D games: 120, as a phone\'s');
    assert.equal(sp.stepDown(h3), true); assert.equal(sp.fpsFor(h3), 30, 'stepping down as a phone does: 60 to 30');
    assert.equal(sp.thirtyFor(h3), true, 'and at 30 Auto has GSFG make the other 30 (Rob, 2026-11-15)');
    assert.equal(sp.stepUp(h3), true); assert.equal(sp.fpsFor(h3), 60, 'back to 60');
    sp.speed.handheld = 'top'; sp.speed.klass = 'top';
    assert.ok(sp.computer() && sp.bigHandheld(), 'a top handheld is played as a computer');
    const t3 = { id: 'kt-hand-top-3d', era: 'nextgen' };
    assert.equal(sp.fpsFor(t3), 72, 'its 3D games: near 60 in whole refreshes (72 on this 144 Hz screen; 60 on an Ally\'s 120)');
    assert.equal(sp.frameGenFor(t3), false, 'with nothing made between in Auto');
    assert.equal(sp.thirtyFor(t3, 40), false, 'and never 30 + GSFG by itself');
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
  console.log('frame generation: exact camera turns, battery and heat, pacing by the clock, screen rate (also with a busy chip), one guess ahead at most, a refresh each for real and made frames by the chip\'s times, the frame between first at 30 → 60, made frames dropped only with the chip behind, a pause and another try, stutter-aware quality that starts afresh after a day ok');
}
