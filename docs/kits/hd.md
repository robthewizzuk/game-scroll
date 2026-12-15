# gs.hd

Next Gen HD 3D: the view with shadows, bloom, reflections, lamps, lens, decals and more.

Guide: [Next Gen 3D guide](../nextgen-3d.md).

`gs.hd` (Next Gen: `HDView` with `decal`, `bounce` (bounce light), `room` (room reflections), `reflect(floor)` (marks shiny things for reflections; ray traced on the best computers (phones once the tour shows it holds 60 there), where a floor also shows what is off screen), `detail` (cluster detail: big meshes, still or moving, copies, skinned people, drawn only as finely as shows, by itself from 8,000 triangles), `occluders` (occlusion culling: what is behind other things is left out by itself; this adds boxes of your own), `farWorld` (the far world drawn into pictures round a camera that keeps still, and shown from them: a valley below a nest), `beams` (volumetric light), `motionBlur`, `lens` (a real camera: depth of field from the f-stop, bokeh discs, focus pulls and autofocus, exposure in stops), `bakeLight`, `shafts`, `lampLights` + `placeLamps` (many lamps: the nearest lit, with shadows, light shapes like a headlamp's beam or a window's bars, and neon tubes and signs from `neon` and `sign`), `contactShadows` and `farShadows` (finer sun shadows on WebGPU: cups, fingers and noses close up, far hills and towers; a crowd's far people throw capsule shadows by themselves), `flash` (a short-lived light: muzzle flashes; gs.fx3d fire, explosions and sparks and gs.gas blasts light the scene by themselves, and smoke takes the lamps' light), `pbr`, `rbox`, `surface`, `speckle`, `Particles`, `sun`, `spot`)

**No shader built mid-round.** Under the loading screen after Play the view builds the shaders for
everything in the scene, hidden things too (a victory marker, a muzzle flash, drops not poured yet), for the picture
the scene is really drawn into, and again for what the round's first `update()` made. Make what a round shows in
`make()`, `reset()` or that first `update()` and hide it until it's wanted, rather than adding it later. A
material swapped in later: `v.warm(material)`; a new level made mid-game: `v.precompile()` while the screen is faded.
A light switched on or off changes every lit shader (the lamps keep their lights on and go dark instead:
`v.lampLights`, `v.flash`). `node scripts/budget.cjs <id>` says if a shader was still built in play.

Large worlds can set `v.warmVisibleFirst = true` before the first frame. On WebGL with shader holding enabled,
the loading screen prepares visible branches first. Hidden models may wait briefly for their shader when revealed.
Level transitions prepare in the background as the scene settles. Check the first appearance of important props
during play. WebGPU can queue visible shaders from the first covered frame and prepare hidden branches later.
Explicit preparation outside loading keeps its usual behaviour.

**One line for a mood.** `v.look('rainy dusk' | 'golden hour' | 'overcast' | 'night rain' | 'city night' | 'fog')` sets the sky colour,
fill light, sun, air (wet, mist, the world's own variation), grade, film look table, glare, shafts, beams, bloom, the eye,
lens flare and a film finish together; make a `gs.sky.Weather` first and it rains or dries to match. Put used-looking
marks on things with `v.decal(mesh, point, normal, gs.hd.mark('rust'))` (hazard signs, stencils, stripes, logos, grime,
rust runs, leaks, oil, scorches, cracks, bullet holes, graffiti, each worn by a distress pass). Why and when:
[docs/look-rules.md](../look-rules.md).

**Glow by numbers.** Bloom takes only the light over about 1, so a white wall in the sun does not glow and a thing
glows as much as its `glow` says: 1.5 to 3 reads as lit (a sign, a pickup, a marker), 4 to 6 as a lamp, more only for a
bare bulb seen small. A big glowing thing close to the camera needs less than a small far one. `v.bloom` (.7) scales
all of it; `v.film`'s halation and streaks and `v.flare`'s ghosts are made from the same light, and a ghost is always
a faint soft blob, never a copy of the lamp ([docs/look-rules.md](../look-rules.md), `src/kit/bloom.js`).

**Wave optics, done where it shows and no rays.** Light is a wave, but treating it as one in the whole frame would only make
tracing slower; it shows in three places and each is worked out on its own: `v.star` (lens starbursts: the iris's blades
diffract a lamp into spikes, an even count that many, an odd one twice as many, red at the tips; only from points far brighter than
what is round them, so a headlight throws one and a lit sign's face does not; two passes at a quarter of the screen, 96 reads a
pixel there at most; 'city night' has one), `pbr`'s `film` with a `pattern` (a
thin film's colours: oil on a wet road, a soap bubble, a beetle's shell, a coated lens; three's own iridescence, both backends;
the city lays oil where cars wait, shown on a wet street) and `pbr`'s `grating` (scratch glints: the rainbow fans a lamp throws
off brushed steel, a CD or scratched car paint, one more term in each light's sum on WebGPU, `src/kit/hd3d-gpu-grating.js`;
WebGL keeps the plain shine). Sound bends round corners for the same reason: `gs.sound`'s Ears.

