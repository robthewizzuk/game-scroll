# Engine traps

Things that have cost a day each while working on the engine (`src/kit/`, the app, the checks). Each line is a
fact and what to do about it. Read the part for what you are about to touch; a kit's own traps are on its page in
[docs/kits/](kits/README.md). Found a new one? Add a line here in the same PR as the fix.

Parts: [WebGPU and three.js](#webgpu-and-threejs-r187) · [Depth](#depth-is-reversed-on-webgpu) ·
[What is sent to the chip](#what-is-sent-to-the-chip-each-frame) · [WebGL](#webgl) ·
[Kept shadows](#shadows-kept-from-frame-to-frame) ·
[Rapier](#rapier-physics) · [The sculptor's WebAssembly](#the-sculptors-webassembly) · [Kept between launches](#what-is-kept-between-launches) · [Tests and checks](#tests-and-checks) ·
[Native AR](#native-ar) · [iOS build](#ios-build) · [Checks that fail by chance](#checks-that-fail-by-chance)

## WebGPU and three.js (r187)

- A shared Console colour or outline pass must update on **each render**. Three's default
  `NodeUpdateType.FRAME` gives two cards painted during one animation frame the first card's
  picture. Run `CHANNEL=chrome node scripts/console-release.cjs --webgpu` to draw both orders,
  switch renderers, drop the cards and compare the reused view with its original pixels.

**Shaders and builds**

- **A pipeline may read 8 vertex lists at most** (Dawn's `maxVertexBuffers`, on every phone). A drawn twin of a big
  mesh's instances adds two or three (its matrices, colours), and a plant with colour, uv1 and wind lists went over:
  "Vertex buffer count (9) exceeds the maximum", and the whole frame was dropped. `fewerLists` (`props-gpu.js`)
  interleaves plain float lists into one first.
- **A new `lookPatch()` look has to go in `PORTED_LOOKS` (hd3d.js)**, or any material wearing it makes `gpuFits` say
  the view doesn't fit WebGPU and the WHOLE view quietly draws on WebGL: no error, the pictures look right, only far
  slower or without WebGPU's parts. Scratch glints (`grating`) on every car's paint did this to the open city
  (2026-12-01); a look that leaves the points where they are goes in `DETAIL_LOOKS` too. Check `HD.info.webgl` is ''.
- A lighting term that needs `dFdx`/`fwidth` (a direction across a surface's grooves) works it out in the lighting
  model's `start()`, before three's loop over the lights: derivatives inside the loop are not uniform control flow in
  WGSL (`hd3d-gpu-grating.js`).
- three reads an `alphaMap`'s GREEN channel, not its alpha: a soft-edged blob painted white with the edge in alpha
  came out as hard squares (`city-wet.js` oil patches).
- **Two meshes that share a material must lay out lists of the same name the same way.** A person's near level (`human.js`
  `nearLevel`) shares the close level's skin and eye materials, and had `gsThin` and `uv1` interleaved seven numbers a point
  with its own `gsBake`, where the close level's are four a point. The pipeline built for one layout was used for the
  other: a second person in the same clothes read `gsThin` (how much of a hair's body is left) from the wrong places, and
  their hair dissolved into streaks. Only the second, only once the near level existed, never on WebGL. Give a list of
  your own its own attribute rather than another stride for a shared one.
- **A `DataArrayTexture`'s first upload sends only the layers you named with `addLayerUpdate`.** three uploads the named
  layers, and on a new texture the others are left empty on the chip (zeros: a normal lying flat along the surface,
  read as black clothes). Name layers only once the texture has been sent whole (`bake-atlas.js`: `whole` until
  `onUpdate`).
- A classic material's shader is shared by its settings, not by its nodes. Two materials with the same settings and
  different node code share one shader unless `lookPatch()` gives them a `material.gsGpuKey`.
- The other side of that: a look whose nodes read each material's own `{ value }` objects (`live()`) makes a shader
  for every material, the same text built again each time. Solis Bay built a car's paint 11 times in 40 s of traffic,
  a second or two each on the test machine. A look used by many things reads its numbers from the material being
  drawn instead (`uniform().onObjectUpdate(({ material }) => ...)`, as `models/vehicle-gpu.js` `own()` and 3D text
  do) and says only the shape of its shader (`lookPatch` `gpuKey`, or `gpuShared` when there is one shape).
- A material's looks are turned into nodes once, at its first draw (`gpuLooked` in `hd3d-gpu.js`). A look added
  with `lookPatch()` after that never takes on WebGPU, though it works on WebGL. Add every look a material will
  need before it is first drawn: a `Land` adds its `sink` look in its constructor (`readySink`, `ground-relief.js`),
  and only sets it to nothing until there are rings.
- three's `normalMap()` node finds its tangents from the mesh's `uv` attribute. A mesh with no real uvs (one laid
  on by position, like the ground's rings) gets a flat normal map with no error. Work out the uvs yourself and
  write the normal as three's `perturbNormal2Arb` does, from `dFdx`/`dFdy` of the view position and those uvs
  (`reliefLook` in `ground-relief-gpu.js`).
- `material.clone()` copies `userData` through JSON. A material that keeps looks, textures or uniforms in
  `userData` has to blank it round the clone and copy it back by hand (`ringMaterial` in `ground-relief.js`).
- Never call `renderer.compileAsync` yourself. Every build goes through `compileGPU()` (`src/kit/hd3d.js`), one at a
  time, and takes its depth and picture kind from the pass it is for (`forPass`). A build made for another kind of
  picture never matches the frame, and the frame then builds its own in the middle of play.
- A thing whose pipeline is still being made in the background is left out of the frame, silently. So anything that
  hides one thing because another has taken its place must wait for the build, not for a time limit. A loading
  gate reads `r.gsBuilding` as well as what is held.
- A geometry disposed while its shader builds leaves a broken build (`freeUnbuilt` in `gpu.js` handles it; do not
  dispose by hand what was just handed to a build). Use `retireDetail` for cluster twins so queued builds can
  still read their vertex attributes after they leave the scene.
- Pass nodes (`rtt`, SSR, GTAO, blur) give their inner material a new context node on every outer build, which
  rebuilds shaders mid-round. The `contextNode` accessor in `hd3d-gpu.js` ignores equal contexts: keep going through it.
- `gs.props` sets (`InstancedMesh2`) must never reach the WebGPU renderer's build step: `compileGPU` hides them with `hideSets()`.
- A pipeline the chip refuses is caught by three in an error scope of its own: `uncapturederror` never fires for it, and
  three only says so through its console function. Both are sent to the performance report as "WebGPU refused: ..."
  (`refused()` in `gpu.js`), the first of each kind, so a thing missing on a phone can be read from its report.
- A device gets only what WebGPU promises (16 point inputs a shader, 16 pictures a shader...) unless `requiredLimits`
  asks for more, whatever the chip could do. `prepareGPU` (`gpu.js`) asks for the chip's own up to a ceiling, and goes
  back to the plain promise if that device can't be made. Count a look's point inputs against the device's limit, not
  against what your chip allows: an `InstancedMesh` adds 4 for its copies' places through vertex inputs (only when the
  copies are too many for a small block: `gs.props` with a city's capacity is), 4 more when the scene pass draws motion
  for GSSR (`builder.needsPreviousData()`), and 1 for copy colours. A palm's fronds read 18 that way and the Fold refused
  them, every palm close by drawn bare (2026-11-23). A look that needs extra inputs checks the device's limit and does
  without them where it is short (`fronds` `rootOf` in `hd3d-gpu.js`). `PICK=limits node scripts/look-compare.cjs save
  <dir> --webgpu` draws every plant that way on a 16 input chip with motion on and fails on any refused pipeline; motion
  is drawn only with GSSR on (the look compare turns it off), and a few copies use the small block, so it would pass
  with the bug in place without both.
- Putting off a view's first frame under the loading screen (its texts written a slice at a time by `nowait.js`, its
  pipelines made with `createRenderPipelineAsync`) took the first frame's 7.6 s task off Solis Bay's start on the build
  machine, and made the start 20 to 30 s longer there in every form tried (slices of 40 ms or 1 s, frames skipped while the
  queue ran, pipelines asked for at once or as the frame does). Not done (2026-11-23): time it on a phone before trying again.
- A round's loading screen waits for the shaders of what is on screen and for what a view builds ahead (`buildAhead`:
  hidden things, what is behind the camera). Letting the ahead builds go on into play saved nothing on Solis Bay (none
  were left when it started: its wait is the chip making what the first frame draws), and one not built when its thing
  comes into view waits `HD.holdMs` and is then drawn unbuilt: a stall in play. Tried and taken out (2026-11-23).

**Uniforms and textures**

- A uniform whose value can change while objects and materials stay the same must be `.setGroup(renderGroup)`
  (`frameWide(o)` in `hd3d-gpu.js` does it). In the default object group, a still thing keeps the old value.
  Not for a per-material uniform, and skip texture nodes (`setGroup` moves their binding).
- Never point a built material's texture node at a different texture object: unchanged things keep the old binding.
  Keep one texture and resize it in place.
- A texture node's shader is written for the texture it holds when it is first built. For a stand-in with nearest
  filters (a new `DataTexture` or `Data3DTexture` has them) three writes a read of one texel (`textureLoad`) in place
  of a filtered sample, and that stays when a linear texture is put in its place. Give a stand-in the filters of what
  it stands in for (`NONE3` in `sunmask-gpu.js`: until it had them, a gas's shadow lay on the ground in blocks a light
  cell wide).
- A kit render target resized with no light change leaves still things bound to the destroyed texture ("Destroyed
  texture used in a submit", and the frame is dropped). three refreshes them only when a light's `shadow.mapSize`
  changes: see `AtlasMark` in `lamps-gpu.js` for the way round it.
- Swapping `material.map` and disposing the old texture at once gives the same error. Swap the material instead.
- A render target's depth texture should belong to it from the start. A depth-only target that is resized needs
  its `depthTexture.image` sized by hand. Never set `needsUpdate` on a render target's texture at the same size.
- Never use `new Vector4()` to mean "nothing": it is 0, 0, 0, 1.
- A canvas a kit paints for a texture is painted in memory: `getContext('2d', { willReadFrequently: true })`. A canvas
  painted on the chip (the default) makes WebGPU's upload wait on the main thread until the chip's process has
  finished it, and while a card loads that process is busy building shaders. Four of them in the city kits (far
  windows, wall posters, shop signs, the route arrow) held Solis Bay's loading for 22 to 40 s on the test machine,
  where the other 230 pictures took 23 ms in all. Kit test `canvas-memory` checks every kit file that makes canvas
  textures.

**Passes and pictures**

- `pass()` ignores its type option: the renderer's `outputBufferType` decides. Colour pictures default to 32 bytes a pixel.
- Multisampling is 4x or none. A tier asking for 2x gets none.
- Extra pictures of a pass (MRT) are written with no blending. A new extra picture's output must be wrapped in `surface(...)`.
- `uv().y` runs downward in `rtt` passes.
- three makes one submit for every pass and every `renderer.compute()` call. Put a frame's compute nodes in one list
  (`renderer.compute([a, b, a, b])` is one pass and one submit), keep the list object, and change no uniform between
  two passes of a list. A storage buffer is 4 bytes bigger than you asked for: leave a margin under the device's limit.
- A compute pass has no camera: a node that reads one (`pmremTexture`, anything using `cameraViewMatrix` or
  `cameraWorldMatrix` underneath) fails its build with "Cannot read properties of null (reading 'isArrayCamera')". Do the
  part that reads the sky in a pass of pixels (a `QuadMesh` into a small target) and hand its results to the compute
  pass in pictures (`hd3d-gpu-cache.js`: the rays, then the adds).
- `RendererUtils.resetRendererState(r, state)` makes a new state only when `state` is `undefined`: start the kept one as
  `let RS;`, never `null` ("Cannot set properties of null (setting 'toneMapping')").
- With shadows off (the lowest tier), `hd3d-gpu.js` patches three's `ShadowNode.setup` to answer `float(1)`. Without
  it a shadow catcher draws dark all over ("Invalid generated code, expected a float"): keep the patch.
- **A view that has not drawn yet does not know its renderer** (`v._onGpu` is undefined until its first frame). Code
  a game can reach from `make()` must not take that for WebGL: ask `gpuFor(v)` first, and while `gpuMending()` leave
  the work to the first frame. `envFrom()` didn't, so a game that set its own reflections in `make()` made the WebGL
  renderer for a view WebGPU draws, and baked them twice.

**Bloom, flare and film**

- Bloom, the lens flare's ghosts, film halation and anamorphic streaks all read the bloom's pictures, on every Next
  Gen, Board and AR game. Its numbers and maths are in `src/kit/bloom.js`, one copy for both renderers: change them
  there, never in `hd3d.js` or `hd3d-gpu.js` alone.
- Three things went wrong before and are checked now (`PICK=bloom node scripts/look-compare.cjs save <dir>`, and
  with `--webgpu`): anything over the threshold bloomed with its full colour (a white van in the sun glowed), the
  five levels were added whole (a big bright wall got five times its light back and washed the picture out), and
  the flare read the sharp bloom with no limit and wrapped round the picture's edge (a lamp near the middle drew
  three white copies of itself across the floor). After a change, look at real games too: a lamp near the middle
  of the view, a white thing in the sun, a big glowing thing close to the camera.
- A blur read at a few wide steps draws copies, not a smear. The film's streaks read the bloom six times either side
  at a sixth of `streakLength` apart (about 48 screen pixels on the Fold), far wider than the bloom level's own blur,
  so a thin bright ring (Gravity Grip, 2026-11-23) came out as six fainter rings before and after it. Streaks are now
  smeared once a frame into their own small picture at `STREAK_TAPS` (16) steps, under two of its pixels apart. Any
  new sideways or radial blur: keep its step under the picture's pixel, or blur in passes.
- To find what makes a thing too bright in a running game, switch the sources off one at a time, through the
  view: `__hdView.envI = 0` for the reflections and `__hdView.placeLamps = () => {}` before setting the lamps'
  `intensity` to 0. Set straight on the scene they come back the next frame (the view sets
  `scene.environmentIntensity` and the lamp pool every frame). Gravity Grip's white car backs survived the lamps
  and the headlight going off: they were the studio's ceiling panel, mirrored.

**Shader text kept between starts (`src/kit/texts.js`)**

- three writes a shader's text and decides its slots in one pass. While `generate` writes the WGSL it also registers
  each uniform, picture and vertex list (`getUniformFromNode`, `getAttribute`, `getBufferAttributeFromNode`), and
  the bind groups are made from those. A kept text handed back alone gives a shader with nothing bound: the
  registrations have to be made again, in the same order, on this start's own nodes. `setup` cannot be skipped at
  all (it makes the nodes that hold the live links to this start's materials, lights and pictures), and it is
  about 45% of a build's time.
- Nodes join a build after `setup`. three sets a node up the first time something reaches it, and for many that is
  during `analyze` or `generate` (the node list grew after setup in 177 of Long Shadow's 184 builds). A fingerprint
  taken after setup has to read through to nodes that are not in `builder.nodes` yet, and a build where a node
  that takes a slot appears only while the text is written cannot be replayed (about 1 in 8: they are counted as
  `unfit` and built as before).
- Writing a shader's text leaves marks on the nodes themselves, read later. `TextureNode.generate` sets
  `_samplerComparison` on a shadow picture's node, and the kind of sampler in the bind group (comparing or not) is
  decided from that mark when the group is first drawn; `BufferAttributeNode.generate` sets its `name` and
  `bufferType`. A replay that skipped the first gave every shader that reads a shadow a sampler of the other kind
  than its pipeline's, and the chip refused the draw ("Bind group layout of pipeline layout does not match"). The
  texts and the registrations were all right, so comparing those found nothing. The store now notes every node's own
  fields at the stop, and keeps and puts back whatever plain value differs at the build's end (`left`); a build
  that leaves anything else on a node (another node, a list) is not kept.
- `for (const k in node)` walks the few hundred TSL chaining methods three puts on `Node.prototype` (they are
  enumerable). Reading a node's own fields is `Object.keys(node)`: the other took 20 minutes for one game's builds.
- three's own key for a built shader (`getMaterialCacheKey`, `getDynamicCacheKey`) holds ids handed out in this
  session, so it cannot name anything kept on the phone.
- A function's text is a fair stand-in for a TSL function only inside one build of the app: the fingerprint
  holds the build's code version (`codeVersion` in `vite.config.js`) beside it, and a value a TSL function reads
  from outside itself (a kit setting it closes over) must be told to the store (`TEXTS.also` in `hd3d.js`), or
  two different texts get one fingerprint. `node scripts/texts-check.cjs` is what finds that: run it after adding
  a setting a node's code reads.
- A fingerprint that reads anything of this start alone finds nothing at the next one, and nothing says so: the
  texts are simply written again (count `hits` at a second start, not only `kept` at the first). Found so far on
  nodes: three's debug label of a shadow pass (`InspectorNode.name`, "DirectionalLight Shadow [ ID: 40 ] / Depth",
  the light's id), `ModelNode.object3d` (whichever mesh was drawn last, or none yet), the scene the kit hangs on
  its lights node (`gsScene`), and the order of a node's fields when two things add one each (`gsScene` before
  or after three's `_listeners`): left-out fields are left out of the list of names too. `TEXTS.trace` is called
  through a fingerprint with the running word; two launches' traces side by side name the first field that differs.
- A block of values that many shaders share (the 'render' group: lights, shadows, the camera) is ONE bind group,
  made by whichever shader was built first in this run. `builder.getBindings()` hands every later builder that
  object, with the first shader's names for the members (`nodeUniform85` where this shader's text says
  `nodeUniform83`): comparing a build's slots by it turned a good kept text away once in a few launches. The
  names and the order a shader's own text is written with are in `builder.uniformGroups[name].uniforms`.
  The order itself is by name, then kind, then node id (`sameText` in `gpu.js`), and most of three's light and
  shadow values have no name: which of two lights was met first decides their order in the text, so the order
  of those ids (never the ids) is in the fingerprint (`blockOrder`).
- The ids of the block's unnamed values do NOT come in the same order every launch: three makes a light's shadow
  values (`reference('bias', 'float', shadow)`...) the first time its shadow is drawn and the fog's
  (`reference('color', 'color', fog)`) when a frame first draws with it, and with no frame waiting for a shader
  which comes first goes by how the builds fell. Bunker Breakout's shadow and fog values swapped in about one launch
  in two, every lit shader got another text, and texts-check's launch 3 found kept texts for 55-58% of its builds
  (2026-11-23). A reference value's own uniform now carries what it reads (`gsKey`, set in `sameText`), the block
  is ordered by it before the id, and `blockOrder` orders by the same `byKey`. A new unnamed shared value that a
  kit makes late belongs in the same place: name it, or the order of its id against three's is a coin toss.
- A small game builds its first shaders within a frame or two of the graphics device being made. Its kept texts
  read from IndexedDB only after that came too late, and the check's later starts found a quarter of them
  (Lighthouse Watch 9 of 34). The row is now read while the device is made, and while a sleeping card is looked at.
- The lamps in a clustered grid are a picture the shader reads, and three keys a shader by the other lights alone:
  `_lights`, `clusteredLights` and `_lightSortOrder` on a clustered lights node are left out of the fingerprint (only whether there are
  any). In it, a game that places its lamps by chance (Gravity Grip: 24 or 26) gave every lit shader a new
  fingerprint at each start.
- three's render list for a (scene, camera) keeps the lights node it was made with. Clustered lighting gives a render
  nested in another of the same scene a node of its own, but a camera first drawn outside one (a reflector's camera met
  in a compile or bake) keeps the scene's main node for good: drawn later inside the pass, it refits the main grid and
  reads it with its own picture's pixels, and lamps drop out in squares. The upright mirror (hd-mirror.js) draws its
  picture before the pass for this (v.beforeScene). A picture drawn with the main node needs room in its grid too
  (gridRoom, v.gsGridPx), or the first one makes the cells' lists anew and every lit shader is written again.
- The Classic Console renderer shares three's `WGSLNodeBuilder` (and its prototype, which the store wraps) with
  other settings (forward depth, no `sameText`). The store only takes builders of a renderer it was given
  (`renderer.gsTexts`, which is also that renderer's own facts in the fingerprint).
- A build that throws makes three draw that object with a plain `NodeMaterial` and say "THREE.TSL: Error" once:
  nothing else shows. A kept text turned away after its registrations were made (the slots guard) must not throw:
  the builder is made new in place and three builds it (`finish`, `TEXT_STATS.again`; launch 4 of the check).
- Numbers that pass 31 bits are boxed by Chrome when they are kept in a module's `let`: a hash whose two running
  words lived there made a little garbage at every step. In an `Int32Array(2)` the same fingerprint is about three
  times faster in Chrome, and no faster in Node: time such code in the browser.
- A recipe material WebGPU has drawn keeps its close-up twin in `userData.gsNear`, and the twin points back at it, so
  three's `material.clone()` (which copies userData through JSON) throws "Converting circular structure". Clone with
  userData set aside and copy it after without `gsNear` (wear.js, vehicle-looks.js `ownLook`): it showed when a shared
  prop material was drawn plain first and then worn ('a barrel', then 'a rusty barrel').

- HDR output (`outputType: HalfFloatType`, canvas tone mapping `extended`): the canvas holds sRGB-ENCODED colours, 1
  paper white, and past 1 the curve goes on. A screen's headroom (Android's HDR/SDR ratio, "2x") is in light: 2x the
  light is 1.35 encoded, and 2 encoded is about 5x. The view's highlight boost first took the headroom as an encoded
  number and asked for 5x, clipped to another colour on a 2x screen (`srgbEnc` in hd3d-gpu.js; `PICK=gpu-hdr Q=hdr
  node scripts/look-compare.cjs save <dir> --webgpu` reads the canvas back as half floats and fails past 2x).
- Android shows nothing past white from an app whose window doesn't ask for it (`ActivityInfo.COLOR_MODE_HDR`, Android
  14+; how far past white with `Window.setDesiredHdrHeadroom`, 15+), whatever the canvas holds: screen-rate's `hdr()`
  asks while a view draws HDR frames (screenrate.js `askHdr`), and the view goes past white only as far as the
  screen's HDR/SDR ratio says it can now (`hdrRoom`: 1 before the window is HDR, and in bright sun). Whether the
  web view shows it at all is the QA panel's HDR check on a phone: no test machine can say.
- Android's web view answers `matchMedia('(dynamic-range: high)')` no on an HDR screen (the Fold 8, build 1.0.795):
  yet with the window in HDR mode its extended canvas showed white tiles stepping up to 4x. So on Android gpu.js also
  asks the phone (screenrate.js `nativeHdr`: HDR capable and its HDR/SDR ratio said, Android 14+).
- A browser that has `getConfiguration()` but leaves `toneMapping` out of its answer has no HDR canvas (it clips at
  white): gpu.js `canvasMode` takes that as SDR, so the view's highlights stop at white too.
- A material whose points are placed by a `positionNode` reading its own buffers (the merged props, `props-merge.js`)
  still needs a `normal` attribute on its geometry, even one never read. three asks `geometry.hasAttribute('normal')`
  in two places: `normalLocal` falls back to (0, 1, 0), and `getGeometryRoughness` returns 0, which drops the standard
  material's specular anti-aliasing, so far things shine brighter (1% of the pixels in `detail-test --page merge`).
  The real normal goes in by overriding the material's `setupPosition` and assigning `normalLocal` before three's own
  runs: assigned from inside `positionNode` it is lost, because that node is built in a sub-build of its own.
- three's indirect draws (`geometry.setIndirect`) are not in `renderer.info`: no draw call and no triangle is counted,
  so the view's `HD.info.calls`/`tris` add the merged meshes' own counts (`drawn`: the lists' lengths read back every
  4 frames). A `texture()` node's `.value` can be swapped for a new texture without new shaders (the merged pick's depth
  pyramid when the picture's size changes); a new `texture()` node means every shader that read the old one is built again.
- A WebGPU sprite can keep an entire departed card alive through the centre uniform in a cached shader.
  Three r187's `ReferenceBaseNode` keeps the last object in `.reference` even when `.object` is null.
  Drop unused shader states for that scene. For a shared shader clear only that last dynamic sprite.
  `node scripts/kit-test.mjs scene-release` covers shared draws and cancelled retirement. Run
  `CHANNEL=chrome node scripts/scene-memory.cjs --short --webgpu --handles --laps=3` against a bundled build.
- Anything that walks a scene's `gs.props` sets (occlusion `occlude.js`, `hd3d.js` autoCopies, the shadow cache's hash)
  must follow a merged mesh's `userData.gsMergedSets` to the sets in it: the mesh itself has `gsMoved` and no bounds,
  which reads as "moved, everywhere" (no culling, every shadow tile drawn each frame), and the sets' own twins are hidden.
- Two node materials whose nodes have the same shapes share one built shader, and with it the first one's storage-buffer
  bindings: three keys a render object's built state by the material's node shapes, not by which buffers the nodes read. Two
  merged pools (`props-merge.js`) each with buffers of its own drew the first pool's copies twice and their own never (their
  shadows, drawn with another material, were right). Each pool's material gets a `customProgramCacheKey` of its own; the cost
  is that a new pool, or a pool whose buffers grow, is a new shader (hidden while it builds: nowait), so pools are made with room.
- `material.clone()` copies `userData` through JSON: on a material the view has dressed (its looks keep their state there)
  that was 25 ms a clone on the open city's night drive. Clone with `userData` set aside when the copy does not need it.
- A node kept in a material's `userData` does not survive `material.clone()`: three's `Material.copy` copies userData
  through JSON, so the clone holds a plain object where the node was, and a shader that reads it writes
  `[object Object]` into its WGSL (the pipeline is refused and the thing is not drawn). Ground paint's `gsGroove` did
  this to the second `City` made on a view (its road is a clone of the shared asphalt, painted by the first city):
  read such keys only when `.isNode` (hd3d-gpu.js `gpuWet`), or set them again on the clone.
- The effects chain is built once for its key (`hd3d-gpu.js` render's `xKey`), and its traced passes read the tracer's
  buffers and shaders. A tracer made again (a switch that changes what its hit shader reads, like `HD.manyLamps`) starts
  at the same `gen`, so a key of `gen` alone kept the old tracer's passes: the key carries the tracer's own `id` too.
- A storage buffer read in a fragment shader counts against `maxStorageBuffersInFragmentStage`, which can be lower than
  the per-stage limit (four on some chips). The traced copy already reads four; the lamp list is a fifth, so it is made
  only where the chip allows five (`Tracer.lampsFit`), and hits fall back to the 8 nearest lamps elsewhere.
- A march through a 3D picture that picks its level with a chain of `If`s, each holding its own `texture3D(...).sample()`,
  inside a `Loop` (the distance field's bounce rays, `field-gpu.js`) is a shader SwiftShader (the test machine's chip) never
  finishes compiling: memory climbed 70 MB a second until the machine's 16 GB ran out, with only 6 steps, while the WGSL was
  only 39 KB with one 3D picture bound. Pick the level with `select`s and read once, and read what a hit needs (its colour,
  its slope) once after the loop, not in a branch inside it. A real chip pays for the branches too.

**Skinning on the CPU** (a skinned mesh's points where the chip draws them, to measure against: `human.js` `pocketSurface`)

- **A rig sets its bones' turns and leaves their matrices for the draw.** Read in the rig's own step, a leg's `matrixWorld`
  was last frame's (or the rest pose's): the jeans measured where they had been, and a hand fitted to them lay on the
  cloth. Call `updateWorldMatrix(true, true)` on the root bone first.
- **A packed `skinWeight` (8-bit, `normalized`) holds whole numbers.** Read straight from `.array` they are 0..255, and a
  point's four weights must be divided by their sum (or by 255) before blending the bones' matrices: unscaled, every
  point flew off 255 times too far. The same for packed positions and normals (`normalized` 16-bit). `human.js` `raw()`
  gives the multiplier with the array.
## Real surface detail on pieces built apart

`land.rocks()` makes its rock in pieces, and each piece's relief is built on its own (`relief-build.js` `lockBorder`).
Each of these left a crack along a piece's edge where the sky showed through:

- An open edge cut because a triangle next to it needed more detail. The next piece never cut it, so the two met in a T.
  A piece's open edges are cut only by what the edge itself wants.
- One place pushed by a different sum in each piece: plain along the normal where the piece had one point there,
  least squares (which comes out 3% shorter) where it had three. A piece always uses the least-squares sum.
- Places snapped to a 16-bit grid of each piece's own (`gridPlaces`). Pieces keep their places as floats.
- The flat piece put on top as the coarsest level. Drawn beside a neighbour still in relief, it met it with a crack
  as deep as the relief. A piece's own coarsest clusters, with their open edges kept (`keep`), are its coarsest level.

`scripts/kit-tests/relief.mjs` builds a rock in two halves and counts the edges with nothing on the other side.

Relief made by itself (`HD.autoRelief`) reaches every mesh whose material was made to be deep (a recipe, or `pbr` with
`depth`), test pages too:

- It once reached every material with a height picture, a game's own `surface()` too, and broke games built round
  their flat surfaces (2026-11-23, seen on the Fold): Door Committee's floor tiles sank up to 3 cm, through the dark
  plane the game keeps 2 cm under the floor, and showed it as black shards; Gravity Grip's tunnel (`side: BackSide`,
  seen from inside) and Canyon Ace's canyon (`DoubleSide`) were pushed towards the eye, over the lanes, gates and
  shadows on them. "In" is behind a material's front: a material seen from its back never gets relief, and one seen
  from both sides never gets it by itself. A `surface()` with no depth shades with its height picture and stays flat.
  It showed only now and then because relief draws only on high and medium and lands seconds into a round; on a
  small test page it comes out coarse enough to hide it (`HD.reliefPx = .6` and `HD.force = 2` show it).

- A page that compares two looks of a brick or plank material gets a relief landing between its two pictures, and
  they differ by that. Such a page lets it come in first (`scripts/close-up/`), or turns `HD.autoRelief` off when it
  measures something else (the upscaler and GSSR training pages, the engine tour).
- While a relief's shader builds, the relief waits on the hold list (`v.held`) and its mesh draws in its place
  (`detailShow`). A check for things waiting hidden counts what nothing stands in for, not `HD.info.held`.
- A recipe with depth is drawn by the parallax twin (`gsGpu = 'pom'`), which has no close-up look. Its relief drops
  the parallax (`reliefMaterial`) and takes the recipe twin, which has.
- A crest's small flat pieces (`gen-change.js` `flat`, brushed metal) got a relief of their own from the metal's height
  picture and broke into shards a few millimetres across. Materials too small for relief say `userData.noRelief`.

## Depth is reversed on WebGPU

The Next Gen WebGPU renderer keeps depth as a 32-bit float, 1 at the near plane and 0 at the far one (`REVERSED` in
`gpu.js`). WebGL and the Classic Console renderer are forward.

- A shader that reads a depth picture uses `fwdDepth(d)` or `noDepth(d)` from `src/kit/depth-gpu.js`. Never test
  `d >= 1` for sky, never put raw depth in a formula. `viewZToPerspectiveDepth` does not adapt by itself.
- A shader that writes depth: far is 0, and "deeper" subtracts. A hand-made compare against a shadow map flips.
- CPU code turning a distance into a depth, or back, uses `forwardProjection(camera, out)` (`occlusion.js`) and
  that matrix's inverse, never `camera.projectionMatrixInverse` with forward depths.
- Anything that saves and restores a camera's projection round a draw undoes three's own changes for the frame.
  Set the coordinate system and depth direction before the frame (`projectionMatrix.elements[14] > 0` means reversed).
- The "same" limits of the look compare can hide a depth fault. Save the scenes with `Q=depth=forward`, check
  without it, and read the numbers.

## What is sent to the chip each frame

- On a floating-origin frame, `originOn` moves the scene's matrices, including the camera. Keep each
  position in a single coordinate system until its point of use. A merged prop's matrix already includes
  the shift, so its carrier stays at identity. The relief rings use world metres. Add `ORIGIN` back to
  positions read from the drawing matrices for normal maps, the ground underneath and lamp placement.
  Crossing stripes sit 2 mm above the lane lines so rounding cannot change which colour covers the other.
- A close face can still shake several hundred metres from the drawing centre. On shifted frames
  `pose-origin.js` subtracts the person's position from the fine bones in double precision and compensates
  in the inverse bind matrix. The texture and WebGPU compute paths then use the same small numbers.
  CPU picking keeps the original bone transforms. On WebGPU the face and hair materials also combine
  the model and view matrices before uploading them. Keep both steps when changing the skin path.

- A crowd keeps a wider list for shadow casters and other cameras. `crowd.info` counts that
  list. Its own camera can draw just the visible members at the front of it. Keep the extra
  half render pixel for projection jitter and check the camera again at draw time. A different
  camera, a wider lens or a move since `update()` needs the full list. Use
  `node scripts/scene-probe.cjs --seed 1 --q "scene=square&mode=on&size=.1&tier=2&w=240&h=320&frames=45&seconds=1.5&draws"`
  and compare `passes` with `mode=off`. Match the frame count and path. For a still comparison
  add `&set=grain:0,upscale:false` and `--shots <dir>,0,0.5,1,1.5` in both runs.
- A write to a dynamic attribute must raise its version (`needsUpdate`), or it is never sent (`sendChanged` in
  `gpu.js` sends only what changed).
- A light coming or going on WebGL rebuilds every lit program. Pool lights and rest them (`LampPool.rest()`), do
  not add and remove them.
- "Send the whole list while a full send may still be on its way" must not put itself off again each frame. The ray
  tracer's tree over its blocks did (`tlas()` moved its own "sent whole at" mark on every frame it ran), so in any
  scene where something moved every frame, the whole node list (8 to 12 MB in a city) went to the chip every frame for
  good, until 2026-12-01. Mark parts of a list (`addUpdateRange`) and count what goes: `node scripts/studio.mjs trace`
  does it for the ray tracer the way three sends it.
- hd3d.js `autoLod` swaps a mesh's geometry for a simpler level at the start of a frame and puts it back at its end, so a count
  of triangles taken after `render()` (`triSizes`, `geometry.index.count`) sees level 0 and says the levels did nothing. Count
  during the draw: `onAfterRender` on the mesh, or `scene.onAfterRender`. gs.props copies are not autoLod's: their levels go
  by distance (`props.kind(..., { lod })`).
- Count before and after: `node scripts/gpu-calls.cjs --q "scene=street&size=1&frames=60&seconds=1&tier=2" --uploads --uniforms`.
  Its default flies 30 s in 40 frames, which makes everything change every frame: pass `seconds=1&frames=60`.

## The chip's times on a phone

- **A phone clocks its graphics chip down until the work fills the time it is given.** The chip's own times
  (WebGPU timestamps: `HD.info.gpuMs`) are true at the clock they were read at, and that clock
  follows the load: on the Fold 8 the same forest frame took the chip 6.6 ms drawn 120 times a second, 12.6 ms
  at 60 and 20.8 ms at 30 (2026-11-22). So a time read while the chip had little to do says how low its clock
  was, not whether more work would fit. Never decide "this would come late" or "this does not fit" from them
  unless the chip was kept busy when they were read.
- **A rule that takes work away on a slow reading keeps the reading slow.** Frame generation (removed 2026-11-22)
  dropped a made frame when the times said it would be late; with the frames dropped the chip idled, its clock
  sank, the times stretched further, and nearly every made frame was dropped from then on. Decide by what the chip
  has finished (`queue.onSubmittedWorkDone`), which is a fact at any clock.
- **A cost per thing, worked out as a total over a count, goes wrong when the count falls and the shared work
  does not.** A made frame's time was all of frame generation's chip time over the frames made; once most were
  dropped, the work done once a pair was divided among the few left (11.4 ms read for frames that take 5).
  Take such a figure only from a spell where the count is whole.
- **Work that must be on screen by a refresh needs nothing ahead of it on the chip.** The chip takes what it is
  sent in order (one queue), so a picture sent behind a frame's work is ready only when that work is done,
  however cheap the picture. Send first what is due first. "Before the frame" means before all of it: the view
  sends its skinning, shadow maps and sky to the chip ahead of the scene's pass (`sendEarly('before the scene')`),
  so a picture made at the scene's pass still stands behind those.
- **A check that passes more often once the thing it guards is healthy can still fail it.** Frame generation's
  last repair gave each real frame two refreshes on the chip and kept a rule that called the chip "behind" after
  one refresh (16.7 ms): the rule fired on more than half of healthy frames, and each drop let the chip clock
  down further (the Fold 8, 2026-11-22: 41 pictures a second where the old order gave 56). When a design changes
  how long work is meant to take, change every limit that was set by the old length.
- **Uncapped, a chip that can't keep up makes freezes that a locked game would not have.** The phone tour flies at
  every refresh the screen gives. Where the chip's frame is longer than a refresh, frames wait in line for it, and
  every so often one comes out after three or four of the chip's frames: on Rob's Fold 8 (2026-11-23) the longest
  frame of every hall run was about four times that run's chip time (33 ms at 8.6, 100 ms at 25), and all 59
  "freezes" of the ray traced run had the code done in 5 ms. Read such freezes first as "the chip is behind", not as a
  stall of their own, and time what games do: the ray tracing tour's runs `at 60` are drawn on a game's beat.

## GSSR's history

- **A history that has just started again is worth less than a settled one.** GSSR's blend trusted it fully from its first frame, so after a cut the soft first frame (the small picture alone) outweighed each new frame four or five to one and showed for 16 frames and more. Count the frames since the start (the cut check's pixel does: w) and let a young history count as part uncovered (`S2_YOUNG`).

- **The app starts WebGPU on the first Play of a 3D game** (`main.js` `GPU_AT_PLAY`, `gpu.js` `gpuWait`), not as the 3D
  parts load. Anything else that draws 3D in the app (the phone test tour's engine test scenes) calls `gpuWait()`
  itself first: until 2026-11-22 the tour did not, so a tour opened before any 3D game drew everything with WebGL and
  reported no chip times (Rob's Fold, GSSR's runs).
- **The first frame after a cut has no history.** The upscale pass's own five small pixels round each screen pixel
  drew it blocky along every edge (Rob saw it on the cut check's pictures). It is drawn with Catmull-Rom from the
  small picture instead (`sgsr2.js` FIRST, `hd3d-gpu.js` `firstFrame`); a new way of starting again must keep it.

- **What starts the history again is one key in `SgsrFrame.begin`** (`sgsr2.js`): the final picture's size, another
  view, a long pause, `v.cut()`. The 3D's own size was in that key until 2026-11-22, so every quality step and every
  change of the picture's own detail (`detail-size.js`, in tenths) threw the gathered picture away: a still picture went
  from .67 to 1.14 of 255 from the true one for the frames after. Anything new that resizes the 3D must stay out of it.
- **A resized picture that is read before it is drawn is zero.** After a size step GSSR's small pictures (motion,
  brightness history) are new: the ones drawn this frame are fine, the brightness history reads zero for one frame
  and the flicker hold's "was it ever lit" guard covers it. A new pass that reads last frame's small picture needs
  the same guard.
- **A pass of one pixel runs on one thread.** The cut check was a single pixel that went through its 2,304 points in a
  loop, seven reads each, one after another: 2.0 ms of the Fold's chip a frame (Rob's GSSR tour, 2026-11-23), as much
  as GSSR's whole blend, while the software renderer here showed nothing. Give each point a pixel of its own and add
  them up in small steps (48 x 48, then 6 x 6 each adding 8 x 8, then the one pixel adding 36). A loop of more than a
  few dozen reads in a pass of very few pixels is the same trap.
- **One answer for the whole frame is read in the vertex stage.** The cut check's one pixel is read where a pass's
  three corners are worked out and handed on flat (`TSL.varying`, `flat varying` on WebGL), not once a pixel. On
  WebGL a `#define reset max(resetU, vCut)` after the uniform's own line keeps the shader's text as it was.
- **A check that can fire every frame needs a budget.** A picture that changes everywhere each frame (a strobe)
  would restart the history each frame and never gather anything. The cut check keeps what it has spent beside its
  answer, in the same pixel, so no read back to the code is needed (`CUT_SPEND`).
- **Set a per-frame line at 30 frames a second, not 60.** A game at 30 changes twice as much from one frame to the next:
  the cut check's line was first set from flights at 60 steps a second (an explosion read .33, the coast .17 at most),
  and at 30 the same flights read .40 to .43 and the line at .4 called cuts on them. `scripts/detail-test/cuts.html`
  flies at 30 for that reason.
- **A brightness spread is no cut detector for a game.** Frame generation's first test (the two frames' brightness
  histograms far apart) fired on a flight through the forest's firs and on any fade: one flat area moving a bin moves
  the whole spread. Compare the history with the new frame where the motion says it came from instead.

## WebGL

- An `InstancedMesh2` writes `instanceIndex` into its geometry, sometimes only on its first draw. Two
  districts can share the same parked car shape and still need different visibility lists. `Copies` in
  `props.js` makes each set and level its own attribute table when WebGL first needs it. Only that table
  and its visibility buffer belong to the set. The static points and triangles can still be in use elsewhere.
  Run `node scripts/detail-test.cjs --page traffic` for a pixel comparison with two districts, then
  one district after its neighbour has gone. Add `--webgpu` for the driving and parked body buffers on WebGPU.

- Console cards share a renderer and some games keep a view between cards. Restore pass settings
  in `finally`, including the camera mask and shadow updates. On the last card's release, dispose
  both shadow targets and clear their references so three can allocate them again. Leave shared
  `G`, `toon()` and `flat()` objects alone. Run `node scripts/kit-test.mjs toon3d-release`.
- A second picture that shares the scene's depth (GSSR's see-through mask, `sgsr2.js` `SeePass`): give the new
  target the scene target's own `depthTexture` (three r187 lets two targets share one). Three things then go wrong
  quietly. A scene with a coloured `background` clears the depth before it draws: set `scene.background = null` for
  that draw. A target with MSAA cannot be drawn into again once three has resolved it (the samples are thrown
  away), so drawing "a little more" into the scene's own target shows nothing at high and ultra. And things picked
  by a layer need the lights on that layer too, or each material compiles a second program for a scene with no lights.
- Shadow map compares on the software renderer land on a 1/16 texel grid: a check that sees "blocks of four" may be
  seeing the renderer, not a shadow fault.
- three keeps a material's program until the lights change, not when `renderer.shadowMap.enabled` changes. A warm-up
  that compiles each material with shadows on and off (a tier change flips them) leaves the LAST one as the program
  it draws with, so the frame's own setting must be compiled last (`WARM_SH` in `hd3d.js`). Done the wrong way round,
  every material baked into `v.bounce()` or `v.room()` drew with no sun shadows at all (2026-11-23: the sun shone
  through the walls of a room). Look at `renderer.properties.get(material).currentProgram.cacheKey` for `shadowMapEnabled`.
- A WebGPU shader reads at most 16 pictures on many chips (SwiftShader too), and a lit material reads one for each light
  probe grid in the scene besides its own maps, shadows and sky. Over the limit the pipeline fails to build ("Invalid
  PipelineLayout") and the whole frame can come out black. Seen 2026-11-23: traced bounce's grid with `v.bounce()`'s
  (now hidden while the traced one runs), and a clear coat roughness picture added to a recipe's wood. Count before adding one.
- A normal of nothing (a point on a lathe's axis) became NaN in the traced copy (`Math.hypot(...) || 1` lets NaN through),
  and one bounce ray meeting it turned the whole grid, and so the frame, to NaN. `trace-build.js` leaves such normals at zero.
- Transmission (`pbr` `glass`) samples a picture of the solid things only: other glass, liquids and smoke behind it
  are missing, so a wine glass showed the wall through its own wine. Small glassware and panes take `glass: { thin: true }`.

## Pictures with see-through parts, and what is drawn into the shade pass

- A canvas keeps no colour where it is see-through (premultiplied: a transparent texel is black). The small copies the
  chip makes of the picture for far off average that black into the edges, so a cut-out leaf darkened toward its rim and
  a whole tree went darker the further off it stood. Carry the colour out past the outline before it is a texture
  (`solidPicture()` in `src/kit/models/solid-cards.js`, ring by ring), with alpha kept or made whole.
- The WebGL screen-space shade (AO) draws its own depth with plain materials, without the looks' vertex sway. Anything
  that sways in its vertex shader and is not a cut-out (cut-outs are left out by `seeThrough3d`) gets dark patches that
  crawl over it as it moves: mark it `userData.noAO` (solid leaves do).
- `userData` is copied as JSON by `clone()` and `toJSON()`: never keep a geometry, a texture or anything big there.
  Keep it in a `WeakMap` keyed by the object (`solidFrom()`).

## GSSR and see-through things

- A floor on the new frame's weight is a floor on jaggies: the upscaler's whole gain is the frames it has gathered,
  and a pixel made nine tenths of the newest small frame is a stretched small frame. The see-through mask did that
  to everything behind glass, water and smoke until 2026-11-22 (docs/nextgen-3d.md). Switch the hold off there and
  let it gather; floor only what is somewhere new every frame (rain) or has just arrived.
- A mask read between its pixels halves thin things: a streak one small pixel wide reads .5 at most of the screen's
  pixels round it, so "whole" cannot be a threshold on the cover in the upscale step (rain faded on the first try).
  The convert step carries whole things apart from part cover in the one number (cover halved, whole = 1). Do not
  widen whole things there to make up for it: a pixel's ring round every streak taken from the new frame made the
  whole rain run 7% worse. The arrival rule already covers the ring, for the one frame the streak comes.
- "Has a see-through thing just arrived" is read from the settled count: nothing settles behind one (the count is cut
  to 1 - cover's weight at most), so a history more settled than that is of the place without it. A plain threshold
  on the count fired every frame behind thin smoke, where the count rests in the middle.
- The learned blend (no longer used by games, `HD.gssrNet` false) is later than the hand-written one wherever a
  pixel starts again with nothing announcing it: under a moving light, and where a see-through thing has just left (`pane-moves` with `--shots`: split the `.moving`
  mask down the middle and score each half). That strip scores the same on main, so look there before blaming a
  change to the mask.
- `scripts/upscale-compare.cjs` with no `--warm` scores a history 30 frames old: nothing has settled, and a rule that
  reads the settled count (the hold, the arrival frame) shows no effect. The WebGL part of the PR check runs `--warm 80`.

## Shadows kept from frame to frame

- A light that moves or turns by any amount has its kept shadows drawn again: `shadowLights` (`hd3d.js`) knows a light
  by where it is, and a sun's tiles carry over only while it points the same way. Code that places a light every
  frame must leave it alone when nothing changed: `target + direction * distance` worked out again lands a last bit
  off about one time in two (`Sky.apply()` checks before it writes).
- A sun turned a little every frame is turned through `sun().aim()`, which steps (`HD.sunStep`). Setting its
  `position` yourself every frame draws every shadow again every frame.
- A bright line along a joint (wall to ceiling, wall to wall, a sill) where the sun can't reach is the shadow's depth
  bias, not the bounce light: every surface within the bias of the back of what shades it is lit. Look with the bounce
  off first (the photoreal room with `no=bounce,room,live,rt`). The sun's bias was a flat 4.8 cm until 11-23; it is
  now a few millimetres and a quarter texel (`BIAS_M`, `followBias` in hd3d.js). Screen-space contact shadows don't
  catch it: their slack is bigger than the band.
  A one-pixel lit line stayed along those joints after that (on WebGPU too, mostly hidden by its contact shadows), at
  any bias and with no blur: three draws a caster's far side into the map, so at a joint the wall is tested against the
  very surface it touches (a ceiling's underside, seen by a low sun almost edge on), and a texel's slope of depth is
  enough to light it. Casters now draw both sides (`solidShadow` in hd3d.js, `HD.solidShadows`), so the shadow at a
  joint starts the thing's whole thickness away; the normal offset keeps a lit surface from shading itself. A full redraw
  of a map then fills 1.4 to 2 times as much (SwiftShader, 1,500 boxes: 480 to 710 ms before, 970 after, raster bound); kept
  copies and tiles mean few full redraws. Seeing the line, look at what the map holds before the numbers.
- three's shadow pass gives a caster's shadow shader the material's whole colour (`_getShadowNodes`: `colorNode =
  map.a * colorNode.a`) whenever it has a map or a colour node, for an alpha that only alphaTest, alphaHash or a mask
  node uses. The kit's shadow maps keep depth only, so every look became its own shadow shader reading 5 to 14
  pictures for nothing (Solis Bay: 31 shadow shaders). `plainShadows` (`hd3d-gpu.js`) gives every caster that cuts no
  holes no colour there (Solis Bay: 10). A look that throws pixels away itself (`Discard()` in its colour code, a car's
  holed pane) sets `m.gsShadowHoles = true`, or its shadow comes out whole; `HD.shadowLook = true` brings three's own back, to compare.

## The everyday things' mesher

`sculpt-arrays.js` measures the field only near the surface and must give the same mesh, to the last bit, as measuring every
point with every shape (`npm run kit-test sculpt-arrays` compares the two, and its surface nets with the isosurface library's).

- **A far block holds a bound, not the field.** Only its sign is read, and only because no cell the surface crosses touches it:
  the bound covers the block and one cell round it. A bound for a smaller reach leaves cells with a wrong corner.
- **A puff is not a distance.** Its rim rises steeply (`t` grows as the square root of how far in), so `d ± R` is no bound for
  it; `range()` gives it a curve below and above with their own slope. A new kind of shape needs its own `range()`.
- **Melting keeps order, so bounds melt like values.** `smin`/`smax` grow with both inputs: least with least, most with most
  (a cut takes the other one). Skipping a shape that `measure()` would skip changes nothing, so a block's own list
  may leave out only what is skipped at every point within three cells of it (the normals measure half a cell off a point).
- **A copy of surface nets keeps its sums.** Same order, same doubles; a different rounding moves every point a little.

## Thinning a mesh (meshopt)

- **A mesh split at every seam stops thinning early.** A dressed figure's garments are 40 to 70 pieces with their points split
  wherever the colour or the normal changes, so `simplify` (even with error 1 and no `LockBorder`) stalls at 700 to 1,200
  triangles: every split point is an edge it may only slide along. `['Permissive']` lets edges slide over seams and
  `simplifySloppy` merges points on a grid; both go far lower, and both move the surface more, so hold them to an error
  you mean (`crowd.js` draws each such level only for a member short enough that it moved under half a pixel).
- **`simplify` with error 1 is unbounded.** It returns its target count whatever it costs; read the error it gives back
  (relative to `getScale(positions)`) before trusting a level at a distance.

## Rapier physics

- Ball (spherical) joints get limits and motors through the raw API (`joint.rawSet.jointSetLimits`,
  `jointConfigureMotorVelocity`: see `ragdoll.js`). Limits wrap near pi. Use velocity motors, never a factor of 0.
- Thin capsules have almost no inertia about their length, so a bent limb swings past its limits: add some
  (`setAdditionalMassProperties`). A motor's factor scales with what the joint carries (a shoulder needs about 10 times an elbow's).
- A `World3D.mover` drags a ragdoll back to itself: set `mover.mesh = null` first.
- The floor is a half space. Queries see nothing until the world has stepped once.
- The character controller's `normal1` points out of the obstacle.

## The sculptor's WebAssembly

`src/kit/models/sculpt-core.c` measures field.js's shapes (people, clothes, sculpts) and must give the same mesh as the JavaScript to the
last bit: saved sculpts, the picture checks and the whole-face sheets all lean on that. `npm run kit-test sculpt-core` compares the two.

- **Build it after changing it:** `node scripts/build-wasm.mjs` (needs clang and lld; both are in the cloud image) writes
  `sculpt-core-wasm.js`. The kit test fails while the built file names an older hash of the C.
- **The same sums, not near ones.** No fast-math and no FMA. `Math.max`/`min` are WebAssembly's own max/min (NaN and -0 as JavaScript
  has them). Use [sculpt-math.js](../src/kit/models/sculpt-math.js) for the JavaScript twins of the C angles and lengths.
  Native `Math.atan2` differed in 31 of 300,000 seeded cases on one Mac. The test reports host drift separately and
  requires exact agreement on every sculptor result. Bump `SCULPT_MATH` when the answers change. The release build
  also hashes the file. `| 0` is ToInt32 (modulo 2^32), `a || 1` is also 1 for NaN, and a grid field.js keeps in a
  Float32Array is 32-bit in C too.
- **Memory from `alloc()` is not cleared.** Write every element of what you hand back. A press left unwritten where a shape has no lumps
  read the last person's numbers: the first person came out right, the second one wrong.
- **One call into WebAssembly per point is slower than the JavaScript** (Node 22: lumps 70 ns a call against 35 in JavaScript). Hand it
  whole grids and lists of points (`grid`, `nets`, `own`, `normals`, `mfield`); a shape's own measure a point at a time stays JavaScript.
- **Take a view of the memory after every `alloc()`, not before.** `X.alloc()` can grow the memory, and growing it detaches the old
  `X.memory.buffer`: `new Float32Array(X.memory.buffer, X.alloc(n))` reads the buffer first and throws "Cannot perform Construct on a
  detached ArrayBuffer" (only once the memory is big enough to grow: Node's runs passed, the browser's workers failed and sculpted on the
  main thread instead, a 600 ms frame).
- **A creature's grid can be measured in parts** (`field.js gridPartOf`, a run of layers of blocks each, in the job workers) and put
  together for the rest of the sculpt (`mesh({ grid })`): the same piece to the bit, which the kit test checks for 2, 3 and 7 parts. The
  thinning after it (meshopt) is a third to a half of a sculpt and can't be split without changing the mesh.
- **A `field` shape is called back into JavaScript**, slowly. The hot ones (a head's hair, the neck going into a top) have a kind of their
  own in C with the same sums, given by the shape's `core`: change the JavaScript and the C together (the kit test catches one without the other).

## What is kept between launches

- [The shared disk budget](loading-groups.md#persistent-cache-budget) applies only to the five
  rebuildable caches listed there. A worker transferring arrays must put them into IndexedDB
  before handing over their buffers. A later transaction failure means rebuilding on the next
  launch. Retrying with the detached arrays would save an unusable record.
- **A hash of a function's text is the minifier's in a build.** `String(fn)` of the same function differs between
  two builds that changed only another file of the same chunk (names inside it are handed out chunk-wide). The
  version number of people's and creatures' kept pieces was such a hash, so every app update had every person
  sculpted again. A version for something kept on the phone comes from the build, as a hash of the source files
  (`sculptVersions` in `vite.config.js`): check it by building twice with a line added to an unrelated file.
- **A material recipe painted differently needs `v` one more** (`recipes.js`): its pictures are kept by a key of its
  name and look, so without it phones keep drawing the old wood from last launch's saved pictures.
- **A kept thing is found again only when its key is the same at the next launch.** Anything that stands a little
  differently each time a level is made must stay out of the key: a pack or a rifle on a soldier's bone was hashed
  into the baked light as scenery (each breathes in his own time), no tile's hash ever came back, and Long Shadow
  traced its whole level on every start. What a skeleton carries is out of the bake now (`inBake` in
  `bake-light.js`). `node scripts/second-start.cjs` plays a game twice on one profile and says what the second
  launch made again: run it after touching a key, a version or what goes into a bake.
- **Kept by size, not by count.** Twenty pieces of people can be 17 MB or 38 MB: a count that suits one game is
  filled by the next, and each play of one throws out part of the other (`outOf` in `models/human.js`).
- **Finish a failed graphics start.** When `prepareGPU()` cleared its promise on failure, every resumed
  `bootGame()` retried the same device and the card stayed on Graphics. Keep the settled WebGL choice.
  A worker can also go silent with a job in flight. Time dispatched work only, and return its memory budget
  before the local fallback. Let the other workers drain the queue, or one timeout can force every
  queued texture onto the main thread at once. Run `node scripts/kit-test.mjs startup-fallback`.
- **An IndexedDB read can finish while the image decoder never does.** Limit the whole batch of cached
  material decodes. A recipe can repaint a missing layer, and a late bitmap must be closed if its card has
  already repainted or the cache has been trimmed. Run `node scripts/kit-test.mjs bake-restore`.
- **What the loading screen waits for goes first in the workers' line.** A big game asks for 70 sounds and 50
  textures in the same pass; in one line, first come first served, the textures waited behind the sounds while
  "Loading…" waited for the textures (`LOW` in `jobs.js`: sounds wait, and never take the last worker).
- **Worker times read in a headless browser are not a phone's.** With no graphics chip the page draws in software
  on the same cores: Solis Bay's 70 sounds, 2.5 s of rendering in all on their own, read as over 100 s of worker time there, and `readPixels`, `drawImage` and
  `getProgramInfoLog` fill a CPU profile. Before deciding what to keep, time the work on its own in Node, and
  trust counts (how many made, how many read) and the main thread's own time in the engine's files.
- **A game that asks for its phone save in make() is made twice.** The read (30 ms) stopped the pass (StillLoading) and the
  app made the game again from the top: Solis Bay's second pass was 7.5 to 8 s on the build machine. `localSavesFor` now
  reads as the card is made (`src/saves.js`). Anything a make() waits for that can be known before it runs is asked for early.
- **A picture kept as lossy WebP comes back different.** `toBlob('image/webp', .92)` changed 78% of a baked texture's
  bytes (by up to 157 of 255), so every launch after the first drew a slightly different texture and every key hashed
  from its pixels (relief, `relief.js`) missed. Chromium's quality 1 is lossless: kept pictures are saved at 1
  (`models/cache.js`, `FORMAT`; older entries are thrown out by it).
- **A store's cap is for every game, not one.** The detail store's 64 MB was filled by Solis Bay alone (a brick
  wall's relief is 11 MB), so each start built again what the last one threw out. Measure a big game's own total
  before setting a cap (`second-start.cjs` lists what is kept).
- **Kept, not made again, at the first Play.** Sounds (`sound-store.js`, in the worker), far trees' pictures
  (`impostor-store.js`) and everyone's shared pictures of people (`paintShared`) were made each launch. Anything
  made the same way every time from code is kept by a key of the build's version (`vite.config.js`
  `sculptVersions`) and what it was made from.

- **Nothing kept is read in, or written down, in the middle of a swipe.** The shaders' notes and texts are a few
  megabytes of JSON a game: turned into text or back on the main thread when a card was left or reached (`releasePipes`,
  `peekTexts` in `setActive`), they held the frames the swipe was moving in. They are read and written in a still
  moment of the feed (`PIPES.quiet`, `TEXTS.quiet`), and at once only when the app is being put away.
- **A resting card does not make the graphics device or the first Play's reads.** Made on a still feed, they still run
  for a moment the next swipe cannot stop (the device's first-time setup on the graphics process; the saved bakes'
  pictures decoded into memory). They are left to Play until they are made this session (`gpuPending`, main.js `restOn`).
  A late frame of the feed on a phone is kept with what was noted just before it (`src/hitches.js`,
  `src/kit/hitchnotes.js`: call `hitchNote(what)` around anything big that can start while the feed is in use).
- **"In a still moment" never comes while a round is played.** `calm()` is false while a finger is on the screen, so a
  job left by `setActive` for the feed's next still moment (`whenCalm`) waits for the whole round. A Console card's
  round has no loading screen (`startGame` begins it directly, not through `getReady`), so when Play came less than
  `QUIET` plus the queued still-moment jobs after the card was reached, its shader notes were never opened
  (`primePipes`): nothing was made ahead, and what the round made was noted for no one, nor its shader texts kept for it
  (`openTexts`). On GitHub that was one launch in three of the `shader-replay` check ("noted 1", then "read back 0,
  made ahead 0 of 0"). Play opens them now (`startGame`), and `__gs.pipes.stats().unwatched` counts pipelines first made
  in a round whose notes were not open: the check fails on it and presses Play and taps at once. Anything a round needs
  from the feed's quiet jobs is started by Play itself.

## Native AR

- **ARCore and ARKit send a pose while not tracking, and it means nothing** (often where the session began; ARKit's
  `.notAvailable` is the identity). Take a pose only with tracking `TRACKING` (or ARKit's `LIMITED`) and keep the last
  good one: drawn from them, the 3D jumped half a radian and back many times a second while the phone found its
  bearings (Rob's "flicker" on the floor search, 2026-11-22). `scripts/ar-floor.cjs` "tracking drops out for
  moments" holds it; the pretend phone sends `lostPose` while not tracking, as a real one does.
- **Game space fixed to the phone's own map slides against the room** when the phone corrects that map. The kit
  anchors the play area (`world` anchor) and undoes corrections with `mapFix`; a new thing that maps session space
  to game space must go through `n.M` (which carries the correction), never `yaw0`, `x0`, `z0` alone.
- **The 3D reaches the screen a frame or two after the camera picture it was drawn for** (the pose goes through the
  bridge, a page frame and the browser's compositor; the camera picture is drawn natively at once). On Android the
  plugin keeps a ring of camera textures (`Session.setCameraTextureNames`, `Frame.getCameraTextureName`) and shows
  the one the game says it drew for. A texture of the ring is written again six pictures later: never look further
  back than that.
- **`GLSurfaceView` shows whatever the frame drew**: a frame where `Session.update()` throws (pausing, resuming) left
  a black frame on screen. Draw the last camera texture again instead.
- **The first surface mapped is often not the floor.** A table with papers on it maps long before plain boards,
  and a floor taken from a mapped surface stopped the feature points at once, so nothing could prove it wrong.
  The finder now lets a layer of points well under it take over, and Android's depth picture adds its spots
  (`depthPoints` in ar-room.js). A fixed few seconds more of points is not enough: the player is often looking at
  the game, not the floor, then, and the table stuck for that round and (kept) the next. They go on until the
  floor is settled (`FloorFinder.settled`). `scripts/ar-floor.cjs` "a table mapped first over a plain floor" and
  "the table is taken while the player looks up" fail on the code before each fix (2026-11-23).
- **A floor set by hand was carried over unchecked.** It stood for every later round and game in the app's life,
  over whatever the phone saw, and was found 1.81 m under a seated player's phone (85 cm out: a paused AR session
  can come back with its heights shifted). It now stands for its own round only; after that it is last round's
  floor, which evidence replaces. Keep anything carried between rounds an estimate.
- **Depth comes late.** ARCore measures depth from the phone's own movement, so the first pictures arrive a second
  or two after depth is turned on, after the mapped surfaces: wait for them before a small surface counts.
- **Fixed focus and a smaller 60-a-second picture cost ARCore its floor points** on a Galaxy Z Fold. Keep
  autofocus, and take a faster camera only when it tracks from a picture as big as ARCore's own choice.
- **The camera's settings can be changed only while the session is paused** (`setCameraConfig`), and a 60-a-second
  camera may not do depth on every phone: check `isDepthModeSupported` after choosing it.

## iOS build

- **A Swift package fetched from GitHub can vanish**, and then the iPhone build and CodeQL Swift fail on every branch
  (`onnxruntime-swift-package-manager`, 2026-11-19: "could not read Username", the repository was gone). ONNX
  Runtime now comes from Microsoft's NuGet package, checked by its SHA-256, into `plugins/npu/ios/Frameworks`
  (`npm run onnx-ios`; the iOS workflows run it and keep it in the Actions cache). A local Xcode build needs it
  first: `npm run ios` runs it.
- **That build has only ONNX Runtime's C API** (no Objective-C or Swift one), so `plugins/npu` talks to it through
  a small C target, `OrtShim`. The C file builds on Linux too: compile it with `clang` against the package's
  `runtimes/linux-x64/native/libonnxruntime.so` and the models in `ml-models/` to test it without a Mac (Core ML is
  not in that build, so it opens on the CPU, which is the plugin's fallback).

## Tests and checks

- Compare a moved drawing centre at the same simulation time with the same pose. A second scene step can
  plant more grass or select new lamps. A fixed frame count can capture an empty cliff before its shader
  arrives. `scripts/detail-test/origin.html` waits for material and detail work, reports `readyFrames`
  for each pose, and checks both image limits at every pose. Run `node scripts/detail-test.cjs --page origin`
  on both backends (add `--webgpu` for WebGPU). Use `--q 'scenes=forest,lane,faces,ground,opencity'`
  to narrow a failure and `--shots <dir>` for the worst pair per scene and the pixel differences.

- **Web speech kills the test browser's page.** In the checks' Chromium, `SpeechRecognition` exists (with
  `processLocally`), but `start()` crashes the page ("Target crashed"), even on a blank page with fake media flags. The
  sweep found it in Forge, whose random taps hit the microphone. `gs.hear.Voice` says `available: false` when
  `navigator.webdriver` is set, so a game under the checks shows its touch way. A check that wants to hear words
  passes them to `voice.hear(text, true)` instead.
- **The voice file's header holds `FLOW_PHONON` as it is** (`src/kit/pocket-tts.js`, packed by `scripts/talk-pack.mjs`).
  Adding a field to it, or changing one, changes the file and so its `TALK_SHA256`. How the engine runs the flow (8-bit
  matrices, the smaller heap) goes in `RUNS` beside `makeFlow`. #526 moved those into `FLOW_PHONON` and shrank its heap to
  the 8-bit size, so the pack script, which reads the weights as floats, ran out of memory, and the games upload
  (`games-r2.yml`, which makes the file) failed on every push from 2026-11-23 04:57Z until the next fix. The PR check
  missed it because `talk-test.mjs` took any error making the file for being offline; now only a failed download is.
  (`MIMI_PHONON` is packed the same way: its keys stay in their order.)

- **Cache storage ignores the part of a URL after `#`.** `put(url + '#speed', time)` replaces whatever is kept at `url`:
  the built-in voice kept its speed that way until 2026-11-23, over its own 48 MB file, so every launch fetched the
  file again and timed the voice again. Keep a second thing beside a file under another path (`url + '.speed'`).

- **Never let the built-in voice swap itself out for the device's.** Up to 2026-11-23 `talk.js` turned Phonon off on a
  device that timed under 1.4x at the start (timed again every launch, above); two
  slow lines turned it off for the session, a late first piece gave that line to the phone's voice, and three of those
  turned shaping off for every line (`shapeFailed`). Timed once while a big 3D game ran, a phone spoke in its own voice
  from then on, and the radio's DJs sounded like the old voice. Now a slow device starts lines later
  (`ownSpeed()` follows each line), a line too late goes unsaid (`p.skip`), and only a device that can't run it at all
  (`ownVoice()` false, the file won't load) uses its own voices.

- **A test page that turns on GSSR (`HD.upscale`) off the card must also set `HD.motion = true`.** Off the card the scene pass
  writes no motion, so anything that moves between the frames (a person breathing, `rig.update`) is blended with the history
  where it no longer is: skin came out in sideways streaks and lashes vanished (face lab `&taa`, the photoreal test's faces,
  2026-11-23). It looked like a skin or upscaler fault; a still rig, or the motion on, showed it was the test.

- **The tour's time limit has to cover the loading screen after Play.** On the checks' software graphics Bunker
  Breakout draws a frame every 2 to 3 s, so getting its first round ready took longer than the 19 s a 2-second tour
  gave, and app-test's full-screen step failed on main (2026-11-23, NO FRAMES). `src/tour.js` now gives that wait
  on top (up to `LOAD_LIMIT`), as it does for a game still being made.

- **`upscale-compare --shots` saved a blank reference on WebGPU** (sky and vignette only) until 2026-11-22: the
  reference was drawn again after the last mode, into a canvas that had just changed size. It is now saved inside the
  reference loop, from the same frame that is scored. A picture saved after a change of size wants a frame in between.
- **The sgsr jobs run named scenes.** A new run in `scripts/upscale-compare/index.html` is not in the PR check until
  its name is in the job's matrix (`game-pr-check.yml`, and the same list in `scripts/check-changed.mjs`).

- **A game PR does not run the engine's slower checks, but those checks play games.** `gpu-recovery` plays Gravity
  Grip and Bumper Bowl, `shader-replay` Paint Run and Bunker Breakout. A change to one of those games can turn the
  check red on main unseen (2026-11-22: Gravity Grip's own reflections), and the next engine PR finds it. Run the
  failing step on main before looking for the cause in your own change.
- **On a build machine's software renderer the chip is always behind.** A frame takes it 150 ms, so a rule that
  goes by the chip having finished its work in a refresh or two never passes there, and a gap of a quarter of a
  second between frames, a pause on a phone, is every frame. A test of such a rule has to switch it off or widen
  it for the run, and say so.
- **The app's ready gate on software graphics.** It starts a round after a count of frames and of gaps on time
  (`Steady`, `src/kit/getready.js`). At 0.2 to 1.5 s a frame no gap is on time by the game's rate, so which ones came
  late is chance, and app-test's "Play again gets ready in fewer frames" drew 7 and 7 on GitHub (2026-11-23). The test
  widens `GATE.onTime` for the two starts it counts. Also: a material made new each round is a new shader to the kit
  (holdNew keys a thing by its material), so its things are held a frame or two even when three already has the
  program. A test of a warmed card makes its materials once.

- **`npm run check-changed` compares with `origin/main` as this machine last saw it.** A fresh cloud copy of the
  repository can hold an older `origin/main` than the commit its branch starts from: the command then counts hundreds
  of files as changed and plays every game among them (40 minutes for a 13-file change). Its first line says how many
  files changed: when that is far more than you touched, `git fetch origin main` and run it again.
- **Ports.** `scripts/detail-test.cjs` listens on a fixed port (4187); other scripts pick from 4186 upward. Run two
  at once and one can load the other's server, and so older code. Use `PORT=4290 node scripts/detail-test.cjs ...`.
- **Two vite servers, one `node_modules`.** A worktree whose `node_modules` is a link to the main folder's shares its
  `node_modules/.vite` dependency cache. Start a page in each at once and the second server's pre-bundle makes the
  first one's out of date: its page waits forever on "504 (Outdated Optimize Dep)" (2026-11-23, a before/after sheet
  pair). Draw the two sides one after the other.
- **At most two heavy browser runs at once** on a 4-core machine. Kit test timing checks and the speed report fail
  when browser tests share the machine: run those alone.
- **Wait on the thing, not on a number of frames.** One background pipeline can take 10 s on the software renderer.
  A test page's waiting loop is paced by `requestAnimationFrame` and has a time limit.
- Reading the canvas back (`toDataURL`, `getImageData`) blocks until the chip's queue is empty: a 12 s "frame" in a
  log is that, not JavaScript.
- **Look compare:** save the base and check it in the same folder. A git worktree with linked `node_modules` draws
  fonts differently. The `gpu-fx-glitch` scene only repeats when run alone.
- `npm run kit-browser` runs in the repository folder itself (not a worktree) and needs the software Vulkan
  arguments the other launchers pass.
- The crowd test page's `pin()` must mirror `bake()` in `crowd.js`. A fresh rig starts with its
  fingers at rest. Keep the live hand correction off while sampling a whole sequence of
  unrelated poses. At zero `dt` it can push an arm away from clothing but never relaxes again.
- **The speed report on 3D games** times only 30 to 40 updates under software graphics, so its p95 swings. Do not
  run other browser tests while it times.
- **A big 3D game loads three times slower when four browsers share the machine** (33 s alone, 93 s with four, on a
  4-core machine under software graphics). A check that plays several games at once gives loading that much time.
- **A failure that only happens on GitHub** is usually a timing race: the runner is about 1.8 times slower. Bring it
  out here by slowing the page's CPU 3 times over CDP (`Emulation.setCPUThrottlingRate`).
- Never assert how long a random game lasts, and test time-limited code with a `now` clock you control.
- Never delete or skip a failing check or lint rule to get a green run. Fix the cause, or show it is chance (below).

## Checks that fail by chance

When a check fails on a change that cannot have caused it, measure how often before calling it chance: loop the
test's own steps. Known ones:

- Sound levels of sounds made of noise vary by 1 to 2 dB between runs (`scripts/sound-test.cjs`).
- A seeded `Math.random` is not seeded for what three makes: each mesh, geometry, material and texture draws four numbers
  for its id as it is made. A person made of one more mesh then drew its breath's phase (and its face's first blink) from
  further along the dice, and the studio's fit measured a hem 5 mm further out with nothing about the hem changed. The
  fit tool (`scripts/studio/fit.mjs`, `seeded`) now gives those id draws real random numbers and keeps its dice for the rest.
- A "no long task" check on the main thread meets the garbage collector: a 30 to 40 ms pause lands in a random piece
  of work about one run in three (a props kind made, copies set out, boxes made: never the same piece). It is told
  apart by the heap: `detail-test.cjs` starts the browser with `--enable-precise-memory-info`, and a pause after which
  `performance.memory.usedJSHeapSize` is smaller is the collector's (the wares page counts those and bounds them on
  their own). Less garbage made in play makes them rarer; it does not make a timed check of one piece safe without it.
- A check that reads the app's waiting reports after 60 s finds none: the app drops them at its 60 s send.
- `shader-replay` Paint Run "read back 0, made ahead 0 of 0" after run 1 "noted 1" was not chance but the app: a Console
  round started before the feed's still moment never opened its notes ([kept between launches](#what-is-kept-between-launches)).
  Fixed 12-01. If it comes back, read the `unwatched` line the check prints.
- The engine test scenes' timed run takes far longer when every frame is slow: that is the machine, not the scene.
- "Async render pipeline creation failed" lines in look runs appear at random on main too.
- The look compare's `bloom` scene, drawn on WebGPU after a dozen other scenes in one page, can measure a step before
  its change shows (a flare ghost of +0.0, or "a lamp's glow just beside it is 0.0"): 3 of 5 such runs, on main as
  well. On its own (`PICK=bloom`, as the PR check runs it) it gave the same numbers every time.
- The look compare's `fx-parts` scene does not repeat on WebGPU: the same code checked against its own saved
  picture says CHANGED about every other run (up to half a percent of the pixels alone, 4% with another
  browser run beside it). `PICK=fx-parts` a few times before believing it.
- The frame lab test (`scripts/framelab-test.cjs`, run by hand, in no PR job) on software WebGPU: "with no shader
  built for it" fails about every other run with "2 shaders built: MeshBasicMaterial". After the tier is forced to
  ultra a material's pipeline is made again when the material is next drawn, and at about one frame a second one
  of Bunker Breakout's own materials that shows only now and then can first be drawn in the 1.5 s after the effect
  step (in one run another was built 5 s before the step). "recording summary" fails there every time ("not enough
  frames in play"). Both on main as well.
- Android builds on GitHub (Google Play, APK, CodeQL's Java) failing with "Could not GET
  'https://repo.maven.apache.org/...'. Received status code 429 from server: Too Many Requests": Maven Central
  turning GitHub's shared runners away. The three share one Gradle cache, saved by whichever built first, so a release
  build's own parts (lint's classpath) or CodeQL's plain `onnxruntime-android` are often fetched again. Since 11-24
  each `./gradlew` there runs with `--init-script maven-mirror.init.gradle` (`android/`), which points every
  `mavenCentral()` at Google's copy of Maven Central. A new Gradle call in a workflow needs it too. The "Deprecated
  Gradle features ... incompatible with Gradle 9.0" line under a failure is only a warning, never the cause.
