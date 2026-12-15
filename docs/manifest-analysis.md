# How a streamed game declares what it needs

A maker keeps a single game file and `import gs from '../gamescroll.js'`. The catalogue builder,
bundled feed, PR sample, lint and example finder share [one syntax pass](../scripts/lib/game-source.mjs).
It uses the installed Rolldown parser in Node. Only the resulting names reach the phone.

## What the reader gets

* `needs['gamescroll.js']` holds kit and exported member paths. For example, `gs.hd.HD.tier`
  requires `hd.HD`. The app loads the kit before evaluating the file and checks the export.
  Deeper members, class methods and return values appear in examples where they can be followed.
  Keep the types and gameplay tests for those.
* `needs['@api']` holds required features from [API_FEATURES](../src/game-modules.js). A reader
  missing one skips the entry. The old, always-present methods such as `score` need no marker.
* Sensor disclosure includes optional calls. A location call, even an optional one, needs
  `location: 'coarse'` or `location: 'precise'` on the exported game. The builder checks the
  resulting metadata against the source. Precise access also goes through the PR review check.

## What the scanner can follow

Destructuring, nested patterns, fixed local aliases, shadowed names and literal bracket keys work.
The scanner finds the first parameter of the exported `make` function, including a renamed or
destructured parameter and direct forwarding to local helpers. Comments, strings and regular
expressions do not introduce requirements. Expressions in template strings count.

Write `make` directly in the exported game object, after any spreads or dynamic keys.
If forwarding `api` to a helper, put it before spread arguments so its position is
known. Replacing the maker later or providing it through a getter can hide which
parameter receives the game API, so the scanner flags those cases.

Keep kit and API property names fixed. A dynamic choice such as `gs.device[selection]`, a changing
kit alias, an escaped namespace or a rest copy of the whole API cannot reliably identify the
features to load. The writer stops with a source line. Select between named calls instead.
Indexing game data such as `gs.palettes.PAL[pal]` is fine. This is a compatibility check for
the documented maker patterns. It cannot prove the behaviour of arbitrary JavaScript.

Guard the method itself when providing a fallback. `api.ahead?.(id) ?? null` can run on a
reader without `ahead`. `api?.ahead(id)` still needs `ahead` because the reader supplies an
API object. An optional kit method still loads its kit. An unguarded use anywhere in the
file makes the feature required. Extracted methods are treated as required unless the
destructuring pattern supplies a default.

## Changing the engine

For a new required method on `api`, ship the reader with the implementation and its
`API_FEATURES` entry first. For a change in behaviour under an existing name, give that behaviour
a distinct capability in the reader. After release, add an entry for the dependent game ID in
[EXTRA_REQUIREMENTS](../scripts/build-games.mjs). The writer validates and merges these names
into `@api`. Older readers already enforce this field and would ignore a new metadata field.
Leave games with working fallbacks unlisted.

Run `node scripts/kit-test.mjs game-source pick-games`, `node scripts/game-lint.mjs --no-hints`
and `npm run games`. Compare game IDs, code hashes, requirements and sensor declarations against
the previous catalogue. Play changed entries with `node scripts/stream-smoke.mjs <ids>` and
test an older reader with both an unknown requirement and a working fallback.

## Rollout check, 15 December 2026

The two [review snapshots](engine-review/evidence.md) were main at
`309503f4` and the startup branch at `b80f894e` with its original working
games. Both prebuilt apps bundled their games. Their existing remote readers
accepted the new 259-entry catalogue over loopback and evaluated all 259
files at the expected hashes. Neither skipped an entry.

To exercise actual streaming, we built separate temporary copies of the
same reader sources with a loopback games URL. We compared code, metadata
and requirements with both previous catalogues and included changed source
files as well. This selected 23 cards. Each reader opened each card from
`?g=<id>` in a fresh Chrome phone-sized context, started Play and received
touch input, once unsigned and once signed with an ephemeral P-256 key.
All 92 starts matched the current game hashes and reached play without a
reported game error. Each signed run
checked the actual pointer press and release and used the signed catalogue.
For Tower Four and Carrom we also checked a migrated v1 position and verified
the v2 save after a legal move in both signed readers.

Both prior readers provide every required kit export and API feature in the
current catalogue. New games can still use optional features. These trials
exercised the older controls without `ActionMap` or `leftHanded`, and the
older status displays without `Hud` or `Cues`. Timed effects retain a
`Things.add` fallback. New lighting methods and `Table.cancel` are guarded.

This covers rollout loading and the tested moves. Shell changes still need
the new app. For example, an older app delivers a cancelled touch as `up`
and cannot invoke the new cancellation handler.