**Skin carries light under it.** A real face's skin (`pbr`'s `sss.skin`, the one `gs.models.human` gives a real face) works out
light under the skin twice on WebGPU: at a light's edge in its own shader (pre-integrated: soft and warm where the face turns),
and, on a computer at high and ultra, in two screen passes after the scene (`skinStage` in `hd3d-gpu.js`: each skin pixel's
scattered light spread over the skin round it as far as millimetres are on screen, red furthest, by d'Eon and Luebke's measured
profile; the shine stays put). It takes one more picture from the scene pass, left out first when the chip's bytes a pixel run
short, and the frame lab shows its time as `skin`. `__hd.skinScatter = true` turns it on on a phone, `false` off;
`__hd.skinReach` scales how far it carries (1, as measured). `face-lab.cjs ... sss` draws it, `sss=0` without.

**Light that belongs to the place.** Three things that read as stray light, each found in a game in November 2026:
- *Indoors or underground, make the reflections from the place.* Until a game says otherwise the reflections are the
  kit's studio, which has a bright ceiling panel. In a tunnel, a cave or a bunker, anything glossy (a lacquered car, a
  polished panel, glass) mirrors that panel as a white band, and a lower `env` barely dims it. Build a small scene of
  the place, a dim shell with a few bright bands in its own colours, and pass it to `v.envFrom(scene)`
  (`src/games/gravity-grip.js`). Outdoors a `gs.sky` Sky with `env: true` does this for you.
- *Light in the air has no edge.* An additive cone under a lamp has a hard outline and reads as a solid thing. For one
  light use `v.beams`. For many lamps paint a soft shape on a card that turns to face the camera each frame, brightest
  by the lamp and gone before the floor, and fade it out close up (`src/games/bunker-breakout.js`).
- *Particles from something fast keep its speed.* Exhaust or sparks left standing where they were made become a row
  of glowing balls behind the car. Give each most of its maker's velocity (`vx`, `vy`, `vz`).

**People lit at night, as a film lights them.** In a dark street a fighter between two lamps is a silhouette. `v.keyLight(who, o)`
follows each person in `who` with two of the lamps' lights: a soft warm key from the camera's side and above the head, and a
cool rim from behind on the other side, moved every frame to where the camera sees them from (`keyFrame()` in hd3d.js). `amount`
(0..1) fades both: up for a fight, down after it; `stop()` gives the lights back. A gs.cutscene `Cutscene` with `light: v`
does this for its actors while it plays. Two lights a person: on WebGPU among the clustered lights, on WebGL two of a
handful, so light the people in the fight, not the crowd (the Open city brawl lights its fighters, not its watchers).
`v.faceLight` is the other tool: one soft light on one face for close-ups.

