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
- **Item head** (`wj`, 484 classes): one score for each thing it can make (the 28 sculpt archetypes, then each builder's kinds, then the 312 everyday things of `src/kit/models/gen-things.js`: `itemList` in `gen-features.js`). It picks what is made and gives `generate.choices` its guesses; the words it was trained on ship with the weights (`generate.known`), and so do the everyday things' keys in the order it learned them. An everyday thing trains only its domain and item: its shapes and materials come from `gen-things.js` exactly.
- **Dual Output Heads**:
  - Main continuous & categorical heads (`96` header/material floats + `400` header/material logits) predicting domain, archetype `kind`, biome wear/moss/snow, and 4 multi-material Option B slots (recipes, blend/heightBlend graphs, colours, glow).
  - Disentangled prototype geometry head (`p_kind = Softmax(z_kind * 3.0)` → `224` primitive continuous floats in exact float32 + `369` primitive categorical logits), isolating all 28 handcrafted Option A sculpt geometries from colour/biome bleed for sub-millimeter alignment across prompts and sketches.

## Retraining
About 25 minutes on one core (the dataset 3 min, 30 passes over 150,000 samples 22 min). A thing added to or taken from
`gen-things.js` needs this; until then it is never guessed (the weights list the things by key).
```bash
node scripts/gen3d-model/build-dataset.mjs scripts/gen3d-model/data 150000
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
node scripts/gen3d-model/sheet.cjs out.png "prompts=a spoon|a bow|a car" review cols=5 cell=300x260 per=25   # the review camera: words in a band above, each thing fitted to its cell and seen from its widest side, a scale bar and its size; per=25 also writes out-01.jpg... a page of 25
node scripts/gen3d-model/sheet.cjs out.png prompts= sketch=qd:cat,qd:teapot,qd:castle review per=25   # real drawings (drawings.json) made as the things drawn, each drawing in its cell's corner
node scripts/gen3d-model/look-check.cjs --base origin/main   # the PR check's picture check: what each is, its colour, both backends, no worse than main
node scripts/gen3d-model/play.cjs out.png [--webgpu]       # in play: a field of copies (gs.props), a few dropped as bodies (gs.models.solid), their icons, the numbers
node scripts/gen3d-model/play.cjs --kept                    # two launches on one profile: the second must sculpt nothing
```
How long it takes, and whether a change meant only to be quicker still makes the same things:
```bash
node scripts/gen3d-model/speed.cjs "an elephant|a shield with a lion on it|a snowy ramen" --json main.json   # on main: made fresh (and the longest frame meanwhile), then asked again
node scripts/gen3d-model/speed.cjs "an elephant|a shield with a lion on it|a snowy ramen" --vs main.json     # on the branch: each beside main's, and 'same' when every mesh's points, colours and materials match bit for bit
node scripts/gen3d-model/speed.cjs "a snowy ramen" --profile warm out.cpuprofile                             # where the time went (fresh or warm), the slowest functions printed
```
A cell for each prompt or test drawing, labelled with what the network picked; `plain` adds the builder's own thing
under each one that went to a builder, `zoom` comes closer, `uv=` tries another texture repeat, `choices` writes the top three
guesses, `simplify=0` draws sculpts unthinned, `shape=` makes drawings flat, puffy or round. Look at both backends.
`drawings.json` holds one real drawing of each of 22 things from Google's Quick, Draw! (CC BY 4.0, quickdraw.withgoogle.com/data),
as `[[xs, ys], ...]` a stroke: `sketch=qd:<name>` draws one, and the kit test checks a drawn thing is made as itself.
The weights file (`src/kit/models/gen-model.js`) is about 880 KB as JavaScript (the weights written as base64), in
its own chunk, loaded the first time a game asks for `generate`, with the word map (`gen-words.js`, about 70 KB).

## The word map
Words it never learned, to the nearest name it knows (a beagle a dog, a kayak a boat, a flamingo a pink bird), from
WordNet's "is a kind of" chains and GloVe word vectors; neither ships, only the map. Also the names it knows that hold a
mapped word (left whole), a Bloom filter of real words near ones it knows (spelling leaves them be), and the names it was
taught for each sculpt and builder kind (`TAUGHT`: what `generate` reads as a thing named, 'a knight shield' a shield). A
mapped word is a guess (`spec.sure` false) unless its row ends in `!` (`FORCE` in word-map.py: 'ruby' is a red gem, not
something near one); a singular of a plural name maps to it ('reed' to reeds), and a word met mostly as its plural
('nachos') is mapped as its one. A word keeps to its family (`FAMILY`: birds, fish, insects, mammals, food and plants,
clothes, vehicles, furniture...): a near name that makes a thing of another family is not taken (a condor is no 'raptor',
which makes the t rex), and when no name of its own family is near, the family's stand-in is, its row ending in `~`
(nachos bread, a duvet a pillow; `STAND` says a few by hand). generate() lists those words in `spec.standIn` and marks
their swap `standIn`, so a game can say it made a stand-in. Remake it after
the names change (it reads `names` from a dataset's meta.json; a small dataset is enough):
```bash
pip install nltk gensim     # WordNet 3.0 through nltk.download('wordnet'); GloVe 6B 300d as gensim's glove-wiki-gigaword-300
node scripts/gen3d-model/build-dataset.mjs /tmp/ds 2000
NLTK_DATA=<nltk dir> python3 scripts/gen3d-model/word-map.py <glove-wiki-gigaword-300.model> /tmp/ds
```
