# Measuring the procedural sky

The high and ultra WebGPU sky casts a ray at half the screen width and height.
The ray can take 16 or 24 steps, or 64 for a still. Wherever it finds cloud it
also checks how much sunlight reaches that point. These changes live inside
[the WebGPU sky](../src/kit/hd3d-gpu-sky.js). Games still request clouds through
`gs.sky.Sky`. The painted sky, WebGL and lower tiers keep their existing paths.

## Where the ray can end

`HD.cloudBounds` is on by default. Set it to `false` before the first sky frame
to measure the full march. The weather texture is a periodic 256 × 256 field.
Each red texel contributes to the local cloud cover. We can bound the cover
of an entire ray segment without sampling each point.

1. [Build maxima](../src/kit/cloud-bounds.js) on successively coarser grids.
   Each cell stores the highest red byte over itself and its eight neighbours,
   wrapping at both seams. The grids from 128² down to 1² fit side by side in a
   256 × 128 single-channel texture.
2. Look at the last half of the ray through the deck. Pick the smallest grid
   cell as wide as the segment's horizontal radius plus the bilinear footprint.
   One read at the midpoint then covers every weather tap on that half.
3. Let `c` be the largest possible coverage. Even a billow with maximum density
   needs a vertical profile greater than `1 − c`. Its top is at `(1 + c) / 2`
   or lower, and the profile rolls off with smoothstep over its last 40%.
   Since `smoothstep(u) = u²(3 − 2u)`, an upper bound on its inverse at `c`
   is `√c`. Substituting that bound once gives `√(c / (3 − 2√c))`.
4. The height along the ray is a concave quadratic, so the chord from the base
   to the ray's endpoint is a lower bound. Once even the chord is above the
   highest possible cloud, the remaining samples must be empty. Keep the
   original spacing, jitter and first half of the march. Only the loop limit
   changes. The shader includes margins for texture and position rounding.

The CPU table takes 32 KiB per live weather texture, plus 16 KiB scratch during
construction. A sky holds its own 32 KiB GPU texture without mipmaps and releases
it at disposal. The CPU copy is shared through a weak reference to the source.
A different texture layout, a changed texture version or very large camera or
wind offsets take the full march.

## Reusing one density for sunlight

`HD.cloudSunReuse` is an independent opt-in experiment. Set it to `true` before
the first sky frame. The five sunlight taps represent segments out to 1 km.
Keep the two distant taps. For the first three, the ray has already sampled
the coarse density at zero before eroding the cloud's edge. Reuse that value
and take one more sample. Given the original weights `w` and distances `x`,
write `Mk = Σ w xᵏ`. The new sample at `M2 / M1` gets weight `M1² / M2`,
and the tap at zero receives the rest of `M0`.

This preserves the original sum for every constant, linear or quadratic density
profile. Real billows include higher frequencies, so the resulting light can
differ. There are three additional density reads per lit point instead of five.
The optical thickness along the eye ray, cloud silhouette and ground-shadow
algorithm stay the same. This changes neither the public maker API nor the
contents of a streamed game.

## Desktop measurements, 15 December 2026

Five fresh Chrome runs on an Apple Metal 3 WebGPU adapter measured GPU time
for the cloud pass at 544 × 960 cloud pixels. Each run alternated all three
variants at eight poses for 48 moving frames each, giving 1,920 samples per
variant. The table averages each statistic over the five runs.

| Cloud march | Mean, ms | Median, ms | p95, ms | Mean change |
| --- | ---: | ---: | ---: | ---: |
| Full | 1.248 | 1.101 | 2.399 | — |
| Bounded, default | 1.193 | 1.036 | 2.504 | −4.4% |
| Bounded with sunlight reuse | 1.091 | 0.957 | 2.202 | −12.6% |

The default improved the mean in all five runs. The average p95 went up
by 0.105 ms. A sparse sky gave the most benefit (1.032 → 0.870 ms).
In a storm there is less empty space to skip and the extra lookup cost
more than it saved (1.377 → 1.416 ms). Three further paired runs comparing
alternate bounds showed a smaller p95 in the default pass (2.469 ms vs
2.512 ms full). The direction of the tail change varied, so the evidence
supports a mean saving without a reliable tail improvement.

The CPU table carries two column maxima forward at each pixel. Across
five fresh Node 26 processes that cut the median cold CPU cost of building
it from 5.07 to 3.59 ms on the synthetic weather test. For 32 more builds
per process, the median reported time was 0.20 ms and median p95 was
0.39 ms. A live texture only needs this work once per weather version.

The bounded pass matched the full raw RGBA16F target at all eight test
poses. In the separate lighting checks each of 23 PNGs matched byte for
byte at both 240 × 320 and 360 × 640. All 11 WebGPU checks passed in each
mode and size. The WebGL fallback check also passed. With sunlight reuse,
13 of 23 PNGs were unchanged at each size. Across the other ten 360 × 640
images, mean absolute RGB channel error was 0.023 on a 0–255 scale.
193 of 2,304,000 pixels had a channel difference above 3, with a peak of 13.

For two games streamed over loopback we froze the running game, baked
352 × 616 cards at the game camera and pitched up 0.35 radians, and repeated
the full pass to check stability. The bounded cloud and final card matched
the full pass exactly for all four views. The sunlight approximation kept
every opacity value. The largest RGB channel difference across two runs
was 6 in Chalk Ridge and 33 in Solis Bay, where mean error reached 0.041
in the upward view. Those isolated differences are a reason to keep it
opt-in. The game clock stops after first input for this comparison, so the
initial weather may vary slightly between runs.

## Reproduce

```sh
CLOUD_TIMES=1 node scripts/kit-test.mjs cloud-bounds
CHANNEL=chrome node scripts/detail-test.cjs --page cloud-cost --webgpu --q 'w=544&h=960&loops=48'
CHANNEL=chrome node scripts/detail-test.cjs --page sky --webgpu --q bounds=0 --shots /tmp/sky-full
CHANNEL=chrome node scripts/detail-test.cjs --page sky --webgpu --shots /tmp/sky-bounded
CHANNEL=chrome node scripts/detail-test.cjs --page sky --webgpu --q reuse --shots /tmp/sky-reuse
CHANNEL=chrome node scripts/detail-test.cjs --page sky
CHANNEL=chrome node scripts/three-groups.mjs --clouds
```

Use `--q 'w=360&h=640'` for the taller lighting check, adding `&bounds=0`
or `&reuse` to the same query to change mode. The streamed check uses
separate animation frames for each bake, verifies that the camera changes
the picture and rejects discrepancies in the full repeat or bounded pass.

Use a real WebGPU adapter for timings. The first browser check isolates the
cloud march and alternates the three modes at matching poses. It reports
GPU timestamps where supported. The fallback measures CPU submission through
queue completion and labels that separately. It compares the raw half-float
targets before temporal blending and uses a fixed background and display curve
for an approximate RGB error. The sky checks render the actual atmosphere,
ground, shadows, camera turns, cuts and still pictures. The low-sun check
follows the tilted solar path and samples a fixed band above the disk.

Treat results as measurements of one WebGPU pass. Whole-frame performance
also depends on how much work the rest of the scene needs, and the cost
of a texture read varies across phone GPUs. Confirm image comparisons and
frame times on target phones before enabling the light approximation by default.