**Every lamp lights the scene** where the level is ray traced (WebGPU on the best computers and games handhelds:
`src/kit/hd3d-gpu-lamps.js`). The pool's real lights still light the nearest few dozen lamps of `v.placeLamps` (with
light shapes, and an atlas shadow for the nearest that ask); every lamp spot goes into one list on the chip as well, with a
grid over the ground of which lamps reach where. What a traced ray hits (reflections off screen, traced bounce light) is lit
by one lamp picked from all of them by its light there, with a shadow ray; what the camera sees takes, by ReSTIR at half
size, the light the pool leaves out (lamps further off or past its number, a lamp fading in) and the shadows of the lamps it
lights without one. Nothing for a game to do: hand `placeLamps` all of a street's lamps, not only the nearest, and they
all count (a list of up to 1024, the nearest past that; a point 160 m off the camera has no lamp light). Its noise is
averaged over 10 frames and the picks carry over frames, so a lamp switched on takes a few frames to show its full shadow.
`HD.manyLamps = false` / `HD.lampPixels = false` turn the two parts off; `HD.lampShow = 3` draws what the lamp stage adds
alone (red where it takes light off). Check: `node scripts/detail-test.cjs --page lamps --webgpu`.

**The screen reacts to play.** `v.hit(damage)` pulses the edges red and splits and drains the colours for a moment (10
a light hit, 40 a heavy one); `v.health` (0..1) below a half drains the colour and closes the edges in with a heartbeat
that quickens as it falls; `v.aiming` (0..1) softens the edges round the middle (a `gs.camera.GunRig` sets it as it aims).
All three are numbers in the finishing pass, the same on WebGPU and WebGL, and build no shader when they change.

**A sun that moves through the day turns in steps.** Aim the sun as often as you like (`sun.aim(dir)` every frame, or a
`gs.sky.Sky` with a `speed`): its light and shadows turn a tenth of a degree at a time, because a shadow map is kept
from frame to frame only while its light points the same way. Do not step the clock or the aim yourself. `sun.step`
(degrees) sets another step for one sun: less for long shadows at dusk, more for a heavy map, 0 for every change.

**Glass on a table throws coloured light.** `v.caustics(glass, { tint })` gives a wine glass, a bottle, a vase or a jug of
water the shadow it really throws: tinted by the glass and what is in it, darker at the rim, with the light its round body
gathers as a bright patch (a bowl) or a line (a bottle) inside it. The shape is cut from the thing itself, so it is made
for upright round things; it follows the sun and the thing, and turns the thing's own grey shadow off. Two flat meshes,
the same on WebGPU and WebGL (`src/kit/caustics.js`).

**Shadows meet their walls.** A sun's shadow test is pushed back towards the light only a few millimetres and a quarter
of a texel of its map (`BIAS_M` in hd3d.js). It was 4.8 cm, which lit a line along every wall and ceiling joint and
a gap under things on the ground. three draws a shadow map from the backs of things, so a lit face is never tested against
itself; a game that sees speckled self-shadowing ("acne") on something double-sided can raise `sun.shadow.normalBias`.

**An upright mirror.** `new Mirror(glass, { hide: [back] })` and `v.reflect(glass)`, then `mirror.update(v)` after each
`v.draw`: traced where the view ray traces reflections, else a planar mirror for good (three's reflector, with the
oblique clip written for reversed depth). The planar one draws the scene a second time each frame, the biggest single
cost on a phone: one mirror, not several.

