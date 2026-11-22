// Compares the upscalers on a fixed Next Gen scene: plain stretch, SGSR 1 and SGSR 2, each drawn at
// 1/scale size and upscaled, scored against the same frames drawn at twice the size and scaled down
// (ref). error: mean difference out of 255 over the last 8 frames, lower is closer. flicker: change
// from frame to frame over them; ref's own is what the motion itself changes, so with nothing moving
// lower is steadier, and in motion more than ref is crawl and less is blur. ms: time per frame in
// this software-rendered browser, a rough guide to cost only. Also SGSR 2 at full size as
// anti-aliasing (aa) against the plain full-size picture (native), with nothing moving, the camera
// moving, and a box moving. Each SGSR 2 run is drawn twice: with our changes to Qualcomm's shader and
// without (-plain), and the run fails if ours come out worse.
// Last, the same with the ground and three walls in tiling textures: on WebGPU SGSR 2 reads textures as
// the screen's size would (hd3d-gpu.js sharpMips), drawn here with that and without (-soft), and the run
// fails unless the sharper textures come out clearly closer to the reference.
// No film grain is drawn here (it is most of the error otherwise, and SGSR 2 averaging it away looks
// like a better picture); --grain .035 puts the app's back.
// GSSR's learned blend (src/kit/gssr-net.js) runs as sgsr2 and aa, the hand-written one as sgsr2-hand and aa-hand,
// and the run fails if the learned one comes out worse than the hand-written one (once trained weights are in).
//   node scripts/upscale-compare.cjs [--scale 1.5] [--webgpu] [--tier 0..3] [--warm 80] [--modes plain,sgsr2] [--grain .035] [--scenes textured] [--mip -.5] [--shots dir] [--net weights.json]
//   --tier: the quality tier (2 and 3 have MSAA); --warm: frames with nothing moving before each run;
//   --scenes: only the runs whose names start so (=name: only that run); --mip: that many mip levels more (negative: sharper) on
//   top of the usual sharper textures; --net: the learned blend with those weights (scripts/gssr-train.py --out)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const argv = process.argv.slice(2), opt = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const scale = opt('--scale') || '1.5', shots = opt('--shots');
  const vite = await import('vite');
  const port = 4186 + Math.floor(Math.random() * 50);
  const server = await vite.createServer({ server: { port, strictPort: false }, mode: 'bundled', logLevel: 'error' }); await server.listen();
  const gpu = argv.includes('--webgpu'), icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  const b = await chromium.launch(gpu
    ? { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan'], env: { ...process.env, VK_ICD_FILENAMES: icd } }
    : { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  if (opt('--net')) await p.addInitScript(n => { window.__gssrNet = n; }, JSON.parse(fs.readFileSync(opt('--net'), 'utf8')));
  await p.goto(`${server.resolvedUrls.local[0]}scripts/upscale-compare/?scale=${scale}${shots ? '&shots' : ''}${gpu ? '&gpu' : ''}${['tier', 'warm', 'modes', 'grain', 'mip', 'scenes'].map(k => opt('--' + k) ? `&${k}=${encodeURIComponent(opt('--' + k))}` : '').join('')}`);
  await p.waitForFunction(() => window.result, null, { timeout: 900000 });   // (the PR check's runner is about half as fast as this machine)
  const res = await p.evaluate(() => window.result);
  if (res.error || errs.length) { console.log('FAIL', res.error || errs.join('\n')); process.exit(1); }
  console.log(`drawn at 1/${res.scale} size and upscaled; error and flicker out of 255 (lower is better)`);
  for (const [name, r] of Object.entries(res.scenes)) {
    console.log(name);
    const n = v => String(v ?? '').padStart(5);
    // (GSSR's cut check: frame by frame where something happens at a frame, '!' where it called a cut; else the most it read)
    for (const [m, s] of Object.entries(r)) if (s.cuts) console.log(s.at != null ? `  ${m.padEnd(11)} cut check from the frame before: ${s.cuts.slice(s.at - 2).join(' ')}` : `  ${m.padEnd(11)} cut check: ${Math.max(...s.cuts.map(parseFloat))} at most${s.cuts.some(c => String(c).endsWith('!')) ? ', and it called a cut' : ''}`);
    for (const [m, s] of Object.entries(r)) console.log(`  ${m.padEnd(11)} error ${n(s.error)}  flicker ${n(s.flicker)}  thin ${n(s.thin)} / ${n(s.thinFlicker)}${s.moving != null ? `  moving ${n(s.moving)}` : ''}  ${s.ms} ms${s.waited ? `  (${s.waited} frames for its shaders)` : ''}  (${s.used || 'stretch'}${s.net ? ' learned ' + s.net : ''} on ${s.backend})`);
  }
  if (shots) { fs.mkdirSync(shots, { recursive: true }); for (const [k, u] of Object.entries(res.shots)) fs.writeFileSync(path.join(shots, k + '.png'), Buffer.from(u.split(',')[1], 'base64')); console.log('shots in', shots); }
  // What must hold: the upscalers really ran; SGSR 2 is no further from the reference than a plain stretch;
  // and our changes to SGSR 2 are no worse than the shader as it was: in error everywhere, and
  // in flicker where the camera is still (there it is shimmer; with the camera moving a sharper picture
  // changes more from frame to frame, as the reference does). A little slack: the two are a jitter step apart.
  // SGSR 2 at full size against the plain picture is printed, not checked.
  const bad = [], OFF = 'sgsr2-x010001110';
  for (const [name, r] of Object.entries(res.scenes)) {
    // GSSR's cut check (sgsr2.js): no cut called where nothing was cut, however things move; one called at the frame of a
    // cut nobody announced; and the frames after such a cut clearly closer to the true picture than with the check off
    // (a camera jump apart: there the motion itself says the history is of somewhere else, with or without the check)
    for (const [m, s] of Object.entries(r)) {
      if (!s.cuts) continue;
      const called = s.cuts.map((c, i) => String(c).endsWith('!') ? i + 1 : 0).filter(Boolean);   // (the frames: cuts[0] is frame 1)
      if (s.at == null || name.startsWith('size-step')) { if (called.length) bad.push(`${name}: ${m} called a cut at frame ${called.join(', ')} with nothing cut`); }
      else if (!called.includes(s.at)) bad.push(`${name}: ${m} did not call the cut at frame ${s.at} (the check read ${s.cuts[s.at - 1]})`);
    }
    if (/^(cut-swap|flash)/.test(name) && r.sgsr2 && r[OFF] && !(r.sgsr2.error < r[OFF].error * .8)) bad.push(`${name}: with the cut check (${r.sgsr2.error}) the frames after are not clearly closer to the reference than without it (${r[OFF].error})`);
    // a change of the 3D's size keeps GSSR's history: the frames after one are about as close as with no step at all
    // (started again there they were 1.7 times as far)
    if (name === 'size-step-still' && r.sgsr2 && res.scenes.still?.sgsr2 && r.sgsr2.error > res.scenes.still.sgsr2.error * 1.25 + .05) bad.push(`${name}: after a step in the 3D's size SGSR 2 (${r.sgsr2.error}) is further from the reference than with no step (${res.scenes.still.sgsr2.error}): its history started again`);
    if (r.sgsr2 && r.sgsr2.used !== 'sgsr2') bad.push(`${name}: SGSR 2 did not run`);
    if (r.sgsr1 && r.sgsr1.used !== 'sgsr1') bad.push(`${name}: SGSR 1 did not run`);
    if (r.sgsr2 && r.plain && r.sgsr2.error > r.plain.error * 1.05) bad.push(`${name}: SGSR 2 (${r.sgsr2.error}) is further from the reference than a plain stretch (${r.plain.error})`);
    // the learned blend is no further from the reference than the hand-written one (both ours), and no shimmerier when still
    // (with the same room as against the shader as it was below: one machine's software renderer scored the still scene's
    // hand-written blend .83 and another .88, with the learned one .87 and .85)
    for (const [ours, was] of [['sgsr2', 'sgsr2-hand'], ['aa', 'aa-hand']]) {
      const a = r[ours], b = r[was]; if (!a || !b || !a.net) continue;
      if (a.error > b.error * 1.03 + .03) bad.push(`${name}: ${ours} (learned) error ${a.error} is worse than the hand-written blend (${b.error})`);
      if (r.ref.flicker < .3 && a.flicker > b.flicker * 1.05 + .02) bad.push(`${name}: ${ours} (learned) flicker ${a.flicker} is worse than the hand-written blend (${b.flicker})`);
    }
    for (const [ours, was] of [['sgsr2', 'sgsr2-plain'], ['aa', 'aa-plain']]) {
      const a = r[ours], b = r[was]; if (!a || !b) continue;
      // (a moving light, printed and not checked: a settled pixel's history counts for more, so the light's change
      // there takes a frame or two longer to show, about 3% more error than the shader as it was: a known trade)
      if (a.error > b.error * 1.03 + .03 && !name.startsWith('lamp')) bad.push(`${name}: ${ours} error ${a.error} is worse than the shader as it was (${b.error})`);
      if (r.ref.flicker < .3 && a.flicker > b.flicker * 1.05 + .02) bad.push(`${name}: ${ours} flicker ${a.flicker} is worse than the shader as it was (${b.flicker})`);
    }
    // the see-through mask (WebGPU: beside the scene's picture, hd3d-gpu-motion.js motionMRT; WebGL: a pass of its own,
    // sgsr2.js SeePass): where the pane moved, GSSR with our changes is about as close to the reference as the shader as
    // it was. With no mask a settled pixel's history showed the pane a frame or two late there (WebGL before it had
    // one: 8.35 against 7.16, a sixth further; with it 6.50 against 6.37, and on WebGPU the hand-written blend 6.56
    // against 6.43). The learned blend on WebGPU (tier 2, sgsr2-plain among the modes) does NOT pass this: 7.24. Its
    // loss is in the strip the pane has just left, where nothing is see-through any more and it gathers more slowly
    // than the hand-written blend (12.05 against 10.5 there, and the same on main before the mask's rule changed):
    // not the mask's doing, and left failing here until the learned blend is fixed or dropped (docs/engine-traps.md)
    if (name === 'pane-moves' && r.sgsr2 && r['sgsr2-plain'] && r.sgsr2.moving > r['sgsr2-plain'].moving * 1.08) bad.push(`${name}: where the pane moved SGSR 2 (${r.sgsr2.moving}) is further from the reference than the shader as it was (${r['sgsr2-plain'].moving}): the see-through mask is not reaching it`);
    // sharper textures under SGSR 2 (WebGPU) really are closer to the reference than the textures as drawn
    // (by a clear step: they were 11% closer or more when this was written, so a three.js update that
    // quietly stops them being read sharper fails here)
    if (r.sgsr2 && r['sgsr2-soft'] && r.sgsr2.error > r['sgsr2-soft'].error * .95) bad.push(`${name}: SGSR 2 with sharper textures (${r.sgsr2.error}) is not clearly closer to the reference than without (${r['sgsr2-soft'].error})`);
  }
  for (const m of bad) console.log('FAIL', m);
  await b.close(); await server.close(); process.exit(bad.length ? 1 : 0);
})();
