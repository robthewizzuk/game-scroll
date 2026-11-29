# gs.hear

Sounds the mic hears (a dog, whistling...) and spoken words.

`gs.hear` (lazy): `Sounds({ want: ['Dog', 'Whistling'] })` (`start()` from a tap, `update(dt)`, `heard`, `hearing`, `top`), `Voice({ words, also })` (`start()`, `said(word)`, `available`). `Voice({ free: true })` also keeps whatever is said: `text` is the sentence being said now (as it is heard, for showing), `next()` gives each finished one once, or null (a prompt spoken for `gs.models.generate`).

**Talking with a character, what to know.** `Voice` listens on the device only. Where the phone or browser has no
recogniser of its own that works on the device (most browsers), it uses ours (`speech.js`: Silero VAD hears when
someone talks, a 20M streaming Zipformer writes it down, in a worker on the CPU; English only). Its models (about 30 MB)
come from the games host's `ml/` folder (`vision-files.js` `ML_FILES`) the first time, so `voice.loading` is true for a
while; `voice.by` says which recogniser listens. `Conversation({ voice, names })` is the turn-taking loop: `update(dt,
{ speaking, thinking })` says when their turn is over (`take`), when they talked over it or said "stop" (`stop`), when
"mm-hm" is only listening (`nod`) and when its voice should dip (`duck`); the game decides what to do. Call `saying(line)`
and `said()` round each line it says, so its own voice coming back through the mic is not taken for the player.
`talkOver()` (Conversation's `start()` calls it) plays the game's sound through the browser's echo canceller by a local
WebRTC loop (nothing leaves the device), so a Chromium browser hears the player while the character talks; on a phone
without it, ours stops listening while the voice plays. `Groove` hears the beat of music in the room (a mic opened with
no echo cancelling): `now(dt)` each frame. Always give a touch way to play.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`HearPart`), where every option and field is described.

- `Sounds: new (o?: { want?: string[]; sure?: number; every?: number }) => { ready: boolean; running: boolean; failed: unknown; top: { name: string; sure: number } | null…` Hears everyday sounds: 'Dog', 'Whistling', 'Clapping', 'Laughter', 'Knock', 'Bell'...
- `Voice: new (o?: { words?: string[]; also?: Record<string, string[]>; language?: string; /** Also keep whatever is said (text, next(), turn()): for gs.models.generate, …` Spoken commands, on the phone itself: the phone's own recogniser, or where it has none ours (Silero VAD and a 20M Zipformer, English only, about 30 MB downloaded the first time).
  - `available: boolean | null`
  - `listening: boolean`
  - `heard: string[]`
  - `readonly by: 'phone' | 'browser' | 'model' | null` Which recogniser listens, once known: the phone's, the browser's on-device one, or ours.
  - `readonly loading: boolean` Ours: true until its models are in (the first time, a download).
  - `start(): Promise<boolean>` Call from a tap. Resolves to true if it's listening.
  - `stop(): void`
  - `said(word: string): boolean` True once for each time the word was said (since the last call).
  - `readonly text: string` free: what is being said now, as it is heard ('' between).
  - `next(): string | null` free: the next thing said, whole, once it is finished ('a red dragon with wings'), oldest first; null when none.
  - `turn(): { text: string; more: boolean; at: number } | null` free: next() with more: at (when its last word was heard, ms), more (the whole of a phrase whose first part came before: answer this instead).
  - `settle(ms: number, now?: number): boolean` free: words that have stood still for ms are taken as finished now (true when it took them).
  - `readonly early: string` The words settle() took, while the recogniser may still go on.
  - `readonly level: number` How loud a voice is in the mic now, 0..1.
  - `readonly speakingNow: boolean` Someone is talking now (ours: within 32 ms).
  - `talking(on: boolean): void` The game's own voice is playing: ours takes more to count as the player.
  - `hot(words: string[]): void` Words to favour (ours): a name it was just told.
