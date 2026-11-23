# On-Device 3D Asset Generator (`gs.models.generate`)

Trains the compact dual-head residual neural network that predicts Option A+B+C 3D assets (`Float32Array(320)` matching `ASSEMBLE_SCHEMA`) from text prompts, 2D stroke sketches, or both, and ships quantized int8 weights directly in `src/kit/models/gen-model.js` (plus `gen3d-model.onnx` verified via `onnxruntime-web`).

## Architecture
- **Input (`417` dims)** (`src/kit/models/gen-features.js`):
  - `192`: L2-normalized FNV-1a hashed full-prompt word unigrams, prefixes, bigrams, and character 3-grams.
  - `160`: L2-normalized head-noun channel (last word + last bigram + char 3-grams) preventing adjective dilution.
  - `53`: 2D silhouette & structural descriptors from 28×28 antialiased stroke rasterization (`6×6` spatial grid, row/col thickness profiles, aspect ratio, bilateral symmetry, ink density, band widths, arch/frame hollowness, vertical center-of-mass, top-vs-bottom width balance).
  - `2`: modality flags (`hasText`, `hasSketch`).
  - `10`: deterministic `seed` Fourier harmonics for seeded variation.
- **Network**: Residual MLP (`417 → 256 → 256 → 256` with ReLU + skip connections) + **v3 disentangled prototype geometry head**, `415.6 KB` raw weights (per-row int8 trunk/main heads + exact float32 prototype sculpt geometry decoder `wg_c` & biases).
- **Item head** (`wj`, 156 classes): one score for each thing it can make (the 28 sculpt archetypes, then each builder's kinds: `itemList` in `gen-features.js`). It picks what is made and gives `generate.choices` its guesses; the words it was trained on ship with the weights (`generate.known`).
- **Dual Output Heads**:
  - Main continuous & categorical heads (`96` header/material floats + `400` header/material logits) predicting domain, archetype `kind`, biome wear/moss/snow, and 4 multi-material Option B slots (recipes, blend/heightBlend graphs, colours, glow).
  - Disentangled prototype geometry head (`p_kind = Softmax(z_kind * 3.0)` → `224` primitive continuous floats in exact float32 + `369` primitive categorical logits), isolating all 28 handcrafted Option A sculpt geometries from colour/biome bleed for sub-millimeter alignment across prompts and sketches.

## Retraining
About a minute on one core (the dataset 25 s, 30 passes of training 40 s), so it runs where you are.
```bash
node scripts/gen3d-model/build-dataset.mjs scripts/gen3d-model/data 60000
OPENBLAS_NUM_THREADS=1 python3 scripts/gen3d-model/train.py scripts/gen3d-model/data 30
node scripts/gen3d-model/verify.mjs
npm run kit-test
```

## Looking at what it makes
```bash
node scripts/gen3d-model/sheet.cjs out.png "prompts=police car|red sports car|glowing cyan rune sword" sketch=sword,star,squiggle plain
node scripts/gen3d-model/sheet.cjs out.png "prompts=glowing cyan rune sword|dragonscale shield" zoom=1.4 --webgpu
node scripts/gen3d-model/sheet.cjs out.png prompts= sketch=vase,blob,heart,bottle mode=freeform shape=round choices
node scripts/gen3d-model/sheet.cjs out.png "prompts=mushroom|golden pistol" perf   # main-thread time: generate() against generate.make()
node scripts/gen3d-model/look-check.cjs --base origin/main   # the PR check's picture check: what each is, its colour, both backends, no worse than main
node scripts/gen3d-model/play.cjs out.png [--webgpu]       # in play: a field of copies (gs.props), a few dropped as bodies (gs.models.solid), their icons, the numbers
node scripts/gen3d-model/play.cjs --kept                    # two launches on one profile: the second must sculpt nothing
```
A cell for each prompt or test drawing, labelled with what the network picked; `plain` adds the builder's own thing
under each one that went to a builder, `zoom` comes closer, `uv=` tries another texture repeat, `choices` writes the top three
guesses, `simplify=0` draws sculpts unthinned, `shape=` makes drawings flat, puffy or round. Look at both backends.
The weights file (`src/kit/models/gen-model.js`) is 568 KB as JavaScript (the 416 KB of weights written as base64), in
its own chunk, loaded the first time a game asks for `generate`.
