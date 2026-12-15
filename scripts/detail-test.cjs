// Cluster detail (src/kit/detail.js, a Nanite-style level of detail) in the browser: scripts/detail-test/
// draws a dense scene whole and through the view's automatic cluster detail, and this checks the two
// pictures match, that far fewer triangles were drawn, and that the twins follow their meshes.
//   node scripts/detail-test.cjs [--webgpu] [--shots dir] [--q "n=600&tier=3"]
//   node scripts/detail-test.cjs --bench [--webgpu] [--q "size=1&frames=40"]   a dense valley flown through with it off and on: triangles, draws and picking time a frame
//   node scripts/detail-test.cjs --page relief [--webgpu] [--shots dir]      real surface detail (gs.models.relief): a roof, a brick house and a trunk, flat against relief
//   node scripts/detail-test.cjs --page copies [--webgpu] [--shots dir]      detail levels for copies (gs.props): rocks and posts whole against levels, a hidden and a moved copy, what is sent to the chip
//   node scripts/detail-test.cjs --page copies --bench [--webgpu] --q "forest=20000"   a forest flown over with levels off and on (&cpucull: WebGPU without GPU culling)
//   node scripts/detail-test.cjs --page merge --webgpu [--shots dir] [--q "n=600"]   many kinds of gs.props drawn as one (props-merge.js): a field of crates, posts, bins and cones merged against kind by kind, the same picture along a walk, a copy moved and hidden, the draws a frame
//   node scripts/detail-test.cjs --page crowd [--webgpu] [--shots dir]       crowds (gs.props.Crowd): people and a dog posed by their own skeletons against the same as members of a crowd, then a field of 300
//   node scripts/detail-test.cjs --page crowd --bench [--webgpu] --q "n=300"   300 with a skeleton each against 300 in a crowd: draws, triangles, posing and drawing time a frame
//   node scripts/detail-test.cjs --page crowd --q wear [--webgpu] [--shots dir]   members in their own colours (wear), and a full person dressed in a member's colours against that member
//   node scripts/detail-test.cjs --page slim [--webgpu] [--shots dir]        smaller meshes (src/kit/slim.js): people, a furred dog, a fused train, a relief wall and a crowd as plain floats against kept small
//   node scripts/detail-test.cjs --page traced --webgpu [--shots dir]        ray traced reflections (v.reflect() on WebGPU): a floor and a chrome ball that show what is above the screen and behind the camera, a moved thing, copies found on the screen, against screen-space reflections
//   node scripts/detail-test.cjs --page traced --bench --webgpu --q "size=.3"   the engine test scenes' hall with no reflections, screen-space ones and ray traced: what each draws, and what the traced copy holds
//   node scripts/detail-test.cjs --page lamps --webgpu [--shots dir]        every lamp lights the scene (hd3d-gpu-lamps.js): a night street with more lamps than the pool lights; far lamps lit, a pillar's lamp shadow, traced hits lit by every lamp, no shaders made
//   node scripts/detail-test.cjs --page regen --webgpu [--shots dir] [--q probe=regen]   Ray Regeneration (HD.regen): ray traced reflections as they were, regenerated, and regenerated from half the rays, each against the truth (a ray for every pixel, every frame kept), with the camera still and moving
//   node scripts/detail-test.cjs --page bounce --webgpu [--shots dir] [--q "rays=64&batch=96"]   bounce light from traced rays (v.liveBounce = 'traced'): a white room with a red and a green wall, sun through its roof: the shaded ceiling lit, the walls' colours on the white, the sun going in, a grid that follows the camera, no shaders built again, chip time against reflections and screen-space bounce light
//   node scripts/detail-test.cjs --page far --webgpu [--shots dir] [--q "from=150"]   the far world as a picture (v.farWorld): a valley seen from a tower, drawn live and from its pictures looking each way, a step aside, a walk on, zoomed in, a far block that moves; draws and chip time saved
//   node scripts/detail-test.cjs --page hall-walk --webgpu --shots dir [--q "rough=.075"]   a tool: the engine test Hall walked frame by frame at a phone's pace (Ray Regeneration, the pass as it was, or the reference), to look at what a phone's ray tracing tour showed
//   node scripts/detail-test.cjs --page origin [--webgpu] [--shots dir]      the world's centre moving with the camera (src/kit/origin.js): each engine test scene drawn about the world's own centre and about one far off, which must match
//   node scripts/detail-test.cjs --page cascades --webgpu [--shots dir] [--q "w=544&h=860&spacing=8"]   bounce light from screen-space radiance cascades (v.liveBounce = 'cascades'): the bounce page's room, the ceiling lit, the walls' colours on the white, no noise on a still camera, no crawl on a moving one, the sun going in the same frame, no shaders built again, chip time against SSGI
//   node scripts/detail-test.cjs --page spread --webgpu [--shots dir]        heavy effects spread over frames (HD.spread): a room with ambient occlusion, volumetric light and bounce light, every sample against spread, held still, moving, a crate sliding and after cuts
//   node scripts/detail-test.cjs --page sky [--webgpu] [--shots dir]         the sky on WebGPU (HD.atmosphere, HD.clouds): Hillaire's air and marched clouds against the sky before, at noon, late afternoon and sunset; cloud shadows, settling, turning, cuts
//   node scripts/detail-test.cjs --page cloud-cost --webgpu --q "w=544&h=960&loops=48"   pixel equality, optional sunlight reuse and interleaved GPU times
//   node scripts/detail-test.cjs --page lens [--webgpu] [--shots dir]        a camera like a real lens (v.lens): blur from the f-stop against the circle of confusion, bokeh discs and blades, near spill, autofocus, pulls, exposure in stops
//   node scripts/detail-test.cjs --page bundles --webgpu [--shots dir] [--q "scenes="]   still scenery drawn from render bundles (src/kit/still.js, HD.bundle): a yard changed every way a game changes things, then the town, village and street, each against every thing drawn by itself
//   node scripts/detail-test.cjs --page field --webgpu [--shots dir] [--q "blocks=5"]   the level's distance field (v.distanceField): a downtown under a low sun with no field, its far soft shadows, its shade and bounce light; far blocks in the towers' shadows past the sun's map, a deep street shaded and lit by bounce, following the camera, its cost
//   node scripts/detail-test.cjs --page memory --webgpu [--shots dir] [--q "scene=town&fx=dof,mb&w=1080&h=2340"]   what the 3D view's pictures hold, pass by pass, which could share, and the view as before its memory savings (shadow maps' colour, effect steps' own pictures) against now: less memory, the same picture
//   node scripts/detail-test.cjs --page fades [--webgpu] [--shots dir]       detail levels that fade (lod-fade.js): a person and a dog half way through a change, its end against a plain switch, turned round; on WebGPU copies stepping back, picked on the CPU and on the chip
//   node scripts/detail-test.cjs --page wares [--webgpu] [--shots dir]       a city the generator fills (gs.city { wares: true }): two hillside districts' own things and shop names, made a piece a frame with no long tasks, set out on every stall and stand, drawn merged on WebGPU, pictures of a stall and a shop
//   node scripts/detail-test.cjs --page aoback --webgpu [--shots dir]       ambient occlusion on the light that bounces only (HD.aoBack): a sunlit and a shaded corner against the occlusion on the whole picture, cuts, a moving camera, no new shaders when the chain is built anew
//   node scripts/detail-test.cjs --page particles [--webgpu] [--shots dir]   particles pulled, pushed, swirled, taken and carried by a flow (GPUParticles pull() and flow()), against the same burst left alone
//   node scripts/detail-test.cjs --page decals [--webgpu] [--shots dir]      decals in the lamps' grid (HDView.decal on WebGPU): marks on a floor, a wall and a panel against the same marks as meshes, draws, shaders, a thing that asks for none, a lamp beside them, life, past 16 pictures
//   node scripts/detail-test.cjs --page signs [--webgpu] [--shots dir]       signs that light with their own picture (gs.hd.sign(..., { picture: true })): each half of a red and blue screen lights its own side, a shiny floor shows the picture and a rough one blurs it, a white picture as the plain sign, painted again with no shader made
//   node scripts/detail-test.cjs --page canvas [--webgpu] [--shots dir]      the 3D canvas opaque to the page while a view fills it (HD.opaque): opaque and blended give the same picture, a see-through view (AR) turns it back for its frames, a change of size keeps it
//   node scripts/detail-test.cjs --page uploads --webgpu [--shots dir]       what goes to the chip for things that move (gpu.js sendChanged, oneWrite; hd3d-gpu.js frameWide): lists marked as rewritten often sent only when changed, a moving thing's numbers in one call, the air's haze once a render
//   node scripts/detail-test.cjs --page depth [--webgpu] [--shots dir] [--q depth=forward]   reversed 32-bit depth on WebGPU (gpu.js REVERSED): walls a metre apart at 500 m, 3 km and 8 km and cards 2 mm apart at arm's length, clean reversed and fighting as before; a view with the upscaler on and a camera never changed draws near in front of far; toScreen() the same for a game
//   node scripts/detail-test.cjs --page pictures --webgpu [--shots dir]      how many pictures a shader reads (WebGPU allows 16): a scene with a sky, a sun in two maps, lamps with shadows, rain, a real person and a clean one, stone with depth; none refused, none over the limit, skin with one to spare
//   node scripts/detail-test.cjs --page react [--webgpu] [--shots dir]       the screen reacting to play (v.hit, v.health, v.aiming) and a gun held in first person (gs.camera GunRig): a hit pulses and wears off, low health drains and beats, aiming softens the edges; the gun kicks, aims to the middle, keeps its size; no shaders built
//   node scripts/detail-test.cjs --page cuts [--webgpu] [--shots dir] [--q "scenes=coast&rate=60"]   GSSR's cut check (sgsr2.js) along the engine test scenes' flights: a flight is not taken for cuts, and ordinary frames read far under the line
//   node scripts/detail-test.cjs --page ssgi [--webgpu]                 screen light, cuts and cost ladder
//   node scripts/detail-test.cjs --page surfaces [--webgpu]             room and flowing liquid, both backends
//   node scripts/detail-test.cjs --page packing --webgpu                compact colour with temporal upscaling
//   CHANNEL=chrome node scripts/detail-test.cjs --page compression --webgpu   shared textures on a compression-capable adapter
//   node scripts/detail-test.cjs --page fixed --webgpu                  release the tracer after a finite bake
//   node scripts/detail-test.cjs --page sunref --webgpu [--q up]         compare full and temporal soft shadows with the original
//   CHANNEL=chrome node scripts/detail-test.cjs --page lighting --webgpu [--q late]  same room, six methods
//   CHANNEL=chrome node scripts/detail-test.cjs --page strands --webgpu [--shots dir] [--q pairs=36]  full and reduced ribbon indices on a dressed lead and twin
//   CHANNEL=chrome node scripts/detail-test.cjs --page traffic [--webgpu]  traffic body buffers across disposal and reuse
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const argv = process.argv.slice(2), gpu = argv.includes('--webgpu'), arg = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const shots = arg('--shots'), bench = argv.includes('--bench'), q = (bench ? 'bench&' : '') + (arg('--q') || ''), page = arg('--page');
  const { server, url } = await require('./lib/serve.cjs').dev({ mode: 'bundled', server: { hmr: false } });
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  // (--enable-precise-memory-info: performance.memory to the byte, so a page can tell a pause the collector took, the heap
  // smaller after it, from its own work: the wares page)
  // The default remains software for CI. Use CHANNEL=chrome on a machine
  // with a real adapter for timing and precision checks.
  const b = await chromium.launch(process.env.CHANNEL
    ? { channel: process.env.CHANNEL, args: ['--enable-gpu', '--enable-precise-memory-info'] }
    // On macOS forcing ANGLE Vulkan gives an invalid swap chain even
    // when Dawn's SwiftShader adapter starts. Use the software compositor.
    : gpu && process.platform === 'darwin'
    ? { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] }
    : gpu
    ? { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan', '--enable-precise-memory-info'], env: { ...process.env, VK_ICD_FILENAMES: icd } }
    : { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] }), p = await b.newPage();
  const errs = [], warns = new Set();
  // A failed top-level module import can prevent the test page from
  // publishing window.result. Report that failure right away.
  let stop;
  const failed = new Promise(resolve => { stop = resolve; });
  p.on('pageerror', e => {
    if (e.message === 'bench done') return;
    errs.push(e.message);
    stop({ error: e.stack || e.message });
  });
  p.on('console', m => {
    if (!['warning', 'error'].includes(m.type()) || /GPU stall due to ReadPixels/.test(m.text())) return;
    const msg = m.text();
    warns.add(msg.slice(0, 400));
    // WebGPU can report a failed pass without throwing in the page.
    // A failed draw can disappear from both pictures and still look like a match.
    if ((page === 'origin' && /GL_INVALID_OPERATION|WebGL:\s*INVALID_OPERATION/i.test(msg)) ||
        (['ssgi', 'spread', 'surfaces', 'lighting', 'fixed', 'packing', 'compression', 'sunref', 'strands', 'traffic', 'paint', 'lamps', 'signs', 'decals', 'merge', 'origin'].includes(page) &&
        /GPUValidationError|Error while parsing WGSL|Invalid ShaderModule|WebGLProgram: Shader Error|Failed to create.*Pipeline/i.test(msg)))
      errs.push(msg.slice(0, 800));
  });
  let res;
  try {
    await p.goto(`${url}scripts/detail-test/${page ? page + '.html' : ''}?${gpu ? 'gpu&' : ''}${q}`);
    res = await Promise.race([failed, p.waitForFunction(() => window.result, null, { timeout: 900000 })
      .then(handle => handle.jsonValue())]);
  } finally { await b.close(); await server.close(); }
  for (const w of warns) console.log('console:', w);
  if (res.error || errs.length) { console.log('FAIL', res.error || errs.join('\n')); process.exit(1); }
  if (shots) { fs.mkdirSync(shots, { recursive: true }); for (const [k, url] of Object.entries(res.out)) fs.writeFileSync(path.join(shots, (gpu ? 'gpu-' : 'gl-') + (page ? page + '-' : '') + k + '.png'), Buffer.from(url.split(',')[1], 'base64')); }
  for (const [k, i] of Object.entries(res.info)) console.log(k.padEnd(12), JSON.stringify(i));
  let bad = 0; for (const c of res.checks) { if (!c.ok) bad++; console.log(c.ok ? '  ok  ' : '  FAIL', c.name, c.note ? '(' + c.note + ')' : ''); }
  if (bench) process.exit(0);
  console.log(bad ? `detail-test${page ? ' ' + page : ''}: ${bad} of ${res.checks.length} checks failed` : `detail-test${page ? ' ' + page : ''}: ${res.checks.length} checks passed (${gpu ? 'WebGPU' : 'WebGL'})`);
  process.exit(bad ? 1 : 0);
})();