- `Conversation: new (o: { voice: HearVoice; /** Its own names: they stop it too ("hey Pip"). */ names?: string[]; /** Short answers the game expects, taken as finished s…` Talking with a character: whose turn it is, being talked over, "mm-hm" while it talks.
- `OwnWords: new (o?: { keep?: number; lines?: number; ahead?: () => string; now?: () => number }) => { saying(line: string): Loose; said(): Loose; yours(text: string): {…` The character's own words, to tell them from the player's when the mic hears both.
- `isBargeIn(text: string, h?: { words: string[]; yours: string[] } | null, o?: { names?: string[] }): boolean` Do these words (heard while it talks) talk over it?
- `isBackchannel(text: string): boolean` "yeah", "mm-hm", "oh wow": listening, not taking the turn.
- `isPureHush(text: string, o?: { names?: string[] }): boolean` Only asking it to stop talking ("stop", "shush", "Pip, quiet").
- `settleDelay(text: string, o?: { quick?: string[] }): number` How long (ms) a pause must be before their words are taken as finished: 320 after a short whole answer, 1100 after "and", "um", "the".
- `sameWords(a: string, b: string): boolean` The same words, near enough (a recogniser's final often differs from what it showed by a word).
- `talkOver(): Promise<boolean>` Plays the game's sound through the browser's echo canceller (a local WebRTC loop: nothing leaves the device), so the mic hears the player while a character talks.
- `stopTalkOver(): void` The game's sound straight to the speakers again (the end of a round does this).
- `talkOverState(): { live: boolean; why: string }` Whether talkOver() is on, and why not.
- `Groove: new (o?: { ahead?: number; steady?: number }) => { readonly on: boolean; readonly bpm: number; readonly sure: number; readonly raw: boolean | null; readonly tr…` The beat of music in the room, heard through the mic.
- `BeatTracker: new (o?: { hop?: number; keep?: number }) => { bpm: number; confidence: number; push(bands: number[], t: number): Loose; where(t: number): { beat: number;…` The beat finder's sums alone (no audio): push([low, high] log loudness, t) every 10 ms; bpm, confidence, where(t).

## From the maker kit

From [Hearing, doodles and the phone's AI](../maker-kit.md#hearing-doodles-and-the-phones-ai):

**Everyday sounds** (`gs.hear.Sounds`): Google's YAMNet knows 521 sounds. Name the ones you want,
start from a tap, and read them each frame:

```js
const { Sounds, Voice } = gs.hear;
reset() { ears = new Sounds({ want: ['Dog', 'Whistling', 'Clapping', 'Laughter'] }); }
down() { if (!ears.running) ears.start(); /* ...and the touch way to play */ }
update(dt) { ears.update(dt); if (ears.heard('Dog')) scareCats(); }
```

**Spoken commands** (`gs.hear.Voice`): uses the phone's own on-device recogniser (iPhone, and
Android 12 and later). Phones without one say `available` false, so keep touch controls:

```js
voice = new Voice({ words: ['jump', 'fire'], also: { fire: ['shoot', 'bang'] } });
down() { voice.start(); }               // false if this phone can't listen on the phone itself
update(dt) { if (voice.said('jump')) jump(); }
```

**Talking with a character** (`gs.hear.Voice`, `Conversation`, `talkOver`). `Voice` listens on the device only: the
phone's own recogniser, Chrome's on-device one, or, where neither is there, ours (`speech.js`: Silero VAD v5 hears when
someone is talking, a 20M streaming Zipformer writes it down as they say it, both in a worker on the CPU through ONNX
Runtime's WebAssembly; English only; about 30 MB of models from the games host the first time, then the browser's cache).
`voice.by` says which ('phone', 'browser', 'model'); `voice.loading` is true while ours downloads. With `free: true`,
`turn()` gives each finished thing said as `{ text, more, at }`.

```js
const { Voice, Conversation } = gs.hear;
reset() { voice = new Voice({ free: true, words: ['pip'] }); talk = new Conversation({ voice, names: ['Pip'] }); }
// a tap: talk.start()   (the mic, and the game's sound through the echo canceller)
// when Pip starts a line: talk.saying(line); when it ends or is cut off: talk.said()
update(dt) {
  const e = talk.update(dt, { speaking: pip.speaking, thinking: waiting });
  if (e.take) answer(e.take.text);          // their turn is over (more: true: the whole phrase, answer it instead)
  if (e.stop) pip.hush();                   // they talked over Pip, or said "stop"
  if (e.nod) pip.nod();                     // "mm-hm" while Pip talks: they are listening
}
```

**The beat of the room** (`gs.hear.Groove`): any music playing nearby, heard through the mic (opened with no echo
cancelling, which would take out the game's own music). Onsets in a low and a high band, matched with themselves a beat
later for every tempo from 70 to 180, and a comb for where the beats fall; a clock keeps the beat between estimates.
`now(dt)` each frame gives `{ beat, phase, bpm, sure }` or null; `steady: 116` dances at a tempo of its own when it
hears none; `onBeat(fn)`.

## In real games

1 game uses it (`node scripts/examples.mjs gs.hear` lists them). The shortest:

`src/games/forge.js` (Forge, ground, 793 lines):

```js
const { Keyboard } = gs.ui;
const { Voice } = gs.hear;
// …
  const kb = new Keyboard({ enter: 'Forge', max: 60, suggest: text => suggest(text) });
  const voice = new Voice({ free: true });
// …
      const typed = kb.next(); if (typed) queued = typed;   // (entered while the forge is busy: made when it is free)
      const spoken = voice.listening || voice.available ? voice.next() : null; if (spoken) queued = spoken;
// …
      if (state === 'pick' && k.id !== 'shelf') { picks = null; go('wait'); }   // (speaking or drawing instead of picking)
      if (k.id === 'mic') { if (voice.listening) voice.stop(); else voice.start(); }
```
