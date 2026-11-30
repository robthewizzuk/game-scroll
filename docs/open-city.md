# Open-city games: what the Ally and a computer can carry

An open-city game (an original crime-action game in a made-up city: driving, on foot, police, missions)
asks for every heavy system at once: the city to the horizon, its traffic and people, night lights,
rain, physics and a chase. The **Open city** engine test scene (`opencity` in `src/detail-scenes.js`;
QA panel › Phone test tour › Engine test scenes) drives through all of that on the device in your hand,
so each system can be given a budget, and a game can be built to it.

Rob, 2026-11-29: the open city is for **PC and handhelds like the ROG Ally**, at a locked 60, not phones. The kits it
uses keep their phone tiers for the feed's other games; the open city's own budgets are set on the Ally.

## The scene

A drive at 16 m/s across a made-up downtown of ten blocks a side, corner to corner and back, with the
camera in a chase behind a car. The city is not built ahead: it builds as the drive reaches it, as a
game's would. Five runs, the first three each adding more:

| Run | What is on |
| --- | --- |
| `day` | The city to the horizon (`far: true`), traffic and people at 1.3 times normal, parked cars, at midday and dry |
| `night` | The same drive at night in the rain (the `'city night'` look, the city's glow in the sky, lit rain): street lamps and headlights casting shadows, wet streets and deep puddles, drops on the lens, spray off the tyres |
| `chase` | The night drive with three cars behind, the city solid in `gs.physics3d` (buildings, kerbs, street furniture, parked cars, the nearest traffic and people), crates in the road for the car to shove, people running from it and traffic braking for it |
| `metro` | The whole city at midday: four districts (downtown, an old town, a suburb, a harbour) with land and roads between them (`gs.city` `Metro`), driven from the middle of downtown down to the harbour's quay and back. The districts round the start are made before the run, as a game's loading screen would; the harbour is made a step at a time on the way |
| `brawl` | The night street in the rain, stopped at the crossing nearest the middle: four street fights at once (`gs.fight` Melee and Brawler, the blows passed to `gs.characters` Reactions), a ring of twelve people watching and turning their heads to the fights, the fighters lit by key and rim lights (`v.keyLight`), the traffic braking round them, the camera walking round at 7 m. Its line adds the fights' code a frame (blows landed, blocked, falls) and the time to pose all the people |

Each run's report line gives each system's own time a frame (the city's code, the sky, the rain and
wet, physics and how many hits), how many of the city's chunks are built, what the meshes keep in
JavaScript and on the graphics chip, and the JavaScript heap where the browser says.

`node scripts/scene-probe.cjs --webgpu --q "scene=opencity&mode=chase&size=.25&frames=60"` flies one
run on the build machine (no phone timing; the code's time by function is what to read there).

## Budgets

Starting budgets for a ROG Ally (Z1 Extreme, SteamOS, the desktop app) at a locked 60 fps (16.7 ms a frame). They are
targets until the first run of the scene on Rob's Ally; then they are set again from it, and a computer's from a
computer's run.

| System | Code a frame | Notes |
| --- | --- | --- |
| City (building, traffic, people, lamps) | 2.0 ms | builds within 2.5 ms a frame and never more in one frame; more cars and people cost here |
| Physics | 1.5 ms | the nearest 10 cars and 14 people are bodies; keep loose things in the tens |
| Fights and the people near you | 1.5 ms | eight fighters and a dozen watchers posed (the `brawl` run) |
| Rain and wet | 0.8 ms | |
| Sky | 0.3 ms | |
| The game's own code | 2.0 ms | AI, missions, HUD |
| Drawing (the 3D kit's code) | 6.0 ms | the frame lab splits it by pass |
| Memory | | |
| Meshes on the chip | 1 GB | the Ally's chip shares 16 GB with the system |
| JavaScript heap | 600 MB | the memory guard steps detail down before it runs short |

Measured on the build machine (software WebGPU, size 0.25, so three blocks a side), 2026-11-29: city 1.5 to 1.6 ms,
sky 0.4 to 0.5 ms, rain and wet 2.2 to 2.4 ms, physics 1.6 ms in the chase (11 hits), the brawl's fights 0.16 ms and
eight people posed in 1.4 ms; 44 to 73 MB of meshes on the chip, a 78 MB heap. On 2026-11-15 the same machine took
3.8 to 4.7 ms for the city, 5.1 ms for rain and 2.9 ms for physics. The build machine is several times slower than
the Ally, so these say where the time goes, not what the Ally takes.

## What the scene shows today

A city lets go of the blocks it has driven past (`keep`, 600 m) and they stand as lit boxes, so its memory stays
bounded however far the drive goes. A big city of districts (`Metro`) makes each district a step at a time as the
drive comes near: on the build machine the longest step went from 105 ms (a new style of car, then the parked cars'
shapes) to about 7 ms once every district's cars are shaped with the first. What was left was the city's own: a chunk of
buildings was built whole in one frame (8 to 50 ms on the build machine). Since 2026-11-29 (Rob's plan, step 2) a chunk is made a piece at a time within `BUILD_MS` (2 ms) a frame: a building, a mesh, a
wall's marks a step, its lists typed from the start and its big meshes slimmed in a worker, and it is shown only once
whole. The run lines' "at most ... in a frame" is the longest the city's code took in one frame. Each made district's
traffic and people cost their own time, so three made at once took 9 ms a frame against 4 ms for one.

When the frames fall behind the budget, the budget governor (step 3, gs.hd's page) thins the city's world before any of
the picture gives: the people and the cars (when the main thread is late, the costlier of the two first), street lamps
lit only nearer the player and the far cars' shadows (when the chip is late), and the rain's drops (either). Only after
that does an effect draw smaller, the resolution drop, a lower tier wait for the next round, and 30 come last. Before, a
city held up by the main thread had nothing to give but the tier and 30. Probe it with `--q "...&tier=free"`: the run's
`steps` say what was done, in order, and `sheds` where each part is.

Next for the big city: a highway with ramps, bridges over the water, tunnels and hills under the roads, and traffic
on the roads between districts.
