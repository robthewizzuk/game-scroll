# Next Gen · Console games: modern HD 3D

Next Gen Console games (`era: 'nextgen'`) aim for the look of current home consoles. They sit next
to the Classic Console games (`era: 'console'`, cel-shaded, see [console-3d.md](console-3d.md)) and
must look clearly a generation ahead of them. Stylised and cartoony characters are fine; the
rendering is what makes it Next Gen.

The kit is `src/kit/hd3d.js`. Games built on it: `bunker-breakout.js` (corridor shooter),
`canopy-run.js` (top-down jungle twin-stick with a helper drone), `gravity-grip.js` (tube racer that drives on walls and
ceilings), `neon-drift.js` (drift racer on a wet neon street circuit), `storm-hook.js` (grapple swinging),
`deep-pressure.js` (sonar sub; its walls glow with the sonar ring through `gs.hd.pulse`),
`mech-brawl.js` (boxing), `frost-line.js` (snowboarding, tilt to carve) and `canyon-ace.js` (tilt-to-fly jet).

## What the kit gives you

- **Physically based materials** (`pbr(colour, { rough, metal, glow, clear, tex })`): roughness,
  metalness, clearcoat, sheen and emissive glow, lit by real-time lights and image-based
  reflections (a studio environment map, strength set per view with `env`).
- **Procedural surface textures** (`surface(size, paint)`): you paint colour, height and
  roughness on canvases in code, and the kit derives a normal map from the height. No image files.
  On WebGPU the colour, normal, height and metal maps are packed into the phone's own compressed
  formats (ASTC or ETC2; BC on desktops) on the graphics chip by spark.js, so they take about a quarter
  of the memory; each draws plain for its first few frames until its packed copy is ready.
  `speckle()` adds grime and noise. While a card is loading, the bumps (the normal map and the
  rougher small copies) are worked out in a background worker: `surface()` hands the textures back at
  once and the card stays "Loading…" until they are filled in, so twenty textures no longer hold the
  feed still.
- **Bevelled boxes** (`rbox(w, h, d, r)`): rounded edges catch highlights, which reads as
  "modern" far more than sharp boxes.
- **Real-time shadows** (`spot(...)`): a shadow-casting spotlight whose shadow map size follows
  the quality tier. Mark meshes `castShadow` / `receiveShadow`.
