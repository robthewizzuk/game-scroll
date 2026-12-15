# Indirect light on a phone

Use the ordinary direct lights first. Check that the game is readable on WebGL and at the
lowest tier. Spend extra time only where the player can see a change. [Maker examples](kits/hd.md)
and [view settings](nextgen-3d.md#light-on-fixed-surfaces) cover the calls and limits.

| Situation | First choice | Benefit | Main limitation |
| --- | --- | --- | --- |
| Small room with fixed walls, bright floor or luminous liquid | `v.surfaceBounce?.(options)` | WebGL and WebGPU. Walls keep lighting each other when the camera turns. | Register the receiving surfaces and approximate blockers. |
| Moving coloured surfaces close to other geometry | `v.liveBounce = { kind: 'screen', radius: 4 }` when `gs.hd.HD.screenBounce` is present | The bounce follows live pixels. No scene copy for tracing. | WebGPU high and ultra. A source outside the picture contributes no new light. |
| A fixed set lit from out of view, where the materials of the whole scene must receive indirect light | A baked grid from `v.bounce`, or a finite traced grid on eligible devices | Can light moving actors. A finite grid frees tracing resources after the requested rounds if nothing else needs them. | Setup, storage, light leaks between probes and settling time. |
| Reflective hero object | Mark the reflector explicitly. Check it on the actual camera path. | Limits the expensive effect to a visible feature. | The visible screen can miss reflections. A tracing-capable device can fill some gaps at extra cost. |

Keep scene-wide tracing off by default on phones. Avoid stacking several indirect passes on the
same light. An unqualified frame time measured on a Mac cannot set the budget of a phone.

## Reuse the level itself

The engine knows when a surface is a floor or a box. [Surface light](../src/kit/surface-light.js)
divides just the selected faces into small patches. It checks facing, distance, area and blocker
visibility once for each candidate pair. The geometry stays constant when the sun changes.
Recolouring a table of links then approximates up to three diffuse bounces. Camera motion alone
costs no solver work or map uploads. Receivers still read their light maps as the scene draws.

Each [link](../src/kit/light-links.js) fits in one 32-bit word. Ten bits address an RGB triplet
and 22 bits encode its transfer weight. A row begins at a separate offset. The test room has
189 patches and 25,780 links. Its maps occupy 864 bytes and the link table uses 103,876 bytes,
down from 206,240 bytes for two arrays and a row table. The solver has additional work arrays.
Use the Frame Lab counters to include setup cost when weighing this against the first move.

[Lava Gate](../src/games/lava-gate.js) can use what its simulation already knows. Drops distribute
their volume over nearby cells. [The fluid adapter](../src/kit/fluid-light.js) transfers their
light to the banks using precomputed local connections. There is no new GPU readback and no
screen history. This approximation works in a shallow channel. A falling sheet of liquid or
a tall fountain would require source heights.

## Spend screen samples together

[Screen bounce](../src/kit/hd3d-gpu-screen.js) gathers at one quarter of the internal width
and height with a 256 pixel cap on the long side. On a 390 × 760 draw it uses a 98 × 190 grid.
Five samples per cell give 93,100 candidate patches and 595,840 bytes of small render targets.
The first draw and the first frame after a camera cut use ten samples per cell (186,200 patches).
That spends twice as much where history cannot help. The loop bound is a uniform.
The governor can reduce both dimensions to 70% and 50% without a shader change. Disabling
temporal spreading selects the separate 32-sample spatial path.

- The tap pattern and filter share a design. Advance two fifths of a turn per radial stratum,
  or three tenths on the first draw. The starting angle follows the radial offset. The
  [pattern search](../scripts/ssgi-pattern.mjs) scores repeating bands that survive both the
  spiral and a five-cell filter. It also models shorter filters at edges and how much of
  each pattern remains after blending frames. Check the result on pans and after a cut.
- A ceiling sees more of the floor than the sky. Steer samples towards the receiver's normal
  while giving every direction a chance. Correct the weight for the change in angle. Reject
  opposing geometry, empty sky and a blocker seen halfway between the two points. This is a
  visibility estimate. A very thin intervening object can still leak light.
- Use the reflectance of the same patches to estimate further diffuse bounces. A geometric
  series gives each colour channel a gain capped at 1/0.56. Missing coverage counts partly
  as darkness. This avoids treating one weak sample as a whole room. Zero incident light
  still returns zero. There is no extra sampling loop for these bounces.
- Thin beams of light can fall between all five samples. Averaging each cell's colour with its
  equally weighted neighbours then loses too much light. Instead each cell stores its colour
  multiplied by a measure of coverage, with the coverage in alpha. Filter all four channels
  together and divide once. A dimly lit wall with many valid samples still gets a vote.
- The [temporal filter](../src/kit/hd3d-gpu-spread.js) samples the centre plus eight neighbours
  at offsets of 1.5 cells. Linear filtering covers the surrounding 5 × 5 cells. Depth and normal
  checks limit bleeding across corners. Reprojection follows motion and rejects disocclusions.
  A still camera holds a converged estimate and a reference for detecting later changes. Call
  `v.cut()` when replacing a room at the same camera pose, as in [Door Committee](../src/games/door-committee.js).
- The pass uses half-float colour targets. The optional packed-float render format is not
  required. See [WebGPU texture capabilities](https://www.w3.org/TR/webgpu/#plain-color-formats).
  A separate diffuse attachment normally needs four bytes per drawn pixel. At a tight attachment
  limit, [packing](../src/kit/hd3d-gpu-pack.js) shares the normal target using an octahedral
  normal and square-root RGB. The reserved values for clear, glass and water survive. This
  requires nearest sampling and one sample per pixel. Blending packed values would mix bits
  between surfaces.

## When a few rays help

The [traced grid](../src/kit/hd3d-gpu-bounce.js) rotates coherent batches using a deterministic
sequence of orientations. Each eligible phone frame can update at most 48 probes with 32 rays
each. That is 1,536 rays, a quarter of the default desktop grid's 6,144. It updates fewer
probes each frame, so check time to convergence as well as per-frame cost. A streaming game
can ask for `fallback: 'screen'`. Tracing remains subject to device, quality and failure checks.

For a fixed room, an explicit box and `rounds` enable a [finite update](../src/kit/fixed-bounce.js).
New scene geometry must arrive before updates count. The converged atlas can outlive the
acceleration structure, working targets and ray history. A changed sun, environment, budget or
explicit level change can require a new solve. Use a live path if moving geometry itself needs
to light other objects.

## Compare with the same view

The [comparison room](../scripts/detail-test/lighting.html) includes two coloured walls, a
ceiling shielded from direct light and a crate. It changes the lens while leaving the sources
in place. The second test uses a low warm sun, another camera position and a moved crate.
The high-tier desktop reference is a settled 6,144-ray grid with its own errors, especially
near edges. Both probe grids get 20 lit rounds before the first comparison. The script records
raw error and error after fitting one gain to the indirect component in the wide image and
reusing it for the crop. Comparisons exclude pixels with little difference between direct
lighting and the reference.

These are example mean absolute differences in 8-bit channels on desktop Chrome with WebGPU.
Each pair gives wide and cropped views. Lower values are closer to the reference.

| Method | Daylight | Daylight, fitted | Lower sun | Lower sun, fitted |
| --- | --- | --- | --- | --- |
| Direct only | 64.26 / 88.60 | — | 36.28 / 46.67 | — |
| Screen gather | 10.95 / 12.01 | 10.94 / 12.17 | 7.48 / 10.19 | 7.31 / 10.17 |
| Screen cascades | 17.16 / 49.20 | 5.81 / 35.50 | 15.73 / 29.17 | 5.80 / 17.73 |
| Fixed surfaces | 5.59 / 6.98 | 5.07 / 6.85 | 5.10 / 6.34 | 4.49 / 5.82 |
| 1,536-ray grid | 1.84 / 1.54 | 1.84 / 1.55 | 1.05 / 0.62 | 0.96 / 0.82 |

The cropped view shows why a known room layout is valuable. Keeping light from outside the
picture helps more than increasing screen samples. On this small static set the lower ray
budget got close to the larger grid after convergence. That result says little about a mobile
GPU tracing a changing city. Camera motion, geometry updates and setup costs all matter.

The [slatted room](../scripts/detail-test/spread.html) checks a different question. How close
does the five-sample filter get to full spatial sampling, alongside the other temporal effects?
Here the error takes the largest channel difference at each pixel and then averages over the
image. On the same adapter it measured 1.18 levels out of 255 at rest, 1.88 in motion and
1.57 just after a crate moved. With SGSR 2 at 70% scale the errors were 1.29, 1.91 and 1.70.
Both camera cuts gave the same first frame from two different starting positions.

## Reproduce on your own adapter

```sh
node scripts/ssgi-pattern.mjs
CHANNEL=chrome node scripts/detail-test.cjs --page lighting --webgpu --shots /tmp/gs-light
CHANNEL=chrome node scripts/detail-test.cjs --page lighting --webgpu --q late
CHANNEL=chrome node scripts/detail-test.cjs --page lighting --webgpu --q 'late&reverse'
CHANNEL=chrome node scripts/detail-test.cjs --page ssgi --webgpu --q 'w=390&h=760&bench'
CHANNEL=chrome node scripts/detail-test.cjs --page spread --webgpu
CHANNEL=chrome node scripts/detail-test.cjs --page spread --webgpu --q up
CHANNEL=chrome node scripts/detail-test.cjs --page ssgi
CHANNEL=chrome node scripts/detail-test.cjs --page surfaces --webgpu
CHANNEL=chrome node scripts/detail-test.cjs --page surfaces
CHANNEL=chrome node scripts/detail-test.cjs --page packing --webgpu
CHANNEL=chrome node scripts/detail-test.cjs --page fixed --webgpu
CHANNEL=chrome node scripts/light-texts.cjs
npm run build:bundled
CHANNEL=chrome node scripts/lighting-games.cjs
CHANNEL=chrome node scripts/lighting-games.cjs --webgl
```

A labelled pass excludes shared scene and final composition work. Compare the whole frame
and the fenced batches too. Browser GPU timestamps are quantised and can arrive late. A null
timing indicates no usable sample. The script reports the number of readings. Repeat with
`reverse` and check real devices at sustained load before changing quality defaults.