**The world thins before the picture does.** When the frames fall behind, the quality steps first thin a part of the
game's own world, one step on each slow spell, and only then draw an effect smaller, lower the resolution, wait for a
lower tier or drop to 30 (the budget governor, `shed()` in hd3d.js). A gs.city `City` names its people, cars, far street
lamps and far cars' shadows, a gs.sky `Weather` its drops; a game names its own with `v.shed(name, { steps, kind, set,
cost })`. `kind` matters: when the chip's own times show room the main thread is what is late, and fewer pixels would not
help, so only `'cpu'` or `'both'` parts give there (before, nothing could but the tier or 30); when the chip is late, only
`'chip'` or `'both'`. Of those, the one whose `cost()` (its ms a frame) is highest goes first, and a cost of 0 means it has
nothing to give now. Thinned parts come back last first, after the effects, once the frames have had room for a while.
`set(step)` must change nothing a shader depends on (count, reach, a share: not a light switched on or off, not a
material), and hide what it takes away out of sight: City parks a car or a person only well away from the player.
`__hd.sheds` lists them; the frame lab's step log says `people thinned (1 of 2)`.

**A distance field of the level (`v.distanceField`, WebGPU, PC and handheld).** The level's makers give boxes
(`v.fieldShapes(maker)`: a gs.city `City` or `CityMetro` gives its buildings and far skyline and turns the field on), and
the chip works out "how far to the nearest wall" round the camera from them, with no triangles (`src/kit/field.js` the
bookkeeping, `field-gpu.js` the passes and readers). Three levels, 2 m, 8 m and 32 m cells, 128 a side, in one half-float
3D picture; each wraps in x and z, so a move works out only the slab that came in (a move up or down redoes the level).
A distance is kept to 6 cells and each cell reads only the boxes binned near it. Read three ways: soft sun shadows past
the sun map's box (the sun mask's far part, in place of `farShadows`' map of heights), the shade of a deep street (six
reads up the normal, laid into the ambient occlusion), and bounce light from rays through it into a probe grid that
follows the camera (`FieldTracer` stands in for the ray tracer in `TracedBounce`). Off on phones: on by `computer()`,
`__hd.distanceField = true` forces it. Traps: a read is the finest level that holds the point picked with selects, then
one sample: a chain of `If`s with a read each inside the bounce rays' march made a shader SwiftShader ran out of 16 GB
compiling. The bounce grid is one more picture for every lit material, so it is only made where the chip reads more than
16 a shader (`__hd.fieldBounce = true` forces it, as the test page does). `detail-test.cjs --page field --webgpu`.

**A light cache for the whole world (WebGPU, PC, Mac and handheld, wherever rays are traced).** `src/kit/hd3d-gpu-cache.js`,
after NVIDIA's SHaRC with no learning: one table on the chip of how much light reaches each patch of surface (a quarter
metre near, a thirty-second of the distance further off, four times wider off to the side of the view; one of six
facings, so the two sides of a wall are two patches). 8,192 rays a frame from the camera (three in four over the screen,
the rest all round) each meet a patch and send a second ray off it; what that meets is lit as a reflection's hit is,
with the table's own light, so light bounces on over the frames. Read by traced reflections' unseen hits (a wall behind
the camera, seen only in a shop window, takes the light bounced onto it), the traced bounce grid's rays where they leave
the grid, and with `v.liveBounce = 'traced'` the screen past the grid (four reads a pixel across its patch and the
next, weighed by how sure each is, jittered each frame for the upscaler's history to blend). Nothing to call: on by itself (`__hd.lightCache = false` off, `true` on phones that trace
too; `lightCacheRays`, `lightCacheCells`; `__hd.info.lightCache`). What to know: it never darkens what a material
shows: a picture reads only the light over the sky's that every material already has, but inside the table the light
is what really arrives, so a closed room doesn't fill with light from a sky it can't see. Moving things neither write
nor read it (no trails, no lag: they keep the light they had). A patch is found half its width out from its surface, so
a wall on a round number doesn't split its rays between two patches (that halved how often each was met). When the sun
or sky changes by more than 8% (or the sun turns), every patch counts only its last few rays for half a second, and the
table's own rays treat a patch no ray has met since as unknown: the bounced light follows about two thirds of the way in
half a second, nearly all in a second (`--q curve` on the page prints it every ten frames). Traps: `pmremTexture` can't
be read in a compute pass (three asks for the camera there): the rays are a pass of pixels and only the adds are
compute. `detail-test.cjs --page cache --webgpu`.

**Bounce in a room with fixed walls.** When you know the floor and wall meshes, use them to carry
the light. Register them while building the view, before its first draw.

```js
const bounce = v.surfaceBounce?.({ sun, spacing: .6, bounces: 2 });
bounce?.add(floor, { face: '+y' }).add(backWall, { face: '+z' }).block(crate);
```

Here the floor and wall are boxes. Choose the side facing into the room. Use a separate geometry
for each box, without a second UV set. A plane needs no `face`. Each receiver needs its own
standard or physical material with no light map. For a patterned wall pass a representative
`albedo` colour. Keep direct lighting in place. This works on WebGL and WebGPU, including light from
outside the picture. The optional call leaves older streamed readers with the room's usual lighting.

The first frame builds a table of which patches light each other. Larger `spacing` in scene units
reduces setup time. Use at most twelve receivers and keep blockers simple. Each `block` uses
the object's world bounding box. After moving a blocker call `bounce?.invalidate()`. Changes
to the directional sun, plain material colours or emission update the light automatically.
Camera motion alone costs no table updates. Call `bounce?.remove()` to release it early.
See [the lighting guide](../nextgen-3d.md#light-on-fixed-surfaces) for limits and measurements.

**Light reflected from visible surfaces.** For moving light in a small room, set this once when building the view.

```js
if (gs.hd.HD.screenBounce) v.liveBounce = { kind: 'screen', radius: 4, strength: .8 };
```

The check keeps older streamed readers on their usual lighting. On WebGPU high and ultra the view gathers
diffuse colour from nearby visible surfaces. `radius` is the reach in scene units (default 6) and `strength`
scales the result (default 1). Keep the direct lights and any baked light useful on their own. The bounce
disappears when the source leaves the picture or the device uses WebGL or a lower tier. Call `v.cut()` on
teleports. For a fixed room that needs light from behind the camera, try `v.bounce(box)` first.

The screen pass samples five patches per gather pixel, ten at a cut. The grid is at most a quarter of
the drawn width and height and 256 on the long edge. The governor can reduce both dimensions again. Frame Lab lists the sample
count and small target memory. A separate surface colour attachment uses four bytes per scene pixel.
Where the device's attachment limit leaves no room, the engine can store the colour in the normal
picture at lower precision. This requires a single sample per pixel. Use the whole frame when comparing
costs, since the final pass can also apply the light. For the checks run
`node scripts/detail-test.cjs --page ssgi --webgpu` and the same command without `--webgpu`.

**Bounce light with no noise, phones too.** `v.liveBounce = 'cascades'` (WebGPU, high and ultra) lights what is round the
floor and the walls with the light they bounce, from screen-space radiance cascades (`hd3d-gpu-cascades.js`): nothing random
and nothing kept from frame to frame, so a still picture holds still, the sun going in takes its bounce with it in the same
frame and it costs the same every frame. It uses only visible surfaces. A lamp or a sunlit
floor off screen bounces nothing, so it suits rooms and small scenes better than open ground seen from far. A white room
gets bright, as a real one does (light bounces again each frame): bring it down with `strength`. A game that wants the
traced kind where rays are traced and this one on phones says `{ kind: 'traced', fallback: 'cascades' }`. On a slow phone
the effects ladder spaces its probes out (8 pixels, then 11, then 16) before the resolution drops. WebGL has none.
Checked by `node scripts/detail-test.cjs --page cascades --webgpu`.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`HdPart`), where every option and field is described.

- `ContactShadows: new (o?: { y?: number; size?: number; blur?: number; darkness?: number; opacity?: number; height?: number }) => Loose`
- `HDView: new (...a: Loose[]) => HdView`
  - `liveBounce: HdBounce | null`
  - `surfaceBounce(options?: { sun?: Loose; spacing?: number; strength?: number; bounces?: 0 | 1 | 2 | 3; ambient?: number }): SurfaceLight`
- `HD: { readonly screenBounce: boolean; readonly info: { /** Current gather grid and sample budget. bytes counts the small targets. albedoBytes is separate. */ readonly …`
- `TIERS: Loose`
- `hasHD(): boolean`
- `groundLevel(): number` How finely a Land's real bumps near the camera are drawn now: 0 none (low quality, or HD.groundRelief false) to 3; a number in HD.groundRelief picks one.
- `shed(name: string, o?: { steps?: number; kind?: 'cpu' | 'chip' | 'both'; set?: (step: number) => void; cost?: () => number }): { readonly at: number; readonly name: st…` The budget governor (as v.shed): a part of the world the quality steps may thin before the picture.
- `pickShed(list: { name: string; steps: number; kind: string; at: number; cost?: () => number }[], by: 'cpu' | 'chip' | null): Loose` Which part the governor thins next (tests): by 'cpu' | 'chip' | null (the chip doesn't say).
- `pbr: Loose`
- `rbox: Loose`
- `surface: Loose`
- `speckle: Loose`
- `thinFilm(m: Loose, film: number | { amount?: number; pattern?: 'even' | 'oil' | 'bubble' | 'shell'; ior?: number; thin?: number; thick?: number; rep?: number; channel?…` thinFilm(material, film): the pbr film option on a material of your own (a MeshPhysicalMaterial): a number 0..1 (an even coat) or { amount, pattern, ior, thin, thick, rep, channel }.
- `readonly FILM_KINDS: Readonly<Record<'even' | 'oil' | 'bubble' | 'shell', { ior: number; thin: number; thick: number }>>` The film patterns thinFilm and pbr's film know, with their ior and thickness range in nanometres.
- `scratchGlints(m: Loose, g: true | 'brushed' | 'radial' | 'scratched' | { pattern?: 'brushed' | 'radial' | 'scratched'; by?: 'uv' | 'position'; spacing?: number; streng…` scratchGlints(material, grating): the pbr grating option on a material of your own (as pbr's grating).
- `panel(col?: string | number, i?: number, w?: number, h?: number, o?: { glow?: boolean }): Loose` panel(colour, intensity, w, h, { glow }): an area light, a glowing w x h rectangle shining out of its front (-z; aim with lookAt).
- `neon(points: (number[] | Loose)[], o?: { colour?: string; thick?: number; glow?: number; i?: number; reach?: number; lights?: number }): Loose` neon(points, { colour, thick, glow, i, reach, lights }): a glowing neon tube along [[x, y, z], ...] (a Group); g.spots(list?) gives its longest runs as lamp spots for v.placeLamps (tube lights: a long tube makes a…
- `sign(w: number, h: number, paint?: (c: CanvasRenderingContext2D, w: number, h: number) => void, o?: { colour?: string; glow?: number; i?: number; reach?: number; px?: …` sign(w, h, paint(ctx, pw, ph), { colour, glow, i, reach, px, picture }): a lit sign w x h metres facing +z (turn the group to aim it) whose face you paint on a canvas; g.spots(list?) gives one lamp spot that lights…
- `lut(look: string | ((r: number, g: number, b: number) => number[]), o?: { size?: number }): Loose` lut(look, { size }): a colour look table for v.lut, from a name, (r, g, b) => [r, g, b] (screen colours 0..1) or .cube file text.
- `mark(kind: 'hazard' | 'stencil' | 'number' | 'stripes' | 'arrow' | 'logo' | 'grime' | 'rust' | 'leak' | 'oil' | 'scorch' | 'crack' | 'bullet' | 'graffiti', o?: { size?…` mark(kind, o): a ready-made decal picture for v.decal, painted in code and worn by a distress pass: v.decal(mesh, hit.point, hit.normal, gs.hd.mark('hazard', { sign: 'bolt' })).
- `readonly marks: readonly string[]` The kinds gs.hd.mark makes.
- `distress(c: CanvasRenderingContext2D, s: number, o?: { amount?: number; grime?: number; seed?: number; scale?: number }): void` distress(c, s, { amount, grime, seed, scale }): wears a picture you painted (s x s on c) the way marks are: worn through in patches, broken edges, grime low down.
- `pulse(m: Loose, o?: { at?: { value: Loose }; radius?: { value: number }; strength?: { value: number }; color?: number[] | Loose; width?: number; fill?: number }): Loose` pulse(material, { at, radius, strength, color, width, fill }): a glowing ring sweeping out from a point (sonar, shockwave).
- `Particles: Loose`
- `Mirror: new (glass: Loose, o?: { hide?: Loose[]; fresh?: () => Loose; res?: number; tint?: number; lift?: number[]; around?: (drawing: boolean) => void }) => { glass: …` An upright mirror (a dressing mirror, a shop window): traced where the view ray traces its reflections, else a planar mirror (the scene drawn again from the mirrored camera: one mirror, not several).
- `GPUParticles: new (view: Loose, o?: { max?: number; additive?: boolean; gravity?: number; drag?: number; bounce?: number; floor?: number | null; turbulence?: { strengt…` Tens of thousands of particles moved on the graphics chip with WebGPU (capped on the CPU with WebGL).
- `sun: Loose`
- `spot: Loose`
- `THREE: Loose`
- `noiseTex(): Loose` A shared 256 x 256 tiling noise texture (four noise sizes in r, g, b, a) for your own shaders: clouds, water, grass.
- `bakeRenderer(): Loose` The shared WebGL renderer for kit bakes (gs.outdoors impostor()); null without 3D.
- `bakeEnv(G?: Loose): Loose` The studio reflections for lighting a thing drawn off screen (gs.models.icon): the bake renderer's, or a WebGPU renderer's.

## From the maker kit

From [3D extras](../maker-kit.md#3d-extras):

- `fx = new Particles3D(scene)`, then `fx.fire(pos)`, `fx.smoke(pos)`, `fx.magic(pos)`, `fx.snow(pos)`
  (keep going: `.stop()`, `.remove()`, `.at(pos)`) and `fx.boom(pos)`, `fx.sparks(pos)` (one-off), or
  your own with `fx.make(pos, { life, speed, size, colors, rate, burst, shape, gravity, glow... })`.
  Call `fx.update(dt)` every frame; `fx.count` is how many are flying. `new Particles3D(scene, { seed: 7 })`
  makes the same particles every time (replays). These are small effects (tens to hundreds of dots,
  moved by the kit and drawn in two draw calls); for thousands, Next Gen has `gs.hd.GPUParticles`.

From [Game kits](../maker-kit.md#game-kits):

**Sky and weather** (`gs.sky`): `Sky(view, { time, speed })` moves the sun through the day, colours
the sky, sun, fill light and fog, and brings out stars (a `gs.hd.sun()` it moves turns a tenth of a degree
at a time, so its shadows are kept between steps: no need to step the clock yourself) (`physical: true` uses three.js's physical
sky for Next Gen). `clouds: 0..1` adds drifting clouds lit by the sun, and on Next Gen `env: true`
lights the scene's reflections from the sky; with `v.air()` their shadows cross the ground (see
[nextgen-3d.md](nextgen-3d.md#outdoor-worlds-sun-air-sky-and-grade)). `Weather(view, { kind: 'rain' | 'snow' | 'storm' })` falls around the camera;
storms flash lightning, and `onFlash(far)` is your cue for thunder. In AR the camera feed is the sky,
so use `Weather` alone. Given the level (`Weather(view, { level: world })`) it changes the world too: rain and
snow stop at roofs, the open ground gets wet and puddled and dries again, and snow settles and melts: see
[Weather that changes the world](#weather-that-changes-the-world).

From [Feel, sound, touch and 2D animation (round 9)](../maker-kit.md#feel-sound-touch-and-2d-animation-round-9):

**Next Gen extras** (`gs.hd` HDView): `v.decal(mesh, point, normal, { size, colour, paint, life })` puts a
mark on a surface that wraps over its shape (scorches, footprints, paint; capped at 40, oldest
first; on WebGPU hundreds cost no draws, as boxes in the lamps' grid), `v.caustics(glass, { tint, shade, strength })` gives a glass, a bottle or a vase the coloured shadow it throws on the table with the light its round body gathers inside it (a patch under a bowl, a line under a bottle), cut from its own shape, both backends, `v.bakeLight({ box, maps: [land.mesh] })` bakes a whole level's light on the phone the first time it is played (probes and the ground's light map, kept on the phone; docs/nextgen-3d.md), `v.bakeLight([x, y, z], { radius })` bakes the light around a point into a light probe so rooms
and caves pick up the colour of their walls and windows (several blend as the camera, or
`v.probeAt`, moves; bake once after building the level: it returns a promise and joins a frame or two later), `v.bounce(box)` adds bounce light over a level (a grid of probes: a red wall tints the floor, light from a door fills a room; WebGL and WebGPU), `v.room(box)` gives shiny things in a room box-projected reflections of that room, `v.detail(meshes)` asks for cluster detail on meshes under 8,000 triangles (big meshes get it by themselves, still or moving, copies, several materials, cut-outs, skinned and morphing: each part is drawn only as finely as shows, see docs/nextgen-3d.md; `v.detail(meshes, false)` draws them whole), what is fully hidden behind other things is left out of the frame by itself (occlusion culling, from the last frame's own depth: nothing to list; `mesh.userData.noOcclude = true` always draws a mesh, and `v.occluders(boxes)` adds big solid boxes of your own, as `gs.city` does for its buildings), and `v.shafts = 1` adds sun shafts streaming
past whatever blocks the sky (not on the lowest tier).

For light that changes during play, `v.liveBounce = 'screen'` adds diffuse bounce from visible surfaces
on WebGPU high and ultra. Keep the room playable with direct or baked light alone. For a streamed
game use `if (gs.hd.HD.screenBounce) v.liveBounce = { kind: 'screen', strength: .8, radius: 4 };`
so older apps keep their usual lighting. `radius` is the reach in scene units. Call `v.cut()` after
a camera jump. [Next Gen lighting](nextgen-3d.md) covers the other choices and their cost.

From [Props that feel alive, mirrors and a room's light](../maker-kit.md#props-that-feel-alive-mirrors-and-a-rooms-light):

**An upright mirror** (`gs.hd.Mirror(glass, { hide })`): see the page ([kits/hd.md](kits/hd.md)). Traced in the view's
own reflections where it ray traces them; else three's planar reflector with the oblique clip written for reversed
depth, a second drawing of the scene every frame.

## In real games

41 games use it (`node scripts/examples.mjs gs.hd` lists them). The shortest:

`src/games/ghost-torch.js` (Ghost Torch, AR · Spooky, 169 lines):

```js
const { Ready } = gs.rounds;
const { Particles, pbr, THREE } = gs.hd;
// …
    v = new ARView();
    sparks = new Particles(v, { max: 400, additive: true });
    geo = { head: new THREE.SphereGeometry(.2, 20, 14), eye: new THREE.SphereGeometry(.035, 8, 6) };
// …
    // Wavy cloth hem. All ghosts share a single silhouette and only vary in opacity.
    const cloth = new THREE.CylinderGeometry(.197, .25, .33, 24, 3, true);
// …
    for (let i = 0; i < pos.count; i++) {
      const fall = (.165 - pos.getY(i)) / .33;
      const phase = 6 * Math.atan2(pos.getX(i), pos.getZ(i));
      pos.setY(i, pos.getY(i) + .052 * fall * fall * Math.cos(phase));
      pos.setX(i, pos.getX(i) + .045 * fall * fall);
```

`src/games/tile-isles.js` (Tile Isles, Board · Tiles, 172 lines):

```js
const { Table, slab, dot, fuse, sounds } = gs.tabletop;
const { pbr } = gs.hd;
// …
    // one of each tile, built from simple shapes and joined up; every tile laid is a copy
    const R = SIZE * .95, base = t => { const m = new Mesh(new CylinderGeometry(R, R, .16, 6), pbr(KIND[t].col, t === LAKE ? { rough: .06, clear: 1 }
// …
    const put = (g, geo, mat, x, y, z, ry = 0) => { const m = new Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; g.add(m); };
    const leaf = pbr('#2a6e38', { rough: .9 }), trunk = pbr('#6a4a2c', { rough: .9 }), wall = pbr('#f2e8d6', { rough: .8 }), roof = pbr('#b8402e', { r
```