- **Sun** (`sun(colour, intensity, size)`): a shadowed directional light for outdoor scenes. Call
  `s.follow(x, y, z)` each frame so the shadow box tracks the player (it moves a whole tile of its map
  at a time, so shadows do not shimmer and most of the map is kept: see "kept in tiles" below) and
  `v.onTier(T => s.setTier(T))`. Big outdoor levels use `s.fit(v, ...)`
  instead (see [Outdoor worlds](#outdoor-worlds-sun-air-sky-and-grade)).
  `gs.hd.sun(...).softShadows(2)` makes its shadows soft the way real ones are: sharp where a thing
  touches the ground, spreading the higher it stands (PCSS, as three.js's own shadow filter hook, on
  WebGPU; WebGL phones get an evenly softer edge). The number is the sun's width in the sky in degrees
  (the real sun is 0.5; 2 to 4 reads as a soft, hazy day). Call it when you make the sun.
- **Lamp light pool** (`v.lampLights(range)` then `v.placeLamps(spots, x, y, z, t)` each frame):
  a level can have dozens of lamps; the nearest few get real point lights (with flicker) and the
  rest only glow. Light count stays fixed, so shaders never recompile mid-game. A spot is
  `{ x, y, z, col, i, flick }` and, for any lamp:
  - `reach` (metres it lights), `dir: [x, y, z]` (a spot light shining that way), `angle` (its half
    width in radians), `soft` (0..1, how soft its edge).
  - `shadow: true`: it casts shadows. The nearest few by quality (4, 8 or 16 on WebGPU) get a square
    of one shared shadow picture, drawn again only when the lamp or something it sees moves, and at
    most a few a frame, so a street of lamps with cars passing under them costs a few small shadow
    maps a frame. WebGL phones get one to four real spot lights with shadows. `near` (metres) is where
    its shadow starts: a headlight's past its own car's nose.
  - `shape`: a light shape it shines through, drawn in code (no picture files): `'headlamp'` (a dipped
    beam's sharp top edge), `'window'` (a frame's bars), `'blinds'`, `'cage'` (a lamp's wire cage),
    `'leaves'` (dappled light under a tree), `'grille'`, `'stained'` (coloured panes), `'bars'`.
  - `tube: [x, y, z]` (a neon tube from the spot to there) and `rect: { w, h, normal }` (a lit sign's
    face): on WebGPU they light from their nearest point, and their highlight on a wet or shiny floor is
    their whole length and face, as a real tube's is; WebGL lights them from their middle.
  - `picture` with `rect`: a sign that lights with its own picture (a canvas or a `CanvasTexture`): a
    TV, a video wall, a stained window. On WebGPU each part of its light takes the colour of the part
    of the face it comes from, so a red half of a screen lights the near wall red and a wet floor
    shows the picture, sharp or blurred by its roughness; WebGL lights with the picture's average
    colour. `live: true` for a canvas you redraw every frame (a `CanvasTexture` is read again whenever
    you set its `needsUpdate`). A dark picture gives less light: raise `i` to match.
  `gs.hd.neon(points, { colour, i, reach })` and `gs.hd.sign(w, h, paint, { colour, i, reach })` make
  the glowing tube and sign to go with them: pass `n.spots()` / `s.spots()` to `placeLamps` with the
  rest. `sign(w, h, paint, { picture: true })` lights with its face; `s.paint(fn)` paints it again
  (each frame for a screen that plays). A car's headlights: two spots at its nose each frame with `dir` along the car,
  `shape: 'headlamp'`, `shadow: true`, `reach: 25`, `i: 45`. `v.lampShadows` says what the lamps'
  shadows did last frame (`slots`, `drawn`, `waiting`).
- **Light from effects** (flashes): `v.flash(x, y, z, { col, i, reach, life })` (or `v.flash(point, o)`)
  lights what is round a muzzle flash, an explosion or a spark for `life` seconds (.2), fading out;
  `keep: true` makes one that stays until `f.stop()` (a fire, a flare), `flicker: 0..1` makes it waver,
  `f.at(x, y, z)` moves it. Flashes go in with the lamps, before the lamps round them: on WebGPU
  among the clustered lights, so many at once are cheap; on WebGL they take one of the pool's few
  lights, or (a game with no lamps) one light of their own. `gs.fx3d.Particles3D`'s `fire` (a wavering
  light that follows it), `boom` and `sparks`, `GPUParticles` bursts with `flash: true` (or
  `{ i, reach, life, col }`) and `gs.gas` explosions (`burst`) make theirs by themselves; for your own
  muzzle flashes call `v.flash` on each shot. A kit that makes flashes calls `v.wantFlashes()` when it
  is made; call it in `make()` yourself if your game makes its own, so WebGL's light is there from the
  start (a light added later rebuilds every shader once). Soft particles (smoke, dust, snow: the soft
  dots of `Particles3D` and `Particles` with `additive: false`) take the light of the lamps and flashes
  near them, worked out for each one, so smoke under a street lamp glows with its colour and an
  explosion lights its own smoke. `v.lightAt(x, y, z)` gives that light ([r, g, b]) for things you light
  yourself. On WebGPU, `gs.gas` smoke also shades the ground and things under it from the sun (the sun
  mask, below) and the froxel fog's sunlight through it. `__hd.effectLights = false` turns all of this
  off (the Embers engine test scene compares the two).
- **Post-processing**, one shared chain: HDR render with MSAA (or a light FXAA on lower tiers), ground-truth ambient occlusion
  (GTAO), bloom (the light over about 1 glows: `glow` above 1, particle colours above 1; a `glow` of 2
  gives a soft halo, 4 and up a strong one, and a white wall in the sun gives none), ACES filmic tone mapping, and a colour grade (vignette, film grain, slight lens fringing at
  the edges, and a red "hurt" tint you set with `v.hurt = 0..1`). A game can add its own grade and
  sun glare in the same pass (`v.grade`, `v.glare`, below).
- **Particles** (`new Particles(v, { max, additive })`): soft camera-facing points. Additive for
  sparks, fire, glints; normal for smoke and dust. `p.emit({ x, y, z, vx, vy, vz, life, size,
  grow, col, a, drag, grav, floor, fadeIn })`, then `p.update(dt)` every frame.

## Performance and adaptive quality

Phones must stay smooth, so the kit adapts on its own:

| Tier | Pixels per frame | Shadows (sun) | Real lamp lights | AO | Anti-aliasing |
| --- | --- | --- | --- | --- | --- |
| ultra | 2.0 M | 1024 (2048) | 4 | full size | 2x MSAA |
| high | 1.3 M | 1024 (2048) | 4 | half size | 2x MSAA |
| medium | 0.85 M | 512 (1024) | 3 | no | light FXAA |
| low | 0.5 M | off | 2 | no | light FXAA |

Ambient occlusion (the soft dark in corners and under things) on the high tier is worked out at half
the picture's width and height, a quarter of the cost, and blended back at full size. On WebGPU it
darkens the light that bounces (the sky's and the room's, and reflections by roughness) in each
thing's own shading, as Filament, Godot, Bevy and Unity do, and only a quarter of it still falls on
the direct light, so sunlit corners stay clean while shaded ones go dark; bright surfaces take less
(light bounces round a white corner more). It reads the last frame's occlusion where each point was
then, so there is no extra pass. `HD.aoBack = false` puts it back on the whole picture (the frame
lab's A/B has the switch), `HD.aoDirect` (0..1, default .25) is the share on direct light.
WebGL always lays it on the whole picture.

**Phone class and frame rate** (`src/kit/speed.js`). Each phone is sorted into top, mid or low from
its graphics chip (Adreno 830, Mali-G720, ...), its model for iPhones, and its cores and memory.
That picks where 3D games start and how fast they run:

| Class | Starts on | 3D frame rate | Other games |
| --- | --- | --- | --- |
| top (Fold 8, recent iPhone Pro) | high | 60 fps | screen rate |
| mid (Pixel 10a's Mali-G715) | medium, climbs to high where frames show room | 60 fps | screen rate |
| low | medium | 30 fps | 60 fps |

A phone's 3D game is locked at that rate: it plays at 30 only where its maker asks or the phone can't
hold 60 (see [Frame rate](#frame-rate)); a computer runs 3D at its screen's rate.

Play never climbs above **high**: on ultra the Fold 8 got hot and throttled within a minute in every
3D game, and then stuttered (frame lab reports, 2026-11-10). Ultra is still there for `HD.force = 3`
(tests, screenshots, the frame lab's A/B). While the phone is warm or hot (`src/kit/power.js`), and for
a minute after it cools, games also draw one tier lower from the next round (a tier change rebuilds
shaders, so not mid-round) and drop to the first resolution step at once. The same happens while the
phone is short of memory (the memory guard, `src/kit/memory.js`: low or critical; critical takes the
second resolution step), since a lower tier and a smaller picture keep fewer and smaller render targets.

**Heat planned ahead** (`src/kit/heat.js`). Waiting for the phone to say it is warm is late: by then its
clocks are already coming down and the game stutters. On Android 11 and later the phone also says its
thermal headroom (0 cool, 1 where it slows itself down), and heat is simple: the phone is one warm lump,
heated by the work done in it and cooling in proportion to how much warmer than the room it is
(`dh/dt = a·u − b·h + c`, u the load: the share of each frame the CPU and the graphics chip are busy).
The three numbers are fitted live for each phone (least squares over 15-second windows of the headroom
read every 3 seconds in play) and kept for next time. From them, `heat.ahead`: at the load full quality
makes, the phone would be warm within 90 seconds, so the game takes the hot steps now (the first
resolution step, one tier lower from the next round); and `heat.cap`:
between rounds a game draws no higher than the tier whose load would settle under the warm line, so it
doesn't climb to one it would only give up again (never more than a tier at a time). Where the phone
doesn't say its headroom (iPhone, older Android, the web) only the reactive steps work.

**Performance hints** (`src/kit/perfhint.js`, Android 12+): each frame's work and the frame budget go to
an ADPF performance hint session, so the phone sets its CPU clocks to what the frames need instead of
guessing from how busy the cores look (efficiency over speed while saving power, Android 15+).

**OLED dimming** (`FINAL_EFFECTS` `oled`, the same on WebGPU): while the phone saves power (warm, heating
up, battery saver or a low battery) big bright areas of the picture are a little dimmer (at most a tenth,
the blue a little more), eased in over two seconds. An OLED screen lights each pixel, so a bright sky costs
power and heat; a small highlight keeps its full brightness, as the dimming follows how bright each
16 × 16 block is on average. Phones only (the app), not computers. `heat.oledForce` pins it for tests.

The feed loop skips screen refreshes to hold a game at its rate (a 60 fps game on a 120 Hz screen
draws every other refresh), which saves battery and heat. Settings has Auto / 120 / 60 / 30
(battery saver); a game can also set `fps: 30` in its definition to cap itself.

Frame times are averaged over 45-frame windows and compared with the frame budget for the game's rate
(8.3 ms at 120 fps, 16.7 ms at 60). A window is slow when its average is a quarter over the budget, or
when two or more of its frames came a whole refresh late (a game averaging 57 fps at 60 that drops a
frame three times a second stutters visibly, though its average looks fine). After two slow windows the final picture or the render resolution steps down (see below; the resolution's fixed
levels are 100%, 92%, 85%, 77%, 70%, 62%, 55% of the tier's size each way: one step where the chip's own time says one
is enough, two at once where it says not or doesn't say, and a climb is one at a time. GSSR's history carries on
through a step, so a step shows as a slightly softer picture and not as one started again), then the tier drops. At 120 fps a struggling game first gives up one
resolution step, then drops to 60 fps at full resolution, keeping the picture; at the lowest tier and
resolution a 60 fps game can drop to 30. It only climbs back after eight fast windows in a row (on the beat, with no late frames), and
never above a level that was too slow in the last 30 seconds, so it does not bounce up and down (each
step reallocates render targets). Where a game settles (tier and frame rate) is remembered per game,
so its next round starts there instead of stuttering down again. It is remembered for a day: what pushed
a game down (a warm phone, a low battery, a busy spell while it loaded) has passed by then, and falling
is quick where climbing back is slow, so after a day the game starts from the phone's class again (a step
down in frame rate counts its day from when it was taken, however often the picture changed since). A
game held up by the CPU above 60 fps (the graphics chip has room) goes straight to 60 instead of giving
up a tier first.

**The final picture follows the 3D's own size.** The upscaler (GSSR) makes the final picture, and its pass costs
by the pixels it makes, whatever the 3D's own size is. So the final picture is never more than twice the 3D's size
each way (four pixels made from one; the screen stretches the rest), a resolution step takes it down with the 3D,
and it has two steps of its own (1.7 and 1.45 times the 3D's size) that a slow game takes first while the
upscaler and the copy to the screen take a quarter of the chip's frame or more (`pickSize`, from
`HD.info.gpuParts`; where the chip doesn't say, while the final picture is over one and a half times the 3D's
size). GSSR draws with its hand-written blend on every tier: the learned blend (`HD.gssrNet`, `gssr-net.js`) is
kept for training and tests only (Rob, 2026-11-23: 0.9 ms on the Fold, and worse under a moving light even
retrained with moving lights). The 3D's own picture is never under 400,000 pixels
(or the tier's, or the card's, where those are fewer): past that a game gives up a tier, or frame rate, not more
pixels. (Long Shadow on the Fold 8, unfolded and hot, 2026-11-14: it had stepped down to 486 x 311 blown up four
times to 1937 x 1239, where the upscaler took 5.9 ms of the chip's 11.6 a frame and the scene 3.0, and no step
made the upscaler's share smaller.) A game counts as held up by the chip when the chip's frames average three
quarters of the budget or any of its readings in the window came near the budget: a hot chip's clock swings, and
its average alone hid frames of twice the middle. While hot a game may still climb back to the tier the heat
allows (one under the cap) from the first resolution step.

**Effects step down by their own cost** before the resolution does. On WebGPU the chip times every pass
(`HD.info.gpuParts`: scene, shadows, ao, bloom, reflections, volumetric light, light shafts, sun mask, bounce light,
depth of field, motion blur, screen effects, upscale...). When a game is slow and the graphics chip is the
reason, the effect whose next step saves the most chip time for the picture it costs is drawn smaller first (a
video encoder's rate-distortion choice): ambient occlusion, bloom, reflections (screen
space or traced), volumetric light, sun shafts and the sun mask (finer sun shadows) each have three sizes (100%, 70%, 50% of the tier's).
What each step costs the picture was measured on eight test scenes with the camera still (`hd3d.js` `FX_SEEN`): every
effect's smaller sizes were lost in the difference between two frames a moment apart except bloom's, which showed
plainly where bloom is strong (two to ten times that difference), so bloom steps last, after cheaper-looking ones. An
effect is only stepped while it takes at least an eighth of the chip's frame (and half a millisecond), so a
cheap effect is never made worse for nothing; when none does, the resolution steps as before. Only the size
of the effect's pictures changes, so no shader is built again mid-round. Where the chip doesn't say (WebGL,
phones without timestamps) each effect in use gives one step, ambient occlusion first and bloom last,
before the resolution. Climbing back is the other way round: once the resolution is full again, the effect
stepped down last comes back first, and not within 30 s of a slow spell. Steps are remembered with the
game's tier and resolution. `HD.fx` says what is drawn smaller now (`{ ao: .5, bloom: .7 }`); the frame lab
shows it and logs each change. Tests pin a step with `HD.fxStep('bloom', 2)`.

**Heavy effects spread over frames** (WebGPU, high and ultra; `src/kit/hd3d-gpu-spread.js`). Ambient
occlusion, volumetric light (`v.beams`) and screen bounce light (`v.liveBounce = 'screen'`) each take a part of
their samples in a frame, with a pattern that turns from frame to frame, and the frames before fill in the rest,
as the big engines' temporal effects do: each pixel keeps what it had, moved to where that point is now on
screen (by the scene's motion picture where there is one, else by the camera's move), and blends in this
frame's samples. Ambient occlusion takes 3 directions of 3 steps a frame (12 directions' worth over frames, against
3 of 4 before) and no denoise pass. Volumetric light takes a third of its steps along each ray. Screen bounce
uses five samples at a quarter of the drawn width and height or smaller, before upscaling. It takes ten
on the opening frame and after a cut. Where a point was
hidden last frame, off screen or the camera cut, the view uses the frame's own samples smoothed over neighbours
on the same surface. A soft limit on old light reduces speckles when every sample misses a small light source.
Volumetric light depends on where the camera stands, so the frames before count for less the faster it moves,
and it starts again from one frame when its light changes (another light, its shadow map arriving, other settings).
After 48 frames with the camera still and no shadow map drawn again, the picture is held as it is, so it stops
changing and the app's still-frame check can stop drawing. See the [lighting comparison](phone-lighting.md)
for checks with the current sample counts. `HD.spread = false` takes every sample every frame
(a list, `'ao,vol,bounce'`, spreads only those), `HD.info.spread` says which are spread, and the frame lab's Spread
button times both on a phone. WebGL draws every sample every frame. `node scripts/detail-test.cjs --page spread
--webgpu` checks it.

**The sky as the big engines draw it** (WebGPU; `src/kit/atmosphere.js`, `src/kit/hd3d-gpu-sky.js`). A physical
sky (`new Sky(v, { physical: true })`) is worked out from how sunlight scatters in real air, by Hillaire's method
(as in Unreal): small tables of how much sun gets through the air and how much light it scatters, made once on
the CPU (about 50 ms, again only when the sky's `physical` settings change), and a picture of the sky round the
camera (192 x 108) made on the chip when the sun moves or the camera climbs. The dome reads that picture, so a
sunset is orange round the sun and blue-grey away from it, and the air's haze (`v.air()`) takes the sky's own
colour in each direction, with real air's blue over the far kilometres. Sky clouds (`clouds: 0..1`) on high and
ultra are real ones: a layer from 1.5 to 4 km up, marched through a noise made in code (Perlin-Worley, as in
Guerrilla's Nubis clouds), lit by the sun through themselves, with light scattered many times inside that makes
their sunlit sides white and their edges glow towards the sun, and a sky light that is bluer on top. They are
marched at a quarter of the picture's pixels with 16 steps (24 on ultra, 64 for a card's picture), a different
way along each frame, and filled in from the frames before (moved with the camera's turn: the sky is far off, so
walking doesn't move it). Their light is kept just under the bloom's threshold, as a camera keeps a white cloud
just under white. Their shadows come from the same clouds: a picture of how much sun gets through, 6 km across
round the camera, made again six times a second, which darkens the sun on the ground, in the froxel fog and in
the volumetric light (on a view with air, as dark as its `cloudShade`, as the painted clouds' shadows were). `cover` is how much of the sky they hide, as before; `gap` still keeps the low sky round
the sun clear, and `sky.flash` lights them. `HD.atmosphere = false` keeps the Preetham sky and `HD.clouds = false`
the painted clouds (WebGL and the low and medium tiers always do); `HD.info.sky` says what is drawn (`'air +
clouds'`). `node scripts/detail-test.cjs --page sky --webgpu` checks it: blue overhead at noon, a warm sunset,
clouds that shade the field, settle when held still, keep their place as the camera turns, a card's picture with
the same clouds, Long Shadow's morning and storm skies, and the switches off drawing as before.

**Speed tricks that keep the picture the same:**

- The 3D canvas is shown directly on the playing card, under the card's own canvas, which is cleared
  each frame so the game's 2D HUD sits on top. Nothing is copied. When another 3D card starts, the
  last frame is baked into the card being left, so it keeps its picture. (Tests and screenshots run
  with `__hd.direct = false`, the old copy-into-the-card path; that's automatic under Playwright.)
  Don't draw anything into the card's canvas before `v.render()`: it is cleared there.
- Bloom, tone mapping and the colour grade are one final full-screen pass. The bloom is a short
  down/up-sampling chain at half resolution and below (9 small passes, was 13 bigger ones plus two
  full-screen ones). Only the light over the threshold blooms (a colour is as bright as its strongest
  channel, so a blue lamp blooms like a white one), and each wider level adds half of the one before it,
  so a big bright thing keeps its shape instead of washing the picture out. The numbers, and why, are in
  `src/kit/bloom.js`, shared by both renderers; `PICK=bloom node scripts/look-compare.cjs save <dir>` (and
  with `--webgpu`) checks them.
- Shadow maps are only redrawn when a shadow caster or a shadow light has moved, turned, appeared or
  hidden, and each light only for the casters its own shadow can see, on WebGL and WebGPU
  (`__hd.info.shadows` says whether the last frame redrew them, `__hd.info.shDraws` counts frames
  that did). If you change a mesh's geometry in place without moving it, call `v.shadowsDirty()`, which
  draws every map again, the kept copies of still things below included (it used to leave those as they
  were). A `gs.props` copy that is moved, hidden or shown takes its shadow with it (it used to keep its old
  shadow once the kind had stood still for a moment: nothing about the set of copies changed that the
  shadow maps could see).
- Still and moving shadows are kept apart (Unity's cached shadows, Unreal's static/dynamic split): a
  light that stays put keeps a copy of its map with only the things that haven't moved for about
  45 frames, and when only moving things changed, that copy goes back and just the moving things are
  drawn over it. It needs nothing from the game; it turns itself on where the still things far
  outweigh the moving ones (20,000 triangles or more, at least twice the moving ones), for sun and
  spot lights with one map. `__hd.shadowCache = false` turns it off; `node scripts/shadow-check.cjs <id> [--gpu]`
  checks the pictures match a full redraw.
- A sun's shadow map is kept in tiles (`src/kit/shadow-tiles.js`). The map of a sun that follows the
  camera (`s.follow(...)` or `s.fit(...)`) is 16 by 16 tiles that stay put in the world. The sun steps a
  whole tile at a time and the kept map slides with it, so a step draws only the strip of tiles that
  came into the map. Each tile knows the still things and the moving things in it: a tile is drawn
  again only when its still things changed (one came, went, moved or stopped), and the moving things
  are drawn over the kept copy each frame only where they are. A frame in which nothing under the sun
  changed draws no shadows at all. It needs nothing from the game, and turns itself on where the kept
  copy above does (20,000 still triangles or more under the light).
  - On a walk through a village with a truck, a gate, a walker and 600 barrels (software renderer): 4,200
    shadow triangles a frame in place of 35,100 on WebGL and 16,900 in place of 60,200 on WebGPU, 6
    shadow draws in place of 41 to 48, for the same or a little less of the engine's own time. Not yet
    measured on a phone: the town in the engine test scenes is walked a third time with its shadows
    drawn whole for that.
  - `__hd.info.shTris` and `shCalls` count the shadow maps' triangles and draws, `shTiles` the tiles
    drawn again, `shPut` the tiles put back from the kept copy, `shSlid` the slides and `shWhole` the
    times a map was drawn whole (all running totals: take the difference over a frame).
  - Limits: a set of `gs.props` copies has no place of its own in the map, so moving, hiding or showing
    a copy draws the map whole (twice: as the set starts to count as moving, and as it stops). On WebGPU
    a set of copies is drawn whole for each part of the map that is drawn. On WebGL a step of the light
    in depth (taken only once the camera is well out of the middle of the light's box) draws the map
    whole; on WebGPU the kept depths are moved instead. A part of the map that was kept, or drawn by
    itself, can differ from the whole map drawn at once by a texel on a shadow's edge: an edge that
    falls the other way by the last bit of a sum. On the walk that is at most 35 texels of a map's
    262,144, never four together, and a pixel or two of the picture in a few frames (on WebGL none
    at all once the village's still things have been merged).
  - A map fitted to the view (`s.fit(...)`) whose box changes size, or whose light moves up or down,
    is drawn whole. So in tiles its box grows at once but shrinks only after a second and a half of
    being too big, and its height and depth keep 40 m to spare: looking round from one place keeps the
    box it has. A camera that zooms (its fov or zoom changes, or `around` is turned on or off: a scope
    going up) is fitted at once, so the scope has sharp shadows straight away. (Rob's Fold, mission 2 of Long Shadow: the shadow maps' worst frame was 18 ms; panning
    round in the test browser drew the whole map 29 times in 60 frames before, 4 after.)
  - On WebGPU a kept map is written in one pass on most frames: the kept copy's parts are put back in the
    pass that draws the moving things over them (every pass loads the whole map into a phone chip's memory
    and stores it again, so two passes moved it four times). A sun's step takes four where it took seven.
  - A sun that is aimed a little further round every frame turns in steps (`HD.sunStep`, a tenth of a
    degree; below, "A sun that moves through the day"), so its tiles are kept between them: any turn of the
    light starts the tiles again.
  - Switches: `__hd.shadowTiles = false` (the sun moves a shadow texel at a time and its map is drawn
    whenever it does, as it used to be), `__hd.shadowCache = false` (no kept copies at all),
    `__hd.sunStep = 0` (a sun turns at every change of its aim, as it used to),
    `__hd.shadowOne = false` (WebGPU: a pass for each step of a kept map, as before; the frame lab's
    Shadow passes check times both).
    `node scripts/detail-test.cjs --page shadows` (and `--webgpu`) walks the village both ways and
    checks every frame is the same picture to a pixel or two, and on WebGL that the maps themselves
    differ only by those stray texels; `--bench` gives the numbers above. Its last part (`--q only=sun`
    for that alone) stands still under a sky whose clock runs: the sun must turn in steps, its map be
    drawn whole only at a step, and the pictures match shadows drawn whole.
- On WebGPU the ambient occlusion now draws the same picture twice running. three.js's denoise made its
  noise picture from random numbers, a new one for every view, so two pictures of the same scene
  differed by a few pixels a frame and picture tests there had to allow for it. Every view now reads
  one noise picture made from a fixed seed.
- On WebGPU, SGSR 2 is the anti-aliasing of every Next Gen view that isn't AR (it runs at full size too),
  so the scene under it is drawn without MSAA: the picture measured the same with it and without, and
  the multisampled colour, depth and motion pictures are saved. A view kept off SGSR 2
  (`v.upscaler = 'sgsr1'`, or `__hd.upscaler = 'sgsr1'`) has the tier's own edge smoothing: MSAA at high
  and ultra, FXAA below. On WebGL the tier's MSAA stays under SGSR 2: without it the picture measured
  about 8% closer to the true one but shimmered more with nothing moving, a trade and not a gain. A
  camera jump (`v.cut()`) starts SGSR 2's history again, and so does a cut nobody announced: each frame GSSR
  checks how much of its history still fits the new frame once moved along the game's own motion (2,304 points,
  each a pixel of a 48 x 48 pass, added up in two tiny ones), and where most of it misses (another scene from the same camera, a light switched on, a flash)
  the frame starts again as after `v.cut()`. A frame that starts again has no history to gather from, so it is
  drawn from the small picture with a smooth Catmull-Rom upscale (`sgsr2.js` FIRST, `hd3d-gpu.js` `firstFrame`), not
  the pass's own five small pixels round each screen pixel, which drew it blocky along every edge, and smoothed
  along each edge it finds (its way from the brightness slope over 7 x 7 small pixels, so a stair's real slant), so thin
  things (a fence's poles) join up rather than break into steps. A young history counts for less: the frames after
  bring in their own pixels faster, so the picture is sharp again within a few frames rather than about half a second
  (`S2_YOUNG`; only where the cut check runs, which counts the frames). 4x MSAA under it looked
  closer on that frame but softened every settled frame (0.66 to 0.92 from the true picture) and costs every frame; SGSR 1's
  edge-keeping upscale left the steps. Ordinary play reads far under its line, and it may call at most two
  cuts close together and then one in twelve frames, so a strobing picture cannot keep the history empty
  (`sgsr2.js`, "The cut check"; `__hd.sgsrFsr`'s ninth digit switches it off). The history is the final
  picture's size and is kept when only the 3D's own size changes (a quality step, the picture's own detail);
  it used to start again there too, a moment of rough edges at every step. (three.js's TRAA was
  here for those views at full size until it measured further from the true picture than SGSR 2 with
  the camera still, moving, and with a thing moving, and almost no view reached it.)
- SGSR 2's passes are built for the tricks that are switched on. Its extra tricks (the ones after FSR 3.1:
  uncovered ground told by depth, shading changes, a hold on pixels that flicker) each have a switch
  (`__hd.sgsrFsr`), and one that is off is left out of the shaders, not worked out and multiplied by
  nothing. As shipped (the flicker hold and the locks) that is one pass over the drawn picture where
  there were two, over two dozen fewer reads for each of its pixels, three fewer for each pixel of the screen and
  about 12 bytes a drawn pixel less memory, for the same picture. `__hd.info.gpuParts.upscale` now
  counts all of SGSR 2's passes (two of them used to be counted as `effects`). Two of our own parts have a
  switch the same way, for measuring what each costs: the locks on thin things (the second digit) and the
  sharp history read (the eighth; 0 reads the history plainly, as Qualcomm's shader does). With the locks
  off the history has no lock picture beside it. `__hd.info.gpuSteps` splits GSSR's chip time into its steps
  (`upscale:motion`, `upscale:flicker`, `upscale:cut`, `upscale:blend`), and the phone test tour's **GSSR upscaling** choice
  flies two scenes with each part off in turn and says what each comes to on that phone
  ([testing.md](testing.md), "GSSR's parts on a phone").
- The see-through mask GSSR reads (how much of each pixel smoke, glass or sparks cover) is one channel of 8
  bits. It was four of 16, with only the first read: 7 bytes a drawn pixel fewer written and kept.
- **What GSSR does behind see-through things.** Nothing says where what shows through glass, water or smoke
  came from, so behind them GSSR's own additions are off (the settle hold, the locks, the flicker hold) and
  the picture gathers over frames as Qualcomm's shader gathers it. The new frame is taken at once in two
  places only: things marked whole (`material.userData.reactive`: gs.sky.Weather's rain and snow,
  `Particles({ reactive: true })` steam; faint, thin and somewhere new every frame, so they would be averaged
  away) and the one frame a see-through thing arrives over a settled pixel. Until 2026-11-22 the new frame
  counted for nine tenths wherever a see-through thing covered a tenth of a pixel: everything behind a
  pane, water or a puff of smoke was drawn from one small frame, jagged, and shimmered (the `pane-moves`
  run of `scripts/upscale-compare.cjs`: shimmer on the fence behind the pane 5.3 then, 1.3 now, and the whole
  picture 0.84 from the true one then, 0.78 now; behind drifting smoke, `smoke-drifts`, shimmer 2.4 then, 0.95
  now, the whole picture the same). What it costs: the edge of drifting smoke shows a little later, about a
  tenth further from the true picture in the strip the smoke has just crossed, where the old rule kept
  taking a third of every new frame. Rain is as it was (`rain-falls`). The convert step carries the mask to
  the upscale step as one number: the cover halved (0 to .5), or 1 where the small pixel is covered whole, so
  a pane's cover never reads as whole; beside a whole streak it reads as part cover, which is right there (the
  streak has just arrived or is about to).
- **WebGL has the mask too** (`sgsr2.js` `SeePass`): three's WebGL materials write one picture, so straight
  after the scene the see-through things alone are drawn once more, with their own materials, into a picture
  of bytes that shares the scene's depth; its alpha is the cover. It costs a draw for each see-through thing
  in view and nothing where there is none (measured on the engine test scenes at high: the town, none in
  view, the same frame time; the yard, 2 things, 2 draws; the coast's sea and rain, 7 things, 0.8 ms of
  CPU on the build machine). `__hd.seeMask = false` leaves it out, to measure, and `__hd.info.see` is how
  many things the last frame's mask drew. Before it the WebGL fallback knew nothing of see-through things:
  a pane sliding over a settled picture showed a frame or two late (the pane run's moving edge 8.35 from the
  true picture, 6.50 with the mask), drifting smoke likewise (7.54, then 6.12), and rain was averaged away
  (`rain-falls`: the picture changed .17 from frame to frame where the true one changes 1.18; 1.08 with the mask).
- WebGPU times each frame on the graphics chip where the phone allows it (`__hd.info.gpuMs`: every
  pass since the last frame, compute work included, which
  `__hd.info.gpuCompute` gives on its own; `__hd.info.gpuParts` says where it went, in milliseconds a
  frame: `scene`, `shadows`, `ao`, `bloom`, `upscale`, `effects`, `show`, `compute`). The quality steps use it: a frame slowed by the CPU
  doesn't give up resolution (it wouldn't help), and a GPU with plenty of room gets sharpness back sooner.
- Detailed meshes (3,000 triangles or more, skinned ones too) get simpler copies from meshoptimizer
  in the background, one mesh a frame, and each frame draws the simplest copy whose change would
  show as under a pixel: far soldiers and props need a fraction of their triangles and look the
  same. The copies share the original's points, so normals, UVs and bone weights stay exact. Off for
  instanced and multi-material meshes, see-through ones and `mesh.userData.noLod = true`;
  `__hd.autoLod = false` turns it off. (gs.props makes LODs for instanced props.) The copy is swapped
  in for the frame's drawing only: between frames `mesh.geometry` is always the game's own, so a game
  can reshape it, work out its normals again or build physics from it as usual. A mesh whose points
  or triangles change is drawn whole, and its copies are made again once it has kept still for a second.
- Cluster detail (a Nanite-style level of detail, by itself): a big mesh (8,000 triangles or
  more: a hillside, a cliff, a hall made in code, a train, a person close up) is cut into clusters of a few hundred triangles with
  coarser and coarser versions of each neighbourhood, and every frame each part of it is drawn only as
  finely as shows in the picture (within a pixel) and not at all where it is out of view. So the near
  end of a long wall is at full detail and the far end at a fraction, with no cracks where they meet,
  and a model can carry far more triangles close up without costing more far away. Shadow maps pick
  their own level the same way. On a test hillside with rocks, a view of 1.3 million triangles drew as
  160,000 and matched the full picture more closely than the whole-mesh copies above did.
  - The clusters are made in a worker (about a second for each quarter of a million triangles) while
    the mesh draws whole, and are kept by the mesh's content in memory and in IndexedDB, so the next
    round and the next visit have them at once. Nothing is built on the main thread.
  - The game's mesh stays in the scene as it is (for the game, and for raycasts, which test the full
    mesh); a twin named `gs-detail` is drawn in its place and follows its place, material, shadows and
    visibility. The moment the mesh stops fitting (another geometry or material, taken out of the
    scene) it draws as itself again. A geometry whose points change after it was taken is left alone
    from then on.
  - Taken: still and moving meshes (a moving one is picked again each frame where it is now, so a
    train or a falling crate keeps its detail in motion), meshes with several materials (each part
    is cut on its own, and the seams between parts are kept in place so they never crack open),
    cut-out (alpha-tested) materials such as fences and leaf cards (built more carefully, so holes
    keep their shape), sets of copies (an InstancedMesh of up to 256 copies of 2,000 triangles or
    more: each copy is drawn only as finely as it shows from where it is, with its own colour), and
    skinned and morphing meshes (people, creatures, faces: one cut a frame from the camera, posed by
    the same skeleton and morphs as the game's mesh, and simplified so it still bends right in other
    poses than the one it was built in; on WebGPU it is posed by the chip's skin pool once, with the
    game's mesh).
  - Not taken: see-through materials, materials that move their points (leaves, grass, water, your
    own shader), meshes whose points the game rewrites, gs.props sets (they keep their own levels)
    and `v.reflect()` ones. Those keep what they had.
  - Under 20,000 triangles a mesh is tried for a second and a half and kept only if it saves more
    than it costs (fewer triangles against more, smaller draws, with a phone's costs); one that does
    not pay goes back to drawing whole and is tried again 12 seconds later, when the camera may be
    elsewhere. `__hd.info.detailRested` counts them. From 20,000 it is kept.
  - `v.detail(meshes)` asks for it on smaller meshes too (from 2,000 triangles), `v.detail(meshes,
    { px: .5 })` makes them finer (pixels the simpler parts may be out by; default 1), and
    `v.detail(meshes, false)` or `mesh.userData.detail = false` draws them whole.
    `__hd.detail = false` turns it all off, `__hd.detailMin` is the triangle count, `__hd.detailPx` the
    pixels, and `__hd.info.detail` says what the last frame drew through it (`meshes`, `tris` drawn
    of `full`, `draws`, `picks`).
  - Works the same on WebGL (one multi-draw call for each mesh) and WebGPU (one small draw for each
    run of clusters). `node scripts/detail-test.cjs [--webgpu]` checks the picture against the full
    meshes.
  - Real surface detail (`gs.models.relief`, below) is drawn through it: a roof's tiles as real
    triangles close up, the flat roof again far away.
- Detail levels for copies (by itself): things drawn as many copies (a `gs.props` kind, a `perCopy()`
  set: trees, rocks, posts, houses) get whole simpler versions made the same way, in the worker and kept
  by the mesh's content, and each copy is drawn at the simplest one whose error is under 0.6 of a pixel
  where it stands. Where a level takes over is worked out from its measured error, the copies' size, the
  lens and the picture's size, so zooming in (a scope) pushes the levels out and nothing pops. In the
  test field (300 rocks and 300 posts among other kinds) its three views drew 78,000 to 273,000 triangles
  a frame on WebGL in place of 439,000 to 1.75 million, shadows included, and matched every copy drawn
  whole to within 0.2 of 255 a pixel.
  - By itself for a set with 200 triangles a copy or more and 60,000 in all, and no levels of its own.
    `props.kind(name, geometry, material, { lod: 'auto' })` (or `mesh.userData.detail = true`) asks for
    it from 60 triangles a copy; `lod: false` (or `mesh.userData.detail = false`, `userData.noLod`)
    keeps a kind whole, and `__hd.copies = false` turns it all off. A kind with its own `lod` keeps it.
  - Up to five levels (a half, a fifth, 7%, 2% and 0.5% of the triangles, for as long as the shape will
    simplify), all on the mesh's own points, so they add an index list each and no points. Seams and
    creases are kept while that costs no shape; a far level may cross them (a ball's seam and poles
    alone hold more triangles than its far levels have).
  - Not for see-through or alpha-tested materials (leaf cards: give those a `gs.outdoors` `impostor()`
    level), a list of materials, or skinned and morphing meshes.
  - `mesh.userData.gsLevels` says what a set was given (`levels`, `tris`, `error`).
    `node scripts/detail-test.cjs --page copies [--webgpu]` checks the pictures and counts, and with
    `--bench --q "forest=20000"` flies over a forest with it off and on.
  - Tried and left out: merging far groups of copies into one baked stand-in mesh a cell. On a forest of
    22,000 it drew no fewer triangles than the levels do and cost more CPU a frame than it saved on
    every path measured (the copies' own culling is already cheap), for up to 8 MB a kind.
- Crowds (`gs.props.Crowd`): hundreds of animated people or animals in a few draws. Each kind's moves
  are played through once and written into a float texture, a row a frame and three texels a bone; a
  member is 20 numbers in an instanced list (where, which way, how big, which two rows and how far
  between them, a tint, and the same as the last frame drew them), and the vertex shader skins it from
  the texture. Nothing is posed in JavaScript and no bones are sent each frame.
  - All of a kind at one level of detail are one draw (one for each material of the figure). Levels: the
    figure's own, plus simpler ones made on the same points wherever two are more than four times apart
    in triangles, down to about 500. A member is drawn at the coarsest level that has 0.15 triangles for
    each pixel of its height squared (about two pixels a triangle), and keeps a level a little past the
    step so none flickers between two. `crowd.lod = 0..2` forces one of the figure's own.
  - Members outside the camera's view (by a ball round each, and `reach` metres more for shadows) or
    past `far` are not sent at all. Their shadows are drawn by the shadow maps as any moving thing's,
    and only again when a member moved or stepped on in its move.
  - WebGL: the shader edit is the named look `'crowd'`. Passes that draw the whole scene with one material
    of their own (ambient occlusion's and reflections' normals) would stand every member unposed at the
    middle of the world, so a crowd draws nothing in them and then draws itself into the same picture
    with a material that knows the poses. The contact-shadow pass leaves crowds out.
  - WebGPU: the same as nodes (`crowd-gpu.js`), with each member's place and pose at the last frame
    drawn for SGSR 2 and motion blur. "Last frame" goes by the frames the view draws,
    not by `update()` calls, so a game on a fixed tick that updates twice between frames, or not at all,
    is still right.
  - 300 people and dogs walking in a field (software renderer): 750 draws, 1.35 million triangles and
    29 ms of engine time a frame with a skeleton each; 42 draws, 590,000 triangles and 2.3 ms as a crowd
    on WebGL (500 draws and 35 ms against 28 draws and 1.9 ms on WebGPU). Two people and a dog with three
    moves each are 370 KB of texture.
  - Not in a crowd: faces, hair strands and fur, hands onto things, feet planted on slopes, and hiding
    behind other things (every member in view is drawn). Skin is the plain material.
  - `node scripts/detail-test.cjs --page crowd [--webgpu]` draws a line of people and a dog posed by
    their own skeletons against the same line as members of a crowd, at each level (they differ in under
    0.1% of the pixels they cover), then a field of 300; `--bench` gives the numbers above. The square in
    the engine test scenes is the same comparison for a phone.
- Static batching (WebGL, by itself): small still things that share a material (crates, posts, rocks,
  walls) are merged into one mesh per material and area after about 1.5 s still, one draw call where
  there were dozens (Unity's static batching). A piece that moves, hides or changes material goes back
  to drawing itself that frame, so the game never has to know, and raycasts still hit the pieces.
  `mesh.userData.noBatch = true` keeps a mesh out; `__hd.batch = false` turns it off. WebGPU draws are
  cheap enough that merging measured slower there, so it stays off on WebGPU.
  Kit code that moves objects from one view's scene into another's (gs.tabletop does, between the 3D
  room and AR) calls `view.release()` on the view they leave first: it returns merged pieces, and
  ones waiting for a shader, to drawing themselves.
- Still scenery in render bundles (WebGPU, by itself; `src/kit/still.js`): for each thing it draws,
  three's WebGPU renderer works out every frame which shader, buffers and uniforms it needs and records
  the draw, about 30 microseconds a thing on the build machine. A render bundle is a list of draws
  recorded once and replayed by the graphics chip, where a replayed thing costs three only its uniform
  check. So a mesh that has kept still for about a second (walls, roofs, rocks, crates, lamp posts)
  joins the bundle of its 16 m area (a bigger one gets its own), and each area the camera sees is
  replayed whole (Babylon.js's snapshot rendering and three's `BundleGroup` do the same for a scene the
  game marks; here it is per area and by itself). Each frame every bundled thing is checked against how
  it was when it joined: the moment it moves, hides (or a parent does), takes another material or
  geometry, changes its material (`needsUpdate`), its triangles drawn, its shadows or its layers, or
  leaves the scene, it draws itself again that frame and its area is recorded again without it, so the
  game never has to know. One that changed waits longer each time before it joins again (1 s, then 2,
  4... up to 32 s more), so a mover never joins and a close-up material that flips now and then still
  comes back. Colours and other uniforms changed without `needsUpdate` keep working: three checks each
  replayed thing's uniforms as it would its own draw. A bundle is recorded again when the scene's
  lights, environment or fog change shaders, and when a texture it holds is destroyed or its bindings
  are made anew. Bundles are drawn after the sky (what doesn't test depth, or has a negative
  `renderOrder`) and before every other thing, so decals and see-through things land on top of them.
  Not in a bundle: see-through things, things with a `renderOrder` of their own (or in a group with
  one), things that don't write or test depth, skinned, morphing, instanced and batched meshes, the
  kit's twins and simpler copies (`gsLod`), objects with `onBeforeRender`, `frustumCulled = false`,
  and `mesh.userData.noBundle = true`. Shadow maps and draws with an override material draw one by one.
  An area is culled as a whole, so more triangles go to the chip (the town in the engine test scenes:
  about a quarter more) for about 10 to 20% less CPU time in its 3D draw. Areas are drawn nearest
  first, so what they cover further back fails the depth test before it is shaded. With occlusion on
  (`HD.occlude`), an area whose every thing is hidden behind others is left out; one hidden in part is
  replayed whole, its hidden things too.
  `__hd.bundle = false` turns it off; `HD.info.bundled` and `HD.info.bundles` count the things and areas
  in bundles last frame. The frame lab's Bundles button times the 3D draw's CPU and the chip with it off
  and on while a round plays. `node scripts/detail-test.cjs --page bundles --webgpu` changes a yard in
  every way a game changes things, then draws the town, village and street, each against every thing
  drawn by itself (the same picture to the pixel). WebGL draws as before (static batching does this
  job there).
- Less picture memory (WebGPU, by itself; hd3d-gpu.js): shadow maps hold depth alone (three r187 gave
  each a colour picture of the map's size that every shadow pass drew into and nothing read: 16 MB
  for a 2048 sun map, and as much again for the kit's kept copy), and the full-size effect steps after
  the scene pass (volumetric mix, depth of field, motion blur, the finishing pass under SGSR 2) take
  turns in two pictures however many there are, as the big engines' render graphs share memory between
  passes that never overlap (with depth of field and motion blur on, as Long Shadow has them, a
  full-size half-float picture less: 10 MB at 1080 x 2340). Not with `v.lens` or gs.fx3d's screen
  effects (pictures they keep). A sun's shadow map and the copy kept of it hold 16-bit depth, half the
  bytes of the 24 bits in 32 three makes (8 MB for a 2048 map where it was 16, and half of what every pass
  on it loads and stores): a sun's light is a box, so its depth runs evenly from near to far, 1.8 mm a
  step over a `follow()`'s 119 m against a bias of 48 mm. Lamps and spots keep 24 bits (a cone's depth
  crowds its steps up to the light). The effect steps' pictures (the bloom's ten, bounce light, screen-space
  reflections, the volumetric mix, depth of field, a real lens's last step, motion blur, gs.fx3d's screen
  steps, the sun shafts) hold a colour in 4 bytes a pixel where they held 8: `rg11b10ufloat`, floats of 11, 11
  and 10 bits with no fourth channel (it was always 1), where the chip can draw into that (most can; else they
  stay half floats). The volumetric light's one number takes 2 bytes and motion blur's fastest move a tile 4.
  In the town at 1080 x 2340 with depth of field, motion blur, beams and shafts on, those pictures go from
  19.1 MB to 9.5 MB, and every pass that draws or reads one moves half the bytes. The scene's own picture,
  GSSR's and traced reflections' keep four channels.
  The 3D canvas is opaque to the page while a view fills it, so the browser
  shows it without blending it over what is behind (AR views, which show the camera through it, turn that
  off for their own frames; `HD.info.canvas`). Depth is kept reversed in 32-bit floats on WebGPU, so far
  things that are close together stay apart: walls a metre apart are clean at 8 km with a near plane at
  10 cm, where they flickered from about 1 km (nothing for a game to do; `HD.info.depth`). `HD.shadowColour = true`,
  `HD.shadow16 = false` (both before a
  light's first frame), `HD.hdrSmall = false`, `HD.opaque = false`, `HD.shareTargets = false`, `HD.sendChanged = false`
  and `HD.oneWrite = false` (what moves is sent to the chip when it changes, in one call) put each back to
  compare; `HD.info.shared` counts the steps sharing. `node scripts/detail-test.cjs --page memory
  --webgpu` lists every picture the view holds by what it is for and when in the frame it is used,
  which could share, and draws the scene as before and as now: less memory, the same picture.
- Smaller meshes (by itself): the dense meshes the kit makes itself (people, creatures and their fur
  shells, crowds, a fused train, buildings, city blocks, real surface detail) keep what goes with each
  point in fewer bytes: normals in one byte a part (two on a fused train's paint, which is shiny enough
  to show the difference), colours as half floats, a point's bones and their weights in eight bytes
  where they took twenty-four, and a relief's points on a 16-bit grid. A person's points go from 84
  bytes each to 53 (how thin the flesh is and where it sits on the face's paint stay as floats), a
  relief wall is about half the size, and Long Shadow's meshes go from 39.9 MB to 29.6 MB, with
  pictures that match to within a few pixels.
  Places stay full floats everywhere but on a relief, so nothing moves. A game's own geometry is never
  touched. Reading a kit mesh's lists with `getX()` and the like gives the same numbers as before; code
  that reads `.array` straight off a person's or a creature's geometry now sees the small kinds.
  `__hd.slim = false` (set before the things are made) keeps plain floats, `__hd.slimmed` says what was
  saved, and `node scripts/mesh-memory.cjs <id>` lists a game's mesh memory by list and by mesh.
- On WebGPU, lights use three.js's clustered (Forward+) lighting: each pixel only adds up the point
  and spot lights that reach it, so `v.lampLights()` / `v.placeLamps()` light 8 times as many of the
  nearest lamps (up to 32) for about the same cost, and lamps coming and going build no shaders.
  Lights with shadows are drawn as before. `__hd.manyLights = false` keeps the old lamp count.
- `v.tone = 'aces' | 'neutral' | 'agx'`: which of three.js's tone mappers turns the light into
  screen colours. ACES (the default, the film look) pushes very bright colours towards yellow and
  white; Neutral (Khronos PBR Neutral) keeps colours true to the material, good for neon, paint and
  products; AgX (Blender's) keeps their hue in bright light and rolls off softly.
- `pbr(col, { tex, depth: .05 })`: parallax occlusion mapping on WebGPU for a `surface()` texture: the
  raised parts of its height layer stand up and hide what's behind them as you look across the surface
  (bricks, cobbles, planks, tiles), with no extra triangles. `depth` is in texture widths. WebGL keeps
  the normal map's shading. Use it on big flat surfaces seen at a slant, where it shows the most.
  It looks after itself far off: the relief flattens where a drawn pixel covers more than a few texels
  (it couldn't be seen, only crawl), and where the pattern itself gets down to a few pixels (a tenth of
  the texture is taken as one tile or brick) its bumps flatten and its colour goes over to the texture's
  average, so a tiled roof a hill away is a calm, even red and not a shimmer.
  `gs.models.relief(mesh)` makes the same height layer into real triangles instead (on WebGL too): see
  [Things made in code](#things-made-in-code-gsmodels).
- `pbr(col, { sss: true | { colour, power, scale, distortion, ambient, attenuation } })`: subsurface
  scattering for skin, wax, leaves, jade and ears against the light: light passing through glows out
  of the far side in `colour` (default a skin red). On WebGPU this is three.js's MeshSSSNodeMaterial
  (fast translucency, as in Frostbite); WebGL phones get a soft tinted rim in its place.
  That lets light through the whole thing, thick or thin. For something only thin in places (a head: the
  ears glow, the skull does not) add `thin: true` and give the mesh a `gsThin` attribute, two numbers a
  point: how thin it is there (0 solid .. 1 a sheet) and how open it is straight behind (0 something is
  in the way .. 1 clear). Light then comes through only where it is thin and has somewhere to come from
  (`back: .8` is how strongly), and the thin parts are left out of the shadow map, which is too coarse
  to tell an ear from the head a centimetre behind it. `gs.models.human` measures this by itself.
  With `thin` and `skin: true` (a real face: `gs.models.human` with `look: 'real'`) the light under the skin
  is worked out too, on WebGPU: soft and warm where the surface turns from the light (how fast it turns is
  read from the screen), pores and fine lines shading only the light that does not travel, and a two-lobe
  shine; `skin: .5` is half as much reach.
- Richer materials on `pbr()` (three.js's MeshPhysicalMaterial, the same on WebGL and WebGPU):
  `aniso: .9` (and `anisoDir` in radians) stretches highlights along brushed or turned metal, hair and
  satin; `film: 1` is a thin rainbow film (soap bubbles, oil, beetle shells, lens coatings);
  `glass: true | { thickness, ior, tint, distance }` lets light through and bends it (bottles, ice,
  gems; it costs a picture of what's behind, so keep it to a few things); `wet: .8` soaks a surface
  (darker, glossy, a water layer on top; `porosity` 0..1 for how much it darkens: stone 1, metal 0).
- `detail(big, fine, { times: 4, strength: .7 })`: mixes a fine `surface()` (pores, grain, scratches),
  repeated `times` over, into the normals of a big one, so a close-up keeps its grain without a huge
  texture. Give it sets without `repeat()`; the result has its own `repeat`.
- `v.flare = true | { strength, threshold, spacing, fade, tint, dirt }`: lens flare ghosts of what blooms,
  mirrored through the middle of the picture (the same maths on WebGL and WebGPU, `src/kit/bloom.js`),
  and lens dirt (smudges, dust and wipe marks drawn in code) lit where bright light falls on it.
  A ghost is a faint, soft blob, as on a real lens: it is read from the bloom's softer level, nothing
  wraps round from past the picture's edge, and the ghosts together never add more than a tenth of
  white, however bright the lamp (so a lamp near the middle of the view no longer draws a row of copies
  of itself). `dirt` (.5) is how dirty the lens is, 0 for none. Needs bloom; off by default.
- `v.film = true | 'film' | 'anamorphic' | 'old' | { halation, grain, grainSize, grainColour, fringe, streaks,
  streakLength, flicker, halationTint, streakTint }`: a film camera's finish, the same on WebGL and WebGPU.
  **Halation** (.3) is the warm red glow film gives round what is bright (light through the film and back off
  its base); **grain** (times the usual fine grain, 1.8) follows the brightness, most in the mid tones and
  least in deep shadow and highlights, comes in clumps of `grainSize` drawn pixels (1.5) and has a touch of
  colour (`grainColour` 0..1, .3); **fringe** is the lens fringing at the edges (.02; the view's usual is
  .012); **streaks** (0) smear what is bright sideways, as an anamorphic lens does, `streakLength` a part of
  the picture's width each way (.2); **flicker** (0) wavers the exposure from frame to frame like old film.
  `'anamorphic'` adds streaks, `'old'` heavy grain, strong halation and flicker; an object starts from
  `'film'`. Halation and streaks are made from the bloom's pictures, so they need bloom (the tiers that
  draw it); grain and flicker go on in the last pass, as the picture is shown.
  Off by default: each game picks its own look. Pair it with `v.lut = 'film'` and `v.tone = 'aces'` for a
  whole film look.
- `v.liveBounce = 'cascades' | 'screen' | 'voxel' | 'traced' | { kind, strength, res, box }` (WebGPU, high and ultra): light
  bounced off walls and floors onto what's near them, worked out every frame, so it follows a moving
  sun, a lamp switched on or a door opened (`v.bounce()` instead bakes it once, on every renderer).
  `'cascades'` (or `{ kind: 'cascades', strength, spacing, reach }`) is screen-space radiance cascades
  (`src/kit/hd3d-gpu-cascades.js`): probes on the surfaces on screen, in four cascades, each twice as far apart
  as the one below and looking four times as many ways four times further; each ray is marched over its own
  stretch and what lies past it is taken from the cascade above. Nothing is random and nothing is kept from
  frame to frame, so it has no noise, holds still on a still picture, follows the sun in the same frame and
  costs the same every frame. Light
  goes on bouncing: what the last frame bounced lights what this frame's rays meet, so a wall lit only by the
  floor tints the next with its colour. What is off screen doesn't count, as with `'screen'`. `spacing` (8) is
  the pixels between its nearest probes (more: cheaper, small things miss out; `HD.cascadeSpacing` pins it),
  `reach` (1) how far its rays go against the probes' spacing (a room 5 m across at 3 m from the camera is
  covered at 1). Checked by `node scripts/detail-test.cjs --page cascades --webgpu`.
  `'screen'` gathers nearby surfaces in view space from the scene colour, depth, normals and reflectance.
  The camera must see the source. Use `radius` (6 scene units by default) for the maximum reach. Each
  patch contributes by its area, orientation and distance. A midpoint check blocks obvious foreground
  leaks, though thin objects and hidden surfaces can still be missed. Reflected colour includes a bounded
  estimate of repeated diffuse exchange. No ray scene is built. The gather has at most 256 pixels on
  its long edge, with 5 samples per pixel normally, 10 at a cut and 32 when temporal spreading is off. Under pressure
  the governor scales it to 70% then 50% on each axis. A still camera keeps converged lighting and a
  reference gather, so changing a light or a material still changes the picture. The small targets
  total 32 bytes per gather pixel with spreading or 16 without. The scene's reflectance attachment
  uses another 4 bytes per drawn pixel when needed. `HD.info.ssgi` reports the gather size, samples
  and small target bytes. Frame Lab shows these separately from total frame cost.
  The `gs.hd.HD.screenBounce` flag lets streamed games guard this option on older apps.
  `'voxel'` is three.js's VXGI: the
  level is turned into voxels once (`res` along its longest side, 64; `box` a Box3 to cover only part of
  a big world) and light is traced through them in cones, so walls off screen and behind you count
  too; call `v.levelChanged()` after its big still pieces change. Moving things count where they stood
  when the voxels were made, so keep it for levels whose shape stays put. `strength` (1) scales it.
  `'traced'` (or `{ kind: 'traced', strength, box, spacing, res, rays, batch }`) is bounce light from the
  rays ray traced reflections send, on the phones and qualities that trace them (elsewhere none, or the
  baked `v.bounce()` where the game has one; `fallback: 'cascades'`, `'screen'` or `'voxel'` draws that one there in its
  place, and never on top of the traced light): a grid of probes, each relit every few frames by `rays`
  (64) rays into the traced copy of the level, so it follows the sun, lamps and doors, counts walls off
  screen and behind you, and bounces on and on (a white room fills with light). Over `box` the grid stays
  put (`spacing` 1.5 m between probes); without one it follows the camera, a quarter of it ahead (`res`
  [12, 6, 12] probes `spacing` 2 m apart), keeping what it found as it moves and fading out at its edges.
  `batch` (96) probes are relit each frame. Phones default to tracing off. With phone tracing enabled
  the grid uses at most 32 rays per probe and 48 probes per frame. This cap still applies
  if a test enables tracing on the phone path.
  Start with baked light or screen bounce on a phone. Reserve traced grids for small areas where
  dynamic light outside the camera view matters. Turning off the sun takes a couple of rounds. Moving things and
  people are not in the traced copy, so they take the light but don't bounce it. `HD.info.bounce` says
  what it holds; `HD.tracedBounce = false` turns it off. On a PC, a Mac or a handheld, past the grid the
  light cache takes over (`src/kit/hd3d-gpu-cache.js`, docs/kits/hd.md): a table on the chip of how much
  light reaches each patch of surface in the whole world, filled by its own rays from the camera; each
  pixel past the grid takes the light bounced onto its patch, so the shaded side of a street 100 m off is
  lit by its sunlit side, and the same table lights what traced reflections show behind the camera
  (`HD.lightCache = false` turns it off, `HD.info.lightCache` says what it holds).
- `v.farWorld = true | { from, every, res, slack }` (WebGPU): the far world drawn into four pictures
  round the camera, one looking each way, and shown from them instead of drawn again every frame. What
  is still and at least `from` metres off (150) goes in: plain meshes and plain sets of copies, opaque,
  not skinned, not moving. Each picture keeps its depth, so near things, people and anything far that
  moves are drawn live in front of it or behind it as the scene has them, and fog, see-through things,
  and the upscaler treat it as the scene. One picture is drawn again every `every` (6)
  frames, so light changes reach it within half a second or so. It stands in only while the camera
  stays within `slack` metres (a fiftieth of `from`) of where the pictures were drawn and doesn't zoom
  in past their sharpness (`res`, 1024 pixels a picture at most): walking on or looking through a
  scope draws everything live, and the pictures are drawn again where the camera settles. A far thing
  that moves is drawn live until it has kept still a while; `mesh.userData.noFar = true` keeps one live from the start,
  and `userData.hollow = r` says a mesh has nothing within `r` metres of its middle (gs.outdoors'
  `horizon()` ring says so itself). Shadows, reflections and occlusion culling see the far things as
  before. For a nest over a valley, a lookout, a castle wall: a view that keeps still. `HD.info.far`
  says what it holds and why it is off; `HD.farWorld = false` draws everything live. WebGL draws
  everything live.
- `v.fog3d = { density, height, falloff, far, colour, glow, ambient, strength, noise, wind, lamps }`
  (WebGPU, high and ultra): fog that light really travels through, kept in a grid of small boxes fitted
  to the view (froxels, as in Frostbite and Unreal) and worked out each frame on the graphics chip. The
  sun lights it through its shadows (dark under a roof, bright in the gaps between pillars), the
  nearest 8 lamps glow in it, and every material reads it at its own place, so glass and particles are
  fogged right too. `density` per metre (.03), lying thickest below `height` (0) and thinning by
  `falloff` (.15) per metre above it, out to `far` metres (60); `glow` (.4) is how much more it shines
  looking towards the light; `noise` (.5) makes it patchy, drifting with `wind` ([x, z]). A plain
  `bg` colour behind isn't fogged, so match it to the fog or use a sky. WebGL keeps the view's own fog.
- `v.oit = true` (WebGPU): order-independent transparency, three.js's weighted blended OIT (McGuire and
  Bavoil). See-through things (normal blending, not glass with `transmission`) blend right whatever
  order they're drawn in: glass behind glass, panes passing through each other, smoke in water, with no
  popping as they move. WebGL sorts them back to front as before. Costs an extra pass; off by default.
- `gs.hd.panel(colour, intensity, w, h, { glow })`: an area light, a glowing rectangle (window, TV,
  striplight, softbox) with the soft, stretched highlights a point light can't make (three.js's
  RectAreaLight, both backends). It shines out of its front (-z): place it and `lookAt` the target.
  `glow: true` also shows the rectangle. No shadows (add a `spot` for those); its tables load the first
  time a game makes one, and it lights up a moment later.
- `v.lut = 'film' | 'bleach' | 'noir' | 'sepia' | 'warm' | 'cold' | 'faded' | 'vivid' | 'night'`: a colour
  look, the way films grade their pictures (a 3D lookup table on the finished colours: one texture
  read, three.js's LUTPass maths and Lut3DNode). Also your own recipe, `v.lut = (r, g, b) => [r, g, b]`
  with screen colours 0..1 (made once), or the text of a `.cube` file pasted into the game as a
  string. `v.lutAmount` (1) blends it in; `gs.hd.lut(look)` makes the table to swap between.
- `v.autoExposure = true | { amount, min, max, speed, darken, key }`: the eye adapts, like walking out
  of a bunker into sunlight: it dazzles a moment, then settles. A light meter reads the picture every
  few frames (read back without waiting) and the exposure drifts so the scene's brightness stays near
  how it looked when it was turned on (or near `key`, a mid grey such as .18). `amount` (.7) is how
  much of the change the eye makes up, `min`/`max` (.4 / 2.5) cap it, `speed` (1.2) brightens and
  `darken` (3) dims, per second. `v.eye = null` measures afresh (a new level). Off by default.
- Bumpy surfaces made with `surface()` don't sparkle in the distance: each smaller copy of the
  roughness map is made a little rougher by how much the bumps under it disagree (Toksvig specular
  anti-aliasing, as in Filament and Unreal). three.js already does the same for curved shapes.

Shaders are compiled up front: the first `render()` calls `v.warm()`, which compiles every material
in the scene, including hidden ones, with shadows on and off. If you build new geometry or
materials later (a new floor), build it while the screen is faded out and call `v.precompile()`: it
compiles the new shaders in the background and resolves when they're ready, so fade back in then
(`v.warmed = false` also works, but compiles everything on the next frame at once, which is a stutter).
Anything that still needs a new shader mid-round (a new kind of thing, a swapped material) doesn't
stop the frame either: it waits, hidden, for a frame or two while its shader builds in the background
(three.js's `compileAsync`: WebGPU's async pipelines, WebGL's parallel shader compile), then appears.
It waits at most `__hd.holdMs` (500 ms); a mesh drawn in clusters (cluster detail) is drawn whole until
its clusters' shader is built, however long that takes. Mark something that must show on its very first frame (the
player, say) `userData.noHold = true`; it then builds in the frame as before. `__hd.hold = false`
turns waiting off; `__hd.info.held` says how many things are waiting. `node scripts/shader-hold.cjs
[--webgpu]` measures the difference.
On WebGPU a shader is built for the picture the scene is drawn into (its layout is part of what three.js
keeps a shader under), so the background builds are made for that picture and a frame finds them. What
the frames have not drawn yet (a muzzle flash that is switched off, the wall behind the camera, the next
room) is built too, one kind of thing at a time for about 3 ms a frame over the view's first frames, so
turning round or switching a thing on mid-round does not stop a frame: `v.shadersLeft` says how many
things are still to look at (a loading screen can wait for 0), and `v.precompile()` waits for them once
the view has drawn a frame. They are taken nearest first, and what the camera carries (a first-person
rifle) before anything else. three keys a lit shader by the scene's lights, sky light and fog too, so when
those change to a setting the view has not had before (a game's next level, set up under its loading screen),
the hidden things are built again for it, and one that shows before its turn waits for its shader. Two things
of one material and shape are two shaders to three when one takes shadows and the other does not, and the kit
tells them apart the same way. A shadow is drawn with a shader of its own for each kind of thing that casts
one (its skinning, its bones, its own shape and cut-out nodes), so each kind's shadow shader is made on the
view's first frame and while a round gets ready under the loading screen, by drawing everything that casts a
shadow once into a tiny stand-in of each sun and spot light's map, hidden things and a person's other levels
of detail too (`v.shadowAhead`); what comes into the scene later is done the same way a few kinds a frame. Before a view's first frame that picture is not known yet, so `v.prepare()`
there only gets textures and the canvas's own shaders ready and the first frame builds what it draws.
The shader-hold script fails on WebGPU if a pipeline or a shader's text is made in the middle of a frame
for a thing switched on, turned to or added, or for anything at all after a view's first frame.
What a round still makes in play (an explosion's sparks, the next room's lamps) is noted, game by game, on
the phone (`src/kit/pipes.js`, as Unity's PSO tracing and Godot's shader baker do): the next time the game's
card comes up, those pipelines are made in the background while the card is on screen and under the loading
screen, and three's own ask for them in the round finds them made (the chip keeps one made pipeline for every
ask with the same description; three writes some shaders a little differently from one launch to the next, and
those are still made in play). Nothing for a game to do; a game played more than its first round gains most. `__gs.pipes.stats()` says what was noted and made ahead, and `node scripts/shader-replay.cjs [ids]`
plays a game twice in two launches of the browser and checks the second made ahead what the first made in play.
`__hd.info` reports `{ calls, tris, cpu, shadows, upscaled, backend, still, refl }` for the last frame (`refl`: `'traced'`, `'screen'` or `''`, the reflections it drew). The 3D frame is rendered at the tier's pixel count (and lower while the phone struggles), then upscaled to the card's full resolution with **Snapdragon Game Super Resolution 2** (Qualcomm's temporal upscaler, `src/kit/sgsr2.js`): the camera is nudged by a fraction of a pixel each frame and each new small frame is blended into the full-size picture of the frames before, moved by the camera's own move. That gives a sharper, steadier picture than one frame can, and it also runs at full size as anti-aliasing (grass, leaves, wires and thin poles stop shimmering; FXAA is off then). Things that move fast across a still camera can leave a short soft trail (there are no per-object motion vectors), so a view can set `v.upscaler = 'sgsr1'` to use **SGSR 1** (`src/kit/sgsr.js`, one frame, edge-aware sharpening). AR views and frames with screen-space reflections use SGSR 1 too, and `HD.upscaler = 'sgsr1'` switches every view. `HD.upscale = false` shows the plain stretched picture for comparison, and `node scripts/upscale-compare.cjs` scores plain, SGSR 1 and SGSR 2 against a supersampled picture (`--webgpu` for the WebGPU path, which has its own TSL versions of both). SGSR 2 has two changes of ours to Qualcomm's upscale pass, on WebGPU (`hd3d-gpu.js` `sgsr2Gpu`) and on WebGL (`sgsr2.js`): the history is read sharply (Catmull-Rom) instead of bilinearly, which was softening it a little every frame the camera moved, and a pixel that stays put lets its history count for more (up to four times), so a still picture shimmers less. `__hd.sgsrTune = false` draws it as it was, and the comparison draws both and fails if ours comes out worse. In the app ours is called **GSSR** (Game Scroll Super Resolution; the code keeps `sgsr2`). GSSR also has two of AMD FSR 3.1's tricks (MIT, FidelityFX SDK), on both backends: thin things (a ridge in brightness one small pixel wide) gain a **lock**, which keeps their history where this frame's few pixels missed them, and a **flicker hold**: a small pixel whose brightness goes up, down and up again (it matches one of the three frames before last better than last frame, on the same side) keeps its history once it has settled, as FSR's luma instability does. Measured with the comparison, camera still after 80 frames: thin things flicker 14% less (1.06 to 0.91), a moving box 3% less, no worse anywhere from a fresh start. Two more are built and measured but left off, as switches for tests: FSR 3.1's **disocclusion** (from last frame's depth, a jitter step apart) cut a settled picture's thin flicker by a quarter but made a fresh start's thin things 40% further from the true picture, and its **shading change** (the change in brightness of a patch since last frame) only stopped a moving light's trail when made so strong that jittering thin things flickered three times as much. `__hd.sgsrFsr = [clip, locks, own depth, unsettle, shading, flicker, gate]` sets them for a test (`sgsr2.js` `FSR_X` has the defaults; the comparison's `sgsr2-x0100011` modes are the same digits). GSSR also has a **learned blend** (`src/kit/gssr-net.js`): a small network (17 inputs, layers of 16 and 12, written into the shader as plain sums, about 500 multiply-adds a small pixel) decides, pixel by pixel, how much of the history to keep, how much raw history to keep outside the colour box, and how far to pull this frame's colour toward the box's middle, on top of the hand-written blend (its last layer starts at zero, so an untrained net draws the hand-written one). It sees what the hand-written blend sees (how far the pixel moved, depth change, how far the history sits outside the box, the box's size, how settled the pixel is, the subpixel offset, the lock) and was trained on the engine's own scenes against the same pictures drawn at twice the size: `node scripts/gssr-train.cjs --out dir [--seeds 60] [--net w.json]` draws scenes and writes samples (a round with `--net` draws with that net, so it learns from its own mistakes), and `python3 scripts/gssr-train.py dir [dir2] --out w.json --write` trains (numpy only) and writes the weights into `gssr-net.js`, checking itself on scenes it did not train on. Training also counts any change to a still pixel beyond the hand-written blend's change as a cost, so it does not buy accuracy with shimmer. On WebGPU, on scenes it never saw at 1.5x from a fresh start: a textured still picture 6% closer to the true one (4.99 to 4.71) and shimmering 43% less, a still plain one shimmering 43% less, a moving camera 6% closer, a moving box 2% closer, thin things 8 to 14% further off (the locks and flicker hold still apply), about 5% more upscale time in the software renderer. It is on for WebGPU and off on WebGL: it was trained with each thing's own motion, which WebGL's GSSR does not have, and there a moving box's trail came out 30% longer. `HD.gssrNet = false` draws the hand-written blend everywhere, an object (weights as the trainer writes them) uses that net on both, and `HD.info.gssrNet` names the net drawn (`''` for none). Building it found a bug in the locks: they were made in a lazily-built shader function and never written, so on WebGPU FSR 3.1's locks only started working with this change. On WebGPU, textures under SGSR 2 are read as the screen's size would read them, not as the small picture does (a mip bias of log2(drawn width / screen width), the value FSR 2 and DLSS ask for too): the small picture's mip level is too soft for the screen it is built up to, and the jitter and history settle the finer detail. WebGPU samplers have no bias, so each texture's node is given one through three.js's hook on the renderer's context (`hd3d-gpu.js` `sharpMips`), with no shader patched and nothing added to the cost of a texture read: every standard material's maps get it, and the kit's own shaders that read textures elsewhere (parallax, scattered and position-laid recipes) scale their gradients to match. On the comparison's textured scene the picture came out 8 to 9% closer to the true one at 1.5x and 10 to 11% at 1.8x, with a little more flicker when nothing moves; half a mip level sharper again was closer still with more shimmer, so it stops at the usual value. (Scaling every texture's uv gradients instead was 11 to 16% closer, but explicit gradients are a slower kind of texture read: 15 to 20% of a frame in the software renderer, not measured on a phone, so the bias it is. three has no hook for a bias, so it is handed to the texture's node for the one read three makes after asking for gradients; if a three.js update changes that, textures go back to being read as drawn and the comparison's textured runs fail.) `__hd.mipBias = false` reads textures as drawn (a number adds that many mip levels on top). WebGL keeps the textures as drawn: WebGL 2 has no sampler bias, and the only other way is patching three's shaders. The 2D HUD is always drawn at

**Only the detail that shows** (WebGPU, `src/kit/detail-size.js`, `sunmask-gpu.js` `BUSY`). While GSSR is already building the picture up (the drawn picture under 90% of the screen's width), every twelfth frame a 32 × 32 read of the finished picture says how much fine detail it holds: each pixel against its 2 × 2 block, each 2 × 2 against its 4 × 4. Real pictures lose detail by a power law from one size to the next, so those two numbers foretell how much a smaller drawn picture would lose (in dB, against a target of 38), and a soft picture (fog, night, a plain wall close up) is drawn smaller, in steps of a tenth, down slowly and back up at once. Detail that doesn't fall off with size (brick at the pixel's own size) has no power law to go by, and the size stays. It never draws under the tier's least pixels or upscales more than 2.5 times each side; `HD.info.detailSize` is `{ k, want, db }` (null when it isn't sizing) and `HD.detailSize = false` turns it off. On the village test scene the foretold loss matched the drawn one to 1 to 2 dB where the gate lets it size. **Visual masking** uses the last frame too: a busy patch hides noise (the eye's threshold for a pattern rises with the contrast around it, as (C/c0)^0.7), so where the last frame at an eighth of its size is busy, contact shadows march fewer steps (12, at least 6) and soft sun shadows take fewer taps (at least 3 finds and 4 filters, only while their taps turn under GSSR's history). `HD.mask = false` turns it off.

**Half precision (WebGPU).** On a graphics chip that has half precision (WebGPU's `shader-f16`: most phones' chips), the kit's own passes work their colour maths in 16-bit numbers, which take half the room in the chip's registers and run up to twice as fast on phone chips: SGSR 2's upscale, the sharp picture reads in SGSR 2's history, smoke and fire (`gs.gas`), and the grade and sun glare. Places, depth, motion and texture positions stay in full precision. Qualcomm's own SGSR 2 shader works its upscale this way too (and the WebGL version, `sgsr2.js`, already did). three.js's shading language has only full-precision numbers, so these are WGSL functions in `src/kit/half.js` `halfFn`, written once: compiled with `f16` where the chip has it and with `f32` everywhere else (the build machine's WebGPU has none, so its pictures test the same maths in full). As WebGPU starts, each one is compiled on its own in half; one the chip won't compile is drawn in full and named in `HD.info.half` (`'half'`, `'half (but not: ...)'`, `'full (switched off)'`, `'full (no half on this chip)'`). `HD.half = false` draws everything in full (the frame lab's A/B and Half check switch it to compare pictures and the chip's time). Left in full on purpose: volumetric light (its march is mostly places in metres, which stay full anyway, and at the strongest `glow` the bright ring round a light came out 10% off in half), light shafts (reads, not maths: half saves nothing there), and three.js's own passes (AO, reflections, bloom: changing them means patching three's shaders). `node scripts/half-check.mjs` compiles every half function with naga in both precisions.
full resolution on top. `v.onTier(T => ...)` lets a game react (for example `spotLight.setTier(T)`).

Rules of thumb:

- Merge level geometry (walls into one mesh per material) and use `InstancedMesh` for repeated
  props. Aim for a few hundred draw calls at most.
- Hide things beyond the fog distance.
- Never create your own `WebGLRenderer`: phones allow only a few WebGL contexts. All Next Gen
  games share one, and the Classic kit has its own.
- Build textures once per game module (lazily, on first draw), not per round.
- `window.__hd.force = 0..3` pins a tier for tests and screenshots.

## Light on fixed surfaces

On either renderer, a small set can reuse the geometry it already has. A surface light
divides the floor and walls into patches, finds which patches face one another and checks
whether each pair has a clear line through the room. It stores the fractional transfer for
each visible pair. A change of lighting sends colour along those connections. The result
goes into a small linearly filtered light map on each receiver. A normal camera move needs
no new transfers, histories, screen reads or rays. The part of a red wall outside the picture
still colours the room.

```js
const light = v.surfaceBounce?.({ sun, spacing: .6, strength: 1, bounces: 2, ambient: .12 });
light?.add(ground).add(wall, { face: '+z', albedo: '#c0392b' }).block(crate);
```

Here `ground` uses PlaneGeometry, `wall` uses BoxGeometry and the directional light is `sun`.
Register everything before the first draw. The view owns one set. Leave the guard on streamed
games. Every receiver needs its own standard or physical material and an unused light map.
For a box choose a local face facing the lighted room, keep the geometry unique and leave
`uv1` free. The other faces read a dark guard column. Each box also casts a shadow in the
transfer calculation. Planes and surface colour maps use their usual UVs.

- `spacing` is the approximate patch size in scene units. The limit is 12 receivers and
  320 patches in total. Begin with a few large, plain surfaces. The table is built on the
  first draw and its setup time grows with the number of pairs and blockers. Frame Lab
  reports the table and light map sizes separately. The table uses four bytes per link
  plus four per row. The first ten bits of each entry locate the patch's RGB values.
  The other 22 hold its share of the light. Patch data, working arrays and ordinary
  object overhead are additional.
- `bounces` is zero to three. Two usually suffices for a room. Set a representative
  `albedo` for patterned surfaces. Otherwise light uses the material's base colour. The
  calculation follows changes to that colour, emission and the directional sun. Set
  `light.strength` to scale the result. Direct light, texture detail and specular reflections
  remain with the material. Moving objects receive their usual scene lighting.
- `block` accepts a world Box3 or a mesh, approximated by its world bounding box.
  Use `light.invalidate()` after moving a blocker. Keep receivers fixed. Thin features,
  angled blockers and very fine shadows can be lost at this scale. `light.remove()` frees
  the maps and restores the material and second UV channel.
- A shallow luminous liquid can supply the light itself. Use `bounces: 0` and
  `light?.add(ground).fromFluid(ground, fluid, { height: .3, reach: 1.6, intensity: 6 })`.
  The ground spans XZ. Each drop contributes its volume to the four nearest cells. Light
  spreads only to nearby visible patches. The existing simulation snapshot supplies the
  positions, with no extra GPU readback. `height` sets source height over the floor,
  `reach` limits its influence, `depth` sets the depth scale for brightness and `colour`
  defaults to the fluid's colour. This intentionally projects falling drops too. Lava Gate
  shows it in a shallow channel. A tall waterfall needs a different model.

Run `node scripts/detail-test.cjs --page surfaces` and again with `--webgpu`. For the effect
of moving or changing light and the cost of different methods use
`CHANNEL=chrome node scripts/detail-test.cjs --page lighting --webgpu`. Repeat with
`--q late` for a lower sun, another view and a moved crate. The script compares a wide
and cropped frame to a settled grid. Its matched result fits one overall brightness factor
on the wide picture and reuses it for the crop. The grid is a useful reference with its own
errors, especially near occluders.

### Finite tracing for a small room

When the device can already trace, `v.liveBounce = { kind: 'traced', box, spacing: .5,
rays: 32, batch: 48, rounds: 8, fallback: 'screen' }` gives a fixed room a limited period
to build lighting. `box` is a Box3 covering the set. After eight complete rounds with
stable geometry, the room keeps just its probe atlas. The tracer and temporary pictures are
released when no other effect needs them. Turning the camera leaves the atlas intact.
The view restarts the work if the sun changes materially or the environment is replaced.
Call `v.levelChanged()` after editing the room, changing other lights or changing an
environment in place. Use the continuously updated mode for moving light or dynamic geometry.

`rounds` applies only with a fixed box and is bounded at 64. Omitting it or setting zero
keeps continuous updates. The finite mode skips the world light cache by default. Set
`cache: false` to skip that cache on a continuous grid too. Reflections can still request
their own cache. Neither setting enables ray tracing on a device. Phones keep tracing off by
default. On a phone that does trace, the grid is limited to 32 directions and 48 probes per draw.
Each direction may need an additional visibility test. Initial scene construction still costs
time and memory. Check on a target device before choosing this path.
`CHANNEL=chrome node scripts/detail-test.cjs --page fixed --webgpu` checks the finite run,
release, sun change, an explicit edit and fallback.

## Frame rate

A 3D game (Next Gen, AR, Board) runs at a **locked** rate on a phone: 60 frames a second, or 30. Every frame is
drawn; none are made between (`src/kit/speed.js`).

- **60** is where a phone's 3D game starts (a low phone's at 30), on a 60 Hz screen and on a 120 Hz one.
  A phone never picks 120 for 3D by itself: on 120 the Fold 8 got hot within minutes and then stuttered.
- **30 by the maker:** `fps: 30` in a game's definition locks it at 30 on every phone (a heavy scene
  that should look its best and never try for 60). `fps: 60` is the default and need not be written.
- **Holding 60:** while frames come late it is the picture that gives, not the rate: an effect drawn
  smaller, then the final picture or the 3D's own a step smaller, then one tier lower from the next
  round (above). Once the lower tier is waiting for the round's end and frames are still late, nothing
  else can give before then, so the rest of that round plays at a steady 30 in place of a 60 that
  stutters (`speed.js` `holdRound`; not remembered: 60 is tried again on the lower tier).
- **30 where the phone can't hold 60:** on the lowest tier with every size step taken, the game steps
  to 30 (`stepDown`) and **keeps it**: it does not climb back to 60 when frames turn easy (`stepUp`
  is false for a phone's 3D game), because a rate that goes back and forth is not a locked one. At 30
  the picture and the tier climb back as far as the frames allow. The step is remembered for that game
  for a day (with the tier and sizes it settled on), then 60 is tried again.
- **The player's pick:** Settings › Frame rate (Auto, 30, 60, 120) pins a rate for every game and wins
  over the steps; a game never runs above its own `fps`.
- **Heat and battery saver** lower a phone's picture (above), not its rate. A laptop on its battery plays 3D near 60.
- **A computer** runs 3D at its screen's rate ('mid' and 'low' computers near 60 and 30) and steps by
  whole refreshes, down and back up. A top games handheld holds 3D to 60; a mid one plays as a phone.
- **2D games** run at the screen's rate on a phone (60 on a low one) and step 120 to 60 and back.
- **The screen's rate:** phone screens pick their own rate (LTPO screens like the Fold's step between
  120, 60 and lower) and a web page can't ask for one, so the app asks through `plugins/screen-rate`
  (`src/kit/screenrate.js`, Android) while a round is played: the slowest rate the game's frames fit
  evenly, never below 60 (a game at 60 or 30 asks for 60, which saves battery; a 2D game at 120 asks
  for 120). Between rounds the phone decides. It's a wish: Samsung's Motion smoothness, battery saver
  and Game Booster can still overrule it. On iPhone the web view draws near 60 frames a second on
  120 Hz ProMotion screens; the plugin turns that off with WebKit's own switch (private API, so
  `GSHighRefreshWebView` = NO in `ios/App/App/Info.plist` puts the cap back if App Review objects).

## Multi-touch

Next Gen games use two thumbs. Input callbacks get a pointer id: `down(x, y, id)`,
`move(x, y, pressed, id)`, `up(x, y, id)`. The pattern used by all three games: the first finger is
the movement stick; a second finger (or a finger on the other half of the screen) is the aim, look,
fire or nitro control. Keep a single-finger fallback so the game still plays with one thumb.

## Writing a Next Gen game

```js
import gs from '../gamescroll.js';
const { HDView, Particles, pbr, rbox, surface, spot, THREE } = gs.hd;

let v;
function setup() {
  v = new HDView({ bg: '#06080c', fog: .07, env: .15, amb: .15 }).lampLights(9);
  const torch = spot('#fff1dc', 22, 16, .5); v.scene.add(torch, torch.target);
  v.onTier(T => torch.setTier(T));
  // add meshes to v.scene; move v.cam yourself (it is a PerspectiveCamera)
}
// in draw(c): move things, v.placeLamps(...), then
v.render(c, W, H);
// ...then the 2D HUD on top
```

Game definition:

```js
export default {
  id: 'my-game', title: 'My Game', tag: 'Next Gen · Shooter',
  retro: true, era: 'nextgen', pal: 'grape',
  w: 300, h: 300, maxW: 600, maxH: 420,   // fluid: the camera adapts to any shape
  goal: 1500, hint: '...', make,
};
```

Check it with `node scripts/sweep.cjs my-game` (long random play at odd sizes) as well as the
usual smoke and fold tests.

**The loading screen after Play.** A Next Gen, AR or Board card in the feed is only a picture: the game
as it looked at the end of its last round on this phone (or a cover for one never played), with nothing
of the game made, drawn or built while the feed is scrolled. Play does not start the round at once: the
app puts a loading screen over the card, makes the game (`make()`, on the first Play), runs your `reset()`, draws the round's first frames under
the cover, runs your first `update()` there once, and starts the round when the shaders for all of
that are built and the frames come on time (usually well under a second; "Play again" mostly shows
no loading screen at all). There is nothing to call. Two things follow for the game: make what the
round needs in `reset()` or in the round's first `update()`, not a few frames later, or it is built
in front of the player after all; and a sound or a spoken line started in the very first `update()`
is heard a moment before the cover lifts, so start those from the first touch (`gs.rounds.Ready`)
or a beat into the round.

**Full screen.** Every Next Gen card has a full screen button on its bezel. In full screen the
frame, caption and buttons go away and `maxW` / `maxH` no longer cap the size, so `resize(w, h)`
can hand you anything up to 2.4 : 1 either way (about 300 × 666 on a tall phone, 666 × 300 on its
side). Keep the HUD anchored to the edges of `W` × `H` and it just works.

## Reflections and contact shadows

- `v.reflect(floor, carBody)` marks shiny surfaces for reflections. On WebGPU they're drawn
  on the high tier (at half size) and ultra; on WebGL on ultra only (tests and `HD.force = 3`:
  play stops at high). On other phones those surfaces keep their normal look, so mark the few that
  matter (a wet floor, a polished hall), not everything. A rougher material reflects less sharply.
  A marked thing that draws its own reflection (a planar mirror) sets `userData.gsReflect = false`; while no
  marked thing has it true, the reflection pass is left out of the frame (it comes off a few seconds after the last).
- `v.mirror(ground)` makes flat ground's puddles mirror what stands round them: the scene drawn a second
  time, small, from the camera turned over in the ground's plane (cut at it), laid on where the weather's
  puddles, the soaked band round them and the water in painted ground's joints are, bent by ripples and
  rain rings and blurred as rough as the water is. For phones that don't ray trace reflections (there the
  ground is traced instead), medium tier and up (every other frame on medium), only while something is
  wet, the camera above the ground. It costs a second pass of the scene at a third to a half of its size
  each way, so it is for level ground the player looks across (a yard, a street, a square), not for
  every floor. `gs.outdoors.Ground` does it for its own ground (`mirror: false` to leave it off); `{ y }`
  gives the plane's height when the meshes' top is not it. `__hd.mirror = false` turns it off;
  `__hd.info.mirror` says its size and whether it drew.
- **Ray traced on the best computers.** On phones those reflections are worked out from the picture
  itself (screen-space), so a floor can only show what the camera can also see: nothing above the top of
  the screen, behind the camera or hidden behind something else. On the best computers and games
  handhelds (the `top` class, on WebGPU) each shiny pixel sends a ray through a simplified copy of the
  level instead, kept on the graphics chip, so a polished floor shows the ceiling and a mirror shows the
  room behind you. Phones trace too once the phone tour's ray tracing runs show it holds a game's 60 there
  (`__hd.tracePhones = true` tries it: Rob's Fold 8, 2026-11-23, drew the engine test hall ray traced in
  25 ms of the chip's time a frame, against 11 with reflections from the screen); a phone that traces sends
  half as many rays (Ray Regeneration makes up the rest from the frames before) through a copy of 100,000
  triangles. There is
  nothing to call: `v.reflect()` is the same, and the game looks the same on every other phone, less
  what only a ray can find. What to know:
  - The copy holds the level's solid meshes: its still things together (up to 300,000 triangles; bigger
    levels are simplified to fit, the smallest things left out last), and each moving thing as a block
    of its own that is placed every frame (up to 128 of them). A thing that starts to move is noticed
    within a third of a second; say so up front with `mesh.userData.moves = true` (a door, a lift, a
    car) and its reflection never lags. Adding, taking away or reshaping still things has the copy made
    again in the background (a second or so later, and not more often than every 1.5 seconds).
  - People and animals (skinned meshes), sets of copies (`gs.props`, crowds), see-through and cut-out
    things are not in the copy. They still show in reflections where they are on screen, the way they
    always did.
  - What a ray hits is coloured from the picture where the camera can see that spot too. Where it
    can't, it is lit simply: the sun (from the sun's shadow map where that covers the spot, `__hd.traceSunMap`;
    elsewhere with a shadow ray), the sky's light, the eight nearest lamps and
    its own glow, in the material's colour (a texture counts by its average colour). So keep things
    that matter in a mirror plainly coloured, and don't expect to read a poster in one.
  - `mesh.userData.noTrace = true` keeps a mesh out of reflections altogether.
  - Two cheaper ways, off until a phone's own times show they pay (the tour's Ray tracing only runs both):
    `__hd.traceScreen` follows each ray over the picture first and sends only the rays that find nothing
    there through the copy (in the engine test hall on the build machine: half the rays found that way, the
    reflections 10% quicker, the picture nearly the same; a thing seen at the picture's edge can differ a
    little), and `__hd.regenLite` = 2 leaves out Ray Regeneration's catch-up taps where a pixel knows little
    yet (17% quicker there, and in the tests' yard as near the truth as with them; a thing that moves away
    leaves its reflection a little slower). `regenLite` 1 skips its side reads of the history instead, 3 both:
    those are for tests, they leave rough floors noisier and a thing that moves away lingers in them.
  - Reflections are sharp on smooth surfaces and soften with roughness and with distance; from a
    roughness of about 0.65 a surface shows none.
  - **Ray Regeneration.** The rays are sent for a quarter of the picture's pixels, and what they find is
    made into a full-size picture from this frame's rays and the frames before (our own take on what AMD
    calls Ray Regeneration and Nvidia Ray Reconstruction, done in a shader with no trained network, so it
    runs on a phone). Each frame the rays start somewhere else inside their pixels, and a rough surface's
    ray goes one way of the cone of directions it reflects; every pixel keeps the reflection it has
    gathered and finds it again where that reflection was last frame (a thing seen in a mirror moves as
    if it stood behind the mirror, as far behind as the ray went). So a mirror comes out at the
    picture's full size with smooth edges where half-size rays showed steps, and a rough surface's blur
    is the real one, sharp where the reflected thing touches the surface and softer the further off it
    is, where it used to be a blur of the picture. A mirror's history is held to what this frame's rays
    saw round the pixel. A rough surface's rays are a noisy few, so what it has
    gathered is also smoothed a little over the pixels round it each frame (never wider than its own
    blur, and over the blur's own shape: on a floor seen at a low angle a pole's reflection is a streak
    toward the camera, not a smudge), and is let go only when this frame's rays are further from it than
    they usually are there: a thing that leaves a reflection is gone from it in a frame or two, and a
    frame whose rays all missed doesn't throw the reflection away (that showed as specks). What a rough
    surface keeps is what its rays found, apart from the sky the rest of them missed into, and it is
    found again by how far off the things found are. While the camera moves it keeps only as many frames
    as those things take to part from the sky behind them by the surface's own blur (longer, and a
    near thing's reflection trails behind it, too strong). A surface only a little rougher than a mirror
    (roughness 0.07 to 0.22: polished stone, a wet street) has a blur just a few pixels wide, too narrow
    for scattered rays to be smoothed in: there the rays go nearly straight, as a mirror's, and are
    shared between pixels over the blur's own shape, its history kept as a mirror's is (scattered, they
    showed on a phone as grain round every bright thing in the floor). The sharing follows the real
    blur: most of it close in, a few rays from much further out for the wide faint glow round a bright
    thing, along the floor toward the camera as far as the blur runs, and never further from a thing
    than the blur is wide where the thing is (a ball just over the floor stays sharp in it). Against a reference with a ray for every
    pixel the error is about a seventh of what it was with the camera still, a little over a quarter at a walk
    and a third moving fast, with fewer specks than the old pass in each; a moving camera leaves a
    fine grain on rough surfaces and thin reflections (a pole's) a little faint, and when a thing jumps
    aside the soft glow round its rough reflection takes about twenty frames to follow. `__hd.regen = false` puts
    the old pass back; `__hd.traceScale = .35` sends half as many rays, which still measures closer to
    the reference than the old pass did with all of them.
  - `__hd.traced = false` turns the tracing off (screen-space reflections then, as on other phones),
    `true` forces it on wherever the chip can; `__hd.info.trace` says what the copy holds
    (`{ tris, was, things, movers, other, left, ms, mb }`) and `__hd.traceShow = true` draws the copy
    itself. A chip whose driver won't take the tracing goes back to screen-space reflections by itself:
    one that refuses the shader in its first frames, and one whose whole WebGPU device is lost while
    reflections are ray traced (`src/kit/trace-guard.js`). After such a loss the tracing is off for the
    rest of the session whoever asks, and by itself on that phone until the app is updated
    (`__hd.info.traceOff`: `'lost'` or `'before'`; `__hd.traceAgain()` in tests forgets it).
  - Checked by `node scripts/detail-test.cjs --page traced --webgpu`, `--page regen --webgpu` (Ray
    Regeneration against the reference) and the kit test (the copy's lists
    are walked there the way the shader walks them, against three's own ray caster). On a phone: the
    **Hall** in the engine test scenes, which is walked with Ray Regeneration off and then on. On a
    Galaxy Z Fold 8 (15 November, 907 x 1434 drawn) it took about 2 ms more of the chip a frame than
    the old pass (18.4 against 16.9 ms; 49 against 52 fps); the polished floor's grain seen in that run
    is what the paragraph above mends, and the mended floor has not been seen on a phone yet.
- **Finer sun shadows (WebGPU).** The sun's shadow map is tens of metres across, so a cup on a table,
  fingers on a rail or a nose throws next to nothing in it, and past its box nothing throws a shadow at all.
  On WebGPU a half-size *sun mask* is worked out once a frame after the scene is drawn, and the sun's light
  reads it the next frame (moved on by the camera's move, and checked by distance so nothing smears):
  - `v.contactShadows = true | false | { length: .3, thickness: .25, out: 40 }`: short rays towards the sun
    through the depth picture, for small things close by (cups, hands, a face's nose and jaw). On by
    itself at ultra; `length` is how far the rays go (metres), `out` how far off they fade.
  - `v.farShadows = { size: 768, px: 512, tiles: 4, reach }` (or `true`): shadows past the sun map's box,
    from a map of heights round the camera (the top of every shadow caster seen from above, drawn one
    tile a frame as the camera moves on): far hills and towers shade the land. Off by itself: turn it on
    for wide views (a hill top, a plane, a long road). `size` is the metres it covers, `reach` how far a
    ray goes (half of `size` by itself).
  - Crowds (`gs.props.Crowd`) do it by themselves: members with nobody of their own level within 15 m of
    the camera leave the sun's shadow map and throw the shadow of a rounded post (an animal's lies along
    it) instead, which costs no triangles: in the engine test scene below, the sun map drew up to six times fewer
    triangles with the far people as capsules.
  - `gs.gas` smoke (on the graphics chip) shades what is under it from the sun: a point looks up how
    much sun the gas's own light volume says gets through, where its way to the sun enters the gas.
  - `__hd.capsules = false` keeps crowds in the sun's map; `__hd.sunMask = false` turns the whole mask
    off; `__hd.info.sunMask` says what the last frame's held (`{ contact, far, caps, full, smoke }`). Its
    passes are timed as `sun mask`, and a slow game draws it smaller like the effects above.
  - WebGL draws none of it: the sun's map alone, crowds in it as always. Checked by `node scripts/finer.cjs`
    (see docs/testing.md); on a phone, the **Shade** engine test scene.
- `const cs = v.contact({ y: 0, size: 8 })` lays soft contact shadows on a floor (medium tier and up),
  so things look like they're standing on it even where real shadows are off. In a big level, keep it
  under the action with `cs.at(x, z)`.
- Ambient occlusion and reflections only see solid, opaque surfaces: see-through things (light
  shafts, glows, blob shadows, alpha-cut leaves) are left out of them so they don't leave dark marks.
  Keep any other mesh out with `mesh.userData.noAO = true`.

## Outdoor worlds: sun, air, sky and grade

Big outdoor levels (a valley, a coast, a city's rooftops) can turn these on. Each one is opt-in, so a
game that doesn't ask for them looks exactly as before.

```js
const { HDView, sun } = gs.hd, { Sky, Weather } = gs.sky;
v = new HDView({ bg: '#b8c8d8', env: .5 });
v.cam.far = 1500;
const s = sun('#fff0d8', 2.6); v.scene.add(s, s.target); v.onTier(T => s.setTier(T));
v.sun = s;                                   // the air, the glare and the sky use this light
v.air({ haze: .0008, mist: .002, mistFall: .1, clouds: .4 });
sky = new Sky(v, { time: 7.5, clouds: .4, env: true });
v.grade = { saturation: .92, contrast: 1.08, shadows: '#e6ecff', highlights: '#fff1dc' };
v.glare = .8;
// each frame, before v.render():
sky.update(dt);
s.fit(v, { far: 600, ground: (x, z) => land.height(x, z) });
```

- **Shadows fitted to the view** (`s.fit(view, o)` each frame, in place of `s.follow`): the sun's
  shadow covers just what the camera can see, out to `far` metres. `ground(x, z)` gives the ground's
  height (a `gs.outdoors` Land's `height`), so it stops at the hills; without it, `low` and `high` say
  between which heights things are. `tall` (default 20 m) is how high things on the ground reach. The
  narrower the view, the sharper the shadows: a scope gets crisp shadows where it looks.
  `around: 1.25` keeps the shadow to what's round the middle of the view (a scope looking across a
  valley: sharp shadows round the target, none wasted on the hills behind). It returns
  `{ width, height, texel }` in metres. `s.aim(x, y, z)` points the sun (towards it); a Sky does that
  for you.
- **A sun that moves through the day** (a `Sky` with a `speed`, or your own clock calling `s.aim()` every
  frame) turns in steps of a tenth of a degree: the light and its shadows stay put until the sun has been
  aimed that far away, then turn all the way (a cut to another time of day is taken at once). The sky's own
  sun, its colours and the air keep moving smoothly. Why: a shadow map is kept from frame to frame only while
  its light points the same way, so a sun that turned every frame had every shadow drawn again every frame.
  In steps, a ten-minute day draws the whole map six times a second where it was sixty, and only what moves
  in between. At a step the shadow of a 10 m wall moves about 3 cm with the sun half way up the sky (more
  under a low sun and for taller things): about a texel of the map, where a shadow's soft edge is several
  wide. So aim the sun every frame if you like, and do not step it yourself. `s.step = .25` sets another
  step for one sun (less for long shadows at dusk, more for a heavy map; 0: every change); `__hd.sunStep`
  sets it for all (tests).
- **Air** (`v.air(o)`): distance haze that warms towards the sun, mist lying low in the valleys, cloud
  shadows drifting over the land and wet streets. The kit adds it to every material in the scene
  before it first draws, so it costs no extra pass. Turn it on when you build the level: a material
  that has already been drawn is rebuilt when air reaches it. Settings: `haze` (.001 is about a
  kilometre of view), `colour` (far things fade to it) and `sunColour` (towards the sun), `mist`
  (thickness at height `mistY`, thinning by `mistFall` a metre upwards, `patchy` 0..1), `clouds` (cover
  0..1), `cloudShade` (how dark their shadows are), `cloudHeight`, `cloudSize` (metres), `wind`
  (`[x, z]` m/s they drift) and `wet` (0..1: rain darkens things and makes up-facing surfaces shiny).
  It returns the settings, which you can change any time (`v.air().wet = rain.amount`); `v.air(false)`
  turns it off. Your own `ShaderMaterial`s and materials with `fog: false` are left alone.
- **Weather that changes the world** (`new gs.sky.Weather(v, { kind: 'rain', level: world, ground: land.height })`):
  given the level, the weather wets only what the sky can see, so the floor of a house and a porch stay
  dry; puddles spread on flat ground and dry up; snow settles on ground and roofs and melts. It keeps a
  map of the highest solid thing over each half metre round the camera (rays into the level a few
  hundred a frame) and the air reads it, so it costs no extra pass and is the same on WebGL and WebGPU.
  `weather.wetAt(p)`, `snowAt(p)` and `open(p)` answer for a spot. In the rain water runs down walls and
  windows, beads sit on glass and car paint and rings open on the puddles (all in the same look); drops land
  on the lens (`view.drops`; `lens: false` keeps it dry); and `weather.watch(car)` throws spray off its
  tyres on a wet road. The full list is in
  [maker-kit.md](maker-kit.md#weather-that-changes-the-world); `node scripts/weather.cjs film.png` films it.
- **Ground that takes marks** (`new gs.outdoors.Marks(v, { land, weather, mud, sand })`, then
  `marks.watch(person)` and `marks.update(dt)`): feet leave prints and wheels leave tracks in snow where
  the weather has let it settle, in mud where the rain has wet bare earth, and in sand; fresh snow, rain
  and wind take them away again; the land's meadow leans away from whatever passes and stays trodden
  where it was walked on. The prints are thin sheets with stock materials on the land's own triangles
  (the same on WebGL and WebGPU, nothing where the ground is unmarked), and every mark is remembered,
  so `marks.trail()` can be followed. The full list is in
  [maker-kit.md](maker-kit.md#ground-that-takes-marks); `node scripts/marks.cjs film.png` films it.
- **Cloth in the wind** (`new gs.outdoors.Cloth(v, { wind })`, then `cloth.flag()`, `banner()`, `awning()`,
  `line()` or `sheet()`, and `cloth.update(dt)`): flags that hang in still air and fly in a breeze with
  ripples running downwind, banners, awnings and washing lines, sheets that drape over solid balls
  and capsules and grip them, and a skirt or a cape on a `gs.models.human` (`cloth.skirt({ on })`,
  `cloth.cape({ on })`) that goes round their legs and body, swings at a walk and flies at a run. On WebGPU the graphics chip steps every piece at once and the mesh reads
  its places from there; elsewhere a coarser set runs on the CPU. The full list is in
  [maker-kit.md](maker-kit.md#cloth-in-the-wind); `node scripts/cloth.cjs film.png` films it.
- **Cliffs, caves and overhangs** (`land.rocks({ caves, shapes })` on a `gs.outdoors` `Land`): real rock on
  the height map that can fold over itself. Cliffs with beds, ledges and lips that overhang come by
  themselves where the land is steep; `caves: [{ path, radius }]` cuts tunnels you can walk through (the
  land's own squares are left out at their mouths); `shapes` melts in arches, blocks and balls of rock, or
  cuts hollows. Afterwards `land.height()` is the top of the rock, `land.floor(x, y, z)` what a thing
  stands on (a cave's floor, a ledge), `land.roof()`, `land.sky()` (how dark it is in there) and
  `land.ray()` answer the rest, and the weather, the sound, the physics, the grass and the marks all take
  the rock with the land. It is drawn with one stock material and a colour at every point (the same on
  WebGL and WebGPU; `looks.rock(land.rock.material)` adds grit), and its numbers are worked out in a
  background worker while the card loads. The full list is in
  [maker-kit.md](maker-kit.md#cliffs-caves-and-overhangs); `node scripts/rocks.cjs out.png` takes pictures of it.
- **Sky** (`gs.sky`'s `Sky`) with `clouds: 0..1` draws drifting clouds lit from the sun's side (your
  own colours with `cloudLight` and `cloudDark`; `gap` keeps the low sky round the sun clear). It aims
  the sun, and on a view with air it colours the haze from the sky and lays the clouds' shadows on the
  ground. `env: true` makes the reflections and sky light from this sky instead of the kit's studio
  (made when the shaders warm up, and again when the time or the clouds change, at most every 3 s).
  `sky.flash = 1` lights up the clouds for lightning: set it from your Weather while a flash shows.
- **Colour grade** (`v.grade = { saturation, contrast, shadows, highlights }`): saturation and
  contrast (1 = no change), and tints for the dark and the bright parts of the picture (`'#rrggbb'`, a
  Color or `[r, g, b]`). It runs in the final pass. `v.grade = null` turns it off.
- **Sun glare** (`v.glare = 0..1`): a soft glow round the sun and two faint lens ghosts across the
  picture, only while the sun itself shows (it fades behind a wall or a tree).
- **Shadow cascades** (`s.fit(v, { far: 320, near: 40, ... })`): a second sun light whose shadow
  covers only the first `near` metres, so the grass at your feet gets a sharp shadow while the far one
  still reaches the hills. Each spot takes the sun from one of the two (fading across the near box's
  edge), so it's never lit twice. High and ultra tiers only, with `v.air()` on; turn it off (`near: 0`)
  while a scope is up, where `around` already keeps the shadows sharp round the target.
- **Physical sky** (`new Sky(v, { physical: true })`, or `{ haze, blue, mie, glow, bright }`): the sky's
  colours come from how sunlight scatters in air (the Preetham model; on WebGPU Hillaire's, with real
  clouds: see "The sky as the big engines draw it" above): deep blue overhead, pale at the
  horizon, an orange sun as it sets. Clouds, reflections (`env`), the air's colours, fog and the sky
  light all follow it; the day keys then only set how strong the sun and fill are. `sky.physical` can be
  switched any time (a clear morning on one mission, a grey storm with the day keys' colours on the next).
  The glow round the sun has a soft cap (about as bright as a painted sky's), so facing a low sun doesn't
  turn the screen white.
- **Depth of field** (`v.focus = { at, range, depth, blur }`): what's `at` metres away, give or take
  `range`, stays sharp; things `depth` x `at` metres nearer or further are fully soft, up to `blur`
  pixels. Made for scopes and cutscene close-ups; `v.focus = null` turns it off. It reads the depth the
  ambient occlusion already draws, so it's on high and ultra only and costs one full-screen pass.
- **A camera like a real lens** (`v.lens = { fstop, focal, focus, pull, blades, shutter, iso }`): depth of
  field, focus pulls and exposure worked out as a real camera does, for cut scenes, scopes and photo modes.
  `v.lens = null` goes back to `v.focus` and the game's own exposure.
  - **Blur from the lens.** How soft a thing is comes from the f-stop (`fstop`, 2.8), the focal length and
    the distance in focus, as on a full-frame camera: it grows with 1 / distance, so a long lens at f/1.8
    melts the hills behind a face and a wide one at f/11 keeps the street sharp. `focal` (mm) sets the
    camera's field of view to match; without it the focal length comes from the camera's own `fov`, so a
    zoomed scope focuses like a long lens by itself. `max` is the widest blur (24 pixels of a 640-high
    picture), `blur` scales it all (1).
  - **Bokeh.** On WebGPU bright points out of focus (lamps, sparks, sun on water) open into discs of their
    own, round or with `blades: 5..9` straight edges (`turn` in degrees, `bokeh` how bright, 1), drawn at
    a quarter size; a sharp thing in front stays in front of them and a blurred one in front spills over
    what is behind it. WebGL blurs the same amounts into soft round discs (no blades) from a half-size copy.
  - **Focus.** `focus` is metres, a thing (an `Object3D`, followed as it moves), a point, or `'auto'`
    (the default): the chip measures the distance under `spot` on the screen (`[.5, .5]`, from the top
    left; the median of nine points). The focus eases there over `pull` seconds (0.5) the way a focus
    puller turns the ring, never past it; `v.cut()` snaps it. `v.lens.at` is where it is focused now.
  - **Exposure.** Without `iso` the lens leaves exposure alone. With `iso: 100` and a `shutter` time
    (1/125), the picture is exposed by the three numbers as a camera's meter would: f/16 at 1/125 and
    ISO 100 (the sunny sixteen rule) shows the lights as the game set them, and each stop more light
    doubles it (`v.lens.stops` says how many). `iso: 'auto'` meters like a camera instead: down at
    once when too bright, part of the way up in the dark (`night`, 0.5), so night stays night; `ev`
    adds stops either way. `shutter` also sets motion blur's smear (`v.motionBlur` on) as film does.
  - High and ultra, like `v.focus`; on WebGPU the discs cost about 0.5 to 1 ms while a lens is set, and
    nothing without one. A `Cutscene` step can set it: `{ at: 5, lens: { fstop: 1.8, focus: kade, pull: .8 } }`,
    then `v.lens = intro.lens` each frame.
- **Volumetric light** (`v.beams = { light, density, far, glow, strength, steps }`): light seen in the
  air, cut into beams by shadows: sun through a slatted wall or trees, a lamp's cone in a dusty barn.
  `light` is a `sun()` or `spot()` (default `v.sun`); `density` is how dusty the air is per metre (0.02);
  `far` is how many metres of air it looks through (60); `glow` (0..0.9, 0.5) brightens it toward the
  light; `strength` scales the light's colour (1); `steps` (24, up to 48) trades cost for smoothness.
  Shadows come from the light's own shadow map, so a light without shadows gives plain glowing air.
  Drawn at half size on high and ultra. The same steps as three.js's GodraysNode, written out for WebGL
  and WebGPU so both draw the same beams.
- **Motion blur** (`v.motionBlur = { amount, max, sharp }`): the world smears as the camera turns and
  moves fast. `amount` is how much of each frame's move (0.5, a half-frame shutter); `max` is the longest
  smear as a part of the screen's width (0.04); things nearer than `sharp` metres stay sharp, such as the
  car, bike or hands the camera carries. On WebGPU each thing also blurs by its own move (a ball flying
  past, a spinning wheel, a swung sword), smearing out over what's behind it, from three.js's velocity
  picture; `objects: false` keeps it to the camera's move. WebGL blurs the camera's move only. High and ultra; `v.cut()` after a camera jump stops
  one big smear. Scale `amount` by `gs.prefs.motion` for players with Reduce motion on.
- `v.envFrom(scene)` makes the reflections from any scene of your own (a painted room, a sunset dome),
  and makes them again on WebGPU when the view draws there; `v.env = null` goes back to the studio.
  (A texture set straight on `v.env` keeps a view on WebGL.)
- `gs.hd.noiseTex()` is a shared 256 x 256 tiling noise texture (four sizes of noise in r, g, b and a)
  for your own shaders: clouds, water, grass, dirt.

## WebGPU

On any device that offers WebGPU, Next Gen and AR views draw with three's WebGPU renderer; everywhere
else they use WebGL. There is no setting. Nothing changes in a game: a view that uses a part not
ported yet (see `docs/webgpu-move.md`) stays on WebGL by itself. `node scripts/gpu-games.cjs <id>`
plays a game on both and says which it drew on. Everything in Long Shadow (outdoor looks, sky, shafts,
focus, cascades, Props trees) and Deep Pressure has a WebGPU version.

Code-made textures (`surface()`, `gs.models` recipes, `detail()`) are packed into compressed GPU
formats on WebGPU by spark.js (Ludicon), one at a time in the background. `HD.packed` says how many
and how much memory that saved; `HD.pack = false` keeps them plain (tests).

HDR screens: where the screen reports a high dynamic range (on Android, where the phone says so: its web view always
says SDR), the WebGPU canvas is half-float in
extended range. The picture up to paper white is the same as on any screen; what's brighter than white in the
scene (the sun, glows, sparks, glints, bloom) goes past it, up to twice the light of paper white in the feed and four times in full screen, instead of
stopping at white, and never further than the screen can show right now (on Android its HDR/SDR ratio, which
drops in bright light: `hdrRoom` in `src/kit/screenrate.js`). On Android the app's window is put in HDR mode while
such a view draws (Android 14+, with a headroom of 2x, 4x in full screen, on 15+) and back to SDR a moment after. `HD.info.hdr` says
whether it's on; the QA panel's "HDR check" shows on a phone whether it reaches the screen. Nothing to do in a game:
brighter `glow` values and bloom simply show brighter on those screens.

### Motion, still pictures and cuts

On WebGPU a Next Gen view draws, beside its picture, how far each pixel moved since the last frame (three's
per-pixel velocity, so moving things count, not just the camera) and a mask of what is see-through
(`src/kit/hd3d-gpu-motion.js`). SGSR 2 reads both and motion blur the motion. The mask and SGSR 2's
motion are drawn only while SGSR 2 is the upscaler: a view on SGSR 1 (AR views, `v.upscaler = 'sgsr1'`)
draws the motion only where it has motion blur on.

- **With SGSR 2:** the per-pixel motion stops moving things leaving soft trails in its history, and the
  see-through mask tells it where glass, smoke and sparks are (their own motion is nobody's: what shows
  through them stays where it was), so nothing settles behind them and rain is not averaged away.
- **Motion comes from what three drew last frame**, so it has to be the same thing in the same place:
  - Instances that move every frame keep each thing in the same slot (instance index) from frame to
    frame; packing a list afresh (a splice, a filter, the visible ones first) gives things each
    other's motion, and they smear. Hide a slot with a zero scale instead.
    gs.props and gs.city's traffic do this.
  - A material that moves its own points (`positionNode`: sway, waves) also moves `positionPrevious`
    by where they were last frame, as `looks.leaves` does on WebGPU (hd3d-gpu.js `lastFrame()`).
  - A thing that jumps somewhere new (a respawn) shows wrong motion for one frame: do it off screen.
- **Still pictures:** when nothing on screen changed for three frames in a row (the GPU compares a
  sample of pixels; the camera, the hurt flash and the last touch are checked too), the 3D view shows
  its last picture again instead of drawing, and draws one frame in six to look again
  (`__hd.info.still`; `__hd.still = false` draws every frame).
- **The HUD** is drawn on the card's own canvas over the 3D. Vignette, grain and the hurt flash go on in
  the last pass, as the picture is shown.
- **Cuts:** call `v.cut()` when the camera switches somewhere new (a teleport, another camera, a replay):
  the next frame starts fresh instead of building on the last (SGSR 2's history, the effects spread over
  frames, motion blur). Another view drawing, a new size and a long pause are found by themselves, and GSSR
  sees a cut it was not told of for its own history (not for the other effects: still call `v.cut()`).

(Until 2026-11-22 the kit also made frames between the drawn ones from these pictures, "GSFG", in
`src/kit/framegen.js`. It was taken out: without a neural network a made frame took a phone's graphics
chip about two thirds of a drawn frame's time, a web view can't fill in a frame that came late, and every
test scene held 60 without it on the Fold 8. git has the code, with its optical flow and its check for
cuts. `v.aimNow()` is still there for the games that call it, and does nothing.)

## Lots of particles

`new gs.hd.GPUParticles(v, { max: 20000, gravity: 9, drag: .3, floor: 0, turbulence: { strength: 2 } })`
moves its particles on the graphics chip when the view draws with WebGPU, so tens of thousands of
sparks, embers, confetti or rain splashes cost little. On WebGL they move on the CPU, capped to what the
phone can afford (`p.max`). Ask for bursts and step it once a frame:

```js
fire.emit(200, { at: [x, 1, z], vel: [0, 4, 0], spread: 3, life: [.6, 1.2], size: [.12, .02], color: [3, 1.5, .4], to: [1, .1, 0] });
fire.update(dt);
```

Burst fields: `at`, `radius` (start anywhere in a ball), `vel`, `spread` (a random extra speed), `life`,
`size` and `color`/`to` (start and end), `alpha`, `fadeIn`, `ease`. Up to 16 bursts a frame. They are for
looks only (positions can't be read back); use `Particles` for the few the game must know about.

Pulls and flows (as Babylon.js 9's attractors and flow maps; on the graphics chip with WebGPU, the same
rules on the CPU with WebGL):

```js
const portal = sparks.pull([0, 1.5, 0], { strength: 60, swirl: 60, take: .3 });   // drawn in, round, and gone
const blast = sparks.pull(at, { strength: -80, radius: 6 });                       // pushed away, only within 6 m
dust.flow((x, y, z) => wind.at(x, z), { box: { min: [-20, 0, -20], max: [20, 8, 20] }, strength: 2 });
portal.at = [x, y, z]; blast.remove();
```

`strength` and `swirl` are m/s² at 1 m (steady closer in, falling as 1/d² beyond, and to nothing at
`radius` if given); a swirl spins them up, so give the particles `drag` for them to spiral in rather than
fly off. Up to 8 pulls. A flow is sampled from your function into 16 x 16 x 16 cells over its box once
(`flow.update()` samples it again, say from `gs.gas`'s `flowAt` or a river's current), and particles
inside take up its speed at `strength` a second; one flow at a time.

## Glowing rings

`gs.hd.pulse(material, { at, radius, strength, color, width, fill })` adds a glowing ring that
sweeps out from a point over a lit material: sonar, a shockwave, a scanner. `at` is a `{ value: Vector3 }`,
`radius` and `strength` are `{ value }` objects the game changes each frame (strength 0 hides it),
`color` is linear `[r, g, b]` (above 1 is brighter), `width` the ring's thickness in metres and `fill`
a faint glow inside it. Share the same objects across materials to move one ring over all of them. It
works on instanced meshes and on WebGL and WebGPU alike.

## Decals, light probes and sun shafts

- `v.decal(mesh, hit.point, hit.normal, { size: .3, colour: '#1a1410' })` puts a mark on a surface that
  wraps over its shape (three's DecalGeometry): scorches, bullet marks, footprints, paint, splats.
  `paint: (c, s) => {}` draws your own mark on an `s` x `s` canvas (give it a `key` so it's drawn
  once), `life` fades it out after that many seconds, `max` (default 40) drops the oldest first, and
  `glow` makes it shine (lava, neon paint). `v.clearDecals()` removes them all.
  On WebGPU a decal is no mesh and no draw: it is a box listed in the lamps' grid, and every lit
  surface inside the box that faces the way the decal does takes on its picture (colour, roughness
  and glow) before it is lit, so it is lit, shadowed and reflected like the surface. Hundreds cost a
  little per pixel where they lie, so raise `max` freely. The pictures share one atlas of 16; past
  that, or on WebGL, a decal is a mesh cut from the surface as before. Something moving through a
  decal's box takes the mark on while inside, except people (bodies that bend), see-through things
  and a material given `material.decals = false`. Keep the box thin with `size: [w, h, depth]` where
  things pass close by. `__hd.gridDecals = false` (and the frame lab's switch) draws them as meshes.
- `v.bakeLight([x, y, z], { radius: 10, strength: 1 })` bakes the light round a point into a light
  probe (the colour coming from every direction), so lit materials pick up a red wall, a blue
  window or green grass. Bake once the level is built, not every frame. Several probes blend as the
  camera moves (or `v.probeAt`, such as the player). Lower the view's `amb` when using probes.
  `v.clearProbes()`.
- `v.bakeLight({ box, spacing: 8, maps: [land.mesh] })` bakes the light of a whole level, on the phone, the first time
  the game is played. Background workers send rays through a copy of the still scenery (people, vehicles and anything that
  moves are left out) while the loading screen builds the shaders, so a first play waits little or no longer (the loading
  screen waits at most `wait` ms, 5000, for it; the rest comes in after, fading in). What it works out is kept on the phone,
  tile by tile under what the tile's scenery was, so later plays read it back and trace nothing. It gives:
  - light probes over `box` (a `Box3`, `{ min, max }` or an Object3D; one every `spacing` metres, up to `most`, 6000): the
    light bounced onto each spot, the sky's and the sun's (a sunlit wall lights the shade beside it, a red roof tints the
    lane under it). Every lit material reads them (three's LightProbeGrid, WebGL and WebGPU), so people walking through take
    the colour of the wall beside them. The probes add to the view's hemisphere light (`amb`), which stays as it is (three
    lets a probe grid add light, not take it away). Its colours are the game's each frame (a `gs.sky.Sky` changing the time
    of day changes them for nothing); the sun's direction is traced again once it has moved 4 degrees.
  - light maps for `maps` (big still meshes whose UVs are laid out with no overlaps, like `Land`'s ground; `mapSize` 512):
    how much of the sky each texel sees, in the material's `aoMap`, which darkens the hemisphere light and the probes' there
    (the dark foot of a wall, a hollow, under a boulder). A material with an `aoMap` of its own is left alone. Only where the
    graphics chip lets a material read more than 16 pictures (a material past its limit isn't drawn at all).
  On WebGPU both need a chip that lets a material read more than 16 pictures: the kit's busiest materials (a surface with
  relief, lit by lamps and the sun, with decals and far shadows) already read 16, so on a chip that allows only that (some
  phones, software drawing) nothing is baked and the view looks as it would without it.
  The sun and its shadows, lamps, flashes and moving things stay live. Vehicles (`gs.models.vehicle`) and the meadow's grass
  are left out by themselves, and `mesh.userData.moves = true` (on it or any of its parents) or `userData.noBake = true`
  leaves out one of yours. Something else that moves while the level is played is taken out of the bake and the tiles round
  it baked again, and remembered on the phone, so next time it is left out from the start; `.rebake()` after a change it
  can't see (a colour). `rays` (96 a probe), `reach` (150 m), `texelRays` (24), `texelReach` (40 m) and `bounce` (1, how strong the
  bounced light is) tune it. Where `v.liveBounce = 'traced'` runs, its live grid takes the place of the probes (the light maps stay).
  `__hd.baked = false` hides it (comparisons).
- `v.bounce(box, { spacing: 1.5, bounces: 1 })` adds bounce light (baked global illumination) over a
  box (`{ min: [x, y, z], max }`, a `Box3`, or an Object3D to cover): a 3D grid of light probes, one
  every `spacing` metres, that light every lit material by where it is. A red wall tints the floor
  beside it, a sunlit patch lifts a dark room, a cave is lit from its mouth, and things moving through
  the room pick it up as they go. `bounces` adds passes of light bounced around again. It bakes the first
  frame after (on WebGL or WebGPU, three.js's LightProbeGrid); call `.bake()` on what it returns after
  the level changes, `.remove()` or `v.clearBounce()` to drop it. Lower the view's `amb` with it.
  Prefer it to `bakeLight` for new games (`bakeLight` keeps the view on WebGL).
- `v.room(box, { size: 128, strength: 1, meshes })` gives the shiny things in a room reflections of
  that room: a picture of the room from its middle, box-projected so a polished floor or a chrome ball
  shows the walls, windows and red sofa in the right places instead of a far-off sky. Every lit
  standard material on a mesh inside the box gets it (or only `meshes`); call it once the room is
  built, before the first draw. `.bake()` again after the room changes, `.remove()` to drop it.
- **What is hidden behind other things isn't drawn**, by itself (occlusion culling): the rooms behind a
  wall, the lanes behind a row of houses, a village behind a hill. Nothing is listed or marked. After
  each frame the graphics chip boils that frame's depth down to a small picture (about 2,400 texels:
  how far the farthest thing in each block of the frame is, and how near the nearest) and hands it
  back a frame or two later. The engine carries it over to where the camera is now and keeps only what
  it can be sure of: with the camera where it was (it may have turned), everything; once it has moved,
  only blocks that are one surface all over, and none of the edge where one surface ends. Every mesh
  (a sculpted person or creature by its bones), each copy of a `gs.props` kind and each cluster of a
  cluster-detail mesh is then tested by its bounds, and left out of the frame when it is surely hidden.
  - A frame with the hidden things left out is the same picture as the frame drawn whole
    (`scripts/detail-test.cjs --page occlude` compares them, frame by frame). A thing that moves,
    changes shape or goes takes its old place out of the picture that same frame, so what was behind a
    door is drawn the frame it opens. Glass, fences and anything see-through hide nothing; leaves and
    grass that sway (`looks.leaves`, `land.meadow`) are trusted a little less round where they are.
  - Hidden things still cast their shadows, show in reflections and are hit by rays: they only step
    off the camera's layer for the main draw.
  - It costs about half a millisecond of code a frame on a build machine (`__hd.info.occMs`), so a
    view of fewer than 20,000 triangles and 120 draws is never tried, and a view where it saves next
    to nothing (under 2,000 triangles a frame, or 2% of the frame) rests for a while and tries again
    later. It also rests unless what it leaves out is worth more than finding it costs: on a phone the
    graphics chip's time goes on pixels more than triangles (a Galaxy Z Fold 8 saved about 9 ms for a
    million triangles and 0.01 ms a draw), so the triangles and draws left out are turned into
    milliseconds at those rates and set against the code time it took plus the depth picture's
    (`occludePays` in `src/kit/occlude.js`). A town where it cut a quarter of the triangles for no
    gain in frame rate now rests; a view where most of the scene is behind a wall keeps it.
    `__hd.info.occluded` and `occTris` say what the last frame left out; `occAwake` whether it
    is at work, `occPays` what the last trial found.
  - Limits: on WebGL, the still things that static batching has merged are left out a merged mesh at
    a time. On WebGPU, a `gs.props` kind picked on the chip (2,000 copies or more) is tested copy by copy
    on the chip itself (GPU culling, below); a smaller kind that casts shadows is not left out copy by copy.
    The shadow maps do not use it (they keep to what changed
    instead: "kept in tiles" above). It is off
    for see-through views (AR), a card's picture, and cameras with no perspective.
  - Switches: `mesh.userData.noOcclude = true` always draws a mesh, `v.autoOcclude = false` stops it
    for a view, `__hd.occlude = false` everywhere (to compare), `__hd.occludeTexels` sizes the depth
    picture (6000 hides a little more of what is small and far, for about twice the work).
- `v.occluders(list)` adds boxes of your own to that: big solid things that stay put (walls,
  buildings, cliffs), as boxes `{ x0, x1, y0, y1, z0, z1 }` in world metres, `Box3`s, or solid
  box-like meshes; `null` clears them. They hide things from the first frame, before any depth
  picture is back, and in views where the last frame's depth can't be used (`{ max: 300 }` of the
  nearest are used). Most games need none. `gs.city` lists its buildings by itself (`occlude: false`
  to stop it). `v.occlusion.stats` says what the last frame tested and skipped.
- People posed once a frame (WebGPU): three.js poses a mesh on bones in its vertex shader, so every pass that
  draws a person (the picture, each shadow map, the motion picture's pose of the frame before) poses every point
  again. On WebGPU one compute pass a frame poses every person in view or in a shadow's view into one list, and
  every pass reads its points from there; the frame before's points are kept beside them, so motion costs no
  second posing. People, creatures, their eyes, eye shadow and hair strips go in by themselves; meshes on blend
  shapes (fur's shells, faces of blend shapes) and meshes with tangents are posed as before. Games don't change
  anything. `__hd.gpuSkin = false` turns it off; `__hd.info.skin` says how many meshes were posed and how many
  points. WebGL poses in the vertex shader as before.
- People's shadows from a shadow body (both backends): a `gs.models.human` casts its shadow from its far level
  (about 2,200 triangles, one material, only the points it uses) whatever level is shown, on a layer only the
  passes that draw shadows have, so the picture, reflections and shots never see it. Close up a person was 52,000
  to 78,000 triangles in every shadow map and every part of one, to fill a few hundred texels; now the maps take
  about a quarter of the triangles and a sixth of the draws for people, and look the same (the sun's normal
  bias is 4 cm). Contact shadows still come from what the picture shows (a nose on a cheek). The middle and far
  levels also pose only their own points (they posed the whole close-up list). `person.shadowBody` is the mesh;
  `__hd.shadowBody = false` has each level cast its own again. `human({ shadows: false })` has none. A `gs.props.Crowd`
  does the same for its members: each kind casts from one shape (a person's about 1,000 triangles) holding every
  member whose level casts, in one draw a shadow pass (`crowd.kinds[i].body`).
- GPU culling (WebGPU): a `gs.props` kind with 2,000 copies or more is culled on the graphics chip
  instead of the CPU. A compute pass tests every copy against the view and the lights' shadow views,
  picks its detail level by distance, and packs the ones that pass into a list drawn with one indirect
  draw per level. The CPU only sends the copies again when the game moves, hides or recolours one, so a
  forest of 6,000 trees costs about 2 ms of CPU a frame instead of 6. Games don't change anything.
  `__hd.gpuCull` is `'auto'` (the default), `true` (every kind) or `false` (always the CPU). While
  occlusion culling (above) is at work, the same pass also asks the depth picture whether each copy in view
  is wholly behind something nearer, the way the CPU asks it, and the camera leaves those out; each level's
  list keeps them after the camera's part, so their shadows still fall past the end of a wall and a lamp's or
  a reflection's view still draws them. Posts behind a wall: the camera drew 348 of 2,494 copies, the
  shadows all of them, and the picture was the same as with every copy drawn (`--page cull`). How much it
  hides comes back from the chip every few frames, so occlusion culling rests when it saves too little.
  Copies whose shader moves them by an amount nobody knows are never hidden this way (swaying leaves are,
  trusted a little less round where they are). A copy fading between detail levels is never hidden while it fades.
  A kind with a list of materials stays on the CPU.
- Subgroups (WebGPU, Chrome and Android from 144): where the graphics chip has them, the kit's own compute
  passes that pack lists or add up counts (GPU culling) let a group of threads
  take their places or add their numbers with one add between them instead of one each. The pictures and
  counts are the same with them and without. `__hd.subgroups = false` builds them the plain way;
  `__hd.info.subgroups` says which it is and the chip's subgroup size, and the frame lab's Subgroups check
  times both. The fluid's sums stay plain: its drops are not in cell order, so a group's threads rarely add
  to the same cell (one add in five saved at best). Copies that move every
  frame should be plain meshes anyway; on the GPU path a moved copy gets no motion blur for that frame.
  On the CPU path (smaller kinds, and every kind with `__hd.gpuCull = false`) each copy keeps its place
  in the list while it stays in view, and only the copies that came in, left, changed level or were
  changed by the game are sent to the graphics chip again: a still camera sends nothing. (Every list
  used to go up whole each frame, and three.js's copy of it for motion with it: for a forest of 22,000
  that was 430 KB a frame, now about 5 KB while flying over it, and filling the lists took 2.1 ms a
  frame, now 1.5.) A copy that takes a new place in a list (it came into view, or changed detail level in
  the middle of the picture) is put into last frame's list where it stands as well, so SGSR 2 and motion
  blur see it move with the camera like everything round it. Before, its motion came from whatever had
  held that place.
- Detail levels fade into each other instead of popping (`src/kit/lod-fade.js`), as Godot's and Bevy's
  visibility ranges and Unity's LOD cross-fade do. While a person or an animal (`gs.models.human`,
  `creature`) changes level, and on WebGPU while a `gs.props` copy does, both levels are drawn for 0.4 s,
  each in a fine screen-space dither that is the other's exact complement: every pixel shows one level or
  the other, nothing is drawn twice, and over the fade the new level's share goes from none to all. Under
  SGSR 2 the dither moves each frame and the upscaler's history blends it into a smooth cross-fade;
  without it the pattern stands still. Of the two levels the one with the larger share casts the shadow,
  so a shadow changes once, half way. Only what is changing level pays for it: those meshes are drawn
  for the frame with a twin of each material that has the dither in it (a discard), and everything else
  keeps its own shader, early depth test and all. The twins' shaders are built in the background while
  the people and copies stand on screen, never under the loading screen and never in a frame; a change
  that comes before they are in waits a moment with the old level whole, then pops as before. A thing
  that was not on screen last frame (new, out of a pool, shown again) takes its level at once, and a
  change back while fading turns the fade round. Games don't change anything: `__hd.lodFade = false`
  switches at once, `__hd.lodFadeTime` sets how long a fade takes (seconds), and `__hd.info.fading` counts
  the people and animals fading now. Copies on WebGL keep the copies library's own levels, which switch
  at once. On WebGPU GPU culling fades its copies too: the compute pass keeps each copy's level and fade
  from frame to frame. (It now runs as a pass that picks each copy's level and one for each level's list,
  so that no pass binds more than the eight storage buffers a phone's compute stage may have: a kind with
  three levels and colours bound nine before, which a phone refuses.)
- `v.shafts = 1` (0..2) adds sun shafts: the bright sky round the sun is smeared towards it at quarter
  size, so whatever blocks it (trees, window frames, a hill) leaves streaks of light. Set `v.sun` so
  it knows where the sun is. It's off on the lowest tier. A physical sky is far brighter round the sun;
  it tells the view how bright (`v.shaftsAt`), so only the sky close to the sun makes shafts and they
  never white out the screen.

## Outdoor looks: ground, hills, rock, leaves, water and lava

`gs.outdoors` paints a Next Gen landscape that holds up through a scope. Each look is a named patch
on a three.js standard material, so light, shadows and the air still apply.

```js
const { Land, looks, groundDetail, horizon } = gs.outdoors, { THREE } = gs.hd;
const tex = groundDetail();                                   // tiling detail + bump textures, made in code
const normal = tex.normal.clone(); normal.repeat.set(170, 170);   // shared textures: clone before changing
const mat = new THREE.MeshStandardMaterial({ normalMap: normal });
const ground = looks.ground(mat, { detail: tex.detail, roads: [[x0, z0, x1, z1]], fields: { angle: .33 } });
land = new Land({ kind: (x, z) => myHeight(x, z), size: 640, segments: 128, material: mat });
land.masks((x, z, y, slope) => [fields, forest, rock, trodden]);  // 0..1 each, where each ground goes
v.scene.add(horizon(land, { inner: 300, outer: 1300 }));         // far hills all round
looks.rock(rockMaterial, { detail: tex.detail });              // cracks and grit three ways, moss on top
const leafLook = looks.leaves(leafMaterial, { wind: .6 });      // sway, sun glow, outlines kept far away
// each frame: leafLook.uniforms.lkTime.value = t; ground.wet = rain.amount;
```

- **`looks.ground(material, o)`**: meadow with dry patches, patchwork fields in strips with hedges
  (`fields: { angle, size: [w, d], furrows, hedge }` or `false`), forest floor, rock on steep ground,
  trodden earth, mud below `bank.low`..`bank.high` metres, lanes with ruts along `roads` (segments
  `[x0, z0, x1, z1]`) and puddles as it gets `wet`. `colours` swaps any of `grassA`, `grassB`, `dry`,
  `dirt`, `mud`, `rock`, `forest`, `cropA`, `cropB`, `plough`, `hedge`. `land.masks(fn)` says where each
  ground goes.
  Near the camera the ground's bumps are real shape, not only painted: grass lumps, stones on rocky
  ground, furrows, ruts and puddle hollows, out to 10, 16 or 24 m by quality (none on low). Rings of fine
  squares round the camera do it, each twice as coarse as the one inside, and the land is lowered under
  them so it never shows through. They only go down: nothing on the ground is buried, and `height()`,
  rays and physics stay as they were. It needs `land.update(dt, camera)` each frame. On high over 5 m
  squares it is about 49k triangles. `new Land({ bumps: false })` or `land.bumps = false` turns it off for
  one land; `gs.hd.HD.groundRelief = false` turns it off everywhere (1..3 picks a quality).
- **`horizon(land, o)`**: a ring of far ridges from `inner` to `outer` metres that meets the land's
  edge. `lower(x, z)` (0..1) keeps a side low for a view out; `colours: { meadow, forest, rock }`.
  `looks.hills(material)` is its look: woods, clearings and scree from noise.
- **`looks.rock(material, o)`** and **`looks.leaves(material, o)`**: `rock({ scale, moss, mossy })`;
  `leaves({ time, wind, sun, sway, above, glow, atlas })`. Pass numbers, or shared uniforms
  (`{ value }`) when several materials should move together.
  Rock drawn with `looks.rock` (the rock of `land.rocks()`, a boulder of your own) gets its joints and grit as
  real shape by itself where real surface detail is on (medium quality and up). It is read where the look lays
  them, by position, three ways: joints 5 cm deep, the grit standing a centimetre proud, lit by the new shape.
  It is built in the background the first time the view sees the rock, and drawn through cluster detail, so
  it costs triangles only up close. `land.rocks()`'s pieces are built apart and still meet. Off for all of it:
  `gs.hd.HD.rockRelief = false`. Pictures: `node scripts/rocks.cjs out.png look [norelief] [--webgpu]`.
- **`land.meadow(o)`**: thick grass for a camera that is down in it. A square of tufts travels with the
  camera: each tuft stays where it grows (a tuft is the same tuft whenever you come back to it), only
  the strip coming into the square is planted as you move, and tufts shrink to nothing towards the
  square's edge so none pops. Blades bend with `land.wind` in gusts that roll across them.
  ```js
  const grows = (x, z) => onRoad(x, z) || inYard(x, z) ? 0 : 1;      // 0..1: how thickly it grows there
  land.meadow({ reach: 8, gap: .3, blades: 9, width: .024, stalks: 1, where: grows });   // fine tufts at your elbows
  land.meadow({ reach: 24, gap: .8, blades: 7, bends: 2, width: .07, where: grows });    // coarse ones out to the distance
  // each frame: land.update(dt, v.cam);
  ```
  `reach`: metres from the camera to the edge; `gap`: metres between tufts (reach 22 with gap .55 is
  6,400 tufts of 40 triangles: count them against the tier's budget and use fewer rings on slower
  phones); `height`, `width`: a tall blade; `blades` a tuft; `bends`: 1..3 pieces a blade; `stalks`:
  seed stalks a tuft; `spread`; `colours: [green, another green, dried out]`; `where(x, z)` and
  `tall(x, z)` (0..1: short where it is trodden); `steep`; `seed`. `land.meadow(false)` takes every ring
  away (to build other rings when the tier changes). After a camera cut the square is planted over the
  next few frames, the grass nearest the camera first, spending `budget` milliseconds a frame a ring
  (.5), so a cut never costs a long frame. When you know where the camera will cut to, plant there
  ahead of time by passing that place for a few frames (`land.update(dt, { position })`), or all at once
  with `land.update(0, camera)` while loading. A camera flying past faster than 60 m/s (a bullet camera)
  plants nothing until it slows. Keep `where` cheap, or remember its answers for each metre of ground:
  it is asked for every tuft planted. The look is `looks.meadow`; leaves, grass and tree cards use a
  physical material with hardly any shine (`specularIntensity` about .1), because a blade or leaf seen
  edge-on against a low sun otherwise glints white.
- **Rivers, waterfalls, lava and floods**: `new River(stream)` draws a `gs.flow` river or pool with
  `looks.flow` (ripples and colour sliding downstream at each point's own speed, deeper in the middle,
  foam at rocks, banks and falls) or, for `kind: 'lava'`, `looks.lava` (glowing cracks between drifting
  plates of crust that cool downstream; the glow feeds bloom). `new FloodWater(flood, { view: v })`
  draws a `gs.flow` Flood; on WebGPU the flood itself runs as compute on the graphics chip and its
  depths are copied back every few frames for `flood.depth()`. Both look the same on WebGL and WebGPU.
- **Water you can disturb**: `new Water({ ripples: true, bed })` answers to what happens to it: `ring()`
  and `splash()` (rings, spray, foam), `watch(boat)` (its wake, its foam trail, a splash when it lands),
  `rain`, paler shallows and foam at the shore over a `bed`, and `underwater(view)` for a camera that
  goes under (the view's air turns to murky water and comes back). Stock materials only, so WebGL and
  WebGPU match, and your own water material is left as it is. See
  [Water you can disturb](maker-kit.md#water-you-can-disturb); film it with `node scripts/water.cjs`.
- **The open sea**: `new Sea({ wind, dir, bed: land.height, view })` is a `Water` out to the horizon. It
  has a swell the wind has made (what `height()` answers on both renderers), fine waves, whitecaps,
  colour by depth, and, over a `bed`, waves that rise and break at the shore, a swash up the beach and
  back, and wet sand that dries. On WebGPU the fine waves are an FFT on the graphics chip (`sea-gpu.js`).
  On high and ultra the bottom shows through, bent, with caustics. See
  [The open sea and its shore](maker-kit.md#the-open-sea-and-its-shore); film it with `node scripts/sea.cjs`.
- Every look is a named effect (`material.userData.gsLooks` lists them), so the WebGPU version can
  swap each one for a node later (see `docs/webgpu-move.md`). Road segments: up to 32.

## Real 3D liquids: gs.fluid

`new gs.fluid.Fluid(view, { box, volume, kind })` is liquid you can pour, splash and fill things with:
a particle fluid (MLS-MPM) whose drops fall, pile up, slosh round solid things and settle level. With
WebGPU it runs as compute passes on the graphics chip with tens of thousands of drops (40,000 on a top
phone), drawn from the same buffers as lit round cards that read as one smooth body, with foam where
the liquid is thin or fast; they cast and take shadows and carry motion for SGSR 2. On WebGL
the same steps run in JavaScript with 300 to 1,400 bigger drops drawn as beads, so a game plays the
same on both and only looks finer on WebGPU.

```js
const { Fluid } = gs.fluid;
fluid = new Fluid(v, { box: [-2, 0, -1, 2, 3, 1], volume: 4, kind: 'water' });   // once, in setup()
tap = fluid.pour({ x: -1.2, y: 2.4, z: 0, rate: 1, speed: 2.5 });
cup = fluid.tube({ x: 1, y: .5, z: 0, r: .5, h: 1, hollow: .06 });
// each frame
fluid.update(dt); if (fluid.amount(cup.inside()) > .3) api.win();
```

Taps, bursts and blocks of liquid, solid balls, boxes and tubes (hollow ones are bowls, tanks and
cups; they push the liquid as they move and pour when tipped), ground to flow over, drains, blasts,
and the questions `amount(box)`, `level(x, z)` and `wet(x, y, z)`: the full list is in
[maker-kit.md](maker-kit.md#real-3d-liquids). `fluid.backend` says which version is running. The
liquid is opaque (coloured, glossy), so it sits in the solid pass with everything else and costs no
extra screen passes. `scripts/look-compare.cjs` draws it (`gpu-fluid`) and checks that the version on
the graphics chip keeps its liquid and comes to rest where the other does.

## Smoke and fire that flow: gs.gas

`new gs.gas.Gas(view, { box, kind })` is smoke and fire that behave: a gas simulation (the "stable
fluids" method) in a grid of cells that carry speed, smoke, heat and fuel. Smoke rises and curls,
spreads under a ceiling, pours round solid things and goes with the wind; fire burns its fuel into heat
and soot; an explosion rolls up into a mushroom. With WebGPU it runs as compute passes on the graphics
chip in 80,000 to 300,000 cells (300,000 on a top phone) and is drawn as a lit volume: each pixel's ray
is walked through the gas at half size, the smoke lit by the sun and the sky and shaded by the smoke
between it and the sun, flames glowing through it, and the result laid over the picture behind whatever
stands in front. On WebGL the same steps run in JavaScript in 5,000 to 12,000 cells, drawn as soft puffs
that ride the flow, so a game plays the same on both and only looks finer on WebGPU.

```js
const { Gas } = gs.gas;
gas = new Gas(v, { box: [-4, 0, -4, 4, 6, 4], kind: 'fire', lamp: true });   // once, in setup()
camp = gas.fire({ x: 0, y: .2, z: 0, size: 1 });
gas.box({ x: 0, y: 2.6, z: 0, w: 2.4, h: .4, d: .6 });                       // a beam the smoke goes round
// each frame
gas.wind.x = 1.2; gas.update(dt); if (gas.sees(gx, gy, gz, px, py, pz) < .3) hidden();
```

Fires, smoke makers, fans, explosions and puffs, solid balls, boxes and tubes (they push the gas as
they move), your world's walls and ground, a closed room, wind, and the questions `smokeAt`, `heatAt`,
`flowAt`, `sees`, `smokeIn` and `glow`: the full list is in
[maker-kit.md](maker-kit.md#smoke-and-fire-that-flow). `gas.backend` says which version is running.
Keep the box small (the cells get bigger with it) and build for the smaller version: a cell is about
three times as wide there. The volume is one more screen pass at half size; the gas casts no shadow on
the world and is not in reflections. `scripts/look-compare.cjs` runs it (`gpu-gas`) and checks that the
version on the graphics chip and the JavaScript one, given the same grid, stay the same gas cell for
cell.

## Things made in code: gs.models

A game stays one `.js` file with no image or model files, so `gs.models` makes the materials and
things a scene needs from recipes written in code. Everything works on WebGL and WebGPU.

```js
const { material, wear } = gs.models, { rbox, THREE } = gs.hd;
const crate = new THREE.Mesh(rbox(.8, .8, .8, .05), material('planks', { colour: '#a87a4c' }));
wear(crate, { edges: .8, dirt: .6 });                                       // rubbed edges, grimy foot
const wall = new THREE.Mesh(new THREE.BoxGeometry(6, 3, .4), material('brick', { solid: 1, scatter: true }));
const barrel = gs.models.prop('barrel', { seed: 2 }); barrel.position.set(1, 0, 2); v.scene.add(barrel);
wear(wall, { moss: .7 });                                                    // moss on the top
```

- **`material(nameOrGraph, o)`** and **`materialGraph(spec, o)`**: 39 parameterized recipes (`wood`, `planks`, `bark`, `brick`, `stone`, `cobbles`, `tiles`, `concrete`, `metal`, `rust`, `paint`, `hull`, `corrugated`, `asphalt`, `epoxy`, `galvanised`, `diamond`, `brushed`, `gunmetal`, `polymer`, `plastic`, `tarp`, `cardboard`, `rubber`, `carbon`, `fabric`, `leather`, `marble`, `dirt`, `sand`, `snow`, `thatch`, `skin` (pores and fine lines, a tile to 16 mm at 64 repeats a metre: what the kit's people wear), `palm`, `stripes`, `emblem`, `scales`, `crystal`, glowing `runes`; `gs.models.materials` lists them), OR a safe, JSON-serializable bounded PBR blend graph object (`{ blend }`, `{ heightBlend }`, `{ layers }`, `{ surface }`, procedural `noise`/`fbm`/`cells`/`wave`/`pattern`/`warp`/`ramp` without `eval`). Change the recipe's colours or knobs (`colour`, `dark`, `mortar`, `gap`, `rust`, `under`, `vein`, `grout`, `rune`, `wear`, `count`, `angle`, `ratio`, `density`, `sheen`, `frost`, `glowAmt`...), `seed` for another pattern, `repeat: [u, v]`, `size` (texture pixels, 256).
  Each is painted once into tiling colour, bump, roughness, metal and (when glowing) emissive textures, and kept across launches
  (the next launch reads them back instead of painting again). `materialGraph.validate(g)`, `.hash(g)`, `.meta(g)`, `.limits` inspect and bound graphs (`maxDepth: 8`, `maxNodes: 64`, `maxOctaves: 6`, `maxRecipes: 4`). On WebGPU: `closeUp` (on by default)
  works the recipe or blend graph out per pixel near the camera so it stays sharp however close you get (including emissive glow). It is for
  the pixels the painted textures are stretched over: each pixel fades to the painted textures as
  they get fine enough for it, so a floor the camera stands on is close-up at its feet and painted
  further off, where the recipe would only shimmer. Its shaders build in the background, one at a
  time, for things within 4 units of the camera, and the painted look is drawn until they're ready.
  `solid: true` (or metres per tile) lays it on by world position, with no UVs or seams; `scatter: true`
  turns and moves each tile so a big floor shows no repeat (close up it works the recipe out four
  times a pixel, once for each tile it blends: pass `closeUp: false` where the camera never comes
  close). Other options go to `gs.hd.pbr` (`glow`, `clear`, `wet`...).
- **`wear(mesh, o)`**: ages a thing from its own shape, the way texture artists use curvature and cavity
  maps: outer edges rubbed lighter (`edges` 0..1, `edgeColour` for what shows through), creases and the
  bottom `ground` metres grimy (`dirt`, `dirtColour`), moss or snow on what faces up (`moss`, `mossColour`,
  `snow`). It is worked out once into vertex colours, so it costs nothing to draw. Flat-sided shapes are
  split into smaller triangles first (the shape stays the same) so there are corners to wear; `split: false`
  skips that. The material is copied, so other things sharing it stay clean.
- **`prop(name, o)`**: everyday things built from simple shapes, dressed in the recipes and aged with
  `wear`: `crate`, `barrel`, `drum`, `pallet`, `table`, `chair`, `bench`, `shelf`, `lamp`, `fence`, `sign`,
  `bucket`, `sack`, `chest`, `cone`, `bin`, `door`, `pipe`, and for a yard, a dock or a building site
  `container` (`size: 6.06` a twenty-foot box, `12.19` a forty; corrugated walls, castings, locking bars), `crane`
  (a gantry over a container stack, `size` its height), `barrier` (concrete), `waterbarrier`, `mesh` (chain-link
  fence with barbed wire), `oildrum`, `pallets`, `reel`, `cable`, `bollard`, `skip` (`gs.models.props` lists them;
  a container's, drum's, skip's and water barrier's colour comes from its `seed` unless you give one). A Group with one
  mesh per material, its foot at y = 0, facing +z. `seed` (small differences), `size` (its main measure in
  metres), `colour` (its main material), `wear` (options for `wear`, or `false` for new), `lit` (lamp glow).
  Asking again with the same options gives a copy that shares shapes and materials, so a hundred crates
  cost one to make, and copies that keep still merge into one draw.
- **`sculpt(shapes, o)`**: soft shapes melted together or carved away, the way sculptors block things
  out, turned into a mesh with surface nets: `{ ball: r }`, `{ box: [w, h, d], round }`, `{ cylinder: [r, h], round }`,
  `{ torus: [R, r] }`, `{ cone: [r, h] }`, `{ capsule: [[x, y, z], [x, y, z]], r }`, each with `at`, `rot`, `scale`,
  `blend` (how softly it melts in, metres), `cut: true` (carved away) and `colour` (vertex colours: give the
  mesh a material with `vertexColors: true`). Or pass a distance function `(x, y, z) => d` with `bounds`.
  For multi-material and crisp hard-surface parts (thin blades, wings, fins, trim), add `material_slot_id` (or `slot`)
  on shapes, `rigid: true` on a box/ball/cylinder/cone/torus/capsule for un-voxelized polygons, or
  `{ extrude: [[x, y], ...], depth, bevel, holes, taper }` for extruded 2D silhouettes; `sculpt` then returns a
  `THREE.Group` with one named `Mesh` per slot (`o.materials` maps slots to recipe names, blend graphs or Three materials,
  and cached per-slot `BufferGeometry` objects reuse across re-skins). Plain single-slot SDF calls still return a shared `BufferGeometry`.
  Options `blend` (.08), `res` (cells along the longest side, 48, up to 128). About 0.1 s each, so make them
  in `make()` or `reset()`; the same shapes again give back the same geometry. While a card is loading,
  a sculpt given as a list of shapes is made in a background worker and the card waits for it (one
  given as a distance function is made on the spot: a function can't be sent to a worker).
- **`assemble(spec, o)`**, **`decodeSpec(tensor320)`**, **`encodeSpec(spec)`**, **`ASSEMBLE_SCHEMA`**: unified Option A + B + C 3D assembler and 320-float NPU tensor bridge. Pass an `AssetSpec` combining custom multi-slot/extruded `sculpt` (plus built-in `extrude` profile names `'blade'`, `'dagger'`, `'axe'`, `'wing'`, `'fin'`, `'shield'`, `'crystal'`, `'crest'`) and blend-graph `materials`, or pick an Option C domain (`domain: 'prop' | 'weapon' | 'vehicle' | 'building' | 'fort' | 'creature' | 'tree'`, `kind`, `materials` re-skinning, recursive sub-`parts`, `wear`, `anchor: 'origin' | 'bottom' | 'center'`, `targetSize`, `points`) — or pass a normalized 320-float `[0..1]` tensor from on-device NPU/ONNX inference directly to `assemble(vec)` / `decodeSpec(vec)`. A builder's `materials` go on by name: an object
  by part or slot name (`{ body: 'paint' }`), `main` (its body: the parts named paint, body, wall or hull, or else the
  material covering most of it, wherever it is used) or
  `default` (every part); an array is by slot, its first also `main` (a building's or fort's `main` is its `wall`).
  Parts nobody named keep the builder's own materials. Seeded variation (`vary`, on with a seed) stretches a sculpt's
  proportions and moves its `points` and `parts` with it, so a grip or a tip stays on the shape. A sculpt's textures
  repeat 4 times a metre (`uvTile`, .25).
- **`generate(promptOrSketch, o)`**: on-device neural 3D asset generator (`~416 KB` int8 model in `gen-model.js`, lazy-loaded during card load or preloaded via `await gs.models.generate.load()`). Pass a text prompt (`'glowing cyan rune sword'`), 2D sketch strokes (`[[{ x, y }]]`), or `{ prompt, sketch, seed }`; predicts the 320-float `ASSEMBLE_SCHEMA` tensor in under a millisecond and builds the 3D `THREE.Group` with deterministic seeded proportion variation (`generate.spec(...)` / `generate.tensor(...)` inspect the predicted spec/tensor). Pass `{ mode: 'freeform' }` (or leave default `'auto'` on novel sketches) to extrude arbitrary drawn 2D strokes directly into a beveled 3D sculpt skinned with the predicted PBR material. `generate.choices(input)` gives the top guesses, best first, each `{ label, domain, kind, confidence, spec }` (build one with `gs.models.assemble(c.spec)`; a drawing also gets `'your drawing'`, its strokes made solid), so a game can ask "did you mean a taxi?"; `generate.known(prompt)` says which words the network never saw (`{ known, unknown }`: "pumpkin"), so a game can say it doesn't know a thing rather than show a guess. `await generate.make(input, o)` builds the same thing without stopping the game (the mesh and textures in background workers, the rest a few milliseconds a frame): use it for a thing asked for during play. A drawing made solid (`mode: 'freeform'`) is cut out flat, puffed up like a cushion, or spun round (`shape: 'flat' | 'puffy' | 'round'`; `'auto'` spins half an outline drawn from an upright line and back to it, puffs a fat closed outline and cuts out a thin one like a star or a sword). A colour named in the prompt is that colour exactly; a metal named ("golden pistol", "silver chest") goes on the weapon's or prop's metal parts and leaves its grip or wood as it was. It knows everyday names (taxi, jeep, ambulance, fire engine, double decker, puppy, treasure chest...) and plurals.
  What it picks from a builder (a prop, weapon, vehicle, building, fort, creature or tree) keeps that builder's own
  materials, made part by part (a car's glass, tyres and lamps, a crate's planks and its ageing): a colour named in the
  prompt is the builder's colour (`'red sports car'`; a weapon's polymer parts), a vehicle style named in it is its style
  (`'police car'`, `'fire truck'`, `'double decker bus'`), and `wear` words (rusty, mossy, snowy) age it. A surface named
  in it (`'rusty barrel'`, `'stone car'`, `'runic chest'`) goes on the builder's main material only (a vehicle's paint,
  a building's walls), the rest keeping its own: the barrel's hoops stay iron, a police car its stripes. The network's
  own materials are on the spec as `suggested`; `{ reskin: true }` puts all of them on, `{ reskin: false }` none. Sculpts it makes have their textures repeat 4 times a metre (`uvTile: .25`), so runes, scales and stripes show
  on a sword or a shield. What it knows: its training prompts (`scripts/gen3d-model/build-dataset.mjs`); a word it never
  saw (`'taxi'` alone) can land on an odd thing, and a drawing alone is right about 7 times in 10.
  To look at what it makes: `node scripts/gen3d-model/sheet.cjs out.png "prompts=police car|glowing rune sword" [sketch=sword,star] [plain] [zoom=2] [--webgpu]`.

```js
const snowman = gs.models.sculpt([
  { ball: .35, at: [0, .32, 0] }, { ball: .26, at: [0, .78, 0] }, { ball: .18, at: [0, 1.12, 0] },
  { cone: [.04, .22], at: [0, 1.13, .14], rot: [Math.PI / 2, 0, 0], colour: '#e8641c', blend: .01 },
], { blend: .1, colour: '#dde3ea' });
v.scene.add(new THREE.Mesh(snowman, gs.hd.pbr('#ffffff', { vertexColors: true })));
const runeBlade = gs.models.assemble({
  domain: 'sculpt', anchor: 'bottom', targetSize: 1.5, points: { grip: [0, .1, 0], tip: [0, 1.4, 0] },
  materials: ['gunmetal', { heightBlend: [{ recipe: 'crystal' }, { recipe: 'runes', rune: '#38e8ff' }, { fbm: 3 }], glow: 2 }],
  shapes: [{ extrude: 'blade', depth: .03, bevel: .008, taper: .75, at: [0, .25, 0], material_slot_id: 1 }, { box: [.34, .05, .08], rigid: true, at: [0, .24, 0], material_slot_id: 0 }],
});
const aiSword = gs.models.generate('glowing cyan runic crystal sword', { seed: 7 });
```
- **`tree(kind, o)`**: a tree grown in code with EZ-Tree (branches that split, bend and taper, leaves on
  the twigs): `oak`, `ash`, `aspen`, `pine`, `bush`. Its bark is the `bark` recipe and its leaves are drawn in
  code, swaying in the wind and glowing with the sun behind them, on the view's own clock (they stop when
  the game pauses). `size` ('small', 'medium', 'large': its shape), `height` (metres), `seed` (another tree of
  the same kind), `leaves` and `bark` (colours), `wind` (.6, or a `gs.outdoors` Wind). About 20 to 80 ms each;
  the same options again give a copy sharing shapes and materials, so make a few kinds and place copies (or
  hand them to `gs.props` for instancing and far-off impostors).
  The same call grows plants EZ-Tree can't, each by rules of its own: `palm` (a ringed trunk that leans out
  and curves up, arching fronds, two or three dead ones hanging brown, nuts under the crown), `fan` (a fan
  palm: a tall trunk, a skirt of dry leaves, round pleated fans), `banana` (paddle leaves torn along their
  veins), `fern` (`trunk: 3` for a tree fern), `taro` (elephant ears), `cypress` (a swamp cypress: flared
  foot, knees, feathery sprays and hanging moss), `reeds` (blades and cattails), `flowers` (`petals`: a colour
  or a list) and `lily` (pads on still water: put its foot at the water's top). Each leaf moves as a springy
  rod held at its root: it turns about the root rather than sliding, so it keeps its length in a gale; long
  palm fronds bob slowly and a fern's short leaves quickly, each at its own pitch; the wind bends a leaf by
  as much as it lies across it (one pointing downwind streams lower, one into the wind is lifted and pressed
  back), more as the square of the wind; and gusts roll downwind through a grove, reaching the next tree a
  moment later (`looks.js` `frondSway` is the sum the shaders do). `bend: marks` (a `gs.outdoors.Marks`) has leaves and bushes
  brushed aside by whoever the marks watch walking through. `group.userData.fronds` lists every leaf
  (`{ id, root, dir, len }`). Per kind: `lean`, `fronds`, `dead`, `fruit`, `skirt`, `trunk`, `branches`,
  `knees`, `moss`, `blades`, `cattails`, `stems`, `petals`, `pads`, `blooms`, `spread`.
- **`ivy(targets, o)`**: ivy grown over meshes as they stand (a wall, a house, a stump): vines start at the
  foot of steep faces (or `from: [[x, y, z]]`) and climb, keeping to the surface, branching out sideways,
  going over edges and hanging where there is nothing to hold, with clusters of leaves facing out. `roots`
  (8), `length` (metres each climbs: 5), `size` (a leaf: .13), `density`, `up`, `leaves`, `stem`, `seed`,
  `wind`, `bend`. A Group in world metres; 30 to 150 ms, kept for the same walls and options, so grow it while
  loading.
- **`weeds(o)`**: weeds where nobody weeds, in one draw: along cracks and kerbs (`lines`), at the foot of
  walls (`walls: mesh`) and at `spots`, each tuft turned and sized its own way. `ground(x, z)`, `gap`,
  `height`, `colours`, `seed`, `wind`, `bend`, `max`.

```js
const palm = gs.models.tree('palm', { height: 8, wind, seed: 2 });
const ferns = [1, 2, 3].map(seed => gs.models.tree('fern', { seed, wind, bend: marks }));
house.add(gs.models.ivy(walls, { roots: 10, length: 6 }));
v.scene.add(gs.models.weeds({ lines: [[[-4, 0], [0, .4], [4, .1]]], walls: kerb, wind }));
```
- **`building(o)`**: a building to walk up to, from a small shape grammar: the block is split into floors,
  each wall into bays, and each bay into a real window opening (reveal, frame, sill, glass set back) or the
  door, with a string course, cornice, and a flat roof with a parapet or a gable roof. `style` (`brick`,
  `plaster`, `concrete`, `stone`, `timber`, or your own: `{ ...gs.models.buildings.brick, bay: 3 }`), `w`, `d`
  (metres, 8 x 6), `floors`, `roof`, `floor` (storey height), `bay` (metres per window), `win` ([w, h]), `lit` (0..1
  of windows glowing), `colour` (walls), `door: false`, `seed`, `wear`, `materials` (your own three.js materials
  in place of the style's: `{ wall, trim, frame, roof, door, glass, lit }`). Its door faces +z. About 0.1 to 0.25 s
  each, so make them while loading; for a whole town in the distance `gs.city` is far cheaper. One that
  comes apart when it is shot or shelled is `new gs.destruction.Structure(view.scene, { building: { ... } })`
  ([maker-kit.md](maker-kit.md#buildings-that-come-apart)).
- **`relief(target, o)`**: real surface detail. The bumps a material only paints (the height layer its
  texture was made with: the barrels of roof tiles, the mortar between bricks, the ridges of bark) are
  made into real triangles, so they stand out against the sky and hide what is behind them from every
  angle, on WebGL and WebGPU alike, and that mesh no longer needs the parallax shader. It is built in
  a worker (a second or two for a roof) and kept by the mesh's content in IndexedDB; the mesh draws as
  it did until its relief arrives. From then on the view draws it through cluster detail, so it costs
  triangles only where it is near enough to show: in the test scene a tiled roof of 4 triangles is
  17,000 at arm's length, a few thousand from across the yard, and the same 4 again once the tiles are
  smaller than a pixel.

```js
const roof = new THREE.Mesh(roofGeometry, gs.hd.pbr('#ffffff', { tex: tiles, depth: .024 }));
gs.models.relief(roof);                      // its depth: the material's own
gs.models.relief(house, { depth: .02 });     // every mesh under a group that has a height layer
```

  The height comes from the material: one made with `pbr({ tex: surface(...) })` or
  `gs.models.material(name)` has it (a copy made by `wear()` too); or pass `height` (a `surface()` set
  or its height texture). Lengths are in metres: `depth` (how far the lowest parts go in; default the
  material's parallax depth, or 3% of a tile), `fine` (the smallest detail made, half the depth),
  `error` (how far it may be from the picture, a tenth of the depth), `maxTris` (150,000 a mesh).
  Nothing is pushed out (only in), and the game's mesh keeps its own simple geometry, so raycasts,
  physics and anything else that reads it are as they were and nothing sticks out of what the game
  knows. `mesh.userData.relief` says how it stands (`'building'`, `'ready'`, `'failed'`: it then just
  draws flat), `await gs.models.relief.ready(target)` waits for it, `relief(target, false)` takes it off
  and `__hd.relief = false` draws them all flat.
  What it may cost a frame is set by the quality tier, not by how many surfaces a game gave it: the
  surfaces are drawn to within `__hd.reliefPx` pixels (2.5; cluster detail's own meshes keep 1), and when
  they come to more triangles a frame than the tier's budget (none on low, where they draw flat, 60,000
  on medium, 150,000 on high, 300,000 on ultra; `__hd.reliefTris` sets one of your own) every surface
  is drawn a little more coarsely until they fit. `__hd.info.reliefTris` and `reliefPx` say what the
  last frame drew. (A village of twelve houses drew 354,000 relief triangles a frame at one pixel on a
  Fold's picture and ran at 34 frames a second against 58 flat; at 2.5 pixels it draws 117,000.)
  It pays where the depth shows: roofs, stone walls, bark and cobbles seen close or against the light.
  A brick wall's thin mortar takes a great many triangles for little you can see; leave that to the
  normal map, or give it a larger `fine`. Not for materials laid on by position or scattered (`solid`,
  `scatter`), skinned, morphing, instanced or multi-material meshes, or see-through ones. The one material
  laid on by position it does take is rock drawn with `looks.rock`, and that needs no call: see below.
  **By itself.** A Next Gen view makes it with no call, the first time it sees a mesh whose material paints
  bumps with a height picture: bricks, stone, cobbles, roof tiles, bark (`pbr({ tex, depth })`, a
  `gs.models.material` recipe), seen from its front. A game's own `surface()` with no `depth` stays flat (its height
  picture only shades), and a material seen from its back gets none even when asked for. It does this the cheaper way (`auto: true`): nothing finer than 1.2 cm and at
  most 40,000 triangles a mesh. A brick wall asked for by hand took 150,000 triangles and twice the time, and
  the two pictures are hard to tell apart. `gs.hd.HD.autoRelief = false` turns it off;
  `userData.noRelief = true` on a mesh or its material leaves it out. It is off on low quality, like all real surface detail.
  `node scripts/detail-test.cjs --page relief [--webgpu]` draws a roof, a brick house and a trunk flat
  and with relief, and measures how much each flickers under a sliding camera (about the same in that
  scene: the gain is real depth that holds at glancing angles and along edges, not less shimmer).
- **`human(o)`**: a person to see up close, sculpted in code: a head with a brow, cheekbones, a nose, lips,
  ears and eyes with lids; hands with fingers; clothes cut the way a tailor cuts them (a tunic with its
  collar, pockets, buttons and belt, a blouse, a smock, breeches, tall boots, gaiters), hats (helmet, cap,
  beret, wool cap, hood), webbing, pouches, a pack. Creases, collars and hat brims sit in soft shadow worked
  out from the shapes themselves, so there is still no texture file. It stands on `gs.poses`' skeleton (`rig`,
  `bones`: the same poses, blends and foot planting; it moves with `gs.poses.LIFELIKE`, strides that land on
  the heel and push off the toes, and has weight: `rig.update(dt, { speed, turn })`; its feet stay where they
  are put down however the game moves it, and it steps round when turned on the spot: "Steps that are really
  taken" in the maker kit guide; a new move takes up the speed the body had, and arms, head and kit swing on
  and settle when it starts, stops or turns: "Momentum and follow-through" there; it stops in two steps and its
  eyes and head go first into a turn, `rig.update(dt, { speed, toward })` to say where it means to go: "The eyes
  and the head go first"; it walks its own way, from its body and seed, with moods, `rig.manner.mood = 'sad'`: "A walk
  of one's own") in three levels of detail: call
  `person.see(camera, screenHeightInPixels)` each frame, or set `person.lod` (0 close .. 2 far); a change of
  level on screen fades rather than pops (see "Detail levels fade into each other").
  `person.twin()` is another of the same person for almost nothing (a squad from two or three faces),
  `person.hold(thing, rightPoint, leftPoint)` bends both arms to put the hands on something carried (after
  `rig.update()`), `person.touch({ handL, handR, footL, footR }, { palms, level, elbows, knees, blend })` puts
  hands and feet on points in the world (a rung, a bar, a ledge: the grip of a closed hand or the palm of an
  open one, and the ball of a foot, land on the point; `palms: { L: [x, y, z] }` is the way a palm faces,
  `level` holds a sole flat, `blend` fades it in, `round` is the radius of the bar a hand closes round), and `person.gear.hat.visible = false` takes the hat off (also `gear.pack`, and your own
  `gear: [{ name, bone, shapes, hide: true }]`); `person.gear.hat.loose()` is a loose copy of it (a plain
  mesh, its middle at its origin, `userData.at` where that sits on its bone) for the helmet that flies off.
  The skeleton has the joints poses turn (`hips`, `spine` (the rib cage), `head`, `armL`, `foreL`, `handL`,
  `legL`, `shinL`, `footL` and their `R` twins) and, between them, a waist, a neck, a collar bone to each arm,
  the turn along each forearm, toes and three joints a finger. The rig sets those by itself from the pose: the
  back and the neck bend along their length, a shoulder rises and comes forward with its arm, the forearm's
  skin turns with the hand, and the toes lie flat as the heel lifts. At each shoulder, elbow, hip and knee
  there is also a joint in between (`shoulderL`, `elbowL`, `hipL`, `kneeL` and their `R` twins) that takes
  half its joint's turn by itself, whoever turns it (a pose, `hold()`, a ragdoll, your own code), and the skin
  round the joint goes with it: a bent arm or leg keeps its girth instead of pinching in, and the creases in
  the crook of an elbow, behind a knee and in the lap deepen as it closes. Nothing poses those, and a pose
  never names them. The arms are of one skin with the body, so no line shows where a sleeve is set in. So old
  poses, and whatever you parent to `bones.spine` or `bones.head`, work as before; after turning joints
  yourself call `person.rig.fill()`.
  Hands look after their own fingers: a hand that holds nothing lies relaxed (each finger a little more
  curled than the one before, a little more at a run), and one put on a thing by `hold()` or on a bar by
  `touch()` closes each finger until it meets it, the tip wrapping on round a thick one, round the thing's own thickness (read off its triangles)
  or the bar's `round` (hands: 'grip' close round 1.6 cm by themselves; 0 lays a hand open on it), easing on
  and off. `person.fingers({ L: .5, R: [0, 1, 1, 1, 1] })` sets a hand yourself instead (0 flat, 1 a fist,
  `null` as sculpted; a number for the hand or one a finger, thumb first): it stays as set until
  `fingers({ R: 'auto' })` gives it back. At the middle and far levels the small bones (fingers, toes,
  forearm turn) stand still and cost nothing.
  Looks: `sex`, `build`, `girth`, `skin`, `hair`, `hairStyle` (`'short'`, `'long'`, `'bun'`, `'curly'`, `'afro'`, `'bald'`), `hairTexture` (a real face's: `'straight'`, `'wavy'`, `'curly'`, `'coily'`; by heritage if left out), `iris`, `lips`, `moustache`, `stubble`, `face`
  (`{ jaw, chin, brow, nose, lips, cheeks, eyes }`, 1 is average), `hands: 'grip'`, and `outfit: { top, legs,
  feet, hat, belt, webbing, gloves, pack, extras }` (every option is listed above `human` in
  `src/kit/models/human.js`); `camo: [colour, colour]` on the top, legs or hat brushes blotches of those over
  its colour. The plain options (`body`, `legs`, `shoes`: colours) still dress a simple person.
  **Armour and the old world's clothes.** `outfit.armour: { chest, shoulders, arms, hands, thighs, shins, feet }`
  puts rigid pieces over the clothes, each a kind: `chest: 'plate' | 'leather' | 'brigandine'` (a breastplate
  rounded out over the chest with a fauld of strips over the hips, boiled leather, or cloth over small plates with
  rows of rivets), `shoulders`, `arms`, `hands`, `thighs`, `shins` `'plate' | 'leather'`, `feet: 'plate'`; and
  `colour` (the steel), `leather`, `cloth`, `rivets`. A list of kinds (`chest: ['plate', 'leather']`) has them all
  ready, the first worn: `person.armour.wear('chest', 'leather')` or `wear('shoulders', null)` changes what is
  worn that frame, with nothing made or built (each piece rides a bone of its own). `person.armour.over(bone)`
  says what a hit on that bone strikes (`'plate'`, `'leather'`, or null), for the damage. Helms are hats:
  `hat: { kind: 'nasal' | 'kettle' | 'sallet' | 'great' | 'circlet' }`, in the armour's steel. Tops add
  `'gambeson'` (a padded, quilted coat), legs `'hose'` (close-fitting, which greaves and cuisses fit over best),
  and a robe or a long skirt is a `gs.outdoors` Cloth `skirt({ on: person, length })` over a tunic.
  **Carried and drawn.** `new gs.characters.Carry(person)`: `add('sword', mesh, 'hipL', { sheath: true })`
  hangs a thing at a spot (`hipL`, `hipR`, `back`, `backL`, `shield`, `quiver`, `bow`, `belt`, or your own on any
  bone), `draw('sword')` sends the hand to it, takes it and brings it round into the hand, `sheathe('sword')` puts
  it back; `update(dt)` after `rig.update()`, events `grab` (the sound), `drawn`, `stowed`. **Swords, shields and bows:**
  `gs.models.weapon('sword' | 'longsword' | 'dagger' | 'axe' | 'mace' | 'spear' | 'staff' | 'shield' | 'bow' | 'arrow' |
  'quiver')` are made in code (a shield `{ style: 'round' | 'heater' | 'kite', finish }`); `Carry` knows each one's hand
  and hold (a shield and a bow in the left, a spear's other hand on its shaft); `gs.fight.Melee(body, { weapon: 'sword',
  shield: true, armour: 'auto' })` fights with them and gs.poses has the cuts, the shield up, the spear and the bow draw
  (`docs/maker-kit.md`, "Melee in 3D"); a bow model's `pull(bow.k)` draws its string. The lab: `node scripts/arms.cjs
  out.png rows=knight:ss:slash@.4,archer:bow:bowDraw@1,models [--webgpu]`. Each arm is
  a piece of its own that turns in the shoulder, so any pose is safe: nothing stretches at the armpit.
  **A cut of clothes this phone hasn't made yet takes a second or two to sculpt, so it happens in the
  background**: the app shows "Loading…" and makes the game again, exactly as when a big library loads, and
  each piece is saved on the phone for next time. So make people in `make()` or `reset()`; when there are
  several kinds, make them together and first: `const [a, b] = human.all([optsA, optsB])` (or
  `human.need([...])` before anything costly is built, then `human(opts)` wherever you like).
  **Two looks.** `look: 'clean'` (the default) is a simpler, friendlier face, the way a good character model
  is. `look: 'real'` is a face as real as the kit makes it: a head the shape of a real one (fitted to a scan of a
  real head by measurement: the sculpted head's skin is moved out or in, smoothly, by up to 1.5 cm, so it lies
  within about a millimetre and a half of the scan's; only those numbers are in the kit, and the scan is
  credited under Settings › Licence). Its shape is a real man's or woman's of a background: `heritage:
  'african' | 'east-asian' | 'european' | 'middle-eastern'`, or a mix such as `{ european: .6, 'east-asian': .4 }`,
  each fitted the same way to the heads of Google's GNM Head model (learned from many scans); with none given it
  comes from the seed and the skin, and `heritage: false` keeps the one scan's fit (a woman's face then takes half
  of it). And the face itself is one of GNM Head's (its whole shape, its eyes, nose and lips, learned from real
  scans, from the seed, sex and heritage), joined to our neck, hair and hats and with our eyes, lids, lips that
  part, expressions and paint; with age it sags as a real face does (jowls, thinner lips, the cheeks lower).
  `gnm: false` keeps the older sculpted face, shaped by the fits above. Its numbers (2.9 MB) load the first time
  one is made (the app shows "Loading…" as for any sculpting); a tool that sculpts with `now: true` awaits
  `human.gnmReady()` first. It has life-size eyes, a jaw as broad as a real one, the
  folds of a real face pressed into its skin (from the nose to the mouth, under the eyes, under the lower lip,
  round the nose; with age the lines down from the mouth, hollow temples and cheeks, the cords of an old neck),
  its two sides not quite alike, and quieter brows, lashes and lips. Its skin works out the light under it
  (WebGPU): where a face turns from the light, light reaches on round past the edge, red furthest, so the
  edge is soft and warm (more so on a nose or a chin than on a cheek); the pores shade the light that does not
  travel and the shine, not the red; and the shine is two lobes, a tight one off the skin's oil and a broad one
  (WebGL keeps a soft rim standing for it). Dark skin reads brown, not orange. Its colour is a real skin's: the
  colour a game gives is taken as how the skin looks, so the face's own is drawn a little pinker, less strong
  and not so pale, and it is redder where the scan's is (the lids, between the brows, the nose, under the eyes,
  the cheeks, round the mouth, the ears), less so the darker the skin, with the shadow of a shaven beard on a
  grown man; the lips are the scan's redder, darker colour. Its skin has the detail of a
  real one, made in code for each face: faint blotches of colour, freckles on fair skin that has them, a few
  moles, brown spots with age, and fine lines that come with age (across the forehead, between the brows,
  crow's feet, under the eyes, over the upper lip), shading in the paint on both renderers and bending the
  light on WebGPU, where the middle of the face (forehead, nose, chin) and the lips shine a little more. Its
  eyes are wet and deep: the iris is a flat disc of fine fibres, crypts and a collarette (painted in code) set
  back under a clear cornea, so from one side it lies inside the eye; a film of tears over the whole eye and a
  line of tears along each lower lid add only their shine (the cornea's small sharp highlight slides as the eye
  turns); the white is shaded where the lids shade it; real lashes, a few hundred strands in clumps, curl from
  the lids and blink with them; and the inner corner has its small pink mound. Close up only, on both renderers. Its
  hair is real too: the brows are a few hundred single hairs lying along each brow (standing up at the inner end,
  going with the brows when the face moves), the hair shines in a band across its strands as real hair does
  (three's anisotropy), and a beard and a moustache are single hairs too, over the beard's colour painted under
  them in fine strokes: a beard where a real one grows (up the cheek to the sideburn, down to a neckline above
  the throat, fewer and shorter toward its edges), a moustache over the whole upper lip, down in the middle and
  fanning out to the corners, hanging to a couple of millimetres above where the lips meet (no coat of fur:
  `person.hair` is `null` for them). A real face comes from `seed` (the same
  seed, the same face on every phone; with no `skin`, `hair` or `iris` given, those come from the seed too),
  `age` (years: older, the folds deepen, the lips thin, the lids hood and the hair greys) and `weight` (0 thin
  .. 1 heavy): `human({ look: 'real', seed: 12, age: 63, weight: .8 })`. `node scripts/face-lab.cjs out.png
  look=real` draws twelve people of different ages, builds and skin under four lights to judge them by.
  The body comes from the same seed, age and weight, and `muscle` (0 slight .. 1 built; from the seed when not
  given): muscle broadens the shoulders and fills the arms, weight and age thicken the waist and the belly, a
  woman's hips and bust follow her weight, and the seed sets the height a few centimetres either way (`build`
  and `scale`, when given, win). The body lives, with nothing to call: a bicep swells as its elbow bends (more
  on a muscled arm), shoulders, elbows, hips and knees keep their girth in a deep bend, and the chest and belly
  breathe (`person.breath`): about fifteen breaths a minute at rest, the belly more in a man and the chest a
  little more in a woman, faster and deeper after a run and back to rest over half a minute, and a heavy belly
  lags a moment behind the hips in a stride or a landing and settles. `breath.on = false` holds a breath (a
  sniper before the shot); `breath.puff = 1` leaves someone winded. Close up only.
  On WebGPU the clothes are woven at the size of their threads, each its own way (`outfit.top.weave`,
  `outfit.legs.weave`, `outfit.hat.weave`: `plain`, `twill`, `denim`, `knit`, `canvas`, `wool`, `fine`; from the
  kind of garment when not given), leather has its grain, and sleeves and trousers crease at the inside of the
  elbow and the back of the knee as far as they bend; it all fades to the plain cloth before the threads get too
  small to show. `person.grime` (`wet`, `mud`, `dust`, `snow`, each 0..1) is drawn over the clothes and skin: rain
  soaks a person from the shoulders down by itself under the open sky (with a `gs.sky.Weather`), `marks.watch(person)`
  splashes mud up the boots and trousers a step at a time in mud and dusts them in sand, and a game sets any of it
  (`grime.wet = 1` after a fall in a river). Wet dries over a few minutes and snow melts; `grime.clean()`.
  Standing about, a person is never still (`person.idle`, close up, nothing to call): now and then a fidget
  (shoulders rolled, the neck stretched, a look down, a sigh, a swallow, a hand shaken out, a look about), and
  where the eyes go (`person.face.look(point)`) the head follows a moment later, and the body too for a thing
  further round than a right angle. `idle.notice(point)` is a glance and back; `idle.listen(noises)` (a
  `gs.senses.Noises`) and `idle.watch(thing)` glance at a noise nearby and at something that hurries past.
  Gestures by name: `idle.gesture('nod' | 'shake' | 'shrug' | 'wave' | 'point' | 'hips' | 'cross', { at, hold })`
  (`point` at a place; `hips`, hands on the hips, and `cross`, arms crossed, hold until `gesture(null)`).
  `idle.on = false` for none of it, `idle.turn = 0` to keep the head the game's.
  The face is live: it blinks, the eyes move by themselves and go where you send them
  (`person.face.look(point)`), and `person.face.say(text)`, `set('smile', 1)` and `mouth(level)` work as on
  `gs.characters.Face`, with no `update()` to call: "A live face" in the maker kit guide. Besides the
  expressions (`smile`, `angry`, `disgust`, `fear`...) it takes the 51 single movements face capture records,
  by their ARKit names (`set('browInnerUp', .6)`, `human.moves`), and on a real face on WebGPU the lines that
  come with an expression (forehead, frown, crow's feet, nose to mouth) come and go with it.
  For a close-up or a cutscene, `view.faceLight(person)` (once, in `make()`) adds a film crew's soft fill from
  beside the camera: it lifts the shadow side of the face and puts a small bright point in each eye, aimed
  between the eyes every frame wherever the camera and the person go, as bright near or far, and hardly
  touches anything else. Options `{ strength: .5, colour, side: .4, up: .3 }`; `view.faceLight(other)` moves
  it to someone else and `view.faceLight(null)` dims it (a light that comes or goes mid-round makes every lit
  shader build again, so it stays made). On WebGPU skin takes no shine from it, as from a big soft light.
  Skin and eyes read as flesh close up, with nothing to set: the skin has pores and fine lines (the `skin`
  recipe, laid on so it never smears at a seam; cloth and leather the same), an ear against the sun glows
  red while the head beside it stays solid (WebGPU; WebGL has a soft warm rim), and each eye has an iris
  that shades softly into the white, fine streaks out from a small pupil, and a cornea with a small sharp
  wet highlight that slides as the eye turns. Clothes are sewn: a top has seams down its sides, over its
  shoulders and round its sleeves, trousers down the legs, between them and a stitched fly, and pockets,
  plackets, cuffs, hems, belts, straps and boots have rows of stitching along their edges. They are drawn by
  one small picture made in code, along lines of points the sculpting lays into the mesh, so they stay clean
  however far the mesh is thinned; nothing to set. A `gear` shape with an outline (a `band`, a `patch`, or a
  `field` with `m`) says `stitch: true` for a row of its own (cloth and leather slots).
- **`creature(o)`**: an animal or a monster made in code from a seed, built the way people are (soft shapes
  melted into one skin, creases in soft shadow, eyes that catch the light, no model or texture file). 35 to
  start from, in five kinds: four legs (`dog`, `cat`, `horse`, `deer`, `cow`, `pig`, `bear`, `rabbit`, `mouse`,
  `lizard`), birds (`songbird`, `crow`, `duck`, `hawk`, `owl`, `chicken`, `heron`), fish (`fish`, `shark`, `eel`,
  `puffer`, `angler`), insects (`beetle`, `ladybird`, `ant`, `bee`, `butterfly`, `dragonfly`, `spider`) and
  monsters (`dragon`, `beast`, `ogre`, `imp`, `blob`, `serpent`).
  ```js
  const [stag, crow] = gs.models.creature.all([{ like: 'deer', seed: 7 }, { like: 'crow' }]);   // first thing in make()
  view.add(stag); view.add(crow);
  // each frame: the easy way picks and blends the gaits for a speed (metres a second)
  stag.move(dt, speed, { turn });          // walk, trot, gallop in step with the ground
  crow.move(dt, speed, { fly: flying });   // hop about, or beat its wings
  stag.see(view.cam, H);                   // three levels of detail by its size on screen
  ```
  `like` picks the animal; with no `seed` it is the animal as the book shows it, and a `seed` gives it its
  own build (longer legs, a shorter neck, antlers or none), coat, pattern and size, the same on every phone.
  `kind` alone (`'quad'`, `'bird'`, `'fish'`, `'insect'`, `'monster'`) lets the seed pick which animal too. Over
  that you can set `size` (metres from nose to rump; a bird beak to tail; an ogre or imp its height),
  `colour`, `belly`, `accent`, `pattern` (`plain`, `spots`, `stripes`, `patches`, `bands`, `socks`, `back`, `tips`,
  `hood`), `eyes` and the colour of any part (`horn`, `hoof`, `claw`, `beak`, `legs`, `comb`, `mane`, `wing`, `fin`,
  `nose`, `shell`, `lure`), and any measure by name: `build: { neck: .5, horns: 'antlers', wings: 1 }` (a dog
  with wings is a fair monster; `creature.look.build` lists a creature's measures).
  The gaits are worked out from the creature itself: which legs it has and how long they are, its wings, its
  tail, its size. So a seed that changes the animal changes its stride to match, feet don't slide, a mouse
  scurries where a horse strides, and a small bird beats its wings ten times a second where a dragon beats
  them once. `creature.speeds` says where each gait sits (`{ walk, trot, run, fly, swim }`, metres a second).
  For a pose by name use the rig yourself: `creature.rig.play('eat'); creature.rig.update(dt, { speed })`.
  Every kind has `idle`, `walk`, `run`, `attack`, `hurt` and `dead`; four legs add `trot`, `eat`, `sit`, `jump`
  (a rabbit hops); birds `fly`, `glide`, `hover`, `eat`, `sit`, `jump`; fish `swim`; flying insects `fly` and
  `hover`; a dragon and an imp `fly`, `glide`, `hover`; an ogre and an imp stand on a person's joints, so they
  have every `gs.poses` pose; a serpent `rear` and `swim`. `creature.bones` holds the joints (`bones.head`,
  `bones.jaw`, `bones.tail1`, `bones.wingL`...) for a rider, a hat or a hit box.
  `creature.twin()` is another of the very same creature for almost nothing (a herd, a flock, a swarm), and
  creatures of one shape share it whatever their colours and size. An insect is tiny at its real size: give
  it a `size` your camera can see.
  **A shape this phone hasn't made yet takes a few tenths of a second to sculpt, in the background**, as
  people do: the app shows "Loading…" and makes the game again, and the shape is saved on the phone. So make
  creatures in `make()` or `reset()`, and several kinds together and first (`creature.all([...])`, or
  `creature.need([...])` before anything costly is built). `node scripts/creatures.cjs sheet.png` draws every
  animal standing, walking and running (add `like=dog,owl seed=3 cols=fly@.25:three`), to look them over.
- **`fur(mesh, o)`**: fur or hair in layers, with no texture files: copies of the surface pushed out along
  its normals, each cut by a picture of strands made in code. Creatures with a coat of fur wear it by
  themselves (`creature.fur`; `fur: false` to leave it off), and people's moustaches and beards are
  strands (`human({ beard: 1 })`, `person.hair`; `strands: true` for the hair of the head too, which is a
  clean combed shape otherwise; `strands: false` for none; a real face's hair is single strands of its own on WebGPU close up, curling by
  `hairTexture`: `hairStrands: false` leaves them off). Close up
  only: it thins out with distance by itself, and the slowest phones draw none. `coat.length = 1.5` stands
  fur on end; `fur(mesh, { length, kind: 'fur' | 'hair', where, lean })` puts a coat on any mesh. Guide:
  [Fur and hair](maker-kit.md#fur-and-hair).
- **`vehicle(kind, o)`**: a car, a lorry, a tank, a train, a boat or a plane made in code: a shell skinned
  over cross-sections from a few measures, in paint, glass, chrome and rubber, aged with `wear()`, with
  the parts that turn on pivots of their own. 31 to start from (`vehicle.kinds`): cars `saloon`, `hatch`,
  `estate`, `sports`, `van`, `pickup`, `jeep`; trucks `flat`, `canvas`, `box`, `tanker`; tanks `medium`,
  `light`, `heavy`; trains `steam`, `diesel` and the wagons `van`, `open`, `flat`, `tanker`, `guard`, `coach`; boats
  `rowboat`, `motor`, `fishing`, `patrol`; planes `prop`, `biplane`, `twin`, `jet`.
  ```js
  const jeep = gs.models.vehicle('car', { style: 'jeep', seed: 4 }); view.add(jeep);   // in make(); its nose points along -z
  jeep.move(dt, speed, { steer });   // each frame: wheels roll and steer, the body rocks on its springs
  const train = gs.models.vehicle('train', { style: 'steam', cars: ['van', { style: 'open', load: 'coal' }, 'guard'] });   // a wagon: a name, or { style, load, colour }
  train.along(rails, metres).roll(metres);   // each car between its own wheels, round the curve
  ```
  A train that only runs straight can be made with `fuse: true`: its cars' shells joined into one mesh a
  kind of surface and its wheels drawn as copies, a third of the draws for the same picture (`along()`
  then throws). `polished: false` is a working engine with nothing kept bright.
  Cars hold up close: a closed car has its seats, dashboard, steering wheel and door cards behind see-through
  glass (`inside: false` for dark glass and none, about 9,000 triangles fewer), gloss paint has metal flakes
  in some colours (`flakes: 0..1`), and cars and trucks get dirty, wet and knocked about, each car on its own
  materials (its twins keep theirs):
  ```js
  car.dirt(.4).wet(.6);   // road grime low down and behind, dust on top, a film the wipers cleared; wet: beading of its own (in the rain the air beads it by itself)
  car.hit(point, { power: 1, dir });   // a dent (the paint scraped to primer and metal), then glass: a broken lamp, a crazed windscreen or a side window that breaks
  car.update(dt);   // each frame while its broken glass falls to the road; car.damage says what it took, car.mend() puts it right
  ```
  The paint and glass are looks of their own (`src/kit/models/vehicle-looks.js`, and a twin for WebGPU in
  `vehicle-gpu.js`); `node scripts/vehicles.cjs sheet.png show=car:saloon views=near,in,screen,dent dirt=.5 wet=1 hit`
  draws them close up.
  Options, the parts and points of each kind, real springs (`car.chassis()` with `World3D.vehicle`), boats
  and planes on `gs.craft`, and what each costs: [Vehicles made in code](maker-kit.md#vehicles-made-in-code).
  `node scripts/vehicles.cjs sheet.png` draws them all from five sides, to look them over.
