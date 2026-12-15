# gs.device

Haptics, tilt, shake, compass, mic, camera and the phone's other sensors, each with a touch fallback.

`gs.device`: `haptic('light'|'medium'|'heavy'|'tick'|'success'|'warning'|'error')`, `buzz()`, `steps()`, `pressure()` (height change), `light()`, `near()`, `hasSensor(kind)` (null until running; keep a touch way), `hapticPattern([{ at, len, strength, sharpness, to }] | 'heartbeat'|'explosion'|'charge'...)`, `tilt()` + `want('motion')`, `calibrateTilt()`, `onShake(cb)`, `heading()`, `faceDown()`, `startMic()` (`level()`, `pitch()`, `blow()`, `clapped()`, `whistle()`)/`stopMic()`, `startCamera()`/`stopCamera()`.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`DevicePart`), where every option and field is described.

- `steps(): { count: number; new: number; perMinute: number } | null` Steps walked since the round started (null until the step counter runs and the player allowed it).
- `pressure(): { hPa: number; height: number } | null` Air pressure and height change (metres) since the round started.
- `light(): { lux: number; dark: boolean } | null` The room's light (Android; some browsers).
- `near(): boolean | null` Something right over the top of the phone (Android).
- `hasSensor(kind: 'steps' | 'pressure' | 'light' | 'near'): boolean | null` Does this phone have it?
- `haptic(kind?: HapticKind): void`
- `buzz(pattern: (number | boolean)[], short?: number, long?: number, gap?: number): void` Morse-like buzz pattern: 0 short, 1 long.
- `canBuzz(): boolean`
- `hapticPattern(events: HapticEvent[] | keyof typeof HAPTIC_NAMES | string, o?: { len?: number; strength?: number }): number` Rich haptics: taps (no len) and buzzes (len s) with strength and sharpness 0..1, `to` fades a buzz, at in seconds.
- `HAPTICS: Readonly<Record<string, (o: { len?: number; strength?: number }) => HapticEvent[]>>` Ready-made patterns: tap, thud, heartbeat, explosion, charge, engine, rain, rumble, success, fail.
- `stopHaptics(): void`
- `want(feature: string): void` Ask for a sensor before Play: 'motion', 'mic', 'camera'...
- `tilt(): XY | null` Tilt -1..1 on each axis, or null when there's no sensor (give a touch fallback).
- `calibrateTilt(): void`
- `onMotion(cb: (m: Loose) => void): () => void`
- `onShake(cb: (strength: number) => void): () => void` cb(strength) on each shake: about 28 (a light shake) to 70 and more (a hard one).
- `orientation(): Loose`
- `heading(): number | null` Compass heading in degrees, or null.
- `faceDown(): boolean | null`
- `startMic(): Promise<Mic | null>` The mic (call from a tap): level(), pitch() -> { hz, note, midi, clarity } | null, blow(), clapped(), whistle(), stop(); or null if refused.
- `stopMic(): void`
- `startCamera(): Promise<Loose>`
- `stopCamera(): void`

## From the maker kit

