# gs.rhythm

Rhythm games: a beat kept with the sound card, charts, calibration.

`gs.rhythm` (`Beat`, `Chart`, `Calibrate`)

`parseLrc(text)` and `lineAt(song, t)`: timed words (LRC, karaoke players' format) for singing along. A game never
fetches lyrics: chart songs' words belong to their publishers.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`RhythmPart`), where every option and field is described.

- `lag(): number`
- `Beat: new (o?: { bpm?: number; offset?: number; steps?: number; /** false: count from when sounds are played, with no allowance for the phone's sound delay. */ heard?:…`
  - `bpm: number`
  - `offset: number`
  - `steps: number`
  - `time: number`
  - `running: boolean`
  - `onBeat: boolean`
  - `onStep: boolean`
  - `readonly spb: number`
  - `readonly beat: number`
  - `readonly phase: number`
  - `readonly delay: number` The sound delay being allowed for, in seconds.
  - `start(): Beat`
  - `stop(): Beat`
  - `update(dt: number): Beat`
- `Chart: new (text: string, o?: { bpm?: number; per?: number; lead?: number; windows?: { perfect?: number; good?: number; miss?: number } }) => Chart`
  - `notes: ChartNote[]`
  - `lanes: number`
  - `length: number`
  - `counts: { perfect: number; good: number; miss: number }`
  - `combo: number`
  - `best: number`
  - `w: { perfect: number; good: number; miss: number }`
  - `readonly done: boolean`
  - `readonly accuracy: number`
  - `hit(lane: number, time: number): { result: 'perfect' | 'good' | 'miss'; note: ChartNote; error: number } | null`
  - `missed(time: number): ChartNote[]`
  - `near(time: number, ahead?: number, behind?: number): ChartNote[]`
- `Calibrate: new (o?: { bpm?: number; beats?: number; skip?: number }) => { beat: Beat; taps: number[]; done: boolean; lag: number; update(dt: number): Loose; tap(): Loo…`
- `parseLrc(src: string): { title: string; artist: string; lines: { at: number; end: number; text: string; words: { text: string; at: number }[] | null }[] } | null` An LRC file (a song's words with the time each line starts: "[01:02.50]Words", word times "<01:02.80>") read: lines with at, end (s), text and words, or null.
- `lineAt(song: Loose, t: number): { i: number; line: Loose | null; k: number; next: Loose | null }` The line being sung at t (s), how far through it (k 0..1), and the next.

## From the maker kit

From [Sound](../maker-kit.md#sound):

- **`delay()`**: seconds between asking for a sound and the player hearing it (the phone's output
  delay, more on Bluetooth). Rhythm games don't need it: `gs.rhythm.Beat` already follows the sound
  as heard.

From [Game kits](../maker-kit.md#game-kits):

**Rhythm** (`gs.rhythm`): `Beat({ bpm })` keeps time with the sound card, so it stays in step with
`gs.sound.music`. `Chart` reads notes written as text (one line per lane, `x` a note, `=` a hold) and
judges taps as Perfect, Good or Miss, with combo and accuracy. `Calibrate` measures the player's tap
lag (screens and Bluetooth headphones add delay) and every chart allows for it.

From [Props that feel alive, mirrors and a room's light](../maker-kit.md#props-that-feel-alive-mirrors-and-a-rooms-light):

**Timed words** (`gs.rhythm.parseLrc(text)`, `lineAt(song, t)`): LRC lines with word times, `[offset:]` applied.

## In real games

2 games use it (`node scripts/examples.mjs gs.rhythm` lists them). The shortest:

`src/games/rhythm-drums.js` (Rhythm Drums, Casual · Music, 112 lines):

```js
const { Ready } = gs.rounds;
const { Beat, Chart } = gs.rhythm;
// …
  const ready = new Ready({ eat: false });                // the beat waits for the first tap
  const beat = new Beat({ bpm: K.startBpm, steps: 2 });
// …
    const combo = chart ? chart.combo : 0;
    chart = new Chart(lanes.join('\n'), { bpm, per: 2, lead: 2, windows: { perfect: K.perfect, good: K.good, miss: K.good } });
// …
    resize(w) { SW = w; },
    reset() { bpm = K.startBpm; stretch = 0; chart = null; score = 0; groove = 1; flash = [0, 0, 0]; started = false; beat.stop(); feel.clear(); ready
// …
      if (!ready.update(dt)) return;
      if (!started) { started = true; beat.start(); chartStart = beat.time; }
      beat.update(dt);
// …
      if (beat.onBeat) play(0, K.backing); else if (beat.onStep) play(2, K.backing);
      for (const n of chart.missed(localT())) { groove -= .16; haptic('warning'); feel.juice.pop((n.lane + .5) * LW, HITY - 30, 'MISS', { color: '#ff6
// …
      c.fillStyle = '#ffffffcc'; c.fillRect(0, HITY - 2, W, 4);
      for (const n of chart.near(t, 2, .2)) {
```

`src/games/beat-crypt.js` (Beat Crypt, Pocket · Rhythm, 722 lines):

```js
const { Ready } = gs.rounds;
const { Beat, lag = () => 0 } = gs.rhythm;
// …
  const ready = new Ready({ eat: true });
  const beat = new Beat({ bpm: 108, steps: 2 });
// …
    beat.bpm = K.bpm;
    if (!beat.running) { tapLag = lag(); beat.start(); }
// …
      for (const k in keysDown) delete keysDown[k];
      beat.stop();
// …
      startBeat();
      beat.update(dt);
```
