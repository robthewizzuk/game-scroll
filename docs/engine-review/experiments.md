# What changed in isolated builds

[Recommendations](README.md) · [Code and tests](evidence.md) · [System decisions](systems.md)

All size experiments used the recorded main source and installed lockfile, with variants made only in temporary copies. **These are artifact sizes and static import graphs.** Downloads depend on caching and the host, and runtime memory depends on decoding and GPU allocation. The current branch timing comparison is a [separate test](evidence.md#startup-measurements). No change below is in the application.

## 1. Filter web assets at build time

**Adopt after a web regression check.** The [opening cast builder](../../scripts/opening-cast.mjs#L22) collects pieces for Solis Bay, Parcel Dash and Long Shadow. All three are Next Gen titles excluded by the [web policy](../../src/web.js#L1). The [Vite plugin](../../vite.config.js#L223) still emitted the files in web builds.

| Web production output | Files | Bytes |
|---|---:|---:|
| Existing | 285 | 120,752,284 |
| Trial, skip the opening cast plugin for `VITE_WEB=1` | 217 | 52,791,811 |
| Removed | 68 | 67,960,473 (56.3%) |

The trial changed the plugin guard to `versions && env.VITE_WEB !== '1' && openingCast(…)`. The standard web test was run with that configuration. All checks passed, including excluded games, links, a 3D board, a Phone game and the QA panel. This removes almost 68 MB from the deployed directory. It does **not** imply that an ordinary visitor was downloading those assets.

For production, filter the cast inputs by target eligibility so a future web-eligible title can still preload its own pieces. Add a build assertion that every emitted piece has a reachable consumer, and an inverse test for the native build. Keep board rendering intact. Do not remove 3D as a whole from web.

## 2. Load a smaller 3D group first

**Prototype before merging.** [The public loader](../../src/gamescroll.js#L250) groups 25 names under a single `3d` import and waits on model and prop prerequisites. Only 66 games directly reference this group. A compile experiment used the existing public getters, `pick`, `loadParts` and `StillLoading` contract and split the re-exports as follows.

| First group needed | Names or rule | Games | Example |
|---|---|---:|---|
| No 3D | No declared 3D name | 193 | A typical Phone or Pocket game |
| Light | Only `toon` and/or `bricks` | 22 | Bumper Bowl, Blueprint Stack |
| View | Only a subset of `hd`, `ar`, `tabletop`, `physics3d` and `THREE` | 36 | Bunker Breakout, Carrom |
| World | At least one of the other 18 names, plus View as required | 8 | Solis Bay, Long Shadow |

The two new modules re-exported the named namespaces from [gs-3d](../../src/gs-3d.js). The remaining group retained the model and prop readiness work. Each group continued to request the existing GPU path. Because imports are shared, percentages cannot be added across rows. A game with multiple groups takes their union.

| Additional JS beyond entry | Main raw bytes | Trial raw bytes | Main → trial gzip estimate | Raw change |
|---|---:|---:|---:|---:|
| Light, WebGL | 4,690,799 | 1,842,253 | 1,653,226 → 558,287 | −60.7% |
| View, WebGL | 4,690,799 | 1,913,899 | 1,653,226 → 579,221 | −59.2% |
| World plus View, WebGL | 4,690,799 | 4,668,119 | 1,653,226 → 1,644,487 | −0.5% |
| Light with WebGPU and console passes | 5,605,860 | 2,905,533 | 1,937,858 → 898,824 | −48.2% |
| View with WebGPU | 5,601,226 | 2,927,346 | 1,935,698 → 904,252 | −47.7% |
| World plus View with WebGPU | 5,601,226 | 5,578,546 | 1,935,698 → 1,926,957 | −0.4% |
| All three groups, WebGL | 4,690,799 | 4,691,027 | 1,653,226 → 1,654,035 | +228 bytes |

The entry grew by 860 raw bytes in the trial. Pulling all WebGL groups uses 31 files instead of 27. The Light WebGPU row includes the console GPU passes, which a bricks-only user may avoid. In bundled test mode the loader can preload all groups, hiding the potential benefit. File count, simultaneous requests and execution order matter.

**Validation so far.** The production trial built, all 110 names passed the type-surface check and the `pick-games` kit test passed. In a new Node process per cohort, `offers`, `loadParts`, `partsReady`, `hasAll` and module imports succeeded for all 259 games. The Light and View cohorts did not mark `models` loaded. Games shared module state within a cohort. These checks do not exercise game construction, first draw, GPU effects, side effects of delayed initialisation or frame pacing.

**Decision test.** Put the grouping behind a build flag and derive the sets from the same code as the manifest. Inspect hidden dynamic imports and any shared model, material or GPU initialisation a lighter game expects. Run fresh browser processes for each of the 66, both GPU paths where supported, real streamed loading on phones, and Light → View → World → Light. Verify constructors, output, inputs, shader fallback and release. Cross the split on and off with the [first-card loading change](evidence.md#why-the-first-card-can-wait-for-the-sixth) on and off. Otherwise a neighbouring card may mask the saving. Accept if measured bytes *and* first response improve for the lighter cohorts with no heavy-start or residency regression beyond agreed noise. If they do not, keep the current grouping and separate the heaviest optional families one at a time. This experiment does little for Solis itself.

### Measurement recipe

Use `npm run build -- --mode production --manifest --outDir stream` and, separately, `npm run build:web -- --manifest --outDir web-base`. Exclude the diagnostic `.vite` folder. For a JS root, recursively follow the static `imports` keys in Vite’s manifest, deduplicate by output filename and subtract the `index.html` static JS set. For GPU rows add the static closures of `three.webgpu.js` and `hd3d-gpu.js`, plus `toon3d-gpu.js` where indicated. Apply Node’s default `gzipSync` independently to each emitted file for a consistent comparison. Further dynamic imports, assets, caches, service workers, transport compression and parsing cost are outside this calculation.

| Other streamed build facts | Main | Work |
|---|---:|---:|
| All artifacts in bytes | 120,752,077 | 120,763,996 |
| Entry JS, raw / estimated gzip | 1,017,911 / 381,744 | 1,016,462 / 378,125 |
| Incremental `gs-3d` JS, raw / estimated gzip | 4,690,799 / 1,653,226 | 4,694,852 / 1,653,749 |
| Icon group JS, raw / estimated gzip | 647,007 / 292,571 | 647,007 / 292,571 |
| Opening cast files | 67,956,983 | 67,956,983 |
| ONNX Runtime Web Wasm file | 14,848,852 | 14,848,852 |
| Four Rapier Wasm files combined | 11,198,711 | 11,198,711 |

Both 2D and 3D choose scalar or SIMD in [physics](../../src/kit/physics.js#L31) and [physics3d](../../src/kit/physics3d.js). Do not charge a single game for all four. The speech worker explicitly [sets its Wasm URL](../../src/kit/speech-worker.js#L100) from the ML base. The emitted Wasm matches the source referenced by [vision-files](../../src/kit/vision-files.js#L18) byte for byte. Trace the real worker request and pick one version-matched source per target. Prefer the bundled runtime for native if available and load model data separately. Double downloading was not measured. [ONNX deployment guidance](https://onnxruntime.ai/docs/tutorials/web/deploy.html)

## 3. Package opening characters by content and measure decode

**Keep the existing format until a phone test supports a replacement.** A high-value change independent of encoding is to separate a piece’s content identity from its generator version. Across main and work, all 68 compressed files were identical by SHA-256 when matched by piece suffix, even though their versioned filenames changed. A version check still has to invalidate incompatible recipes. Keep versions in the mapping and reuse the exact content hash for unchanged blobs where distribution and caching allow it. Do not assume that an app store would transfer unchanged bytes twice.

The existing [packer](../../src/kit/models/cast-cache.js) uses typed arrays, alignment and compact ribbons. The two largest files are head pieces of 21,556,264 and 17,629,607 compressed bytes, 57.7% of the set. They are the first place to split visible geometry from later detail.

| Lossless encoding trial | Bytes for 68 | Saving vs current | Decode for the two largest, desktop median |
|---|---:|---:|---:|
| Current gzip level 3 | 67,956,983 | — | 206 ms |
| Gzip level 9 | 66,278,022 | 2.5% | 199 ms |
| Group similar byte positions, gzip level 3 | 57,276,256 | 15.7% | 269 ms |
| Meshoptimizer encoding, gzip level 3 | 58,703,022 | 13.6% | 180 ms |

Every candidate decoded byte-for-byte to the original 136,882,968 bytes across the 68 pieces. For the byte grouping trial, transpose bytes within each eligible typed array by component/vertex stride before gzip, skipping arrays below 512 bytes. For [Meshoptimizer](https://github.com/zeux/meshoptimizer/blob/master/js/README.md), encode applicable vertex groups at level 3 and indices as index sequences to preserve order. Use a small offset table and retain original arrays when the encoding is larger. The probe used build-side `meshoptimizer@1.3.0` in a temporary folder and the decoder already shipped with the installed Three package. No package was added to the project.

The timing measures warm, in-memory Node `gunzipSync` and any inverse transform summed for the two largest pieces. One warmup and eight timed rounds per method with varying order, exact output checks outside the timer. Other workstation work could overlap. It excludes I/O, browser `DecompressionStream`, model construction, transfer and GPU upload. The prototypes allocate a second output buffer. A smaller file can cost peak memory or delay first play. Measure worker time, peak live bytes and visual parity on phones. Use a versioned decoder and fallback to existing procedural generation if a piece cannot load.

## 4. Fix a module boundary before replacing a library

A Node deprecation warning traced to `three-subdivide@1.1.5` resolving its CommonJS entry and calling `require('three')`. The [wear adapter](../../src/kit/models/wear.js) uses flat subdivision, split and preserve-edges options with a triangle limit. In separate Node runs, importing `three-subdivide/src/index.js` suppressed that warning. Five shapes produced the same 13,968 position entries and the same combined attribute/index SHA-256 under both paths.

This supports an upstream ESM export or one pinned adapter with a parity test. The deep path is an implementation detail. Vite can resolve the package’s `module` field already. There is no evidence of a phone rendering error in this test. Consider a smaller custom flat splitter only if the upstream path fails and seam, UV, normal and topology fixtures agree. [Package source](https://github.com/stevinz/three-subdivide)
