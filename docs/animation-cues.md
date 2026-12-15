# Timed cues, sound captions and framing

One cue track follows one presentation clock. A sound can start when a character lands, a caption can
describe that sound, and a temporary mix can end with the same motion. Keep score, turns, purchases
and saves on the game's simulation clock so skipping or replaying an effect never changes the outcome.

## One track, one owner

```js
const { Cues, Animator } = gs.anim;
const { mixer, sounds } = gs.sound;
let restore;
const cues = new Cues([
  { id: 'bell', at: .1, until: .9, caption: 'Bell rings' },
  { id: 'bounce', at: .2, motion: true },
]);
cues.on('bell', (marker, phase) => {
  if (phase === 'start') {
    restore = mixer.push({ volume: { music: .4 } });
    sounds.bell();
  } else {
    restore?.();
    restore = null;
  }
});
cues.on('bounce', () => liftLabel());
const sprite = new Animator({
  idle: { frames: 2, fps: 3 },
  ring: { frames: 8, fps: 8, loop: false, then: 'idle', cues },
});
```

Play the animation with `sprite.play('ring')`. Call `sprite.update(dt)` once per tick. The sprite already
advances its cues. For an independent track, supply `{ length, loop }` to `new Cues(markers, options)` and
call `cues.update(dt)` yourself. Use separate tracks for things that can run at the same time.

| Owner | Where the track goes | Clock |
| --- | --- | --- |
| [Sprite](kits/anim.md) | `{ frames: 8, fps: 8, cues }` | Frame count divided by fps. Existing frame events still work. |
| [2D bones](kits/bones.md) | `rig.clip('wave', { len: 1, keys, cues })` | Seconds, with the clip's speed and loop setting. |
| [3D pose](kits/poses.md) | `rig.add('wave', pose, { time: 1, once: true, cues })` | The active pose only. A distance-driven pose uses 0 to 1 for a whole cycle. |
| [Cutscene](kits/cutscene.md) | `new Cutscene(steps, { cues })` | Scene time, including a hold while speech finishes. A final marker can extend the scene. |

A sprite, bone clip or pose sets the track's length and looping. Keep its markers within that duration.
Pinning a pose with `at` samples silently. A previous layer fading out and a blend space cannot trigger
the outgoing pose's sounds. Existing cutscene `do` steps run once even on skip.

## Timing and interruption

- A marker has an `id` and an `at` time in seconds. Add `until` to make a range.
  `on(id, fn)` receives the marker, its phase and the track. `on('*', fn)` listens to all ids.
- The first positive step includes time zero. Later updates cover every marker crossed, including
  a complete loop. At the same instant a range ends before another starts. Equal starts retain
  their written order. A single update spanning more than 1,024 loops becomes a silent seek.
- A range delivers `start`, then `end` or `cancel`. Use the last two phases to release effects.
  `stop()`, a change of clip and `reset()` cancel open ranges. An event handler may itself stop
  the track. Already stopped tracks ignore later updates.
- `pause()` holds a standalone track or cutscene at its current position. `resume()` continues.
  The app pauses game ticks and ongoing audio separately. Pausing a cue track alone cannot suspend
  a sound already playing.
- `seek(seconds)` cancels running effects and moves silently. `active(id)` and `caption` reflect
  the new position. No sound is replayed, and a skipped start cannot produce an unmatched end.
- `skip()` drops the remaining effects in this pass. Only a pending marker with `skip: true` receives
  the special `skip` phase. Use this for a final visual arrangement. `motion: true` suppresses a
  decorative marker under Reduce motion. Give important sounds or captions their own marker.

## Temporary game mix

`mixer.push(preset, fadeSeconds)` returns a restore function. Presets can set `volume` by channel,
`room`, `place`, `muffle` and `voices`. For each field the most recent active preset wins.
The ordinary mixer methods still update the underlying setting while it is covered. Restoring the
last override reveals the latest value, including a change of room made by a moving listener.

Restores can run in any order. A second call is harmless. Use `restore(.2)` to change the fade back.
Restores are also tied to the creation lifetime where available. Resetting the mixer at the end of a
round clears all overrides. `mixer.settings()` returns a detached copy of game settings, independent
of the player's mute and master volume. A short `mixer.duck` remains a transient dip.

The player's **Sound** and **Music in games** switches take precedence over a game's mix.
The soundtrack clock keeps advancing while muted, so players can turn sound back on in the same
round. A `gs.sound.score` holds its layers while either switch is off. A score paused or stopped
by the game stays that way when sound returns.

An [inspector recording](studio.md#inspect-a-game-and-keep-a-failing-case) gets its own mixer.
During synchronous replay callbacks, `music()` follows the recorded clock silently. A pause holds
the tune's position. Speech and haptics stay silent and `score()` skips background rendering.
Keep gameplay checks on simulation time. To judge the audible result, play the live card.

On a live card, pausing or leaving also covers a score still waiting for its first stem.
Shared rendering can finish for another card without starting music on the one you left.

## Caption routing

Players opt in through **Settings → Game text and captions → Sound captions**. In a game with
[an accessible HUD](accessible-hud.md), draw an important sound's description in a clear area.

```js
hud.caption(c, cues, { x: 10, y: H - 96, w: W - 20, h: 40 });
```

Supply a track or a message key. The active caption is the most recently started range with a caption.
The HUD translates it, draws it on a contrasting background and routes it to the playing card's live region.
Call this once per draw while a description belongs on screen. The next draw without one clears it.
A game without a HUD or a player with this setting off gets no extra overlay. Keep essential subtitles
and game instructions visible regardless of this setting.

[Mancala](../src/games/mancala.js) starts a short description when the first stone of a move lands.
Its optional constructors use destructuring defaults so a streamed copy still plays on older hosts.

## Framing

A `FrameGuide` is independent of the camera. Supply screen coordinates for the score and controls.
Rebuild the layout when a fold, a control change or a moved score changes their positions.

```js
const guide = new gs.camera2d.FrameGuide(W, H, {
  score: api.scoreArea(), margin: 10,
  thumbs: [{ x: stick.cx, y: stick.cy, r: stick.r }, buttonBox],
});
const plan = guide.frame([player, companion], { minZoom: .5, maxZoom: 1.2 });
if (plan?.fits) cam.zoomIn(plan.zoom, 0).snap(plan.x, plan.y);
```

`guide.safe` is the largest free rectangle below the score, outside the thumb regions and margins.
`frame` accepts world points, circles and boxes. It returns a proposed centre, zoom and whether the
allowed zoom can fit everyone. It returns `null` if there is no subject or no clear space. The camera's
own bounds can still limit a shot. Check projected screen points with `guide.contains(point)` or draw
`guide.draw(c, points)` in a debug handler. The same checks work on projected 3D subjects.

Run `node scripts/kit-test.mjs cues anim paths poses cutscene frame-guide mix-presets hud`.
Check isolated playback and delayed music with `node scripts/kit-test.mjs replay-audio score-lifetime`.
Use `node scripts/sound-test.cjs presets level cap` to check the rendered mix, rooms and voice limits.
For the live music clock, pause, resume and the dynamic score, run `node scripts/sound-test.cjs clock score`.
Both sound checks also accept `--webkit`. WebKit starts the live clock with a real button press and measures
the output before a silent connection to the speakers.
After a bundled build, `node scripts/hud.cjs` checks that a real board move reaches the active caption
region and that the description clears.
