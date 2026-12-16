# gs.city

Made-up cities: streets, lit buildings with rooms to walk into, traffic and people, police, one big streamed city of districts, routes, a GPS and maps.

`gs.city.City(view, { seed, blocks, style: 'downtown'|'oldtown'|'harbour'|'suburb'|'beach'|'marina'|'glades', climate, traffic, people, sky })` (made-up streets, lit buildings with rooms behind every window, traffic at the lights and people (on Next Gen real cars and sculpted people, sculpted the first time a phone meets them, and ground painted round the camera with no repeats; `far: true` goes on to the horizon as stand-ins, far lights and hills); `update(dt, player)`, `avoid`, `collide`, `ray`, `route`, `spot('door'|'rooftop'...)`, `cars.hit`, `cars.chase(car, target, { how })`, `cars.crash(car, push)`, `people.scare`, `people.knock`, `events` (crash, wreck, knock, call), `plan`, `drawMap`; cars change lanes, overtake, swerve and pull over for sirens, people sit, phone, chat, gather and fall as full people when hit; blocks behind the player let go past `keep` and stand as lit boxes); `Wanted(city, api)` the police and stars: `crime(kind, at)`, `update(dt, player)`, `stars`, `seen`, `busting`, `on('busted')`; tactics (chase, ram, cut off, roadblock) are a Tiny Brain that learns the player; from two stars officers who get out are armed (Health, a gun, Reactions, a `gs.tactics` Squad that takes cover and flanks) and fire (`on('shot', e => ...)`: `e.hit`, `e.damage` are the game's to take off), from three a police helicopter comes (its searchlight on the player by night keeps them seen), and police launches come after a player on the water (`armed`, `air`, `water` options; a Tiny Brain picks how the helicopter and launches close in); `law.shoot(from, dir, { damage })` is the player firing back (officers, the helicopter, launches; not through walls), `law.heli`, `law.boats`, `law.brains` (to save or look into); `gs.city.Metro(view, { seed, districts: ['downtown', 'oldtown', 'suburb', 'harbour'], far })` one big city of districts with roads between, each made a few ms a frame as the player comes near, hills round them, a river bridged, tunnels, a highway round it all with slip roads, and cars on them (`hills`, `river`, `highway`; `prepare(player)` in reset(), then `update(dt, player)`; `route`, `road`, `ground(x, z, y)`, `districtAt` across them all); `gs.city.Interiors(city, { world })` the rooms behind every front door (a store, diner, bar, home, lobby or warehouse made as the player comes near; the door swings open and they walk straight in; `room`, `entered`, `near`, `room.spots.keeper` / `counter` / `seats`; on Next Gen a keeper behind the counter and patrons sat or stood about (`room.people`, `room.keeper`, `people: false` for none, `ROOM_PEOPLE` how many by phone); `on('enter' | 'leave', room => ...)` or `onEnter` / `onLeave`; `city.door(b, open)` by hand); `gs.city.Gps(city)` finds the way (`to(target)`, `watch(jobs)`, `update(dt, player)`, `next` turn, `mini(c, ...)` minimap that turns, `open()` + `map(c, ...)` + `tap(x, y)` waypoint, `show(view)` the way on the road); guide `docs/city.md`.

`gs.city.Town(view, { seed, kind })` builds a `gs.town` plan in 3D (buildings `cottage`, `timberframe`, `keep`, `gs.models.fort` walls, towers and gate, windows and torches lit by the clock); see [gs.town](town.md).

For a large city, call `City.prepareOpening(looks, ['beach'])` in `make()` before creating the view.
Pass the opening cast and the starting district style. The kit prepares reusable street materials and cars
while workers prepare the cast. With `view.warmVisibleFirst`, Metro prepares the remaining styles on approach.
For a city with a crowd, include `...City.folk` in `looks` and pass a third argument matching the city's
`lean` setting, for example `City.prepareOpening(looks, ['beach'], { lean: true })`. The app can prepare
the street animations while the lead characters load. Swiping away releases any unused crowd.
For a city which only needs middle and far street figures, pass `{ lean: true, crowdLod: 1 }` to both
`prepareOpening` and the City or Metro constructor. This caps the crowd at the middle mesh, including on
the first frame. Clean street figures skip the points used only by their close mesh. The middle mesh,
far mesh, clothes and pose sequences stay the same. Leave out `crowdLod` to keep automatic close detail.
For a Next Gen game with police, call `Wanted.prepareVehicles()` before building the city to plan patrol vehicles
in parallel. Pass the same `air` and `water` options you use when constructing `Wanted`.

### Budgeting distant poses

With `lean: true`, the city reserves new full-detail walkers for people in or just outside the picture.
People behind the camera still walk in the animated crowd. A direct reaction can give them full detail
immediately, even off screen. This works independently of `farPoses`.

Parcel Dash uses `new City(view, { farPoses: true })`. A calm walker more than 11 metres from **both**
the camera and the player can skip one pose if they're at least four metres outside the picture.
The view checks again before drawing, so a camera cut or a wider screen catches them up immediately.
The first pose, movement, reactions and all promotion distances stay the same. The default is off.
With three or fewer full people, the ordinary phone setting, the city skips the queue entirely.
See **Street poses** in Studio and **AI jobs** in Frame Lab when the queue is active.

## Coasts, climates and water

- **Styles on the water.** `beach`: pastel art-deco hotels (neon on their parapets and shop fronts at night), a palm promenade, then sand from the promenade down into the surf with parasols, loungers, towels and lifeguard huts (`plan.beach`, `plan.spots.beach`). `marina`: towers on a quay with piers and berths: `plan.spots.slip` (where a boat lies, its `heading` facing out) and `plan.spots.dock` (the pier beside it, where a person steps aboard). `harbour` keeps its stone quay. `water: 'east'` (or `'north'`, `'west'`, `false`) and `shore: 'quay'|'beach'|'marina'` move or change any style's water.
- **Climates.** `climate: 'temperate'|'tropical'|'wetland'` sets what grows in the streets and parks (round trees and pines; palms and bushes; bald cypresses with moss, reeds round ponds), the grass and, in a Metro, the land's colour and hills; `kinds` / `parkKinds` give your own weights (`{ palm: 8, round: 2 }`). `glades` is a low wetland town round ponds (`block.kind === 'pond'`). On Next Gen the palms, cypresses, ferns and reeds are `gs.models` plants that sway, drawn as instanced props with simple stand-ins past 70 m.
- **The water is a thing to find.** `city.water` (and `metro.water`, every district's and the river, bay and sea between) joins the game's links as `water`, so `gs.climb` Swimmer, `gs.craft` boats and floating things, `gs.sky` rain and splashes find it with nothing passed: `height(x, z)` the surface (`-Infinity` on dry land), `bed(x, z)` the sand or sea bed under it. `sea: true` draws it as a `gs.outdoors` Sea with swell and surf (off by default: flat water).
- **Rapier ground with no floor over the water.** `solid(world)` on a city or metro with water makes the ground itself (streets, the land, the beach's sand down the slope, the quay, piers and piles, the sea bed at 3 m) in place of a plane at 0, so whoever walks off the quay or down the beach is in the water. A city with no water keeps the plane.
- **Metro on a bay.** `gs.city.Metro(view, { districts: ['downtown', 'oldtown', 'glades', 'marina', 'beach'], coast: 'bay', climate: 'tropical' })`: the waterfront districts face a bay along the mainland's east side, the beaches are out on an island across it facing the open sea, and the roads across the water are causeways on piers 5 m up that boats pass under; the highway rings the mainland only.

## Close up (walls and trees)

- **Walls have a skin.** Each facade's colour and roughness come from a picture of what the wall is made of, about a centimetre a pixel, 4 x 4 bays repeated (`city-skin.js`): bricks a course at a time with soldier courses and stone sills, ashlar blocks, render with patches and cracks, precast concrete with ties and rust runs, mullions and spandrels, lapped boards, deco eyebrows, and dirt run down from every sill. A normal map gives it its bumps. Three's own maps, so it is the same on WebGPU and WebGL; the facade picture still says which windows are lit. Low phones keep the painted facade picture. A new facade kind needs a branch in `city-skin.js` `bay()` (it falls back to render).
- **The skin repeats, the facade picture doesn't.** The colour map carries `repeat` (8 / 4 bays), so the WebGL rooms find their bays from `vMapUv / gsRmRep`; the WebGPU rooms read `uv()` itself. Anything new that reads the facade's bays from the map's uvs has to undo the repeat the same way.
- **Grown street trees.** On a Next Gen view (and once EZ-Tree is in: `City.ready()` waits for it) the pavement and park trees are `gs.models` trees, `ash` for round and `pine` for pines, as instanced props: whole to 20 m (about 20,000 triangles an ash), branches simplified and three leaves in ten (each bigger) to 70 m (about 4,400), the plain shape past that. Elsewhere, or before EZ-Tree is in, the plain shapes.
- **`trees: 'grown'` keeps them grown with no switch you can see.** For a game that would rather spend triangles than see a tree change shape as it walks up to it (Solis Bay, at 30 fps): whole to 40 m, then the leaves thinned in two steps out to 200 m (`GROWN` in `city.js`), simplified without locking their edges so each step is close to the last, and the plain shape only past 200 m. About twice the triangles of the default on a tree-lined street (1.0M against 0.63M down a road).
- **Chunks are made a piece at a time.** `update()` makes the chunks coming into view within `BUILD_MS` (2 ms) a frame, a
  building, a mesh or a wall's marks a step (`chunkSteps`), and shows a chunk only once it is whole; its big meshes are
  slimmed in a worker meanwhile. `warm()`, `build(c)` and a city made a step at a time (`City.over`, Metro) never wait on
  the worker: a generator that yields its `WAIT` only works for a caller that comes back next frame, and a loop that runs
  one to the end would spin for ever. `Quads` keeps its lists in typed arrays that grow (`q.p.length` still works; there is
  no `q.p[i]`).
- **The city lights its own sky.** On a Next Gen view a City gives its sky a city glow (`CITY_GLOW`: a warm horizon,
  fill light so the dark between lamps is blue, warm light from below), joined through `sky.fromCity` as it updates;
  `glow: false` turns it off, `glow: { colour, amount, fill, ground }` sets it. A night city wants the `'city night'` look
  too (`v.look('city night')`: wet streets and deep puddles, rain, exposure and the eye for streets lit by lamps).
- **A skyline to know the city by.** With `far`, the stand-ins round the city get a business district 700 to 1300 m
  out, away from the water, where the blocks climb two to three times as high round landmark towers (city-far.js
  `LANDMARKS`: stepped back, a spire and needle, a crown of light, twins with a bridge; by the style's `core`: six for a
  downtown, none for a suburb). Taller roofs carry boards lit like neon facing the city's middle, and tops over 60 m a red
  light for the aircraft, the masts' blinking. It adds about three draws (`skyline.draws`). Each part has its own random
  numbers, so the blocks stand where they did (`Skyline` options `landmarks`, `signs`, `beacons`).
- **Fights finish on the street.** `city.finishSpots(x, z, r)` gives gs.fight `Finishes` the bins, lamp posts and poles,
  benches, parked cars (the side towards you) and building walls near a hold; the street's spots are the same objects each
  call (a bin someone was put in stays `taken`), the walls' are made per call.
- **The city thins itself when the frames fall behind** (on a Next Gen view; `shed: false` keeps it whole). It names four
  parts to the budget governor (gs.hd's page): `people` and `traffic` (the main thread's, each by its own ms a frame,
  `city.folkMs` / `city.carMs`), `far lamps` (street lamps lit within 70, 45, then 28 m) and `far car shadows`.
  `cars.thin(k)` and `people.thin(k)` keep that share of the city's own (1, .6, .35): one a frame is parked out of the
  list once it is well away from the player (60 m for cars, 36 for people), and comes back out of sight, as one that went
  too far does. The game's own cars (`keep`, police) and the full people near the player are never parked. So a
  `cars.list` or `people.list` can be shorter than the count the city was made with.
- **Runs go over the street.** `city.runThings(x, z, r)` gives gs.climb `Runner` and `Flee` the boxes near a point: bins
  and benches (vaulted), parked cars (slid across, or climbed when run along), lamp posts and poles (gone round), and the
  buildings (too high). Kerbs are left to the walker's own stride. The street's boxes are the same objects each call.
- **Between cars: `Hijack` and `Ram`.** `new Hijack(city)` watches for a car alongside the one you drive (beside, your
  way, at about your speed for `steady` s: `ready`, `target`, `side`); `jump(me)` leaps onto its roof, which swerves to
  throw you (`hold()` on each tap keeps the `grip`), then in through the window: `city.cars.take(car, { driver: true })`
  and `{ kind: 'hijacked', vehicle }` in `events` (pull its driver out with the vehicle's own `pull`). A grip run out,
  or the car gone from beside mid-leap, is `{ kind: 'fell', vel }` for the person's Reactions. `new Ram(city)`'s
  `hit(side)` shoves your car across for a moment (`ram.shift`, which your own car adds) and knocks the car met there
  off its line with `cars.crash`, harder the faster you go. Both take `me` as `{ x, z, heading, speed, wid, len }`
  with the city's heading (0 drives +z), so the game's own car can be anything.
- **A wet night (step 11 of Rob's plan).** On a Next Gen view each neon tube (a tube light along it) and each lit shop sign
  (a glowing rect on its face) within `signReach` (35 m) is a lamp spot at night, on WebGPU only by default: there the
  lights are clustered and the nearest street lamps still come first (a sign ranks as a lamp 1.4 times as far off). A
  building's lights and awnings are only known once it is built (`b.lit`, `b.covers`, made in `buildBuilding`), so a chunk
  carries its own list (`c.lit`). `City.ray` meets the awnings too, so the weather's cover keeps the pavement under them
  dry, and Metro's ray meets a bridge's deck straight down. `city-wet.js` adds the gutters (one mesh, made once from the
  plan, shown once `weather.wet` passes a third; its ripples are a normal picture made in code that runs along the kerb)
  and steam from the drains at night. The governor names `sign lights` and `steam` as well. `wet: false` and
  `signs: false` keep them out.
- **A hillside (step 12).** `style: 'hillside'` is a dense harbour hill: tall narrow towers (`narrow` lot widths), streets
  that climb from the water (`hill`: metres a block; each cross street level, a steady climb between), `alleys` between
  the towers (`plan.alleys`), a night `market` down a level cross street (stalls with striped awnings and bulbs, in
  `b.stalls`, `b.covers` and `b.lit`) and `plan.roofHops`, where a runner can cross from roof to roof. The ground's height
  is `groundAt(plan, x, z)` (`city.hy(x, z)` on a City): everything that stands on the street reads it (pavements, the
  road sheet bent at each cross street, paint, drains, gutters, lamps, trees, people, the traffic, parked cars, finish
  spots). `runThings` keep their heights above the ground under each, as `Runner` takes them. A building on a slope
  stands at the street in front (`b.gy`) with a plinth down to the low side. The new draws use their own random stream,
  so every other style is laid out exactly as before. `layout({ hand })` lays a plan out by hand: block widths, road
  widths, each block's kind (`'b'`, `'p'`, `'z'` by rows) and floors.
- **Busy streets (step 13).** On a Next Gen view, in the rain (`weather().rain` over .15) a little over half the people
  walk and wait under umbrellas (`'brolly'` and `'brollyStand'` moves, the umbrellas one instanced mesh placed in the
  hand; who carries one comes from their id, not the city's random numbers). A hawker stands behind every market stall
  (`'hawk'`). `people.gather(at)` (or `city.event({ kind: 'fight', at })`) brings a ring of the street's own people to
  watch, some filming (`'film'`), some cheering (`'cheer'`); call it again to keep them. On a PC or the Ally the nearest
  twenty are full people (`full`, three on a fast phone), and the governor's `full people` step thins them. The ring's
  list is `people.gathering`: `people.ring(b)` is a block's pavement, so don't name anything of People `ring`.
- **Habits of their own.** Each full person has habits from their id (`habitsOf(p)` in city-life.js, kept on `p.full.habits`):
  what they carry (a phone, a coffee, a tote or a shopping bag, about half of them, `person.carry`), the hand it is in, how
  they stand still (looking at the phone, a hand or both in pockets, arms crossed, hands on hips) and how they walk (on
  the phone, hands in pockets), by a temper of their own (`rig.manner.temper`, which also sets how they walk, fidget and
  breathe: the nervy fold their arms more, the outgoing stand hands on hips). A hand that holds something never goes in
  a pocket; an umbrella takes the right hand, so whatever else they carry is in the left. A city move (`'phone'`, `'film'`...) wins over the habit while it plays.
- **A city the generator fills (step 17).** `wares: true` (with `dress`) gives each district its own trades by its style
  and seed (`city-wares.js` `districtWares`: six of fifteen, three things each, sixteen made-up shop names such as
  "Venett's Noodles"); the shop signs are cut from a picture of the district's own names (`signAtlasSteps(names)`, a
  material a district: `'signs:' + names`), and `shopLayout(b)` says where each sign is, as `dressShops` draws it. Each
  thing is made by `gs.models.generate.make` (workers, its own few ms a frame), then baked in a worker (`city-wares-bake.js`,
  job `'wares'`: its points placed, coloured by its material and its picture read small, welded, a near copy of 600
  triangles and two simpler ones, none past 60 m) into a `gs.props` kind in the plain material, so on WebGPU it joins the
  street's merged draw. Copies go on every stall's four trays (low crates) and on a stand out from each shop whose trade
  sets one out (`waresSpots`). `Wares.step()` runs from `update()` within `WARES.share` (3 ms). Traps: a made thing's
  materials are white with a 256 x 256 canvas picture (in node: the recipe colour, no picture), so its colour is read per
  point from the picture at its uv, not from `material.color`; reading that canvas on the main thread took 12 ms, so it is
  copied small with `createImageBitmap` first; the first `generate.load()` is a 50 ms task, so a game loads it in make().
  The wares page tells a pause the collector took (the heap smaller after it) from the wares' own work.
- **Busy streets overhead (`street`, Rob's 11-30 pick: streets packed like Sleeping Dogs').** With `dress` (`street: false`
  for none), `city-street.js` hangs over each street what its style calls for (`STREET`: a hillside packs every shopfront
  and narrow street, a downtown has fewer, a suburb none; `busy` by the machine, so fewer on a slow phone): blade signs
  standing out from the walls over the shopfronts (a word down each, a light box or neon letters; a second higher up the
  same front now and then), box signs sticking out from the floors above, boards flat over the shops, billboards on the
  flat roofs on iron legs with a lamp on an arm at each end, all cut from one picture made in code (`streetSigns()`:
  16 blades, 16 made-up brands), in the chunk's near-only buffers (`hangSigns`, from `buildBuilding`); and over the road
  bundles of cables wall to wall and strings of bulbs and paper lanterns across the narrow streets (`streetHangs`: the
  cables join the city's one wires mesh, the bulbs and lanterns are `gs.props` in their own glowing material, each copy its
  own colour). At night the neon blades are tube lights and the boards and billboards glowing rects in the chunk's `c.lit`,
  and each string a tube light from the block its first wall stands in, so the wet road carries their colours. A billboard's
  lamps are `b.bits` made when the city is (`signBits`, with the board's own random numbers), as the roofs' huts are.
  The same option brings three more layers. **The facade kit** (`city-facade.js` `facadeKit`, `FACADE_KIT` by style): many
  more air-con boxes under the windows of the walled blocks (on every side: an alley is hung with them too), iron cages out
  from the lower windows with pots in some, poles of washing, drainpipes on brackets, roller shutters part way down over the
  shops (some shut, never over the door), and aerials and round tanks on the flat roofs; it runs twice with the same random
  numbers, for the props when the city is made and for the iron, washing, pipes and shutters when the chunk is (a kit test
  checks the two agree). **Clutter** (`city-clutter.js` `clutterPlan`, `CLUTTER`): crates, cartons, rubbish bags, stools,
  sandwich boards, planters and vending machines against the walls, railings round the corners, rows of scooters and
  bicycles, newspaper boxes and cones at the kerb, a bus shelter now and then; all plain, so on WebGPU they join the
  street's merged draw; kept clear of trees, lamps, bins, posts, front doors and the shops' middles (where the wares' stands
  go). **Wear** (`WEAR` by style): `city-walls.js` `wearMarks` puts runs down from the roofs' edges, a stain under every
  air-con box, streaks under the sills all the way up and rust under the fire escapes on every open wall; the ground paint
  polishes every lane where the wheels run and leaves oil where cars wait; the road paint gets square covers and patches
  where the road was dug up. `busy` thins all of it on a slower phone.
- **Tests run as a low phone.** Headless Chromium draws with SwiftShader, which `phoneClass()` calls low: pin `speed.klass = 'high'` in a test page to see what a good phone sees (the facade pictures, skins).
- **The distance field (`shapes`, default true).** A City gives the view's distance field (`v.distanceField`, hd.md)
  its buildings' parts and the far skyline's walls as boxes (`fieldBoxesOf` in city.js, the colour from each facade's wall
  or glass) and the ground (`hy`), and turns the field on unless the game set `v.distanceField`. A `CityMetro` gives every
  district's plan and its own skyline and ground (its districts are made with `shapes: false`). On a PC or the Ally this
  brings far soft shadows past the sun's map, darker deep streets and the sunlit street's bounce on the walls. People,
  cars and props are not in it.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`CityPart`), where every option and field is described.

- `City: (new (view: Loose, o?: { seed?: number; blocks?: number | [number, number]; style?: CityStyleName | Record<string, Loose>; side?: 'right' | 'left'; /** The trees…` A made-up city from a seed, in a gs.hd HDView (or any view with .scene and .cam).
- `Metro: new (view: Loose, o?: { seed?: number; /** How many (4), or styles, or { style, blocks, seed, name }; the first is the middle. */ districts?: number | (string |…` One big city of districts side by side (a downtown, an old town, suburbs, a harbour on the south edge with the sea past it), joined by roads across open land.
  - `water: CityWater | null` The water of every district and between them (rivers, the bay, the sea), as one: what swimmers, boats and the rain find.
  - `sea: Loose | null` With { sea }: the gs.outdoors Sea drawn for it.
  - `districts: CityDistrict[]`
  - `connectors: CityRoad[]`
  - `bounds: { x0: number; x1: number; z0: number; z1: number }`
  - `start: { x: number; z: number }`
  - `night: number`
  - `ring: CityRoad | null` The highway round the city (null with highway: false), and the slip roads up to it.
  - `ramps: CityRoad[]`
  - `ways: { river: Loose; roads: CityRoad[]; landAt(x: number, z: number): number; natural(x: number, z: number): number; hills(x: number, z: number): number; near(x: numb…` The land and roads between the districts: river { axis, c, from, to }, landAt(x, z), natural(x, z) (before the roads), hills(x, z), near(x, z, reach) the nearest road point, roads (every one), traffic (its cars: list).
  - `indoor: { x: number; y: number; z: number; col?: string; i?: number; reach?: number }[] | null` Lamp spots lit by day and by night in every district (gs.city Interiors sets them).
  - `readonly cities: CityWorld[]` The made districts.
  - `readonly city: CityWorld | null` The made district the player is in, or null on the roads between.
  - `making: CityDistrict | null` The district being made a step at a time, or null.
  - `cars: Omit<CityWorld['cars'], 'take' | 'near'> & { near(p: { x: number; z?: number; y?: number }, r: number, o?: { parked?: boolean; police?: boolean; moving?: boolean…` Every car of the city, as a City's cars: each made district's traffic, the cars on the roads between (the connectors, slip roads and highway: they pull over for sirens, crash into World3D bodies after solid(world),…
  - `people: CityWorld['people']` Every made district's people, as a City's (near and witness nearest first across districts).
  - `events: CityEvent[]` What happened last frame in every made district and on the roads between (crashes, wrecks, carjacks, calls...).
  - `event(e: CityEvent): CityMetro` Adds something that happened: to the made district at e.at, else to the big city's own, for everything that reads events next frame.
  - `readonly ears: Loose | null` What hears the city's sounds: the district's Ears, or the big city's own on the roads between.
  - `planOf(edge: Loose): Loose | null` The plan (a district's) a road edge belongs to, or null.
  - `switchTo(at: { x: number; z?: number; y?: number }, o?: { reset?: boolean }): CityMetro` The player somewhere else at once (a second lead, a taxi ride, a cutscene): the districts far from there are let go first (a half made one too), then the ones there are made now (under a fade or loading screen), and…
  - `update(dt: number, focus?: { x: number; z?: number; y?: number }): CityMetro`
  - `reset(focus?: { x: number; z: number }): CityMetro`
  - `prepare(at?: { x: number; z?: number; y?: number }): CityMetro` Makes now every district the player at `at` wants (from reset(), under the loading screen).
  - `districtAt(x: number, z: number, margin?: number): CityDistrict | null`
  - `route(a: { x: number; z?: number; y?: number }, b: { x: number; z?: number; y?: number }): { points: [number, number][]; path: Loose; length: number; legs: ({ district…` A driving route across districts and the roads between: as City.route(), plus its legs in order.
  - `road(x: number, z: number, heading?: number | null): Loose` The nearest point in a lane: as City.road(), plus district, or road (between districts) with back (driving from its second district); heading (radians) picks the side going that way.
  - `along(r: CityRoad, s: number, out?: Loose): { x: number; y: number; z: number; dx: number; dz: number; kind: number; grade: number }` A point s metres along a road between districts, a slip road or the highway { x, y, z, dx, dz, kind, grade }, and the middle of its lane k (back: driving from its second end).
  - `lanePos(r: CityRoad, k: number, s: number, back?: boolean, out?: Loose): { x: number; y: number; z: number; dx: number; dz: number; grade: number }`
  - `ground(x: number, z: number, y?: number): number` The ground at x, z: in a district as City.ground(); between them the road or the land, under height y when given (under a bridge, the land; in a tunnel, the road).
  - `roadY(x: number, z: number): number` The height of the road at x, z (on a bridge its deck, in a tunnel its floor), else the land: for things drawn on the road.
  - `avoid(p: { x: number; z?: number; y?: number }, r?: number): CityMetro`
  - `buildingAt(x: number, z: number): CityBuilding | null`
  - `collide(p: { x: number; z?: number; y?: number }, r?: number, y?: number): CityBuilding | Loose | null`
  - `ray(from: P3, dir: P3, far?: number): { point: P3; normal: P3; dist: number; building: CityBuilding } | null`
  - `spot(kind?: 'door' | 'rooftop' | 'corner' | 'street' | 'pavement' | 'park', o?: { in?: string; near?: { x: number; z?: number; y?: number } | null; min?: number; max?:…` A spot in a made district (in: its name), or for 'street' also a lane of the roads between ({ x, y, z, heading, road, lane, s, back }).
  - `occluders(near?: { x: number; z?: number; y?: number } | null, r?: number): { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number }[]`
  - `walls(): Loose[]`
  - `solid(world: Loose, o?: { furniture?: boolean; parked?: boolean; cars?: number; people?: number; within?: number }): CityMetro` Solid in a World3D: the ground, and each made district as City.solid() (one made later is made solid as it is made).
  - `drawMap(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, o?: { at?: { x: number; z?: number; y?: number }; range?: number; turn?: number; colou…`
  - `mapPoint(p: { x: number; z?: number; y?: number }): [number, number]`
  - `dispose(): void`
- `routeOn(plan: CityPlan, a: { x: number; z?: number; y?: number }, b: { x: number; z?: number; y?: number }): { points: [number, number][]; path: Loose; length: number;…` A driving route across a plan's roads (from layout()), with no 3D: as City.route().
- `roadOn(plan: CityPlan, x: number, z: number): { x: number; z: number; heading: number; edge: Loose; lane: number; s: number; d: number }` The nearest point in a lane of a plan's roads: as City.road().
- `Gps: new (city: CityWorld | CityMetro, o?: { /** Metres off the route before it is worked out again (18). */ off?: number; /** Seconds between routes worked out anyway…` Finding the way round a City or a Metro: a route to where the player is going that follows them (worked out again when they leave it), the next turn, markers (a game's own, and those of anything watched, such as…
  - `route: { points: [number, number][]; path: Loose; length: number; at: number[]; turns: { s: number; x: number; z: number; turn: 'left' | 'right'; angle: number }[]; to…`
  - `left: number` Metres to go along the route; how far along it the player is (s); there yet.
  - `s: number`
  - `arrived: boolean`
  - `next: { turn: 'left' | 'right' | 'arrive'; in: number; at: { x: number; z: number } } | null` The next thing to do: turn left or right, keep on to the end, or arrived; in metres, and where.
  - `waypoint: CityMarker | null` The player's own waypoint (set by tap() on the full map), or null.
  - `markers: CityMarker[]`
  - `readonly target: { x: number; z?: number; y?: number } | null`
  - `readonly opened: boolean`
  - `routes: number` How many routes it has worked out.
  - `to(target: { x: number; z?: number; y?: number } | null): CityGps`
  - `add(m: CityMarker): CityMarker`
  - `remove(m: CityMarker): CityGps`
  - `clear(): CityGps`
  - `watch(source: CityMarker[] | { markers: CityMarker[] }): CityGps` Also shows the markers of something else, read each frame: an array, or anything with .markers (gs.missions Mission or Jobs).
  - `unwatch(source: Loose): CityGps`
  - `all(out?: CityMarker[]): CityMarker[]`
  - `reroute(): void`
  - `update(dt: number, player: { x: number; z?: number; y?: number; heading?: number }, heading?: number): CityGps` Once a frame: player { x, z } (or a car's x, y) and its heading (radians, atan2(dx, dz)) to turn the minimap.
  - `ahead(d?: number, out?: Loose): { x: number; z: number } | null` The point d metres along the route ahead of the player (an arrow over the car).
  - `mini(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, o?: { range?: number; turn?: 'heading' | 'north' | number; round?: boolean; route?: boole…` The minimap: streets round the player in a circle that turns with them, the route, markers (pinned ones held at the edge), the player's arrow.
  - `open(range?: number): CityGps` The full map, north up: open() (it starts on the player), then map() each frame; pan(dx, dy), zoom(f, x, y) from your gestures, tap(x, y) for a waypoint (again on it clears it).
  - `close(): CityGps`
  - `map(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, o?: { colours?: Record<string, string> }): Loose`
  - `pan(dx: number, dy: number): CityGps`
  - `zoom(f: number, x?: number, y?: number): CityGps`
  - `tap(x: number, y: number): CityMarker | null`
  - `pointAt(x: number, y: number): { x: number; z: number } | null`
  - `mark(c: CanvasRenderingContext2D, m: CityMarker, x: number, y: number, size: number): void` Draws one marker at a canvas point.
  - `show(view: Loose, o?: { reach?: number; width?: number; colour?: string; opacity?: number }): CityGps` The way on the road ahead in a view, as glowing arrows; hide() takes it away.
  - `hide(): CityGps`
  - `dispose(): void`
- `metroPlan(o?: { seed?: number; districts?: Loose; between?: [number, number]; side?: 'right' | 'left'; coast?: 'south' | 'bay'; bay?: number; climate?: CityClimate; [s…` Where a big city's districts go, as plain numbers (no view).
- `Ram: new (city: CityWorld | CityMetro, o?: { push?: number; time?: number; cool?: number; reach?: number; power?: number; by?: string }) => { readonly busy: boolean; s…` Ram: hit(side) shoves the car you drive across (-1 left, 1 right; 0 a shunt from behind) for time s at push m/s (shift: that move, for your car to add); a car of the traffic met on that side is knocked off its line…
- `Wanted: (new (city: CityWorld | CityMetro, api?: Loose | null, o?: { max?: number; cars?: number | null; officers?: boolean; brains?: boolean; sight?: number; /** Offi…`
- `CRIMES: Record<string, number>` How bad each crime is, in heat (stars at 1, 4, 9, 16 and 26 heat).
- `Interiors: new (city: CityWorld | CityMetro, o?: { /** A World3D for the rooms' bodies (the game's own, if left out; false for none). */ world?: Loose | false | null; …` The rooms behind the city's front doors (a City, or every district of a Metro): walk up to one and the room behind it is made, a few pieces a frame (a corner shop, a diner, a bar, a front room, an office lobby, a…
  - `room: CityRoom | null` The room the player is in, or null.
  - `entered: boolean` True on the frame the player came in / went out.
  - `left: boolean`
  - `rooms: Map<string, CityRoom>` Made rooms, by name.
  - `near(p: { x: number; z?: number; y?: number }, r?: number): { building: CityBuilding; door: CityDoorway; city: CityWorld; room: CityRoom | null; ready: boolean } | null` The nearest front door to p within r (6): its building, door, city, and room once made (ready).
  - `at(p: { x: number; z?: number; y?: number }): CityRoom | null` The made room p is in, or null.
- …more: `CityPart` in src/gamescroll.d.ts

## From the maker kit

From [3D physics](../maker-kit.md#3d-physics):

- **Shapes by size, and many in one body**: `shape(mesh, { box: [w, h, d] | ball: r | capsule: [r, h] | hull: points,
  off, turn })` for a body of a size you give (not the mesh's). `shapes([{ box, at, turn, part }...], { tag, sound })`
  puts thousands of still shapes (a street's posts, a forest's trunks) in one fixed body: `add`, `drop(part)`,
  `set(part, at, turn)`, and a ray's `hit.part` says which one. `gs.props`' `solid()` and `gs.city`'s `solid()` use it.

From [Action and adventure kits](../maker-kit.md#action-and-adventure-kits):

**Free running and foot chases** (`gs.climb`): `new Runner({ things })` goes over, across, up and under what is in the
way at a run. `things` are boxes `{ x, z, w, d, h, y0, turn }` (`(x, z, r) => city.runThings(x, z, r)` for a gs.city
street). Each frame `run.update(dt, { x, z, yaw, speed }, runHeld)`: with the run held it takes what it meets, by the
thing's top and how far across it is (`vault`, `hoodSlide` over a car's bonnet, `mantle` over a wall, `climbUp` onto
something deep and a `drop` or `roll` off it, `slideUnder` a barrier); while `run.busy` it places the body (`run.pos`)
and names the pose (`run.pose`, `run.at` for gs.poses), else your walker moves it and `run.steer` turns it round what is
too high. `new Flee({ things })` is someone running from the player: `flee.think(dt, runaway, player)` gives
`{ yaw, speed, free }` for the runaway's own Runner, the open way away from the player and over what is in it, sprinting
while it has breath, then `tired` for a moment, `caught` within reach or `lost` far off.

**People on a town's pavements** (`human.street(seed)`): the options for one person dressed as people are today, the
same person from the same seed on every phone: a real face, build and hair, a T-shirt or a hoodie worn loose over the
waistband (a hoodie's hood lies on the back, drawstrings down the chest, a front pocket, ribbed cuffs and hem), a shirt
or a blouse, jeans worn pale on the thighs and knees and stacked at the hem, or trousers, trainers or shoes, and often a
jacket open over it (`outfit.jacket: { kind: 'denim' | 'leather' | 'bomber' | 'blazer', colour }`, with its own collar,
buttons or zip line, pockets and hem). `human(human.street(7))`, or `human.street(7, { jacket: 1, sex: 'f' })`; any of
human()'s options win. gs.city's pavements are twelve of them on a PC or a handheld, six with plain faces on a phone, and
each passer-by, driver and stall keeper wears colours of their own over them (`human.streetWear(folk, seed)`: each garment
from its own kind's colours, the hair a little lighter, darker or greyer; a gs.props.Crowd member's `wear`), the same each
time they are seen: a full person standing in for one close up is dressed the same (`person.dress(wear)`).

**Each member in its own colours** (`wear`): a few sculpted people read as a whole town when each member wears other
colours. Perception studies of crowds found that what gives clones away first is the colour of their clothes and their
heads, not their shape or their walk, and open-world games (MetaHuman crowds' per-instance outfit data, Assassin's Creed
Unity's palettes) hide a few dozen models this way. For a figure that is a `gs.models.human`, `add({ ..., wear })` takes
`[top, legs, jacket, feet, hair]` (hex; `null` leaves a garment as it is; the hair also `'darker'`, `'lighter'` or `'grey'`),
and `member.wear = [...]` changes it. Each point of a garment keeps its own shade (its creases, a pale knee on jeans, the
light it was sculpted in) in the new colour; it costs four numbers a member and nothing a frame. `gs.models.human.streetWear(folk, seed)`
draws a set from the colours each kind of garment comes in (a leather jacket stays a leather colour), the same for the
same seed. For the one the player walks up to, `person.dress(wear)` puts the same colours on a full `human()`, so the
member and the person standing in for it are the same person. gs.city dresses its pavements, its drivers and its full
people so.

From [Worlds, craft, soft things, cards and menus](../maker-kit.md#worlds-craft-soft-things-cards-and-menus):

**Distant walkers** (`gs.city`). Parcel Dash opts into `new City(view, { farPoses: true })`. In a crowd
with more than three full people, a calm walker well outside the picture and over 11 metres from the
camera and player may skip one pose. The view catches up before drawing a newly visible walker.
Movement and reactions run as usual. Leave this off for games that read individual joint positions.

**Cities** (`gs.city`, 3D): `new City(view, { seed, blocks: 6, style: 'downtown' | 'oldtown' | 'harbour' | 'suburb' })`
makes a made-up city from a seed: streets and junctions with traffic lights, buildings with lit windows,
shops, roof tanks and fire escapes, parks, trees and lamps, cars that keep to their lanes, stop at
red, change lanes, overtake, swerve, pull over for sirens and crash (Rapier bodies after `city.solid(world)`),
and people who cross at the corners, sit, phone, chat, gather at a crash and fall when hit. `city.update(dt, player)`
each frame; `city.avoid(player)` makes cars brake and swerve for you. It answers `collide`, `ray`, `route(a, b)`
(a `gs.paths` Path along the roads), `spot('door' | 'rooftop' | ...)`, `cars.hit`, `cars.chase(car, target)`,
`cars.crash(car, push)`, `people.scare`, `people.knock`, `city.events`, and gives the plan as plain
numbers for your own map. `new gs.city.Wanted(city, api)` is the police and a wanted level: stars from crimes
seen or phoned in, police cars that chase, ram, cut you off and set roadblocks (a Tiny Brain picks the
tactics and learns this player), officers on foot, searches, busted or escaped; `cars.take(car)` takes any car (moving,
parked or police) with a 'carjack' event the police hear. `new Metro(view, { seed, districts: 4 })` is one big city of districts side by side with
roads between, each made over a few frames as the player comes near and let go behind, with hills round them, a river
bridged, tunnels, a highway round it all with slip roads, and cars on all of them; police chase on across all of it and
`switchTo(at)` jumps the player elsewhere. `new Gps(city)` finds the way: a route
that follows the player, the next turn, markers, a minimap that turns, a full map to tap for a waypoint, and the way drawn on the
road. `new Interiors(city)` opens the city's front doors onto rooms: walk up to a shop, a diner, a bar, a home, a lobby
or a warehouse and its room is made, the door swings open and you walk straight in (`room.spots` for a keeper, the counter and
seats). The full guide is [docs/city.md](city.md).

Next Gen games that use `Wanted` can call `gs.city.Wanted.prepareVehicles()` before building the city.
Workers plan the patrol car, helicopter and two launches while the streets are built. Set `air: false` or
`water: false` to skip vehicles your game disables. Calling this again reuses matching plans.

From [Feel, sound, touch and 2D animation (round 9)](../maker-kit.md#feel-sound-touch-and-2d-animation-round-9):

**Next Gen extras** (`gs.hd` HDView): `v.decal(mesh, point, normal, { size, colour, paint, life })` puts a
mark on a surface that wraps over its shape (scorches, footprints, paint; capped at 40, oldest
first; on WebGPU hundreds cost no draws, as boxes in the lamps' grid), `v.caustics(glass, { tint, shade, strength })` gives a glass, a bottle or a vase the coloured shadow it throws on the table with the light its round body gathers inside it (a patch under a bowl, a line under a bottle), cut from its own shape, both backends, `v.bakeLight({ box, maps: [land.mesh] })` bakes a whole level's light on the phone the first time it is played (probes and the ground's light map, kept on the phone; docs/nextgen-3d.md), `v.bakeLight([x, y, z], { radius })` bakes the light around a point into a light probe so rooms
and caves pick up the colour of their walls and windows (several blend as the camera, or
`v.probeAt`, moves; bake once after building the level: it returns a promise and joins a frame or two later), `v.bounce(box)` adds bounce light over a level (a grid of probes: a red wall tints the floor, light from a door fills a room; WebGL and WebGPU), `v.room(box)` gives shiny things in a room box-projected reflections of that room, `v.detail(meshes)` asks for cluster detail on meshes under 8,000 triangles (big meshes get it by themselves, still or moving, copies, several materials, cut-outs, skinned and morphing: each part is drawn only as finely as shows, see docs/nextgen-3d.md; `v.detail(meshes, false)` draws them whole), what is fully hidden behind other things is left out of the frame by itself (occlusion culling, from the last frame's own depth: nothing to list; `mesh.userData.noOcclude = true` always draws a mesh, and `v.occluders(boxes)` adds big solid boxes of your own, as `gs.city` does for its buildings), and `v.shafts = 1` adds sun shafts streaming
past whatever blocks the sky (not on the lowest tier).

More in docs/maker-kit.md: "A yard, a street or a square to stand on", "Towns that live".

## In real games

2 games use it (`node scripts/examples.mjs gs.city` lists them). The shortest:

`src/games/parcel-dash.js` (Parcel Dash, Next Gen · Driving, 411 lines):

```js
const { HDView, pbr, rbox, sun, THREE } = gs.hd;
const { City, Gps } = gs.city;
// …
  // sky and lighting so a retry cannot leave a half-built scene behind.
  if (City.prepareOpening) City.prepareOpening(City.folk, ['downtown']);
  else gs.models.human.need(City.folk);
// …
  sky = new Sky(v, { time: 17.35, speed: 0, stars: 200, sun: light, physical: true, fog: true, groundBounce: { colour: '#b4a398', strength: .45 } });
  city = new City(v, { seed: 7, at: { x: 0, z: 0 }, blocks: 5, style: 'downtown', sky, traffic: .65, people: .65, farPoses: true, detail: 46 });
// …
  // here so a delivery never pays for building them on a driving frame.
  city.warm();
// …
  // the GPS: the way to the drop, worked out again when you leave it, on the minimap, as the next turn and as arrows on the road
  gps = new Gps(city, { icon }); gps.show(v, { reach: 160, width: 1.6, opacity: .8 });
// …
  const pickTarget = () => {
    target = city.spot('door', { near: { x: car.x, z: car.y }, min: 110, max: 300, rnd: R }) || city.spot('door', { rnd: R }) || city.road(0, 0) || {
// …
    // Use the GPS's first route for the bonus, even if the player takes a detour.
    drop.at = target; gps.to(target); trip = null;
```

`src/games/solis-bay.js` (Solis Bay, mover, 5498 lines):

```js
const { Sky, Weather } = gs.sky;
const { Metro, Gps, Wanted, Interiors, City } = gs.city;
// …
  try {
    if (City.prepareOpening) City.prepareOpening(looks, ['beach'], { lean: true, crowdLod: 1 });
// …
  // the port is assembled, before Wanted needs them in the finished city.
  if ('prepareVehicles' in Wanted && typeof Wanted.prepareVehicles === 'function') Wanted.prepareVehicles();
// …
function openingCast() {
  return [MAKO_LOOK, NADIA_LOOK, GANG_LOOK, ...(City.folk || []), ...(Wanted.looks || [])];
// …
  const buildHarbourSkyline = () => {
    const strip = metro.districts.find(d => d.name === 'Coral Strip');
// …
    // skyline's geometry and material so this adds one batch and no shader.
    const fronts = strip.plan.buildings.filter(b => b.shops && b.floors >= 2 && !b.fire);
// …
    if (metro.paint) {
      metro.paint.add(yardPadMesh, 'yard');
      metro.paint.lane(YARD_X - 27, YARD_Z, YARD_X + 27, YARD_Z, { width: 4.5, strength: 0.85 });
```
