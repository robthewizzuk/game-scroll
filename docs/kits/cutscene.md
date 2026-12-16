# gs.cutscene

Cutscenes: camera paths, lines, and actors who walk, turn, look, gesture and speak.

Attach [`gs.anim.Cues`](../animation-cues.md) with `new Cutscene(steps, { cues })`.
Pause and resume preserve the current marker position. Skipping still runs outstanding `do` steps
and drops transient effects. Use `skip: true` on a marker for an explicit skip callback.

`gs.cutscene` (camera paths, lines, and actors: `{ actor, walk, turn, look, play: 'bow', mood, say, voice }`, `rig.update(dt, cut.motion(person))`)

**Lit like a film.** `new Cutscene(steps, { light: v })` with a Next Gen view lights the steps' actors with `v.keyLight`
(a warm key and a cool rim each) while it plays, faded in over half a second as it starts and out as it ends, so a night
cutscene's faces read without lighting the whole street.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`CutscenePart`), where every option and field is described.

- `along(points: P3[], u: number): P3`
- `talk(lines: (CutsceneStep & { actor: Loose; say: string; pause?: number })[], o?: { at?: number; gap?: number; shots?: boolean; side?: number }): CutsceneStep[]` Two (or more) people talking, as steps: each line said to the one it is said to (to; else the last who spoke to them, or the other of the two), eye to eye, waiting while it is said, the next following it by gap (.35…
- `Cutscene: new (steps: CutsceneStep[], o?: { bars?: number; skippable?: boolean; cues?: Cues; /** A Next Gen view: the actors lit by its key lights (v.keyLight) while t…`

## From the maker kit

From [Action and adventure kits](../maker-kit.md#action-and-adventure-kits):

**Cutscenes** (`gs.cutscene`): `Cutscene([{ at, cam: [points], look, time }, { at, say, who }, { at, do }])`
moves the camera along smooth paths, shows lines and letterbox bars, runs actions on cue and can be
skipped. Put your camera at `scene.shot` each frame. Camera shakes follow Reduce motion.
It directs people too: a step with `actor: mara` and `walk: { x, z }` (`speed`, 1.3 m/s: she turns, walks there and
stops), `turn` (an angle or a point), `look` (a point or a thing; `null` lets the eyes go), `play: 'bow'` (a gesture
or move), `mood: 'smile'` + `amount`, and `say` with `voice` (her own voice, the mouth moving to it). Update each
rig once a frame with what the cutscene says it is doing: `person.rig.update(dt, cut.motion(person))`. `skip()`
puts everyone where they were going. Two people talking: `talk([{ actor: mara, say, voice, who }, { actor: kade, say }, ...])`
makes the steps. Each line is said to the other, eye to eye, and waits while it is said, with the next following by `gap`. Each
has a shot ('two', then over the listener's shoulder; `shot: 'close'` on a line), kept to one side of the two, and
`scene.shot.cut` is true on a cut's frame.

## In real games

2 games use it (`node scripts/examples.mjs gs.cutscene` lists them). The shortest:

`src/games/vesperfall.js` (Vesperfall, Next Gen · Action RPG, 2240 lines):

```js
      const distance=foe.scale*(mode==='phase' ? 1.47 : 1.12);
      const shot=gs.cutscene.along([{x:-2.8,y:1,z:3.8},{x:-.8,y:1.55,z:4.8},{x:1.4,y:2.2,z:5.4}],u);
```

`src/games/long-shadow.js` (Long Shadow, village, 5514 lines):

```js
const { Mission } = gs.missions;
const { Cutscene } = gs.cutscene;
// …
    steps = [...rp, ...steps.map(st => ({ ...st, at: st.at + T }))];
    cut = new Cutscene(steps, { bars: .14 }); cut.on('end', () => { outroDone = true; }); state = 'outro'; scoped = false; glass = false; }
// …
    noises = new Noises(); guard = null; metMarr = false;
    cut = new Cutscene(def.intro(), { bars: .14 }); state = 'intro';
// …
      if (state === 'intro' || state === 'outro') {
        cut.update(dt); if (!rescue) audioTick(dt);
// …
      }
      if ((state === 'intro' || state === 'outro') && cut) { cut.skip(); return; }
// …
      if (state === 'brief' && (k === 'Enter' || k === ' ')) return go();
      if ((state === 'intro' || state === 'outro') && cut) return cut.skip();
// …
    }
    if (cut && (state === 'intro' || state === 'outro')) { cut.drawBars(c, W, H, '#0b0b0a'); radioLine(c, cut.line, brass); { c.fillStyle = '#ffffff88
```
