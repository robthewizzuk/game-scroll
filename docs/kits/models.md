# gs.models

Things made in code for Next Gen: materials, props, trees, buildings, people (and a character creator), creatures, fur, vehicles, weapons.

Guide: [Next Gen 3D guide](../nextgen-3d.md).

`gs.models` (`material(name)` 34 recipes like wood, brick, rust, fabric, thatch, and worn paint over metal (`paint`, `hull`, `corrugated`, `wear: 0..1` chips it to the undercoat, stains round the chips and runs rust down from them), `asphalt`, `epoxy`, `galvanised`, `diamond` plate, `brushed` steel, `gunmetal`, `polymer`, `plastic`, `tarp`, `cardboard`, `rubber`, `carbon`; `wear(mesh)` worn edges, grime, moss, snow; `prop('crate'|'barrel'|'stall'|'torch'|'container'|'crane'|...)` 37 props (yards and docks: containers, a gantry crane, barriers, chain-link, oil drums, pallets, cable reels, bollards, skips); `fort({ kind: 'wall'|'tower'|'gate' })` castle pieces; `sculpt([{ ball }, { box, cut }...])`; `tree('oak'|'pine'|'palm'|'fan'|'banana'|'fern'|'cypress'|'reeds'|'lily'|...)` (plants with leaves that sway from where they grow; `bend: marks` brushed aside by passers-by), `ivy(walls)` grown over meshes, `weeds({ lines, walls })` in cracks; `building({ style, floors })`; `relief(mesh)` a material's bumps (roof tiles, bark, stone) as real triangles, built in the background and drawn only as finely as shows; `human(opts)` a sculpted close-up person: face, hands, clothes, hats, kit, armour (`outfit.armour: { chest: 'plate' | 'leather' | 'brigandine', shoulders, arms, hands, thighs, shins, feet }`, swapped at once with `armour.wear(part, kind)`; helms `nasal`, `kettle`, `sallet`, `great`, `circlet`; tops `gambeson`, legs `hose`), three detail levels, `twin()`, `hold()`, `touch()` (hands and feet onto a rung, a bar, a ledge; the fingers close round what a hand holds by themselves and lie relaxed when it holds nothing), feet that stay where they are put down however you move it (it steps round when turned on the spot, stops in two steps, and its eyes and head go first into a turn: `rig.update(dt, { speed, toward })` says where it means to go; a walk of its own from its body and seed, no two strides alike, slopes, and moods: `rig.manner.mood = 'tired'`), moves that take up the body's speed, and arms, head, pack and belt kit that swing on and settle when it starts, stops or turns (nothing to call; `rig.hang(thing)` for your own slung rifle), and a live face (`person.face`: it blinks and its eyes move by themselves; `look(point)`, `say(text)`, `set('angry', 1)`, `wince()`; no `update()` to call), skin with pores and eyes with a wet cornea close up (nothing to set); several kinds: `human.all([...])` first thing in make(); `person.looks.set({ weight, muscle, age, jaw, chin, cheeks, nose, lips, brow, eyes, lean, skin, hair, height })` changes a person while the game runs (nothing sculpted again) and `looks.mark({ kind: 'scar' | 'tattoo', at: 'cheekL', design })` puts marks on the skin; `new Creator(options, { onSwap })` a character creator (sliders that show at once, picks that remake the person); `creature({ like: 'deer', seed })` an animal or monster from a seed with gaits made for its own legs and wings: 35 to start from (`dog`, `horse`, `owl`, `shark`, `bee`, `spider`, `dragon`, `ogre`, `blob`...; kinds `quad`, `bird`, `fish`, `insect`, `monster`), `move(dt, speed, { fly })` each frame, `speeds`, `rig.play('eat')`, `twin()` for a herd, `creature.all([...])` first thing in make(); `fur(mesh, { length, kind: 'fur'|'hair', where, lean })` fur or hair in layers on any mesh, no texture files; creatures with a coat of fur wear it by themselves close up (`creature.fur.length = 1.5` stands it on end; `fur: false` leaves it off) and people's beards are strands, `beard: 0..1.5` (`person.hair`; `strands: true` for their hair too, `strands: false` for none), and a real face's hair is single strands on WebGPU close up that curl by `hairTexture: 'straight'|'wavy'|'curly'|'coily'` (by heritage if left out; `hairStyle: 'afro'`); `weapon('rifle'|'pistol'|'shotgun'|'bat'|'sword'|'axe'|'spear'|'shield'|'bow'|...)` a weapon made in code (shields in `style` round, heater, kite; a bow's `pull(k)`, `load(arrow)`) with `points` (grip, fore, muzzle, eject), `weapon.wield(person)` then `held.update(dt, { how: 'aim'|'ready'|'hip'|'low'|'slung'|'none', pitch, yaw })` each frame after rig.update(): both hands on it, the stock in the shoulder; `vehicle('car'|'truck'|'tank'|'train'|'boat'|'plane', { style, seed, colour, finish })` a vehicle with no model files, its nose along -z: 31 styles (`vehicle.kinds`: `jeep`, `pickup`, `tanker`, `heavy`, `steam`, `coach`, `rowboat`, `patrol`, `biplane`, `jet`...), `move(dt, speed, { steer })` each frame rolls and steers its wheels, runs its tracks and spins its propellers, `aim(turn, lift)` a turret, `points.driver` / `muzzle` / `exhaust`, `car.chassis()` for `World3D.vehicle`, cars that hold up close (seats behind see-through glass, flaked paint; `dirt(v)`, `wet(v)`, `hit(point, { power })` dents and broken glass that falls to the road, `update(dt)`, `damage`, `mend()`), a train's `cars: ['van', { style: 'open', load: 'coal', colour }, 'guard']` (loads `tarp`, `coal`, `crates`; `deflectors: true` on a steam engine, `polished: false` a working one with nothing bright) and `along(track, d)`, or `fuse: true` for a train that keeps to a straight line in a third of the draws, `twin()`); guide in `docs/nextgen-3d.md`.

Cars (`vehicle-shapes.js`): a modern car (`modern: true` in its style: all but the jeep) has panels that curve across (`shell`'s `bow`, which the skin cuts into pieces: `skin({ bend, bends })`), corners rounded off seen from above (`CAR_PLAN`), bumpers swept round its ends from arch to arch in its paint or black plastic (`face()`, still the `bumperF`/`bumperR` parts a crash knocks off), lamp clusters wrapped round onto the wings, a grille, black window trim and pillars (slot `trim`), and alloy wheels (`wheelGeo({ spokes, split })`, picked by its seed). Anything laid on a side (a seam, a band, a handle) goes through `sh.sideAt(z, y)` or `sh.on(z, side, t)`, which follow the bow: the old straight lines between the section's corners sink a centimetre under the paint. One material draws every wheel: each surface's roughness and metal come from the row its corners carry in `uv.x` (`WHEEL_SURFACES`), so whatever draws a wheel with a material of its own (city-cars.js's shared one) must read them corner by corner, or alloys come out as rubber or tyres as chrome. Look with `node scripts/vehicles.cjs out.png show=car:saloon,car:van views=front,side,near [--webgpu]`.

Vehicles: boats (`rowboat`, `motor`, `fishing`, `patrol`, `police`) have seats to stand or sit at (`helm`, `seat`, `passenger`, `deck`) that `enter(person, { from: 'water' })` boards from a dock or by climbing out of the water and `exit(seat, { to })` leaves onto a dock, a shore or into the water; boats and helicopters wear and wreck like cars (`harm`, `blow`, `engine`): a helicopter's rotor flies off, a boat burns and sinks (`sinking`).

Made from a prompt or a drawing (`generate`, and `assemble` it builds with): a builder's thing (prop, weapon, vehicle, building, fort, creature, tree) keeps the builder's own materials part by part; the prompt's colour, a vehicle style it names and its wear words go to the builder's own options, and a surface it names (rusty, stone, runic) goes on the builder's main material only (a vehicle's paint, a building's walls). Never re-skin a builder by the order of its meshes: a car's first meshes are as likely its glass or its tyres as its body (a "police car" came out cobblestone with a pink door). A re-skin goes on by part name, `main` or `default`. A sculpt's textures repeat 4 times a metre (`uvTile: .25`): at one a metre a recipe's runes, scales or stripes are as big as a sword. Look at what it makes on both backends with `node scripts/gen3d-model/sheet.cjs` (`plain` adds the builder's own thing under each). Its guesses (`generate.choices`) come from an item head with one score a (domain, kind): the domain and kind heads on their own pair one domain with another domain's kind (a "car"'s second guess was a crate, kind 0 of props). A sculpt guess runs the geometry head on its own archetype (one column of its weights), never the first guess's shapes. A colour named in the prompt goes on exactly (the network's own colour is near it: a yellow taxi came out lime); a metal named (golden, silver, copper) goes on a weapon's or prop's metal parts (`metal` option), not its polymer. A thing asked for during play goes through `generate.make()`: a loading pass of its own, so the mesh and the textures go to the workers. Generated sculpts are thinned (`simplify: .001`): surface nets make even triangles everywhere, 25,000 on a mushroom, 5,000 after with the same picture; the simplifier comes in with the weights, so a sculpt is the same wherever it is made. `node scripts/gen3d-model/look-check.cjs` is the PR check's picture check of it ("generated 3D").

In play: a builder's thing is life size (the network's own size guess made a 2 m crate and a 1 m pistol; it is left to sculpts). `generate.prepare(list)` in `make()` or `reset()` makes what a game will ask for while its card loads. A shape sculpted while a card loads is kept on the phone (`sculpt-store.js`, the newest 32 MB, stamped by a build with a hash of `sculpt-arrays.js` and what it imports; nothing is kept under the dev server); `node scripts/gen3d-model/play.cjs --kept` plays two launches on one profile and fails when the second sculpts again. Many copies: `props.kind(name, thing)` takes a thing of several meshes as it is (`gs.props.merge`: one part a material, so a crate field is a draw a material, and far levels keep the parts). `solid(thing)` gives a body's shape, weight and sound: weight from each part's recipe (water 1, gold 19.3), a prop as the empty shell it is (its area times a wall for its stuff, so a crate floats), a vehicle as its kind weighs, solid props (anvil, hay) all through; pass its `density` to the body, not 1. `icon(thing)` is a canvas for menus: on WebGL drawn at once by the shared renderer, on WebGPU by the view's own renderer with `compileAsync` first and read back (`canvas.ready`): a second WebGL context only for icons built every material's shaders again (half a minute each on a software chip), and WebGPU reads rows top first (a WebGL read is bottom first: a flip there turned every icon upside down). `node scripts/gen3d-model/play.cjs out.png [--webgpu]` shows all of this: a field of copies, a few dropped as bodies, the icons and the numbers.

Words: besides the sculpts and builders it knows 312 everyday things by name (`gen-things.js`: fruit, kitchen things, furniture, tools, instruments, toys, animals, clothes, places, space, treasure), each drawn in code as a sculpt; the network only picks which (its item head), the shapes come from the file exactly, so a thing added there needs the network taught again (the weights list the things by key, so until then it is never guessed rather than shifting the others). A word it never learned goes through the word map (`gen-words.js`, made by `scripts/gen3d-model/word-map.py` from WordNet and GloVe: about 3,200 words to the nearest name it knows, a beagle a dog, a flamingo a pink bird), then spelling (a word a letter or two off, but never a real word: 'skull' is not a 'scull' spelt wrong, a Bloom filter of real words says so), then two words run together ('firetruck'). Names it knows are left whole ('lion beast'). Articles are left out of what the network reads: 'a flag' read with its 'a' came out a sunflower. A thing the prompt names always wins (`whatIs` in generate.js): the longest name it knows that ends on the prompt's last word ('a rocking horse' is the rocking horse, not a horse; 'a knight shield' a shield; 'trousers' never one trouser), or, when the last word only ends names ('shield'), the network's best for that word alone; words before it change how it looks, never what it is, and a change word inside the name is not a change ('a glowing spikes' is spikes that glow, not a spiky thing). The network still picks the rest (materials, colours, shapes of a sculpt); a name it gets wrong goes in `NAME_FIX` ('a drum' the drum kit, 'a metal drum' the oil drum). `spec.sure` is false when it guessed: the thing came from a word it never learnt read as a near one ('a seal' made a coat), and then `confidence` is at most .5, so a game asks "did you mean" (`choices()`) under .9 and never over a thing named; `spec.unknown` lists the words it could not read at all ('a zorbleflux sword' is a sword). `generate.understood(prompt)` says what it read for each word (`swaps`, with `guess` on a near word), the `thing` it named, `sure` and `unknown`, for a game to show. Two things in one prompt ('a sword with a dragon on it', 'a cat on a table', 'a dog and a cat') are made apart and put together (`gen-change.js` `together`): on a flat thing's face the second lies side on like a carving, found by rays from the front (a sign's board, not its post; a shield's boss, not behind it). 'made of ice' is the first thing in that stuff. Size, spikes, glow and shine words change the made thing (`change`); 'long' stays part of a name (a long sword), 'longer' is a change. `generate.edit(thing, 'make it blue')` makes it again with the newer words winning and the same seed. Speech: `new gs.hear.Voice({ free: true })`, then `voice.next()` each frame gives a finished sentence for `generate`.

Animals and close-up detail (`gen-detail.js`): a real animal asked for ('a lion', 'a grey wolf', 'a gorilla', 'a unicorn') is made by `creature` (fur, skin, bones and its gaits), not the plush sculpt; the words as asked go along with the prompt (`said`), because the word map runs first and turned a wolf into a dog and a crocodile into a lizard. 'toy', 'plush', 'statue', 'made of', a stuff ('a gold lion') keep the sculpt figure. Sculpts get their finish from `materialsOf`: light into the skin of bare animals (pbr `sss`, more on thin ones: a frog), into fruit, wax, soap and jelly, through leaves and petals, and a wet clearcoat on eyes; `coat()` grows fur.js shells on the furry sculpts' fabric (a mane longer, lying over), never on one made of something else. The item head ships its kind list and things list by name (`domainKinds`, `things`): kinds added to a builder (15 animals added to `creature`) would otherwise shift every learned item one along ('a lion' came out a cannon). Emblems (`together` on a flat face) are set by what the face is: on a shield's `emblem` field the field goes plain and the crest takes a heraldic tincture (metal on colour); on cloth (a flag, a shirt) painted flat; on metal or a long face (a blade) inlaid; on wood, a door or a chest raised in the item's own trim metal, on a round plate when the face is wide. All of it is bent to the face (a 20 x 20 grid of rays), and a plate is lifted over a boss.

A real face's hair (`human-groom.js`, styles `long`, a woman's `short` (a bob), a man's `short`, `bun`, `ponytail`, `curly`, `afro`) is grown, as game engines' grooms are: roots spread over the scalp inside the hairline, each guide walked the way its style is combed, bending toward gravity and resting on the skin, the ears and the shoulders, with the face kept clear. Each guide is the middle of a lock with a radius along it. The locks melted together on a 4 mm grid are the hair's body, sculpted with the head over a thin coat on the scalp; the WebGL strips are laid on that body and its coat (`groom.field`). The WebGPU strands are drawn as engines draw a groom: each has its own root in the scalp and follows the three guides nearest it (not across a parting), clumping to the nearest toward its tip, then laid at its own height over the body; the body ends a few centimetres above the hair's ends and the strands there are more and thicker. They are lit by Unreal's hair shading (Karis 2016: R, TT, TRT and scattering; `HairModel` in hd3d-gpu.js). Each strand is lighter and warmer over its last half and a little its own shade. A man's stubble, beard and moustache are strands too (`stubbleStrands` in human-strands.js: about 70 roots a square centimetre over `beardArea`, none on the lips, thinning down the neck), coloured as the beard; on WebGPU the beard's rods (class `beard`) are hidden under them, WebGL keeps the rods. They are only grown on a head with strands (hair, no hat). Long hair's body dissolves into its strands over its last 14 cm on WebGPU (`gpuMaterials.hairBody`, how much is left in `gsThin.x` of each hair point; the groom's `hem`), and a strand's lighting direction is the way out of the hair toward the open air, baked once from fourteen ways (self-shadow, `OPEN` in human-strands.js). A bob's ends turn under, its crown stands up a little and its locks differ in thickness. Long hair and a bob hang from three bones of their own on the head (`hairL`, `hairR`, `hairB`), hung with `rig.hang(..., { down })` so the hair swings as the person moves and keeps hanging as the head nods; the hair's points below the ears are weighted onto them. How many of a head's strands are drawn is capped by quality tier (`STRANDS` in human.js, `HD.strandShare` in its place): the phone tour's "Hair only" times no strands, a quarter, half and all. A ponytail's locks go to a tie that stands off the back of the head by the hair under it (`groom.tie`, where its band is sculpted), through it and on down as the tail, which swings on the hair bones. Curls (`curly`, curl from `hairTexture`, at least `curly` for that style): each guide is a ringlet round the way it was walked, and a strand follows its own lock's ringlet alone (between three locks turning their own ways the turns cancelled, and the hair under the curls hung as straight frizz); their body runs on to the locks' ends, with no band of strands under it. An Afro: its guides go straight out from the scalp to a round, its body is that round (the melted locks cut a centimetre inside it: their rounded ends had made it a pile of beads), and its coils are strands: every lock's last 2 to 3 cm drawn again as a tight spring standing out of the body, a fuzz round it as a real one has. Hair under a hat keeps the sculpted shapes. Its traps:
- A Float32 grid compared with `===` to a double never matches (`FAR = Math.fround(PAD)`).
- A lock's own pieces melted into each other with a smooth min swell at every joint, a string of beads: each lock is its own pieces' hard min first, then melted into the rest.
- The grid is 4 mm: a lock thinner than about 1.6 mm is lost, so locks start a little out from their roots and the coat covers the scalp there.
- A strand or strip laid on the body point by point goes in and out with it: smooth how far each point was moved along the strand, carry the way a lock faces along it slowly, and take the facing from the field, not from the sculpted points (rows of bright dashes, flakes).
- The body cut off square at its ends was a slab with a lip; it thins away instead (`feather`), and the strands go on.
- `lumps` noise is blocky at a hairline; a sine wobble is not. Roots on a plain Fibonacci spiral show its rows: jitter them.
`scripts/kit-tests/models-groom.mjs` grows each style on a plain head and checks it.

Sculpting (people, their clothes, `sculpt`) is measured in WebAssembly (`src/kit/models/sculpt-core.c`, built by `node scripts/build-wasm.mjs`), to the same bit as field.js's JavaScript, which it falls back to where WebAssembly won't start. Change the C and build; its traps: [engine traps](../engine-traps.md#the-sculptors-webassembly).

**Real surface detail by itself.** In a Next Gen view, `relief` needs no call for most games. The view asks for it the first time it sees a mesh with a height picture (bricks, stone, cobbles, roof tiles, bark) or `looks.rock` rock (`hd3d.js` autoDetail scan, `relief.js` `hasBumps` / `isRock`). It is made the cheaper way (`auto`: nothing finer than 1.2 cm, at most 40,000 triangles), once per mesh, so a relief the game takes off stays off. Turn it off with `HD.autoRelief` or `HD.rockRelief` set to false, or with `userData.noRelief` on one mesh. The village engine test scene and `detail-test --page relief` (its last checks) use the same path.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`ModelsPart`), where every option and field is described.

- `material(nameOrGraph: string | BlendGraph, o?: { colour?: string; color?: string; wear?: number; seed?: number; repeat?: [number, number]; size?: number; depth?: numbe…` A material from a recipe or bounded blend graph: 'wood' | 'planks' | 'bark' | 'brick' | 'stone' | 'cobbles' | 'tiles' | 'concrete' | 'metal' | 'rust' | 'paint' (worn paint on metal: chips to the undercoat, stains,…
- `materialGraph: { (spec: BlendGraph, o?: { seed?: number; repeat?: [number, number]; size?: number; depth?: number; closeUp?: boolean; solid?: boolean | number; scatter…` Safe, bounded PBR blend graph without eval or new Function (`{ blend }`, `{ heightBlend }`, `{ layers }`, `{ recipe }`, `{ surface }`, procedural scalar/color masks), evaluated identically in workers and WebGPU shaders.
- `readonly materials: readonly string[]` The recipe names.
- `wear<M = Loose>(mesh: M, o?: { edges?: number; edgeColour?: string; dirt?: number; dirtColour?: string; ground?: number; moss?: number; mossColour?: string; snow?: num…` Ages a mesh in place (and returns it), from its own shape: outer edges rubbed lighter, creases and the part near the ground grimy, moss or snow on what faces up.
- `prop(name: 'crate' | 'barrel' | 'drum' | 'pallet' | 'table' | 'chair' | 'bench' | 'shelf' | 'lamp' | 'fence' | 'sign' | 'bucket' | 'sack' | 'chest' | 'cone' | 'bin' | …` An everyday thing built in code from the recipes and aged with wear(): a Group (one mesh per material), foot at y = 0, facing +z.
- `readonly props: readonly string[]` The prop names.
- `sculpt(shapes: SculptShape[] | ((x: number, y: number, z: number) => number), o?: { blend?: number; res?: number; bounds?: [[number, number, number], [number, number, …` A mesh (BufferGeometry) from soft SDF shapes, or a multi-material THREE.Group when shapes use `material_slot_id` / `slot`, `rigid: true` (un-voxelized box/ball/cylinder/cone/torus/capsule), or `{ extrude: [[x, y],…
- `assemble(spec: AssetSpec | Float32Array | number[], o?: Partial<AssetSpec>): Loose` Unified Option A + B + C procedural/hybrid 3D builder: accepts an `AssetSpec` (custom multi-slot/extruded `sculpt` + blend-graph `materials`, or Option C `domain` builder…
- `decodeSpec(vec: Float32Array | number[], o?: { seed?: number }): AssetSpec` Decodes a normalized [0..1] 320-float NPU/ONNX output tensor into a deterministic Option A+B+C `AssetSpec`.
- `encodeSpec(spec?: AssetSpec): Float32Array` Encodes an Option A+B+C `AssetSpec` into a normalized [0..1] `Float32Array(320)` tensor matching `ASSEMBLE_SCHEMA`.
- `readonly ASSEMBLE_SCHEMA: AssembleSchema` Versioned schema describing the 320-float NPU tensor layout, supported domains, recipes, extrude profiles and mask kinds.
- `icon(thing: Loose, o?: { size?: number; turn?: number; tilt?: number; background?: string; light?: number }): (HTMLCanvasElement & { ready: Promise<HTMLCanvasElement> …` A small picture of a 3D thing for a game's menus (an inventory slot, a "did you mean" list, a shop): a canvas size × size (128) to drawImage, three-quarter on and lit softly on a clear background; null where nothing…
- `generate: { (input: string | { x: number; y: number }[][] | { points: { x: number; y: number }[] }[] | Float32Array | { prompt?: string; text?: string; sketch?: { x: n…`
- `tree(kind?: 'oak' | 'ash' | 'aspen' | 'pine' | 'bush' | 'palm' | 'fan' | 'banana' | 'fern' | 'taro' | 'cypress' | 'reeds' | 'flowers' | 'lily', o?: { size?: 'small' | …` A tree or plant grown in code with the bark recipe and leaves drawn in code that sway and glow with the sun behind.
- `ivy(targets: Loose, o?: { seed?: number; roots?: number; from?: [number, number, number][]; length?: number; size?: number; density?: number; up?: number; leaves?: str…` Ivy grown over meshes (walls, a house, a stump, a statue; their world places as they are now): vines start at the foot of steep faces (or from: points) and climb, keeping to the surface, branching out sideways, going…
- `weeds(o?: { lines?: ([number, number] | [number, number, number])[][]; walls?: Loose; spots?: number[][]; ground?: (x: number, z: number) => number; gap?: number; heig…` Weeds where nobody weeds, in one InstancedMesh (one draw): along cracks and kerbs (lines: [[[x, z], ...], ...] or points with y), at the foot of walls (walls: meshes; where their steep faces meet the ground) and at…
- `readonly trees: readonly string[]` The tree and plant kinds.
- `building(o?: BuildingOptions): Loose` A close-up building from a shape grammar: floors split into bays, each a real window opening (frame, glass set back, sill) or the door; string course, cornice, flat roof with parapet or gable roof; recipe materials,…
- `readonly looks: readonly LookShape[]` The shapes person.looks can set.
- `readonly CREATOR_SLIDERS: readonly CreatorSlider[]`
- `readonly CREATOR_PICKS: readonly CreatorPick[]`
- `fort(o?: { kind?: 'wall' | 'tower' | 'gate'; length?: number; height?: number; thick?: number; radius?: number; width?: number; roof?: boolean; colour?: string; color?…`
- `readonly forts: readonly string[]` The castle pieces fort() makes.
- `readonly buildings: Record<string, Record<string, Loose>>` The building styles (copy one and change it: { ...gs.models.buildings.brick, bay: 3 }).
- `relief: { <M = Loose>(target: M, o?: false | { depth?: number; fine?: number; coarse?: number; error?: number; maxTris?: number; height?: Loose; mid?: number; auto?: b…` Real surface detail for a mesh (or every mesh under a group): the bumps its material only paints (the height layer of pbr({ tex: surface() }) or gs.models.material(): roof tiles, mortar, bark) made into real…
- `human: { (o?: { look?: 'clean' | 'real'; seed?: number | string; age?: number; weight?: number; muscle?: number; sex?: 'm' | 'f'; heritage?: 'african' | 'east-asian' |…` A person to see up close, sculpted in code (a face with eyes, hands with fingers, clothes cut and worn, hats, webbing, a pack; creases in soft shadow, no texture files), on gs.poses' skeleton in three levels of detail.
- `fur: { (mesh: Loose, o?: FurOptions): FurCoat; /** The geometry a coat's layers share, by itself (hand it to several coats as `shell`). */ shell(geometry: Loose, o?: F…` Fur or hair on any mesh, in layers: copies of the surface pushed out along its normals, each cut by one picture of strands made in code, so strands seem to stand in the coat.
- `creature: { (o?: CreatureOptions): CreatureT; /** The kinds: 'quad', 'bird', 'fish', 'insect', 'monster'. */ readonly kinds: readonly string[]; /** Every animal a crea…` An animal or a monster made in code from a seed, sculpted the way gs.models.human is (no model or texture files): one skinned mesh in three levels of detail on a skeleton of its own, with gaits made for its own legs,…
- `vehicle: { (kind: 'train', o?: VehicleOptions): TrainT; (kind?: 'car' | 'truck' | 'tank' | 'bus' | 'bike' | 'boat' | 'plane' | 'helicopter', o?: VehicleOptions): Vehic…` A vehicle made in code (no model or texture files): a shell skinned over cross-sections from a few measures, in paint, glass, chrome and rubber, aged, with the parts that turn on their own pivots.
- `weapon(kind?: WeaponKind, o?: { finish?: string | null; metal?: string | null; seed?: number; shadows?: boolean; style?: 'round' | 'heater' | 'kite' | null }): Loose &…` A weapon made in code (no model files), our own designs: 'pistol' | 'revolver' | 'smg' | 'shotgun' | 'rifle' | 'sniper' | 'launcher' | 'grenade' | 'bat' | 'pipe' | 'wrench' | 'baton'.
- `readonly weapons: readonly WeaponKind[]` The weapons there are.
- `Wield: new (person: Loose, weapon: Loose) => Wield` A weapon in someone's hands: weapon.wield(person) or new Wield(person, weapon).
  - `person: Loose`
  - `gun: Loose`
  - `how: string`
  - `ease: number`
  - `muzzle: Loose` Where shots leave (world) and the way it points (a thing swung: along its length).
  - `dir: Loose`
  - `update(dt: number, o?: { how?: 'aim' | 'ready' | 'hip' | 'low' | 'slung' | 'none'; pitch?: number; yaw?: number; hands?: boolean; keep?: boolean }): Wield` keep: false lets it go into its holder and walls (by default it is turned about the grip out of both: gs.characters.Solid).
  - `readonly turned?: number` How far it was turned out of the body or a wall this frame (radians).
  - `drop(): Loose` Takes it off the person: the weapon.
- `curvature(geometry: Loose): { curve: Float32Array; up: Float32Array }` Per-vertex curvature of a geometry (convex > 0, concave < 0) and how much each vertex faces up.

## From the maker kit

From [3D physics](../maker-kit.md#3d-physics):

- A `vehicle()` whose mesh is a `gs.models` vehicle dents, cracks its glass and breaks its lamps where it hits
  things by itself (`dents: false` to do your own).

From [Living characters and ragdolls](../maker-kit.md#living-characters-and-ragdolls):

In 3D, ragdolls are part of 3D physics (2D games use `gs.physics` `phys.ragdoll(x, y)`, above). On a
character with a `gs.poses` rig (`figure()`, `person()`, `gs.models.human()`), `rag = phys.ragdoll(guard, { push: [0, 2, -5] })`
is a jointed ragdoll: eleven bodies (hips, chest, head, upper and lower arms and legs) joined where the
joints are, each turning only as far as a real one does (a knee bends one way; a head can't spin round),
and the character stays one skinned mesh whose bones follow them. `rag.push(x, y, z)`, `rag.hit('head', x, y, z, point)`,
`rag.part('armL')`, `rag.still()`, `rag.remove()` (it stays as it lies). It has muscles: `rag.drive({ armL: [-1.2, 0, .3], foreL: [-.6, 0, 0] }, .6)`
turns its joints towards a pose (the rig's angles from rest; strength 0 limp to 1 firm), so a falling body can
throw its arms out; `rag.relax()` lets go. A character you built from loose parts with no rig:
`phys.ragdoll(guard, { limbs: [head, armL, armR, legL, legR], push })` (each limb swings at its origin).

From [Carried and drawn](../maker-kit.md#carried-and-drawn):

`const { Carry } = gs.characters;` Things worn on the body until they are wanted: a sword at the hip, a
greatsword or a bow across the back, a shield slung behind, a quiver, a dagger at the belt (or a torch, a
tool). One for each person with a rig (`gs.models.human()` best: its hand closes round the grip).

```js
const kit = new Carry(hero);
kit.add('sword', swordMesh, 'hipL', { sheath: true });       // its grip at its origin, its blade up its +y
kit.add('shield', shieldMesh, 'shield');                      // flat on the back, face out
kit.on('grab', e => sounds.slash());
kit.draw('sword');                                            // the right hand goes to the hilt and brings it round
hero.rig.update(dt); kit.update(dt);                          // after the rig, each frame
kit.held('R');                                                // 'sword' once it is in hand; kit.sheathe('sword') puts it back
```

Spots: `hipL`, `hipR`, `back`, `backL`, `shield`, `quiver`, `bow`, `belt`, or your own `{ bone, at, dir,
face, hand }` (in the person's own space as they stand). `grip`, `along`, `face` say how a thing of your own
is made; `held` how the hand holds it if the usual grip doesn't suit it; `set(name, 'hand')` with no reach.
A `gs.models.weapon` brings all that with it: `kit.add('shield', gs.models.weapon('shield', { style: 'heater' }), 'shield')`
goes to the left hand held by its grip, a bow too, and a spear, a staff or a longsword has the other hand on it once drawn
(`both: false` for one hand).

From [A body that stays out of walls](../maker-kit.md#a-body-that-stays-out-of-walls):

`const { Solid } = gs.characters;` The body of a posed person (a `gs.models.human`, a `gs.poses` person or a figure)
as rods on the trunk, thighs, seat, shins and arms and a ball for the head, that follow the bones, for a body your
game poses or plays clips on (a fall acted from a clip, a man leaning on a wall) rather than one a ragdoll moves:

```js
body = new Solid(man);                                   // finds the game's World3D, or { world }
body.room({ x: 0, z: -1 }, 1.8);                         // how far he can go down that way before a wall, a kerb, a cart (0..1.8)
update(dt) { man.rig.update(dt); const k = body.keepOut({ up: false, most: .12 }); if (k) { x += k.x; z += k.z; } }   // moved out of the walls
body.keepOff(rifle, { pivot: grip, local: true });       // a thing he holds turned about its grip until it is out of his body
```

`keepOut()` looks at each rod against the world's still things and moves the whole body out of them by the
smallest move (it never pushes down; `up: false` keeps it on the ground; `most` is the most it moves in one go) and
gives back the move it made, or null. `room(dir, length)` sweeps a ball at shin and hip height from the hips that
way. `keepOff(thing, { pivot, local, ahead })` turns something held about the pivot until it is clear of the
body's rods and of the world's walls (`walls: false`: the body alone; `ahead: true`: only the longer side of the
pivot, so a stock in the shoulder may touch); `weapon.wield()` does this by itself.

From [Game kits](../maker-kit.md#game-kits):

**Vehicles** (`gs.vehicles`): `Car` (top-down) and `Kart` (3D) are arcade handling without a physics
engine: grip, slides, a drift you hold for a boost, surfaces (`surface: .1` is ice), hops and ground
following. `Laps(checkpoints)` counts laps, places racers and gives computer drivers somewhere to aim.
For real suspension and cars that can roll over, `World3D.vehicle(mesh, { wheels })` in
`gs.physics3d` uses Rapier's ray-cast vehicle: `car.drive(throttle, steer, brake)`, `car.speed`,
`car.upsideDown`, `car.rightUp()`.
These are how a car handles; what it looks like is yours, or `gs.models.vehicle('car')`:
[Vehicles made in code](#vehicles-made-in-code).

From [Action and adventure kits](../maker-kit.md#action-and-adventure-kits):

**A ready-made arsenal** (`gs.combat`): `ARSENAL` holds the numbers for every weapon `gs.models.weapon` makes
(`pistol`, `revolver`, `smg`, `shotgun`, `rifle`, `sniper`, `launcher`, `grenade`, and `bat`, `pipe`, `wrench`, `baton`
to swing): its `Gun` options, the ammo it takes, the case it throws, a grenade's throw and fuse, a rocket's blast and
a melee weapon's `{ reach, damage, arc }` for `Melee`. `arm('rifle')` is a `Gun` with those numbers. `Pouch({ pistol: 36 })`
is ammo by kind with a most of each, and a gun given one (`arm(kind, { pouch })`) reloads out of it, so guns that take
the same rounds share them. `Loadout({ pouch, health })` is what one person carries, a weapon to each slot (melee, hand,
long, heavy, throw): `give(kind)` picks one up loaded (another of the same kind gives its rounds; a second long gun
takes the first's place, which `give` returns to drop), `next()`, `use(kind)` (drawing takes a moment),
`fire(from, dir, held, { at })` pulls the trigger with the weapon's sound, `reload()`, `save()` / `load()`.
`Pickups()` lies about the world: `add({ x, y, z, kind: 'shotgun' })`, `{ kind: 'ammo', of: 'shells', amount }`,
`{ kind: 'health', amount }`, with `respawn` seconds; `drops.collect(dt, hero.feet, arms)` takes what the hero walks
over and the loadout has room for (each has `spin` and `bob` to draw it turning). `weaponSound(kind, what, at)` is each
weapon's own report, click when empty, reload, pump or bolt, swing, pin and draw, heard from `at` through the game's
`gs.sound.Ears` when it made one (muffled behind walls, echoing in the place). A rocket is a flying `Shots` shot that
lights an `Explosives` charge where it lands; a grenade is a `World3D` ball added to `Explosives` with `body` and lit
(`ARSENAL.grenade.throw` has its speed and fuse; `arc` draws the throw line).

**The old world's** (`gs.combat` and `gs.fight`): `ARSENAL` has `sword`, `longsword`, `dagger`, `axe`, `mace`, `spear`,
`staff` (their `melee` is `gs.fight.ARMS[kind]`), `shield` (slot `'off'`: a `Loadout` wears it beside what is out, as
`arms.off`) and `bow` (`arms.bow` is its `Bow`, its arrows out of the pouch). `new Bow({ pouch })`: each frame
`bow.update(dt, { pull: held, from: eye, dir: aim, targets: foes })` draws while held (`bow.k` 0..1 over `draw` seconds:
the longer, the faster and harder it flies; held at full past `tire` seconds the aim shakes), looses on letting go (barely
drawn, it is let down), nocks the next; arrows drop as they fly, stop in the game's `World3D` (or your `hits` test) or in a
target (anything with a position, `radius` and `height`; the top tenth is a head shot), stay stuck there and go along with
who they are in (`stuck`; `gather(at)` picks them up). It returns `{ who, thing, at, dir, damage, head }` for each hit;
`bow.show(view.scene, () => gs.models.weapon('arrow'))` keeps an arrow model on each. `weaponSound('bow', 'nock' | 'draw' |
'fire' | 'thunk' | 'flesh')`, and `'clang'`, `'parry'` and `'bash'` for blades and shields.

More in docs/maker-kit.md: "Action and adventure kits", "Buildings that come apart", "Weather that changes the world", "Ground that takes marks", "Cloth in the wind", "Vehicles made in code", "Fur and hair", "Towns that live", "People who change, and a character creator", "Companions", "Mounts".

## In real games

2 games use it (`node scripts/examples.mjs gs.models` lists them). The shortest:

`src/games/long-shadow.js` (Long Shadow, village, 4148 lines):

```js
const { shatter } = gs.destruction;
const { human, vehicle } = gs.models;
// …
  COLLECT = [];
  human.need(looksOf(LOOKS.both));   // the people first: if this phone hasn't sculpted them yet the app waits here, before anything else is built (ea
// …
  R.part('m1', r => {
    human.need(looksOf(LOOKS.m1));
// …
    // tops with its nose along -z; the line runs along x, and the van Wren rides out on is TRAIN.W1 from train.x
    const tr = WD.rail = vehicle('train', { style: 'steam', colour: '#1d1e20', deflectors: true, lit: true, gauge: 1.365, fuse: true, polished: false,
// …
  // dusk: Sgt. Rook and Hale's squad (their faces are sculpted now, the first time on this phone)
  R.part('m2', () => { human.need(looksOf(LOOKS.m2)); });
// …
// the first of each face of a kind, made together the first time one of them is needed
const folk = kind => PEOPLE[kind] ||= human.all(PEOPLE_SPEC[kind]);
```

`src/games/solis-bay.js` (Solis Bay, mover, 4745 lines):

```js
const { WorldSave } = gs.missions;
const { vehicle, human, prop, weapon, material, wear } = gs.models;
// …
    const placeProp = (kind, x, y, z, rotY = 0, opts = {}, solid = true, targetGroup = yardPropsGroup) => {
      const g = prop(kind, opts);
// …

    const lockerMat = material('corrugated', { colour: '#4e6372', wear: 0.68 });
    const hullTrimMat = material('hull', { colour: '#8f3428', wear: 0.55 });
// …
    locker.castShadow = locker.receiveShadow = true;
    wear(locker, { edges: 0.65, dirt: 0.6, ground: 0.55, seed: 14 });
// …
    shack.castShadow = shack.receiveShadow = true;
    wear(shack, { edges: 0.6, dirt: 0.5, ground: 0.45, seed: 8 });
// …
    try {
      human.need(allLooks);
// …

    mako = human(MAKO_LOOK);
```
