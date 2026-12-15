# Resource lifetime

The feed can prepare several cards at once. A card can retry setup, replace a round or
release a distant part of its scene while another card still needs the same worker result.

## What the host releases

| Lifetime | Effect of release |
| --- | --- |
| Card | Cancels its remaining subscriptions, optional tasks and current setup. |
| Setup pass | Disposes the world and its current round. A retry keeps the card’s shared requests. |
| Round | Releases the previous round’s callbacks, UI trees, navigation maps and crowds. A failed reset releases its partial round immediately. |
| Region part | Stops the generator, signals cancellation, removes bodies and frees owned geometry and textures after their last use in the scene. |

Keep reusable UI and path maps in `make`. A panel or map created during `reset` belongs to
that round. A map remains usable while four or more other maps exist. Destroying the map
first releases the crowds, then the query and finally the native mesh. Manual `free()` for
a panel and `destroy()` for a map or crowd remain safe. A standalone caller outside a game
owns that cleanup.

The WebGPU texture packer can share one compressed image across repeats. Each texture
keeps its original Three binding record until disposal. Repainting during compression
discards the stale result. The last release retires the shared allocation after the frame
is submitted. Test with `node scripts/kit-test.mjs texture-pack` and, on a device with
texture compression, `CHANNEL=chrome node scripts/detail-test.cjs --page compression --webgpu`.

Older games often create an HD view, physics world or sensor adapter in the first reset
and reuse it. Existing `own()` registrations follow the successful setup pass. A world
shared by multiple cards keeps its region definitions and active pieces until the last
attached card leaves. A later visit can build those pieces again.

## Engine integration

The functions in [cleanup.js](../src/kit/cleanup.js) are host helpers. Continue to use
`ownedBy(card, fn)` around setup and `ownedRound(card, fn)` for each reset.
`releasePass(card)` clears an interrupted setup. `release(card)` closes the whole tree.
Capture `currentLifetime()` synchronously, before any await. A callback passed to
`scope.guard(fn)` runs only while the scope is alive. Register cleanup with
`scope.onRelease(fn)` and call the returned unsubscribe function after early disposal.

For optional work, take `const task = lifetime(card).child()` and release it on a swipe.
Pass `task.signal` to operations that support cancellation. Use
`withJobOptions({ signal: task.signal, priority: 'optional' }, launch)` for synchronous
worker launches. After an await, pass options explicitly. Cancellation rejects a worker
job with `AbortError`. Skip main-thread fallback for an abandoned task.

[slices.need](../src/kit/slices.js) shares one worker for the same key. Dropping one card
removes its subscription. The last subscriber leaving aborts the request, and a delayed
response cannot satisfy a later request with the same key. A cache shared beyond the
request can finish independently. Visible surfaces take priority over optional scenery
when reading canvases and when competing across worker pools. The [pool budget](../src/kit/jobs.js)
counts active jobs, transferred input buffers and explicit byte estimates. One oversized
job can run alone. These counts exclude worker heaps, GPU allocations and results received
later. A failed transfer releases its slot and lets the caller run its usual fallback.

In a game, `new Regions(view, { workers: true })` lets surface workers run during play.
Build a detached group, yield and then attach it with `r.add(group)`. The next generator
step waits for the texture work. A released generator cannot resume. For a delayed
callback outside the generator check `r.signal?.aborted` before publishing a result.
Builder failures and rejected waits release any partial objects and bodies. An explicit
`regions.clear()` retries the wanted parts. Geometry and textures made during a step
can be shared across active Regions scenes. The last piece using them frees them.

Phone AI reserves the provider before checking availability. A timeout or owner release
returns the written fallback and ignores a late result. A native provider without a
cancel method keeps the exclusive slot until its call settles. Speech and sensor
listeners discard callbacks from previous sessions and remove late native handles.

## Verification

Run `node scripts/kit-test.mjs cleanup lifetime loading links nav3d ui regions region-release phone-lifetime deferred-work worker-errors`.
The checks cover overlapping cards, 50 resets, native disposal order, shared workers,
late completions and simulated phone providers.

Run `node scripts/card-lifetime.cjs` with Playwright Chromium to replace 50 live feed
cards. It alternates Ant Trail, Arrow Maze, Block Fit and Echo Loop, starting 25 rounds.
Each card holds a Yoga tree, a pending request and a simulated light subscription.
Ten changes also interrupt a running worker and its queued job. A delayed reading from
the previous subscription must leave the new card unchanged.

`npm run kit-browser` also compares the worker-built region surface against the same
synchronous texture in Chromium. Physical device checks remain necessary for native
cancellation and memory pressure.