From [Maker kit](../maker-kit.md#maker-kit):

Games use all of it through one import, `gs`:

```js
import gs from '../gamescroll.js';
const { sounds } = gs.sound, { haptic } = gs.device, { Feel } = gs.effects;
```

From [Feel, sound, touch and 2D animation (round 9)](../maker-kit.md#feel-sound-touch-and-2d-animation-round-9):

**Rich haptics** (`gs.device.hapticPattern`): feel that changes over time. Each event is a tap (no `len`)
or a buzz (`len` in seconds) with `strength` and `sharpness` 0..1 (sharp is a crisp click, soft a deep
thud), and a buzz can fade or swell to `to`. `at` is seconds from now, so start a sound at the same
moment and they line up: `hapticPattern([{ at: 0, strength: 1, sharpness: .9 }, { at: .1, len: .4, strength: .8, to: 0, sharpness: .2 }])`.
Ready-made: `hapticPattern('heartbeat')`, `'explosion'`, `'charge'` (`{ len: 1.5 }`), `'engine'`, `'rain'`,
`'rumble'`, `'thud'`, `'tap'`, `'success'`, `'fail'`. iPhones use Core Haptics and Android the
vibrator's strength control and haptic primitives (`plugins/rich-haptics`); other phones get the
closest taps or buzzes. The player's haptics setting always applies.

**Mic games** (`gs.device.startMic()`, from a tap): besides `level()`, the mic now hears `pitch()`
(`{ hz, note: 'A4', midi, clarity }` of a sung, hummed or whistled note, or null; pitchy, the McLeod
pitch method), `blow()` (0..1, blowing on the mic), `clapped()` (true once per clap, snap or tap on the
phone) and `whistle()` (Hz, or 0). Read them every frame, and always give a touch way to play.

**Two fingers** (`gs.controls.TwoFingers`): pinch, twist and two-finger drag, with your one-finger
`Gestures` still working through `one:`. Callbacks get the change since last time (`pinch(scale, x, y)`,
`twist(angle, x, y)`, `pan(dx, dy)`), or read `scale`, `angle`, `x`, `y` and `active`. When the second
finger lands the one-finger gesture is dropped, so a pinch never ends in a stray tap.

**The mixer** (`gs.sound.mixer`): every sound goes through a channel (`'sfx'`, `'music'` for `music()`
and Tone.js, `'voice'`, or your own with `tone(f, { bus: 'alarm' })`), then a shared room and muffle.
`mixer.volume('music', .4)`, `mixer.duck('music', .3, .8)` (dip it for a big moment), `mixer.room('cave')`
(`'room'`, `'hall'`, `'cave'`, `'pipe'` or `{ reverb, size, echo, delay }`) and `mixer.muffle(.8)` (underwater,
stunned, inside a box), `mixer.voices(48)` (how many sounds at once: 32). `mixer.place({ tail, wet, echo, delay })` is the echo of the place the listener
stands in, for effects and voices only: `new Ears({ level })` sets it from the level by itself, or set
it for a place you know (`{ tail: 3.5, wet: .4 }` is a cathedral). It all goes back to normal when the round ends.

To make a temporary change, use `const restore = mixer.push({ volume: { music: .35 }, muffle: .2 })`.
Call `restore()` on both completion and interruption. Presets can overlap and finish in any order.
`mixer.settings()` gives a copy of the current game mix.

**Speech** (`gs.sound.say('Watch out!', { pitch, rate, lang })`): characters talk with the phone's own
voices (no sound files; iPhone and Android speech, the browser's on the web). It returns a promise
that ends when the line is said, dips the music while it talks, follows the player's mute and stops
with the round. `stopTalking()`, `talking()`. Always show the words on screen too.

**Singing**: `say('Twinkle twinkle little star', { sing: [[60, 0, .5], [60, .5, .5], [67, 1, .5], [67, 1.5, .5], [69, 2, .5], [69, 2.5, .5], [67, 3, 1]] })`
sings the line with the built-in voice, one note (`[midi, at, len]`, seconds from the first) a syllable as
`gs.sound.syllables(line)` counts them (more notes on the last syllable make a run). Each vowel is held for its note
and moved to its pitch, the consonants kept as said, with a slide into each note and vibrato on long ones
(`src/kit/sing.js`); the tune is moved whole octaves to where the voice speaks, so it stays in the band's key, and
the music isn't dipped under it. Write a song's lines ahead with `prepare(line, { sing })`, then `say()` each when the
tune's `pos` reaches its first note. Where there's no built-in voice the line is spoken instead.

Give each character **a voice of their own**, cast from the voices the phone has:
`say('Minuted.', { voice: 'woman' })`, `say("I'll have that back.", { voice: { kind: 'man', lang: ['en-AU', 'en-GB'], take: 1 } })`.
`kind` is `'woman'`, `'man'` or `'any'`; `lang` lists the accents to try, in order; `take: 1` is the
second such voice, so two men in one scene sound different; `like: ['Daniel']` prefers a voice by name
where the phone has it. A phone with no voice of that kind uses its own, a little lower or higher, so
the cast still differs. A real voice at its own pitch sounds far more human than one bent a long way,
so cast first and keep `pitch` near 1. `voices()` resolves to what this phone has.

**Timing** is most of a line's character. An array is said part by part, with pauses in seconds
between, and a part can have its own delivery: `say(['Bold.', .3, 'Visionary.', .5, { text: 'Rectangular.', rate: .85 }], { voice: 'woman' })`.

**Mood and manner.** `say('Get out of my shop!', { voice: 'man', mood: 'angry' })`: `'angry'`, `'happy'`,
`'scared'` or `'sad'`. The app's built-in voice says it as its own speaker sounds in that mood (higher or lower,
faster or slower, louder or softer, as actors move them); the phone's voices move pitch, pace and
loudness only. `casual: .6` makes a character chat rather than read: now and then a "well," or "um," or "I - I",
the same ones each time the line is said. A line that answers another drifts a little toward its liveliness and
pace, as people in a conversation do: a `Cutscene` gives each line the one before it, or pass
`after: { text, voice }` yourself. A `Cutscene` step takes `sayMood` (a step with `mood: 'smile'` is said happy).

**Like a person, by itself.** An answer to a line still being said waits its turn, then comes in about a fifth of a
second after it (now and then a short or heated answer a moment early). Write the sounds people make as
`'[sigh] I suppose so.'`, `'[gasp] Behind you!'`, `'[hmm] Maybe.'` (these three go before the line) and
`'[laugh] Got you!'`; `sounds: true` lets a mood add them now and then. A line ending in "!" is said with urgency. `'You did *what*?'` or `'I said NOW.'` stresses the
word (the built-in voice says it higher, longer and louder; the stars aren't said). A character remembers its last
few lines, so a line it says again soon (a guard's "Halt!") comes out another of its four ways (`take: 0..3` to
choose). Over a loud game, voices speak up as people do: a little higher, slower and louder (`effort: 0..1` to set it).

**A shaped voice** makes the same phone voice into a character: `say('Door three is opening.', { voice: 'woman', fx: 'tannoy' })`,
`say('Copy that.', { voice: 'man', size: 1.15, fx: 'radio' })`. `size` is the build of the speaker: 1.15 is a
bigger person (deeper in every way, at the same pace), .85 a smaller one (.6 to 1.6). `fx` is what the voice
comes through:

or a recipe of your own, which can start from a named one: `{ like: 'radio', drive: .2, mix: .6 }` (the parts:
`low`, `high`, `peaks`, `bass`, `treble`, `drive`, `ring`, `comb`, `squeeze`, `echo`, `squelch`, `hiss`, `mix`;
the types say what each is). With a `size` or an `fx` the phone writes the line to sound instead of speaking
it, and the kit plays that through the mixer's `'voice'` channel. So a shaped line is as loud on every phone
and with every treatment, `mixer.room()`, `mixer.muffle()` and the level's own echo (`Ears`) reach it like
any other sound, and `onWord` is called for every word (lip sync that keeps time). A line said in parts
through one radio stays keyed up between them. This needs the Android or iPhone app: in a browser, or on a
phone whose speech engine can't write to sound, the line is spoken as before, with `size` as a lean of its
pitch and no `fx`; `shaped()` says which (true once a line has played shaped, false where it can't be, null
before the first try). A shaped line starts a moment later than a plain one, because the phone writes all of
it first: open with a short pause (`say([.2, 'Ah. A door.'], { fx: 'tannoy' })`), which is when the kit
gets the line ready. A line said again starts at once.

More in docs/maker-kit.md: "Feel, sound, touch and 2D animation (round 9)", "Steps, air pressure, light, proximity", "The real world: sun, moon, battery, headphones".

## In real games

251 games use it (`node scripts/examples.mjs gs.device` lists them). The shortest:

`src/games/colour-flood.js` (Colour Flood, Pocket · Puzzle, 53 lines):

```js
const { sfx } = gs.sound;
const { haptic } = gs.device;
// …
      if (win || y < 136 || y >= 158) return; const col = Math.floor((x - 20) / 32); if (col < 0 || col >= K || x - 20 - col * 32 >= 24 || col === g[0
      const before = mineSize; g = apply(g, col); moves++; refresh(); const after = mineSize; score += after - before; api.score(score); haptic(after
      if (after === N * N) { win = .001; score += (limit - moves) * 20 + KN.winBonus; api.score(score); haptic('success'); sfx(880, .3, 'square', .05,
      else if (moves >= limit) { haptic('error'); sfx(150, .5, 'sawtooth', .05, -60); feel.juice.shake(5); api.over(); }
```

`src/games/untangle.js` (Untangle, Casual · Puzzle, 61 lines):

```js
const { sfx } = gs.sound;
const { haptic } = gs.device;
// …
      feel.update(dt); t += dt; if (ready.playing && !solvedT) time -= dt;   // the clock waits for the first drag
      if (time <= 0) { haptic('warning'); feel.juice.shake(5); return api.over(); }
// …
    },
    down(x, y) { if (solvedT) return; let best = -1, bd = 34; pts.forEach((p, k) => { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; be
// …
    move(x, y) { if (drag === null || drag < 0) return; pts[drag].x = Math.max(14, Math.min(W - 14, x)); pts[drag].y = Math.max(TOP - 20, Math.min(H -
      if (!crossings() && !pts.some((p, i) => i !== drag && Math.hypot(p.x - pts[drag].x, p.y - pts[drag].y) < 24)) { drag = null; solvedT = .001; hap
```
