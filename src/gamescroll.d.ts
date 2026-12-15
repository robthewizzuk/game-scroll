// Types for gs, the one thing a game imports (`import gs from '../gamescroll.js'`). Editors and AI
// tools read this file to autocomplete gs.* and the game definition; nothing ships from it. Big
// libraries (three.js, Rapier, Yuka, Tone) are typed loosely here: their own docs have the details.
// `npm run types-check` fails if a part of gs is missing from this file.

type Ctx = CanvasRenderingContext2D;
type XY = { x: number; y: number };
type XYZ = { x: number; y: number; z: number };
type Arr3 = [number, number, number];
type Colour = string | string[];
type Loose = any; // eslint-disable-line @typescript-eslint/no-explicit-any

// ---------- the game ----------

export interface GameApi {
  /** Shows the score (the app draws it). */
  score(n: number): void;
  /** Ends the round: the app shows the game-over screen. */
  over(): void;
  /** Ends the round as a win. */
  win(): void;
  /** Does the player own this shop item? */
  has(itemId: string): boolean;
  /** Accept up to 8192 UTF-8 bytes of JSON for this game. True means accepted this session. Local durability and cloud sync can still be pending. False for invalid, unreadable or incompatible saves. */
  save(data: unknown): boolean;
  /** A fresh copy of what save() kept, or `fallback` when there's nothing saved. */
  load(fallback?: unknown): Loose;
  /** Versioned clears protect newer data and retain the save schema. Older apps omit the marker. */
  clearSave: { (): void; readonly versioned?: true };
  /**
   * Accept up to 524288 UTF-8 bytes of JSON for this phone. True means accepted this session. The write is asynchronous.
   * Load the slot in make() or reset() first. An unread or incompatible slot is protected.
   */
  saveLocal(data: unknown): boolean;
  /** The phone-only save, or `fallback`. Call it in make() or reset(): the first read takes a moment, and the app waits for it there ("Loading…"). */
  loadLocal(fallback?: unknown): Loose;
  clearLocal(): void;
  /** Seconds since this game last ran on this phone (at most a week; about 0 once it has run this session). For idle games. */
  away(): number;
  /** The player's rounded position (needs `location` in the definition). Never fails: with no location it gives a stand-in, real: false, and why. */
  location(): Promise<GamePlace>;
  /** Calls cb now and each time the player moves to another grid cell, until the round ends or the returned stop() is called. */
  watchLocation(cb: (p: GamePlace) => void): () => void;
  /** Where the app's score badge sits (top centre), in game units, roomy enough for a 4-digit score: keep HUDs out of it. Changes with the screen (folding), so read it when drawing. */
  scoreArea(): { x: number; y: number; w: number; h: number; bottom: number };
  /** Where a finger that's down is heading by the next refresh, [x, y] in game units (id: that finger; none: the one that moved last). Null where the browser doesn't guess or the finger has stopped: draw to the real point then. */
  ahead(id?: number): [number, number] | null;
  /** Where this game's Tiny Brains keep what they learned. gs.brains reads it (new Brain(api, ...)); games don't. */
  brains: Loose;
}
/** What api.location() and api.watchLocation() give: a rounded position, or the stand-in (real: false; reason says why: 'denied', 'unavailable', 'not-playing', 'undeclared'...). */
export interface GamePlace { lat: number; lon: number; /** metres */ accuracy: number | null; real: boolean; precision: 'coarse' | 'precise' | null; reason?: string }

export interface Game {
  /** Set up everything for a new round here (Play again calls it too). */
  reset(): void;
  /** dt in seconds. */
  update(dt: number): void;
  /** Draw the whole frame in w × h game units. alpha (fixed-tick games): how far between the last two ticks, 0..1; else 1. */
  draw(c: Ctx, alpha?: number): void;
  /** Returning false tells the host that this press was ignored. */
  down?(x: number, y: number, id: number): boolean | void;
  move?(x: number, y: number, pressed: boolean, id: number): void;
  up?(x: number, y: number, id: number): boolean | void;
  /** Drop one interrupted pointer, or all held input if no id is supplied. Never commit a turn here. */
  cancel?(id?: number): void;
  /** Optional named input state for the inspector and replay tools. */
  actions?: ActionMap | null;
  /** Optional named controls, localised labels and status for the active canvas. */
  hud?: Hud | null;
  /** Desktop keys and controllers. */
  key?(k: string, isDown: boolean): void;
  /** Effects that keep playing behind the game-over screen. */
  fx?(dt: number): void;
  /** Fluid games (with maxW / maxH): the new size. */
  resize?(w: number, h: number): void;
  debug?(c: Ctx): void;
  /** Small, read-only observations for the maker inspector and play checks. Keep player and save data out. */
  inspect?(): Record<string, unknown>;
  /** Safe numeric or boolean observations (or small numeric arrays) from inspect() to compare in maker replays. */
  replayFields?: string[];
  /** Optional single-room mode after reset(). The previous best is visual only and measured in seconds. */
  challenge?(route: { room: number; rules: number; ghost?: Ghost | null; best?: number | null }): void;
  pause?(): void;
  resume?(): void;
  /** Hot reload (npm run dev): what to carry over to the new code. Return plain data. */
  snapshot?(): unknown;
  /** Hot reload: called on the new game, after reset(), with what snapshot() returned. */
  restore?(data: unknown): void;
  [more: string]: Loose;
}

export interface GameDef {
  /** Optional human model options for the first round. A still card can prepare them in workers before Play. */
  openingCast?(): Loose[];
  /** Prepare the first simulation step with the visible scene. */
  progressiveStart?: boolean;
  openingStyle?: CityStyleName;
  /** Reusable procedural prop recipes to prepare in slices while the card is still. */
  openingProps?(): [string, Loose][];
  /** Initial vehicle recipes whose geometry can be planned before Play. */
  openingVehicles?(): Parameters<ModelsPart['vehicle']>[];
  /** Same as the file name. */
  id: string;
  title: string;
  /** '<Style> · <Genre>', like 'Casual · Reflex'. */
  tag: string;
  /** One sentence that explains how to play. */
  hint: string;
  /** The score that counts as a win (a decent player gets there in about a minute). */
  goal: number;
  /** Leaderboard checks: the highest score a round can really reach (default: goal × 1000). */
  scoreMax?: number;
  /** Leaderboard checks: the most points a second a great player can keep up (default: goal × 2). */
  scoreRate?: number;
  w: number;
  h: number;
  /** Fixed game tick: update(1/tick) runs a whole number of times per frame on every screen rate (true = 60). */
  tick?: number | boolean;
  /** Opt in to a local daily route. Increment rules if the challenge changes. */
  dailyRoute?: { rules: number; rooms: number };
  maxW?: number;
  maxH?: number;
  retro?: boolean;
  era?: 'color' | 'advance' | 'console' | 'nextgen' | 'ar' | 'board';
  pal?: string;
  creator?: string;
  location?: 'coarse' | 'precise';
  /** Save versions: raise version when a save's shape changes; migrate turns an older save into the new shape (migrateLocal: the same for the phone-only save). */
  save?: { version: number; migrate?(data: Loose, from: number): unknown; migrateLocal?(data: Loose, from: number): unknown };
  /** 'fine': move() gets every reading of a finger that's down (screens read touches faster than they draw), several per frame, oldest first. For drawing and tracing games; leave it out if the game reads one move's distance as a speed. */
  touch?: 'fine';
  /**
   * A soundtrack in one line: the app plays an original tune under each round, written from this mood and the
   * game's id, and has it follow the action (it builds towards the goal, lifts when the player scores, holds on
   * pause, stops at game over). It is a whole song (intro, verses, choruses, a bridge) in a style that suits the
   * mood. A MusicMood, or { mood, style, set, vol, seed, tempo, key, bars, voices }. style: the genre (MusicStyle;
   * left out, the seed picks one for the mood). set: the instruments; left out, pocket styles play the chip sound
   * and the others the style's own band ('style'). bars: 4 or 8 for a short loop instead of a song. Leave `music`
   * out of a game that plays its own with gs.sound.music().
   */
  music?: MusicMood | { mood: MusicMood; style?: MusicStyle; set?: MusicSet; vol?: number; seed?: string | number; tempo?: number; key?: string; bars?: 4 | 8; voices?: Record<string, VoiceName | KitName | 'chip'> };
  /**
   * Pocket styles only: the look of an old handheld's screen. true, or { grid, ghost }: grid is how strong the fine
   * lines between pixels are (0 to .6), ghost how much of the last frame lingers (0 to .85; fast things leave a
   * short trail). Left out, the game is shown clean. Pixels are the same size on every phone either way.
   */
  lcd?: boolean | { grid?: number | boolean; ghost?: number | boolean };
  /**
   * The most frames a second this game wants (the app picks a rate per phone, never above this). A 3D game (Next Gen,
   * AR, Board) on a phone is locked at 60 frames a second: say `fps: 30` for a heavy one to lock it at 30 instead (a
   * game the phone can't hold at 60, even with a smaller picture, is stepped down to 30 by itself and stays there).
   */
  fps?: 30 | 60 | number;
  /** Credits paid for a win (10 if left out; double on the first win). */
  reward?: number;
  /** Things the player can buy for this game with credits; api.has(id) says whether one is in use this round. */
  shop?: { id: string; name: string; price: number; /** 'boost': used up by a round. 'unlock': kept. */ kind?: 'boost' | 'unlock'; desc?: string }[];
  /** true: this game gets its own best-score leaderboard (use sparingly: see docs/game-services.md). */
  board?: boolean;
  /** Fluid games (maxW / maxH): grow in steps of this many game units (a tile), not one at a time. */
  step?: number;
  /** Extra words for the feed's "For you" ranking, like 'theme:space'. */
  traits?: string[];
  /** 'world': needs native AR (walking around); the feed leaves it out on phones without it. Board games: false when the game's Table has ar: false, so the start card leaves the camera note out. */
  ar?: 'world' | false;
  make(api: GameApi): Game;
}

// ---------- core parts (always there) ----------

type SoundFx = (pitch?: number) => void;
export type SoundName = 'coin' | 'jump' | 'hurt' | 'hit' | 'boom' | 'laser' | 'shoot' | 'powerup' | 'select' | 'blip' | 'pop' | 'splash' | 'click' | 'win' | 'lose' | 'levelup' | 'countdown' | 'tick' | 'tock' | 'toggle' | 'back' | 'confirm' | 'deny' | 'open' | 'close' | 'step' | 'land' | 'dash' | 'skid' | 'flap' | 'bounce' | 'boing' | 'swoosh' | 'whoosh' | 'slip' | 'slash' | 'punch' | 'block' | 'clang' | 'bow' | 'reload' | 'zap' | 'charge' | 'shield' | 'thud' | 'crack' | 'shatter' | 'crumble' | 'blast' | 'gem' | 'key' | 'heal' | 'star' | 'chest' | 'combo' | 'perfect' | 'unlock' | 'cash' | 'drip' | 'bubble' | 'gust' | 'thunder' | 'crackle' | 'chirp' | 'croak' | 'buzz' | 'squeak' | 'growl' | 'beep' | 'alarm' | 'siren' | 'ring' | 'door' | 'lever' | 'teleport' | 'warp' | 'robot' | 'rev' | 'go' | 'buzzer' | 'fanfare' | 'tada' | 'whistle' | 'gong' | 'bell' | 'roll' | 'horn' | 'sad' | 'heart' | 'wobble' | 'squish' | 'plop' | 'zip' | 'honk' | 'twinkle' | 'pluck' | 'munch' | 'gulp';
/** Instrument sets for music(): 'chip' is square and triangle waves; the others are synths made in code (Tone.js); 'style': the instruments a compose() style names (its `sound`). */
export type MusicSet = 'chip' | 'synth' | 'band' | 'orchestra' | 'style';
/** Single voices, for music({ voices }) and instrument(). */
export type VoiceName = 'saw' | 'sub' | 'warm' | 'pulse' | 'epiano' | 'bassguitar' | 'organ' | 'pick' | 'flute' | 'cello' | 'strings' | 'harp' | 'brass' | 'bell' | 'kalimba' | 'marimba' | 'steelpan'
  | 'pluck' | 'guitar' | 'chug' | 'clav' | 'upright' | 'vibes' | 'nylon' | 'reed' | 'supersaw' | 'acid' | 'glass' | 'pizz' | 'whistle' | 'horn' | 'tuba' | 'square';
/** Drum kits, for music({ voices: { drums } }). */
export type KitName = 'kit' | '808' | 'concert' | 'rock' | 'brush' | 'electro' | 'lofi' | 'hand';
export type MusicMood = 'happy' | 'calm' | 'tense' | 'spooky' | 'heroic' | 'sad' | 'silly' | 'chase' | 'puzzle' | 'dreamy' | 'groovy' | 'epic' | 'mystery';
/** A genre for compose(): its grooves, bass lines, chords, song form, instruments and room. */
export type MusicStyle = 'pop' | 'rock' | 'funk' | 'disco' | 'jazz' | 'bossa' | 'reggae' | 'waltz' | 'electro' | 'lofi' | 'arcade' | 'cinematic' | 'ambient' | 'jig' | 'march' | 'shuffle';
/** music()'s fx: the tune's room (the mixer's echo tail, kept apart from the world's), a beat echo, a pump under the kick, a dull top. */
export interface MusicFx { /** The room, 0..2 (1: as the style means). */ space?: number; /** Seconds the room rings (1.9). */ tail?: number; /** The echo, 0..2. */ echo?: number; /** The echo's delay in steps (3). */ steps?: number; /** How much of each echo comes back again (.32). */ feedback?: number; /** 0..1: the bass, chords and arpeggio dip under each kick. */ pump?: number; /** Hz: a low-pass over the whole tune (a dusty lofi top); 0 none. */ tone?: number; /** The whole tune louder or quieter (evens the styles out). */ level?: number }
/** Where a part sits: pan -1 (left)..1, and how much of the room and the echo it takes. */
export interface MusicMixPart { pan?: number; space?: number; echo?: number }
/** What compose() writes: music()'s parts and options, its instruments and room, and what it is. */
export interface ComposedTune {
  /** music()'s tempo (it counts eighth notes: a style in sixteenths has it doubled; info.bpm is the beat). */
  tempo: number; swing: number; layers: Record<string, number>;
  /** How strong each step of a bar is. */
  accent: number[];
  /** The step a song goes back to at its end (the first verse; 0 for a loop). */
  loopFrom: number;
  lead: string; bass: string; pad: string; pad2: string; pad3: string; arp: string; drums: string; drums2: string; lead2: string;
  /** The style's instruments, room and echo, and where each part sits: music() uses them with set: 'style' (fx and mix with any set but 'chip'). */
  sound: { voices: Record<string, VoiceName | KitName>; fx: MusicFx; mix: Record<string, MusicMixPart> };
  info: { mood: string; style: MusicStyle; key: string; mode: string; bars: number; bpm: number; /** Steps a bar. */ steps: number; /** Steps a beat. */ beat: number; /** Semitones the last chorus is lifted. */ lift: number; sections: { kind: 'intro' | 'verse' | 'chorus' | 'bridge' | 'last'; bar: number; bars: number }[]; chords: number[]; win: string; lose: string };
}
/** A station for gs.sound Radio. talk: 0..1, how chatty. dj.take: which of the phone's voices of that kind. sign: catch phrases. */
export interface RadioStation { name: string; freq?: string; mood?: MusicMood; style?: MusicStyle; set?: MusicSet; voices?: Record<string, VoiceName | KitName | 'chip'>; tagline?: string; talk?: number;
  dj?: { name: string; voice?: 'woman' | 'man'; take?: number; pitch?: number; rate?: number; persona?: string; sign?: string[] }; [k: string]: Loose }
export interface MixPreset {
  volume?: Record<string, number>;
  room?: 'none' | 'room' | 'hall' | 'cave' | 'pipe' | { reverb?: number; size?: number; echo?: number; delay?: number };
  place?: { tail?: number; wet?: number; echo?: number; delay?: number } | null;
  muffle?: number;
  voices?: number;
}
export interface SoundPart {
  /** One beep: frequency, duration (s), wave, volume, pitch slide (Hz). */
  sfx(f?: number, d?: number, type?: OscillatorType, vol?: number, slide?: number): void;
  /**
   * Ready-made sounds (98): sounds.coin(), sounds.step()... Each takes a pitch multiplier (1 = normal). Ones that
   * repeat a lot (steps, hits, shots, whooshes) differ a touch each time; tuned ones (coins, jingles) play exact.
   * Menus: tick tock toggle back confirm deny open close select blip click. Moving: jump step land dash skid flap
   * bounce boing swoosh whoosh slip. Fights and breaking: hit hurt shoot laser boom blast slash punch block clang
   * bow reload zap charge shield thud crack shatter crumble. Rewards: coin gem key heal star chest combo perfect
   * unlock cash powerup levelup pop. Weather and animals: splash drip bubble gust thunder crackle chirp croak buzz
   * squeak growl. Machines: beep alarm siren ring door lever teleport warp robot rev. The round: countdown go win
   * lose buzzer fanfare tada whistle gong bell roll horn sad heart. Cartoon: wobble squish plop zip honk twinkle
   * pluck munch gulp.
   */
  sounds: Record<SoundName, SoundFx>;
  /** A note name ('C5', 'F#3') to Hz. */
  freq(note: string | number): number;
  /** One note. hold: seconds at full volume before it fades (0: fades from the start, like a pluck). wobble: [times a second, Hz either way] wavers the pitch. */
  tone(f: number | string, o?: { len?: number; wave?: OscillatorType; vol?: number; slide?: number; attack?: number; hold?: number; wobble?: [number, number]; at?: number; when?: number; out?: AudioNode; bus?: string }): void;
  noise(len?: number, o?: { vol?: number; from?: number; to?: number; filter?: BiquadFilterType; q?: number; at?: number; when?: number; attack?: number; hold?: number; out?: AudioNode; bus?: string }): void;
  /** The sound of a place: a reverb made in code. Play into sp.in (sound + echo) or give it to new Ears({ space }). Null without audio. */
  space(o?: { seconds?: number; decay?: number; wet?: number; bright?: number; pre?: number }): { in: AudioNode; tail: AudioNode; set(o: { wet?: number; bright?: number }, seconds?: number): Loose } | null;
  /** A steady background of noise (wind, rain, a river) that glides with set(); stops with the round, quiet while paused. */
  bed(o?: { vol?: number; from?: number; filter?: BiquadFilterType; q?: number; gusts?: number; out?: AudioNode }): { set(o: { vol?: number; from?: number; q?: number }, seconds?: number): Loose; stop(): void; [k: string]: Loose };
  /** Plays a tune like 'C5 E5 G5 - C6' ('-' is a rest). */
  notes(seq: string, o?: { len?: number; gap?: number; wave?: OscillatorType; vol?: number; at?: number }): number;
  /** Living music: the tune follows the play (tension from close calls, settles, a loss calms it, tempo leans to the player's pace). */
  follow(song: Loose, o?: { calm?: number; ease?: number; tempo?: [number, number]; pace?: number; brain?: Brain }): { readonly tension: number; readonly speed: number; feel(x?: number): Loose; tap(): Loose; lost(): Loose; won(): Loose; update(dt: number): Loose };
  /** Writes an original song from a mood, a style and a seed (same seed, same song): intro, verses, choruses, a bridge, then round again from the first verse. Pass it to music() (set: 'style' for the style's own band). bars: 4 or 8 for a short loop. tempo: beats a minute. */
  compose(o?: { mood?: MusicMood; style?: MusicStyle | null; seed?: string | number; tempo?: number; key?: string; bars?: 4 | 8 | null }): ComposedTune;
  MOODS: Record<string, Loose>;
  /** The styles compose() writes in (their patterns and instruments, read only). */
  STYLES: Record<MusicStyle, Loose>;
  /** A background to mix, made in code: rain, fire (with crackles), cafe, waves, wind, binaural (a beat between the ears, for headphones). mix({ rain: 60 }) sets layers 0..100 and eases to them; preset(name); stop(). Nothing plays while all are 0. */
  Ambience: new () => { readonly active: boolean; readonly levels: Record<string, number>; readonly binauralMode: string; mix(layers?: Partial<Record<'rain' | 'fire' | 'cafe' | 'waves' | 'wind' | 'binaural', number>>, mode?: string | null): string; preset(name: string): boolean; stop(): void; summary(): string };
  readonly AMBIENCE_LAYERS: readonly string[];
  readonly AMBIENCE_PRESETS: Readonly<Record<string, { label: string; layers: Record<string, number>; binauralMode?: string }>>;
  readonly BINAURAL_MODES: Readonly<Record<string, { base: number; beat: number; label: string }>>;
  /**
   * A car radio: stations of original songs from compose(), each with a made-up DJ who talks between songs
   * (say()), adverts, idents and the game's own news. Stations carry on while you listen to another. Inside the
   * car it sounds like car speakers; outside it's muffled and fades with distance. The phone's AI (a gs.phoneai
   * PhoneAI as `ai`) can write the DJs' lines; every line has a written one. On the music channel: Sound settings rule it.
   */
  Radio: new (o?: { stations?: RadioStation[]; seed?: string; ai?: { ask(prompt: string, o?: { fallback?: string }): Promise<string> | string } | null; on?: boolean; station?: number; volume?: number; sky?: Loose | false; weather?: Loose | false; link?: boolean }) => {
    stations: RadioStation[]; index: number; power: boolean; volume: number; readonly station: RadioStation; readonly level: number; readonly muffle: number;
    readonly now: { on: boolean; index: number; station: string; freq: string; dj: string; kind: 'song' | 'talk'; song: { title: string; artist: string; next?: boolean } | null; line: string | null; left: number; switching: boolean };
    on(): Loose; off(): Loose; toggle(): Loose; tune(which: number | string): Loose; next(): Loose; prev(): Loose;
    /** inside: true in the car, false outside, or 0..1 (a door open); distance: metres from the car. */
    listen(o?: { inside?: boolean | number; distance?: number }): Loose;
    /** The game's news: read at the next break on every station, or now with urgent. */
    news(text: string, o?: { urgent?: boolean }): Loose;
    /** true quietens it and the DJ waits (the phone ringing); false lets it go. */
    hold(on?: boolean): Loose;
    update(dt: number): Loose; pack(): Loose; unpack(d: Loose): Loose;
  };
  /** The five stations that come with Radio (all made up). */
  STATIONS: RadioStation[];
  /** The made-up adverts the stations play. */
  ADVERTS: string[];
  /**
   * Background music from patterns; start it in update(), not reset(). set: the instruments, 'chip' (the default),
   * 'synth', 'band' or 'orchestra'; voices swaps single parts: { lead: 'bell', drums: 'kit' }. A set other than chip
   * uses Tone.js, which loads by itself: the tune plays in the chip sound until it's in.
   */
  music(o?: { tempo?: number; vol?: number; swing?: number; lead?: string; bass?: string; drums?: string; layers?: Record<string, number>; set?: MusicSet; voices?: Record<string, VoiceName | KitName | 'chip'>; /** An audio node to play into instead of the music channel (one that ends up there). */ out?: AudioNode | null; /** How strong each step of a bar is: the drums, bass and arpeggio follow it, the rest gently. */ accent?: number[] | null; /** The step the tune goes back to at its end (a song's intro plays once). */ loopFrom?: number; fx?: MusicFx | null; mix?: Record<string, MusicMixPart> | null; /** compose()'s instruments, room and mix (set: 'style'). */ sound?: ComposedTune['sound'] | null; [part: string]: Loose }): { /** From the top, or from step `at`. */ start(at?: number): Loose; /** Steps before it repeats. */ readonly length: number; /** The step it goes back to at its end. */ readonly loopFrom: number; /** Seconds a step lasts now. */ readonly stepTime: number; stop(): void; pause(): void; resume(): void; speed(x: number): Loose; layer(name: string, level?: number, fade?: number): Loose; intensity(x: number, fade?: number): Loose; readonly level: number; readonly playing: boolean; /** Where the tune is as the player hears it, in steps (a fraction), or -1 when it isn't playing. */ readonly pos: number; /** True once the set's instruments are in. */ readonly tuned: boolean; [k: string]: Loose };
  /**
   * A film score (rendered, not played note by note): stems made once in the background while the round loads (a low
   * drone, strings, an ostinato pulse, ticks, big drums, brass and a high lift), all looping together and faded in and
   * out by intensity(), with an orchestral hit on the beat, a riser that lands an impact on a bar line, and stings.
   * It plays on the music channel, so the player's music setting, the mixer and the dip under gunfire reach it.
   * mood: 'tense' | 'heroic' | 'dark' | 'sad' | 'chase' | 'explore'; key: 'C' .. 'B' ('Bb' for a flat); tempo: the
   * mood's own if left out; seed: the same seed, the same music. Make it in make() or reset(), start() it in update().
   * gs.sound.follow(score) drives its intensity from the play.
   */
  score(o?: { mood?: 'tense' | 'heroic' | 'dark' | 'sad' | 'chase' | 'explore'; key?: string; tempo?: number | null; seed?: number; vol?: number }): {
    /** Starts with the drone as soon as it is made; the other stems join on the loop as they come. */ start(): Loose; stop(): Loose; pause(): Loose; resume(): Loose;
    /** 0..1: the drone alone; from .3 strings, pulse and ticks come in; from .7 drums and brass. */ intensity(x: number, fade?: number): Loose;
    /** The last stand: the high lift on top (while intensity is up). */ final(on?: boolean): Loose;
    /** An orchestral hit on the next beat, strength 0..1. */ hit(strength?: number): Loose;
    /** A build that lands an impact on a bar line at least `secs` seconds away (1.2 to 5): the audio clock's time it lands, 0 if not ready. */ riser(secs?: number): number;
    /** A sting on the next beat: 'win' (the tonic turned major), 'lose' (low strings sinking), 'found' (the motif on a horn). */ sting(what?: 'win' | 'lose' | 'found'): Loose;
    /** The audio clock's time of the next beat and bar line, to line your own sounds up with. */ nextBeat(): number; nextBar(): number;
    /** One stem's level by hand ('drone', 'strings', 'pulse', 'ticks', 'drums', 'brass', 'lift'). */ layer(name: string, level?: number, fade?: number): Loose;
    /** (A rendered score keeps its tempo: here so follow() can drive it.) */ speed(x?: number): Loose;
    readonly playing: boolean; /** Every stem made. */ readonly ready: boolean; readonly level: number; readonly tempo: number; readonly startedAt: number;
  };
  /**
   * 3D sound: the listener follows the camera; sounds play at points in the world (HRTF in headphones).
   * Sound that knows the level: with `level` (a gs.physics3d World3D, a TileMap, a City, Voxels, a function
   * (from, dir, max) => metres to the first solid thing, or a list of them) every sound is muffled by the walls
   * between it and the ears by itself (less through a doorway or round a corner, more behind something thick),
   * and the place the ears stand in gets its own echo (a small room, a hall, a cave, a street, open country),
   * felt out with `rays` rays a frame. hard: 0 soft (carpet, snow, a forest) .. 1 bare stone; unit: level units
   * to a metre (16 for a map of 16-pixel tiles a metre across); auto: false to read `room` and set the echo yourself.
   */
  Ears: new (o?: { ref?: number; max?: number; rolloff?: number; hrtf?: boolean; flat?: boolean; space?: { tail: AudioNode } | null; send?: number; /** What stands in the way of sound. Left out: the physics world the game made (a World3D; flat ears: its TileMap); false: nothing. */ level?: SoundLevel | null | false; hard?: number; unit?: number; auto?: boolean; rays?: number; /** false: it keeps to itself (it finds nothing else the game made, and is not found). */ link?: boolean }) => {
    place(pos: { x: number; y: number; z?: number }, forward?: { x: number; y: number; z: number }, up?: { x: number; y: number; z: number }): Loose; place2d(x: number, y: number, facing?: number): Loose;
    /** What stands in the way of sound (null: nothing). Set it again when the level is another one. */
    level: SoundLevel | null;
    /** The place round the ears as the level says it is so far (null without a level). */
    readonly room: SoundPlace | null;
    /** How much the level keeps a sound at p from the ears: 0 nothing in the way .. 1 behind a thick wall (0 without a level). */
    blocked(p: { x: number; y: number; z?: number }): number;
    /** The way a sound at p reaches the ears (acoustics.bend): round a doorway or a corner, via is the edge it bends round. */
    way(p: { x: number; y: number; z?: number }): SoundWay;
    /** Where a sound at p seems to be (the panner's place): where it is, or round a corner, along the way to the edge it bends round and as far off as the way round is. */
    heardFrom(p: { x: number; y: number; z?: number }, w?: SoundWay): { x: number; y: number; z: number };
    /** muffled: true (behind a wall, as you say), or 0..1, says so yourself; false leaves it clear; left out, the level decides. */
    tone(f: number | string, p: { x: number; y: number; z?: number }, o?: Loose): Loose; noise(len: number, p: { x: number; y: number; z?: number }, o?: Loose): Loose; zzfx(p: { x: number; y: number; z?: number }, ...params: (number | undefined)[]): Loose;
    play(name: string, p: { x: number; y: number; z?: number }, pitch?: number, o?: { muffled?: boolean | number }): Loose;
    /** A steady sound that follows something; with a level it is checked again for walls as it and the ears move (h.muffled: 0..1 now). */
    loop(p: { x: number; y: number; z?: number }, wave?: OscillatorType, hz?: number, o?: { vol?: number; muffled?: boolean | number }): { move(p: { x: number; y: number; z?: number }): Loose; pitch(hz: number): Loose; volume(v: number): Loose; stop(): void; readonly muffled?: number };
    /** How loud a sound at p would be here, 0..1: quieter with distance, and behind walls where there is a level. */
    heard(p: { x: number; y: number; z?: number }): number;
  };
  /**
   * The sounds a world makes by itself, with nothing more to call than update() each frame: things that knock into each
   * other in a gs.physics3d World3D sound of what they are made of (a body's `sound` option, else read from its mesh),
   * watched people step on what is under each foot as it comes down, and watched vehicles' engines rev through the gears
   * with their speed (tyres on the ground, skids, a steam engine's chuffs, a jet's spool). ears: an Ears for sounds at their
   * points (without one they play as they are); marks, weather, land: what is underfoot; ground: (x, z, y) => a material
   * or nothing, the game's own say.
   */
  Foley: FoleyClass;
  /**
   * The sums behind sound that knows the level, for your own sounds and subtitles (no audio): caster(level) makes
   * one question of any level (cast(from, dir, max) => metres to the first solid thing, or Infinity), blocked(cast, ear, source)
   * is 0 clear .. 1 behind a thick wall, muffleOf(amount) what such a sound keeps, Room feels out a place a few rays at a time.
   */
  acoustics: {
    caster(level: SoundLevel | null, o?: { flat?: boolean }): SoundCast | null;
    blocked(cast: SoundCast | null, ear: { x: number; y: number; z?: number }, source: { x: number; y: number; z?: number }, o?: { spread?: number; thick?: number; flat?: boolean; unit?: number }): number;
    /** blocked()'s whole answer: through the wall, or bent round an edge (a doorway, a corner, a pillar) when that way is louder. */
    bend(cast: SoundCast | null, ear: { x: number; y: number; z?: number }, source: { x: number; y: number; z?: number }, o?: { spread?: number; thick?: number; flat?: boolean; unit?: number }): SoundWay;
    /** dB an edge takes off a sound at hz that bends round it, delta metres further than the straight line (Maekawa: deep notes bend, high ones are shadowed). */
    edgeLoss(delta: number, hz: number): number;
    muffleOf(amount: number): { gain: number; hz: number };
    Room: new (o?: { far?: number; hard?: number; flat?: boolean; roof?: number; unit?: number }) => { probe(cast: SoundCast | null, ear: { x: number; y: number; z?: number }, n?: number): Loose; read(): SoundPlace; clear(): Loose; readonly known: boolean };
  };
  /** ZzFX sound from its numbers (zzfx.micro). */
  zzfx(...params: number[]): void;
  zsound(...params: number[]): () => void;
  /** Tone.js (lazy: call it in make() or reset()). */
  Tone(): Loose;
  /** Says a tune like this (music()'s options) will play later, so its instruments are made ahead under the round's loading screen (a car radio's stations do this). */
  expectTune(o?: { set?: MusicSet; voices?: Record<string, VoiceName | KitName | 'chip'>; [part: string]: Loose }): void;
  /** Makes the instruments expectTune() asked for now (the app calls it behind a round's loading screen). */
  prepareTunes(): void;
  /** One instrument to play yourself (lazy: make it in make() or reset()): instrument('epiano').play('C4', { len: .4 }). */
  instrument(name: VoiceName, o?: { vol?: number }): { name: string; play(note: string | number, o?: { len?: number; vol?: number; at?: number }): Loose; free(): void };
  /** Which voice plays each part in each set, and the voices and drum kits themselves (their settings, read only). */
  SETS: Record<MusicSet, Record<string, string> | null>;
  VOICES: Record<VoiceName, Loose>;
  KITS: Record<KitName, Loose>;
  /** Seconds between a sound being played and the player hearing it (the phone's output, Bluetooth included where it says). gs.rhythm.Beat allows for it by itself. */
  delay(): number;
  /** Channels ('sfx', 'music', 'voice' or your own), ducking, room echo and muffle. Reset when the round ends. */
  mixer: {
    /** Override only the named settings. Call the returned function to restore them in any order. */
    push(preset: MixPreset, fade?: number): (fadeBack?: number) => boolean;
    /** A detached copy of effective game settings. Master volume and mute stay with the player. */
    settings(): Required<MixPreset>;
    volume(name: string, v: number, fade?: number): Loose;
    duck(name?: string, to?: number, hold?: number, back?: number): Loose;
    room(r?: 'none' | 'room' | 'hall' | 'cave' | 'pipe' | { reverb?: number; size?: number; echo?: number; delay?: number }): Loose;
    muffle(x?: number, fade?: number): Loose;
    /** How many sounds play at once (32; the music is never counted): past that a quieter new sound is left out and a louder one takes the quietest one's place. Back to 32 when the round ends. */
    voices(n?: number): Loose;
    /** The echo of the place the listener is in, for effects and voices (not the music); null for none. new Ears({ level }) sets it by itself. */
    place(o?: { tail?: number; wet?: number; echo?: number; delay?: number } | null, fade?: number): Loose;
    channel(name: string): { volume(v: number, fade?: number): Loose; duck(to?: number, hold?: number, back?: number): Loose };
    reset(): Loose;
  };
  /**
   * Speaks a line with the phone's own voices (text to speech). Resolves when it's said (false if it couldn't). Show the words too.
   * voice casts a character from the voices this phone has: 'woman' | 'man' | 'any', or { kind, lang (accents to try, in order),
   * take (the second, third... such voice, so a cast differs), like (voice names to prefer) }. An array of parts is said in
   * order with pauses (numbers, in seconds) between; a part can be { text, pitch, rate, volume, voice, lang, size, fx } for its own delivery.
   * A shaped voice: size (1.15 a bigger person, deeper in every way at the same pace; .85 a smaller one; .6 to 1.6) and fx ('radio',
   * 'tannoy', 'phone', 'megaphone', 'box', 'bright', 'warm', 'robot', 'tiny', 'clean', or a recipe: { like: 'radio', drive: .2, mix: .6 }).
   * With either, the phone writes the line to sound and the kit plays it through the mixer's 'voice' channel, as loud on every phone,
   * with the room's echo, and onWord for every word (the Android and iPhone apps; elsewhere the line is spoken as before, size as a
   * lean of its pitch). It starts a moment later than a plain line: open with a short pause, say([.2, 'Ah. A door.'], { fx: 'tannoy' }).
   * The Mac, Windows and Linux app, the phone apps and the web version speak every English line with their own built-in voice (Phonon 31M by
   * Gradium, 102 voices: 48 women and 42 men with British and American accents and English with a French, German, Spanish, Mexican
   * or Brazilian accent (lang 'en-US', 'en-FR', 'en-DE', 'en-ES', 'en-MX', 'en-BR'), and 12 characters that come only by name,
   * like: ['ogre'], ['captain'], ['snow_queen']; a bigger cast gets voices made between two), shaped or not, through the mixer,
   * starting once its first sentence is written (a line before its file is in waits for it, then goes unsaid); other languages,
   * and a device it can't run on at all, are said by the device's voices. It reads numbers, money, times and
   * dates as words ('£5.99 at 3:30 pm on 01/02' -> 'five pounds ninety-nine at three thirty p m on the first of February'; lang
   * 'en-US' reads month first), says a line the same way each time it is said and keeps it for the next launch (fresh: true for a
   * new take), and lively (0 to 1) widens its intonation for an excitable character (left out: each voice its own, more on a shout).
   * respell: how made-up names are said, for every voice: { Zorblax: 'zor blacks', "Qa'tik": 'ka teek' } (whole words, any case).
   * casual (0 to 1): a character who chats rather than reads: now and then a "well," or "um," or the first word said twice
   * ("I - I think"), the same ones each time the line is said (every voice, the device's too). after: the line this one answers
   * ({ text, voice, rate, lively }, as said): the built-in voice drifts a little toward it in liveliness and pace, as people in a
   * conversation do (a Cutscene gives it by itself; left out, a line answers the last one said by another voice in the last 8 s).
   * mood ('angry', 'happy', 'scared', 'sad'): the built-in voice says it as its own speaker sounds in that mood (pitch, range,
   * pace, loudness and steadiness as actors move them); the device's voices move pitch, pace and loudness only. In the text,
   * [sigh], [gasp] and [hmm] go before the line and [laugh] is said where it is (sounds: true lets a mood add them now and
   * then: sad sighs, scared gasps, happy laughs), and *word* (or a word in capitals
   * in a line that isn't) is stressed: said higher, longer and louder (the built-in voice; the stars aren't said).
   * A line said again, or one much like it, comes out another way of the character's four (take: 0..3 to choose one). effort
   * (0..1): how hard they speak up, as people do over noise (higher, slower, louder); left out, it follows how loud the game
   * is. breaths (0..1): how loud the built-in voice's added breaths are (0: none; through a radio or phone fx, none).
   * An answer (after) to a line still being said waits for it, then comes in as people take turns (about a fifth of a
   * second later; now and then a short or heated answer a moment before it ends).
   * The promise's heard(): the mouth for this line as the listener hears it now, from its sound (built-in voice, shaped
   * lines), or null where the kit doesn't play its sound (the phone's own voice: onWord is all there is). Face.say uses it.
   * sing: the line sung on a tune with the built-in voice, each syllable held on its note ([midi, at, len] a syllable, as
   * syllables() counts them; more notes on the last syllable: a run), the tune moved whole octaves to the voice; the music
   * isn't dipped under it. prepare() it, then say() it on the beat. Where there is no built-in voice it is said.
   */
  say(text: string | SayPart[], o?: SayOptions): SaidLine;
  /** A line's syllables as say({ sing }) counts them, one note each: { text (its letters, to light up as sung), word, at, end (in the line) }. */
  syllables(text: string): Array<{ text: string; word: number; at: number; end: number }>;
  /**
   * Writes a line to sound ahead of time with the built-in voice, so a say() with the same words and options starts at once (a
   * cutscene's next lines while this one plays; a Cutscene does its actors' lines itself). Resolves true once written, false
   * where there is no built-in voice (then say() works as usual). Never stops the line being said, and is written after it.
   */
  prepare(text: string | SayPart[], o?: { pitch?: number; rate?: number; volume?: number; lang?: string | string[]; voice?: SayVoice | null; size?: number | null; fx?: SayFx | null; respell?: Record<string, string> | null; lively?: number | null; casual?: number; after?: SayAfter | null; mood?: SayMood | null; take?: number | null; effort?: number | null; breaths?: number | null; sounds?: boolean; sing?: SayTune | null }): Promise<boolean>;
  /** The voices this phone has to cast from (joke voices left out). kind is null when the phone doesn't say. */
  voices(): Promise<{ name: string; lang: string; kind: 'woman' | 'man' | null }[]>;
  stopTalking(): void;
  talking(): boolean;
  /** Whether lines with a size or fx are being shaped: true once one has played that way, false where the phone can't (and in a browser), null before the first try. */
  shaped(): boolean | null;
}

/** What a thing is made of, for gs.sound.Foley's knocks and steps. */
export type FoleyMaterial = 'wood' | 'metal' | 'stone' | 'glass' | 'plastic' | 'rubber' | 'cloth' | 'body' | 'dirt' | 'grass' | 'gravel' | 'sand' | 'snow' | 'mud' | 'water' | 'ice' | 'leaves' | 'carpet';
/** An engine for gs.sound.Foley.watch(vehicle, { engine }) (read from a gs.models.vehicle's kind and style by itself). */
export type FoleyEngine = 'petrol' | 'sports' | 'van' | 'jeep' | 'kart' | 'diesel' | 'tank' | 'rail diesel' | 'steam' | 'rail' | 'outboard' | 'boat diesel' | 'rowboat' | 'prop' | 'jet' | 'electric' | 'bike' | 'scooter' | 'dirt' | 'bus' | 'rotor';
export interface Foley {
  /** The World3D whose knocks sound by themselves (set it again for a new world). */
  world: Loose;
  ears: Loose; marks: Loose; weather: Loose; land: Loose;
  ground: ((x: number, z: number, y: number) => FoleyMaterial | string | null | undefined | void) | null;
  /** 0..1 for every sound it makes. */
  volume: number;
  /** false: the world's knocks are left alone. */
  knocks: boolean;
  /**
   * From now on this thing makes its own sounds. A gs.models.human: a footstep wherever a foot comes down. A gs.models.vehicle,
   * a World3D.vehicle() or a gs.vehicles Car or Kart: its engine. Anything else that moves: steps paced out along its way.
   * shoe: 'boot' | 'bare' | 'paw' | 'hoof'; weight: kg (75); feet: 2 or 4; pace: metres a step; for an engine: engine, top (metres a second at its top speed), throttle: () => 0..1, vol.
   */
  watch<T>(thing: T, o?: { shoe?: 'boot' | 'bare' | 'paw' | 'hoof'; weight?: number; feet?: 2 | 4; pace?: number; grounded?: () => boolean; engine?: FoleyEngine; top?: number; throttle?: () => number; vol?: number }): T;
  unwatch(thing: Loose): void;
  /** Stops every engine and forgets everything watched. */
  clear(): void;
  /** Each frame: footsteps and engines (the world's knocks come as it steps). */
  update(dt: number): void;
  /** A footstep at p on what is there (or on `on`). Returns the material it stepped on. */
  step(p: { x: number; y: number; z?: number }, on?: FoleyMaterial | null, o?: { weight?: number; run?: number; shoe?: 'boot' | 'bare' | 'paw' | 'hoof' }): string;
  /** A knock at p: something made of `of` hit at speed (metres a second). The harder and heavier, the louder; the bigger, the lower. */
  hit(p: { x: number; y: number; z?: number }, of?: FoleyMaterial, o?: { speed?: number; size?: number; mass?: number; soft?: boolean }): boolean;
  /** Something landed in water at p. size: metres across (1); speed: how fast it hit, metres a second (4). (What lands in a Water the game made sounds by itself.) */
  splash(p: { x: number; y: number; z?: number }, o?: { size?: number; speed?: number }): boolean;
  /** What is underfoot at p. by: what stands there (left out of the world's ray). */
  surface(p: { x: number; y: number; z?: number }, by?: Loose): FoleyMaterial;
}
export interface FoleyClass {
  /** ears, world, marks, weather, land: left out, each is the one the game made (found again when the game makes a new one, as a World3D each round); false: none. splashes: false, breaks: false: what lands in the game's Water and what breaks off its Structures is not sounded. */
  new (o?: { ears?: Loose; world?: Loose; marks?: Loose; weather?: Loose; land?: Loose; splashes?: boolean; breaks?: boolean; link?: boolean; ground?: ((x: number, z: number, y: number) => FoleyMaterial | string | null | undefined | void) | null; volume?: number; knocks?: boolean; under?: FoleyMaterial | null }): Foley;
  readonly materials: FoleyMaterial[];
  readonly engines: FoleyEngine[];
  /** What a mesh or group is made of, as Foley hears it (userData.sound, its material's recipe or name); null if nothing says. */
  materialOf(obj: Loose): FoleyMaterial | null;
}

/** What stands in the way of sound for gs.sound.Ears: anything with ray() or sees() (World3D, TileMap, City, Voxels, 2D Physics, NavGrid), a function, or a list. */
export type SoundLevel = { ray(...a: Loose[]): Loose } | { sees(...a: Loose[]): Loose } | ((from: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, max: number) => number | boolean | null | undefined | { distance?: number; dist?: number }) | SoundLevel[];
/** One question for any level: metres to the first solid thing from `from` along the unit direction `dir`, or Infinity when clear for `max`. */
export type SoundCast = (from: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, max: number) => number;
/** A place as it sounds: size (metres to the walls on average), walls and roof (0..1 closed), enclosed (0 open country .. 1 shut in), tail (seconds the echo rings), wet (0..1 how much), echo and delay (a slap back off far walls outdoors). */
export interface SoundPlace { size: number; walls: number; roof: number; enclosed: number; tail: number; wet: number; echo: number; delay: number }
/**
 * The way a sound reaches the ears (gs.sound.acoustics.bend). k: 0 clear .. 1 as muffled as behind a thick wall; via: the
 * edge it bends round (a doorway, a corner, a pillar), or null through a wall or in plain sight; path: the level's units
 * along the way it is heard; delta: metres further than the straight line; edge: the k of the bend alone (without the
 * longer way's spreading); tilt: dB more lost at 4 kHz than at 500 Hz; wall: the wall's thickness on the straight line.
 */
export interface SoundWay { k: number; edge: number; tilt: number; via: { x: number; y: number; z: number } | null; path: number; delta: number; wall: number }
/** A character's voice for gs.sound.say: a kind, or which accents to try, which take of that kind, and voices to prefer by name. */
export type SayVoice = 'woman' | 'man' | 'any' | { kind?: 'woman' | 'man' | 'any'; lang?: string | string[]; take?: number; like?: string | string[] };
/** One part of a spoken line: words, a pause in seconds, or words with their own delivery. */
/** The line a say() answers: its words and how it was said. */
export type SayAfter = { text: string; voice?: SayVoice | null; rate?: number; lively?: number | null; lang?: string };
export type SayPart = string | number | { text: string; pitch?: number; rate?: number; volume?: number; voice?: SayVoice | null; lang?: string | string[]; size?: number | null; fx?: SayFx | null; respell?: Record<string, string> | null; lively?: number | null; fresh?: boolean; casual?: number; after?: SayAfter | null; mood?: SayMood | null; take?: number | null; effort?: number | null; breaths?: number | null; sounds?: boolean };
export type SayMood = 'angry' | 'happy' | 'scared' | 'sad';
/** A treatment for a shaped voice (gs.sound.say's fx), by name or as a recipe that can start from a named one. */
export type SayFxName = 'clean' | 'radio' | 'tannoy' | 'phone' | 'megaphone' | 'box' | 'bright' | 'warm' | 'robot' | 'tiny';
export type SayFx = SayFxName | {
  like?: SayFxName;
  /** Hz: nothing below / above passes (a small speaker has no bass and no top). */
  low?: number; high?: number;
  /** [[Hz, dB, sharpness]...]: the ring of a horn, a box, a handset. */
  peaks?: [number, number, number?][];
  /** dB: more or less of the low and the top end. */
  bass?: number; treble?: number;
  /** 0..1: overdriven, like a cheap amplifier turned up. */
  drive?: number;
  /** [Hz, 0..1]: a robot's buzz. */
  ring?: [number, number];
  /** [seconds, 0..0.9 how long it rings, 0..1 how much]: a metal tube, a hollow thing. */
  comb?: [number, number, number?];
  /** 0..1: evened out hard, the way radios and adverts are. */
  squeeze?: number;
  /** [[seconds, 0..1]...]: single slaps off far walls. */
  echo?: [number, number][];
  /** 0..1: a burst of static as the line starts and ends (a radio keying up); hiss: static under the words. */
  squelch?: number; hiss?: number;
  /** 0..1: how much of the treatment (the rest is the plain voice). */
  mix?: number;
};

export interface HapticEvent { at?: number; len?: number; strength?: number; sharpness?: number; to?: number }
declare const HAPTIC_NAMES: { tap: 1; thud: 1; heartbeat: 1; explosion: 1; charge: 1; engine: 1; rain: 1; rumble: 1; success: 1; fail: 1 };
export interface Mic { level(): number; pitch(): { hz: number; note: string; midi: number; clarity: number } | null; blow(): number; clapped(): boolean; whistle(): number; stop(): void }
export type HapticKind = 'light' | 'medium' | 'heavy' | 'tick' | 'success' | 'warning' | 'error';
export interface DevicePart {
  /** Steps walked since the round started (null until the step counter runs and the player allowed it). */
  steps(): { count: number; new: number; perMinute: number } | null;
  /** Air pressure and height change (metres) since the round started. */
  pressure(): { hPa: number; height: number } | null;
  /** The room's light (Android; some browsers). */
  light(): { lux: number; dark: boolean } | null;
  /** Something right over the top of the phone (Android). */
  near(): boolean | null;
  /** Does this phone have it? null while still being asked. */
  hasSensor(kind: 'steps' | 'pressure' | 'light' | 'near'): boolean | null;
  haptic(kind?: HapticKind): void;
  /** Morse-like buzz pattern: 0 short, 1 long. */
  buzz(pattern: (number | boolean)[], short?: number, long?: number, gap?: number): void;
  canBuzz(): boolean;
  /** Rich haptics: taps (no len) and buzzes (len s) with strength and sharpness 0..1, `to` fades a buzz, at in seconds. Or a name from HAPTICS. Returns its length (s). */
  hapticPattern(events: HapticEvent[] | keyof typeof HAPTIC_NAMES | string, o?: { len?: number; strength?: number }): number;
  /** Ready-made patterns: tap, thud, heartbeat, explosion, charge, engine, rain, rumble, success, fail. */
  HAPTICS: Readonly<Record<string, (o: { len?: number; strength?: number }) => HapticEvent[]>>;
  stopHaptics(): void;
  /** Ask for a sensor before Play: 'motion', 'mic', 'camera'... */
  want(feature: string): void;
  /** Tilt -1..1 on each axis, or null when there's no sensor (give a touch fallback). */
  tilt(): XY | null;
  calibrateTilt(): void;
  onMotion(cb: (m: Loose) => void): () => void;
  /** cb(strength) on each shake: about 28 (a light shake) to 70 and more (a hard one). */
  onShake(cb: (strength: number) => void): () => void;
  orientation(): Loose;
  /** Compass heading in degrees, or null. */
  heading(): number | null;
  faceDown(): boolean | null;
  /** The mic (call from a tap): level(), pitch() -> { hz, note, midi, clarity } | null, blow(), clapped(), whistle(), stop(); or null if refused. */
  startMic(): Promise<Mic | null>;
  stopMic(): void;
  startCamera(): Promise<Loose>;
  stopCamera(): void;
}

export interface UtilPart {
  clamp(v: number, a: number, b: number): number;
  rnd(a: number, b: number): number;
  /** Draws a tiny pixel map: each char keys into col, '.' is clear. */
  pix(c: Ctx, map: string[], x: number, y: number, col: Record<string, string>): void;
  disc(c: Ctx, x: number, y: number, r: number): void;
  hash(str: string): number;
  fmt(n: number): string;
  flickTracker(): Loose;
  /** The i-th letter: letter(0) is 'A' (wraps after 'Z'); { lower: true } for lower case. */
  letter(i: number, o?: { lower?: boolean }): string;
}

export interface Rng { (): number; int(a: number, b: number): number; pick<T>(list: T[]): T; [k: string]: Loose }
export interface Timer { cancel(): void; dead: boolean }
export interface MathPart {
  /** Seeded random numbers (same seed, same run). */
  rng(seed?: number | string): Rng;
  /** A seed that's the same for everyone today. */
  daily(salt?: string, date?: Date): number;
  seedOf(s: string): number;
  noise2(x: number, y: number): number;
  noise3(x: number, y: number, z: number): number;
  noiseSeed(seed: number | string): void;
  makeNoise(seed: number | string): (x: number, y: number, z?: number) => number;
  fbm(x: number, y: number, octaves?: number): number;
  vec: Loose;
  overlap(a: Loose, b: Loose): boolean;
  angleDiff(a: number, b: number): number;
  wrap(v: number, max: number): number;
  Grid: new (w: number, h: number, fill?: Loose) => Loose;
  /** Game timing that pauses with the game: timers.after(1.5, fn); timers.update(dt) each frame. */
  Timers: new () => { after(sec: number, fn: () => void): Timer; every(sec: number, fn: () => void): Timer; update(dt: number): void; clear(): void };
}

export interface PalettesPart { PAL: Record<string, string[]>; SHELL: Loose; C16: string[] }

/** spread: how much each particle's speed varies, 0..1 (default .6). The cone is angle + arc (radians). shrink: false keeps them full size as they fade. */
export interface BurstOpts { n?: number; speed?: number; spread?: number; life?: number; size?: number; shrink?: boolean; color?: Colour; shape?: string; angle?: number; arc?: number; gravity?: number; drag?: number; glow?: boolean }
export declare class Juice {
  constructor(o?: { pixel?: boolean; max?: number; font?: string; size?: number; color?: string });
  burst(x: number, y: number, o?: BurstOpts): this;
  emit(x: number, y: number, vx: number, vy: number, o?: BurstOpts): this;
  shake(amount: number): this;
  /** A line of text that pops up and rises: font is a CSS family (the Juice's own by default), life seconds (.9), rise how far it rises (30). */
  pop(x: number, y: number, text: string, o?: { color?: string; size?: number; font?: string; life?: number; rise?: number }): this;
  tween(obj: object, props: object, dur: number, ease?: (t: number) => number, delay?: number): Loose;
  flash(color?: string, a?: number, dur?: number): this;
  /** Hit-stop: freeze the action for a moment. */
  freeze(sec?: number): this;
  readonly frozen: boolean;
  update(dt: number): void;
  begin(c: Ctx): void;
  end(c: Ctx, W?: number, H?: number): void;
  clear(): void;
}
export interface JuicePart {
  Juice: typeof Juice;
  Particles: Loose; Popups: Loose; Shake: Loose; Tweens: Loose;
  ease: Record<string, (t: number) => number>;
  lerp(a: number, b: number, t: number): number;
  /** Smoothly approach target (frame-rate independent). */
  approach(cur: number, target: number, rate: number, dt: number): number;
  pulse(t: number, period?: number): number;
  /** Steps in order, together and staggered (anime.js, lazy: make it in make() or reset()). Times in seconds; tl.update(dt) each frame. */
  Timeline: new (o?: { loop?: boolean | number; alternate?: boolean; ease?: string | ((t: number) => number); duration?: number }) => Timeline;
  /** A delay that grows along a list of targets: stagger(.1). */
  stagger(each: number, o?: { from?: 'first' | 'center' | 'last' | number; start?: number; [k: string]: Loose }): Loose;
}
export interface Timeline {
  to(targets: object | object[], params: { duration?: number; delay?: number | Loose; ease?: string | ((t: number) => number); [k: string]: Loose }, position?: number | string): this;
  call(fn: () => void, position?: number | string): this;
  label(name: string, position?: number | string): this;
  update(dt: number): this; play(): this; pause(): this; seek(t: number): this; restart(): this;
  readonly duration: number; readonly done: boolean; time: number; speed: number; playing: boolean;
}

export declare class Feel {
  constructor(o?: { pixel?: boolean; sound?: boolean; buzz?: boolean });
  juice: Juice;
  readonly frozen: boolean;
  update(dt: number): this;
  begin(c: Ctx): this;
  end(c: Ctx, W: number, H: number): this;
  clear(): this;
  coin(x: number, y: number, o?: { color?: string; text?: string; pitch?: number }): this;
  hit(x: number, y: number, o?: { color?: string; power?: number }): this;
  boom(x: number, y: number, o?: { size?: number; color?: Colour }): this;
  hurt(x?: number, y?: number): this;
  jump(x: number, y: number): this;
  land(x: number, y: number, speed?: number): this;
  shoot(x: number, y: number, o?: { color?: string; angle?: number }): this;
  powerup(x: number, y: number, o?: { color?: string; text?: string }): this;
  combo(n: number, x: number, y: number, o?: { color?: string }): this;
  score(x: number, y: number, points: number, o?: { color?: string }): this;
  win(x?: number, y?: number): this;
  lose(): this;
  click(): this;
  play(zzfxParams: number[], buzz?: HapticKind): this;
}

interface Control { wants(x: number, y: number): boolean; release(): void; cancel(id?: number): void; down(x: number, y: number, id?: number): boolean; move(x: number, y: number, pressed: boolean, id?: number): boolean; up(x: number, y: number, id?: number): boolean; draw(c: Ctx, o?: Loose): void }
type ActionKeys = string | string[];
export interface ActionBinding {
  /** Defaults to 'game'. Use '*' for every context. */
  context?: string | string[];
  touch?: Control;
  keys?: ActionKeys | { left?: ActionKeys; right?: ActionKeys; up?: ActionKeys; down?: ActionKeys };
  pad?: 'leftStick' | 'rightStick' | 'lt' | 'rt' | 'a' | 'b' | 'x' | 'y' | 'l' | 'r' | 'start' | 'select' | 'up' | 'down' | 'left' | 'right' | 'ls' | 'rs';
  /** A named entry supplied in the third argument of update(). */
  motion?: string;
}
export interface ActionState { held: boolean; pressed: boolean; released: boolean; cancelled: boolean; seconds: number; x: number; y: number }
export interface ActionMap {
  readonly context: string;
  setContext(name: string): void;
  bind(name: string, binding: ActionBinding): this;
  down(x: number, y: number, id?: number): boolean;
  move(x: number, y: number, pressed: boolean, id?: number): boolean;
  up(x: number, y: number, id?: number): boolean;
  key(key: string, down: boolean): boolean;
  /** Capture a custom hit area or drag. */
  claim(name: string, id?: number): boolean;
  setAxis(id: number, x: number, y: number): boolean;
  cancel(id?: number): void;
  reset(): void;
  update(dt: number, pad?: PadState | null, motion?: Record<string, boolean | number | XY> | null): void;
  read(name: string): Readonly<ActionState>;
  held(name: string): boolean;
  pressed(name: string): boolean;
  released(name: string): boolean;
  cancelled(name: string): boolean;
  snapshot(): { context: string; actions: Record<string, ActionState> };
}
export interface ControlsPart {
  /** Bind inputs to named actions. Use onReset to drop custom drafts on reset, context change or binding replacement. */
  ActionMap: new (bindings?: Record<string, ActionBinding>, options?: { context?: string; onReset?: () => void }) => ActionMap;
  /** Virtual thumbstick: x, y (-1..1), mag, angle, active; r its reach (change it as the screen changes); cx, cy where its ring is (where the finger landed, for a floating one) and kx, ky its knob, for a game that draws its own. */
  Stick: new (o?: { x?: number; y?: number; r?: number; floating?: boolean; zone?: number[]; dead?: number; axis?: 'both' | 'x' | 'y'; color?: string }) => Control & { x: number; y: number; r: number; readonly cx: number; readonly cy: number; readonly kx: number; readonly ky: number; readonly mag: number; readonly angle: number; readonly active: boolean; place(x: number, y: number, zone?: number[]): void };
  /** Round button: isDown, pressed() once per press, released(), heldFor. */
  Button: new (o?: { x?: number; y?: number; r?: number; label?: string; zone?: number[]; color?: string }) => Control & { isDown: boolean; readonly heldFor: number; pressed(): boolean; released(): boolean; place(x: number, y: number, zone?: number[]): void };
  /** Tap, double tap, hold and swipe. */
  Gestures: new (o?: Loose) => Loose;
  /** Pinch, twist and two-finger pan (one-finger touches go to `one`). Reads: active, scale, angle, x, y. */
  TwoFingers: new (o?: { zone?: number[]; one?: Loose; minScale?: number; minTurn?: number; pinch?: (scale: number, x: number, y: number) => void; twist?: (angle: number, x: number, y: number) => void; pan?: (dx: number, dy: number) => void; start?: (x: number, y: number) => void; end?: (scale: number, angle: number) => void }) => Control & { readonly active: boolean; readonly scale: number; readonly angle: number; readonly x: number; readonly y: number; update(): void };
  /** Keyboard state: keys.held('ArrowLeft'), keys.axis(). Pass key(k, isDown) to keys.key. */
  Keys: new () => { key(k: string, isDown: boolean): void; held(k: string): boolean; axis(): XY; clear(): void; cancel(id?: number): void };
  /** Hands each finger to the first control that wants it. */
  route(...controls: Loose[]): { down: Game['down']; move: Game['move']; up: Game['up']; cancel(id?: number): void; release(): void };
  /** Left stick plus a right stick (right: 'stick') or named buttons (right: ['A', 'B']). */
  twoThumb(W: number, H: number, o?: { right?: 'stick' | string[]; r?: number; handed?: boolean }): Loose;
  /** Whether the player prefers action buttons on the left. */
  leftHanded(): boolean;
  /** Whether on-screen sticks and buttons are drawn now: always on a phone; on a games handheld (a ROG Ally: real controls, played through key()) only for a few seconds after a touch. Stick and Button draw() follow it; a game drawing its own controls can too. */
  onScreen(): boolean;
}

export interface PadState { [k: string]: Loose; pressed(button: string): boolean }
export interface PadPart { pad(i?: number): PadState | null; pads(): PadState[]; rumble(strength?: number, ms?: number, i?: number): void; padConnected(): boolean }

export type MoveType = 'swing' | 'punch' | 'throw' | 'flip' | 'twist' | 'knock' | 'shake' | 'any' | 'motion' | 'taught';
export interface MovesPart { Moves: new (o?: { sensitivity?: number; /** A gs.brains.Examples (of: 'move'): moves of your own, or the player's, fire under the names it knows. */ learn?: Examples | null }) => {
  /** A built-in move, 'any', 'motion' (every burst of movement: m.shape is 49 numbers, m.time its length), 'taught' (an example was taken: m.name, m.count), or a name the learner knows (m.sure). */
  on(type: MoveType | (string & {}), fn: (m: { type: string; dir?: string; power?: number; shape?: number[]; time?: number; name?: string; count?: number; sure?: number }) => void): Loose;
  /** The next burst of movement becomes an example of this name for the learner (null stops waiting). */
  teach(name: string | null): Loose;
  /** The name teach() is waiting for a move of, or null. */
  teaching: string | null;
  update(): void; stop(): void } }

/** The fonts gs.pixel.text draws. */
export type PixelFontName = 'small' | 'big' | 'silkscreen' | 'silkscreen bold' | 'tiny' | 'jersey' | 'terminal';
/** The fonts in the font library (names work in any case). */
export type FontName = 'Rubik' | 'Bangers' | 'Fredoka' | 'Titan One' | 'Bungee' | 'Orbitron' | 'Creepster' | 'Pirata One' | 'Rye' | 'Monoton' | 'Black Ops One' | 'Cinzel' | 'Patrick Hand' | 'Courier Prime' | 'Press Start 2P' | 'Silkscreen' | 'Tiny5' | 'Jersey 10' | 'VT323';
/** gs.fonts: open-licence fonts that ship inside the app; a font's file loads the first time a game names it. */
export interface FontsPart {
  /**
   * The string for c.font: font('Bangers', 34) is '400 34px "Bangers", Rubik, sans-serif'. Starts the font loading on
   * first use; the text draws in Rubik until it is in. weight: 400 by default; the nearest weight the font has is used.
   */
  font(name: FontName | (string & {}), size?: number, weight?: number): string;
  /** In make() or reset(): have these fonts in before the first frame ("Loading…" the first time). A name, or [name, weight]. */
  use(...names: (FontName | [FontName, number])[]): boolean;
  /** Is this font in and ready to draw? */
  ready(name: FontName | (string & {}), weight?: number): boolean;
  /** Every font: its name, what it looks like, the weights that ship, and for pixel fonts the size in px its pixels are crisp at (else 0). */
  readonly list: readonly { readonly name: FontName; readonly look: string; readonly weights: readonly number[]; readonly pixel: number }[];
}

export interface PixelPart {
  /**
   * Crisp pixel text with its top-left at x, y; returns the width drawn. font: 'small' (3×5 capitals), 'big' (8×8), or one
   * from the font library: 'silkscreen', 'silkscreen bold' (capitals 5 high), 'tiny' (5 high, with small letters),
   * 'jersey' (10 high), 'terminal' (14 high). A library font loads on first use; until then the text is in 'big'.
   */
  text(c: Ctx, str: string, x: number, y: number, o?: { size?: number; font?: PixelFontName; align?: 'left' | 'center' | 'right'; color?: string; outline?: string | null; shadow?: string | null }): number;
  /** Width and height in pixels at size 1. */
  measure(str: string, font?: PixelFontName): { w: number; h: number };
  sprite(art: string | string[], palette: Record<string, string> | string[]): Loose;
  anim(frames: (string | string[])[], palette: Record<string, string> | string[], fps?: number): Loose;
  tiles(art: Loose, palette: Loose, tw: number, th: number): Loose;
}

export interface GfxPart {
  shade(hex: string, amt: number): string;
  shadow(c: Ctx, x: number, y: number, rx: number, ry?: number, a?: number): void;
  box(c: Ctx, x: number, y: number, w: number, h: number, col: string, o?: { r?: number; drop?: boolean; rim?: boolean }): void;
  ball(c: Ctx, x: number, y: number, r: number, col: string, o?: { gloss?: number }): void;
  glow(c: Ctx, x: number, y: number, r: number, col: string, a?: number): void;
  backdrop(c: Ctx, x: number, y: number, w: number, h: number, top: string, bottom: string): void;
  post(c: Ctx, w: number, h: number): void;
  /** The materials, and the colour each starts as. */
  readonly MATERIALS: Readonly<Record<MaterialName, string>>;
  /**
   * A material made in code, to fill shapes with (no image files; worked out once and remembered). The same options give
   * the same material back. `c.fillStyle = m.at(x, y)` fills with the texture's corner at (x, y), so a thing that moves
   * carries its texture with it; m.pattern is the same at 0, 0; m.tile is the picture itself. For the smooth styles.
   */
  material(name: MaterialName | Material2D, o?: MaterialOptions): Material2D;
  /** A material's tile as numbers: a size x size RGBA picture that repeats without a seam (px: its size, 256). */
  texture(name: MaterialName, o?: MaterialOptions & { px?: number }): { size: number; data: Uint8ClampedArray };
  /**
   * A block of a material: rounded corners, lit from the top left, a soft shadow under it. r: corner radius (6). bevel:
   * the lit edge's width (2; 0 is flat). shadow: true, false, or how far it drops. tint: a colour washed over it
   * ('#ff000040'). anchor: [x, y] the texture is fixed to (by default the block's own corner, so it moves with it).
   */
  slab(c: Ctx, x: number, y: number, w: number, h: number, mat?: MaterialName | Material2D, o?: { r?: number; bevel?: number; shadow?: boolean | number; tint?: string | null; anchor?: [number, number] | null }): void;
  /**
   * Water in a rectangle with light moving on it. t: the game's time in seconds. color: the water at the top; deep: at
   * the bottom; light: the moving net of light; strength 0..1 (.5); scale (1); flow: [x, y] game units a second it drifts.
   * For a pond of another shape, clip to the shape first.
   */
  water(c: Ctx, x: number, y: number, w: number, h: number, t?: number, o?: { color?: string; deep?: string | null; light?: string; strength?: number; scale?: number; flow?: [number, number] }): void;
  /**
   * Keeps a drawing as a picture (one drawImage however much went into it) and adds the looks that are slow to draw
   * every frame: an outline, a glow, a soft shadow. draw(g, w, h) draws it once into a w by h box. Make it in make() or reset().
   */
  sticker(w: number, h: number, draw: (g: Ctx, w: number, h: number) => void, o?: { outline?: string; width?: number; glow?: string; glowSize?: number; shadow?: boolean | string; shadowBlur?: number; shadowX?: number; shadowY?: number; res?: number }): Sticker2D;
}
export type MaterialName = 'paper' | 'wood' | 'stone' | 'metal' | 'cloth' | 'water';
/** color: its main colour. seed: a different piece of it. scale: 1 is 128 game units a tile. contrast: 1 (0 flat, 2 strong). planks: boards down a wood tile. blocks: rows of stone blocks (even numbers). threads: across a cloth tile (32). */
export interface MaterialOptions { color?: string; seed?: number; scale?: number; contrast?: number; planks?: number; blocks?: number; threads?: number }
export interface Material2D {
  readonly name: string;
  /** The tile itself (a canvas), for drawImage. */
  readonly tile: CanvasImageSource;
  /** Game units one tile covers. */
  readonly span: number;
  /** The fill for c.fillStyle with the texture's corner at 0, 0. */
  readonly pattern: CanvasPattern;
  /** The fill for c.fillStyle with the texture's corner at (x, y). */
  at(x?: number, y?: number): CanvasPattern;
}
export interface Sticker2D {
  readonly w: number; readonly h: number;
  /** Draws it centred on (x, y). anchor: which point of the drawing sits on x, y ([.5, .5]; [0, 0] is its top left). */
  draw(c: Ctx, x: number, y: number, o?: { scale?: number; angle?: number; alpha?: number; flip?: boolean; anchor?: [number, number] | null }): void;
  /** Draw it afresh next time (something the drawing depends on changed). */
  redraw(): Sticker2D;
}

/** Options for a sketchy shape: stroke ('#222' or 'none'), strokeWidth (2), fill, fillStyle, roughness (1; 0 a ruler, 3 a shaky hand), bowing (1), dash ([on, off]). */
export interface SketchOptions {
  stroke?: string; strokeWidth?: number; fill?: string; fillStyle?: 'hachure' | 'solid' | 'zigzag' | 'cross-hatch' | 'dots' | 'dashed' | 'zigzag-line';
  fillWeight?: number; hachureGap?: number; hachureAngle?: number; roughness?: number; bowing?: number; dash?: [number, number] | number[];
}
type SketchPoint = [number, number] | { x: number; y: number };
/** Options for an ink stroke: size (8, the widest it gets), thinning (.5; 0 an even line), smoothing (.5), streamline (.5), taper (0, a length, true, or { start, end }), color, pressure (use the points' own pressure), spacing (for a line through a few far-apart points: adds points so none are further apart than this). */
export interface InkOptions { size?: number; thinning?: number; smoothing?: number; streamline?: number; taper?: number | boolean | { start?: number | boolean; end?: number | boolean }; color?: string; pressure?: boolean; spacing?: number }
type InkPoint = [number, number] | [number, number, number] | { x: number; y: number; pressure?: number };
/** gs.sketch: hand-drawn looks (Rough.js and perfect-freehand; loads on first use). */
export interface SketchPart {
  /**
   * A pen that draws sketchy shapes. A shape is worked out once and remembered wherever it is drawn. seed: a different
   * hand. boil: wobbles a second (0 keeps it still; call update(dt)).
   */
  Sketch: new (o?: SketchOptions & { seed?: number; boil?: number }) => {
    boil: number; seed: number; readonly remembered: number;
    update(dt: number): void; clear(): void;
    rect(c: Ctx, x: number, y: number, w: number, h: number, o?: SketchOptions): void;
    circle(c: Ctx, x: number, y: number, r: number, o?: SketchOptions): void;
    ellipse(c: Ctx, x: number, y: number, rx: number, ry: number, o?: SketchOptions): void;
    line(c: Ctx, x1: number, y1: number, x2: number, y2: number, o?: SketchOptions): void;
    /** A closed shape through the points. */
    poly(c: Ctx, points: SketchPoint[], o?: SketchOptions): void;
    /** Straight lines from point to point, left open. */
    lines(c: Ctx, points: SketchPoint[], o?: SketchOptions): void;
    /** A smooth curve through the points. */
    curve(c: Ctx, points: SketchPoint[], o?: SketchOptions): void;
    /** Part of a circle, from angle `from` to `to` (radians). closed: a pie slice. */
    arc(c: Ctx, x: number, y: number, r: number, from: number, to: number, o?: SketchOptions & { closed?: boolean }): void;
    /** An SVG path, with its own 0, 0 at (x, y). */
    path(c: Ctx, x: number, y: number, d: string, o?: SketchOptions): void;
  };
  /** One ink stroke that grows as points are added and remembers its shape: add(x, y) while the finger moves, end() when it lifts, draw(c) each frame. */
  Ink: new (o?: InkOptions) => {
    readonly points: number[][]; readonly length: number; done: boolean;
    add(x: number, y: number, pressure?: number): Loose; end(): Loose; clear(): Loose;
    outline(): number[][];
    /** Is (x, y) on the ink (within r of it)? */
    hit(x: number, y: number, r?: number): boolean;
    draw(c: Ctx, o?: { color?: string }): boolean;
  };
  /** Draws one ink stroke through the points in one call (a gs.strokes Stroke works too). */
  ink(c: Ctx, points: InkPoint[] | { points: InkPoint[] }, o?: InkOptions): boolean;
  /** The outline of an ink stroke: [[x, y], ...], a closed shape to fill or to test. */
  inkOutline(points: InkPoint[] | { points: InkPoint[] }, o?: InkOptions, done?: boolean): number[][];
}

/** gs.icons: 528 drawn icons that look the same on every phone (game-icons.net, CC BY 3.0; loads on first use). */
export interface IconsPart {
  /**
   * Draws an icon centred on (x, y), `size` game units across. Names are the set's own ('broadsword', 'health-potion')
   * or one of about 100 plain words ('sword', 'heart', 'coin', 'star', 'key'...). color ('#fff'), outline (a colour),
   * width (the outline's, 1/16 of the size), angle, alpha, flip, pixel (hard pixels for the pixel styles). False if
   * there is no icon by that name.
   */
  icon(c: Ctx, name: string, x: number, y: number, size?: number, o?: { color?: string; outline?: string | null; width?: number; angle?: number; alpha?: number; flip?: boolean; pixel?: boolean }): boolean;
  /** Every icon's name, a to z. */
  readonly names: readonly string[];
  /** The plain words that also work, and the icon each is: { sword: 'broadsword', ... }. */
  readonly words: Readonly<Record<string, string>>;
  has(name: string): boolean;
  /** Icons whose name has this text in it. */
  find(text: string): string[];
  /** The icon as a Path2D on a 512 by 512 grid (to fill, stroke or clip with yourself), or null. */
  path(name: string): Path2D | null;
  /** The icon's SVG path data on a 512 by 512 grid, or null. */
  data(name: string): string | null;
  /** How many drawn icons are remembered right now. */
  remembered(): number;
}

/** Options for every shape a 2D Physics makes. */
export interface PhysicsShapeOptions {
  /** 0..1 (default .1). */ bounce?: number; /** 0..1 (default .4). */ friction?: number; /** Heavier per area (default 1). */ density?: number;
  /** Never moves. */ fixed?: boolean; /** Moves only where you place() it: platforms, paddles. */ moving?: boolean;
  /** Reports hits but doesn't push: pickups, goal zones. */ sensor?: boolean; /** Fast things that mustn't pass through walls. */ bullet?: boolean;
  /** Stays upright: players. */ noSpin?: boolean; angle?: number; spin?: number; vx?: number; vy?: number; drag?: number; spinDrag?: number;
  /** Gravity multiplier: 0 floats. */ gravity?: number; /** 1-14: things in the same group never hit each other. */ group?: number; tag?: string;
  /** The simple World: mass in kg (else density by size). */ mass?: number;
}
/** One body in a 2D Physics world, in game units (pixels, y down); angles in radians, clockwise on screen. */
export interface PhysicsThing {
  x: number; y: number; angle: number; vx: number; vy: number; spin: number;
  /** Smoothed between ticks (games with tick: 60): draw at these. */ readonly sx: number; readonly sy: number; readonly sangle: number;
  readonly speed: number; readonly fixed: boolean; readonly sleeping: boolean; readonly mass: number;
  bounce: number; friction: number; sensor: boolean; tag: string | undefined;
  readonly kind: 'circle' | 'box' | 'poly' | 'line' | 'tiles'; readonly dead: boolean;
  /** circle radius; box width and height; poly and line points. */ r?: number; w?: number; h?: number; points?: number[][]; loop?: boolean;
  /** [left, top, right, bottom] in game units. */ readonly bounds: [number, number, number, number];
  /** Moves it straight to (x, y), optionally turned to angle. */ place(x: number, y: number, angle?: number): this;
  /** An instant kick in game units per second: push(0, -400) is a jump. At (px, py) it also spins. */ push(ix: number, iy: number, px?: number, py?: number): this;
  /** A steady push for this frame (call it every update): thrusters, wind, magnets. Same units as gravity. */ force(fx: number, fy: number): this;
  /** Spins it up by amount radians a second. */ twist(amount: number): this;
  /** Is the point inside it? */ contains(px: number, py: number): boolean;
  /** The things it is touching now. */ touching(): PhysicsThing[];
  /** Standing on something (for "can jump")? */ onGround(gap?: number): boolean;
  remove(): void;
  /** A tiles() thing: remake it after changing tiles. */ rebuild?(): void;
  /** Rapier's own body and collider, for anything the kit leaves out. */ body: Loose; collider: Loose;
  [yours: string]: Loose;
}
/** A joint between two things (null = the world). */
export interface PhysicsJoint { readonly kind: string; readonly a: PhysicsThing | null; readonly b: PhysicsThing | null; readonly dead: boolean; joint: Loose; remove(): void;
  /** Hinges and wheels: the motor's speed (radians a second) and strength. */ motor?(speed: number, strength?: number): void }
/** A 2D world (Rapier): make it in make() or reset(), call step(dt) once an update. Everything in game units. */
export interface PhysicsWorld {
  /** Everything in it, walls too. */ readonly things: PhysicsThing[]; readonly joints: PhysicsJoint[];
  /** Game units per metre (default 30). */ readonly scale: number; gravity: { x: number; y: number }; readonly time: number;
  circle(x: number, y: number, r: number, o?: PhysicsShapeOptions): PhysicsThing;
  /** x, y is its centre. */ box(x: number, y: number, w: number, h: number, o?: PhysicsShapeOptions): PhysicsThing;
  /** A convex shape from points [[x, y], ...] relative to (x, y). */ poly(x: number, y: number, points: number[][], o?: PhysicsShapeOptions): PhysicsThing;
  /** A fixed line or ground through points [[x, y], ...] (game positions): hills, slopes, ramps. */ line(points: number[][], o?: PhysicsShapeOptions & { loop?: boolean }): PhysicsThing;
  /** Solid walls round a rectangle (tag 'wall'). */ walls(x: number, y: number, w: number, h: number, o?: PhysicsShapeOptions): PhysicsThing;
  remove(thing: PhysicsThing): void; clear(): void;
  /** Free the engine's memory (the app does it when the card leaves the feed). */ free(): void;
  /** Moves a box your code steers (a gs.movers Platformer or TopDown, a Car, any { x, y, w, h } or { x, y, r }) as far as the world lets it:
   *  stops at walls and slides along them, walks up steps and slopes, keeps to the ground going down, shoves loose things. */
  move(box: { x: number; y: number; w?: number; h?: number; r?: number; [k: string]: Loose }, dx: number, dy: number, o?: { step?: number | null; slope?: number; snap?: number | null; mass?: number; angle?: number | null; drop?: boolean }): TileHit & { hits: { thing: PhysicsThing; nx: number; ny: number; x: number; y: number }[] };
  /** Takes a box moved with move() out of the world. */ unmove(box: Loose): this;
  /** Makes a gs.tiles TileMap solid (walls, slopes, one-way ledges); call rebuild() on what it returns after changing tiles. */
  tiles(map: TileMap, o?: { friction?: number; bounce?: number; tag?: string }): PhysicsThing;
  /** The shapes near a box, for things that aren't bodies (points, particles) to stay out of with outOf(). */ near(x0: number, y0: number, x1: number, y1: number, pad?: number): Loose[];
  /** Keeps a point of radius r out of the shapes from near(): null if clear. */ outOf(x: number, y: number, r: number, shapes: Loose[]): { x: number; y: number; nx: number; ny: number; depth: number; thing: PhysicsThing } | null;
  /** A hinge (pin) at (x, y): doors, flippers, wheels, pendulums. min / max limit the swing. */ hinge(a: PhysicsThing | null, b: PhysicsThing | null, x: number, y: number, o?: { min?: number; max?: number; motor?: number; strength?: number }): PhysicsJoint;
  /** stiffness: bounces a second (2-6), damping 0..1, length: rest length (default as placed). */ spring(a: PhysicsThing | null, b: PhysicsThing | null, ax: number, ay: number, bx: number, by: number, o?: { stiffness?: number; damping?: number; length?: number }): PhysicsJoint;
  /** The two points can't get further apart than length. */ leash(a: PhysicsThing | null, b: PhysicsThing | null, ax: number, ay: number, bx: number, by: number, length?: number): PhysicsJoint;
  /** Glues b to a at (x, y). */ weld(a: PhysicsThing | null, b: PhysicsThing | null, x: number, y: number): PhysicsJoint;
  /** Along (dx, dy) through (x, y): lifts, pistons, sliding doors. */ slider(a: PhysicsThing | null, b: PhysicsThing | null, x: number, y: number, dx: number, dy: number, o?: { min?: number; max?: number; motor?: number; strength?: number }): PhysicsJoint;
  /** b spins on a hinge at (x, y) of a; later h.motor(speed). */ wheel(a: PhysicsThing | null, b: PhysicsThing | null, x: number, y: number, o?: { motor?: number; strength?: number }): PhysicsJoint;
  /** A rope of small links from a (null = the world) to b (undefined = loose). Cut it by removing one joint. */
  rope(a: PhysicsThing | null, x1: number, y1: number, b: PhysicsThing | null | undefined, x2: number, y2: number, o?: PhysicsShapeOptions & { links?: number; thick?: number }): { links: PhysicsThing[]; joints: PhysicsJoint[]; remove(): void };
  /** A floppy person of 10 hinged parts, hips at (x, y); size: head-to-toe height; face 1 right, -1 left. */
  ragdoll(x: number, y: number, o?: PhysicsShapeOptions & { size?: number; face?: number }): { parts: Record<'head' | 'chest' | 'armL' | 'foreL' | 'armR' | 'foreR' | 'legL' | 'shinL' | 'legR' | 'shinR', PhysicsThing>; list: PhysicsThing[]; joints: PhysicsJoint[]; push(vx: number, vy: number): void; remove(): void; draw(c: CanvasRenderingContext2D, colour?: string): void };
  /** Drag with a finger: grab in down() (null if nothing's there), move in move(), release in up(). */
  grab(x: number, y: number, o?: { strength?: number; filter?: (t: PhysicsThing) => boolean }): { thing: PhysicsThing; move(x: number, y: number): void; release(): void } | null;
  /** The thing at a point, or null. */ at(x: number, y: number, filter?: (t: PhysicsThing) => boolean): PhysicsThing | null;
  /** Every thing overlapping the box. */ inBox(x: number, y: number, w: number, h: number): PhysicsThing[];
  /** The first thing a ray hits, or null. */ ray(x1: number, y1: number, x2: number, y2: number, filter?: (t: PhysicsThing) => boolean): { thing: PhysicsThing | null; x: number; y: number; nx: number; ny: number; distance: number } | null;
  /** Throws everything near (x, y) outward. */ blast(x: number, y: number, radius: number, strength?: number): void;
  /** fn(a, b, speed, x, y) when two things start touching; speed: how fast they met where they touch (spin counted: a toppling post meets with its top); safe to remove things in it. */ onHit(fn: (a: PhysicsThing, b: PhysicsThing, speed: number, x: number, y: number) => void): this;
  /** What presses on t after the last step, one for each thing touching it: force (mass × game units a second²; a thing of mass m resting on t pushes about m × gravity), (nx, ny) the way it pushes t, (x, y) where. out: a list to fill again. */ contacts(t: PhysicsThing, out?: { thing: PhysicsThing; x: number; y: number; nx: number; ny: number; force: number }[]): { thing: PhysicsThing; x: number; y: number; nx: number; ny: number; force: number }[];
  /** How hard t is squeezed between what touches it (the part of their pushes that cancels out; contacts()' units): 0 resting on the ground, about m × gravity with a thing of mass m on top, from above or the sides, asleep or not. For crushing: squeeze(t) > t.mass * gravity * 3. */ squeeze(t: PhysicsThing): number;
  /** Moves the world on by dt seconds (once per update). */ step(dt: number): void;
  /** The canvas path of a thing's shape, ready for c.fill() or c.stroke(). */ path(c: CanvasRenderingContext2D, t: PhysicsThing): void;
  /** Outlines every thing and joint (from your game's debug(c)). */ debugDraw(c: CanvasRenderingContext2D, color?: string): void;
  toWorld(v: number): number; toGame(m: number): number;
  /** Rapier's own world and module. */ world: Loose; R: Loose;
}
/** gs.physics.World: a Physics with balls and upright boxes whose mass goes by their size. */
export interface PhysicsSimpleWorld extends Omit<PhysicsWorld, 'onHit' | 'near'> {
  /** The bodies in it (not its walls). */ readonly bodies: PhysicsThing[];
  /** fn(a, b, speed) when two bodies meet with some speed (b null for a wall). */ onHit(fn: (a: PhysicsThing, b: PhysicsThing | null, speed: number) => void): this;
  /** Bodies overlapping a circle; with four numbers or more, Physics' near(). */ near(x: number, y: number, r: number, ...rest: number[]): Loose[];
}

/** Rapier 2D (lazy: make it in make() or reset()). */
export interface PhysicsPart {
  /** gravity: downward pull in game units a second² (or { x, y }); scale: game units per metre (30); walls: [x, y, w, h] puts solid walls round it. */
  Physics: new (o?: { gravity?: number | { x: number; y: number }; scale?: number; walls?: number[] | null; link?: boolean }) => PhysicsWorld;
  /** What a Physics makes (for instanceof, not new). */
  Body: Function;
  /** The simple world: a Physics (the same engine, every method) with a few names of its own: balls and upright boxes whose mass goes by their size in game units, `bodies`, `near(x, y, r)`, `onHit((a, b, speed) => ...)` with b null for a wall. */
  World: new (o?: { gravity?: number | { x: number; y: number }; walls?: number[] | null; wallBounce?: number; wallFriction?: number; link?: boolean }) => PhysicsSimpleWorld;
  loadPhysics(): Promise<Loose>; physicsReady(): boolean;
}

/** Face and hand tracking (lazy). Positions are 0..1, mirrored like a selfie. In the phone apps it runs on the phone's AI chip
 *  (backend 'npu'), where the camera picture never reaches the game: pass `preview: true` if the game draws `picture`. */
export interface VisionPart {
  Face: new (o?: { preview?: boolean }) => { start(): void; stop(): void; update(): boolean; ready: boolean; found: boolean; backend?: string; picture: HTMLVideoElement | null; x: number; y: number; size: number; yaw: number; pitch: number; roll: number; mouth: number; smile: number; blink: boolean; winkLeft: boolean; winkRight: boolean; brows: number; [k: string]: Loose };
  /** Each hand in list: x, y, tipX, tipY, pinch, pinchX, pinchY, open, fist, point, side, points, and shape: the hand as 40 numbers for
   *  gs.brains.Examples (of: 'hand'), the same wherever the hand is, however near, and with either hand: signs of the game's or the player's own. */
  Hands: new (o?: { max?: number; preview?: boolean }) => { start(): void; stop(): void; update(): boolean; ready: boolean; found: boolean; backend?: string; picture: HTMLVideoElement | null; list: Loose[]; first: Loose | null };
  /** The whole body (stand back): joints by name, armsUp, leftUp, rightUp, lean, squat, jump, clap. Web view only. */
  Body: new (o?: { max?: number; preview?: boolean }) => { start(): void; stop(): void; update(): boolean; ready: boolean; found: boolean; picture: HTMLVideoElement | null; x: number; y: number;
    joints: Record<'nose' | 'leftShoulder' | 'rightShoulder' | 'leftElbow' | 'rightElbow' | 'leftHand' | 'rightHand' | 'leftHip' | 'rightHip' | 'leftKnee' | 'rightKnee' | 'leftFoot' | 'rightFoot', { x: number; y: number; seen: number }>;
    armsUp: boolean; leftUp: boolean; rightUp: boolean; lean: number; squat: number; jump: boolean; clap: boolean; people: Loose[]; points: Loose[];
    /** The pose as 26 numbers for gs.brains.Examples (of: 'pose'): poses of the game's or the player's own. Null with nobody there. */
    readonly shape: number[] | null };
  /** The player cut out of the camera picture: draw cut.picture (a canvas, see-through round the person). */
  CutOut: new (o?: { soft?: number; size?: number }) => { start(): void; stop(): void; update(): boolean; ready: boolean; found: boolean; amount: number; soft: number; picture: HTMLCanvasElement | null };
  /** Hand signs: thumbs-up, thumbs-down, victory, open-palm, fist, point-up, love. */
  Signs: new (o?: { max?: number; sure?: number }) => { start(): void; stop(): void; update(): boolean; ready: boolean; found: boolean; list: { sign: string; score: number; side: 'left' | 'right'; x: number; y: number }[]; sign: string; made: string | null; showing(name: string): boolean };
  /**
   * Spots everyday things with the back camera, 80 of them (Objects.names: 'cup', 'banana', 'book', 'dog', 'chair'...), a few times a
   * second: scavenger hunts and "show me a...". Positions are 0..1 of `picture`, the camera picture cut to `shape` (width / height).
   */
  Objects: {
    new (o?: { /** Names to look for (default: all 80). */ want?: string[]; /** How sure before a thing counts, 0..1 (.5). */ sure?: number; /** How many things at once (5). */ max?: number;
      /** Seconds between looks (.25). */ every?: number; /** Width / height the game draws the picture at (default: the camera's own). */ shape?: number; camera?: 'back' | 'front' }): VisionObjects;
    /** The 80 things it knows. */ readonly names: readonly string[];
  };
  /**
   * Reads barcodes and QR codes with the back camera: the same code gives the same `seed` on every phone, to make a creature, a level or
   * loot from anything in the house. The phone's own reader where it has one, ZXing elsewhere. Not lazy: make it any time.
   */
  Scanner: {
    new (o?: { /** Which kinds to read (default: all of Scanner.kinds). */ kinds?: VisionCodeKind[]; /** Seconds between looks (.15). */ every?: number;
      /** Width / height the game draws the picture at (default: the camera's own). */ shape?: number; camera?: 'back' | 'front'; /** How many codes at once (1). */ max?: number }): VisionScanner;
    readonly kinds: readonly VisionCodeKind[];
    /** The seed a text gives (the one a code with that text gives), 0 to 4,294,967,295: for a typed word in place of a code. */
    seed(text: string): number;
  };
  loadVision(): Promise<Loose>;
}
export type VisionCodeKind = 'qr' | 'ean-13' | 'ean-8' | 'upc-a' | 'upc-e' | 'code-128' | 'code-39' | 'code-93' | 'codabar' | 'itf' | 'data-matrix' | 'aztec' | 'pdf417';
/** Something Objects found: x, y is its middle, left, top its corner, all 0..1 of the picture. */
export interface VisionThing { name: string; sure: number; x: number; y: number; w: number; h: number; left: number; top: number }
/** A code Scanner read: its text, kind and seed; x, y is its middle, left, top its corner, corners its four corners, all 0..1 of the picture. */
export interface VisionCode { text: string; kind: VisionCodeKind; seed: number; x: number; y: number; w: number; h: number; left: number; top: number; corners: XY[] }
interface VisionLooker {
  /** Asks for the camera (call it from a tap). `failed` says why if it couldn't. */ start(): Promise<unknown>; stop(): void;
  /** Every update: true when a look has just come back. */ update(): boolean;
  ready: boolean; running: boolean; failed: unknown; found: boolean;
  /** The camera picture, already the shape asked for: c.drawImage(picture, 0, 0, W, H). null until the camera runs. */ readonly picture: HTMLCanvasElement | null;
}
export interface VisionObjects extends VisionLooker {
  /** What this look found, surest first. */ list: VisionThing[]; /** The surest (or null). */ top: VisionThing | null;
  /** True once for each time one comes into view. With no name: which thing just came into view (or null). */
  seen(name: string): boolean; seen(): string | null;
  /** How sure it is that one is in view now (0 when not). */ seeing(name: string): number;
  /** How many of them are in the picture now. */ count(name: string): number;
}
export interface VisionScanner extends VisionLooker {
  /** The code that has just been read, once for each time one comes into view (else null). */ scan(): VisionCode | null;
  /** The code in view now (or null). */ code: VisionCode | null; list: VisionCode[];
  /** 'phone' (the phone's own reader) or 'zxing'; null until started. */ backend: 'phone' | 'zxing' | null;
}

type LatLon = { lat: number; lon: number };
export interface GeoPart { distance(a: LatLon, b: LatLon): number; bearing(a: LatLon, b: LatLon): number; offset(p: LatLon, east: number, north: number): LatLon; toLocal(origin: LatLon, p: LatLon): XY; cellId(p: LatLon, metres?: number): string }

/** gs.real: real-world signals as game inputs. Worked out on the phone; no permission needed. */
export interface RealPart {
  /**
   * The sun where the player is. place: a { lat, lon } from api.location(); without one it is a guess from the
   * phone's clock and time zone (guess: true). when: a Date or a time in ms (default: now).
   */
  sun(place?: { lat: number; lon: number } | null, when?: Date | number): {
    /** Above the horizon. */ up: boolean;
    /** Degrees above the horizon (negative below it). */ height: number;
    /** Degrees clockwise from north, like gs.device.heading(). */ compass: number;
    /** 0 at night to 1 in full day, smooth through dawn and dusk. */ light: number;
    part: 'night' | 'dawn' | 'day' | 'dusk';
    /** Hours on the phone's clock (6.5 = half past six); null where the sun doesn't rise or set today. */ rise: number | null; set: number | null; noon: number | null;
    /** The hour for gs.sky's Sky so its sky matches the real one: 6 at sunrise, 12 at the sun's highest, 18 at sunset. */ hour: number;
    guess: boolean;
  };
  /** The moon where the player is (the phase is the same everywhere). */
  moon(place?: { lat: number; lon: number } | null, when?: Date | number): {
    /** 0 new, .25 first quarter, .5 full, .75 last quarter. */ phase: number;
    /** How much of its face is lit, 0 to 1. */ lit: number;
    waxing: boolean;
    name: 'new' | 'waxing crescent' | 'first quarter' | 'waxing gibbous' | 'full' | 'waning gibbous' | 'last quarter' | 'waning crescent';
    up: boolean; height: number; compass: number; guess: boolean;
  };
  /** The phone's battery: level 0 to 1 and charging (both null where the phone won't say), and whether power saving is on. */
  battery(): { level: number | null; charging: boolean | null; saver: boolean };
  /** Is the sound going to headphones (wired, USB or Bluetooth)? null when the phone won't say. */
  headphones(): boolean | null;
}

export interface Thing { dead?: boolean; tags?: Set<string>; x?: number; y?: number; r?: number; w?: number; h?: number; update?(dt: number, things: Loose): void; [k: string]: Loose }
/** Return a fresh value per call. The second argument registers cleanup for this instance. */
export type Recipe<Data, Value extends object> = (data: Data, onRelease: (cleanup: () => void) => () => void) => Value;
/** Local events. Subscriptions made in a recipe or scene entry follow that instance. */
export declare class Signals {
  on(name: string, fn: (...args: Loose[]) => void): () => void;
  emit(name: string, ...args: Loose[]): void;
  clear(name?: string): void;
}
/** A place that moves with its parent: x, y, angle, scale are relative; wx, wy, wangle, wscale are in game units after update(). */
export declare class Node {
  constructor(o?: { x?: number; y?: number; angle?: number; scale?: number; r?: number; w?: number; h?: number; [k: string]: Loose });
  x: number; y: number; angle: number; scale: number; visible: boolean; r?: number; w?: number; h?: number;
  readonly wx: number; readonly wy: number; readonly wangle: number; readonly wscale: number;
  parent: Node | null; children: Node[];
  /** A factory may return node options or a new Node. Removing the child ends its subscriptions. */
  spawn<Data, T extends object>(make: Recipe<Data, T>, data?: Data): Node & T;
  add<T extends Node>(child: T): T; remove<T extends Node>(child: T): T; attach(parent: Node | null): this; update(): this;
  toWorld(x: number, y: number): XY; toLocal(x: number, y: number): XY; hit(x: number, y: number): boolean; pick(x: number, y: number): Node | null;
  each(fn: (n: Node) => void): this; draw(c: Ctx, fn: (c: Ctx, n: Node) => void): this;
  [k: string]: Loose;
}
export interface ThingsPart {
  Node: typeof Node;
  Signals: typeof Signals;
  /** A recipe for a thing whose life counts down and ends on update(). */
  timed(seconds?: number): <T extends object>(data: T) => T & { life: number; update(dt: number, things: Loose): void };
  Things: new (o?: { plane?: 'xy' | 'xz'; cell?: number }) => {
    /** All objects, including killed objects until sweep() or update(). */
    readonly list: readonly Thing[];
    add<T extends object>(obj: T, ...tags: string[]): T & Thing;
    spawn<Data, T extends object>(make: Recipe<Data, T>, data?: Data, ...tags: string[]): T & Thing;
    reuse<T extends object>(tag: string, make?: () => T, init?: (obj: T) => void): T & Thing;
    kill<T>(obj: T): T;
    tag<T>(obj: T, tag: string): T; untag<T>(obj: T, tag: string): T; is(obj: Loose, tag: string): boolean;
    all(tag?: string): Thing[]; count(tag?: string): number; first(tag: string): Thing | null; each(tag: string, fn: (t: Thing) => void): void;
    touch(a: Thing, b: Thing, pad?: number): boolean;
    hit(obj: Thing, tag: string, pad?: number): Thing | null;
    hitsOf(obj: Thing, tag: string, pad?: number): Thing[];
    hits(tagA: string, tagB: string, fn: (a: Thing, b: Thing) => void, pad?: number): void;
    near(x: number, y: number, radius: number, tag?: string): Thing[];
    nearest(x: number, y: number, tag?: string, ok?: (t: Thing) => boolean): Thing | null;
    cull(x0: number, y0: number, x1: number, y1: number, margin?: number, tag?: string): void;
    update(dt: number): void; sweep(): void; clear(): void;
  };
}

export interface Scene { enter?(scenes: Loose, data?: Loose): void; update?(dt: number, scenes: Loose): void; draw?(c: Ctx, scenes: Loose): void; [input: string]: Loose }
export interface RoundsPart {
  Scenes: new (scenes: Record<string, Scene | Recipe<Loose, Scene>>, start: string, o?: { fade?: number }) => { name: string; readonly scene: Scene; is(...names: string[]): boolean; go(name: string, o?: { fade?: number; data?: Loose }): Loose; after(sec: number, name: string, o?: Loose): Loose; clear(): void; readonly changing: boolean; readonly progress: number; readonly cover: number; update(dt: number): Loose; draw(c: Ctx, ...rest: Loose[]): Loose; input(kind: string, ...args: Loose[]): Loose };
  /** Waits for the first touch or key before the round starts: `if (!ready.update(dt)) return;` in update, `if (ready.go()) return;` in down. */
  Ready: new (o?: { eat?: boolean; text?: string }) => { waiting: boolean; readonly playing: boolean; t: number; since: number; eat: boolean; text: string; reset(): Loose; update(dt: number): boolean; go(): boolean; draw(c: Ctx, W: number, H: number, o?: { text?: string; x?: number; y?: number; color?: string; size?: number; font?: string; pixel?: boolean; shadow?: string | null }): Loose };
  Levels: new <T>(list: T[], o?: { loop?: boolean; start?: number }) => { readonly now: T; readonly number: number; readonly last: boolean; index: number; next(): Loose; restart(): Loose };
}

export interface PacingPart {
  ramp(t: number, from: number, to: number, seconds: number, ease?: (k: number) => number): number;
  Spawner: new (o?: { every?: number; fastest?: number; over?: number; jitter?: number; first?: number; max?: number; rnd?: () => number }) => { readonly gap: number; count: number; pause(sec: number): Loose; burst(n: number, gap?: number): Loose; update(dt: number, spawn: (i: number) => void): Loose; reset(): Loose };
  Waves: new (waves: Loose[], o?: { breather?: number; loop?: boolean; first?: number }) => { readonly wave: Loose; readonly number: number; readonly left: number; state: string; update(dt: number, spawn: (wave: Loose) => void, alive?: number): Loose; onStart?: Loose; [k: string]: Loose };
  Director: new (o?: { over?: number; start?: number; max?: number; ease?: number; calmFor?: number; /** A gs.brains.Dial (or 0..1): it climbs sooner for a player who usually wins, later and not all the way for one who usually loses. */ dial?: Skill | null }) => { readonly level: number; readonly calm: boolean; hurt(amount?: number): Loose; scored(amount?: number): Loose; update(dt: number): Loose; pick(easy: number, hard: number): number };
}

export interface AimResult { target: Loose | null; on: boolean; lock: number; fire: boolean; angle?: number; dir?: Loose }
export interface AimPart {
  AimAssist: new (o?: { cone?: number; range?: number; pull?: number; slow?: number; autoFire?: number; stickTime?: number; strength?: number }) => {
    strength: number; target: Loose | null; on: boolean;
    turn(amount: number): number;
    update(dt: number, gun: XY | XYZ, aim: number | XYZ, targets: Loose[], o?: { sees?: (...xy: number[]) => boolean; lead?: number }): AimResult;
    reset(): Loose;
  };
}

export type Mood = 'calm' | 'suspicious' | 'alert' | 'searching';
export interface SensesPart {
  Senses: (new (o?: { range?: number; fov?: number; near?: number; hearing?: number; spotTime?: number; memory?: number; searchTime?: number; calmDown?: number; link?: boolean }) => {
    mood: Mood; awareness: number; seen: boolean; lastSeen: XY | null; lookAt: XY | null; heard: XY | null; onMood?: (mood: Mood, prev: Mood) => void;
    inCone(me: XY & { facing?: number }, x: number, y: number): boolean;
    alert(x: number, y: number): Loose; suspect(x: number, y: number, amount?: number): Loose;
    /** sees: what blocks sight; noises: a Noises. Left out: the NavGrid (else the TileMap) and the Noises the game made, in the same units as the guard and the player; false: none. */
    update(dt: number, me: XY & { facing?: number }, target: (XY & { hidden?: boolean }) | null, o?: { sees?: ((x1: number, y1: number, x2: number, y2: number) => boolean) | false; noises?: Loose | false; light?: number }): Loose;
  }) & { alertAll(guards: Loose[], x: number, y: number, radius: number, from?: Loose): void };
  Noises: new (o?: { link?: boolean }) => { list: { x: number; y: number; loud: number; age: number }[]; make(x: number, y: number, loud?: number): Loose; update(dt: number): Loose; clear(): Loose };
}

/** The player's Reduce motion setting (read only). The kits already apply it. */
export interface PuzzleSolver {
  cell(id: string | number, values: Loose[]): this;
  allDiff(ids: (string | number)[]): this;
  sum(ids: (string | number)[], total: number): this;
  rule(ids: (string | number)[], ok: (values: Loose[]) => boolean): this;
  solve(o?: { known?: Record<string, Loose> | null; limit?: number; rng?: number | string | (() => number) | null }): { solution: Record<string, Loose> | null; count: number };
  unique(known?: Record<string, Loose>): boolean;
  grade(known?: Record<string, Loose>): { level: 'easy' | 'medium' | 'hard' | 'expert' | 'none'; guesses: number; open: number };
  carve(solution: Record<string, Loose>, o?: { rng?: number | string | (() => number); grade?: 'easy' | 'medium' | 'hard' | 'expert'; keep?: number }): Record<string, Loose>;
  hint(clues: Record<string, Loose>, moves?: Record<string, Loose>): { id: string | number | null; value: Loose; why: 'only' | 'last' | 'sum' | 'rule' | 'guess' | 'wrong'; wrong: (string | number)[] } | null;
}
export interface SearchGame<S, M> { moves(s: S): M[]; play(s: S, m: M): S; turn(s: S): Loose; score?(s: S, player: Loose): number; over?(s: S): boolean; winner?(s: S): Loose }
export interface SolvePart {
  Puzzle: new () => PuzzleSolver;
  Search: new <S = Loose, M = Loose>(game: SearchGame<S, M>) => {
    best(s: S, o?: { time?: number; depth?: number; skill?: Skill; rng?: number | string | (() => number); mode?: 'minimax' | 'mcts' }): M | null;
    rank(s: S, o?: { time?: number; depth?: number; mode?: 'minimax' | 'mcts'; rng?: number }): { move: M; value: number; visits?: number }[];
    /** best(), a few milliseconds at a time: call job.step(ms) each frame until it returns true, then play job.move. time is the total thinking time. */
    think(s: S, o?: { time?: number; depth?: number; skill?: Skill; rng?: number | string | (() => number); mode?: 'minimax' | 'mcts' }): SearchJob<M>;
    readonly nodes: number;
  };
}
export interface SearchJob<M = Loose> { done: boolean; move: M | null; ranked: { move: M; value: number; visits?: number }[]; spent: number; step(ms?: number): boolean }

// ---------- board games (gs.tabletop, docs/board-games.md) ----------
/** A point on the board in board units: x to the player's right, z towards the player, y up from the board's top. */
export interface BoardPoint { x?: number; y?: number; z?: number }
export type TableEase = 'linear' | 'in' | 'out' | 'inOut' | 'back' | 'bounce' | ((k: number) => number);
export type RoomName = 'study' | 'parlour' | 'tavern' | 'attic' | 'hall' | 'sunroom';
/** The room round the table in 3D: a ROOMS name to start from (like) and any of its fields changed. */
export interface RoomLook {
  like?: RoomName; bg?: string; wall?: string; floor?: [string, Record<string, Loose>]; rug?: string | null; wood?: string; felt?: string | null;
  lamp?: string; power?: number; sky?: string; ground?: string; amb?: number; env?: number;
  grade?: { saturation?: number; contrast?: number; shadows?: string; highlights?: string } | null;
}
export interface TableOptions {
  /** Optionally scale and translate table labels. Table.hud appends its built-in chips to this HUD. */
  hud?: Hud | null;
  /** How wide the playing area is, in board units (10). */
  span?: number;
  /** Its real width in metres (.5): the room's proportions, and tabletop size in AR. */
  real?: number;
  /** How far the board's underside is below y = 0 (.3, a slab's thickness). */
  base?: number;
  room?: RoomName | RoomLook;
  table?: 'round' | 'square' | false;
  /** The camera's home, in degrees: pitch (56) down at the board, yaw round it, zoom (1; under 1 is closer). */
  pitch?: number; yaw?: number; zoom?: number;
  /** The board point the camera aims at: [x, y, z]. */
  look?: [number, number, number];
  minPitch?: number; maxPitch?: number;
  /** false leaves the AR chip out. */
  ar?: boolean;
  /** Metres wide on the floor in AR (.9). */
  arSize?: number;
  /** The area the camera fits on screen, [w, d] in board units, when it isn't span x span. */
  frame?: [number, number];
  /** Depth of field (a miniature look; best phones only). */
  blur?: boolean;
}
export interface TableChip { id: string; label: string; on?: boolean }
/** A tap from Table.up(): where it was, and chip when it was on one of the game's own chips. */
export interface TableTap { x: number; y: number; chip?: string }
export interface TableParticles {
  emit(e: { x?: number; y?: number; z?: number; vx?: number; vy?: number; vz?: number; life?: number; size?: number; grow?: number; col?: Loose; a?: number; drag?: number; grav?: number; floor?: number; [more: string]: Loose }): void;
  update(dt: number): void; clear(): void;
}
/** Real dice thrown on the board (Table.dice). */
export interface DiceSet {
  /** The numbers showing now. */
  readonly values: number[];
  meshes: Loose[]; rolling: boolean;
  show(on?: boolean): DiceSet;
  /** Throws the dice (all but keep's indexes); resolves the numbers once they settle. */
  roll(o?: { keep?: number[]; from?: BoardPoint | null; push?: BoardPoint | null }): Promise<number[]>;
  /** Stands die i at a board point with its number kept. */
  park(i: number, at: { x: number; z: number }): DiceSet;
  rest(): void;
}
export interface TableT {
  /** Add the board and pieces here, in board units: the board's top is y = 0, the player sits at +z. */
  board: Loose;
  anchor: Loose; room: Loose; lamp: Loose;
  span: number; real: number; base: number;
  /** Seconds of game time on the table's clock. */
  t: number;
  mode: '3d' | 'ar'; W: number; H: number;
  /** The view on screen now: a gs.hd HDView (3D) or a gs.ar ARView (AR). */
  readonly v: Loose;
  /** The 3D room's view (always there) and AR's (null until AR is first tapped). */
  v3: Loose; va: Loose | null;
  /** True while AR's own screens are up: hide your HUD. */
  readonly hidden: boolean;
  /** True while a run() turn is still playing out. */
  readonly busy: boolean;
  /** True on a tall screen (a phone held upright), false on a wide one (an unfolded phone). */
  readonly tall: boolean;
  onTier(fn: (tier: Loose) => void): TableT;
  /** From the game's reset(): drops moves still playing and puts the camera home. */
  reset(): TableT;
  /** Stops the camera (before api.over() in AR). */
  stop(): TableT;
  /** First in update(dt). False while the game should wait (AR is finding the floor). */
  update(dt: number): boolean;
  tween(dur: number, fn: ((k: number, raw: number) => void) | null, o?: { ease?: TableEase; delay?: number }): Promise<void>;
  wait(s: number): Promise<void>;
  /** A promise from elsewhere, dropped if the round is reset meanwhile. */
  until<V>(p: Promise<V> | V): Promise<V>;
  /** Plays a turn written as an async function; busy is true while it runs. */
  run(fn: () => unknown): void;
  /** A gs.solve.Search opponent's move, thought about a little each frame. wait: seconds it takes at least (.5); slice: milliseconds a frame (left out: thinkSlice(), a share of the frame by phone class). */
  think<S = Loose, M = Loose>(search: Loose, state: S, o?: { time?: number; depth?: number; skill?: Skill; mode?: 'minimax' | 'mcts'; rng?: number | string | (() => number); wait?: number; slice?: number }): Promise<M | null>;
  hop(obj: Loose, to: BoardPoint, o?: { h?: number; time?: number; sound?: boolean; spin?: number; ease?: TableEase }): Promise<void>;
  slide(obj: Loose, to: BoardPoint, o?: { time?: number; ease?: TableEase; sound?: boolean }): Promise<void>;
  drop(obj: Loose, o?: { from?: number; time?: number; sound?: boolean }): Promise<void>;
  pop(obj: Loose, o?: { by?: number; time?: number }): Promise<void>;
  shake(amount?: number): TableT;
  /** Breaks a piece into rubble that tumbles and fades. */
  crumble(mesh: Loose, o?: { pieces?: number; push?: number; from?: { x: number; z: number } | null; life?: number }): Promise<void>;
  /** A burst of dust (or, with glow, sparks) at a board point. */
  puff(p: BoardPoint, o?: { col?: string; n?: number; speed?: number; size?: number; life?: number; up?: number; grav?: number; glow?: boolean }): TableT;
  lookAt(p: BoardPoint, o?: { zoom?: number | null; yaw?: number | null; pitch?: number | null }): TableT;
  lookHome(h?: { yaw?: number; pitch?: number; zoom?: number; look?: [number, number, number] } | null): TableT;
  /** The area the camera keeps on screen, in board units. */
  frame(w: number, d: number): TableT;
  setMode(mode: '3d' | 'ar'): TableT;
  onMode(fn: (mode: '3d' | 'ar') => void): TableT;
  draw(c: CanvasRenderingContext2D, W: number, H: number): void;
  /** The kit's chips (AR / 3D, View, Move) and messages, last in draw(); extra: your own chips. */
  hud(c: CanvasRenderingContext2D, W: number, H: number, extra?: TableChip[]): void;
  say(text: string, secs?: number): TableT;
  /** The players along the top; returns the y just below. */
  strip(c: CanvasRenderingContext2D, W: number, list: { name: string; col?: string; score?: number | string | null; note?: string }[], turn?: number, o?: { y?: number | null }): number;
  status(c: CanvasRenderingContext2D, W: number, y: number, text: string, col?: string): number;
  /** Pass the game's touches through these. down: true when the kit used the touch. */
  down(x: number, y: number, id?: number): boolean;
  /** The game is dragging something itself with this touch: the kit won't turn the view with it. */
  claim(id?: number): TableT;
  /** Drop an interrupted gesture without a tap or chip action. */
  cancel(id?: number): void;
  move(x: number, y: number, pressed?: boolean, id?: number): boolean;
  /** A tap ({ x, y }, with chip for one of your own chips), or null for a drag, a pinch or one of the kit's chips. */
  up(x: number, y: number, id?: number): TableTap | null;
  ray(x: number, y: number): Loose;
  /** Where a screen point meets the board's plane (at height h), in board units. */
  pick(x: number, y: number, h?: number): { x: number; y: number; z: number } | null;
  /** The one of objects under a screen point, nearest first. */
  over(x: number, y: number, objects: Loose[]): Loose | null;
  /** Screen [x, y, z] of a board point (z under 1 is in front of the camera). */
  toScreen(p: BoardPoint): [number, number, number];
  /** Index of the board point nearest a screen point within maxPx (34), or -1. */
  nearest(x: number, y: number, points: (BoardPoint | null)[], maxPx?: number): number;
  particles(o?: Loose): TableParticles;
  /** n real dice tumbling in gs.physics3d inside an unseen tray. Make them in setup. */
  dice(n?: number, o?: { size?: number; body?: string; pips?: string; tray?: { x: number; z: number; w: number; d: number } | null; gravity?: number; bounce?: number }): DiceSet;
}
export interface ChessMove { from: string; to: string; piece: string; color: 'w' | 'b'; captured: string | null; promotion: string | null; castle: 'k' | 'q' | null; enPassant: boolean; san: string }
export interface ChessT {
  readonly turn: 'w' | 'b'; readonly fen: string; readonly check: boolean; readonly mate: boolean; readonly stalemate: boolean; readonly draw: boolean; readonly over: boolean;
  readonly count: number;
  /** How the position stands for white, in pawns. */
  readonly balance: number;
  at(square: string): { type: string; color: 'w' | 'b' } | null;
  pieces(): { square: string; type: string; color: 'w' | 'b' }[];
  moves(square?: string | null): ChessMove[];
  move(m: { from: string; to: string; promotion?: string | null }): ChessMove | null;
  undo(): ChessMove | null;
  /** The computer's move for the side to move, thought about in a worker. level 1..5. */
  think(o?: { level?: number; time?: number | null; /** 0..1 instead of a level: a number, or a gs.brains.Dial. */ skill?: Skill }): Promise<{ from: string; to: string; promotion?: string | null } | null>;
}
/** Colour or a three.js material, and the options gs.hd.pbr takes (rough, metal, clear, glow, transparent, opacity...). */
export type PieceLook = string | Loose;
export interface TabletopPart {
  /** One board, played in a 3D room or in AR: the table, camera, picking, moves, dice. */
  Table: new (api: GameApi, o?: TableOptions) => TableT;
  /** The milliseconds a frame Table.think() thinks for when no slice is given: a share of the frame by phone class (top .24, mid .2, low .15), 0.8 to 4. */
  thinkSlice(cls?: 'top' | 'mid' | 'low', hz?: number): number;
  ROOMS: Record<RoomName, RoomLook>;
  /** Table sounds, each with a volume 0..1. */
  sounds: Record<'clack' | 'tick' | 'clink' | 'rattle' | 'slide' | 'thud' | 'flip' | 'chime' | 'gong', (v?: number) => void>;
  /** A board: a slab with a top painted in code and a wooden rim, its top at y = 0. */
  slab(o?: { w?: number; d?: number; thick?: number; rim?: number; wood?: string; px?: number; paint?: ((g: Loose, size: number) => void) | null; rough?: number; strength?: number }): Loose;
  /** A flat picture lying on the board; mesh.userData.redraw(fn) paints it again. */
  decal(w: number, d: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, o?: { px?: number; lift?: number; rough?: number; glow?: number }): Loose;
  /** Polished wood with a straight grain, made in code (a material). */
  wood(colour?: string, o?: { repeat?: [number, number]; clear?: number }): Loose;
  die(size?: number, o?: { body?: string; pips?: string; rough?: number }): Loose;
  pawn(col?: PieceLook, o?: { r?: number; h?: number; [pbr: string]: Loose }): Loose;
  disc(col?: PieceLook, o?: { r?: number; h?: number; [pbr: string]: Loose }): Loose;
  stone(col?: PieceLook, o?: { r?: number; [pbr: string]: Loose }): Loose;
  ring(col?: string, o?: { r?: number; w?: number; glow?: number }): Loose;
  dot(col?: string, o?: { r?: number; glow?: number }): Loose;
  /** A pair of glowing eyes to add to a piece. */
  eyes(col?: PieceLook, o?: { y?: number; z?: number; gap?: number; r?: number; glow?: number }): Loose;
  chessman(kind: 'p' | 'r' | 'n' | 'b' | 'q' | 'k', col?: PieceLook, o?: Record<string, Loose>): Loose;
  /** Joins the meshes in a group that share a material into one mesh each. */
  fuse(group: Loose): Loose;
  COLOURS: { readonly players: readonly string[]; readonly light: string; readonly dark: string };
  shade(col: string, k: number): string;
  EASE: Record<'linear' | 'in' | 'out' | 'inOut' | 'back' | 'bounce', (k: number) => number>;
  /** Chess rules (chess.js) and a computer opponent; make it in make() or reset(). */
  Chess: (new (fen?: string | null) => ChessT) & { LEVELS: readonly { name: string; depth: number; time: number }[] };
  loadChess(): Promise<Loose>;
}
export interface VoxelWorld {
  readonly w: number; readonly h: number; readonly d: number; readonly scale: number; group: Loose; readonly meshing: number;
  block(name: string, color: string, o?: { see?: boolean }): number; id(b: string | number): number;
  get(x: number, y: number, z: number): number; solid(x: number, y: number, z: number): boolean; set(x: number, y: number, z: number, b: string | number): boolean;
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, b: string | number): this;
  sphere(cx: number, cy: number, cz: number, r: number, b?: string | number): { changed: number; gone: Record<number, number> };
  top(x: number, z: number): number;
  generate(o?: { seed?: string | number; kind?: 'hills' | 'flat' | 'island' | 'caves'; ground?: number; hills?: number; water?: number; trees?: number; caves?: boolean }): this;
  tree(x: number, y: number, z: number, height?: number): this;
  update(limit?: number): number; build(): this;
  ray(from: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, far?: number, o?: { solidOnly?: boolean }): { x: number; y: number; z: number; id: number; nx: number; ny: number; nz: number; dist: number } | null;
  move(box: { x: number; y: number; z: number; w?: number; h?: number; d?: number }, dx: number, dy: number, dz: number, o?: { step?: number }): { x: boolean; y: boolean; z: boolean; ground: boolean; inWater: boolean };
  pack(): string; unpack(text: string): this; dispose(): void;
  /** The blocks solid in a gs.physics3d World3D (a chunk's ground made again when it changes; water and glass stay open); null takes them out. */
  physics(world: Loose | null): this;
}
export interface VoxelsPart {
  Voxels: new (o?: { size?: [number, number, number]; chunk?: number; scale?: number; shadows?: boolean; worker?: boolean; rough?: number }) => VoxelWorld;
  BLOCKS: Readonly<Record<'air' | 'grass' | 'dirt' | 'stone' | 'sand' | 'water' | 'wood' | 'leaves' | 'snow' | 'brick' | 'glass' | 'lava' | 'gold' | 'coal' | 'plank' | 'ice', number>>;
}
/** A solid thing in a liquid (fluid.ball, fluid.box, fluid.tube). */
export interface FluidSolid {
  x: number; y: number; z: number;
  /** Puts it somewhere (and turns it: a three.js Quaternion). Call it each frame for a thing that moves: the liquid feels how fast it goes. */
  set(x: number, y: number, z: number, turn?: Loose): this;
  /** A box round the room inside a hollow solid, [x0, y0, z0, x1, y1, z1], for fluid.amount() (right while it stands upright). */
  inside(): [number, number, number, number, number, number];
  /** Fills a hollow solid's room with liquid at rest, up to this much of its height (0..1). Returns how much went in. */
  fill(part?: number): number;
  remove(): void;
}
export interface FluidSolidOpts { x?: number; y?: number; z?: number; turn?: Loose; hollow?: number; open?: boolean; follow?: Loose }
/** A tap (fluid.pour): change any of these while it runs. */
export interface FluidTap { x: number; y: number; z: number; dir: [number, number, number]; rate: number; speed: number; spread: number; r: number | null; on: boolean; remove(): void }
export interface FluidDrain { x: number; y: number; z: number; r: number; readonly amount: number; remove(): void }
/** Liquids, and grains that pile and keep their shape (sand), pack and keep prints (snow) or ooze and settle (mud). */
export type FluidKind = 'water' | 'lava' | 'slime' | 'honey' | 'sand' | 'snow' | 'mud';
export interface FluidT {
  /** 'gpu' when the fluid runs on the graphics chip (WebGPU), else 'cpu' (fewer, bigger drops). */
  readonly backend: 'gpu' | 'cpu';
  /** Drops in the fluid now, and the most it can have. */
  readonly count: number; readonly max: number;
  /** How much liquid one drop is (units cubed), and how wide a drop is. */
  readonly drop: number; readonly dropSize: number;
  /** How much more liquid fits; full: none (taps stop until some drains away). */
  readonly room: number; readonly full: boolean;
  /** Units a second squared. Change it any time (tilt the world). */
  gravity: { x: number; y: number; z: number };
  /** A tap: a stream from x, y, z going dir (down if you don't say) at speed (units a second), rate units cubed a second. */
  pour(o?: { x?: number; y?: number; z?: number; dir?: [number, number, number]; rate?: number; speed?: number; spread?: number; r?: number | null; on?: boolean }): FluidTap;
  /** A burst of liquid at a place. Returns how much went in. */
  splash(x: number, y: number, z: number, o?: { amount?: number; speed?: number; up?: number }): number;
  /** Liquid at rest in a block (any side you leave out is the box's own). Returns how much went in. */
  fill(block?: { x0?: number; y0?: number; z0?: number; x1?: number; y1?: number; z1?: number }): number;
  /** Takes all the liquid away (taps, solids and drains stay). */
  clear(): this;
  /** A solid ball. hollow: a wall this thick with room inside (open: a bowl; open: false: a sealed globe). */
  ball(o?: FluidSolidOpts & { r?: number }): FluidSolid;
  /** A solid box. hollow: a tank with walls this thick, open at the top (open: false: sealed). */
  box(o?: FluidSolidOpts & { w?: number; h?: number; d?: number }): FluidSolid;
  /** A solid post standing on its end. hollow: a cup with walls this thick, open at the top. */
  tube(o?: FluidSolidOpts & { r?: number; h?: number }): FluidSolid;
  /** The ground under the liquid: (x, z) => y. Call it again when the ground changes; null takes it away. */
  ground(fn: ((x: number, z: number) => number) | null): this;
  /** A drain: drops that reach it go, and its amount counts them. */
  drain(o?: { x?: number; y?: number; z?: number; r?: number }): FluidDrain;
  /** A blast: liquid within radius is thrown outwards at up to strength (units a second), and upwards at up. */
  push(x: number, y: number, z: number, o?: { radius?: number; strength?: number; up?: number }): this;
  update(dt: number): this;
  /** How much liquid there is (units cubed), in the whole fluid or in a box [x0, y0, z0, x1, y1, z1]. */
  amount(box?: readonly number[] | null): number;
  /** The height of the liquid's top at x, z, or null where it's dry. */
  level(x: number, z: number): number | null;
  /** How wet a place is: 0 dry .. 1 under the liquid. */
  wet(x: number, y: number, z: number): number;
  dispose(): void;
}
export interface FluidPart {
  /** A liquid in a box of your world: make it once with the scene, and clear() it each round. */
  Fluid: (new (view: Loose, o?: {
    box?: [number, number, number, number, number, number]; volume?: number; open?: boolean; kind?: FluidKind; colour?: string; foam?: string | false;
    thick?: number; rough?: number; glow?: number; gravity?: number | { x?: number; y?: number; z?: number }; drops?: number; size?: number; shadows?: boolean; gpu?: boolean; seed?: number; /** false: it keeps to itself (it finds nothing else the game made, and is not found). */ link?: boolean;
  }) => FluidT) & {
    /** The most drops this phone runs well (on the graphics chip where it can). */
    max(): number;
  };
  KINDS: Readonly<Record<FluidKind, { colour: string; foam: string; thick: number; rough: number; glow: number }>>;
}
/** A solid thing in the gas (gas.ball, gas.box, gas.tube). */
export interface GasSolid {
  x: number; y: number; z: number;
  /** Puts it somewhere (and turns it: a three.js Quaternion). Call it each frame for a thing that moves: the gas feels how fast it goes. */
  set(x: number, y: number, z: number, turn?: Loose): this;
  remove(): void;
}
export interface GasSolidOpts { x?: number; y?: number; z?: number; turn?: Loose; follow?: Loose }
/** A fire that keeps burning (gas.fire): change any of these while it burns. dir and speed: a blown fire (a torch, a jet). */
export interface GasFire { x: number; y: number; z: number; size: number; power: number; dir: [number, number, number]; speed: number | null; tint: number; on: boolean; remove(): void }
/** Smoke that keeps coming (gas.smoke): change any of these any time. heat 0..1: 0 hangs where it is, 1 climbs fast. */
export interface GasSmoke { x: number; y: number; z: number; size: number; rate: number; heat: number; dir: [number, number, number]; speed: number; tint: number; on: boolean; remove(): void }
/** A fan (gas.fan): the gas in a ball `size` wide is pushed along dir at speed. */
export interface GasFan { x: number; y: number; z: number; size: number; dir: [number, number, number]; speed: number; on: boolean; remove(): void }
export type GasKind = 'smoke' | 'fire' | 'steam' | 'dust' | 'toxic' | 'magic';
/** A kind of gas's numbers and colours (gs.gas.KINDS); any of them can be given to new Gas() as your own. */
export interface GasLook {
  /** The smoke's colour, and a second one a source's `tint` (0..1) blends towards. */
  colour?: string; colour2?: string;
  /** Three colours, from a flame's cool edge to its core. */
  flame?: [string, string, string];
  /** How hard heat rises, and how hard the smoke itself sinks (units a second squared). */
  lift?: number; weight?: number;
  /** The share of smoke lost a second, and of heat. */
  fade?: number; cool?: number;
  /** How much a unit of smoke hides in a unit of length. */
  thick?: number;
  /** Smoke made by burnt fuel; the share of fuel burnt a second (less: taller flames); how lively the swirls are (0..1); how bright flame is. */
  soot?: number; burn?: number; curl?: number; glow?: number;
}
export interface GasT {
  /** 'gpu' when the gas runs on the graphics chip (WebGPU) and is drawn as a lit volume, else 'cpu' (far fewer cells, drawn as soft puffs). */
  readonly backend: 'gpu' | 'cpu';
  /** How many cells the gas has, and how wide one is (world units). */
  readonly cells: number; readonly cell: number;
  /** The wind, in units a second. Change it any time. */
  wind: { x: number; y: number; z: number };
  /** The kind's numbers (see GasLook). Change them any time. */
  lift: number; weight: number; fade: number; cool: number; soot: number; burn: number; curl: number;
  /** false: nothing is drawn (ask it questions and draw your own). */
  draws: boolean;
  /** The light that follows the fire (with lamp: true): a three.js PointLight. */
  readonly lamp?: Loose;
  /** A fire that keeps burning at x, y, z: size (how wide its base is), power (how fierce). Returns it: change it any time. */
  fire(o?: Partial<Omit<GasFire, 'remove'>>): GasFire;
  /** Smoke that keeps coming from x, y, z. Returns it: change it any time. */
  smoke(o?: Partial<Omit<GasSmoke, 'remove'>>): GasSmoke;
  /** A fan (or someone blowing). Returns it: change it any time. */
  fan(o?: Partial<Omit<GasFan, 'remove'>>): GasFan;
  /** An explosion `size` units wide: fire (how much of it burns; 0: none), smoke, force (how hard it blasts the gas outwards), tint. */
  burst(x: number, y: number, z: number, o?: { size?: number; fire?: number; smoke?: number; force?: number; tint?: number }): this;
  /** A cloud of smoke all at once (dust kicked up, a smoke bomb): heat 0..1 (0: it hangs). */
  puff(x: number, y: number, z: number, o?: { size?: number; amount?: number; heat?: number; tint?: number }): this;
  /** Takes all the smoke, heat and movement away (fires, smoke makers and solids stay). */
  clear(): this;
  /** A solid ball the gas goes round. follow: a three.js object it keeps to. */
  ball(o?: GasSolidOpts & { r?: number }): GasSolid;
  /** A solid box. */
  box(o?: GasSolidOpts & { w?: number; h?: number; d?: number }): GasSolid;
  /** A solid post standing on its end. */
  tube(o?: GasSolidOpts & { r?: number; h?: number }): GasSolid;
  /** The ground under the gas: (x, z) => y. Call it again when the ground changes; null takes it away. */
  ground(fn: ((x: number, z: number) => number) | null): this;
  /** The still parts of your world: (x, y, z) => true where it is solid (walls, a doorway's frame, a chimney). Call it again when the world changes. */
  solid(fn: ((x: number, y: number, z: number) => boolean) | null): this;
  update(dt: number): this;
  /** How thick the smoke is at a place: 0 clear air, about 1 thick smoke. */
  smokeAt(x: number, y: number, z: number): number;
  /** How hot the gas is at a place: 0 cool, up to .4 warm smoke, over .45 flame, 1 and more the heart of a fire. */
  heatAt(x: number, y: number, z: number): number;
  /** Which way and how fast the gas moves at a place (units a second). */
  flowAt(x: number, y: number, z: number, out?: { x: number; y: number; z: number }): { x: number; y: number; z: number };
  /** How much can be seen through the smoke from one point to another: 1 clear, 0 nothing. */
  sees(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number;
  /** How smoky a box of the world is, [x0, y0, z0, x1, y1, z1] (the whole gas if you don't say). */
  smokeIn(box?: readonly number[]): number;
  /** Where the gas's fire is and how much of it there is (power 0: nothing burning). For a light of your own. */
  readonly glow: { x: number; y: number; z: number; power: number };
  dispose(): void;
}
/** What a part's make(r) is handed (gs.regions). */
export interface RegionBuilder {
  /** Aborted when this piece or build attempt is released. Check before publishing delayed work. */
  readonly signal: AbortSignal;
  /** The part's name (a named part). */
  readonly name?: string;
  /** A square's number, its corner in metres, its size, how many squares out it is, its detail level, and a seed for the same look every time. */
  readonly cx: number; readonly cz: number; readonly x0: number; readonly z0: number; readonly size: number; readonly ring: number; readonly level: number; readonly seed: number;
  /** Adds obj to parent (the scene by default), at { x, y, z } if given: it is this part's own. (What make() adds straight to the scene is its own too.) */
  add<T = Loose>(obj: T, at?: { x?: number; y?: number; z?: number } | null, parent?: Loose): T;
  /** Something to free with this part: anything with dispose(), stop() or remove() (a sound loop, a crowd), or a function. */
  keep<T = Loose>(thing: T): T;
  /** fn() runs when this part is let go of. */
  on(fn: () => void): this;
  /** yield r.wait(promise): the part goes on once it settles (human.ready(looks), say), with its answer. */
  wait(promise: Loose): Loose;
  [k: string]: Loose;
}
export type RegionMake = (r: RegionBuilder) => void | Iterator<Loose, void, Loose>;
export interface RegionLayer {
  /** How many squares are made now. */
  readonly count: number;
  /** For land(): the ground's height at x, z, and the material every tile shares. */
  height?: (x: number, z: number) => number;
  material?: Loose;
  clear(): void;
}
export interface RegionsT {
  /** A named part (a level, a district, the inside of a house): make(r) builds it, all at once or as a generator function that yields between pieces. */
  part(name: string, make: RegionMake): this;
  /** These parts are wanted, and no others. Inside make() or reset() they are made at once (under the loading screen); later, a little each frame. */
  want(...names: (string | string[])[]): this;
  /** Is this part made? has(x, z): is the square under x, z made in every layer? */
  has(name: string): boolean;
  has(x: number, z: number): boolean;
  /** Every wanted part made, and the squares round the player. */
  readonly ready: boolean;
  /** 0..1: how much of what is wanted is made. */
  readonly progress: number;
  /** Squares round the player: make(r) builds one (r.cx, r.cz, r.x0, r.z0, r.size, r.seed). level(ring) gives a detail level by distance: a square whose level changes is made again. */
  cells(o: { size?: number; reach?: number; make: RegionMake; level?: (ring: number) => number; seed?: number }): RegionLayer;
  /** Ground in tiles from height(x, z): finer close by, solid in the regions' world within `solid` squares, skirts so tiles meet. colour(x, y, z, slope) paints it. */
  land(o: { height: (x: number, z: number) => number; size?: number; reach?: number; segments?: number; solid?: number; material?: Loose;
    colour?: (x: number, y: number, z: number, slope: number) => string | Loose; skirt?: number; shadows?: boolean; seed?: number }): RegionLayer & { height: (x: number, z: number) => number };
  /** Each frame: builds a little of what is wanted (budget ms) and lets go of what is behind. at: where the player is (the camera if left out). */
  update(dt?: number, at?: { x: number; y?: number; z?: number } | null): this;
  /** Lets go of every part and square (they're made again as they're wanted). */
  clear(): this;
  dispose(): void;
  /** What is in now: parts made, squares made, how many are being made, and this frame's building time in ms. */
  readonly info: { parts: string[]; cells: number; making: number; ms: number; made: number; dropped: number };
  budget: number;
}
export interface RegionsPart {
  /**
   * A big world in parts that are made as they're wanted and let go of behind: named parts (levels made only when
   * picked), squares round the player, land in tiles. world: a gs.physics3d.World3D the parts make bodies in.
   * budget: ms of a frame to build in. keep: named parts no longer wanted to keep for later while memory is fine.
   */
  Regions: new (view: Loose, o?: { /** A World3D: solid ground and bodies freed with their parts. Left out: the one the game made before this; false: none. */ world?: Loose | false; budget?: number; keep?: number; link?: boolean; /** Let play-time surface workers finish before the next generator step. Defaults to false. */ workers?: boolean }) => RegionsT;
}
export interface GasPart {
  /** Smoke and fire in a box of your world: make it once with the scene, and clear() it each round. */
  Gas: (new (view: Loose, o?: GasLook & {
    box?: [number, number, number, number, number, number]; open?: boolean; kind?: GasKind; /** Left out, out in the open: the Wind the game made leans on it; false: still air. */ wind?: { x?: number; y?: number; z?: number } | false; /** false: it keeps to itself (it finds nothing else the game made, and is not found). */ link?: boolean;
    cells?: number; size?: number; lamp?: boolean | { strength?: number; distance?: number }; draw?: boolean; seed?: number; gpu?: boolean;
  }) => GasT) & {
    /** The most cells this phone runs well (on the graphics chip where it can). */
    max(): number;
  };
  KINDS: Readonly<Record<GasKind, GasLook>>;
}
export interface TickPart {
  /** Ticks per second for the game being played; 0 when it runs one update per frame. */
  readonly rate: number; readonly on: boolean; readonly dt: number;
  /** How far the frame being drawn is between the last two ticks (0..1; 1 when off). */
  readonly alpha: number;
  /** Ticks since the round started. */
  readonly count: number;
  mix(before: number, now: number, alpha?: number): number;
  turn(before: number, now: number, alpha?: number): number;
  /** How fast the game's world runs now: 1 normally, less in slow motion (0 holds it still). update(dt) gets real time times this. */
  readonly scale: number;
  /** This update's real seconds, before slowing: for what keeps up with the player in slow motion (the camera, aim, a menu). */
  readonly real: number;
  /** World seconds since the round started (slowed with the world). */
  readonly world: number;
  /** True while any slow is on. */
  readonly slowed: boolean;
  /**
   * One clock for slow motion: slows the game's world to `k` of its speed (0..1; 0 a hit-stop) for `for` real seconds
   * (default Infinity: until end()), eased in over `in` (.15) and out over `out` (.3). Everything the game moves with
   * dt slows with it (physics, fights, people, particles, rain) and the sound drops lower and duller (sound: false
   * keeps it). Several at once: the slowest wins. Ticks stay 60 a second (smaller steps, not fewer), so replays slow
   * exactly. The round's end clears them.
   */
  slow(k?: number, o?: { for?: number; in?: number; out?: number; sound?: boolean }): { end(): void; readonly on: boolean };
  /** Back to full speed at once, every slow ended. */
  unslow(): void;
}
export interface PrefsPart { readonly reduceMotion: boolean; /** 1 normally, smaller with Reduce motion: scale your own shakes and flashes by it. */ readonly motion: number }

// ---------- 2D worlds, characters, story, replays and look ----------

export declare class Camera2D {
  constructor(w: number, h: number, o?: { deadzone?: [number, number]; lag?: number; lead?: number; zoom?: number; bounds?: [number, number, number, number] | null; pixel?: boolean; x?: number; y?: number });
  /** The world point at the centre of the screen. */
  x: number; y: number; zoom: number; deadzone: [number, number]; lag: number; lead: number; bounds: [number, number, number, number] | null;
  readonly view: { x: number; y: number; w: number; h: number };
  update(dt: number, target?: { x: number; y: number; vx?: number; vy?: number }): this;
  snap(x: number, y: number): this;
  zoomIn(z: number, sec?: number): this;
  begin(c: Ctx): this; end(c: Ctx): this;
  /** A background layer moving at factor f of the camera (0 fixed, 1 with the world). */
  layer(c: Ctx, f: number, draw: (c: Ctx) => void, o?: { repeat?: [number, number] | null }): this;
  toWorld(sx: number, sy: number): XY; toScreen(wx: number, wy: number): XY;
  sees(x: number, y: number, w?: number, h?: number, margin?: number): boolean;
  offset(f?: number): [number, number];
}
export type FrameSubject = XY | (XY & { r: number }) | HudBox;
export interface FrameGuideOptions {
  margin?: number; score?: (HudBox & { bottom?: number }) | null; thumbs?: FrameSubject[];
}
export declare class FrameGuide {
  constructor(w: number, h: number, options?: FrameGuideOptions);
  /** Largest clear rectangle below the score and outside thumb controls, in screen units. */
  readonly safe: HudBox;
  layout(w: number, h: number, options?: FrameGuideOptions): this;
  contains(subject: FrameSubject): boolean;
  /** Camera2D centre and zoom for world subjects. Null if there is no free space or no subject. */
  frame(subjects: FrameSubject[], options?: { minZoom?: number; maxZoom?: number }): (XY & { zoom: number; fits: boolean }) | null;
  /** A debug overlay for the safe box, controls and projected subjects. */
  draw(c: Ctx, subjects?: FrameSubject[]): void;
}
export interface Camera2dPart {
  Camera2D: typeof Camera2D;
  /** A reusable composition guide for any game-space camera. */
  FrameGuide: typeof FrameGuide;
}

export interface Box { x: number; y: number; w: number; h: number; onGround?: boolean; [k: string]: Loose }
export interface TileHit { left: boolean; right: boolean; up: boolean; down: boolean; slope: number }
export interface TileKind { solid?: boolean; oneWay?: boolean; slope?: 1 | -1; [k: string]: Loose }
export declare class TileMap {
  constructor(cols: number, rows: number, o?: { size?: number; legend?: Record<string, TileKind>; /** false: it keeps to itself (it finds nothing else the game made, and is not found). */ link?: boolean });
  /** '#' wall, '-' one-way, '/' '\' slopes, '.' empty; other letters are marks. */
  static fromText(text: string | string[], o?: { size?: number; legend?: Record<string, TileKind>; link?: boolean }): TileMap;
  /** Auto-tiling: which neighbours join (same: characters that join, or a test). mask is 4-bit, blob 0..46. */
  edges(tx: number, ty: number, same?: string | ((ch: string, tx: number, ty: number) => boolean) | null, o?: { edge?: boolean }): TileEdges;
  cols: number; rows: number; size: number; readonly w: number; readonly h: number;
  marks: { ch: string; tx: number; ty: number; x: number; y: number }[];
  find(ch: string): { ch: string; tx: number; ty: number; x: number; y: number }[];
  clear(ch: string, to?: string): this;
  get(tx: number, ty: number): string; set(tx: number, ty: number, ch: string): this;
  info(tx: number, ty: number): TileKind; at(x: number, y: number): { tx: number; ty: number; ch: string };
  solid(tx: number, ty: number): boolean; slopeY(tx: number, ty: number, x: number): number | null;
  inside(tx: number, ty: number): boolean;
  /** Moves a box (x, y centre) by dx, dy, stopping at walls. */
  move(box: Box, dx: number, dy: number, o?: { drop?: boolean; stepDown?: number; stepUp?: number }): TileHit;
  ray(x0: number, y0: number, x1: number, y1: number): { x: number; y: number; tx: number; ty: number } | null;
  sees(x0: number, y0: number, x1: number, y1: number): boolean;
  walkable(): boolean[][];
  draw(c: Ctx, draw: (c: Ctx, ch: string, x: number, y: number, size: number, tx: number, ty: number) => void, cam?: Camera2D | null, o?: { empty?: boolean }): this;
}
export interface TileEdges { n: boolean; e: boolean; s: boolean; w: boolean; ne: boolean; se: boolean; sw: boolean; nw: boolean; mask: number; blob: number; blob8: number }
export interface TilesPart { TileMap: typeof TileMap; /** The 47 blob-tile masks in order (piece i's 8-bit mask). */ BLOB_MASKS: number[] }

interface MoverBase { x: number; y: number; w: number; h: number; vx: number; vy: number; onGround: boolean; facing: number; hit: Partial<TileHit>; readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }
export interface MoversPart {
  Platformer: new (o?: { x?: number; y?: number; w?: number; h?: number; jump?: number; jumpTime?: number; run?: number; accel?: number; airAccel?: number; stop?: number; coyote?: number; buffer?: number; cut?: number; fall?: number; wall?: boolean; wallSlide?: number; wallKick?: number; airJumps?: number }) => MoverBase & {
    jump: number; jumpTime: number; run: number; airJumps: number; wall: boolean;
    state: 'idle' | 'run' | 'jump' | 'fall' | 'wall'; jumped: boolean; landed: boolean; impact: number; onWall: -1 | 0 | 1;
    readonly gravity: number; readonly jumpSpeed: number;
    /** input: x -1..1, jump held now, down (drop through one-way platforms). map: a TileMap, a 2D Physics, or { floor: y }; null: none; undefined: the TileMap (else the 2D Physics) the game made. */
    update(dt: number, map: TileMap | { floor: number } | Loose | null | undefined, input?: { x?: number; jump?: boolean; down?: boolean }): Loose;
  };
  TopDown: new (o?: { x?: number; y?: number; w?: number; h?: number; speed?: number; accel?: number; stop?: number }) => MoverBase & {
    speed: number; state: 'idle' | 'walk'; dir: XY;
    update(dt: number, map: TileMap | Loose | null | undefined, input?: { x?: number; y?: number }): Loose;
  };
}

export interface CueMarker {
  /** Seconds from the start. Add until for a range, including captions. */
  id: string; at: number; until?: number; caption?: string;
  /** Suppress this visual effect with Reduce motion. */
  motion?: boolean;
  /** Also handle a jump past the marker, with phase 'skip'. */
  skip?: boolean;
}
export type CueHandler = (marker: Readonly<CueMarker>, phase: 'start' | 'end' | 'cancel' | 'skip', track: Cues) => void;
export declare class Cues {
  constructor(markers?: CueMarker[], options?: { length?: number; loop?: boolean });
  readonly time: number; readonly cycle: number; readonly length: number; readonly loop: boolean;
  readonly done: boolean; readonly paused: boolean; readonly caption: string;
  on(id: string, fn: CueHandler): this; off(id: string, fn: CueHandler): this;
  reset(options?: { length?: number; loop?: boolean; from?: number }): this;
  /** Advance standalone tracks only. A clip or cutscene advances its own track. */
  update(dt: number): this;
  pause(): this; resume(): this; stop(): this; skip(): this;
  /** Reposition without replaying sounds. Active ranges receive cancel. */
  seek(seconds: number): this;
  active(id: string): boolean;
  free(): void;
}
export interface AnimState { frames?: number | number[]; fps?: number; loop?: boolean; lock?: boolean; then?: string; events?: Record<number, string>; cues?: Cues }
export interface AnimPart {
  /** Timed markers and ranges for sprites, bone clips, pose clips and cutscenes. */
  Cues: typeof Cues;
  Animator: new (states: Record<string, AnimState>, start?: string) => {
    readonly cues?: Cues;
    readonly state: string; readonly frame: number; readonly progress: number; done: boolean; prev?: string;
    on(event: string, fn: (event: string, a: Loose) => void): Loose;
    play(name: string, restart?: boolean): Loose;
    update(dt: number, want?: string): Loose;
  };
}

export interface StoryLine { text: string; tags: Record<string, string | true>; choices: { text: string; index: number; tags: Record<string, string | true> }[] }
export interface StoryPart {
  /** Branching dialogue written in ink (lazy: make it in make() or reset()). */
  Story: new (source: string) => {
    readonly ended: boolean; readonly choices: StoryLine['choices']; vars: Record<string, Loose>; ink: Loose;
    next(): StoryLine; choose(index: number): Loose; go(section: string): Loose; bind(name: string, fn: (...a: Loose[]) => Loose): Loose;
    save(): string; load(json: string): Loose;
  };
  Typewriter: new (text?: string, o?: { speed?: number; pause?: number }) => { readonly shown: string; readonly done: boolean; ticked: boolean; text: string; show(text: string): Loose; skip(): Loose; update(dt: number): Loose };
  loadStory(): Promise<Loose>;
  /**
   * A conversation played by people: each line's #who: speaks in their voice with their face moving, faces look at each other,
   * #mood: shows, and camera shots are picked as a film does (#shot:over | close | two | wide | none). rep / grow / vars set the
   * ink's own VARs of those names before each line; bind (and rep: did, grow: xp, inv: has, give, take) answer its EXTERNAL functions.
   */
  Talk: new (story: InstanceType<StoryPart['Story']>, o?: { cast?: Record<string, { person?: Loose; name?: string; voice?: SayVoice | null; pitch?: number; rate?: number; fx?: SayFx | null; size?: number; head?: Loose | (() => P3) }>; hero?: string | null; camera?: Loose; view?: Loose; speed?: number; voices?: boolean; shots?: boolean; rep?: Reputation | null; grow?: Growth | null; inv?: Inventory | null; quests?: Quests | null; flags?: Flags | null; vars?: (() => Record<string, Loose>) | null; bind?: Record<string, (...a: Loose[]) => Loose>; link?: boolean }) => TalkScene;
}
export interface TalkScene {
  on(ev: 'line' | 'choose' | 'do' | 'end', fn: (...a: Loose[]) => void): this;
  /** Starts (at a section of the story, or where it is). */ start(section?: string | null): this;
  /** The speaker's cast id (null: a narrator). */ readonly speaker: string | null; /** Their name to draw. */ readonly who: string;
  /** The line so far, typed out. */ readonly shown: string; readonly text: string;
  /** Choices open once the line is typed out. */ readonly choices: StoryLine['choices'];
  line: { text: string; tags: Record<string, string | true>; choices: StoryLine['choices']; who: string | null } | null;
  /** The camera for this line: where it is, what it looks at, the kind of shot, and cut (true on the frame it cut). */
  shot: (P3 & { look: P3; kind: 'over' | 'close' | 'two' | 'wide'; cut: boolean }) | null;
  ended: boolean;
  /** Shows the whole line, or goes on. */ tap(): this; choose(index: number): this; stop(): this; update(dt: number): this;
  save(): string; load(json: string): this;
}

export declare class Ghost {
  constructor(o?: { every?: number });
  time: number; readonly length: number;
  record(dt: number, ...values: number[]): this;
  at(t: number): { x: number; y: number; v: number[]; done: boolean } | null;
  /** A short string for api.save(). */
  pack(maxBytes?: number, precision?: number): string;
  static unpack(s: string): Ghost;
}
/** Updates without empty input lists. A rate of zero uses one recorded duration per update. */
export interface ReplayTimeline { seed: number; ticks: number; inputs: [number, string, ...Loose[]][]; rate: number; dts?: number[] }
export interface ReplayPart {
  Ghost: typeof Ghost;
  Recorder: new (o?: { seed?: number; max?: number }) => { seed: number; rng: Rng; readonly time: number; readonly data: { seed: number; frames: Loose[] }; compact(): ReplayTimeline; event(kind: string, ...args: Loose[]): Loose; frame(dt: number): Loose };
  Replayer: new (data: { seed: number; frames: Loose[] } | ReplayTimeline) => { rng: Rng; readonly done: boolean; step(game: Partial<Game>): number };
}

export interface Light { x: number; y: number; r: number; color?: string; power?: number; cone?: number; dir?: number; flicker?: number; shadows?: boolean; size?: number }
export type ScreenEffect = 'crt' | 'bloom' | 'grade' | 'pixelate' | 'glitch' | 'rgbSplit' | 'film' | 'shockwave' | 'godrays' | 'zoomBlur' | 'blur' | 'outline' | 'grayscale';
export interface Look2dPart {
  /** Darkness with lights; walls (a TileMap, anything with ray(), or [x1, y1, x2, y2] segments) cast shadows. */
  /** glow: true works the light out on the graphics chip (2D radiance cascades): light from each light's bright middle and from what emit(c) paints, stopped by walls and what block(c) paints, soft shadows; canvas lights where the chip can't (lights.glowing says which). */
  Lights: new (w: number, h: number, o?: { dark?: number; color?: string; pixel?: boolean; rays?: number; scale?: number; glow?: boolean; res?: number; bright?: number; haze?: number; sky?: string | null; steady?: number }) => { dark: number; color: string; glowing: boolean; draw(c: Ctx, lights: Light[], o?: { walls?: Loose; cam?: Camera2D | null; dt?: number; emit?: ((c: Ctx) => void) | null; block?: ((c: Ctx) => void) | null }): Loose };
  /** Whole-screen effects with pixi-filters (lazy). Options are the pixi-filters filter's own. */
  Screen: new (effects?: Partial<Record<ScreenEffect, object | boolean | null>>) => { set(effects: Partial<Record<ScreenEffect, object | boolean | null>>): Loose; filter(name: ScreenEffect): Loose; apply(c: Ctx, dt?: number): Loose; shock(x: number, y: number, o?: object): Loose };
  /** Fast WebGL sprites with PixiJS (lazy). Sprites are PixiJS Sprites: x, y, rotation, scale, alpha, tint. */
  Batch: new (w: number, h: number, o?: { pixel?: boolean }) => { texture(src: Loose, w?: number, h?: number): Loose; add(tex: Loose, x?: number, y?: number, o?: { scale?: number; rotation?: number; alpha?: number; tint?: number }): Loose; remove(s: Loose): Loose; clear(): Loose; readonly count: number; draw(c: Ctx): Loose };
  loadLook2D(): Promise<Loose>;
}

export interface PathPoint { x: number; y: number; z: number; angle: number; dx: number; dy: number; dz: number; d: number }
export declare class Path {
  constructor(points: (number[] | { x: number; y: number; z?: number })[], o?: { loop?: boolean; kind?: 'smooth' | 'line' | 'bezier'; tension?: number; detail?: number });
  pts: { x: number; y: number; z: number }[]; readonly length: number; loop: boolean;
  at(d: number, out?: object): PathPoint; offset(d: number, side: number, out?: object): PathPoint;
  nearest(x: number, y: number, z?: number): { d: number; x: number; y: number; z: number; dist: number };
  spaced(step: number): PathPoint[]; trace(c: Ctx, from?: number, to?: number): this; build(): this; points3(V: Loose, step?: number): Loose[];
}
export interface PathsPart {
  Path: typeof Path;
  /** Moves along a path at a steady speed: x, y, z, angle, d, lap, done. */
  Follower: new (path: Path, o?: { speed?: number; end?: 'loop' | 'pingpong' | 'stop'; d?: number; side?: number }) => PathPoint & { speed: number; side: number; lap: number; done: boolean; update(dt: number): Loose };
}
export interface Bone { name: string; parent: string | null; len: number; angle: number; rest: number; z: number; data: Loose; w: { x: number; y: number; angle: number; ex: number; ey: number } }
export declare class Rig {
  constructor(o?: { x?: number; y?: number; scale?: number; flip?: boolean });
  x: number; y: number; scale: number; flip: boolean; playing: string | null;
  bone(name: string, o?: { parent?: string; at?: number; len?: number; angle?: number; z?: number; wobble?: { stiff?: number; damp?: number }; min?: number; max?: number; [k: string]: Loose }): this;
  get(name: string): Bone | undefined;
  pose(angles: Record<string, number>, o?: { rest?: boolean }): this; snapshot(): Record<string, number>;
  blend(a: Record<string, number>, b: Record<string, number>, t: number): this;
  readonly cues?: Cues | null;
  clip(name: string, c: { len: number; loop?: boolean; keys: Record<string, [number, number][]>; ease?: (t: number) => number; events?: [number, string][]; cues?: Cues }): this;
  play(name: string, o?: { fade?: number; speed?: number; from?: number }): this; stop(): this; on(ev: string, fn: (rig: Rig, clip?: string) => void): this;
  update(dt: number): this; solve(dt?: number): this; world(name: string): Bone['w'] | null; kick(name: string, amount?: number): this;
  reach(upper: string, lower: string, tx: number, ty: number, o?: { bend?: 1 | -1; weight?: number }): boolean;
  look(name: string, tx: number, ty: number, weight?: number): this;
  draw(c: Ctx, fn: (c: Ctx, bone: Bone, w: Bone['w']) => void): this;
}
export interface BonesPart { Rig: typeof Rig }

// ---------- 3D and AI parts (load on first use; the app loads them before a game that needs them) ----------

/** What new gs.toon.View({ ... }) takes. */
export interface ToonViewOptions {
  bg?: string; fog?: [colour: string, near: number, far: number] | null; sun?: [number, number, number]; sunI?: number; sky?: string; ground?: string; amb?: number;
  /** false: blob() discs and no real shadows. (Real shadows are also off on low-end phones, where the discs show.) */
  shadows?: boolean;
  /** 0..1: how bright the rim of light on the sunny side of things is (default .35; 0 for none). */
  rim?: number;
  /** false if the bare background of a board view isn't ground (a drop, the sky): no shadows land on it. */
  floor?: boolean;
  /** A retro look: 'chunky' (240 lines, hard pixels, corners that snap, 32 shades a colour with a dither), 'soft' (240 lines scaled up smoothly), 'tube' (soft with scanlines), or your own mix. */
  retro?: 'chunky' | 'soft' | 'tube' | { lines?: number; smooth?: boolean; snap?: boolean; bits?: number; scan?: number } | null;
}
export interface ToonPart {
  View: new (o?: ToonViewOptions) => Loose; G: Loose; part: Loose; grp: Loose; blob: Loose; toon: Loose; flat: Loose; dude: Loose; has3D(): boolean; THREE: Loose;
  /** A jointed cel-shaded person h units tall (best 24 or more) with the gs.poses joints: figure().rig.play('walk'), rig.update(dt, { speed }) each frame. */
  figure(o?: { h?: number; body?: string; skin?: string; legs?: string; shoes?: string; hair?: string | null; eyes?: string | null }): Loose & { rig: RigT };
}
/** Live indirect light. Only WebGPU high and ultra run these passes.
 * radius is in scene units. A traced grid can request a fallback wherever
 * tracing is off. A baked HDView.bounce(box) also works on WebGL. */
export type HdBounce = 'screen' | 'cascades' | 'voxel' | 'traced' | ({
  strength?: number;
} & (
  { kind?: 'screen'; radius?: number } |
  { kind: 'cascades'; spacing?: number; reach?: number } |
  { kind: 'voxel'; box?: Loose; res?: number } |
  { kind: 'traced'; box?: Loose; res?: [number, number, number]; spacing?: number; rays?: number; batch?: number; rounds?: number; cache?: boolean; fallback?: 'screen' | 'cascades' | 'voxel' }
));
/** Diffuse light exchanged by a small set of static surfaces. Uses their own UVs on either renderer. */
export interface SurfaceLight {
  /** A PlaneGeometry or the inward-facing side of a BoxGeometry. Each receiver needs a dedicated material. */
  add(mesh: Loose, options?: { face?: '+x' | '-x' | '+y' | '-y' | '+z' | '-z'; albedo?: Loose }): this;
  /** A Box3 or static object's world bounds. Call invalidate() after moving a blocker. */
  block(box: Loose): this;
  /** Use a shallow glowing fluid's existing position snapshot above this XZ floor. */
  fromFluid(floor: Loose, fluid: FluidT, options?: { colour?: Loose; intensity?: number; height?: number; reach?: number; depth?: number }): this;
  invalidate(): this;
  strength: number;
  readonly info: { patches: number; links: number; bytes: number; linkBytes: number; builds: number; updates: number; uploads: number; buildMs: number; updateMs: number };
  remove(): void;
}
/** An HDView's extras for the ray-traced look: v.reflect(...meshes) (reflections on shiny things; on the best phones they are ray traced on WebGPU, so a floor shows what is above the screen or behind the camera, and Ray Regeneration makes the rays into a full-size picture from the frames before, with nothing to set: smooth mirror edges and a real blur on rough surfaces; mesh.userData.moves = true for a thing that will move, mesh.userData.noTrace = true keeps one out of reflections), v.mirror(...meshes, { y }) (flat ground whose puddles mirror what stands round them, upside down, bent by ripples and blurred where the water is rough: on phones without ray traced reflections, medium tier up, while something is wet; gs.outdoors.Ground does it for its ground; __hd.mirror = false turns it off, __hd.info.mirror says what it drew), v.contact({ y, size }) (soft contact shadows) (mesh.userData.noAO = true keeps a mesh out of ambient occlusion), v.faceLight(person | null, { strength, colour, side, up }) (a soft fill light on a person's face from beside the camera for close-ups: call it once in make(); another person moves it, null dims it; returns the light). */
export interface HdView {
  liveBounce: HdBounce | null;
  surfaceBounce(options?: { sun?: Loose; spacing?: number; strength?: number; bounces?: 0 | 1 | 2 | 3; ambient?: number }): SurfaceLight;
  [key: string]: Loose;
}
/** HDView extras: v.lampLights(range) once, then v.placeLamps(spots, x, y, z, t) each frame (the nearest of many lamps get real lights, the rest only glow; spots: [{ x, y, z, col, i, flick, reach, dir: [x, y, z] (a spot light shining that way), angle (its half width, radians), soft (0..1, its edge), shadow: true (it casts shadows: the nearest few by quality, from one shared atlas on WebGPU, redrawn only when something they see moves), shape: 'headlamp' | 'window' | 'blinds' | 'cage' | 'leaves' | 'grille' | 'stained' | 'bars' (a light shape drawn in code that it shines through), near (metres from the lamp its shadow starts), tube: [x, y, z] (a neon tube's far end), rect: { w, h, normal } (a lit sign's face), picture (a sign's canvas or CanvasTexture that it lights with: a TV, a video wall, a stained window), live: true (a canvas redrawn every frame; a texture is read again when its version moves on) }]; v.lampShadows: { slots, drawn, waiting } last frame; v.lampsFar: how far out, in metres, to list spots while every lamp lights the scene (a PC or handheld's traced view, __hd.manyLamps), else 0: gs.city lists its lamps and signs that far by itself), v.flash(x, y, z, { col, i, reach, life, decay, keep, flicker }) or v.flash(point, o) (a short-lived light among the lamps, first in line: a muzzle flash, an explosion, sparks; keep: true stays until f.stop(), flicker 0..1 wavers; returns { at(x, y, z), stop(), on }; gs.fx3d fire/boom/sparks, GPUParticles bursts with flash and gs.gas bursts make theirs by themselves), v.keyLight(who, { key, rim, reach, height, col, rimCol, amount }) (light on people, as a film lights its actors at night: a soft warm key from the camera's side and above and a cool rim from behind, following each of who (a person, a thing or a list) so they read against a dark street; two keep flashes each, first among the lamps; amount 0..1 fades them; returns { who, amount, stop() }; a gs.cutscene Cutscene with light: v lights its actors while it plays), v.wantFlashes() (in make(): WebGL's light for flashes made from the start), v.lightAt(x, y, z) ([r, g, b]: the lamps' and flashes' light at a point, for things you light yourself; soft particles take it by themselves; __hd.effectLights = false turns flashes, lamp-lit particles and gs.gas's sun shadow off), v.decal(mesh, point, normal, { size, colour, paint, life }) (gs.hd.mark(kind, o) gives ready-made ones: v.decal(mesh, p, n, gs.hd.mark('rust'))), v.clearDecals(), v.caustics(thing, { tint, shade, strength, focus, every }) (the light a glass, a bottle, a vase or a jug of water throws on what it stands on: a tinted shadow, darker at its rim, and the light its round body gathers into a bright patch along it; both backends, follows v.sun and the thing, fades where the sun doesn't reach; the thing's own shadow goes off; returns { dispose() }), v.look('rainy dusk' | 'golden hour' | 'overcast' | 'night rain' | 'city night' | 'fog', o) (a whole mood in one line: sky colour and fill light, the sun's colour, strength and height, air with wet and the world's variation, grade and film look table, glare, shafts, beams, bloom, exposure and the eye, lens flare and dirt, a film finish, and a gs.sky.Weather already made for the view set raining or dry; o changes any of it, { sun: false } keeps your sun), v.bakeLight(at, { radius, strength }) (light probes, blended by v.probeAt or the camera), v.bakeLight({ box, spacing, most, maps, mapSize, rays, reach, bounce, wait }) (baked light for a whole level: the phone works out the still scenery's light itself the first time it is played, in background workers while the loading screen builds the shaders, keeps it on the phone tile by tile and reads it back after: light probes over box (the sky's and the sun's light bounced off what is round each spot, added to the view's hemisphere light; people and vehicles moving through take it up) and light maps in the aoMap of maps (big still meshes with UVs, like Land's ground: how much sky each texel sees); on WebGPU only where the chip lets a material read more than 16 pictures; the sun, shadows, lamps and moving things stay live; a sun that moves is traced again, things that move are left out and the tiles round them baked again; call once in make() after the level's view is made; returns { progress, rebake(), remove() }; __hd.baked = false hides it), v.clearProbes(), v.bounce(box, { spacing, bounces, size }) (bounce light from a probe grid; returns { bake(), remove() }), v.clearBounce(), v.room(box, { size, strength, meshes }) (box-projected room reflections; returns { bake(), remove() }), v.detail(meshes, { px } | false) (cluster detail, a Nanite-style level of detail: big meshes of 8,000 triangles or more (still or moving, sets of copies, several materials, cut-outs, skinned and morphing) are drawn in clusters by themselves, each part only as finely as shows; this asks for it on smaller meshes from 2,000 triangles, sets how many pixels the simpler parts may be out by, or with false draws them whole; also mesh.userData.detail = true | px | false), occlusion culling by itself (what is fully hidden behind other things is left out of the frame, found from the last frame's own depth with nothing to list; mesh.userData.noOcclude = true always draws a mesh, v.autoOcclude = false stops it for the view; v.occluders(boxes | null, { max, w }) adds big solid boxes of your own { x0, x1, y0, y1, z0, z1 }, Box3s or box meshes; v.occlusion.stats), v.shafts = 0..2 (sun shafts), v.upscaler = 'sgsr1' (one-frame upscaling instead of Snapdragon GSR 2), v.focus = { at, range, depth, blur } | null (depth of field, high and ultra), v.lens = Lens | null (a camera like a real lens: depth of field from the f-stop, focal length and focus, round or bladed bokeh discs on WebGPU, focus pulls and autofocus, exposure in stops from f-stop, shutter and ISO or iso 'auto'; v.lens.at is where it is focused now; high and ultra for the blur), v.beams = { light, density, far, glow, strength, steps } | null (volumetric light: sun or spot beams through shadows, high and ultra), v.motionBlur = { amount, max, sharp, objects } | null (motion blur, high and ultra: the camera's move, and on WebGPU each thing's own; objects: false for the camera only), v.cut() (the camera jumped somewhere new: the upscaler, motion blur and the effects spread over frames start fresh), v.aimNow(fn) (does nothing now: it pointed the frames that frame generation made, which the engine no longer has; kept so a game that calls it still runs), v.precompile() (a promise: compiles the shaders of things added since, like a new floor, in the background; fade back in when it resolves), v.shadersLeft (how many things' shaders are still being built in the background: hidden things and what is behind the camera are built over a view's first frames), things needing a new shader mid-round wait hidden a frame or two while it builds in the background (mesh.userData.noHold = true draws at once), sun().fit(view, { far, near }) (near: a sharp shadow cascade over the first metres), sun().softShadows(deg = 2) (soft shadows that stay sharp where things touch: PCSS on WebGPU; deg is the sun's width in the sky), v.contactShadows = true | false | { length, thickness, out } (WebGPU: short rays towards the sun through the depth picture, so cups, fingers and noses throw shadows the sun's map is too coarse for; on by itself at ultra), v.farShadows = true | false | { size, px, tiles, reach } (WebGPU: shadows past the sun map's box, from a map of heights round the camera; crowds' far members throw capsule shadows instead of being drawn into the sun's map by themselves: __hd.capsules = false keeps them in it, __hd.sunMask = false turns all three off), v.distanceField = true | false | { reach, shadows: false, shade: false | { strength }, bounce: false | { strength, spacing, res, rays, batch } } (WebGPU, high and ultra, on a PC, a Mac or a handheld; __hd.distanceField = true anywhere, false never: a signed distance field of the level worked out on the chip from the boxes its makers give (a gs.city City or CityMetro gives its buildings and far skyline by itself and turns it on), in three levels round the camera (2 m cells over 256 m, 8 m over 1 km, 32 m over 4 km), each moved a slab at a time; from it soft sun shadows past the sun map's box out to reach metres (700) in place of v.farShadows, the shade of a deep street in the ambient occlusion, and bounce light from rays through it into a grid of probes following the camera where v.liveBounce is not set (only where the chip reads more than 16 pictures a shader; __hd.fieldBounce = true anywhere); small things (people, cars, props) are not in it; __hd.fieldShadows, __hd.fieldShade, __hd.fieldBounce = false turn each off; __hd.info.field: boxes, cells worked out, pending, ready), v.fieldShapes(maker, on = true) (adds a maker of the field's shapes: { fieldBoxes(): { boxes: Float32Array of 9 numbers a box (x0, y0, z0, x1, y1, z1, linear r, g, b), count }, fieldRev (changes when the boxes do), fieldGround?(x, z): height | null, fieldGroundColour?: Color }; on false takes it away), v.tone = 'aces' | 'neutral' | 'agx' (three.js's tone mappers: ACES the default film look, Neutral true colours, AgX soft bright hues), v.flare = true | { strength, threshold, spacing, fade, tint, dirt } (lens flare ghosts and lens dirt), v.star = true | strength | { strength, blades, turn, length, tint } (lens starbursts: the iris's diffraction spikes round lamps and headlights, worked out from its blade count (6, or v.lens's): an even count that many spikes, an odd one twice as many, the tips running red; only round points far brighter than what is round them (lamps, headlights, glints), not a lit sign's face; length a part of the picture's height (.14), turn degrees; needs bloom; 'city night' has one), v.film = true | 'film' | 'anamorphic' | 'old' | { halation, grain, grainSize, grainColour, fringe, streaks, streakLength, flicker, halationTint, streakTint } (a film camera's finish: halation round bright things, grain that follows the brightness in clumps with a touch of colour, lens fringing, anamorphic streaks, flicker; halation and streaks need bloom; off by default), v.oit = true (WebGPU: order-independent transparency, see-through things blend right in any order), v.liveBounce = 'screen' | 'voxel' | 'traced' | 'cascades' | { kind, strength, res, box, spacing, reach, rays, batch, fallback } | null (WebGPU, high and ultra: bounce light worked out every frame, following a moving sun or lamps; 'cascades' screen-space radiance cascades, soft with no noise and the same small cost every frame, phones included, bouncing on from frame to frame (spacing: pixels between its nearest probes, 8; reach: how far its rays go, 1; HD.cascadeSpacing pins the spacing), 'screen' is three's SSGI, 'voxel' three's VXGI, which also counts walls off screen, 'traced' a grid of probes relit by rays through the ray traced reflections' copy of the level, where those run (fallback: 'cascades' | 'screen' | 'voxel' draws that one where they don't, as on phones): over box, or following the camera; on a PC, a Mac or a handheld, past the grid, bounce light for the whole world from the light cache, a table of how much light reaches each patch of surface that traced reflections read too: __hd.lightCache = false turns it off, __hd.info.lightCache), v.farWorld = true | { from, every, res, slack } | null (WebGPU: what is still and at least from metres off (150) drawn into four pictures round the camera, one redrawn every `every` frames, and shown from them while the camera keeps within slack metres and doesn't zoom in; near and moving things stay live; mesh.userData.noFar = true keeps one live, userData.hollow = r: nothing within r metres of its middle; HD.info.far), v.levelChanged() (the level's big still pieces changed: voxel bounce light rebuilds its picture of them), v.fog3d = { density, height, falloff, far, colour, glow, ambient, strength, noise, wind, lamps } | null (WebGPU, high and ultra: froxel fog lit by the sun through its shadows and by nearby lamps; WebGL keeps the view's plain fog), v.lut = 'film' | 'bleach' | 'noir' | 'sepia' | 'warm' | 'cold' | 'faded' | 'vivid' | 'night' | ((r, g, b) => [r, g, b]) | cubeFileText | null and v.lutAmount 0..1 (a colour look on the finished picture), v.autoExposure = true | { amount, min, max, speed, darken, key } (the eye adapts to dark and bright places, from how the scene looked when turned on; v.eye = null re-measures), v.drops (rain on the lens: drops that land on the camera's glass while it rains and it looks out under the open sky, each bending what is behind it, and the big ones running down; a gs.sky.Weather lands them by itself, its lens: false keeps the lens dry; v.drops.add(x, y, r) a splash of your own, x and y 0..1 across and up the screen, r a part of the screen's height; v.drops.clear() wipes the lens; v.drops.count), v.shed(name, { steps, kind: 'cpu' | 'chip' | 'both', set(step), cost() }) (the budget governor: a part of your world the quality steps may thin before the picture, one step on a slow spell, before an effect is drawn smaller, the resolution drops, the tier waits or the frame rate drops to 30, and back on a long easy one; kind says whose time it is, the main thread's or the graphics chip's, and only a part of the kind holding the frames up is thinned; cost() is its ms a frame now, the costliest first, 0 when it has nothing to give; set(0) is all of it, set(steps) the thinnest; returns { at, remove() }; gs.city City and gs.sky Weather name theirs by themselves; __hd.sheds lists them and where each is), v.shadowsDirty() (redraw every shadow map next frame; still and moving shadows are kept apart by themselves: __hd.shadowCache = false turns it off), the screen reacting to play: v.hit(damage) (a hit taken: the edges pulse red, the colours split and drain for a moment, more for a bigger hit: 10 a light one, 40 a heavy one), v.health = 0..1 (below a half the colour drains and the edges close in with a heartbeat that quickens as it falls; 1 by default), v.aiming = 0..1 (the edges round the middle go soft; a gs.camera GunRig sets it as it aims), far from the world's centre the view draws about a centre that moves along with its camera by itself, so places 20 km out don't shake (a floating origin: v.origin is where it is; __hd.origin is how far, 1024 m, the camera goes before it moves, 0 never; a gs.physics3d World3D follows it: world.at, world.centre(x, z) for a world with no view). */
export interface HdPart { ContactShadows: new (o?: { y?: number; size?: number; blur?: number; darkness?: number; opacity?: number; height?: number }) => Loose; HDView: new (...a: Loose[]) => HdView; HD: {
  readonly screenBounce: boolean;
  readonly info: {
    /** Current gather grid and sample budget. bytes counts the small targets. albedoBytes is separate. */
    readonly ssgi?: { w: number; h: number; taps: number; samples: number; bytes: number; packed: boolean; albedoBytes: number } | null;
    readonly surfaceLight?: SurfaceLight['info'] | null;
    readonly [key: string]: Loose;
  };
  readonly [name: string]: Loose;
}; TIERS: Loose; hasHD(): boolean; /** How finely a Land's real bumps near the camera are drawn now: 0 none (low quality, or HD.groundRelief false) to 3; a number in HD.groundRelief picks one. */ groundLevel(): number; /** The budget governor (as v.shed): a part of the world the quality steps may thin before the picture. Returns { at, remove() }. */ shed(name: string, o?: { steps?: number; kind?: 'cpu' | 'chip' | 'both'; set?: (step: number) => void; cost?: () => number }): { readonly at: number; readonly name: string; remove(): void }; /** Which part the governor thins next (tests): by 'cpu' | 'chip' | null (the chip doesn't say). */ pickShed(list: { name: string; steps: number; kind: string; at: number; cost?: () => number }[], by: 'cpu' | 'chip' | null): Loose; pbr: Loose; rbox: Loose; surface: Loose; speckle: Loose; /** thinFilm(material, film): the pbr film option on a material of your own (a MeshPhysicalMaterial): a number 0..1 (an even coat) or { amount, pattern, ior, thin, thick, rep, channel }. */ thinFilm(m: Loose, film: number | { amount?: number; pattern?: 'even' | 'oil' | 'bubble' | 'shell'; ior?: number; thin?: number; thick?: number; rep?: number; channel?: number }): Loose; /** The film patterns thinFilm and pbr's film know, with their ior and thickness range in nanometres. */ readonly FILM_KINDS: Readonly<Record<'even' | 'oil' | 'bubble' | 'shell', { ior: number; thin: number; thick: number }>>; /** scratchGlints(material, grating): the pbr grating option on a material of your own (as pbr's grating). */ scratchGlints(m: Loose, g: true | 'brushed' | 'radial' | 'scratched' | { pattern?: 'brushed' | 'radial' | 'scratched'; by?: 'uv' | 'position'; spacing?: number; strength?: number; spread?: number; orders?: number; scale?: number; phones?: boolean }): Loose; /** pbr(col, { rough, metal, glow, clear, sheen, tex, depth (parallax occlusion on WebGPU, in texture widths, e.g. .05), sss: true | { colour, power, scale, distortion, ambient, attenuation, thin (light only where the mesh's gsThin attribute says it is thin and open behind), back }, aniso (brushed metal streaks 0..1), anisoDir (radians), film (a thin film's rainbow, three's iridescence: 0..1 even, or { amount, pattern: 'even' (a coated lens or glass) | 'oil' (oil on water: patches and swirls) | 'bubble' (a soap bubble, for a sphere's uv: thin at the top) | 'shell' (a beetle's shell), ior, thin, thick (nanometres), rep, channel }), grating ('brushed' | 'radial' | 'scratched' | { pattern, spacing (nm between grooves), strength, spread, orders, scale, phones }: scratch glints, the rainbow fans a lamp throws off brushed steel, a CD's grooves or the fine scratches on car paint, worked out per light on WebGPU; WebGL keeps the plain shine), glass: true | { thickness, ior, tint, distance } | { thin: true, tint } (thin glass: a wine glass, a pane, a bulb, a bottle; drawn over what is behind it, so other glass and the wine in it show; clear: a mirror edge on; a tint colours what is behind it), smudge (0..1 or { amount, repeat, seed }: fingerprints, smears, hairline scratches and dust in the shine; materials without a roughness picture), wet (rain-soaked 0..1, porosity) }) (sss: subsurface scattering, light glowing through skin, wax, leaves). */ /** detail(big, fine, { times, strength }): mix a fine surface() normal (repeated `times` over) into a big one, so close-ups keep grain. Give it sets without repeat. */ detail(big: Loose, fine: Loose, o?: { times?: number; strength?: number }): Loose; /** panel(colour, intensity, w, h, { glow }): an area light, a glowing w x h rectangle shining out of its front (-z; aim with lookAt). */ panel(col?: string | number, i?: number, w?: number, h?: number, o?: { glow?: boolean }): Loose; /** neon(points, { colour, thick, glow, i, reach, lights }): a glowing neon tube along [[x, y, z], ...] (a Group); g.spots(list?) gives its longest runs as lamp spots for v.placeLamps (tube lights: a long tube makes a long highlight on a wet road). */ neon(points: (number[] | Loose)[], o?: { colour?: string; thick?: number; glow?: number; i?: number; reach?: number; lights?: number }): Loose; /** sign(w, h, paint(ctx, pw, ph), { colour, glow, i, reach, px, picture }): a lit sign w x h metres facing +z (turn the group to aim it) whose face you paint on a canvas; g.spots(list?) gives one lamp spot that lights from its face, in front only. picture: true lights with its own picture (a TV, a video wall, a stained window: each part of the light takes the colour of the face where it comes from, on WebGPU; the face's average colour on WebGL); g.paint(fn) paints the face again (each frame for a screen that plays). */ sign(w: number, h: number, paint?: (c: CanvasRenderingContext2D, w: number, h: number) => void, o?: { colour?: string; glow?: number; i?: number; reach?: number; px?: number; picture?: boolean }): Loose; /** lut(look, { size }): a colour look table for v.lut, from a name, (r, g, b) => [r, g, b] (screen colours 0..1) or .cube file text. */ lut(look: string | ((r: number, g: number, b: number) => number[]), o?: { size?: number }): Loose; /** mark(kind, o): a ready-made decal picture for v.decal, painted in code and worn by a distress pass: v.decal(mesh, hit.point, hit.normal, gs.hd.mark('hazard', { sign: 'bolt' })). kinds: 'hazard' (a warning triangle; sign '!' | 'bolt' | 'flame' | 'drop'; word: true or your words on a plate), 'stencil' (text sprayed through a stencil, with drips), 'number', 'stripes' (caution), 'arrow' (on a floor), 'logo' (a made-up company's badge), 'grime' (a dark streak down a wall), 'rust' (running down from the top), 'leak', 'oil', 'scorch', 'crack', 'bullet', 'graffiti' (a tag in made-up letters). size (metres, or [w, h]), wear 0..1, grime 0..1, colour, dark, text, seed, angle (upright kinds come with 0). Returns { paint, key, size, angle, rough } for v.decal. */ mark(kind: 'hazard' | 'stencil' | 'number' | 'stripes' | 'arrow' | 'logo' | 'grime' | 'rust' | 'leak' | 'oil' | 'scorch' | 'crack' | 'bullet' | 'graffiti', o?: { size?: number | number[]; text?: string | number; colour?: string; dark?: string; sign?: '!' | 'bolt' | 'flame' | 'drop'; word?: boolean | string; wear?: number; grime?: number; seed?: number; angle?: number; depth?: number; rough?: number; life?: number; max?: number; opacity?: number }): { paint: (c: CanvasRenderingContext2D, s: number) => void; key: string; size: number[]; angle?: number; rough: number; [k: string]: Loose }; /** The kinds gs.hd.mark makes. */ readonly marks: readonly string[]; /** distress(c, s, { amount, grime, seed, scale }): wears a picture you painted (s x s on c) the way marks are: worn through in patches, broken edges, grime low down. */ distress(c: CanvasRenderingContext2D, s: number, o?: { amount?: number; grime?: number; seed?: number; scale?: number }): void; /** pulse(material, { at, radius, strength, color, width, fill }): a glowing ring sweeping out from a point (sonar, shockwave). */ pulse(m: Loose, o?: { at?: { value: Loose }; radius?: { value: number }; strength?: { value: number }; color?: number[] | Loose; width?: number; fill?: number }): Loose; Particles: Loose; /** An upright mirror (a dressing mirror, a shop window): traced where the view ray traces its reflections, else a planar mirror (the scene drawn again from the mirrored camera: one mirror, not several). Call v.reflect(glass) too, and update(v) after each v.draw. hide: not drawn into it (its back); fresh: makes the glass's material again once drawn (after v.room()); around(drawing): called with true just before the planar mirror's picture is drawn and false after (light the scene's pass has from its screen-space bounce and occlusion, stood in for in the mirror alone). The planar picture is drawn before the scene's pass (v.beforeScene). */ Mirror: new (glass: Loose, o?: { hide?: Loose[]; fresh?: () => Loose; res?: number; tint?: number; lift?: number[]; around?: (drawing: boolean) => void }) => { glass: Loose; readonly state: 'init' | 'wait' | 'traced' | 'loading' | 'planar'; reflector: Loose; update(v: Loose): void };
  /** Tens of thousands of particles moved on the graphics chip with WebGPU (capped on the CPU with WebGL). new GPUParticles(view, opts); p.emit(count, burst); p.update(dt). Looks only: positions can't be read back. */
  GPUParticles: new (view: Loose, o?: { max?: number; additive?: boolean; gravity?: number; drag?: number; bounce?: number; floor?: number | null; turbulence?: { strength?: number; scale?: number; speed?: number } | null; wind?: Loose }) => {
    max: number; n: number;
    emit(count: number, burst?: { at?: number[] | Loose; radius?: number; vel?: number[] | Loose; spread?: number; life?: number | [number, number]; size?: number | [number, number]; color?: Loose; to?: Loose; alpha?: number; fadeIn?: boolean; ease?: number; /** a light that goes off with the burst (the view's flashes) */ flash?: boolean | { i?: number; reach?: number; life?: number; col?: Loose } }): Loose;
    update(dt: number): void; clear(): void; dispose(): void;
    /** Draws them to a point (strength m/s² at 1 m, falling as 1/d² beyond and to nothing at radius), pushes them away (strength < 0) or swirls them round axis (swirl; give them drag to spiral in); those within take are gone. Change its fields each frame; null past 8. */
    pull(at: number[] | Loose, o?: { strength?: number; radius?: number; swirl?: number; axis?: number[] | Loose; take?: number }): { at: number[] | Loose; strength: number; radius: number; swirl: number; axis: number[] | Loose; take: number; remove(): void } | null;
    /** Moves them with a flow: fn(x, y, z) is the air's or water's velocity there, sampled into 16 x 16 x 16 cells over box ({ min, max } or a Box3); inside it they take it up at strength a second. update() samples again; one flow at a time. */
    flow(fn: (x: number, y: number, z: number) => number[] | { x: number; y: number; z: number }, o?: { box?: { min: number[] | Loose; max: number[] | Loose }; strength?: number }): { strength: number; update(): Loose; remove(): void };
  };
  sun: Loose; spot: Loose; THREE: Loose;
  /** A shared 256 x 256 tiling noise texture (four noise sizes in r, g, b, a) for your own shaders: clouds, water, grass. */
  noiseTex(): Loose;
  /** The shared WebGL renderer for kit bakes (gs.outdoors impostor()); null without 3D. */
  bakeRenderer(): Loose;
  /** The studio reflections for lighting a thing drawn off screen (gs.models.icon): the bake renderer's, or a WebGPU renderer's. */
  bakeEnv(G?: Loose): Loose }
/** v.air(...) settings (Next Gen outdoor air): change them any time. */
export interface HdAir {
  haze: number; colour: Loose; sunColour: Loose | null; mist: number; mistFall: number; mistY: number; patchy: number;
  clouds: number; cloudShade: number; cloudHeight: number; cloudSize: number; wind: [number, number]; wet: number; /** 0..1 (.5): tone and roughness drift a little over a few metres of the world on everything that stays put, so no two walls look alike and repeats don't show. */ macro: number; sun: Loose | null;
  /** Set by a gs.sky.Weather that was given the level: what it has made wet and white, drawn only where the sky can see. */
  world: { wet: number; snow: number; pools: number; cover: SkyCover | null; /** How hard it rains now, and the clock water running down walls and glass keeps. */ rain?: number; runT?: number } | null;
}
/** v.grade: saturation and contrast (1 = no change), tints for the shadows and the highlights ('#rrggbb', a Color or [r, g, b]). */
export interface HdGrade { saturation?: number; contrast?: number; shadows?: Loose; highlights?: Loose }
/** What sun().fit(view, o) covered, in metres. */
export interface HdShadowFit { width: number; height: number; texel: number }
/**
 * AR (docs/ar-3d.md). new ARView({ occlude: true, walls: true, light: 'real' }) turns on AR phase 2 with native AR:
 * real things hide virtual ones, walls are mapped (surfaces() and hit() give them), and the sun and
 * reflections follow the room's real light. v.anchor(p, q) holds a real spot; v.marker(picture, { width })
 * finds a picture in the room (markerArt(seed) draws one phones find easily).
 */
export interface ArPart { ARView: new (...a: Loose[]) => Loose; FLOOR: Loose; arNote: Loose; markerArt: (seed?: number, size?: number) => HTMLCanvasElement; THREE: Loose }
export interface BricksPart { BRICK: Loose; BRICK_KEYS: Loose; STUD: Loose; brick: Loose; brick3d: Loose; stud: Loose; stud3d: Loose }
/** Rapier 3D (lazy). */
/** Options for every body a World3D makes. */
export interface Body3DOptions {
  bounce?: number; friction?: number; density?: number; /** Never moves. */ fixed?: boolean; /** You place() it: lifts, doors. */ moving?: boolean;
  /** Reports hits, doesn't push: pickups, goals. */ sensor?: boolean; /** Fast things. */ bullet?: boolean; noSpin?: boolean; drag?: number; spinDrag?: number;
  /** Gravity multiplier. */ gravity?: number; vel?: XYZ | number[]; /** 1-14: same group never collide. */ group?: number;
  /** Start position with no mesh. */ at?: XYZ; tag?: string; /** What it is made of, for gs.sound.Foley: 'wood', 'metal', 'stone'... (else read from its mesh). */ sound?: string;
}
/** One body in a World3D. Its mesh follows it. */
export interface Body3D {
  readonly pos: XYZ; readonly vel: XYZ; readonly spin: XYZ; readonly speed: number; readonly fixed: boolean; readonly sleeping: boolean; readonly mass: number;
  readonly kind: string; readonly mesh: Loose; tag: string | undefined; readonly dead: boolean;
  /** Moves it straight there (x, y, z or a point), turned by a quaternion. */ place(x: number | XYZ, y?: number, z?: number, quat?: { x: number; y: number; z: number; w: number }): this;
  setVel(x: number | XYZ, y?: number, z?: number): this; setSpin(x: number | XYZ, y?: number, z?: number): this;
  /** An instant change of speed in metres a second: push(0, 6, 0) is a hop. */ push(x: number | XYZ, y?: number, z?: number): this;
  /** Spins it up (radians a second about each axis). */ twist(x: number, y: number, z: number): this;
  /** What it is touching now. */ touching(): Body3D[];
  remove(): void;
  /** Rapier's own body and collider. */ body: Loose; collider: Loose;
  [yours: string]: Loose;
}
/** A walking character (World3D.mover): walks into walls without going through, climbs steps and slopes, stays on the ground. */
export interface Mover3D {
  readonly pos: XYZ; /** Feet position. */ readonly feet: XYZ; readonly grounded: boolean; vx: number; vy: number; vz: number; readonly height: number; readonly radius: number;
  /** Walks at (vx, vz) metres a second this frame (call every update). */ walk(vx: number, vz: number): this;
  /** Jumps at speed metres a second (on the ground, unless force). */ jump(speed?: number, force?: boolean): this;
  /** Moves it straight there, its feet. */ place(x: number | XYZ, y?: number, z?: number): this;
  remove(): void;
  [yours: string]: Loose;
}
/** Something your own code moves, solid in the world (World3D.rider): karts, boats, drones, lifts. */
export interface Rider3D {
  /** Its underside's middle. */ readonly pos: XYZ; readonly moved: number; readonly grounded: boolean;
  /** What it ran into this move, normals out of the things. */ readonly hits: { thing: Body3D | Mover3D | Rider3D; normal: XYZ; point: XYZ }[];
  /** The first hit facing sideways (a wall, a crate), or null. */ readonly wall: { thing: Body3D | Mover3D | Rider3D; normal: XYZ; point: XYZ } | null;
  /** Moves it by (dx, dy, dz) metres as far as the world lets it, turned turn radians about y (or a quaternion). */ slide(dx: number, dy: number, dz: number, turn?: number | { x: number; y: number; z: number; w: number } | null, dt?: number): this;
  /** slide() to a point (its underside). */ move(x: number, y: number, z: number, turn?: number | { x: number; y: number; z: number; w: number } | null, dt?: number): this;
  /** Puts it straight there with nothing in between. */ place(x: number, y: number, z: number, turn?: number | null): this;
  remove(): void;
  [yours: string]: Loose;
}
/** A car with real suspension (World3D.vehicle). */
export interface Vehicle3D {
  readonly chassis: Body3D; power: number; brakes: number; maxSteer: number;
  /** throttle -1..1, steer -1..1 (left -1), brake. Call every update. */ drive(throttle?: number, steer?: number, brake?: boolean): this;
  /** Metres a second forward (negative backwards). */ readonly speed: number;
  readonly grounded: boolean; /** On its roof or side. */ readonly upsideDown: boolean; /** A motorbike that went over. */ readonly fallen: boolean;
  /** Back upright where it is, a little above the ground. */ rightUp(lift?: number): this;
  remove(): void;
  [yours: string]: Loose;
}
/** A jointed ragdoll (World3D.ragdoll). */
export interface Ragdoll3D {
  readonly parts: Body3D[];
  /** Throws it (metres a second). */ push(x: number, y: number, z: number): this;
  /** Hits one part (a name on a rigged person: 'head', 'armL'...). */ hit(part: string | Body3D, x: number, y: number, z: number, at?: XYZ): this;
  /** A rigged person's part by name. */ part?(name: string): Body3D | undefined;
  /** Muscles: joints pull towards a pose (the rig's angles from rest), strength 0 limp to 1 firm. */ drive?(pose: Record<string, number[]>, strength?: number): this;
  relax?(): this; still?(): boolean;
  /** Takes the physics away; the parts stay where they lie. */ remove(): void;
  [k: string]: Loose;
}
export interface Joint3D { remove(): void; joint: Loose; [k: string]: Loose }
export interface RayHit3D { thing: Body3D | Mover3D | Rider3D | null; point: XYZ; normal: XYZ; distance: number; /** A shapes() part of yours. */ part?: Loose; /** The mesh hit, worked out when asked. */ readonly mesh: Loose }
/** A Rapier 3D world: make it in make() or reset(), step(dt) each update. Metres, y up. */
export interface World3DT {
  readonly bodies: Body3D[]; readonly movers: Mover3D[]; readonly riders: Rider3D[]; readonly vehicles: Vehicle3D[];
  /** Where Rapier's own centre is (x and z): see centre(). */ readonly at: XYZ;
  ball(mesh: Loose, r?: number, o?: Body3DOptions): Body3D;
  /** A box of full size w × h × d. */ box(mesh: Loose, w?: number, h?: number, d?: number, o?: Body3DOptions): Body3D;
  /** An upright capsule; height includes the round ends. */ capsule(mesh: Loose, radius?: number, height?: number, o?: Body3DOptions): Body3D;
  /** A dynamic body shaped like the mesh's outline. */ hull(mesh: Loose, o?: Body3DOptions): Body3D;
  /** A body of a plain shape: { box: [w, h, d] } | { ball: r } | { capsule: [r, h] } | { hull: points }, with off and turn. */
  shape(mesh: Loose, spec: { box?: number[]; ball?: number; capsule?: number[]; hull?: number[] | XYZ[]; off?: XYZ; turn?: Loose }, o?: Body3DOptions): Body3D;
  /** Many still shapes in one fixed body (lamp posts, tree trunks): each a shape() spec with at, turn and part. */
  shapes(list?: Loose[], o?: Body3DOptions): Body3D & { add(shape: Loose): Loose; drop(part: Loose): void; set(part: Loose, at: XYZ, turn?: number | Loose): void };
  /** Makes a mesh (and everything inside it) solid and fixed: the level. */ ground(mesh: Loose, o?: Body3DOptions): Body3D;
  /** Solid ground from a grid of (cols + 1) × (rows + 1) heights. */ heights(o: { data: ArrayLike<number>; cols: number; rows: number; x?: number; z?: number; width: number; depth?: number }, o2?: Body3DOptions): Body3D;
  /** A flat endless floor at height y. */ floor(y?: number, o?: Body3DOptions): Body3D;
  /** A walking character: radius, height, step (tallest step), slope (degrees), at. */ mover(mesh: Loose, o?: { radius?: number; height?: number; step?: number; slope?: number; gravity?: number; at?: XYZ }): Mover3D;
  /** Something your code moves, solid: one of box [w, h, l], ball r, capsule [r, h]. */
  rider(o?: { box?: number[]; ball?: number; capsule?: number[]; round?: number; at?: XYZ; turn?: number; lift?: number; step?: number; slope?: number; snap?: number; mass?: number; push?: boolean; tag?: string; sound?: string }): Rider3D;
  /** The height of the first solid thing under (x, z) at or below y + reach, or null. */ floorAt(x: number, y?: number, z?: number, reach?: number, not?: Body3D | Mover3D | Rider3D | null): number | null;
  /** A car with suspension: chassis w, h, l, wheel meshes, power, grip, steer, at; bike: true for a motorbike. */
  vehicle(mesh: Loose, o?: { w?: number; h?: number; l?: number; density?: number; wheels?: Loose[]; radius?: number; rest?: number; travel?: number; stiffness?: number; damping?: number; grip?: number; power?: number; brakes?: number; steer?: number; at?: XYZ; tag?: string; dents?: boolean; bike?: boolean; fall?: number }): Vehicle3D;
  /** A hinge at p about axis (default y: a door); min/max (radians), motor. */ hinge(a: Body3D | null, b: Body3D | null, p: XYZ, axis?: XYZ, o?: { min?: number; max?: number; motor?: number; strength?: number }): Joint3D;
  /** Ball and socket at p. */ pin(a: Body3D | null, b: Body3D | null, p: XYZ): Joint3D;
  /** Glues b to a where they are now. */ weld(a: Body3D | null, b: Body3D | null): Joint3D;
  spring(a: Body3D | null, b: Body3D | null, pa: XYZ, pb: XYZ, o?: { stiffness?: number; damping?: number; length?: number }): Joint3D;
  leash(a: Body3D | null, b: Body3D | null, pa: XYZ, pb: XYZ, length?: number): Joint3D;
  remove(thing: Body3D | Mover3D | Rider3D | Vehicle3D): void; clear(): void;
  /** A character goes floppy: a gs.poses-rigged person (figure, person, gs.models.human) as one jointed body, or a Group with limbs. */
  ragdoll(root: Loose, o?: { limbs?: Loose[]; push?: number[] | XYZ; [k: string]: Loose }): Ragdoll3D;
  /** The first thing along a ray from `from` in direction dir, up to max metres. */ ray(from: XYZ, dir: XYZ, max?: number, filter?: Loose): RayHit3D | null;
  /** The first thing a moving { ball } / { box } / { capsule } meets. */
  sweep(shape: { ball?: number; box?: number[]; capsule?: number[] }, from: XYZ, move: XYZ, o?: { still?: boolean; not?: Loose; turn?: Loose }): { thing: Body3D | null; point: XYZ; normal: XYZ; distance: number; share: number; at: XYZ } | null;
  /** The shapes in a box of the world, for outOf(). */ around(lo: XYZ, hi: XYZ, pad?: number): Loose[];
  /** Keeps a point of radius r out of the shapes from around(): null if clear. */ outOf(p: XYZ, r: number, shapes: Loose[], from?: XYZ | null): { x: number; y: number; z: number; nx: number; ny: number; nz: number; depth: number; thing: Body3D } | null;
  /** Every body within radius of a point. */ near(p: XYZ, radius: number): Body3D[];
  /** Throws everything near p outward (metres a second at the centre). */ blast(p: XYZ, radius: number, strength?: number): void;
  /** fn(a, b, speed, contact) when two things start touching; contact.at, contact.normal. */ onHit(fn: (a: Loose, b: Loose, speed: number, contact: { readonly at: XYZ | null; readonly normal: XYZ | null }) => void): this;
  /** Keeps the bodies in Rapier about (x, z) (the world does it by itself from the view). */ centre(x: number, z: number): void;
  inner(p: XYZ): XYZ; outer(p: XYZ): XYZ;
  /** Moves the world on by dt seconds and puts the meshes where their bodies are. */ step(dt: number): void;
  /** Free the engine's memory (the app does it when the card leaves the feed). */ free(): void;
  /** Rapier's own world. */ world: Loose;
}
export interface Physics3dPart {
  /** gravity: metres a second² (negative is down) or { x, y, z }; smooth: meshes drawn between ticks (tick: 60 games). */
  World3D: new (o?: { gravity?: number | XYZ; smooth?: boolean; link?: boolean }) => World3DT;
  loadPhysics3D(): Promise<Loose>; physics3DReady(): boolean;
}
/** A place in 3D for gs.fx3d: { x, y, z } (a three.js Vector3 fits). */
export interface Fx3dPos { x?: number; y?: number; z?: number }
/** A piece of text in the 3D world (a three.js Mesh: add it to a scene or a model). Change a field, then sync(). */
export interface Text3d {
  text: string; size: number; color: Loose; align: 'left' | 'center' | 'right'; outline: number; outlineColor: Loose; maxWidth: number;
  /** Its size in world units after the last sync(). */ readonly width: number; readonly height: number;
  /** Lays the letters out again after a change. */ sync(): Text3d;
  dispose(): void; [k: string]: Loose;
}
/** One running effect of a Particles3D. */
export interface Fx3dEffect {
  /** Where it makes its particles (a Vector3). */ readonly pos: Loose;
  /** Moves it. */ at(p: Fx3dPos): Fx3dEffect;
  /** Stops it making new particles; the ones flying finish. */ stop(): Fx3dEffect;
  /** Takes it and its particles away at once. */ remove(): void;
}
/** 3D text, 3D particle effects and extra screen effects (lazy). All of it draws on WebGL and on WebGPU. */
export type ImpactSurface = 'metal' | 'stone' | 'wood' | 'glass' | 'dirt' | 'grass' | 'gravel' | 'sand' | 'snow' | 'mud' | 'water' | 'ice' | 'cloth' | 'body' | 'plastic' | 'rubber' | 'leaves' | 'carpet';
export type WeaponKind = 'pistol' | 'revolver' | 'smg' | 'shotgun' | 'rifle' | 'sniper' | 'launcher' | 'grenade' | 'bat' | 'pipe' | 'wrench' | 'baton'
  | 'sword' | 'longsword' | 'dagger' | 'axe' | 'mace' | 'spear' | 'staff' | 'shield' | 'bow' | 'arrow' | 'quiver';
/** The weapons with numbers in gs.combat's ARSENAL (an arrow and a quiver are only things to see). */
export type ArsenalKind = Exclude<WeaponKind, 'arrow' | 'quiver'>;
export interface Fx3dPart {
  /**
   * Sharp text inside the 3D world: scores over heads, signs, labels. size: the height of a capital letter in world
   * units; font: 'regular' | 'bold' | 'pixel', any gs.fonts name, or [name, weight]; outline: its width in world units;
   * maxWidth wraps at spaces; face: true always faces the camera.
   */
  text3d(str: string, o?: { size?: number; color?: Loose; font?: 'regular' | 'bold' | 'pixel' | FontName | [FontName, number]; align?: 'left' | 'center' | 'right'; outline?: number; outlineColor?: Loose; maxWidth?: number; face?: boolean }): Text3d;
  /** Particle effects for one scene: fx = new Particles3D(view.scene), then fx.update(dt) every frame. seed: the same particles every time (replays). In a Next Gen view, fire, explosions and sparks light what is round them and soft dots take the lamps' light (lights: false for neither). */
  Particles3D: new (scene: Loose, o?: { seed?: number | null; lights?: boolean }) => {
    /** Your own effect: life, speed and size are [min, max]; colors [from, to]; rate a second, burst at the start; glow: false for soft dots like smoke. */
    make(pos: Fx3dPos, o?: { life?: number | [number, number]; speed?: number | [number, number]; size?: number | [number, number]; colors?: Loose[]; rate?: number; burst?: number; loop?: boolean; duration?: number; shape?: 'point' | 'sphere' | 'cone'; radius?: number; angle?: number; up?: boolean; /** A cone points this way. */ dir?: Fx3dPos; gravity?: number; glow?: boolean; shrink?: boolean; grow?: boolean; fade?: boolean }): Fx3dEffect;
    /** A flame that keeps burning (in a Next Gen view, a wavering light that follows it). */ fire(pos: Fx3dPos, o?: { size?: number; color?: Loose; end?: Loose }): Fx3dEffect;
    /** Rising smoke (keeps going). */ smoke(pos: Fx3dPos, o?: { size?: number; color?: Loose }): Fx3dEffect;
    /** A quick shower of sparks (and a quick flash of light; light: false for none). */ sparks(pos: Fx3dPos, o?: { color?: Loose; count?: number; power?: number; light?: boolean }): Fx3dEffect;
    /** An explosion: fire, smoke and sparks, and a flash of light. */ boom(pos: Fx3dPos, o?: { size?: number }): Fx3dEffect;
    /** Twinkly magic (keeps going). */ magic(pos: Fx3dPos, o?: { color?: Loose; end?: Loose }): Fx3dEffect;
    /** Falling snow over an area round pos (keeps going). */ snow(pos: Fx3dPos, o?: { area?: number; rate?: number }): Fx3dEffect;
    /** How many particles are flying now. */ readonly count: number;
    update(dt: number): void;
    /** Takes every effect and particle away. */ clear(): void;
    dispose(): void;
  };
  /**
   * What a shot does where it lands and what a gun throws out: hits that look and sound of what was hit (sparks off metal, dust and chips off
   * stone, splinters off wood, glints off glass, dirt, sand, a splash on water, a puff off cloth and people: no blood) with a mark left on
   * the surface, muzzle flashes that light a Next Gen scene, and spent cases that bounce (on the game's World3D, else y = 0) with a tinkle.
   * What was hit is read from the mesh (as gs.sound.Foley reads it) unless surface says. Make it in make(); clear() in reset(); update(dt).
   */
  Impacts: new (view: Loose, o?: { particles?: Loose; marks?: boolean; holes?: number; sounds?: boolean; cases?: number; link?: boolean }) => {
    /** hit: a World3D ray's hit, or { point, normal, mesh }; power 1 a rifle round; from: where the shot came from. Returns the surface. */
    hit(hit: { point: Fx3dPos; normal?: Fx3dPos; mesh?: Loose; thing?: Loose }, o?: { surface?: ImpactSurface; power?: number; from?: Fx3dPos; mark?: boolean; sound?: boolean }): ImpactSurface;
    /** A muzzle flash at `at` pointing along dir (kind: the weapon, for its size and colour). */
    muzzle(at: Fx3dPos, dir: Fx3dPos, o?: { kind?: WeaponKind | string; size?: number }): Loose;
    /** A spent case out of eject (a weapon's points.eject, or a point with right): kind 'small' | 'rifle' | 'shell' or the weapon's. */
    shell(eject: Loose, o?: { kind?: 'small' | 'rifle' | 'shell' | WeaponKind; right?: Fx3dPos; speed?: number }): Loose | null;
    /** What a mesh is made of, as a hit reads it ('stone' when nothing says). */
    surfaceOf(mesh: Loose): ImpactSurface;
    cases: Loose[]; fx: Loose;
    update(dt: number): Loose; clear(): Loose; dispose(): void;
  };
  /** A glowing edge round things (Next Gen views). pass.selectedObjects = [...] changes them; pass.remove() takes it off. */
  outline(view: Loose, objects: Loose[], o?: { color?: Loose; hidden?: Loose; strength?: number; thickness?: number; pulse?: number }): { selectedObjects: Loose[]; edgeStrength: number; edgeThickness: number; edgeGlow: number; pulsePeriod: number; visibleEdgeColor: Loose; hiddenEdgeColor: Loose; remove(): void; [k: string]: Loose };
  /** A digital glitch (Next Gen views): const g = glitch(view); a moment later g.remove(). */
  glitch(view: Loose, o?: { wild?: boolean }): { goWild: boolean; remove(): void; [k: string]: Loose };
  /** Motion trails (Next Gen views). damp 0..1: how long they linger (pass.damp = .9 changes it). */
  trails(view: Loose, damp?: number): { damp: number; remove(): void; [k: string]: Loose };
  /** Depth of field (Next Gen views): things `focus` units away are sharp. f.focus = 4 moves it, f.remove() turns it off. */
  focus(view: Loose, o?: { focus?: number; aperture?: number; maxblur?: number }): { focus: number; remove(): void };
  /** Big chunky pixels (Next Gen views). size in screen pixels (pass.size = 8 changes it). */
  pixelate(view: Loose, size?: number): { size: number; remove(): void; [k: string]: Loose };
  loadFx3d(): Promise<Loose>;
  /** Little things that float up and fade: hearts, a sleepy z, stars, a question mark. burst(at, { kind, n, colour, size, spread, rise }); update(dt). scale: the game's scale (1: a pet a few cm tall). */
  Floaties: new (scene: Loose, o?: { scale?: number; pool?: number }) => { burst(at: XYZ, o?: { kind?: 'heart' | 'z' | 'star' | 'what'; n?: number; colour?: string; size?: number; spread?: number; rise?: number }): void; update(dt: number): void; clear(): void; dispose(): void; readonly flying: number };
}
export type RigMode = 'chase' | 'shoulder' | 'first' | 'top' | 'side' | 'orbit' | 'rail' | 'fixed';
export interface CameraPart {
  CameraRig: new (view: Loose, o?: { mode?: RigMode; distance?: number; height?: number; side?: number; look?: number; lag?: number; lead?: number; fov?: number; /** What the camera stays this side of: meshes, or a World3D (its still things, one ray). Left out: the physics world the game made; false: nothing. */ walls?: Loose[] | Loose | false; link?: boolean; pitchMin?: number; pitchMax?: number; rail?: Loose; at?: Loose }) => {
    yaw: number; pitch: number; mode: RigMode;
    update(dt: number, target: Loose): Loose; to(mode: RigMode, sec?: number, o?: Loose): Loose; set(o: Loose): Loose;
    shake(amount?: number): Loose; kick(deg?: number, sec?: number): Loose; forward(out?: Loose): Loose; right(out?: Loose): Loose;
    /** A shot's recoil: the view punched up by pitch radians (and yaw sideways); keep of it stays in yaw and pitch (the aim climbs), the rest holds recoilHold s and comes back. */
    recoil(pitch?: number, yaw?: number, o?: { keep?: number }): Loose;
    /** A landing from a fall at speed m/s: the eye dips (found by itself in first person). */
    land(speed?: number): Loose;
    /** The FOV narrows to fovAim while aiming (0..1 or true) and widens by fovSprint while running. */
    aiming: boolean | number; sprinting: boolean;
    /** The stride's phase (first person bobs with it), whether the target is on the ground, the fall speed of a landing this frame (else 0), the target's velocity. */
    readonly step: number; readonly grounded: boolean; readonly landed: number; readonly vel: Loose;
  };
  /**
   * A gun held in first person that moves like a real one: springs for a shot's kick (back, up, twist, roll), lagging the head's turns,
   * swaying with steps, dipping on landing, lowered to run, raised to aim with the model's own sight (gs.models.weapon points.sight) on the
   * middle, kept its size on screen as the view zooms. Finds the CameraRig; a gs.combat Loadout made in the same card kicks, draws and
   * reloads it by itself. kind: whose kick ('pistol', 'revolver', 'smg', 'rifle', 'shotgun', 'sniper', 'launcher').
   */
  GunRig: new (view: Loose, model?: Loose | null, o?: { kind?: string; kick?: GunKick; /** [x, y, z] in front of the eye at the hip. */ hip?: number[]; /** [x, y, z] when aiming (from the model's sight if left out). */ ads?: number[]; sway?: number; bob?: number; inertia?: number; /** The FOV the gun was posed at (the camera's when made). */ fov?: number; keepSize?: boolean; /** An HDView's edges go soft as it aims (v.aiming). */ soften?: boolean; rig?: Loose | false; link?: boolean }) => GunRigT;
  /** A spring worked out exactly (the same at any frame rate): freq Hz, damp (1 no overshoot, below a bounce). */
  Spring: new (o?: { freq?: number; damp?: number; x?: number; target?: number }) => { x: number; v: number; target: number; freq: number; damp: number; push(v: number): Loose; set(x: number): Loose; update(dt: number, target?: number): number; shove(peak: number): Loose };
  /** Each kind's kick at the hip (aiming takes a little under half). */
  KICK: Record<string, GunKick>;
}
/** A shot's kick on a held gun: back and up in metres, rise, twist and roll in radians, view: the eye's punch up in radians. */
export interface GunKick { back: number; rise: number; twist: number; roll: number; up: number; view: number }
export interface GunRigT {
  /** The group in front of the camera the model sits in. */ root: Loose; model: Loose | null; kind: string; hip: number[]; ads: number[];
  /** Raised to the eye (eased in), and lowered to run. */ aiming: boolean; sprinting: boolean;
  /** Puts another model in the hands (and another kind's pose and kick): the one before. */ hold(model: Loose, kind?: string | null): Loose;
  /** A shot: the kind's kick (strength 1; kind: another kind's), and the eye's punch on the rig. */ fire(strength?: number, kind?: string | null): GunRigT;
  land(speed?: number): GunRigT; /** Brought up from below (a draw or a switch). */ draw(): GunRigT; /** Tipped over and lowered for a reload of secs seconds. */ reload(secs?: number): GunRigT;
  update(dt: number): GunRigT; dispose(): void;
}
/** 3D paths from your level meshes (lazy). */
export interface Nav3dPart {
  NavMesh3D: new (objects: Loose | Loose[], o?: { radius?: number; height?: number; climb?: number; slope?: number; cell?: number; maxEdge?: number }) => {
    path(a: Loose, b: Loose): Loose[]; reachable(a: Loose, b: Loose): boolean; closest(p: Loose): Loose; random(p?: Loose, radius?: number): Loose | null;
    crowd(o?: { max?: number; maxRadius?: number }): { add(p: Loose, o?: { speed?: number; radius?: number; height?: number; accel?: number; separation?: number }): Loose; update(dt: number): Loose };
    destroy(): void;
  };
  loadNav3D(): Promise<Loose>; nav3DReady(): boolean;
}
export interface CharactersPart {
  lookAt(obj: Loose, target: Loose | null, dt?: number, o?: { max?: number; up?: number; speed?: number }): Loose;
  reach(upper: Loose, lower: Loose, target: Loose, o?: { pole?: Loose; length?: number; end?: Loose }): boolean;
  Steps: new (o?: { feet?: [number, number][]; stride?: number; lift?: number; time?: number; lead?: number; ground?: ((x: number, z: number) => number) | null }) => { feet: { pos: Loose; lifting: number; landed: boolean }[]; update(dt: number, body: Loose): Loose };
  Wobble: new (o?: { stiffness?: number; damping?: number }) => { value: number; hit(amount?: number): Loose; update(dt: number): Loose };
  /** Blend shapes on a mesh eased together, blinking by itself, lip sync to gs.sound.say. */
  Face: new (mesh: Loose, o?: { blinkEvery?: number; speed?: number }) => FaceT;
  /** Adds blend shapes to a geometry: fn sets out to how far each rest point p moves. */
  shapes(geo: Loose, fns: Record<string, (p: Loose, out: Loose) => void>): Loose;
  /** Mouth shapes over time for a line of speech. */
  visemes(text: string, o?: { rate?: number }): { t: number; ch: string; open: number; wide: number; round: number }[] & { end: number };
  FACE_SHAPES: string[];
  /** How a line of dialogue is meant, read from its words on the device: feeling, stress, question, doubt, no, yes, hesitation (cheap; the last 64 kept). */
  readLine(text: string): LineReading;
  /**
   * People who react physically: one for each character on a gs.poses rig (figure(), person(), gs.models.human()).
   * It flinches where it is hit, steps to keep its balance when shoved, puts its hands out against a wall it
   * runs into, goes down as a jointed ragdoll (with `world`, a gs.physics3d World3D; acted without) and gets up.
   * Call update(dt) each frame after rig.update(dt), and steer the character only while `busy` is false.
   */
  Reactions: new (body: Loose, o?: ReactionsOptions) => ReactionsT;
  /**
   * Things carried on the body and drawn to the hand: a sword at the hip, a greatsword or a shield on the back, a quiver, a dagger at the belt.
   * add(name, thing, spot, { grip, along, face, hand, held, sheath }) puts it at a spot (SPOTS, or your own); draw(name) sends the hand to it,
   * takes it and brings it round into the hand, sheathe(name) puts it back; update(dt) after rig.update() each frame. On a gs.models.human the
   * hand closes round the grip. A thing's own frame: its grip at `grip`, its length along `along` (+y), its flat along `face` (+z).
   */
  Carry: new (person: Loose, o?: { spots?: Record<string, CarrySpot>; time?: number }) => CarryT;
  /** Where things are carried: hipL, hipR, back, backL, shield, quiver, bow, belt. */
  SPOTS: Record<string, CarrySpot>;
  /**
   * A person's body as solid rods (trunk, seat, thighs, shins, arms, head; the ones the cloth goes round), to keep what is posed by hand
   * out of what is solid: acted falls and key poses out of walls (keepOut), the way with room to go down in (room), and a held gun or
   * sword out of its holder and out of walls (keepOff; weapon.wield does it by itself). The world is the game's gs.physics3d World3D,
   * found by itself, and what in it stands still.
   */
  Solid: new (person: Loose, o?: { world?: Loose | false; pad?: number; head?: boolean; link?: boolean }) => SolidT;
}
export interface CarrySpot { bone: string; /** where the grip sits, in the person's own space as they stand (1.8 m, facing +z, the left at +x) */ at: P3; /** which way its length points */ dir: P3; /** which way its flat faces */ face: P3; /** the hand that draws it */ hand?: 'L' | 'R' }
export interface CarryT {
  person: Loose; things: Record<string, Loose>; readonly busy: boolean;
  add(name: string, thing: Loose, spot: string | CarrySpot, o?: { grip?: P3; along?: P3; face?: P3; hand?: 'L' | 'R'; held?: { at: P3; dir: P3; face: P3 }; /** a scabbard that stays on the body: true (sized to the thing) or its size */ sheath?: boolean | { length?: number; radius?: number; colour?: string };
    /** held in both hands once drawn (a gs.models.weapon made for two: a spear, a staff, a longsword, has it by itself), the other hand at fore */ both?: boolean; fore?: P3 }): Loose;
  /** The hand goes to it, takes it ('grab') and brings it round ('drawn'). false if it is already in hand or that hand is busy. */
  draw(name: string, o?: { time?: number }): boolean;
  sheathe(name: string, o?: { time?: number }): boolean;
  /** Straight to the hand or the spot, no reach (a round's start). */
  set(name: string, where: 'hand' | 'spot'): boolean;
  /** The name of what is in a hand, or null. */
  held(hand?: 'L' | 'R'): string | null;
  on(ev: 'grab' | 'drawn' | 'stowed', fn: (e: { name: string; to?: string }) => void): CarryT;
  update(dt: number): void;
  clear(): void;
}
export interface SolidRod { a: [number, number, number]; b: [number, number, number]; r: number; rb: number; part: 'trunk' | 'seat' | 'thigh' | 'shin' | 'arm' | 'fore' | 'head' }
export interface SolidT {
  person: Loose; readonly rods: SolidRod[]; readonly world: Loose | null;
  /** The rods where the bones are now. */
  update(): SolidT;
  /** Puts the person back out of the world's still things after rig.update() (moves person.position): how far, or null if clear. up: false only along the ground; most: metres at most; ground: false leaves the ground out (a game that fits feet itself). */
  keepOut(o?: { world?: Loose; up?: boolean; most?: number; ground?: boolean; tries?: number }): { x: number; y: number; z: number } | null;
  /** Metres clear that way ({ x, z } or [x, z]; with y too) from the hips, up to length: for picking which way to go down. */
  room(dir: XYZ | { x: number; z: number; y?: number } | number[], length?: number, o?: { world?: Loose; r?: number; heights?: number[] }): number;
  /** Turns a held thing about pivot as little as it takes to get it out of this body (but the parts in skip) and out of walls: the turn made (radians). local: pivot in the thing's own space; ahead: only the longer side of the pivot; from, to, r: the line through it to test (default from its shape). */
  keepOff(thing: Loose, o?: { pivot?: XYZ | number[] | null; local?: boolean; from?: XYZ | number[]; to?: XYZ | number[]; r?: number; skip?: string[]; ahead?: boolean; world?: Loose; walls?: boolean; most?: number; tries?: number }): number;
  /** The box round every rod. */
  bounds(pad?: number): { lo: XYZ; hi: XYZ };
}
export interface ReactionsOptions {
  /** A gs.physics3d World3D: falls are a jointed ragdoll in it. Left out: the one the game made; false, or none made: falls are acted. */
  world?: Loose | null | false;
  /** false: it keeps to itself (it finds nothing else the game made, and is not found). */ link?: boolean;
  /** The World3D mover that walks the character: staggering respects walls, and it is put back where the body gets up. */
  mover?: Loose | null;
  /** Floor height at (x, z), for uneven ground and edges to fall off (-Infinity: a pit). */
  ground?: ((x: number, z: number) => number) | null;
  /** What it can run into (as gs.sound.Ears takes: a World3D, a City, a function...). Default: the world. */
  level?: SoundLevel | null;
  /** How hard it is to knock over: 1 a person, 2 a brute, .5 someone already hurt. */
  steady?: number;
  /** Seconds it lies before getting up by itself (Infinity: only when told). Default 1.4. */
  rest?: number;
  /** false: no bracing against walls. */
  walls?: boolean;
  rig?: Loose;
}
export interface ReactionsT {
  /** true while the character is not the game's to steer (staggering, falling, down or getting up). */
  readonly busy: boolean;
  /** true while it lies on the ground. */
  readonly down: boolean;
  state: 'steady' | 'stagger' | 'falling' | 'down' | 'rising';
  /** true for one frame: a recovery step landed; it hit the ground (impact: metres a second); it is back on its feet. */
  stepped: boolean; landed: boolean; rose: boolean; impact: number;
  limp: boolean; steady: number; rest: number;
  /** The ragdoll while there is one (parts, part(name), push, hit, drive, relax). */
  doll: Loose | null;
  /** A blow: push is the change of speed it would give the body (metres a second, world), at a world point (default the chest). Light: a flinch; harder: a stagger; harder still, or at the legs: a fall. */
  hit(push: number[] | XYZ, at?: number[] | XYZ | null): ReactionsT;
  /** Thrown by an explosion at point: strength is metres a second at the centre, nothing at radius. */
  blast(point: number[] | XYZ, strength?: number, radius?: number): ReactionsT;
  /** The legs caught on something: a stumble, or a fall at a run. dir: a world direction (default: the way it is going). */
  trip(dir?: number[] | XYZ | null): ReactionsT;
  /** Goes down now. limp: nobody in it (knocked out, shot): it stays down until getUp({ revive: true }). */
  fall(push?: number[] | XYZ | null, o?: { limp?: boolean }): ReactionsT;
  /** Arms up against something coming from a world point, for some seconds. */
  brace(from?: number[] | XYZ | null, seconds?: number): ReactionsT;
  getUp(o?: { revive?: boolean }): ReactionsT;
  /** Stands it up at once, steady (a new round). */
  reset(): ReactionsT;
  /** Each frame, after rig.update(dt). */
  update(dt: number): ReactionsT;
}
/** gs.sound.say()'s options. */
export interface SayOptions { pitch?: number; rate?: number; volume?: number; lang?: string | string[]; voice?: SayVoice | null; onWord?: (at: number) => void; size?: number | null; fx?: SayFx | null; respell?: Record<string, string> | null; lively?: number | null; fresh?: boolean; casual?: number; after?: SayAfter | null; mood?: SayMood | null; take?: number | null; effort?: number | null; breaths?: number | null; sounds?: boolean; /** Sung on a tune (built-in voice): [midi, at, len] a syllable (syllables()), at and len in seconds from the line's start. */ sing?: SayTune | null }
export type SayTune = Array<[number, number, number] | { midi: number; at: number; len: number }> | { notes: Array<[number, number, number] | { midi: number; at: number; len: number }>; vibrato?: number };
/** A mouth for a line as it is heard: level how open (0..1, from the sound), hiss (0..1: s, f, sh), at the place in the text being said, heard: its first sound has played. */
export interface SayHeard { level: number; hiss: number; at: number; heard: boolean; /** The voice's pitch now (Hz; 0 unvoiced, or where it isn't known: only the built-in voice gives it). */ pitch: number }
/** gs.sound.say()'s promise (true once it was said), and heard(): its mouth now, or null where the phone's voice says it. */
export type SaidLine = Promise<boolean> & { heard(): SayHeard | null };
export interface FaceT {
  blinkEvery: number; readonly talking: boolean;
  set(name: string, amount?: number): FaceT;
  /** Says it with the mouth following the sound (shut until it is heard). onStart: once, when its first sound is heard. */
  say(text: string, o?: SayOptions & { onStart?: () => void }): SaidLine;
  hush(): FaceT; mouth(level: number | null): FaceT; blink(): FaceT; update(dt: number): FaceT;
}
/** What a gs.models.human() person's face can be set to. */
export type LiveShape = 'open' | 'wide' | 'round' | 'smile' | 'frown' | 'surprise' | 'blink' | 'squint' | 'sad' | 'angry' | 'wince' | 'winkL' | 'winkR' | 'disgust' | 'fear' | 'contempt' | FaceMove;
/** The 51 single movements of a face that face capture records (ARKit's names, all but the tongue's; Left and Right are the person's own): face.set(move, 0..1) on a gs.models.human() person. */
export type FaceMove = 'browDownLeft' | 'browDownRight' | 'browInnerUp' | 'browOuterUpLeft' | 'browOuterUpRight' | 'cheekPuff' | 'cheekSquintLeft' | 'cheekSquintRight'
  | 'eyeBlinkLeft' | 'eyeBlinkRight' | 'eyeLookDownLeft' | 'eyeLookDownRight' | 'eyeLookInLeft' | 'eyeLookInRight' | 'eyeLookOutLeft' | 'eyeLookOutRight' | 'eyeLookUpLeft' | 'eyeLookUpRight'
  | 'eyeSquintLeft' | 'eyeSquintRight' | 'eyeWideLeft' | 'eyeWideRight' | 'jawForward' | 'jawLeft' | 'jawOpen' | 'jawRight' | 'mouthClose' | 'mouthDimpleLeft' | 'mouthDimpleRight'
  | 'mouthFrownLeft' | 'mouthFrownRight' | 'mouthFunnel' | 'mouthLeft' | 'mouthLowerDownLeft' | 'mouthLowerDownRight' | 'mouthPressLeft' | 'mouthPressRight' | 'mouthPucker' | 'mouthRight'
  | 'mouthRollLower' | 'mouthRollUpper' | 'mouthShrugLower' | 'mouthShrugUpper' | 'mouthSmileLeft' | 'mouthSmileRight' | 'mouthStretchLeft' | 'mouthStretchRight'
  | 'mouthUpperUpLeft' | 'mouthUpperUpRight' | 'noseSneerLeft' | 'noseSneerRight';
/**
 * The face of a gs.models.human() person (person.face): what gs.characters.Face takes (set, say, mouth, blink, blinkEvery), on a sculpted head with bones for
 * the eyes, the upper lids, the brows, the jaw and the corners of the mouth. It blinks by itself, and its eyes keep to a spot in the world while the head
 * moves and jump to a new one now and then. The rig steps it with the body, close up only, so there is no update() to call.
 */
/**
 * A gs.models.human person breathing (person.breath): the front of the rib cage and the belly rise and fall about fifteen times a minute at rest,
 * the belly more in a man and the chest a little more in a woman; faster and deeper after running, back to rest over half a minute or so; a heavy
 * belly lags a moment behind the hips in a stride or a landing and settles. It runs by itself (the rig steps it); close up only.
 */
export interface BreathT {
  /** false holds the breath (a held breath before a shot, a body on the ground); true breathes. */
  on: boolean;
  /** How out of breath, 0 at rest .. 1 after a sprint: it rises while running and falls back by itself; set it for a scene that wants a winded person. */
  puff: number;
  /** Back to rest, as made. */
  still(): BreathT;
  /** One deep, slow breath now: a sigh (person.idle sighs now and then by itself). */
  sigh(): BreathT;
}
/**
 * How wet, muddy, dusty and snowy a gs.models.human person is (person.grime), drawn on WebGPU on their clothes and skin, on top of what the weather
 * does under the open sky by itself. Rain soaks a person from the head and shoulders down (cloth much darker, leather a little darker and shiny,
 * skin glistening) and wet dries over a few minutes; mud splashes up the boots and legs (gs.outdoors Marks: marks.watch(person) adds it a step at a
 * time in mud, and sand dusts them); snow lies on what faces up and melts. Each 0..1.
 */
export interface GrimeT {
  /** Soaked (1: fell in a river); dries by itself over a few minutes. */
  wet: number;
  /** How far up the legs the mud has splashed (1: to mid-thigh); stays until clean(). */
  mud: number;
  /** Dust over the lower body most; stays until clean(). */
  dust: number;
  /** Snow on the shoulders, the hat and the tops of the arms; melts over a couple of minutes. */
  snow: number;
  /** A step in something that marks (gs.outdoors Marks does it for a watched person): kind 'mud' | 'sand' | 'dust', depth of the print in metres. */
  soil(kind: string, depth?: number): GrimeT;
  /** Clean and dry. */
  clean(): GrimeT;
}
/**
 * A gs.models.human person standing about (person.idle), over the rig's own standing pose, close up, with nothing to call: now and then a fidget
 * (the shoulders rolled, the neck stretched, a look down, a sigh, a swallow, a hand shaken out, a look about); where the eyes go (person.face.look)
 * the head follows a moment later and, for a thing further round than a right angle, the body; glances at noises and at things that hurry past;
 * and gestures by name.
 */
export interface IdleT {
  /** false: no fidgets, glances or turning of the head by itself (gestures still play). */
  on: boolean;
  /** How much of a look the head and body take (1); 0 leaves the head to the game (the eyes still look). An upper-body pose (aim) takes it over by itself. */
  turn: number;
  /** Seconds between fidgets, about (6); 0 for none. */
  every: number;
  /** A fidget now: 'shoulders' | 'neck' | 'down' | 'sigh' | 'swallow' | 'hand' | 'look'; none: one chosen as by itself. */
  fidget(name?: string): IdleT;
  /** A glance at a point or an Object3D: the eyes at once, the head a moment after, held hold seconds (1.6), then back to what the eyes were on. */
  notice(thing: [number, number, number] | { x: number; y: number; z: number } | Loose, o?: { hold?: number }): IdleT;
  /** Glances at the fresh noises of a gs.senses Noises (its x, y are x, z here; heard within loud / 6 metres); height: the y they are at (1), or (x, z) => y. */
  listen(noises: Loose, o?: { height?: number | ((x: number, z: number) => number) }): IdleT;
  /** Glances at a thing that hurries past: within near metres (8), faster than fast metres a second (1.5). */
  watch(thing: Loose, o?: { near?: number; fast?: number }): IdleT;
  /**
   * A gesture: 'nod' | 'shake' (the head) | 'shrug' | 'wave' | 'point' (at: where) | 'hips' (hands on the hips) | 'cross' (arms crossed); null ends a held one.
   * hold: true stays at its fullest until gesture(null) or another (hips and cross always do; a wave goes on waving).
   */
  gesture(name: 'nod' | 'shake' | 'shrug' | 'wave' | 'point' | 'hips' | 'cross' | 'pocket' | 'pockets' | 'phone' | 'cup' | 'watch' | null, o?: { hold?: boolean; at?: [number, number, number] | Loose; side?: 'L' | 'R' }): IdleT;
  /** The gesture playing, or null. */
  readonly doing: string | null;
  /** Back to rest: no fidget, glance or gesture. */
  stop(): IdleT;
}
/**
 * A gs.models.human person acting what they say and listening (person.act), close up, with nothing to call: each line said through the
 * face is read for how it is meant (gs.characters.readLine) and played as it is heard: the brows with the voice's pitch and on the
 * stressed words (down in anger), a nod on each stressed word, bigger as it gets louder, a tilted head and lifted brows at a question,
 * a shrug at a doubt, a small shake at a no, a nod at a yes, the line's feeling on the face, and the eyes away now and then as a phrase
 * starts (up to think, down in sorrow). One whose eyes are on someone speaking nods now and then, blinks at the ends of phrases, lifts
 * the brows at a question and shows a little of the speaker's feeling.
 */
export interface ActT {
  /** false: no acting (the face and body as they were: eyes, mouth and the game's own moods only). */
  on: boolean;
  /** How big it all is (1): .5 a quiet, held-in person, 1.5 a big one. */
  amount: number;
  /** false: no nods, blinks or feeling while someone else speaks. */
  listens: boolean;
  /** True while this person is saying a line. */
  readonly speaking: boolean;
  /** The feeling on the face now (a face shape: smile, angry, sad, fear, surprise) and how much of it. */
  readonly mood: string | null; readonly moodA: number;
  /** Back to rest. */
  stop(): ActT;
}
/** How a line is meant (gs.characters.readLine): read from its words on the device, with rules (not a learned model). */
export interface LineReading {
  text: string;
  /** The feeling: a voice's mood name (happy, angry, sad, scared) or surprise; null for calm. */
  mood: 'happy' | 'angry' | 'sad' | 'scared' | 'surprise' | null;
  /** The face shape for it: smile, angry, sad, fear, surprise. */
  face: string | null;
  /** How strong, 0..1. */
  amount: number;
  /** Each feeling's score. */
  score: Record<'happy' | 'angry' | 'sad' | 'scared' | 'surprise', number>;
  /** Where in the text each is said ([places]), or false: a question (near its end), a hesitation, a doubt, a no, a yes. */
  ask: number[] | false; think: number[] | false; doubt: number[] | false; deny: number[] | false; agree: number[] | false;
  /** The stressed words: from at to end in the text, w 0..1. */
  stress: { at: number; end: number; w: number }[];
  /** Where each phrase ends in the text. */
  phrases: number[];
  /** How loud it is written (marks and capitals), 0..1. */
  loud: number;
}
export interface LiveFaceT extends FaceT {
  set(name: LiveShape, amount?: number): LiveFaceT;
  /** The eyes onto a point in the world, or an Object3D (followed as it moves); null lets them wander again. Each eye turns by itself, as far as eyes do (about 30 degrees to either side): turn the head yourself for more. */
  look(target: [number, number, number] | { x: number; y: number; z: number } | Loose | null): LiveFaceT;
  /** true (as made): eyes on a look() target move as real ones do: tiny jumps while they hold it, now and then a glance away and back, and
   *  on a person's head (or a person) from one of its eyes to the other and now and then to its mouth. false: they hold the very point. */
  scan: boolean;
  /** Eyes screwed shut and the mouth pulled back for a moment, as at a blow (gs.characters.Reactions does it by itself). amount 0..1 (1), seconds (.3). */
  wince(amount?: number, seconds?: number): LiveFaceT;
  /** true: awake whatever; false: eyes closed and still; null (as made): awake unless the head lies over, low down (a body on the ground). */
  awake: boolean | null;
  /** Where the eyes are turned, in the head's own terms (radians): yaw to the person's left, pitch down. */
  readonly yaw: number; readonly pitch: number;
  /** The nostrils widen a little on each breath (true); false stills them. */
  breathe: boolean;
  /** Blood in the face, 0..1 (a real face's skin draws it, on WebGPU): flushed cheeks, nose and ears, coming on over a second or two and going over a few
   *  (shy, caught out, furious). Anger flushes by itself, and so does hard work (the breath's puff, over half a minute, with a sweat sheen). */
  flush: number;
  /** Pale, 0..1: the red gone from the face (fear does it by itself). */
  pale: number;
}
/** Thousands of flockers: on the graphics chip (WebGPU compute) where the phone can, else the CPU. */
export declare class Swarm {
  constructor(o?: { count?: number; w?: number; h?: number; speed?: number; sight?: number; separate?: number; align?: number; cohere?: number; wander?: number; edges?: 'wrap' | 'bounce'; seed?: number; gpu?: boolean | 'auto' });
  readonly count: number; living: number; gpu: boolean;
  x: Float32Array; y: Float32Array; vx: Float32Array; vy: Float32Array; alive: Uint8Array;
  speed: number; sight: number; separate: number; align: number; cohere: number; wander: number; edges: 'wrap' | 'bounce';
  /** Resolves true once it's moving on the GPU (false if it stays on the CPU). */
  ready: Promise<boolean>;
  /** Towards (x, y) this frame; strength < 0 pushes away. Up to 8 a frame. */
  pull(x: number, y: number, o?: { strength?: number; radius?: number }): this;
  obstacle(x: number, y: number, r: number): this; clearObstacles(): this;
  kill(i: number): this; revive(i: number, x: number, y: number): this; place(i: number, x: number, y: number): this;
  angle(i: number): number;
  /** Living ones within r of (x, y), as indices. */
  near(x: number, y: number, r: number): number[];
  /** 0 (all over) to 1 (all heading one way). */
  order(): number;
  update(dt: number): this; sync(): Promise<void>; dispose(): void;
  /** About how many this phone moves smoothly (8192 with the GPU, 2000 without). */
  static max(): number;
}
export type ActorRoute = readonly ({ x: number; y: number } | { x: number; z: number } | readonly [number, number])[];
export type ActorReport = void | null | string | ActorRoute | { decision?: string; route?: ActorRoute | null; blocked?: string; fallback?: string };
export interface ActorJobs<A> {
  /** Nearby actors get first choice of queries and a visual update every tick. Defaults to everyone. */
  near?(actor: A): boolean;
  wantsPerception?(actor: A): boolean;
  perceive?(actor: A, dt: number): ActorReport;
  wantsPath?(actor: A): boolean;
  path?(actor: A, dt: number): ActorReport;
  /** Visual work only. Elapsed includes skipped ticks. */
  show?(actor: A, elapsed: number): ActorReport;
}
export declare class ActorBudget {
  /** Maximum queries per tick (2 paths, 8 perception) and distant displays (16 every 4 ticks per actor). */
  constructor(o?: { name?: string; paths?: number; perception?: number; distant?: number; every?: number });
  /** One update per simulation tick. Each actor needs its own integer or short string id. */
  update<A extends { id: number | string }>(dt: number, actors: Iterable<A>, jobs: ActorJobs<A>): this;
  /** Change only how often distant actors are drawn. */
  detail(distant: number, every?: number): this;
  /** Forget all outstanding requests and start at tick zero. */
  clear(): this;
}
export interface AiPart {
  ActorBudget: typeof ActorBudget;
  Crowd: new (o?: { link?: boolean; budget?: ActorBudget; near?: (agent: Loose) => boolean; wantsPerception?: (agent: Loose) => boolean; perceive?: (agent: Loose, dt: number) => ActorReport }) => Loose;
  NavGrid: new (...a: Loose[]) => Loose; Brain: new (...a: Loose[]) => Loose; YUKA: Loose; Swarm: typeof Swarm; Tree: typeof Tree; Choose: typeof Choose
}

/** A behaviour tree (mistreevous MDSL text); agent gives each action and condition by name. Actions return Tree.ok, Tree.fail or nothing (still going). */
export declare class Tree {
  constructor(definition: string | object, agent: Record<string, (...a: Loose[]) => Loose>, o?: { seed?: number; /** Corrections (with see): true, or a gs.brains.Coach to keep them on the phone. */ coach?: boolean | Coach | null; /** Numbers about the moment, for the coach's examples (the same count every time). */ see?: (() => ArrayLike<number>) | null });
  static ok: string; static fail: string; static run: string;
  update(dt: number): this; reset(): this; readonly state: 'running' | 'ok' | 'failed'; path(): string[];
  /** The coach, when it was given one and a see. */
  readonly coach: Coach | null;
  /** "In a moment like this, do this": makes the built-in condition [Told, "Name"] true in moments like it, so give the tree a branch for it first: sequence { condition [Told, "Flee"] action [Flee] }. */
  correct(name: string): this;
  /** "Not that, in a moment like this": the action named (default: the one it last ran) fails at once in moments like it, and the tree goes on to its next branch. */
  avoid(name?: string): this;
  /** After update(): what the coach's examples changed this step, or null. */
  readonly told: { action: string; not: boolean } | null;
}
type Consideration = ((...a: Loose[]) => number) & { curve?: true };
/** Utility AI: the option whose considerations score highest (0..1, multiplied) wins; stick keeps the current pick a little longer. */
export declare class Choose {
  constructor(options: Record<string, Consideration | Consideration[] | { score: Consideration | Consideration[]; weight?: number }>, o?: { stick?: number; noise?: number; seed?: number; /** Corrections about what it picks: true, or a gs.brains.Coach to keep them on the phone. Then every consideration is read on each pick. */ coach?: boolean | Coach | null });
  pick(...a: Loose[]): string; scores: Record<string, number>; current: string | null;
  /** With coach: want.coach.correct('sleep') ("there, it should have wanted sleep"), want.coach.avoid(), want.coach.recalled. Its examples are about what the considerations read. */
  readonly coach: Coach | null;
  static linear: Consideration; static quad: Consideration; static root: Consideration; static invert: Consideration;
  static logistic(mid?: number, k?: number): Consideration; static step(at?: number): Consideration;
}

/** Tiny Brains: a small neural network (tanh hidden layers, softmax out). */
export declare class TinyNet {
  constructor(sizes: number[], seed?: number);
  readonly sizes: number[]; readonly shape: string; readonly length: number; w: Float32Array;
  /** Probabilities for inputs x (reused array). */
  run(x: ArrayLike<number>): Float32Array;
  /** Makes `toward` more likely for x by `amount` (negative: less likely). */
  learn(x: ArrayLike<number>, toward: number, amount: number, ran?: boolean): this;
  copy(): TinyNet;
  pack(): string;
  static unpack(s: string): TinyNet | null;
}
export interface BrainOptions {
  name?: string;
  inputs: number;
  actions: number | string[];
  hidden?: number[];
  /** The game's own simple AI: the brain starts by copying it. */
  teacher?(see: number[]): number | string;
  /** Hard rules: return the action to use instead (or the same one). */
  rules?(see: number[], action: number | string): number | string | void;
  /** react: seconds between decisions; perSecond: most changes of mind a second; minNoise: share of random choices. */
  limits?: { react?: number; perSecond?: number; minNoise?: number };
  /** The player's win rate to aim for (0.6). */
  target?: number;
  learn?: number;
  drift?: number;
  /** Shared learning: start from everyone's average brain (true). */
  share?: boolean;
  /** Even steps: each number's step scaled to its own recent steps (true). */
  even?: boolean;
  /** Learn the player's real win chance at each skill level and aim the skill at the target (true). */
  odds?: boolean;
  /** Personalities: one extra input each; brain.style switches; the teacher and rules get it as a third argument. */
  styles?: string[];
  /** A wind-up before it changes what it's doing, so the player can read it (brain.telling). */
  tells?: boolean | { windup?: number; unsure?: number };
  /** A starting brain from your own play (Shadow.pack() or the debug overlay's B key). */
  start?: string;
  /** Lean towards what this player finds fun, from the app's signals (true). */
  fun?: boolean;
  /** Start a fresh brain at the player's usual level, and add to the profile (true). */
  profile?: boolean;
  /** The maker's own corrections: spots where the right move is known, as [see, action] (or [see, action, false] where a move is wrong). They come with the game and stay through reset(). */
  corrections?: ([number[], number | string] | [number[], number | string, false])[];
  /**
   * Remember which move made things exciting in which kind of spot, learned at once from feel(), and lean on it.
   * Unset, it switches itself on once feel() follows most of its decisions (a game that rarely calls feel() stays as it
   * was); false never; true (or options) from the first decision. For games that call feel() on most decisions. margin: how much better a move must have gone, in typical
   * feel()s (.2); curious: share of decisions it tries a move it never made in a spot like this (0); erase: forget a
   * choice's moves when they keep being wrong the same way (true). It also keeps its trust per kind of disagreement
   * with the teacher. brain.remembered says when it changed a move.
   */
  memory?: boolean | { margin?: number; curious?: number; erase?: boolean };
}
/** A Tiny Brain that learns as you play, with guard rails. */
export declare class Brain {
  constructor(api: GameApi | null, opts: BrainOptions);
  net: TinyNet; skill: number; trust: number; winRate: number; steps: number;
  /** The last action (its name when actions is a list). */
  readonly action: number | string;
  /** Picks an action for what it sees (numbers about -1..1), every frame. Returns its index. */
  act(see: number[], dt?: number): number;
  /** A moment that made the round exciting (about -1..1). */
  feel(x?: number): void;
  /** End of a duel or round: did the player win? */
  result(playerWon: boolean): void;
  /** The player's learned chance of winning a round at a skill level (default: the current one). */
  winChance(skill?: number): number;
  /** Forgets what it learned. */
  reset(): this;
  /** The personality it's playing; set a name or a mix ({ bold: .7, sneaky: .3 }). */
  style: string | Record<string, number> | undefined;
  /** During a wind-up (tells): what it's about to do. */
  readonly telling: { action: number | string; left: number; t: number } | null;
  /** How torn its last decision was, 0..1. */
  unsure: number;
  /** How fun rounds have looked lately (-1..1), and its learned lean (-0.3..0.3). */
  fun: number; lean: number; rounds: number;
  /** Learns from a move someone showed it (teach by playing). */
  watch(see: number[], action: number | string, amount?: number): this;
  /**
   * "In this spot the right move was this": correct(see, action), or correct(action) for the spot it last
   * decided on. Kept as an example and counted from the next decision: one is a lean, a couple that agree
   * and it does that move in spots like them and nowhere else. The newest 12 per action are saved with the
   * brain. The limits, the randomness and the game's rules still apply.
   */
  correct(see: ArrayLike<number>, action: number | string): this;
  correct(action: number | string): this;
  /**
   * "In this spot, not that": avoid(see, action), avoid(action) for the spot it last decided on, or avoid()
   * for whatever it just did there. For a mistake where the right move isn't known. In spots like the
   * examples it makes its next best move.
   */
  avoid(see: ArrayLike<number>, action: number | string): this;
  avoid(action?: number | string): this;
  /** After act(): the correction that shaped the move it just chose ({ action, not: it leaned away, like: 0..1 how alike the spot was }), or null. */
  readonly recalled: { action: number | string; not: boolean; like: number } | null;
  /** After act(), with the memory option: the move its memory chose over the one it would have made ({ action, better: how much more exciting it expects, in typical feel()s }), or null. */
  readonly remembered: { action: number | string; better: number } | null;
  /** Forgets the corrections given while running (all, or one action's); the maker's own stay. */
  uncorrect(action?: number | string): this;
  /** Every correction it holds, as [see, action] ("not this": [see, action, false]); copy them into the corrections option to keep them in the game. */
  readonly corrections: ([number[], number | string] | [number[], number | string, false])[];
  /** How far it trusts its corrections, 0..2: full while they agree, less when examples close together name different moves. */
  readonly heed: number;
  /** The brain as text (for start). */
  pack(): string;
}
/** How this player plays, across every game (private, on the phone). */
export declare class Player {
  constructor(api: GameApi | null);
  readonly skill: number; readonly reaction: number; readonly aim: number;
  get(kind: string, fallback?: number): number; count(kind: string): number; note(kind: string, value: number): this; clear(): this;
}
/** A skill from 0 to 1 wherever a kit takes one: a number, or a Dial that follows the player. */
export type Skill = number | { valueOf(): number };
/**
 * The win-rate guard rail by itself, for an opponent that isn't a Brain (a search, a team, a director):
 * a number 0..1 that follows this player. Pass the dial wherever a kit takes a skill; call result() at
 * the end of each game or round.
 */
export declare class Dial {
  constructor(api: GameApi | null, opts?: DialOptions);
  constructor(opts?: DialOptions);
  name: string;
  /** The dial, 0..1 (within range). */
  skill: number;
  /** The player's win rate, smoothed, and the rate it steers to. */
  winRate: number; readonly target: number;
  /** Results seen. */
  rounds: number;
  valueOf(): number;
  /** The dial as a level 1..n (default 5). */
  level(n?: number): number;
  /** The end of a game or round: did the player win? true, false, 'draw', or 0..1 for how well they did. */
  result(playerWon: boolean | 'draw' | number): this;
  /** The player's learned chance of winning at a skill (default: the current one). */
  winChance(skill?: number): number;
  /** Forgets what it learned about this player. */
  forget(): this;
}
export interface DialOptions {
  /** Its name in the game's saved brains (default 'dial'): one per opponent. */
  name?: string;
  /** The share of games the player should win (default .6). */
  target?: number;
  /** Where it starts for a player with no profile yet (default .5). */
  start?: number;
  /** The lowest and highest it goes (default [.05, 1]). */
  range?: [number, number];
  /** Learn the player's real win chance at each skill (true). */
  odds?: boolean;
  /** Start at the player's usual level and add to their profile (true). */
  profile?: boolean;
}
/**
 * Corrections for anything that decides by rules, with no network to train: a kit's team or squad, a
 * Choose, a behaviour tree, your own if / else. The rules choose as usual; in spots like the examples
 * the coach says otherwise, and nowhere else. gs.sports.Team, gs.tactics.Squad, gs.ai.Choose and gs.ai.Tree
 * take one as `coach` (true makes one for the session) and feed it what they look at themselves.
 */
export declare class Coach {
  constructor(api: GameApi | null, opts?: CoachOptions);
  constructor(opts?: CoachOptions);
  name: string;
  /** What it looks at and what it can say. A kit given a coach does this itself. */
  shape(inputs: number, actions: string[] | number): this;
  /** The move to make on inputs `see`: `usual` (the rules' choice; or a list, best first, of the moves that can be made here), unless corrections in spots like this one say otherwise. */
  pick<T extends number | string>(see: ArrayLike<number>, usual: T | T[]): T;
  /** "In this spot the right move was this": for the spot it last picked on, or one of your own. A couple that agree make a rule in spots like them; one alone is a lean. */
  correct(action: number | string): this; correct(see: ArrayLike<number>, action: number | string): this;
  /** "In this spot, not that": avoid() is about what it last picked (so name the move when teaching the same thing twice). */
  avoid(action?: number | string): this; avoid(see: ArrayLike<number>, action: number | string): this;
  /** After pick(): the correction that shaped it, or null. */
  readonly recalled: { action: number | string; not: boolean; like: number } | null;
  /** Forgets the corrections given while running (all, or one action's); the maker's own stay. */
  uncorrect(action?: number | string): this;
  /** Every correction it holds, as [see, action] ("not this": [see, action, false]). */
  readonly corrections: ([number[], number | string] | [number[], number | string, false])[];
  /** How far it trusts its corrections, 0..2. */
  readonly heed: number;
  /** What its examples say about a spot, per action: above 0 towards it, below 0 away (null: nothing like it). Past 3 either way outweighs a rule. */
  lean(see: ArrayLike<number>): Float32Array | null;
}
export interface CoachOptions {
  /** Its name in the game's saved brains (default 'coach'): one per thing coached. */
  name?: string;
  /** How many numbers it looks at, and the moves it can say (names, or how many). Left out when a kit is given the coach. */
  inputs?: number; actions?: string[] | number;
  /** The maker's own corrections, as [see, action] (or [see, action, false] where a move is wrong). */
  corrections?: ([number[], number | string] | [number[], number | string, false])[];
  /** Keep what it is taught on the phone (true); false: this session only. */
  save?: boolean;
}
/**
 * Teach by example: show it a thing a few times under a name, and it says which name a new thing looks
 * like, or that it looks like none. For any list of numbers: a hand's shape (gs.vision Hands), a pose
 * (Body), a move made with the phone (gs.moves), a sound (gs.hear Sounds).
 */
export declare class Examples {
  constructor(api: GameApi | null, opts?: ExamplesOptions);
  constructor(opts?: ExamplesOptions);
  name: string;
  /** One more example of a name (the newest 12 of each are kept). False when the numbers aren't the length of the ones before. */
  add(name: string, numbers: ArrayLike<number>): boolean;
  /** Which name these numbers look like, or null when they look like none. sure: how clear of the other names and of "none" (0..1); like: how close to that name's examples (0..1). */
  guess(numbers: ArrayLike<number> | null, o?: { among?: string[] | null }): { name: string; sure: number; like: number } | null;
  /** Takes back the last example added (a bad take). */
  undo(): this;
  /** Forgets the examples given while running (all, or one name's); the maker's own stay. */
  forget(name?: string): this;
  /** The names it has examples of. */
  readonly names: string[];
  /** How many examples a name has (all of them when left out). */
  count(name?: string): number;
  /** Every example as text, for the start option. */
  pack(): string;
}
export interface ExamplesOptions {
  /** Its name in the game's saved brains (default 'examples'). */
  name?: string;
  /** What the numbers are, when they are one of the kits' shapes: sets spread and strict to suit. */
  of?: 'hand' | 'pose' | 'move' | 'sound';
  /** How far a number wobbles between two takes of the same thing, before it has seen any (.12; numbers about -1..1). */
  spread?: number;
  /** How picky it is about what counts (1; higher is pickier, lower more forgiving). */
  strict?: number;
  /** How many numbers an example has (taken from the first example when left out). */
  inputs?: number;
  /** The newest this many examples of each name are kept (12). */
  keep?: number;
  /** The maker's own examples, which come with the game: pack()'s text, or { name: [numbers, ...] }. */
  start?: string | Record<string, ArrayLike<number>[]>;
  /** Keep the examples given while running with the game's brains (true). */
  save?: boolean;
}
/** A rival who remembers you between sessions. */
export declare class Nemesis {
  constructor(api: GameApi | null, opts: { name?: string; moves: number | string[]; target?: number; lines?: Partial<Record<'first' | 'back' | 'long' | 'habit' | 'won' | 'lost' | 'streak', string[]>> });
  record: { met: number; wins: number; losses: number; streak: number; last: number };
  readonly grudge: number; readonly habit: { move: number | string; sure: number } | null;
  met(now?: number): string | null; see(move: number | string): this; counter(skill?: number): number | string | null;
  result(playerWon: boolean): string | null; line(kind: string, vars?: Record<string, Loose>): string | null; forget(): this;
}
/** Copies how you play: race your own clone, or teach a brain by playing. */
export declare class Shadow {
  constructor(api: GameApi | null, opts: { name?: string; inputs: number; actions: number | string[]; hidden?: number[]; limits?: { react?: number; perSecond?: number; minNoise?: number }; rules?(see: number[], action: number | string): number | string | void; learn?: number });
  readonly action: number | string; like: number; seen: number; readonly ready: boolean;
  watch(see: number[], action: number | string): this; act(see: number[], dt?: number): number; pack(): string; reset(): this;
}
/** Learns the player's habits and guesses their next move. */
export declare class Predict {
  constructor(api: GameApi | null, opts: { moves: number | string[]; name?: string; learn?: number });
  /** The player made a move. */
  see(move: number | string): this;
  /** The most likely next move, or null before any moves. */
  guess(): number | string | null;
  /** A chance for each move (adds up to 1). */
  chances(): Float64Array;
  /** How sure the guess is, 0..1. */
  readonly sure: number;
  /** How often its guesses came true lately, 0..1. */
  right: number;
  /** Moves seen. */
  seen: number;
  /** Forgets every habit. */
  forget(): this;
}
export interface BrainMind { act(see: number[], dt?: number): number; readonly action: number | string; feel(x?: number): void; done(): void; readonly telling: { action: number | string; left: number; t: number } | null; readonly unsure: number; readonly style: string | undefined; /** Corrections are the brain's, shared by every mind: these are about the spot this mind last decided on. */ correct(action: number | string): this; avoid(action?: number | string): this; readonly recalled: { action: number | string; not: boolean; like: number } | null; /** With the brain's memory option: the move memory chose for this mind's last decision, or null. */ readonly remembered: { action: number | string; better: number } | null; }
export interface BrainsPart {
  Net: typeof TinyNet;
  Brain: typeof Brain;
  /** Every enemy in a wave is an experiment: wave.mind() per enemy (each with its own reaction time and action), mind.done() when it leaves. */
  Wave: new (brain: Brain, o?: { change?: number }) => { mind(o?: { style?: string }): BrainMind; /** How much the live minds disagree on these inputs, 0..1. */ unsure(see: number[]): number };
  /** Learns the player's habits and guesses their next move (board, card, rhythm, turn games). */
  Predict: typeof Predict;
  Player: typeof Player;
  Dial: typeof Dial;
  Coach: typeof Coach;
  Examples: typeof Examples;
  Nemesis: typeof Nemesis;
  Shadow: typeof Shadow;
  /** Finds game-feel numbers whose trial result is closest to want (for makers, not players' phones). */
  tune(o: { params: Record<string, [number, number]>; trial(p: Record<string, number>): number; want: number; tries?: number; repeats?: number; seed?: number }): { params: Record<string, number>; result: number; tried: number; log: { params: Record<string, number>; result: number }[] };
  /** Tries moves ahead with your game's own step function. */
  Imagine: new <S>(o: { actions: number | string[]; step(state: S, action: number, dt: number): S; score(state: S): number; depth?: number; dt?: number; tries?: number; budget?: number; /** Always try every move: the same pick on every phone. */ fixed?: boolean; /** Switch planning off on low phones or when picks average over maxMs. */ auto?: boolean; maxMs?: number; /** The move while planning is off. */ fallback?(state: S): number | string; brain?: Brain; see?(state: S): number[] }) => { pick(state: S): number; readonly action: number | string; /** Rounds of tries the last pick used. */ readonly tried: number; /** Planning (false once auto switched it off). */ on: boolean; /** Why it's off: 'low phone' | 'too slow' | ''. */ why: string; /** Smoothed ms per pick. */ readonly cost: number };
  packWeights(sizes: number[], w: ArrayLike<number>): string;
  unpackWeights(s: string): { sizes: number[]; w: Float32Array } | null;
}

/** A tweak spec value: a number, [value, min, max, step?, 'what it does'?], a boolean, a '#colour', [choice, ...choices], or a function (a button).
 *  A game's knobs (the numbers that set how it feels) go in one gs.tweak('Feel', { ... }) block, with the words: docs/feel-words.md. */
export type TweakSpec = Record<string, number | [number, number, number] | [number, number, number, number | string] | [number, number, number, number, string] | boolean | string | string[] | (() => void)>;
/** Live sliders (npm run dev only); elsewhere it returns the starting values. Read the fields where they're used. */
export interface TweakFn {
  (name: string, spec: TweakSpec): Record<string, Loose>;
  (spec: TweakSpec): Record<string, Loose>;
}

// ---- round 6 game kits
export interface BoardPiece { kind?: Loose; col?: number; row?: number; x?: number; y?: number; [k: string]: Loose }
export interface BoardGroup { cells: { col: number; row: number }[]; pieces: BoardPiece[]; size: number; shape: 'line' | 'cross' }
export interface Board {
  cols: number; rows: number; cells: (BoardPiece | null)[]; busy: boolean; gone: BoardPiece[];
  in(c: number, r: number): boolean; get(c: number, r: number): BoardPiece | null; put(c: number, r: number, p: BoardPiece | null): BoardPiece | null; take(c: number, r: number): BoardPiece | null;
  each(fn: (p: BoardPiece, c: number, r: number) => void): void; readonly pieces: BoardPiece[];
  cellAt(x: number, y: number, x0?: number, y0?: number, size?: number): { col: number; row: number } | null;
  adjacent(a: { col: number; row: number }, b: { col: number; row: number }): boolean;
  neighbours(c: number, r: number, diagonal?: boolean): { col: number; row: number; piece: BoardPiece | null }[];
  swap(a: { col: number; row: number }, b: { col: number; row: number }): Board;
  matches(o?: { min?: number }): BoardGroup[]; clear(groups: BoardGroup[]): number;
  fall(dir?: 'down' | 'up' | 'left' | 'right'): Loose; refill(fill?: (c: number, r: number) => BoardPiece | null): BoardPiece[];
  settle(o?: { min?: number; tries?: number }): Board; hint(o?: { min?: number }): { a: { col: number; row: number }; b: { col: number; row: number } } | null; shuffle(): Board;
  slide(dir: 'up' | 'down' | 'left' | 'right', o?: { merge?: ((a: BoardPiece, b: BoardPiece) => BoardPiece | null) | null }): { moved: boolean; merged: Loose[]; gone: BoardPiece[] };
  flood(col: number, row: number, same?: (a: BoardPiece, b: BoardPiece) => boolean): { col: number; row: number }[];
  update(dt: number): Board; [more: string]: Loose;
}
export interface BoardPart { Board: new (cols: number, rows: number, o?: { fill?: ((c: number, r: number) => BoardPiece | null) | null; same?: (a: BoardPiece, b: BoardPiece) => boolean; speed?: number; rng?: () => number }) => Board }

export interface Fighter {
  name: string; hp: number; maxHp: number; atk: number; def: number; spd: number; luck: number; type: string | null; level: number; xp: number;
  buffs: { stat: string; by: number; turns: number }[]; statuses: Map<string, number>; readonly alive: boolean;
  stat(k: string): number; buff(stat: string, by: number, turns?: number): Fighter; has(status: string): boolean; heal(n: number): number; [more: string]: Loose;
}
/** A move for Battle.act: power (10; 0 for one that does no damage), type, special (uses mag and res), miss and crit (chances 0..1), hits, heal, status: ['poison', 3] with its chance, buff: ['atk', 1.5, 3] (below 1: on the target). */
export interface BattleMove { name?: string; power?: number; type?: string; special?: boolean; miss?: number; crit?: number; hits?: number; heal?: number; status?: [string, number?]; chance?: number; buff?: [string, number, number?]; [k: string]: Loose }
/** A turn for Battle.act, as an Opponent picks it. */
export interface BattleChoice { move?: BattleMove; item?: Loose; target?: Fighter; wait?: boolean; /** The move's or item's name. */ name?: string; /** How much better than waiting it judged it, in shares of a fighter's health. */ worth?: number }
/**
 * A ready-made opponent for a Battle (Tiny Brains). It tries every move on every target in a copy of the fight, a
 * few turns ahead by the fight's own rules, and learns how this player fights (what they do when hurt, who they go
 * for), across fights and sessions. It knows only what a player could: health, stats, types, statuses and the moves
 * it has seen the player's fighters use.
 */
export interface BattleOpponent {
  /** 0..1, or a gs.brains.Dial. Set it any time. */
  skill: Skill; /** The side it plays. */ side: number;
  /** Watches a fight, so every turn the other side takes teaches it. Call it for each new Battle. */
  join(fight: Battle): BattleOpponent;
  /** The turn to take for `by` (the fight's turn by default), ready for fight.act(by, choice). moves: an array or { name: move } (by.moves by default); items: a Bag's list. */
  pick(by?: Fighter | null, moves?: BattleMove[] | Record<string, BattleMove> | null, o?: { items?: Loose[] | null; fight?: Battle }): BattleChoice;
  /** Every choice the last pick() weighed, best first. */
  options: BattleChoice[];
  /** What it expects the player to do next when their weakest fighter is at `low` (0..1 of its health): chances for hit, big, heal, status, buff, wait. */
  expect(low?: number): number[];
  /** A fighter on the other side took a turn (join() has the fight tell it). */
  see(by: Fighter, choice: BattleChoice, fight?: Battle): BattleOpponent;
  /** The end of a fight: did the player win? Tells a Dial given as its skill, and saves what it learned. */
  result(playerWon: boolean | 'draw' | number): BattleOpponent;
  /** Forgets how the player fights. */
  forget(): BattleOpponent;
}
export interface Battle {
  sides: Fighter[][]; log: Loose[]; readonly fighters: Fighter[]; readonly turn: Fighter | null; readonly over: number | null;
  on(ev: string, fn: (e: Loose) => void): Battle; sideOf(f: Fighter): number; foes(f: Fighter): Fighter[]; friends(f: Fighter): Fighter[];
  next(): Fighter | null; preview(by: Fighter, target: Fighter, move?: BattleMove): number;
  damage(by: Fighter, target: Fighter, move?: BattleMove, roll?: boolean): { amount: number; crit: boolean; miss: boolean; effect: number; [k: string]: Loose };
  act(by: Fighter, o?: { move?: BattleMove | null; item?: Loose; target?: Fighter | null; wait?: boolean }): Loose;
  inflict(target: Fighter, status: string, turns?: number): Loose; useItem(by: Fighter, item: string, target?: Fighter): Loose; endTurn(f: Fighter): Loose;
}
export interface Bag {
  defs: Record<string, Loose>; items: Map<string, number>;
  add(id: string, n?: number): number; take(id: string, n?: number): boolean; count(id: string): number; has(id: string, n?: number): boolean;
  readonly list: { id: string; n: number; def: Loose; bag: Bag }[]; save(): Record<string, number>; load(data: Record<string, number> | null): Bag;
}
export interface BattlePart {
  Fighter: new (o?: { name?: string; hp?: number; atk?: number; def?: number; spd?: number; luck?: number; type?: string | null; level?: number; [k: string]: Loose }) => Fighter;
  Battle: new (sides: Fighter[][], o?: { types?: Record<string, Record<string, number>>; statuses?: Record<string, Loose>; rng?: () => number; crit?: number; spread?: boolean }) => Battle;
  Bag: new (defs?: Record<string, Loose>, o?: { slots?: number; stack?: number }) => Bag;
  /** new Opponent(api, { name, skill, side, ahead, learn, rng, score }) in make(); join(fight) each fight; fight.act(fight.turn, foe.pick()). */
  Opponent: new (api?: GameApi | null, o?: { name?: string; skill?: Skill; /** The side it plays (1). */ side?: number; /** Turns it plays ahead (2). */ ahead?: number; /** false: it never learns the player. */ learn?: boolean; rng?: () => number; /** A number your game adds to a choice's worth. */ score?: (choice: BattleChoice, fight: Battle, by: Fighter) => number }) => BattleOpponent;
  xpFor(level: number, o?: { base?: number; power?: number }): number; levelFor(xp: number, o?: { base?: number; power?: number }): number;
  /** Adds XP and levels up (stats grow by growth per level). Returns the levels gained. */
  gainXp(f: Fighter, xp: number, o?: { growth?: Record<string, number>; curve?: { base?: number; power?: number } }): number;
  /** Picks an entry from a weighted table: [{ id: 'coin', w: 10 }, { id: 'gem', w: 1 }]. */
  loot<T extends { w?: number }>(table: T[], rng?: () => number): T;
}

/** A buff or perk spec (gs.stats). for: seconds (none: a perk, on until removed). */
export interface StatBuff {
  for?: number; add?: Record<string, number>; mul?: Record<string, number>; tags?: string[]; blocks?: string[];
  /** Pools drained per second (negative heals); with every, counted each tick instead. */
  drain?: Record<string, number>; every?: number; tick?: (stats: Stats, effect: StatEffect) => void;
  /** Most doses (1) and what putting it on again does: refresh the time (default), extend it, stack a dose, keep the first, strongest (the longer). */
  stacks?: number; stack?: 'refresh' | 'extend' | 'stack' | 'keep' | 'strongest' | (string & {}); bad?: boolean; [k: string]: Loose;
}
export interface StatEffect { readonly id: string; spec: StatBuff; stacks: number; left: number; since: number; readonly perk: boolean; readonly bad: boolean; readonly part: number; readonly tags: string[] }
export interface Stats {
  on(ev: 'buff' | 'end' | 'tick' | 'change' | 'empty' | 'full' | 'ready' | 'blocked', fn: (...a: Loose[]) => void): this;
  /** A stat with everything on it now ((base + adds) x muls, held to its min and max); a pool's amount. */
  get(name: string): number; baseOf(name: string): number; setBase(name: string, v: number): this;
  /** A pool's most ('name.max'). */
  max(name: string): number;
  /** 0..1: a pool's fill; part(name, 'cool') a cooldown's refill (1 ready); a buff's time left by id. */
  part(name: string, kind?: 'cool'): number;
  /** Moves a pool (negative takes away; a loss holds off regen for its delay). Returns how much it moved. */
  change(name: string, n: number, why?: string | null): number;
  spend(name: string, n: number): boolean; fill(name: string, share?: number): number; empty(name: string): boolean; full(name: string): boolean;
  /** Puts a buff on by its table name or a spec; null if something on blocks it. */
  buff(id: string, spec?: StatBuff | null, o?: { for?: number; stacks?: number }): StatEffect | null;
  perk(id: string, spec?: StatBuff | null, o?: { stacks?: number }): StatEffect | null;
  remove(id: string, why?: string, o?: { dose?: boolean }): boolean;
  /** Doses on (0: not on). */
  has(id: string): number; is(tag: string): boolean; readonly buffs: StatEffect[]; cleanse(fn?: (e: StatEffect) => boolean): number;
  /** A cooldown: seconds per use, charges stored, by (a stat that speeds it: 1.25 a quarter quicker). */
  cool(name: string, seconds: number, o?: { charges?: number; by?: string | null; start?: number }): this;
  ready(name: string): boolean; use(name: string): boolean; left(name: string): number; charges(name: string): number;
  hurry(name: string, seconds: number, o?: { all?: boolean }): void;
  update(dt: number): void; clear(o?: { perks?: boolean }): this;
  pack(): Loose; unpack(d: Loose): this;
}
export interface StatsPart {
  /** stats: { name: number | { base, min, max } | a pool { max, regen, delay, start, min } }; buffs: the table buff(id) and perk(id) read. */
  Stats: new (stats?: Record<string, number | { base: number; min?: number; max?: number } | { max: number; regen?: number; delay?: number; start?: number; min?: number }>, o?: { buffs?: Record<string, StatBuff> }) => Stats;
}

export interface GrowthSkill {
  name?: string; /** Most ranks (1). */ ranks?: number; /** Skill points a rank (1). */ cost?: number; /** Level it opens at. */ level?: number;
  /** Skills needed first: 'id' or 'id:rank'. */ needs?: string[]; /** Skills that rule this one out. */ excludes?: string[];
  /** Put on the Stats once a rank: add (times the rank) and mul (to the power of the rank). */ perk?: { add?: Record<string, number>; mul?: Record<string, number> };
  /** Where to draw it in your tree. */ at?: Loose; tags?: string[];
}
export interface GrowthNode { id: string; name: string; rank: number; ranks: number; ok: boolean; why: string | null; needs: { id: string; rank: number }[]; at: Loose; tags: string[] }
export interface Growth {
  stats: Stats | null; level: number; xp: number; /** Unspent attribute points. */ points: number; /** Unspent skill points. */ skillPoints: number;
  attrs: Record<string, number>; ranks: Record<string, number>; cap: number;
  on(ev: 'xp' | 'level' | 'raise' | 'learn' | 'respec', fn: (...a: Loose[]) => void): this;
  /** XP needed in all for a level. */ need(level: number): number;
  /** XP in all for the next level (Infinity at the cap). */ readonly next: number;
  /** 0..1 of the way to the next level. */ readonly part: number;
  /** Gives XP; returns the levels gained (pools filled on a level up unless refill: false). */ gain(n: number, why?: string | null): number;
  attr(name: string): number; /** Spends points on an attribute; false if short or at its top. */ raise(name: string, n?: number): boolean;
  rank(id: string): number; has(id: string, rank?: number): boolean;
  can(id: string): { ok: boolean; why: 'ranks' | 'level' | 'needs' | 'excluded' | 'points' | null; needs: string[]; cost: number };
  /** Learns a skill's next rank; false if can() says no. */ learn(id: string): boolean;
  /** Every skill, for drawing the tree. */ readonly nodes: GrowthNode[];
  /** Gives back every point spent (keep: 'attributes' keeps those). */ respec(o?: { keep?: 'attributes' | null }): this;
  /** A piece of gear's numbers on a slot, or null to take them off. */ gear(slot: string, spec: { add?: Record<string, number>; mul?: Record<string, number>; tags?: string[] } | null): this;
  /** Follows a gs.items Inventory: what is in its equip slots counts, from its defs' stats: { add, mul }. */ wear(inv: Inventory): this;
  /** What attributes, skills and gear add to a stat and multiply it by. */ parts(stat: string): { add: number; mul: number };
  /** A stat now (the Stats' own, or worked out from base with no Stats). */ value(stat: string, base?: number): number;
  restart(level?: number, xp?: number | null): this; pack(): Loose; unpack(d: Loose): this;
}
export interface RepFaction { start?: number; /** Move the other way by share (both ways). */ rivals?: string[]; /** Move the same way by share (both ways). */ allies?: string[]; /** Puts bounties on crimes it sees; mood 'arrest'. */ law?: boolean; /** Attacks when it hates the hero (else flees). */ fights?: boolean; /** Runs from a famous villain. */ timid?: boolean; /** Points a second back to its start. */ fade?: number }
export type RepMood = 'arrest' | 'attack' | 'flee' | 'avoid' | 'ignore' | 'stare' | 'greet' | 'bow' | 'cheer';
export interface Reputation {
  on(ev: 'change' | 'rank' | 'deed' | 'paid', fn: (...a: Loose[]) => void): this;
  get(axis: string): number; /** An axis -1..1 (0..1 for one that starts at its bottom). */ lean(axis: string): number;
  /** A faction's standing, -100..100. */ with(faction: string): number;
  /** 'hated' | 'disliked' | 'neutral' | 'liked' | 'loved' (or your ranks). */ rank(faction: string): string;
  bounty(faction: string): number; /** Pays a bounty off; returns it. */ pay(faction: string): number;
  /** Times a deed was done. */ done(id: string): number;
  move(key: string, by: number, why?: string | null): this;
  /** The hero did a deed. seen: true (everyone), false (nobody: only inner axes move) or the factions that saw. Returns what moved. */
  did(id: string, o?: { seen?: boolean | string[]; by?: number; spec?: Record<string, number> | null }): Record<string, number>;
  update(dt: number): void;
  /** How someone of a faction meets the hero. */ mood(faction: string): RepMood;
  /** A price from a faction (dearer when disliked, cheaper when liked); sell: what they pay the hero. */ price(base: number, faction?: string | null, o?: { sell?: boolean; spread?: number }): number;
  title(): string | null; /** Every number flat, for a conversation's variables. */ vars(): Record<string, number | string>;
  log: { id: string; seen: boolean }[]; restart(): this; pack(): Loose; unpack(d: Loose): this;
}
export interface Flags {
  on(ev: 'change', fn: (name: string, value: Loose, was: Loose) => void): this;
  get(name: string, fallback?: Loose): Loose; /** Set and not false, 0 or ''. */ has(name: string): boolean;
  /** false or null takes it out. */ set(name: string, value?: Loose): this; /** Adds to a number; returns it. */ add(name: string, n?: number): number;
  /** How many set flags start with this. */ count(prefix?: string): number; readonly all: Record<string, Loose>;
  pack(): Record<string, Loose>; unpack(d: Loose): this;
}
export interface QuestStage { text?: string; at?: P3 | [number, number, number] | { x: number; z: number } | (() => Loose); reach?: number; when?: (t: number) => boolean; count?: number; of?: string; next?: string; end?: string; hidden?: boolean; icon?: string; failText?: string }
export interface QuestDef { name?: string; icon?: string; stages: Record<string, QuestStage>; rewards?: Record<string, { xp?: number; items?: Record<string, number>; deeds?: string[]; flags?: Record<string, Loose> } & Record<string, Loose>>; needs?: (string | (() => boolean))[]; repeat?: boolean }
export interface JournalLine { quest: string; name: string; stage: string; text: string; end: string | null; t: number }
export interface QuestLine { id: string; name: string; stage: string | null; text: string; end: string | null }
export interface Quests {
  on(ev: 'start' | 'stage' | 'count' | 'end' | 'fail' | 'reward', fn: (...a: Loose[]) => void): this;
  table: Record<string, QuestDef>; journal: JournalLine[]; pinned: string | null;
  restart(): this; /** Its stage ('' when not running). */ stage(id: string): string; is(id: string, stage: string): boolean;
  active(id: string): boolean; /** How it ended, or null. */ ended(id: string): string | null; failed(id: string): boolean;
  /** Not running, not done (unless repeat) and its needs met: 'quest:id', 'quest:id=way', 'flag:name', '!...' or a function. */ can(id: string): boolean;
  start(id: string, stage?: string | null): boolean; /** Moves it to a stage; an end stage ends it. */ to(id: string, stage: string): this;
  end(id: string, way?: string): this; fail(id: string): this;
  /** Counts n of something for each running stage that counts it; returns how many stages moved on. */ count(what: string, n?: number): number;
  progress(id: string): { n: number; of: number };
  /** Each frame: stages with reach (near at) or when move on. */ update(dt: number, player?: Loose): this;
  pin(id: string | null): this; readonly markers: { at: P3; kind: 'quest'; text: string; icon: string | null; pinned: boolean; quest: string }[];
  list(): { active: QuestLine[]; done: QuestLine[]; failed: QuestLine[] };
  /** quest_<id>: its stage or end, for a conversation. */ vars(): Record<string, string>;
  pack(): Loose; unpack(d: Loose): this;
  readonly rep: Reputation | null; readonly grow: Growth | null; readonly inv: Inventory | null; readonly flags: Flags | null;
}
export interface RpgPart {
  /** XP needed in all to reach a level: base * (level - 1)^power (100, 1.5). */
  xpTo(level: number, o?: { base?: number; power?: number }): number;
  /** new Growth(stats, { attributes, derive, tree, curve, cap, points, skills, most, refill }) in reset(). */
  Growth: new (stats?: Stats | null, o?: { attributes?: Record<string, number>; derive?: Record<string, (attrs: Record<string, number>, g: Growth) => number>; tree?: Record<string, GrowthSkill>; curve?: { base?: number; power?: number } | ((level: number) => number); cap?: number; points?: number; skills?: number; most?: number | Record<string, number>; refill?: boolean; level?: number; xp?: number | null }) => Growth;
  /** new Reputation({ axes, factions, deeds, share, inner, good, fame, titles, ranks }) in reset(). */
  Reputation: new (o?: { axes?: Record<string, [number, number, number?] | { min?: number; max?: number; start?: number; fade?: number }>; factions?: Record<string, RepFaction>; deeds?: Record<string, Record<string, number>>; share?: number; inner?: string[]; good?: string; fame?: string; titles?: ({ name: string } & Record<string, Loose>)[]; ranks?: [number, string][]; keep?: number }) => Reputation;
  /** new Flags({ ...start }) in reset(): the world's own facts by name. */
  Flags: new (start?: Record<string, Loose>, o?: { link?: boolean }) => Flags;
  /** new Quests({ id: { name, stages, rewards, needs } }) in reset(); finds the game's Reputation, Growth, Inventory and Flags. */
  Quests: new (table: Record<string, QuestDef>, o?: { rep?: Reputation | null; grow?: Growth | null; inv?: Inventory | null; flags?: Flags | null; keep?: number; link?: boolean }) => Quests;
}
/** A spell in a gs.magic book. */
export interface Spell {
  kind: 'bolt' | 'area' | 'beam' | 'shield' | 'heal' | 'buff';
  /** 'fire' | 'frost' | 'storm' | 'water' | 'earth' | 'nature' | 'arcane' | 'holy' | 'shadow' | 'force', or your own: statuses meet by it (REACTIONS), and targets resist it ('resist.<element>' stat, 0..1). */
  element?: string;
  /** Mana (or pool) it costs as it goes, and seconds before it can be cast again (charges stored). */
  cost?: number; pool?: string; cool?: number; charges?: number; coolBy?: string;
  /** Seconds to cast (sped by the caster's castSpeed stat). still: moving cuts it off. fragile: a big hit cuts it off (true: any hit; a share of health; false: never). */
  cast?: number; still?: boolean; fragile?: boolean | number; gcd?: number; range?: number; free?: boolean;
  damage?: number; heal?: number; status?: string | string[]; chance?: number; statusFor?: number;
  /** Metres a second it shoves those it hits away (negative pulls in). */
  push?: number; hits?: 'foes' | 'allies' | 'all'; pierceArmour?: boolean;
  /** bolt: speed, size (radius), gravity (true: the Magic's), homing (radians a second it turns), pierce (how many it passes through), chain (jumps on to the next foe), splash (an area where it lands), life. */
  speed?: number; size?: number; gravity?: boolean | number; homing?: number; pierce?: number; life?: number;
  chain?: { jumps?: number; range?: number; falloff?: number }; splash?: { radius?: number; damage?: number; status?: string; push?: number; for?: number; every?: number };
  /** area: where (self, the aimed point, the target), its shape, radius, angle (a cone's half width), width (a line's), inner (a ring's hole), delay (a warning first), for + every (it lingers), follow (an aura), blocks (foes' bolts stop at its edge), tick (damage share each tick). */
  at?: 'self' | 'aim' | 'target'; shape?: 'circle' | 'cone' | 'line' | 'ring'; radius?: number; angle?: number; width?: number; inner?: number; delay?: number; for?: number; every?: number; follow?: boolean; blocks?: boolean; tick?: number;
  /** beam: seconds it can be held, mana a second while held. */
  channel?: number; drain?: number;
  /** shield: harm it soaks up, reflect (foes' bolts turn back), only (it soaks only its element). heal: over (seconds: as regen), cleanse. buff: a status id. on: who it goes to. */
  absorb?: number; reflect?: boolean; only?: boolean; over?: number; cleanse?: boolean; buff?: string; on?: 'self' | 'target' | 'allies';
  [k: string]: Loose;
}
/** Where a spell goes: a direction, a point, or a unit. */
export interface SpellAim { dir?: P3 | { x: number; y: number }; at?: P3 | { x: number; y: number }; target?: MagicUnit }
/** Something spells can hit and that can cast them (Magic.unit). */
export interface MagicUnit {
  readonly id: number; body: Loose; stats: Stats | null; team: string | number; radius: number; height: number; hand: Loose; facing: number | (() => number) | null; thing: Loose; book: Record<string, Spell>; dead: boolean; gcd: number;
  /** The cast going on: { name, spell, part (0..1), of (seconds) }, or null. */
  readonly casting: { name: string; spell: Spell; part: number; of: number; t: number } | null;
  readonly channel: { name: string; spell: Spell; t: number; of: number } | null;
  wards: { by: MagicUnit; spell: string; amount: number; max: number; left: number; of: number; reflect: boolean }[];
  /** The strongest ward on it ({ amount, max, part, left, reflect }) or null. */
  readonly ward: { amount: number; max: number; part: number; left: number; reflect: boolean; spell: string } | null;
  readonly pos: P3;
  /** true, or why not: 'unknown' | 'dead' | 'stunned' | 'silenced' | 'busy' | 'cooling' | 'mana' | 'range'. */
  can(name: string, aim?: SpellAim): true | string;
  cast(name: string, aim?: SpellAim): true | string;
  interrupt(why?: string): boolean; stop(): boolean; hurt(n: number): void; from(): P3; face(): number;
}
export interface MagicEvent {
  type: 'start' | 'release' | 'hit' | 'heal' | 'shield' | 'buff' | 'reaction' | 'absorb' | 'broken' | 'reflect' | 'warn' | 'burst' | 'blocked' | 'wall' | 'fizzle' | 'interrupt' | 'end' | 'fail' | 'dead' | (string & {});
  by?: MagicUnit; who?: MagicUnit; spell?: string; at?: P3; damage?: number; absorbed?: number; heal?: number; statuses?: string[]; reaction?: string | null; push?: P3; why?: string; [k: string]: Loose;
}
export interface Magic {
  book: Record<string, Spell>; units: MagicUnit[]; gcd: number; apply: boolean; world: Loose; readonly t: number;
  /** Bolts in flight: { x, y, z, v, size, spell, name, by, team, target }. */
  bolts: { x: number; y: number; z?: number; v: P3; size: number; spell: Spell; name: string; by: MagicUnit; team: string | number; target: MagicUnit | null; id: number }[];
  /** Areas: { x, y, z, shape, radius, angle, width, dir, part (how far through its warning), live, left (seconds it lingers) }. */
  areas: { x: number; y: number; z?: number; shape: string; radius: number; angle: number; width: number; inner: number; dir: P3 | null; part: number; live: boolean; left: number; spell: Spell; name: string; by: MagicUnit; id: number }[];
  beams: { by: MagicUnit; name: string; spell: Spell; from: P3; to: P3 | null; hit: MagicUnit | null }[];
  /** A chain's jumps, fading: { from, to, element, life }. */
  zaps: { from: P3; to: P3; element: string; life: number }[];
  events: MagicEvent[];
  unit(body: Loose, o?: { stats?: Stats; team?: string | number; radius?: number; height?: number; hand?: Loose; facing?: number | (() => number); thing?: Loose; book?: Record<string, Spell>; fragile?: number }): MagicUnit;
  remove(u: MagicUnit): this; clear(): this;
  on(type: MagicEvent['type'] | 'any', fn: (e: MagicEvent) => void): this;
  /** Casts finish, bolts fly and hit, areas go off and tick, beams burn, the units' Stats run on. Returns this frame's events. */
  update(dt: number, o?: { stats?: boolean }): MagicEvent[];
  /** One spell landing on one unit (your own: a cursed blade's fire, a trap): reactions, resist, armour, wards, then health and statuses. */
  hit(by: MagicUnit | null, who: MagicUnit, name: string, spell: Partial<Spell>, at?: P3, push?: P3 | null): MagicEvent;
  status(who: MagicUnit, id: string, spell?: Partial<Spell>, o?: { for?: number; spec?: StatBuff }): string | null;
}
/** What a companion does: the coach learns among these. */
export type CompanionAct = 'follow' | 'attack' | 'shoot' | 'cast' | 'heal' | 'guard' | 'hold' | 'retreat' | 'down';
export type CompanionRole = 'guard' | 'healer' | 'archer' | 'caster';
export interface CompanionEvent { type: 'join' | 'full' | 'fight' | 'calm' | 'say' | 'swing' | 'shoot' | 'cast' | 'heal' | 'taunt' | 'order' | 'refuse' | 'approve' | 'disapprove' | 'mood' | 'leave' | 'down' | 'up' | 'wheel'; who?: Companion; target?: Loose; at?: { x: number; z: number }; from?: { x: number; z: number }; text?: string; kind?: string; after?: number; spell?: string | null; cast?: boolean; by?: number; why?: string | null; mood?: string; was?: string; id?: string; open?: boolean; [k: string]: Loose }
export interface Companion {
  name: string; role: CompanionRole; body: Loose; stats: Loose; unit: Loose; person: Loose;
  /** Spells cast through gs.magic when it has a unit: heal, attack (cast), shoot, melee. */
  spells: { heal?: string; attack?: string; shoot?: string; melee?: string };
  /** Deeds it likes (above 0) or dislikes, by id. */
  likes: Record<string, number>;
  /** stance: 'bold' | 'steady' | 'careful' | 'passive'; healAt (0..1); focus: 'nearest' | 'weakest' | 'strongest' | 'hero'. */
  tactics: { stance: 'bold' | 'steady' | 'careful' | 'passive'; healAt: number; focus: 'nearest' | 'weakest' | 'strongest' | 'hero' };
  /** -100..100. */
  approval: number;
  /** 'fed up', 'wary', 'easy', 'warm' or 'devoted'. */
  readonly mood: string;
  /** Where it wants to be this frame (x, z; or x, y in 2D), whether to run, what to face. */
  goal: { x: number; z?: number; y?: number }; run: boolean; face: { x: number; z: number } | null;
  /** What it does now, and on whom. */
  act: CompanionAct; target: Loose;
  order: { id: string; target: Loose; at: Loose; left: number } | null;
  down: boolean;
  /** What it looked at when it last decided (for the coach). */
  see: Float32Array;
  at(): { x: number; z?: number; y?: number };
  hp(): number;
  approve(n: number, why?: string | null): Companion;
  command(id: string, o?: { target?: Loose; at?: Loose; for?: number }): boolean;
  revive(): Companion;
}
export interface CompanionWheel {
  on: boolean; who: Companion | null; speed: number; slow: number;
  items: { id: string; label: string; icon: string; angle: number }[];
  over: { id: string; label: string; icon: string; angle: number } | null;
  open(who?: Companion | null): CompanionWheel; close(): CompanionWheel;
  /** The item a finger is over, from the wheel's centre as a part of its radius (inside .25 is none). */
  at(dx: number, dy: number): { id: string; label: string; icon: string; angle: number } | null;
  /** Gives the order (the item under the finger) and closes the wheel. */
  pick(item?: Loose, o?: { target?: Loose; at?: Loose; for?: number }): boolean;
}
export interface CompanionParty {
  members: Companion[]; events: CompanionEvent[]; max: number; wheel: CompanionWheel; fighting: boolean; hero: Loose;
  on(type: CompanionEvent['type'] | '*', fn: (e: CompanionEvent) => void): CompanionParty;
  /** Adds one (null when full). */
  join(body: Loose, o?: { name?: string; role?: CompanionRole; stats?: Loose; unit?: Loose; health?: () => number; person?: Loose; spells?: Companion['spells']; likes?: Record<string, number>; lines?: Record<string, string[]>; tactics?: Partial<Companion['tactics']>; approval?: number; roleOpts?: Loose }): Companion | null;
  leave(m: Companion): CompanionParty; clear(): CompanionParty; find(name: string): Companion | null;
  /** Decides for everyone; returns how fast the world runs now (the wheel slows it). */
  update(dt: number, o?: { foes?: Loose[]; hero?: Loose }): number;
  /** An order for all (or who): 'attack', 'hold', 'heal', 'focus', 'back', 'follow'. False when refused. */
  command(id: string, o?: { who?: Companion | null; target?: Loose; at?: Loose; for?: number }): boolean;
  /** A deed the hero did: those who care like or dislike it (a gs.rpg Reputation's deeds arrive by themselves). */
  deed(id: string, o?: { seen?: boolean; by?: number }): CompanionParty;
  gift(m: Companion, n?: number): CompanionParty;
  say(m: Companion, kind: string, o?: { force?: boolean; foe?: Loose }): CompanionEvent | null;
  /** Tiny Brains coach: "here, this one should have done action". */
  correct(m: Companion, action: CompanionAct): CompanionParty;
  /** "Not what you just did, here." */
  avoid(m: Companion, action?: CompanionAct): CompanionParty;
  coachFor(role: CompanionRole): Loose;
  pack(): Loose[]; unpack(d: Loose[]): CompanionParty;
}
export interface CompanionsPart {
  /** api: the game's api (the coach keeps its corrections). o: hero, max (3), magic, reputation (found by themselves), coach (true: one per role), talk (6 s between lines), banter (40 s; 0 never), leaveAt (-90), leaves, wheel ({ slow, orders, ease }), voice (lines spoken by person.face), heroUnit, heroName, seed. */
  Companions: new (api: Loose, o?: { hero?: Loose; max?: number; magic?: Loose; reputation?: Loose; coach?: Loose; talk?: number; banter?: number; leaveAt?: number; leaves?: boolean; wheel?: { slow?: number; orders?: { id: string; label: string; icon: string }[]; ease?: number }; voice?: boolean; heroUnit?: Loose; heroName?: string; seed?: number; link?: boolean }) => CompanionParty;
  ACTIONS: readonly CompanionAct[];
  ROLES: Readonly<Record<CompanionRole, { keep: number; reach: number; acts: CompanionAct[]; every: Record<string, number>; slot: [number, number]; brave: number }>>;
  ORDERS: readonly { id: string; label: string; icon: string }[];
  MOODS: readonly { id: string; at: number }[];
  LINES: Readonly<Record<string, string[]>>;
  BANTER: readonly [string, string][];
  Companion: Loose; Wheel: Loose;
}
export interface MagicPart {
  /** book: { name: Spell }; statuses (STATUSES), reactions (REACTIONS), gcd, gravity, world (a World3D or 2D Physics; found by itself; false none), apply (false: only say who was hit). */
  Magic: new (o?: { book?: Record<string, Spell>; statuses?: Record<string, StatBuff>; reactions?: { name: string; has: string; by: string; clear?: string[]; add?: string; bonus?: number; skip?: boolean }[]; gcd?: number; gravity?: number; world?: Loose; apply?: boolean; link?: boolean }) => Magic;
  /** The class of what Magic.unit makes (for instanceof; make them with magic.unit()). */
  Unit: new (magic: Magic, body: Loose, o?: Loose) => MagicUnit;
  /** Statuses as gs.stats buffs: burn, chill (three doses: frozen), frozen, shocked, wet, poison, rooted, weak, silence, slow, regen, haste, might, stoneskin. */
  STATUSES: Readonly<Record<string, StatBuff>>;
  REACTIONS: readonly { name: string; has: string; by: string; clear?: string[]; add?: string; bonus?: number; skip?: boolean }[];
  /** [core, edge] colours for each element. */
  ELEMENTS: Readonly<Record<string, [string, string]>>;
  /** Ready-made 3D looks on a gs.fx3d Particles3D: hand glows, bolt trails with lights, flashes, area rings, beam sparks, ward shimmer, heal motes. update(dt) after magic.update(). */
  Looks: new (magic: Magic, fx: Loose, o?: { colours?: Record<string, [string, string]>; lights?: boolean; size?: number }) => { update(dt: number): void; clear(): Loose };
}

/** A monster's attack (gs.monsters ATTACKS, or your own). Times in seconds. */
export interface MonsterAttack {
  name?: string;
  /** Where it hurts: 'cone' (reach, angle), 'circle' (radius, ahead), 'ring' (radius, inner), 'rear' (a cone behind), 'line' (a dash: width), 'none' (a spit or a spell). */
  shape?: 'cone' | 'circle' | 'ring' | 'rear' | 'line' | 'none'; reach?: number; angle?: number; radius?: number; ahead?: number; inner?: number; width?: number;
  /** [nearest, furthest] (edge to edge) it is picked from; side: where the target must be. */
  range?: [number, number]; side?: 'front' | 'back' | 'any';
  /** The telegraph, the moment it hurts, the opening after. */
  windup?: number; active?: number; recover?: number;
  damage?: number; push?: number; up?: number; status?: string; element?: string; chip?: number;
  cool?: number; weight?: number; track?: number; hpBelow?: number; armour?: boolean;
  /** The rig pose and where in it: [name, windupStart, active, recoverEnd]. */
  pose?: [string, number, number, number];
  spin?: number; dash?: number; leap?: number; every?: number; spell?: string; shoot?: { speed?: number; size?: number; height?: number };
  [k: string]: Loose;
}
/** An attack's shape now, for the telegraph: x and z (y in 2D) of its middle or start, dir (yaw), radius, angle, inner, width. */
export interface AttackShape { kind: string; flat: boolean; x: number; z: number; y: number; dir: number; radius: number; angle: number; inner: number; width: number; part: number; phase: 'windup' | 'active' | 'recover' }
export interface AttackNow { attack: MonsterAttack; name: string; phase: 'windup' | 'active' | 'recover'; t: number; part: number; phaseT: number; shape: AttackShape | null; target: Loose }
export interface MonsterHit { who: Loose; attack: MonsterAttack; name: string; damage: number; push: P3; at: P3; blocked: boolean; by: Moveset }
export interface Moveset {
  list: MonsterAttack[]; radius: number; reach: number; keep: number; skill: Skill | number; stats: Stats | null; unit: MagicUnit | null; face: number; cools: Record<string, number>;
  /** The attack under way (phase, part, shape for the telegraph), or null. */
  readonly now: AttackNow | null; readonly pos: P3;
  set(attacks: (string | MonsterAttack)[]): this;
  on(ev: 'start' | 'active' | 'recover' | 'end' | 'stop' | 'hit' | 'blocked' | 'miss' | 'shoot' | 'fail', fn: (e: Loose) => void): this;
  can(name: string, target?: Loose): true | 'unknown' | 'busy' | 'cooling' | 'range' | 'side' | 'health';
  start(name: string, target?: Loose): AttackNow; stop(why?: string): boolean;
  /** It was hit (power 0..1): a hard enough one breaks a windup. */
  hurt(power?: number, o?: { poise?: number }): boolean; stunFor(seconds: number): void;
  /** Thinks, moves the attack on and hits. targets: { body | x, y, z, radius, stats, react, blocks(attack, from), dodging }. */
  update(dt: number, target?: Loose, targets?: Loose[]): { walk: P3; speed: number; face: number; pose: { name: string; at: number } | null; move: P3; attack: AttackNow | null; hits: MonsterHit[]; shots: { from: P3; dir: P3; speed: number; size: number; attack: MonsterAttack; damage: number }[] };
}
export interface CreatureHurt {
  state: 'steady' | 'flinch' | 'stagger' | 'down' | 'rising' | 'dead'; readonly busy: boolean; readonly dead: boolean; slide: P3; weight: number; poise: number; sturdy: number;
  on(ev: 'hit' | 'down' | 'up' | 'dead', fn: (e: Loose) => void): this;
  /** A hit: push in metres a second along the blow, power 0..1 (a flinch, a stagger back, knocked down). */
  hit(push?: P3, o?: { power?: number | null }): this; die(push?: P3): this; reset(): this;
  /** After the rig's own update each frame. */
  update(dt: number): this;
}
export interface Boss {
  stats: Stats; phases: { below?: number; name?: string; attacks?: (string | MonsterAttack)[]; buff?: StatBuff; pause?: number; summon?: { count: number; kind?: string }; [k: string]: Loose }[]; moves: Moveset | null;
  readonly index: number; readonly phase: { below?: number; name?: string; [k: string]: Loose }; readonly part: number; readonly poiseLeft: number; readonly changing: boolean; readonly enraged: boolean; readonly dead: boolean; readonly t: number;
  on(ev: 'phase' | 'staggered' | 'enraged' | 'summon' | 'calm' | 'dead', fn: (e: Loose) => void): this;
  poise(n: number): this;
  update(dt: number): { type: 'phase' | 'staggered' | 'enraged' | 'summon' | 'calm' | 'dead'; [k: string]: Loose }[];
}
export interface MonstersPart {
  /** A monster's attacks: names from ATTACKS or specs. radius, reach, keep (hold off at), rest ([min, max] between attacks), skill (0..1 or a Dial: shorter windups), stats, unit (gs.magic, for spells), rng, apply (false: only say who was hit). */
  Moveset: new (body: Loose, o?: { attacks?: (string | MonsterAttack)[]; radius?: number; reach?: number | null; keep?: number; rest?: [number, number]; skill?: Skill | number; stats?: Stats | null; unit?: MagicUnit | null; rng?: () => number; apply?: boolean }) => Moveset;
  /** How a creature (gs.models.creature, or anything on a gs.poses Rig) takes a hit, over its rig's own pose. */
  Hurt: new (creature: Loose, o?: { ground?: ((x: number, z: number) => number) | null; weight?: number; poise?: number; sturdy?: number; move?: boolean; getUp?: number; down?: string; flinch?: string }) => CreatureHurt;
  /** A boss fight in phases by health, with a roar between, poise that breaks into a stagger and an enrage timer. */
  Boss: new (o: { stats: Stats; phases?: Boss['phases']; moves?: Moveset | null; poise?: { max?: number; recover?: number; stun?: number } | null; enrage?: number; rage?: StatBuff; hurt?: CreatureHurt | null }) => Boss;
  /** bite, claw, swipe, tail, sweep, stomp, slam, charge, pounce, breath, spit, roar. */
  ATTACKS: Readonly<Record<string, MonsterAttack>>;
  inShape(shape: Partial<AttackShape>, x: number, z: number, r?: number): boolean;
}

export interface GenMap { grid: string[]; readonly text: string; w: number; h: number }
export interface GenPart {
  dungeon(w?: number, h?: number, o?: { seed?: number | string; kind?: 'digger' | 'uniform' | 'rogue'; doors?: boolean; dug?: number }): GenMap & { rooms: { x: number; y: number; w: number; h: number; cx: number; cy: number }[]; start: { col: number; row: number }; end: { col: number; row: number } };
  cave(w?: number, h?: number, o?: { seed?: number | string; fill?: number; steps?: number; connect?: boolean }): GenMap;
  maze(w?: number, h?: number, o?: { seed?: number | string; kind?: 'backtracker' | 'eller' | 'divided' }): GenMap;
  heightmap(w?: number, h?: number, o?: { seed?: number | string; scale?: number; octaves?: number }): { w: number; h: number; data: Float32Array; at(x: number, y: number): number };
  islands(w?: number, h?: number, o?: { seed?: number | string; sea?: number; scale?: number }): GenMap & { heights: Loose };
  pattern(sample: string, w?: number, h?: number, o?: { seed?: number | string; n?: number; symmetry?: number; periodic?: boolean; tries?: number }): GenMap | null;
  fov(map: string | ((col: number, row: number) => boolean), col: number, row: number, radius?: number): Set<string>;
  /** Proven levels: makes levels until one passes check (false/null = throw away; true or a number, higher is better). Seeded. */
  proven<L>(make: (seed: number) => L, check: (level: L) => boolean | number | null | undefined, o?: { seed?: number | string; tries?: number; good?: number }): { level: L | null; score: number; tried: number; seed: number };
  /** Steps from one mark to another through anything that isn't a wall, or -1. */
  reach(text: string, from?: string | { col: number; row: number }, to?: string | { col: number; row: number }, o?: { walls?: string }): number;
}

export interface DragThing { x: number; y: number; w?: number; h?: number; r?: number; [k: string]: Loose }
export interface Drag {
  pieces: DragThing[]; slots: DragThing[]; readonly busy: boolean; readonly order: DragThing[];
  on(ev: 'pick' | 'over' | 'drop' | 'reject' | 'home' | 'reorder', fn: (...a: Loose[]) => void): Drag;
  piece<T extends DragThing>(p: T): T; slot<T extends DragThing>(s: T): T; remove(p: DragThing): void; at(x: number, y: number): DragThing | null;
  down(x: number, y: number, id?: number): DragThing | null; move(x: number, y: number, id?: number): void; up(x: number, y: number, id?: number): void;
  place(p: DragThing, s: DragThing | null): Drag; update(dt: number): Drag;
}
export interface History<S = Loose> {
  max: number; at: number; undos: number; redos: number; readonly steps: { state: S; label: string }[];
  readonly canUndo: boolean; readonly canRedo: boolean; readonly undoLabel: string | null; readonly redoLabel: string | null; readonly back: number; readonly ahead: number;
  on(ev: 'change' | 'undo' | 'redo', fn: (h: History<S>) => void): History<S>;
  push(state: S, label?: string, o?: { merge?: string | number | null }): History<S>; group(state: S, label: string, fn: () => void): History<S>;
  undo(n?: number): S | null; redo(n?: number): S | null; now(i?: number): S; restart(): S; clear(state: S): History<S>;
  pack(keep?: number): Loose; unpack(d: Loose): History<S>;
}
export interface HistoryPart { History: new <S = Loose>(start: S, o?: { max?: number }) => History<S> }
export interface ItemDef { stack?: number; kind?: string; weight?: number; [k: string]: Loose }
export interface ItemStack { id: string; n: number }
export interface Inventory {
  defs: Record<string, ItemDef>; slots: (ItemStack | null)[]; equip: Record<string, ItemStack | null>; extra: Record<string, string>; readonly weight: number; readonly free: number;
  on(ev: 'add' | 'take' | 'full' | 'move' | 'sort', fn: (...a: Loose[]) => void): Inventory;
  count(id: string): number; has(id: string, n?: number): boolean; all(): ItemStack[]; add(id: string, n?: number): number; take(id: string, n?: number): boolean;
  at(where: number | string): ItemStack | null; fits(s: ItemStack | null, where: number | string): boolean; move(from: number | string, to: number | string, n?: number): boolean;
  split(from: number | string): number; sort(by?: ((a: string, b: string) => number) | null): Inventory; save(): Loose; load(d: Loose): Inventory;
}
export interface Recipe { id: string; needs: Record<string, number>; makes: number; keep: string[]; at: string | null; time: number; name: string }
export interface CraftJob { recipe: Recipe; left: number; inv: Loose }
export interface Recipes {
  list: Recipe[];
  add(id: string, needs: Record<string, number>, o?: { makes?: number; keep?: string[]; at?: string | null; time?: number; name?: string }): Recipes;
  recipe(id: string, inv?: Loose, at?: string | null): Recipe | null; missing(id: string, inv: Loose, at?: string | null): Record<string, number> | null;
  can(inv: Loose, at?: string | null): Recipe[]; times(id: string, inv: Loose, at?: string | null): number; uses(item: string): Recipe[]; make(id: string, inv: Loose, at?: string | null): Recipe | null;
  timer: { jobs: CraftJob[]; on(ev: 'done', fn: (r: Recipe, over: number) => void): Loose; progress(job: CraftJob): number; update(dt: number): void; clear(): void };
}
export interface TownPlanOptions { seed?: number; kind?: 'village' | 'castle'; houses?: number; name?: string }
export interface TownBuilding { id: number; role: 'inn' | 'smithy' | 'store' | 'bakery' | 'hall' | 'home' | 'house' | 'keep' | 'barracks'; style: string; floors: number; x: number; z: number; turn: number; w: number; d: number; door: { x: number; z: number }; front: { x: number; z: number }; name: string | null; beds: number; [k: string]: Loose }
export interface TownPlan {
  name: string; seed: number; kind: 'village' | 'castle'; heading: number; radius: number;
  roads: { kind: 'main' | 'lane'; points: [number, number][]; width: number }[]; square: { x: number; z: number; r: number };
  buildings: TownBuilding[]; props: { kind: string; x: number; y?: number; z: number; turn: number; at?: number; [k: string]: Loose }[];
  walls: { kind: 'wall' | 'tower' | 'gate'; x: number; z: number; turn: number; length?: number; width?: number }[]; gates: { x: number; z: number; turn: number }[];
  lights: { x: number; y: number; z: number; turn: number; building: number }[]; fields: { x: number; z: number; w: number; d: number; turn: number }[];
  edge: { x: number; z: number }[]; wander: { x: number; z: number }[]; nodes: { x: number; z: number; tag: string }[]; links: [number, number][][];
}
export interface TownSlot { from: number; to: number; at: 'home' | 'work' | 'inn' | 'square' | 'wander' | 'field' | 'patrol' | 'gate' | number | { x: number; z: number }; do: string }
export interface TownPerson { id: number; name: string; job: string; home: number; work: number; routine: TownSlot[]; x: number; z: number; turn: number; moving: boolean; doing: string; inside: number; slot: TownSlot | null; held: number; member: Loose; data: Record<string, Loose> }
export interface WorldClock {
  time: number; speed: number; dawn: number; dusk: number; readonly waiting: boolean; hour: number; readonly day: number; readonly night: boolean; readonly dark: number;
  readonly part: 'night' | 'dawn' | 'morning' | 'noon' | 'afternoon' | 'evening';
  set(hour: number, day?: number): WorldClock; until(hour: number | 'dawn' | 'dusk'): number;
  wait(hours: number, o?: { over?: number }): Promise<WorldClock>; sleep(hour?: number | 'dawn' | 'dusk', o?: { over?: number }): Promise<WorldClock>;
  every(hour: number | 'dawn' | 'dusk', fn: (day: number) => void): () => void; update(dt: number): WorldClock; pack(): Loose; unpack(d: Loose): WorldClock;
}
export interface TownFolk {
  people: TownPerson[]; town: TownPlan; speed: number;
  update(dt: number): TownFolk; settle(): TownFolk; hold(p: TownPerson, seconds?: number, face?: { x: number; z: number } | null): TownPerson;
  near(x: number, z: number, r?: number): TownPerson[]; at(building: number | TownBuilding): TownPerson[]; of(job: string): TownPerson[];
  rest(hours?: number | 'dawn' | 'dusk', where?: { x: number; z: number } | null): { ok: boolean; why?: string; hours?: number; done?: Promise<WorldClock> };
  on(ev: 'arrive' | 'slot', fn: (p: TownPerson) => void): TownFolk; pack(): Loose; unpack(d: Loose): TownFolk;
}
export interface TownShop {
  name: string; money: number; stock: Record<string, { price: number; count: number; restock: number }>; readonly open: boolean; keeper: TownPerson | null;
  priceOf(id: string, o?: { selling?: boolean }): number | null; restock(): TownShop;
  buy(id: string, n?: number, wallet?: { money: number }, inventory?: Inventory | null): { ok: boolean; cost?: number; why?: string };
  sell(id: string, n?: number, wallet?: { money: number }, inventory?: Inventory | null): { ok: boolean; paid?: number; why?: string };
  pack(): Loose; unpack(d: Loose): TownShop;
}
export interface NightMonster { id: number; kind: string; x: number; z: number; turn: number; state: 'prowl' | 'hunt' | 'flee'; speed: number; sense: number; data: Record<string, Loose> }
export interface TownNight {
  monsters: NightMonster[]; readonly active: boolean; readonly time: boolean;
  update(dt: number, hero?: { x: number; z: number } | null): TownNight; near(x: number, z: number, r?: number): NightMonster[]; lit(x: number, z: number): boolean;
  spawn(hero?: { x: number; z: number } | null): NightMonster | null; kill(m: NightMonster): TownNight; clear(): TownNight;
  on(ev: 'spawn' | 'gone', fn: (m: NightMonster) => void): TownNight; pack(): Loose; unpack(d: Loose): TownNight;
}
export interface Town3D {
  plan: TownPlan; group: Loose; buildings: (TownBuilding & { mesh: Loose; y: number })[]; walls: Loose[]; gate: Loose | null; solid: Loose; dark: number;
  update(dt?: number): Town3D; open(k?: number): Town3D; buildingAt(x: number, z: number): (TownBuilding & { mesh: Loose }) | null;
  drawMap(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, o?: { at?: { x: number; z: number }; range?: number; turn?: number; colours?: Record<string, string> }): void; remove(): void;
}
export type DungeonKind = 'door' | 'locked' | 'gate' | 'lever' | 'plate' | 'chest' | 'trap' | 'secret' | 'torch' | 'pillar' | 'barrel' | 'crate';
export interface DungeonThing {
  id: number; kind: DungeonKind; col: number; row: number; x: number; z: number; axis?: 'x' | 'z'; face?: [number, number]; key?: string; group?: string; want?: boolean;
  on?: boolean; open?: boolean; found?: boolean; down?: boolean; armed?: boolean; fired?: number; loot?: { id: string; n: number }[]; mesh?: Loose;
}
export interface DungeonLayout {
  cols: number; rows: number; size: number; x0: number; z0: number; grid: string[]; rooms: { id: number; col: number; row: number; cols: number; rows: number; x: number; z: number }[];
  start: { col: number; row: number; x: number; z: number } | null; exit: { col: number; row: number; x: number; z: number } | null; marks: Record<string, { col: number; row: number; x: number; z: number }[]>; things: DungeonThing[];
}
export type DungeonEvent = 'open' | 'shut' | 'unlock' | 'lever' | 'solved' | 'press' | 'release' | 'trap' | 'loot' | 'secret';
export interface DungeonInventory { has(id: string): boolean; take?(id: string, n: number): unknown; add(id: string, n: number): unknown }
export interface DungeonUse { ok: boolean; thing?: DungeonThing; why?: 'locked' | 'nothing' | 'blocked'; loot?: { id: string; n: number }[] }
export interface DungeonRulesT {
  L: DungeonLayout; things: DungeonThing[]; seen: Uint8Array; solved: Set<string>;
  on(ev: DungeonEvent, fn: (thing: DungeonThing, more?: Loose) => void): DungeonRulesT; cellAt(x: number, z: number): { col: number; row: number; ch: string } | null; open(col: number, row: number): boolean;
  near(x: number, z: number, r?: number): DungeonThing[]; spot(t: DungeonThing): { x: number; z: number }; use(what: DungeonThing | { x: number; z: number }, o?: { inventory?: DungeonInventory | null }): DungeonUse;
  check(group: string): void; step(dt: number, feet?: { x: number; z: number }[]): void; see(x: number, z: number): void; find(mark: string): { col: number; row: number; x: number; z: number }[];
  pack(): Loose; unpack(d: Loose): DungeonRulesT;
}
export interface Dungeon3D {
  layout: DungeonLayout; rules: DungeonRulesT; things: DungeonThing[]; group: Loose; start: { x: number; y: number; z: number }; exit: { x: number; y: number; z: number } | null; solid: Loose;
  on(ev: DungeonEvent, fn: (thing: DungeonThing, more?: Loose) => void): Dungeon3D;
  /** Each frame: the hero's position (or several: companions, anything heavy) presses plates, fires traps and fills in the map; doors, gates and lids move to match. */
  update(dt?: number, hero?: { x: number; z: number } | { position: { x: number; z: number } } | ({ x: number; z: number })[] | null): Dungeon3D;
  use(what: DungeonThing | { x: number; z: number } | { position: { x: number; z: number } }, o?: { inventory?: DungeonInventory | null }): DungeonUse;
  near(p: { x: number; z: number } | { position: { x: number; z: number } }, r?: number): DungeonThing[]; cellAt(p: { x: number; z: number }): { col: number; row: number; ch: string } | null;
  spot(t: DungeonThing | { col: number; row: number }): { x: number; y: number; z: number }; find(mark: string): { x: number; y: number; z: number }[];
  drawMap(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, o?: { at?: { x: number; z: number } | null; turn?: number; all?: boolean; colours?: Record<string, string> }): void;
  settle(dt: number): void; pack(): Loose; unpack(d: Loose): Dungeon3D; remove(): void;
}
/** A ground gait (a flyer in the air is 'fly'). */
export type MountGait = 'stand' | 'walk' | 'trot' | 'canter' | 'gallop' | 'back' | 'fly';
export interface MountEvent { type: 'gait' | 'tired' | 'rested' | 'jump' | 'land' | 'takeoff' | 'bump' | 'strike' | 'shoot'; gait?: MountGait; was?: MountGait; speed?: number; thing?: Loose; side?: 'left' | 'right' | 'front'; at?: XYZ; radius?: number; power?: number; dir?: XYZ; from?: XYZ }
export interface MountInput { stick?: { x: number; y: number } | null; jump?: boolean; urge?: boolean; rein?: boolean; climb?: number; land?: boolean }
export interface Mount {
  /** The creature. */
  beast: Loose;
  /** Metres a second each gait runs at (and fly for a flyer). */
  speeds: Record<MountGait | 'fly', number>;
  speed: number; yaw: number; gait: MountGait;
  /** The gait it is urged to (stick forward runs up to it). */
  want: MountGait;
  air: boolean; flying: boolean; flies: boolean; onGround: boolean;
  /** 0..1: the gallop spends it; tired at 0 (no gallop until it is back over a third). */
  stamina: number; tired: boolean;
  /** How the rider sits: 0 deep in the saddle .. 1 up and forward over the neck. */
  posture: number;
  events: MountEvent[];
  /** Who is in the saddle or getting on. */
  readonly rider: Loose;
  /** The saddle seat ({ saddle: { who, point, ... } }), as a vehicle's seats. */
  seats: Record<string, Loose>;
  /** The walks on and off in progress. */
  readonly trips: { person: Loose; kind: string; step: string; done: boolean; then(fn: (t: Loose) => void): Loose }[];
  on(type: MountEvent['type'], fn: (e: MountEvent) => void): Mount;
  place(x?: number, y?: number, z?: number, turn?: number): Mount;
  /** Someone walks to its left side and gets on (person.vehicle is the mount from then). */
  enter(person: Loose, o?: { walk?: number }): Loose;
  /** Whoever is on gets off and stands beside it. */
  exit(): Loose;
  /** Puts someone in the saddle at once / takes them off at once. */
  putIn(person: Loose): Mount; takeOut(person: Loose): Loose;
  /** Each frame: moves it, plays its gait and sits the rider. */
  ride(dt: number, input?: MountInput): Mount;
  urge(): Mount; rein(): Mount;
  takeOff(): void;
  /** A blow from the saddle (its hit comes as a 'strike' event, harder at speed). */
  strike(side?: 'left' | 'right' | 'front', o?: { power?: number; time?: number }): boolean;
  /** Looses an arrow from the saddle (a 'shoot' event). */
  shoot(dir?: XYZ | null, o?: { time?: number }): boolean;
  /** A stick that takes it towards a point: pass to ride(). */
  steerTo(x: number, z: number, o?: { stop?: number; gait?: MountGait }): { x: number; y: number };
  pack(): { x: number; y: number; z: number; r: number; s: number }; unpack(d: Loose): Mount;
  remove(): void;
}
export interface MountsPart {
  /** A creature to ride. o: world (found), ground(x, z) without one, fly, saddle (false, or { colour, dark, blanket }), reins (false), turn, stamina (seconds of gallop), jump (metres), seat (metres back from the middle of the back), link. */
  Mount: new (beast: Loose, o?: { world?: Loose; ground?: (x: number, z: number) => number; fly?: boolean; saddle?: false | { colour?: string; dark?: string; blanket?: string }; reins?: boolean; turn?: number; stamina?: number; jump?: number; seat?: number; link?: boolean }) => Mount;
  GAITS: readonly MountGait[];
}
export interface DungeonPart {
  /** A dungeon map (gs.gen's dungeon(), cave() or maze(), or text) built in a Next Gen view: walls, doors, a locked door and its key, a lever gate, plates, traps, chests, a secret wall, torches; solid in the World3D. */
  Dungeon: new (view: Loose, o: { map: string | { text: string; rooms?: Loose[] }; seed?: number; size?: number; height?: number; dress?: boolean; ceiling?: boolean; at?: { x?: number; y?: number; z?: number }; world?: Loose | false; lamps?: boolean; hints?: boolean; loot?: (chest: DungeonThing) => { id: string; n: number }[]; trapRearm?: number; materials?: { wall?: Loose; floor?: Loose; ceiling?: Loose; trim?: Loose; wood?: Loose; iron?: Loose }; link?: boolean }) => Dungeon3D;
  /** The map read and dressed, as plain data (no 3D). */
  layout(map: string | { text: string; rooms?: Loose[] }, o?: { size?: number; seed?: number; dress?: boolean }): DungeonLayout;
  /** The rules alone (what is open, found and taken): for a 2D game or a test. */
  DungeonRules: new (layout: DungeonLayout, o?: { loot?: (chest: DungeonThing) => { id: string; n: number }[]; trapRearm?: number }) => DungeonRulesT;
  /** The map letters: D door, K locked, G gate, V lever, O plate, C chest, X trap, H secret, T torch, P pillar, B barrel, R crate. */
  LEGEND: Record<string, DungeonKind>;
}
export interface TownPart {
  /** The world's time of day: hour, day, night, dark (0..1), wait()/sleep() to pass time, every(hour, fn). Drives the game's Sky by itself. */
  Clock: new (o?: { hour?: number; day?: number; speed?: number; dawn?: number; dusk?: number; sky?: Loose | false; link?: boolean }) => WorldClock;
  /** A village or a castle town laid out from a seed, as plain data (gs.city.Town builds it in 3D). */
  plan(o?: TownPlanOptions): TownPlan;
  /** A way through a town along its roads, from one spot to another. */
  route(plan: TownPlan, from: { x: number; z: number }, to: { x: number; z: number }): { x: number; z: number }[];
  /** Townsfolk who live their day by the clock: sleep, work, eat, drink at the inn, chat on the square; they hide when monsters are about. */
  Folk: new (plan: TownPlan, o?: { count?: number; clock?: WorldClock; seed?: number; speed?: number; crowd?: Loose; moves?: { walk?: string; idle?: string; sit?: string; work?: string }; night?: TownNight; routines?: Record<string, TownSlot[]>; ground?: (x: number, z: number) => number; link?: boolean; budget?: ActorBudget; near?: (person: TownPerson) => boolean }) => TownFolk;
  /** A shop with opening hours, stock that restocks each morning, buying and selling; faction: whose shop, priced by a gs.rpg Reputation's standing with it (found by itself); price: your own, which wins. */
  Shop: new (o?: { name?: string; stock?: Record<string, { price: number; count?: number; restock?: number }>; hours?: [number, number]; clock?: WorldClock; keeper?: TownPerson | null; money?: number; buys?: boolean | string[] | ((id: string) => number | null); sells?: number; price?: (base: number, o: { id: string; selling: boolean }) => number; faction?: string | null; reputation?: Loose | false; link?: boolean }) => TownShop;
  /** Monsters that come in from the wild at night, keep off torches, hunt the hero when near and go at dawn. */
  Night: new (plan: TownPlan, o?: { clock?: WorldClock; kinds?: (string | { kind: string; weight?: number; speed?: number; sense?: number })[]; every?: number; max?: number; from?: number; to?: number; away?: number; light?: number | false; seed?: number; steer?: boolean; link?: boolean }) => TownNight;
  /** Each kind of townsperson's day. */
  readonly ROUTINES: Record<string, TownSlot[]>;
  /** Is hour h in [a, b), wrapping midnight? */
  between(h: number, a: number, b: number): boolean;
}
export interface ItemsPart {
  Inventory: new (defs?: Record<string, ItemDef>, o?: { slots?: number; extra?: Record<string, string>; stack?: number; weight?: number; link?: boolean }) => Inventory;
  Recipes: new (defs?: Record<string, ItemDef>) => Recipes;
}
export interface AdvSpot { id: string; room: string; x?: number; y?: number; w?: number; h?: number; r?: number; poly?: [number, number][]; z?: number; look?: string | ((s: AdvSpot) => string); take?: boolean | string; took?: string; exit?: string; locked?: string | boolean; talk?: string | ((s: AdvSpot) => string); cant?: string | ((item: string) => string); when?: () => boolean; walk?: [number, number]; [k: string]: Loose }
export interface AdvRoom { id: string; name: string; spots: AdvSpot[]; map?: [number, number]; spot(id: string, s: Partial<AdvSpot>): AdvRoom; [k: string]: Loose }
export interface AdvResult { spot: AdvSpot | null; did: 'take' | 'exit' | 'use' | 'look' | 'talk' | 'locked' | 'cant' | 'nothing'; text: string | null }
export interface Adventure {
  rooms: Map<string, AdvRoom>; here: string; seen: Set<string>; flags: Record<string, Loose>; bag: Loose; lines: { nothing: string; cant: string };
  on(ev: 'say' | 'enter' | 'take' | 'exit' | 'use' | 'look' | 'talk' | 'locked' | 'cant' | 'nothing' | 'flag' | 'combine', fn: (...a: Loose[]) => void): Adventure;
  room(id: string, o?: { map?: [number, number]; name?: string; [k: string]: Loose }): AdvRoom; spot(id: string, room?: string): AdvSpot | null; spots(room?: string): AdvSpot[]; at(x: number, y: number, room?: string): AdvSpot | null;
  rule(item: string, target: string, fn: (spot: AdvSpot | null, item: string, other?: string) => string | void, o?: { keep?: boolean }): Adventure;
  flag(k: string): Loose; flag(k: string, v: Loose): Adventure; unlock(room: string, spot: string): Adventure; isLocked(s: AdvSpot): boolean; go(room: string): Adventure; say(text: string, spot?: AdvSpot): string;
  tap(x: number, y: number, item?: string | null): AdvResult; act(s: AdvSpot, item?: string | null, verb?: 'look' | null): AdvResult; combine(a: string, b: string): string | null;
  walkTo(s: AdvSpot, floorY?: number | null): { x: number; y: number };
  map(): { id: string; name: string; col: number; row: number; here: boolean; links: string[] }[];
  drawMap(c: CanvasRenderingContext2D, x: number, y: number, o?: { w?: number; h?: number; gap?: number; room?: string; here?: string; line?: string; text?: string; font?: string }): void;
  save(): Loose; load(d: Loose): Adventure;
}
export interface AdventurePart { Adventure: new (o?: { start?: string | null; bag?: Loose }) => Adventure }
export interface HexCell { q: number; r: number; x: number; y: number; corners: [number, number][]; data: Record<string, Loose> }
export interface HexMap {
  size: number; pointy: boolean; cells: Map<string, HexCell>; readonly list: HexCell[];
  add(q: number, r: number): HexCell; remove(c: HexCell): HexMap; cell(q: number, r: number): HexCell | null; at(x: number, y: number): HexCell | null; each(fn: (c: HexCell) => void): HexMap;
  neighbours(c: HexCell): HexCell[]; distance(a: HexCell, b: HexCell): number; line(a: HexCell, b: HexCell): HexCell[]; range(c: HexCell, n: number): HexCell[]; ring(c: HexCell, n: number): HexCell[];
  reach(from: HexCell, moves: number, cost?: (c: HexCell, from: HexCell) => number): Map<HexCell, number>; path(a: HexCell, b: HexCell, cost?: (c: HexCell, from: HexCell) => number): HexCell[] | null;
  sees(a: HexCell, b: HexCell, blocks?: (c: HexCell) => boolean): boolean; save(): Loose; load(d: Loose): HexMap;
  /** The box round every cell, in game units (x, y its top left). */
  readonly bounds: { x: number; y: number; w: number; h: number };
  shift(dx: number, dy: number): HexMap;
  /** Moves the map so its middle is at x, y. */
  centre(x: number, y: number): HexMap;
}
export interface Iso {
  tw: number; th: number; x: number; y: number; zh: number;
  toScreen(tx: number, ty: number, z?: number): { x: number; y: number }; toTile(x: number, y: number): { tx: number; ty: number }; corners(tx: number, ty: number, z?: number): [number, number][];
  sort<T extends { tx: number; ty: number; z?: number }>(list: T[]): T[];
}
export interface HexPart {
  /** x, y: the map's TOP LEFT corner. cx, cy: put the map's middle there instead. */
  HexMap: new (o?: { size?: number; pointy?: boolean; shape?: 'rect' | 'hex' | 'none'; w?: number; h?: number; radius?: number; x?: number; y?: number; cx?: number; cy?: number }) => HexMap;
  Iso: new (o?: { tw?: number; th?: number; x?: number; y?: number; zh?: number | null }) => Iso;
}
export interface XY { x: number; y: number; [k: string]: Loose }
export interface Select<T extends XY = XY> {
  chosen: Set<T>; readonly list: T[]; box: { x: number; y: number; w: number; h: number } | null;
  on(ev: 'change', fn: (list: T[]) => void): Select<T>; has(t: T): boolean; set(list: T[]): Select<T>; clear(): Select<T>; near(x: number, y: number): T | null;
  down(x: number, y: number): void; move(x: number, y: number): void; up(x: number, y: number): boolean;
}
export interface FlowField { w: number; h: number; size: number; dist: Float32Array; tile(x: number, y: number): { tx: number; ty: number }; to(tx: number, ty: number, force?: boolean): FlowField; at(tx: number, ty: number): number; dir(x: number, y: number): { x: number; y: number } }
export interface BuildGrid { w: number; h: number; size: number; things: Set<Loose>; at(tx: number, ty: number): Loose; free(tx: number, ty: number): boolean; fits(tx: number, ty: number, fw?: number, fh?: number): boolean; snap(x: number, y: number, fw?: number, fh?: number): { tx: number; ty: number; x: number; y: number; ok: boolean }; place(thing: Loose, tx: number, ty: number, fw?: number, fh?: number): boolean; remove(thing: Loose): BuildGrid }
export interface RtsPart {
  Select: new <T extends XY = XY>(things: () => T[], o?: { radius?: number; drag?: number; kind?: (t: T) => Loose; doubleTap?: number }) => Select<T>;
  formation<T extends XY>(units: T[], x: number, y: number, o?: { shape?: 'grid' | 'line' | 'wedge' | 'circle'; gap?: number; facing?: number | null }): [T, { x: number; y: number }][];
  FlowField: new (w: number, h: number, size: number, cost?: (tx: number, ty: number) => number) => FlowField;
  BuildGrid: new (w: number, h: number, size: number, o?: { blocked?: (tx: number, ty: number) => boolean }) => BuildGrid;
  target<T extends XY>(from: XY, things: Iterable<T>, o?: { range?: number; by?: 'first' | 'last' | 'near' | 'far' | 'strong' | 'weak'; progress?: (t: T) => number; hp?: (t: T) => number }): T | null;
}
export type FBox = [number, number, number, number];
export interface FightMove { start: number; active: number; recover: number; hit?: FBox[] | FBox[][]; hurt?: FBox[]; input?: string; damage?: number; stun?: number; blockStun?: number; stop?: number; low?: boolean; high?: boolean; cancel?: string[]; cancelAny?: boolean; [k: string]: Loose }
export interface FightReader { window: number; buffer: number; dead: number; readonly dir: number; feed(x: number, y: number, buttons?: Record<string, boolean>, dt?: number, facing?: number): FightReader; take(b: string): boolean; holding(b: string): boolean; did(cmd: string): boolean; special(moves: Record<string, FightMove>): string | null; clear(): void }
export interface Fighter {
  moves: Record<string, FightMove>; x: number; y: number; facing: number; hp: number; maxHp: number; move: string | null; frame: number; stun: number; stop: number; blocking: boolean; blockLow?: boolean;
  readonly phase: 'start' | 'active' | 'recover' | 'stun' | 'idle'; readonly busy: boolean;
  on(ev: 'start' | 'active' | 'end' | 'hit' | 'blocked' | 'hurt' | 'block', fn: (...a: Loose[]) => void): Fighter;
  canCancel(name: string): boolean; start(name: string): boolean; update(dt: number): Fighter; hitboxes(): { x: number; y: number; w: number; h: number }[]; hurtboxes(): { x: number; y: number; w: number; h: number }[];
}
/** A 3D melee move: frames (60ths) and where it lands. */
export interface MeleeMove { button?: string; start: number; active: number; recover: number; reach: number; arc: number; height: 'high' | 'mid' | 'low'; damage: number; push: number; up?: number; stun?: number; lunge?: number; then?: Record<string, string>; knock?: boolean; trip?: boolean; unblockable?: boolean; pose?: string; armed?: boolean;
  /** How armour takes it. */ edge?: 'cut' | 'point' | 'blunt'; /** Blocked, it knocks the guard aside (a hook, a bash). */ guardBreak?: boolean; /** Only with a shield. */ shield?: boolean }
/** A weapon's numbers for Melee (gs.fight ARMS): added to its move set's (moves: its name), quick (sooner moves), hands. */
export interface MeleeArm { /** Blows that land (or are blocked) before it breaks; left: how many are left. */ wear?: number; left?: number; broken?: boolean; reach?: number; damage?: number; arc?: number; moves?: 'BLADES' | 'AXES' | 'SPEARS' | 'STAVES' | 'SWINGS' | 'FISTS'; edge?: 'cut' | 'point' | 'blunt'; quick?: number; hands?: 1 | 2; kind?: string }
/** How a shield guards: the arc it covers (radians), the share of a blow that gets through, parry frames. */
export interface MeleeShield { arc: number; chip: number; parry: number }
export interface MeleeHit { who: Loose; by: MeleeT; move: MeleeMove; name: string; blocked: boolean; damage: number; at: P3; push: P3; knock: boolean; trip: boolean; combo: number; left?: number;
  /** Turned aside by a guard raised just in time (no damage; the one who swung is left open). */ parried: boolean; /** What armour took. */ soaked: number; /** A shield took it. */ shield: boolean; /** The guard was knocked aside. */ guardBroken: boolean }
/** What a Brawler (or a Gang's member) wants to do this frame: walk (m/s), face (yaw), attack (a button), block, dodge (a way), counter (press counter()). */
export interface BrawlerThought { walk: { x: number; z: number }; face: number | null; attack: string | null; block: boolean; dodge: { x: number; z: number } | null; counter: boolean }
/** A thing a hold can be finished on: where, what (a FINISHES kind), the yaw its open side faces (walls, cars); taken while in use, holds: who was put in it (a bin). */
export interface FinishSpot { x: number; z: number; kind: 'wall' | 'post' | 'bin' | 'car' | 'bench' | string; face?: number; y?: number; taken?: boolean; holds?: MeleeT }
export interface FinishesT { reach: number; spots: FinishSpot[]; add(spot: FinishSpot): FinishesT; near(m: MeleeT): FinishSpot | null }
export interface MeleeT {
  body: Loose; moves: Record<string, MeleeMove>; radius: number; height: number; hp: number; maxHp: number; react: Loose; weapon: MeleeArm | null;
  shield: MeleeShield | null; parryWindow: number; armour: number | 'auto' | { high?: number; mid?: number; low?: number };
  /** The pose for its guard ('guard', 'armed', 'shieldUp', 'spearGuard'); the guard knocked aside (seconds left); left open after a parry (seconds left). */ guardPose: string; guardDown: number; open: number;
  /** The guard was raised in time to parry what lands now. */ readonly parrying: boolean;
  /** How much of a blow at a height with an edge its armour takes, 0..1. */ protect(height?: 'high' | 'mid' | 'low', edge?: 'cut' | 'point' | 'blunt'): number;
  move: MeleeMove | null; name: string | null; frame: number; stun: number; guard: boolean; target: Loose; combo: number; hits: MeleeHit[];
  /** After update: metres a second to move the body by (stepping in, a dodge), the yaw to turn to (or null), the pose for gs.poses and how far through it (rig.play(m.pose, { at: m.at, fade: .06 })). */
  walk: { x: number; z: number }; facing: number | null; pose: string | null; at: number;
  readonly pos: P3; readonly yaw: number; readonly phase: 'start' | 'active' | 'recover' | 'stun' | 'dodge' | 'block' | 'idle'; readonly busy: boolean; readonly untouchable: boolean;
  /** Presses a button ('light', 'heavy', 'low', 'push'): kept a moment, so a press early in a combo counts. */
  attack(button: string | null | undefined): MeleeT; block(on?: boolean): MeleeT; dodge(dir: { x: number; z: number }): boolean;
  /** Counters (a button of its own): a blow coming at this one, still starting (or just out), is caught on the next update; the one who swung is thrown off and left open, and this one strikes back at once ('counter': unblockable). Kept COUNTER_KEEP s; one that caught nothing locks it for COUNTER_LOCK s. False while it can't. */ counter(): boolean;
  /** How close this one's blow is to landing, 0..1 through its start-up, for the game to show (a red flash that grows); 0 with nothing coming that can be countered. */ readonly tell: number;
  /** The one caught by a counter this frame (or null), and how many it has made. */ caught: MeleeT | null; counters: number;
  /** A hold (attack('grab'), fists): the one this one holds, or is held by; pair says who is with whom and in which paired move ('clinch' | 'knee' | 'throw') how far through, for both their poses ('clinch', 'clinchKnee', 'throw'; 'held', 'heldHit'). While holding, 'light' knees, 'heavy' throws (throwDir, or the way it faces), 'push' shoves off; the one held presses to take the grip (0..1) and breaks free at none. */
  holding: MeleeT | null; heldBy: MeleeT | null; pair: { with: MeleeT; as: 'holding' | 'held'; move: 'clinch' | 'knee' | 'throw'; at: number } | null; grip: number; knees: number; throwDir: { x: number; z: number } | null;
  /** Things in the world it can finish a hold on (a Finishes), the one 'heavy' would use now (for a prompt), the finish under way, and whether this one was finished (out of the fight). */
  finishes: FinishesT | null; finishNear: FinishSpot | null; finishing: Loose; out: boolean;
  /** Finishes the one held on this spot now (false if none is held or the kind isn't in FINISHES). */ finish(spot: FinishSpot): boolean;
  /** Takes up a weapon (a kind of ARMS or its numbers): its move set, its guard, its blows left (weapon.left). */ arm(weapon: string | MeleeArm): MeleeArm;
  /** Lets go of the weapon (back to its hands): returns it, or null. */ disarm(): MeleeArm | null;
  /** What it fights with with nothing in its hands (FISTS, or the moves it was made with). takes: a counter on an armed blow keeps the weapon it takes off them. */ hand: Record<string, MeleeMove>; takes: boolean;
  /** Lets go (push: { x, z } m/s the one held goes off with; stun: their frames). */ release(push?: { x: number; z: number } | null, stun?: number): MeleeT;
  pick(foes: Loose[]): Loose; start(name: string): boolean; stats(m: MeleeMove): MeleeMove; reset(): MeleeT;
  /** Steps the frames, takes buffered presses, turns and steps in onto the foe locked on to, and returns what landed this frame. Hits on a Melee give it stun and take its hp; with react (Reactions) on the one hit, it staggers, trips or falls. */
  update(dt: number, foes?: Loose[]): MeleeHit[];
  on(ev: 'start' | 'active' | 'end' | 'hit' | 'blocked' | 'parried' | 'hurt' | 'block' | 'parry' | 'dodge' | 'counter' | 'countered' | 'grab' | 'grabbed' | 'throw' | 'thrown' | 'let go' | 'free' | 'broke free' | 'finishing' | 'finish' | 'finished' | 'armed' | 'unarmed' | 'broke' | 'disarm', fn: (...a: Loose[]) => void): MeleeT;
}
export interface FightPart {
  /**
   * Melee between people in a 3D world: body an Object3D (position, rotation.y) or { x, y, z, yaw }. moves (FISTS, or SWINGS for something held
   * in both hands); radius (.35), height (1.8), lock (3.5 m to lock on), turn (10 rad/s onto the target), react (a Reactions on this body),
   * buffer (.25 s), weapon ({ reach, damage, arc } added to its moves, or a kind of ARMS: 'sword', 'axe', 'spear'... with its move set), hp (100),
   * shield (true or { arc, chip, parry }: a wider guard that takes low blows and lets nothing through; 'push' bashes), parry (frames before a blow
   * lands that a guard raised then parries it, 6), armour (0..1, { high, mid, low }, or 'auto': what a gs.models.human body wears).
   */
  Melee: new (body: Loose, o?: { moves?: Record<string, MeleeMove>; radius?: number; height?: number; lock?: number; turn?: number; react?: Loose; buffer?: number; weapon?: MeleeArm | keyof FightPart['ARMS'] | null; hp?: number; shield?: boolean | Partial<MeleeShield> | null; parry?: number; armour?: number | 'auto' | { high?: number; mid?: number; low?: number }; finishes?: FinishesT | null }) => MeleeT;
  /** A ready-made 3D brawler: think(dt, me, foe) gives { walk, face, attack, block, dodge } for your game to do. skill 0..1 or a gs.brains Dial (result(playerWon) at the end). */
  Brawler: new (o?: { skill?: Skill | number; speed?: number; rng?: () => number; mean?: number; counters?: boolean }) => { skill: Loose; /** Your own pick of the button for a fresh attack (foe, me) => button, or null for its own. */ choose: ((foe: MeleeT, me: MeleeT) => string | null) | null; think(dt: number, me: MeleeT, foe: MeleeT): BrawlerThought; result(playerWon: boolean): Loose };
  /**
   * A group of foes against one, taking turns: tokens (2) may attack at once, the rest circle at ring metres (2.6), kept apart, guard up; a token goes
   * to the one best placed (in front and near, now and then one from behind) and back when its attack ends (or after hold s, 2.5), then rest s (.6).
   * It learns what lands on this player (works: each button's share of blows that landed, learn: how fast, .15) and throws more of it. add(melee, o)
   * each foe; while the player holds one, the rest hold off their next blow for grace s (1.4); think(dt, player) each frame gives each Melee's { walk, face, attack, block, dodge, counter } to do.
   */
  Gang: new (o?: { tokens?: number; ring?: number; hold?: number; rest?: number; learn?: number; skill?: Skill | number; speed?: number; rng?: () => number; mean?: number; counters?: boolean; grace?: number }) => {
    tokens: number; ring: number; members: { melee: MeleeT; ai: Loose; token: boolean }[];
    /** What lands on this player, 0..1 a button: keep it for the next fight with them. */ works: Record<'light' | 'heavy' | 'low' | 'push' | 'grab', number>;
    stats: { turns: number; most: number; landed: number; stopped: number; countered: number };
    add(melee: MeleeT, o?: { skill?: Skill | number; speed?: number; counters?: boolean }): { melee: MeleeT; ai: Loose; token: boolean };
    remove(melee: MeleeT): Loose; pick(foe?: MeleeT): string; think(dt: number, foe: MeleeT): Map<MeleeT, BrawlerThought>;
  };
  /** A counter press is kept this long (s); one that caught nothing locks counters for COUNTER_LOCK s. */ COUNTER_KEEP: number; COUNTER_LOCK: number;
  /** Weapons lying about: add(kind, x, z), drop(weapon, x, z) (keeps its blows left), near(m, r) for a prompt, take(m, item) arms m (what it held is dropped). items for the game to draw. */
  Weapons: new () => { items: { kind: string; x: number; z: number; y: number; turn: number; weapon: MeleeArm }[]; add(kind: string, x: number, z: number, o?: { y?: number; turn?: number }): Loose; drop(w: MeleeArm, x: number, z: number, o?: { y?: number; turn?: number }): Loose; near(m: MeleeT, r?: number): Loose; take(m: MeleeT, item?: Loose): MeleeArm | null };
  /** The finishes by kind: off (m out from the thing), len (s), at (0..1, when it lands), damage, push (m/s into it), pose (the holder's), stays (the one held is kept there: a bin). */
  FINISHES: Record<string, { off: number; len: number; at: number; damage: number; push: number; pose: string; stays?: boolean }>;
  /** The things a hold can be finished on: spots, or (x, z, r) => spots near there (gs.city: city.finishSpots); reach (2.4 m). Give it to Melee's finishes. */
  Finishes: new (spots?: FinishSpot[] | ((x: number, z: number, r: number) => FinishSpot[]), o?: { reach?: number }) => FinishesT;
  /** Holds: gap (m in front), most (s), knee (damage), knees (a hold's most), throwV and throwUp (m/s), press (grip a press takes), regrip (a second), kneeT and throwT (s). */ HOLD: { gap: number; most: number; knee: number; knees: number; throwV: number; throwUp: number; press: number; regrip: number; kneeT: number; throwT: number };
  /** Fists and feet: jab, cross, hook, uppercut (light chain), kick, knee (heavy), sweep (low: trips), shove (push: unblockable). */
  FISTS: Record<string, MeleeMove>;
  /** Swinging something held: swing, backhand, overhead, jabWith, sweep. */
  SWINGS: Record<string, MeleeMove>;
  /** A one-handed sword (or a dagger): slash, cutBack, chop (light chain), thrust (heavy), lowCut (low), bash (push, with a shield), shove. */
  BLADES: Record<string, MeleeMove>;
  /** An axe or a mace: hack, hackBack, cleave (puts them down), hook (low: pulls the guard aside), bash, shove. */
  AXES: Record<string, MeleeMove>;
  /** A spear: thrust, thrust2, lunge (heavy), sweep (low: trips), shaft (push). */
  SPEARS: Record<string, MeleeMove>;
  /** A staff: swing, backhand, overhead, jab (heavy), sweep, shaft. */
  STAVES: Record<string, MeleeMove>;
  /** The move sets by name. */
  MOVESETS: Record<'FISTS' | 'SWINGS' | 'BLADES' | 'AXES' | 'SPEARS' | 'STAVES', Record<string, MeleeMove>>;
  /** Each weapon's numbers for Melee (gs.combat's ARSENAL melee entries are these). */
  ARMS: Record<'bat' | 'pipe' | 'wrench' | 'baton' | 'sword' | 'longsword' | 'dagger' | 'axe' | 'mace' | 'spear' | 'staff', MeleeArm>;
  /** How a shield guards by default. */
  SHIELD: MeleeShield;
  Reader: new (o?: { window?: number; buffer?: number; dead?: number }) => FightReader;
  Fighter: new (moves: Record<string, FightMove>, o?: { x?: number; y?: number; facing?: number; hurt?: FBox[]; hp?: number }) => Fighter;
  clash(a: Fighter, b: Fighter): { move: FightMove; name: string; blocked: boolean; x: number; y: number } | null;
  /** new Opponent(api, { name, skill, learn, rng }) in make(); join(its fighter, the player's) each round; think(dt) each frame. */
  Opponent: new (api?: GameApi | null, o?: { name?: string; skill?: Skill; /** false: it never learns the player. */ learn?: boolean; rng?: () => number }) => FightOpponent;
}
/** What a fighting game's Opponent wants to do this frame, for your game to do. */
export interface FightWant { /** 1 towards the player, -1 away, 0. */ walk: -1 | 0 | 1; block: false | 'high' | 'low'; /** A move to start now, or null. */ move: string | null }
/**
 * A ready-made opponent for a fighting game (Tiny Brains). It reads its moves' frames for what reaches, what is fast
 * and what is safe; punishes a move that missed or was blocked, takes its follow-ups, goes round a guard it can see,
 * and guards what it sees coming, a person's reaction time after the move began. What is too fast to react to it must
 * expect: it learns how high this player attacks from each distance, how eager they are, how they guard and whether
 * they punish, across rounds and sessions.
 */
export interface FightOpponent {
  /** 0..1, or a gs.brains.Dial. Set it any time. */
  skill: Skill;
  /** The two fighters of a round: its own, and the player's. Call it for each new pair. */
  join(me: Fighter, foe: Fighter): FightOpponent;
  /** Each frame: what it wants to do. */
  think(dt?: number, me?: Fighter, foe?: Fighter): FightWant;
  /** What it expects of the player from `dist` apart: chances for how high their next attack is, and the attacks they begin a second while it is in their reach. */
  expect(dist?: number): { mid: number; low: number; high: number; eager: number };
  /** How it expects the player to be guarding when it attacks. */
  guard(): { open: number; high: number; low: number };
  /** The end of a round: did the player win? Tells a Dial given as its skill, and saves what it learned. */
  result(playerWon: boolean | 'draw' | number): FightOpponent;
  /** Forgets how the player fights. */
  forget(): FightOpponent;
}
export interface BulletOpts { accel?: number; turn?: number; wave?: [number, number]; home?: number; kind?: number; life?: number }
export interface Bullets {
  max: number; w: number; h: number; margin: number; n: number; readonly count: number; target: { x: number; y: number } | null;
  x: Float32Array; y: Float32Array; sp: Float32Array; an: Float32Array; kind: Uint8Array;
  fire(x: number, y: number, speed: number, angle: number, o?: BulletOpts): number; kill(i: number): void; update(dt: number, target?: { x: number; y: number } | null): void;
  each(fn: (x: number, y: number, kind: number, angle: number, i: number) => void): void;
  hit(x: number, y: number, r?: number, graze?: number, size?: (kind: number) => number): { hit: number; grazed: number; x: number; y: number };
  clear(fn?: ((x: number, y: number, kind: number) => void) | null, x?: number, y?: number, r?: number): number;
}
type Aim = number | { x: number; y: number } | (() => { x: number; y: number } | null);
export interface Emitter {
  every: number; rotate: number; times: number; fired: number; on: boolean; readonly done: boolean;
  ring(n: number, speed: number, o?: BulletOpts): Emitter; spread(n: number, arc: number, speed: number, aim?: Aim, o?: BulletOpts): Emitter; spiral(arms: number, speed: number, step?: number, o?: BulletOpts): Emitter;
  burst(n: number, speed: number, aim: Aim, slow?: number, o?: BulletOpts): Emitter; custom(fn: (b: Bullets, x: number, y: number, angle: number, volley: number) => void): Emitter;
  update(dt: number, x: number, y: number): number; reset(): Emitter;
}
export interface BulletsPart {
  Bullets: new (o?: { max?: number; w?: number; h?: number; margin?: number }) => Bullets;
  Emitter: new (bullets: Bullets, o?: { every?: number; rotate?: number; times?: number; delay?: number; o?: BulletOpts }) => Emitter;
}
export interface SandMaterials { readonly EMPTY: 0; readonly WALL: 1; readonly DIRT: 2; readonly WOOD: 3; readonly SAND: 4; readonly WATER: 5; readonly OIL: 6; readonly FIRE: 7; readonly SMOKE: 8; readonly ACID: 9; readonly STEAM: 10; readonly LAVA: 11; readonly STONE: 12 }
export interface Sand {
  w: number; h: number; rate: number; bg: [number, number, number, number]; t: Uint8Array;
  get(x: number, y: number): number; set(x: number, y: number, m: number): void; solid(x: number, y: number): boolean; inside(x: number, y: number): boolean;
  fill(fn: (x: number, y: number) => number): Sand; paint(x: number, y: number, r: number, m: number, o?: { over?: boolean; chance?: number }): Sand;
  blast(x: number, y: number, r: number, o?: { fire?: boolean }): number; count(m: number, x?: number, y?: number, w?: number, h?: number): number;
  update(dt: number): Sand; step(): void; colour(m: number, rgbv: [number, number, number, number]): Sand; picture(bg?: [number, number, number, number]): HTMLCanvasElement | OffscreenCanvas;
}
export interface SandPart { M: SandMaterials; Sand: new (w?: number, h?: number, o?: { seed?: number }) => Sand }
export interface FlowHere { in: boolean; kind: string | null; depth: number; speed: number; current: { x: number; y: number; z: number }; edge: number; fall: boolean; foam?: number; hurt: number; level?: number; d?: number; side?: number; stream: Loose }
export interface FlowStream { path: Loose; width: number; speed: number; depth: number; kind: string; hurt: number; push: number; readonly length: number; rock(d: number, side: number, r?: number): FlowStream; surface(d: number, side?: number): { x: number; y: number; z: number }; isFall(d: number): boolean }
export interface FlowOptions { width?: number; speed?: number; depth?: number; kind?: 'water' | 'lava' | 'acid' | 'mud' | 'deep'; hurt?: number; push?: number; fall?: number }
export interface FloodPart {
  N: number; size: number; l: number; D: Float32Array; B: Float32Array; edges: 'wall' | 'drain'; rate: number;
  ground(fn: (x: number, z: number) => number): FloodPart; pour(x: number, z: number, rate?: number, r?: number): { x: number; z: number; rate: number; r: number }; drain(x: number, z: number, rate?: number, r?: number): Loose; remove(src: Loose): FloodPart;
  rain(rate: number): FloodPart; add(x: number, z: number, volume: number, r?: number): FloodPart; depth(x: number, z: number): number; wet(x: number, z: number, deep?: number): boolean; level(x: number, z: number): number;
  current(x: number, z: number): { x: number; z: number; speed: number }; volume(): number; update(dt: number): FloodPart; step(h: number): void;
}
export interface FlowPart {
  /** Rivers, pools, whirlpools: current that carries things, waterfalls, lava and acid that hurt. space '2d' (x, y) or '3d' (ground x, z). */
  Streams: new (o?: { space?: '2d' | '3d' }) => On<Loose> & {
    list: Loose[]; river(path: Loose, o?: FlowOptions): FlowStream; pool(at: { x: number; y?: number; z?: number }, r: number, o?: FlowOptions & { w?: number; h?: number; spin?: number; pull?: number }): Loose;
    whirl(at: { x: number; y?: number; z?: number }, r: number, spin?: number, pull?: number, o?: FlowOptions): Loose; remove(s: Loose): Loose;
    at(p: { x: number; y?: number; z?: number }): FlowHere; carry(obj: { x: number; y: number; z?: number } | Loose, dt: number, o?: { drag?: number }): FlowHere; hurt(obj: Loose, dt: number): number;
  };
  /** Shallow water that floods: spreads, runs downhill, fills hollows. */
  Flood: new (o?: { size?: number; cells?: number; x?: number; z?: number; y?: number | null; ground?: (x: number, z: number) => number; edges?: 'wall' | 'drain'; damp?: number; rate?: number }) => FloodPart;
}
export interface ArtLook { hue?: number; palette?: string[] }
export interface ArtColours { main: string; dark: string; light: string; accent: string; hue: number }
export interface ArtCreature { body: 'round' | 'tall' | 'wide' | 'drop' | 'bean'; legs: number; eyes: number; horns: boolean; spots: boolean; mouth: string; wings: boolean; colour: ArtColours; draw(c: CanvasRenderingContext2D, x: number, y: number, size?: number, time?: number): void }
export interface ArtFace { skin: string; hairCol: string; hair: string; eyes: string; mouth: string; glasses: boolean; beard: boolean; freckles: boolean; draw(c: CanvasRenderingContext2D, x: number, y: number, size?: number, mood?: number): void }
export interface ArtItem { kind: 'sword' | 'potion' | 'gem' | 'shield' | 'key' | 'ring'; rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'; rarityColour: string; power: number; colour: ArtColours; draw(c: CanvasRenderingContext2D, x: number, y: number, size?: number): void }
export interface ArtBuilding { floors: number; bays: number; roof: 'flat' | 'peak' | 'dome'; draw(c: CanvasRenderingContext2D, x: number, y: number, size?: number, night?: number): void }
export interface ArtSprite { canvas: HTMLCanvasElement | OffscreenCanvas | null; mask: Uint8Array; w: number; h: number; draw(c: CanvasRenderingContext2D, x: number, y: number, scale?: number): void }
export interface ArtPart {
  creature(seed: number, o?: ArtLook): ArtCreature; face(seed: number, o?: { skin?: string; hair?: string }): ArtFace;
  item(seed: number, kind?: ArtItem['kind'] | null, o?: ArtLook): ArtItem; building(seed: number, o?: ArtLook): ArtBuilding;
  sprite(seed: number, w?: number, h?: number, colours?: string[], o?: { fill?: number }): ArtSprite; name(seed: number, kind?: 'person' | 'place' | 'thing'): string;
}
export interface SportsPitch { w: number; h: number; goal: number; x: number; y: number; goalFor(side: 0 | 1): { x: number; y: number; half: number }; toPitch(side: 0 | 1, u: number, v: number): { x: number; y: number }; upfield(side: 0 | 1, p: { x: number; y: number }): number }
export interface SportsAct { do: 'chase' | 'shoot' | 'pass' | 'dribble' | 'support' | 'mark' | 'keep'; x: number; y: number; to?: Loose; kick?: { x: number; y: number; power: number } }
export interface SportsTeam {
  pitch: SportsPitch; side: 0 | 1; skill: Skill; keeper: boolean; shootRange: number; players: Loose[]; chaser: Loose; plan: Map<Loose, SportsAct>;
  /** With coach: about the last choice of the one with the ball ('shoot' | 'pass' | 'dribble'): team.coach.correct('pass'), team.coach.avoid('shoot'), team.coach.recalled. Its examples are about where he was, how pressed, and how open the shot and the best pass were. */
  readonly coach: Coach | null;
  home(p: Loose, ball: { x: number; y: number }): { x: number; y: number };
  think(world: { ball: { x: number; y: number; vx?: number; vy?: number; owner?: Loose }; mates?: Loose[]; foes?: Loose[] }, dt?: number): Map<Loose, SportsAct>;
  kick(p: { x: number; y: number }, at: { x: number; y: number }, power: number): { x: number; y: number; power: number };
}
export interface SportsPart {
  Pitch: new (o?: { w?: number; h?: number; goal?: number; x?: number; y?: number }) => SportsPitch;
  Team: new (pitch: SportsPitch, side: 0 | 1, o?: { formation?: string | [number, number][]; skill?: Skill; shootRange?: number | null; keeper?: boolean | null; players?: Loose[] | null; rnd?: () => number; /** Corrections for the one with the ball: true, or a gs.brains.Coach to keep them on the phone. */ coach?: boolean | Coach | null }) => SportsTeam;
}
export interface DragPart { Drag: new (o?: { snap?: number; accept?: (piece: DragThing, slot: DragThing) => boolean; lift?: number; speed?: number; list?: { x: number; y: number; gap?: number; axis?: 'x' | 'y' } | null; swap?: boolean }) => Drag }

export interface Earner {
  defs: Record<string, { base: number; growth?: number; rate?: number; [k: string]: Loose }>; owned: Record<string, number>; money: number; mult: number; readonly perSecond: number;
  add(id: string, def: { base: number; growth?: number; rate?: number; [k: string]: Loose }): Earner; price(id: string, n?: number): number; canBuy(id: string, n?: number): boolean; buy(id: string, n?: number): boolean;
  update(dt: number): Earner; catchUp(seconds: number, share?: number): number; save(): Loose; load(d: Loose): Earner;
}
export interface IdlePart {
  cost(base: number, growth: number, owned?: number, n?: number): number; afford(base: number, growth: number, owned: number, money: number, max?: number): number;
  short(n: number, digits?: number): string; curve(level: number, levels: number, from: number, to: number, power?: number): number;
  Earner: new (defs?: Record<string, Loose>, money?: number) => Earner;
}

export interface PartyPlayer { index: number; name: string; color: string; score: number; out: boolean }
export interface Turns {
  players: PartyPlayer[]; i: number; round: number; handover: boolean; waiting: boolean;
  readonly player: PartyPlayer; readonly leader: PartyPlayer; readonly left: PartyPlayer[]; readonly winners: PartyPlayer[];
  add(points: number, p?: PartyPlayer): Turns; out(p?: PartyPlayer): Turns; next(): Turns; ready(): Turns; over(rounds?: number): boolean;
  cover(c: Ctx, w: number, h: number, o?: { text?: string; sub?: string }): void; save(): Loose; load(d: Loose): Turns;
}
export interface Split {
  w: number; h: number; n: number; areas: { x: number; y: number; w: number; h: number; turn: number }[];
  resize(w: number, h: number): Split; who(x: number, y: number): number; local(p: number, x: number, y: number): { x: number; y: number; w: number; h: number };
  begin(c: Ctx, p: number): { x: number; y: number; w: number; h: number; turn: number }; end(c: Ctx): void;
}
export interface PartyPart {
  Turns: new (o?: { players?: number; names?: string[] | null; colors?: string[]; handover?: boolean; first?: number }) => Turns;
  Split: new (w: number, h: number, o?: { players?: number; facing?: boolean; across?: boolean }) => Split;
}

/** A beat clock in step with the music as the player hears it (it allows for the phone's sound delay by itself). */
export interface Beat { bpm: number; offset: number; steps: number; time: number; running: boolean; onBeat: boolean; onStep: boolean; readonly spb: number; readonly beat: number; readonly phase: number; /** The sound delay being allowed for, in seconds. */ readonly delay: number; start(): Beat; stop(): Beat; update(dt: number): Beat }
export interface ChartNote { time: number; beat: number; lane: number; hold: number; hit: boolean; result: 'perfect' | 'good' | 'miss' | null }
export interface Chart {
  notes: ChartNote[]; lanes: number; length: number; counts: { perfect: number; good: number; miss: number }; combo: number; best: number;
  w: { perfect: number; good: number; miss: number }; readonly done: boolean; readonly accuracy: number;
  hit(lane: number, time: number): { result: 'perfect' | 'good' | 'miss'; note: ChartNote; error: number } | null;
  missed(time: number): ChartNote[]; near(time: number, ahead?: number, behind?: number): ChartNote[];
}
export interface RhythmPart {
  lag(): number;
  Beat: new (o?: { bpm?: number; offset?: number; steps?: number; /** false: count from when sounds are played, with no allowance for the phone's sound delay. */ heard?: boolean }) => Beat;
  Chart: new (text: string, o?: { bpm?: number; per?: number; lead?: number; windows?: { perfect?: number; good?: number; miss?: number } }) => Chart;
  Calibrate: new (o?: { bpm?: number; beats?: number; skip?: number }) => { beat: Beat; taps: number[]; done: boolean; lag: number; update(dt: number): Loose; tap(): Loose };
  /** An LRC file (a song's words with the time each line starts: "[01:02.50]Words", word times "<01:02.80>") read: lines with at, end (s), text and words, or null. */
  parseLrc(src: string): { title: string; artist: string; lines: { at: number; end: number; text: string; words: { text: string; at: number }[] | null }[] } | null;
  /** The line being sung at t (s), how far through it (k 0..1), and the next. */
  lineAt(song: Loose, t: number): { i: number; line: Loose | null; k: number; next: Loose | null };
}

export type Pt = [number, number];
export interface Stroke {
  points: Pt[]; length: number; readonly first: Pt; readonly last: Pt; readonly closed: boolean; readonly turns: number;
  readonly bounds: { x: number; y: number; w: number; h: number; cx: number; cy: number };
  add(x: number, y: number): Stroke; simplify(tolerance?: number): Pt[]; resample(n?: number): Pt[];
  draw(c: Ctx, o?: { width?: number; color?: string; cap?: CanvasLineCap }): void;
}
export interface StrokesPart {
  SHAPES: readonly string[];
  Stroke: new (o?: { smooth?: number; gap?: number }) => Stroke;
  Shapes: new (names?: readonly string[], o?: { n?: number; sure?: number }) => {
    add(name: string, points: Pt[]): Loose; match(points: Pt[], o?: { min?: number }): { name: string; score: number; sure: boolean } | null; rank(points: Pt[]): { name: string; score: number }[];
  };
  toPhysics(phys: Loose, points: Pt[], o?: { thick?: number; fixed?: boolean; [k: string]: Loose }): Loose;
  pathLength(p: Pt[]): number; bounds(p: Pt[]): { x: number; y: number; w: number; h: number; cx: number; cy: number }; resample(p: Pt[], n?: number): Pt[]; simplify(p: Pt[], tol?: number): Pt[];
}

export interface DriveInput { throttle?: number; steer?: number; brake?: boolean; drift?: boolean; surface?: number }
interface WheelsBase {
  top: number; reverse: number; accel: number; brakes: number; roll: number; turn: number; grip: number; driftGrip: number; boostAfter: number; boost: number; boostTime: number;
  speed: number; slide: number; drifting: boolean; driftDir: number; driftTime: number; boostLeft: number; boosted: boolean; charge: number; readonly pace: number;
  kick(seconds?: number): WheelsBase;
}
type WheelsOpts = { top?: number; reverse?: number; accel?: number; brakes?: number; roll?: number; turn?: number; grip?: number; driftGrip?: number; boostAfter?: number; boost?: number; boostTime?: number };
export interface Car extends WheelsBase {
  x: number; y: number; angle: number; vx: number; vy: number;
  /** In a physics world: what it ran into this frame (a wall, a car; not the cones it shoves), else null. thing: its body there. */
  crash: { thing: Loose; nx: number; ny: number; speed: number } | null; thing?: Loose;
  update(dt: number, input?: DriveInput): Car; bump(nx?: number, ny?: number, o?: { keep?: number }): Car; point(forward: number, right?: number): XY;
}
export interface Kart extends WheelsBase {
  x: number; y: number; z: number; heading: number; vx: number; vy: number; vz: number; onGround: boolean; lean: number; pitch: number; airTime: number; landed: boolean; fell: boolean; impact?: number;
  /** In a World3D: what it ran into this frame ({ thing, normal, point, speed }) or null; rider: its body there (a World3D rider). */
  crash: { thing: Loose; normal: P3; point: P3; speed: number } | null; rider?: Loose;
  hop(): Kart; update(dt: number, input?: DriveInput, ground?: ((x: number, z: number) => number | null) | null): Kart; bump(nx?: number, nz?: number, o?: { keep?: number }): Kart; place(obj: Loose): Kart;
  /** Puts it straight at x, y, z (its underside), turned to heading, with nothing in between. */
  moveTo(x: number, y: number, z: number, heading?: number): Kart;
}
/**
 * A computer driver for a Car or a Kart on a Laps course (one for each rival car). By itself it drives by the
 * course's bends, from the car's own turn, top and brakes. Shown the player's car each frame it keeps their best lap
 * and drives that line when it is quicker than its own way round. It does not drift, and knows nothing of walls or
 * other cars but to back off when held up.
 */
export interface Driver {
  /** 0..1, or a gs.brains.Dial: its pace through the bends, how close it cuts them, how steady its hands are. Set it any time. */
  skill: Skill;
  /** The input for its car this frame: car.update(dt, driver.drive(dt, car, race)), then race.update(car). */
  drive(dt: number, car: Car | Kart, race: Loose): { throttle: number; steer: number; brake: boolean; drift: boolean };
  /** Each frame with the player's car, after race.update(car): keeps their quickest lap (from the second time across the line). True on the frame it takes a new one. */
  watch(dt: number, car: Car | Kart, race: Loose): boolean;
  /** Lap times in seconds: the player's best that it holds, and its own best by the bends alone (Infinity: none yet). */
  readonly best: { theirs: number; own: number };
  /** Is it on the player's line this frame? */
  readonly using: boolean;
  /** The end of a race: did the player win? Tells a Dial given as its skill. */
  result(playerWon: boolean | 'draw' | number): Driver;
  /** Forgets the player's line and its own lap time. */
  forget(): Driver;
}
export interface VehiclesPart {
  /** world: a gs.physics Physics with no gravity (top-down) to drive in, solid; size: [length, width]; mass (kg: how hard it shoves). */
  Car: new (o?: WheelsOpts & { x?: number; y?: number; angle?: number; /** A 2D Physics to drive in, solid. Left out: the one the game made before the car; false: none. */ world?: Loose | false; size?: [number, number]; mass?: number; link?: boolean }) => Car;
  /** world: a gs.physics3d World3D to drive in, solid; size: [width, height, length] (metres); clear: the gap under it (kerbs and ramp lips lower pass under); fall: the y it counts as fallen out. */
  Kart: new (o?: WheelsOpts & { x?: number; y?: number; z?: number; heading?: number; gravity?: number; hop?: number; /** A World3D to drive in, solid. Left out: the one the game made before the kart; false: none. */ world?: Loose | false; size?: [number, number, number]; clear?: number; fall?: number; link?: boolean }) => Kart;
  /**
   * A ready-made rival driver. name: its save's name ('driver': give each course and each rival its own); skill: 0..1 or a
   * gs.brains.Dial (.7); learn: false for one that never takes the player's line; save: false keeps the line for this
   * session only; rng. With no api (new Driver({ skill })) nothing is kept on the phone.
   */
  Driver: { new (api: GameApi | null, o?: { name?: string; skill?: Skill; learn?: boolean; save?: boolean; rng?: () => number }): Driver; new (o?: { name?: string; skill?: Skill; learn?: boolean; save?: boolean; rng?: () => number }): Driver };
  Laps: new (points: Pt[], o?: { radius?: number; laps?: number }) => {
    points: Pt[]; laps: number; racers: Loose[]; join<T>(r: T): T; update<T>(r: T): T; places<T = Loose>(): T[]; aim(r: Loose, ahead?: number): { x: number; y: number; angle: number };
  };
}

export interface Level3D {
  grid: string[]; rows: number; cols: number; size: number; group: Loose; marks: Record<string, Level3DCell[]>; blocks: Loose[];
  ch(col: number, row: number): string; cell(col: number, row: number): Level3DCell; at(x: number, z: number): { col: number; row: number; ch: string };
  height(x: number, z: number): number | null; walkable(col: number, row: number): boolean; find(ch: string): Level3DCell[];
  solid(world: Loose, o?: Loose): Loose[]; readonly blocked: (col: number, row: number) => boolean; dispose(): void;
}
export interface Level3DCell { col: number; row: number; x: number; y: number; z: number }
export interface Level3dPart { Level3D: new (text: string, o?: { size?: number; wall?: number; step?: number; floor?: number; water?: number; look?: Record<string, Loose> | ((ch: string) => Loose); shadows?: boolean }) => Level3D }

export interface SkyPart {
  DAY: [number, { top: string; horizon: string; sun: string; sunI: number; amb: number }][];
  Sky: new (view: Loose, o?: { time?: number; speed?: number; day?: SkyPart['DAY']; stars?: number; /** Colours from light scattering in air (Preetham; on WebGPU Hillaire's, and with clouds those are marched through on high and ultra). */ physical?: boolean | { haze?: number; blue?: number; mie?: number; glow?: number; bright?: number }; fog?: boolean; light?: boolean; sun?: Loose; hemi?: Loose; tilt?: number;
    /** Cloud cover 0..1 (clouds lit by the sun; on a view with air() their shadows cross the ground). */ clouds?: number; cloudLight?: string; cloudDark?: string;
    /** 0..1: keeps the low sky round the sun clear of cloud. */ gap?: number;
    /** Next Gen: reflections and sky light come from this sky (redone as it changes). */ env?: boolean; sunSize?: number;
    /** Surface tint for daylight reflected into shadows. Strength 0..1 defaults to .4. */ groundBounce?: { colour: string; strength?: number };
    /** A city's light in the sky at night: the horizon, haze and clouds glow over it, and the fill light takes its colour (amount 0..1, fill: how much it adds to the fill light, ground: the warm bounce off lit streets). By default a gs.city City beside it gives its own on Next Gen; false: none. */ cityGlow?: false | { colour?: string; amount?: number; fill?: number; ground?: string } }) => {
    time: number; speed: number; night: number; clouds: number; gap: number; /** 0..1 lights up the sky and clouds (lightning): set it while a flash shows. */ flash: number;
    /** The city glow as the game set it (false: none), and as a gs.city City beside it gives it (used when the game's is null). */ cityGlow: false | null | { colour?: string; amount?: number; fill?: number; ground?: string }; fromCity: Loose;
    /** With light disabled, call once on a freshly assigned ground colour. */ bounceGround(ground: Loose): void;
    readonly dayPart: number; update(dt: number): Loose; apply(): Loose; dispose(): void;
  };
  /**
   * Rain, snow or a storm round the camera. Given the level (Next Gen views with air()), it also changes the world: rain and
   * snow stop at roofs, what the sky can see gets wet, puddles spread on flat ground and dry up again, snow settles and
   * melts, and floors indoors, porches and the ground under a bridge stay dry. docs/nextgen-3d.md "Weather that changes the world".
   */
  Weather: new (view: Loose, o?: WeatherOptions) => WeatherPart;
  /** The light at the sun's height h (degrees), from keys [[height, { name: '#colour' | number }], ...]: the two either side mixed ('#' values as THREE.Color). */
  keysAt(keys: [number, Record<string, string | number | Loose>][], h: number, into?: Record<string, Loose>): Record<string, Loose>;
  /** The part of the day the sun's height makes it: label ('night', 'dawn', 'sunrise', 'golden hour', 'day'...), night 0..1, stars 0..1. */
  dayPart(h: number, morning?: boolean): { label: string; night: number; stars: number };
  /** The weather from a forecast's WMO code: cloud, rain, snow, fog 0..1, storm. */
  wmoWeather(code: number, cloud?: number | null): { cloud: number; rain: number; snow: number; fog: number; storm: boolean };
  /** How late it is for a cosy evening, 0..1, from the hour (0..24). */
  lateness(hour: number): number;
}
export interface WeatherOptions {
  kind?: 'rain' | 'snow' | 'storm' | 'clear'; amount?: number; area?: number; /** [x, z] push, or a gs.outdoors.Wind to follow. Left out: the Wind the game made; false: none. */ wind?: number[] | { x?: number; z?: number; [k: string]: Loose } | false; max?: number; color?: string;
  /** How big a snowflake is drawn, in metres (with a level: .07 at most). */ flake?: number;
  /**
   * What stands in the weather, so it can change the world: a gs.physics3d World3D, a City, Voxels, a function
   * (from, dir, max) => metres to the first solid thing, three.js meshes or groups (keep those to a few simple shapes),
   * or a list of these. true: no roofs anywhere, everything is out in it.
   */
  level?: Loose;
  /** (x, z) => the height of the land, for land that is not in the level (land.height). */ ground?: (x: number, z: number) => number;
  /** The map of what the sky can see: cells (128) of cell metres (.5) round the camera, rise and drop (80 m: how far above and below the camera it looks), rays (400 spots asked a frame at most), ms (1.5 at most). */
  cover?: { cells?: number; cell?: number; rise?: number; drop?: number; rays?: number; ms?: number; again?: number };
  /** gs.outdoors.Water (one or a list): the rain falls on it too (it sets water.rain). Left out: every Water the game made; false: none. */ water?: WaterPart | WaterPart[] | false;
  /** false: it keeps to itself (it finds nothing else the game made, and is not found). */ link?: boolean;
  /** Seconds of full rain until everything is wet (20), and of no rain until it is dry again (90). Puddles take twice as long to fill and go last. */ soak?: number; dry?: number;
  /** Seconds of full snow until it has all settled (40), and until it has melted once the snow stops (150; rain washes it away six times as fast). */ settle?: number; melt?: number;
  /** How deep settled snow lies, in metres (.25): what snowAt() answers with. */ deep?: number;
  /** How many drops hop off the ground near the camera at once in the rain (96; 0: none). */ hops?: number;
  /** Rain lands on the lens of a Next Gen view (v.drops) while it rains and the camera looks out under the open sky, more facing up or into the wind (true; false keeps the lens dry). */ lens?: boolean; /** On a Next Gen view, the budget governor may draw fewer drops or flakes (to 40%) before any of the picture gives, as the frames fall behind (true). */ shed?: boolean;
}
export interface WeatherPart {
  kind: string; amount: number; wind: [number, number]; onFlash: ((far: number) => void) | null; readonly flashing: boolean;
  /** How wet the open world is, how far the puddles have spread and how much snow has settled, each 0..1 (with a level). Set them to start a round after rain or in deep snow. */
  wet: number; pools: number; snow: number;
  /** How hard it is raining and snowing now, 0..1. */ readonly rain: number; readonly snowing: number;
  /** The map of what the sky can see (with a level): cover.at(x, z) is the height of the highest solid thing over a spot. */ readonly cover: SkyCover | null;
  set(kind: 'rain' | 'snow' | 'storm' | 'clear', amount?: number): WeatherPart; flash(): WeatherPart; update(dt: number): WeatherPart; dispose(): void;
  /** Can the sky see this point (is nothing over it)? Always true with no level. */ open(p: Fx3dPos): boolean;
  /** How wet a spot is now, 0..1: 0 under a roof (slippery floors, footsteps that splash, a dog that shakes itself indoors). */ wetAt(p: Fx3dPos): number;
  /** How deep the snow lies at a spot, in metres: 0 under a roof (footprints, slower walking). */ snowAt(p: Fx3dPos): number;
  /**
   * From now on this vehicle throws spray off its tyres while the road under it is wet (Next Gen): a mist that hangs behind it and drops
   * flung off the tread, from about 4 m/s and all of it by 25. A gs.models.vehicle (behind each wheel), a World3D.vehicle() made with its
   * wheel meshes, or any Object3D that moves (wheels: where its tyres touch, [[x, z], ...] in its own frame, nose along -z; default its
   * back corners). amount: how much (1). height: of the vehicle (metres; a roof higher than this over the road keeps the road dry). Returns the thing.
   * A person (anything with a gs.poses rig: gs.models.human, a figure) is watched for rain instead: drops splash up off the head and shoulders
   * under the open sky, by how hard it rains (amount: how much, 1), and off the feet of one walking on wet ground, more in puddles. The people
   * who react the game made (gs.characters Reactions) splash by themselves, and a gs.city City watches its full people; the nearest 12 a frame.
   */
  watch<T>(thing: T, o?: { amount?: number; height?: number; wheels?: number[][] }): T;
  /** Stops watching a vehicle or a person. */ unwatch(thing: Loose): WeatherPart;
}
/** What the sky can see, as numbers on a grid round the camera (weather.cover). */
export interface SkyCover {
  /** Cells a side and metres a cell; the middle of the square it knows, and how far from it the answers reach. */
  readonly N: number; readonly cell: number; readonly cx: number; readonly cz: number; readonly reach: number;
  /** True once every spot in its square has been asked about (a few frames after a jump). */ readonly ready: boolean;
  /** The height of the highest solid thing over x, z (a roof, a bridge, the ground): -Infinity where it does not know. */ at(x: number, z: number): number;
  /** Is nothing over this point? slack: how far under the highest thing still counts (.3 m). */ open(x: number, y: number, z: number, slack?: number): boolean;
  /** You changed the level here (a roof came off, a door opened): it asks again within r metres (4) first. It looks everything over again every few seconds anyway. */ touch(x: number, z: number, r?: number): SkyCover;
  /** Every spot now, not a few a frame (while loading). */ update(all?: boolean): SkyCover;
}

// ---------- round 7: action, stealth, traversal, missions, sport, big levels ----------
export interface P3 { x: number; y: number; z?: number }
type On<T> = { on(ev: string, fn: (...a: Loose[]) => void): T };
export interface Shot { from: P3; dir: P3; range: number; speed: number; /** The speed of what it was fired from (a car), added to a flying shot's own. */ carry?: P3; damageAt(distance: number, head?: boolean): number }
export interface Gun {
  damage: number; rate: number; mag: number; reserve: number; reload: number; ammo: number; kick: { pitch: number; yaw: number };
  /** The kind it is (arm(kind)), the ammo it takes, the Pouch it reloads out of (else its own reserve). */ kind?: WeaponKind; ammoType: string | null; pouch: Pouch | null;
  /** Spare rounds to reload from: in its pouch, else its reserve. */ readonly spare: number;
  justFired: boolean; empty: boolean; readonly reloading: number; readonly spreadNow: number;
  pull(from: P3, dir: P3, pressed?: boolean): Shot[]; wobble(dir: P3, cone: number, is3?: boolean): P3; update(dt: number): Gun; startReload(): boolean; damageAt(distance?: number, head?: boolean): number;
  save(): Loose; load(d: Loose): Gun; [k: string]: Loose;
}
export interface ArsenalEntry {
  /** Where a Loadout keeps it ('off': a shield, worn beside the one out). */ slot: 'melee' | 'hand' | 'long' | 'heavy' | 'throw' | 'off';
  /** The ammo it takes (a Pouch's name for it). */ ammo?: string;
  /** The case it throws (gs.fx3d Impacts.shell). */ shell?: 'small' | 'rifle' | 'shell' | null;
  /** Rounds that come with it picked up. */ pickup?: number;
  /** Options for gs.combat.Gun. */ gun?: Loose;
  /** A grenade's throw: speed, fuse, radius, damage (for gs.combat.Explosives). */ throw?: { speed: number; fuse: number; radius: number; damage: number };
  /** A launcher's rocket going off. */ blast?: { radius: number; damage: number };
  /** A gs.fight.Melee weapon (gs.fight ARMS). */ melee?: MeleeArm;
  /** How a shield guards (gs.fight.Melee's shield). */ shield?: MeleeShield;
  /** Options for gs.combat.Bow. */ bow?: { draw: number; speed: number; damage: number };
}
export interface BowHit { arrow: Loose; who: Loose | null; thing: Loose | null; at: P3; dir: P3; speed: number; head: boolean; damage: number }
export interface BowT {
  /** The draw now, 0..1 (bowModel.pull(bow.k)); seconds held at full; an arrow on the string. */ k: number; full: number; loaded: boolean;
  /** Arrows in flight ({ x, y, z, v, damage }) and stuck where they landed ({ x, y, z, dir, on }). */ flying: Loose[]; stuck: Loose[];
  /** Nocked and not drawn. */ readonly ready: boolean; /** Arrows left (the pouch's and the one on the string). */ readonly left: number; /** How far off the aim an arrow loosed now may go (radians). */ readonly wobble: number;
  /** Each frame: pull (held), from and dir (where it leaves, the aim), targets, hits (your own ray test, else the game's World3D). The hits this frame. */
  update(dt: number, o?: { pull?: boolean; from?: P3 | null; dir?: P3 | null; targets?: Loose[]; hits?: (from: P3, to: P3, arrow: Loose) => Loose }): BowHit[];
  /** Lets the arrow go now. */ loose(from: P3, dir: P3): Loose | null;
  /** Picks up stuck arrows near a point: how many went back in the pouch. */ gather(at: P3, reach?: number): number;
  /** Keeps a model on each arrow (make: () => gs.models.weapon('arrow')). */ show(scene: Loose, make: () => Loose): BowT; hide(): BowT;
  on(ev: 'nock' | 'draw' | 'loose' | 'hit', fn: (e: Loose) => void): BowT; reset(): BowT;
}
export interface Pouch { n: Record<string, number>; max: Record<string, number>; count(kind: string): number; add(kind: string, n: number): number; take(kind: string, n?: number): number; full(kind: string): boolean; save(): Record<string, number>; load(d: Loose): Pouch }
export interface Pickup { x: number; y: number; z: number; kind: WeaponKind | 'ammo' | 'health' | string; of?: string; amount: number | null; respawn: number; here: boolean; spin: number; bob: number; [k: string]: Loose }
export interface Loadout {
  pouch: Pouch; carried: Record<string, { gun: Gun | null; bow: BowT | null }>; kind: ArsenalKind | null; switching: number; health: Health | null;
  /** The shield worn beside the one out (slot 'off'), or null. */ off: ArsenalKind | null;
  /** The gun held in first person that its shots kick (a gs.camera GunRig the card made), or null. */ readonly heldRig: GunRigT | null;
  /** The bow out (its arrows come from the pouch; update it yourself: arms.bow.update(dt, { pull, from, dir, targets })), or null. */ readonly bow: BowT | null;
  /** The gun out (null for a thing swung or thrown, or nothing). */ readonly gun: Gun | null;
  /** ARSENAL's entry for the one out. */ readonly info: ArsenalEntry | null;
  /** The kinds carried, in slot order. */ readonly list: ArsenalKind[];
  has(kind: string): boolean;
  /** Picks one up (with its rounds): drops what was in its slot (returned). A shield is worn (off), not taken out. */ give(kind: ArsenalKind, o?: { rounds?: number; use?: boolean }): ArsenalKind | null;
  /** What a Pickups handed over: how much it took (0: leave it lying). */ take(p: Pickup): number;
  use(kind: ArsenalKind): Loadout; next(step?: number): Loadout; prev(): Loadout; update(dt: number): Loadout;
  /** Gun.pull with its sound (at: where), nothing while switching. */ fire(from: P3, dir: P3, pressed?: boolean, o?: { at?: P3 }): Shot[];
  reload(o?: { at?: P3 | null }): Loadout; save(): Loose; load(d: Loose): Loadout;
}
export interface Health {
  hp: number; max: number; armour: number; down: boolean; dead: boolean; hits: { angle: number; amount: number; life: number }[]; readonly frac: number; readonly hurting: boolean;
  hurt(amount: number, o?: { from?: P3; at?: P3; facing?: number }): number; heal(n: number): number; addArmour(n: number): Health; revive(share?: number): Health; update(dt: number): Health; reset(): Health;
}
export interface CombatPart {
  Gun: new (o?: { damage?: number; rate?: number; mag?: number; reserve?: number; reload?: number; spread?: number; bloom?: number; maxSpread?: number; settle?: number; pellets?: number; auto?: boolean; recoil?: number; sideways?: number; recover?: number; range?: number; falloff?: [number, number, number]; head?: number; speed?: number; rng?: () => number; pouch?: Pouch | null; ammoType?: string | null }) => Gun;
  /** Each weapon's numbers (the ones gs.models.weapon makes): its Gun options, ammo, case, slot, a grenade's throw, a rocket's blast, a melee weapon. */
  ARSENAL: Readonly<Record<ArsenalKind, ArsenalEntry>>;
  /** A Gun with a weapon's numbers (o over them: a pouch...). */
  arm(kind: ArsenalKind, o?: Loose): Gun;
  /**
   * A bow: drawn over draw seconds while pull is held (speed and damage grow with it; held at full past tire seconds it shakes), loosed on letting
   * go (barely drawn: let down), the next arrow nocked from the pouch. Arrows drop with gravity and stop in the game's World3D (or your hits test)
   * or in a target (anything with a position, radius and height), and go along with who they stuck in. show(scene, make) keeps a model on each.
   */
  Bow: new (o?: { draw?: number; speed?: number; damage?: number; gravity?: number; spread?: number; shake?: number; tire?: number; nock?: number; pouch?: Pouch | null; ammo?: string; stick?: number; range?: number; sounds?: boolean; rng?: () => number; link?: boolean }) => BowT;
  /** Ammo carried by kind ('pistol', 'magnum', 'shells', 'rifle', 'rockets', 'grenades' or your own); max: the most of each. */
  Pouch: new (start?: Record<string, number>, o?: { max?: Record<string, number> }) => Pouch;
  /** The weapons one person carries (a slot each), the one out, and a pouch the guns share; sounds: false to play your own. health: where health pickups go. */
  Loadout: new (o?: { pouch?: Pouch; sounds?: boolean; health?: Health | null; /** false: it keeps to itself (else a gs.camera GunRig the card made is kicked, drawn and reloaded with its guns). */ link?: boolean }) => Loadout;
  /** Things lying in the world to pick up (weapons, kind 'ammo' with of and amount, kind 'health'); update(dt, who) gives those in reach; collect(dt, who, loadout) takes them. */
  Pickups: new (o?: { reach?: number; bob?: number }) => { list: Pickup[]; add(o: Partial<Pickup> & { kind: string }): Pickup; remove(p: Pickup): Loose; taken(p: Pickup): Loose; update(dt: number, who?: P3 | P3[] | null): Pickup[]; collect(dt: number, who: P3 | P3[], loadout: Loadout): Pickup[]; clear(): Loose };
  /** A weapon's sound: 'fire', 'empty', 'reload' (over time), 'pump', 'swing', 'pin', 'draw'; at: through the game's gs.sound.Ears when there is one. */
  weaponSound(kind: WeaponKind | string, what?: 'fire' | 'empty' | 'reload' | 'pump' | 'swing' | 'pin' | 'draw' | 'clang' | 'parry' | 'bash' | 'nock' | 'thunk' | 'flesh', at?: P3 | null, o?: { time?: number; vary?: number; /** Where the shot is heard: 'in' (close reflections, a room's hum) or 'out' (slaps off far walls, a long roll); left out, the Ears' sense of the place decides. */ place?: 'in' | 'out' | null }): void;
  /** push: how hard a hit shoves a loose body (kg metres a second) when update is given a physics world. */
  Shots: new (o?: { gravity?: number; push?: number; link?: boolean }) => { list: Loose[]; push: number; add(s: Shot, extra?: Loose): Loose;
    /** hits: your own test (from, to, shot) => what it hit, or a physics world (World3D or 2D Physics): each shot is traced through it, stops where it meets something ({ thing, point, normal }) and shoves it. extra.not on a shot: a body it passes (the shooter).
     * Left out: the physics world the game made (false: nothing is asked); then a shot that goes into the game's Water (made with ripples) splashes there and its Foley sounds what was struck. */
    update(dt: number, hits?: ((from: P3, to: P3, shot: Loose) => Loose) | Loose | false): { shot: Loose; hit: Loose; at: P3 }[] };
  /** ground: (p) => true under the floor, or a physics world (World3D or 2D Physics): the arc stops where it first meets anything there (the last point has .hit); not: a body it passes. */
  arc(from: P3, vel: P3, gravity?: number, o?: { steps?: number; dt?: number; ground?: ((p: P3) => boolean) | Loose; not?: Loose }): (P3 & { hit?: Loose })[];
  lob(from: P3, to: P3, time?: number, gravity?: number): P3;
  Health: new (o?: { max?: number; regen?: number; delay?: number; armour?: number; maxArmour?: number; absorb?: number; downed?: boolean; bleed?: number }) => Health;
  hitFrom(from: P3, at: P3, facing?: number): number;
  Markers: new () => { list: Loose[]; add(head?: boolean, kill?: boolean): Loose; update(dt: number): Loose; readonly showing: boolean };
  /**
   * world: a World3D or 2D Physics: each blast throws what is near it (b.push), and a barrel added with body: goes where its body goes and goes off when knocked harder than knock (m/s; 2D game units/s).
   * Left out: the physics world the game made. A 3D blast is also felt by what else the game made: its Structures are blown in, its Gas bursts, its Fluid and its Water (made with ripples) are thrown, people with Reactions
   * are knocked down, and soft ground (Marks) is dented; who is hurt and what scores stay yours (on('boom')). link: false: a blast keeps to itself.
   */
  Explosives: new (o?: { fuse?: number; radius?: number; damage?: number; world?: Loose | false; knock?: number; link?: boolean }) => On<Loose> & { list: Loose[]; add(o: Loose): Loose; light(b: Loose, now?: boolean): Loose; boom(b: Loose): Loose; near(p: P3, r?: number): Loose; update(dt: number): Loose };
  /**
   * Shooting from a seat in a car: out of the side window on its side, through the windscreen (front) or the back window (rear). car: a
   * gs.models vehicle (points, size) or any Object3D, or { x, y, z, yaw } / a gs.vehicles Car (angle); nose along -z. seat: [x, y, z] in the
   * car or a name in car.points ('driver'). width (car.size.width or 1.8), screen (.7), back (1.4), side (1.3 rad arc), up (.6), down (.5),
   * lean (.3 m out of the window), eye (.55 over the seat), shake (1).
   */
  /** Shooting from a seat. A car's window seat aims out through its side (front, back) with the glass in the way; an open seat (a boat's helm, seat or deck, a motorbike's rider or pillion; open: true for any) aims nearly all the way round (around: radians either side of ahead, 2.6), with no glass in the way. */
  DriveBy: new (car?: Loose, o?: { seat?: string | number[] | P3; width?: number | null; screen?: number; back?: number; front?: boolean; rear?: boolean; side?: number; up?: number; down?: number; lean?: number; eye?: number; shake?: number; open?: boolean | null; around?: number }) => {
    car: Loose; dir: P3; from: P3; through: 'left' | 'right' | 'front' | 'back'; glass: P3 | null; pose: 'carAimL' | 'carAimR' | 'carAimF'; turn: number; pitch: number; lean: number; spread: number; vel: P3; speed: number;
    /** After the car moved: its speed and how much the ride throws the aim. */
    update(dt: number): Loose;
    /** Aims as near want (a world direction) as the seat lets it. */
    aim(want: P3): Loose;
    /** gun.pull from the gun along the aim, spread by the ride; flying shots carry the car's speed (shot.carry). */
    fire(gun: Gun, pressed?: boolean): (Shot & { carry: P3; through: string; glass: P3 | null })[];
  };
}
export interface CoverSpot { x: number; y: number; col: number; row: number; nx: number; ny: number; low: boolean; by: Loose }
export type SquadRole = 'suppress' | 'advance' | 'flank' | 'grenade' | 'retreat';
export interface TacticsPart {
  CoverMap: new (cols: number, rows: number, blocked: (c: number, r: number) => boolean, o?: { size?: number; x0?: number; y0?: number; low?: (c: number, r: number) => boolean; link?: boolean }) => {
    spots: CoverSpot[]; size: number; protects(spot: CoverSpot, threat: P3): boolean;
    find(from: P3, threat: P3, o?: { near?: number; band?: [number, number]; flank?: number; who?: Loose; sees?: (a: P3, b: P3) => boolean }): CoverSpot | null;
    take(spot: CoverSpot | null, who: Loose): CoverSpot | null; free(who: Loose): Loose; peek(spot: CoverSpot, threat: P3): P3; at(col: number, row: number): CoverSpot | null;
    /** "Not that cover" (a man fell there): the spot, or the one nearest a point, counts as `by` cells further to walk (default 6) and its neighbours within `near` half that, so others take it only when nothing else will do. forgive() takes it all back. */
    avoid(spot: CoverSpot | P3, o?: { by?: number; near?: number }): Loose; forgive(): Loose;
  };
  Squad: new (members: Loose[], o?: { /** A CoverMap. Left out: the one the game made before the squad; false: none. */ cover?: Loose | false; link?: boolean; sees?: (m: Loose, t: P3) => boolean; range?: number; grenades?: number; camp?: number; think?: number; aggression?: number; rng?: () => number; /** Corrections about the roles it hands out: true, or a gs.brains.Coach to keep them on the phone. */ coach?: boolean | Coach | null }) => On<Loose> & {
    members: Loose[]; readonly left: Loose[]; update(dt: number, target: P3): Loose; hurt(m: Loose): Loose; reloading(m: Loose): Loose;
    readonly coach: Coach | null;
    /** With coach: "there, he should have been told this", about the spot the member was last given a role in. A couple of times and the squad does so in spots like it (how far, how hurt, whether he sees the target, how many are left). */
    correct(m: Loose, role: SquadRole): Loose;
    /** With coach: "not that, there": the role he was last given (or the one named). */
    avoid(m: Loose, role?: SquadRole): Loose;
    /** The correction that shaped the member's last role, or null. */
    recalled(m: Loose): { action: SquadRole; not: boolean; like: number } | null;
  };
  Route: new (points: P3[], o?: { leash?: number; reach?: number }) => On<Loose> & { points: P3[]; i: number; readonly point: P3; readonly done: boolean; update(dt: number, ally: P3, player: P3): Loose };
  /**
   * Cover in 3D found from the game's World3D with rays (walls, low walls, cars, crates, buildings: whatever is solid). world: left out, the
   * one the game made. space (1 m between spots), radius (.35), crouch (.95: hides a crouched person), low (1.3: lower cover is shot over),
   * cell (4 m squares looked over at a time), floors (3 storeys under a point), ms (1.2 a frame), top (60 m). Has CoverMap's find, take,
   * free, peek, protects, avoid, so a Squad uses it (positions { x, y, z }, y up).
   */
  Cover3D: new (o?: { world?: Loose | false; space?: number; radius?: number; crouch?: number; low?: number; cell?: number; floors?: number; ms?: number; top?: number; link?: boolean }) => {
    spots: Cover3DSpot[]; size: number; readonly world: Loose; rays: number;
    /** Each frame: looks over the squares round a point it has not yet, nearest first. */
    update(p: P3, o?: { reach?: number }): Loose;
    /** Looks over everything within r metres now (while loading). */
    around(p: P3, r?: number): Loose;
    /** Forgets the spots near a point and looks again (something there moved or broke). */
    touch(p: P3, r?: number): Loose; clear(): Loose;
    /** Can a see b: eyes (eye 1.6 m over a's feet) to chest (1 m), nothing solid between. */
    sees(a: P3, b: P3, o?: { eye?: number; chest?: number; not?: Loose }): boolean;
    protects(spot: Cover3DSpot, threat: P3): boolean;
    find(from: P3, threat: P3, o?: { near?: number; band?: [number, number]; flank?: number; who?: Loose; sees?: (a: P3, b: P3) => boolean }): Cover3DSpot | null;
    take(spot: Cover3DSpot | null, who: Loose): Cover3DSpot | null; free(who: Loose): Loose;
    avoid(spot: Cover3DSpot | P3, o?: { by?: number; near?: number }): Loose; forgive(): Loose;
    /** Where to shoot from: up over low cover (over, eye), or out round the end nearer the threat (side -1 left, 1 right as you face out; 0: none, blind fire only). */
    peek(spot: Cover3DSpot, threat?: P3): { x: number; y: number; z: number; over: boolean; side: -1 | 0 | 1; eye: number };
    /** The nearest cover within reach (2.2 m) of someone's feet now, the way they face (yaw) first. */
    snap(feet: P3, facing?: number | null, o?: { reach?: number }): Cover3DSpot | null;
    /** The wall again d metres along from a spot (following it round a bend), or null at an end. */
    slide(spot: Cover3DSpot, d: number): Cover3DSpot | null;
    /** The next free cover from a spot the way someone pushes, within reach (7 m). */
    next(spot: Cover3DSpot, dir: { x: number; z: number }, o?: { reach?: number; who?: Loose }): Cover3DSpot | null;
    open(a: P3, b: P3): boolean;
  };
  /**
   * The hero in cover: take(feet, facing) snaps to the nearest wall, then update(dt, input, feet) each frame slides along it, stops at its
   * ends, leans out round them or pops up over it while aiming, fires blind, runs to the next cover when pushed on at an end (dash), and
   * leaves when pulled away. Read walk (for your mover), facing (yaw), pose and upper (gs.poses: coverHighL/R, coverLowL/R, peekHighL/R,
   * idle; upper aim, blindOver, blindSideL/R), muzzle, spread (extra aim cone), exposed (0..1 of the body showing). speed 2.4, run 5.5, peek .18 s, pull .35 s.
   */
  TakeCover: new (cover: Loose, o?: { speed?: number; run?: number; peek?: number; dash?: boolean; pull?: number }) => {
    state: 'out' | 'moving' | 'in' | 'peek' | 'blind' | 'dash'; readonly busy: boolean; spot: Cover3DSpot | null; side: -1 | 1; out: number;
    walk: { x: number; z: number }; facing: number; pose: string | null; upper: string | null; muzzle: P3 | null; spread: number; exposed: number;
    /** One frame's news: 'enter' | 'arrive' | 'dash' | 'leave'. */
    events: string[];
    take(feet: P3, facing?: number | null, o?: { reach?: number }): boolean; enter(spot: Cover3DSpot, feet?: P3 | null): Loose; leave(): Loose; reset(): Loose;
    update(dt: number, input?: { move?: { x: number; z: number } | null; aim?: boolean; blind?: boolean; threat?: P3 | null }, feet?: P3 | null): Loose;
  };
}
/** A 3D cover spot: x, y (the floor), z where one stands; nx, nz out of the wall; top: the cover's height over the floor; left/right: metres to an end you can lean out of (null: none near). */
export interface Cover3DSpot { x: number; y: number; z: number; nx: number; nz: number; low: boolean; top: number; left: number | null; right: number | null; by: Loose; bad: number }
/** Something in a runner's way: x, z its middle, w and d its size (local x and z, turned by turn as rotation.y), h its top, y0 its bottom. */
export interface RunThing { x: number; z: number; w: number; d: number; h: number; y0?: number; turn?: number; kind?: string; [k: string]: unknown }
export interface RunnerT {
  /** 'run' on its feet, or the move under way: 'vault' | 'hoodSlide' | 'mantle' | 'climbUp' | 'slideUnder' | 'drop'. */
  state: string; readonly busy: boolean;
  /** Where the feet are (y: over a thing during a move, or on top of one it climbed onto). */
  pos: P3; pose: string | null; at: number;
  /** The next thing in the way and the move it would take ('blocked' when too high to cross). */
  ahead: { kind: string; thing: RunThing; d: number } | null;
  /** -1, 0 or 1: the way to turn round a thing too high to cross (+ towards a bigger yaw). */
  steer: number;
  /** The thing stood on, after climbUp (null on the ground). */
  on: RunThing | null;
  /** This frame: a move's name as it starts, 'over' and 'landed' as it ends. */
  events: string[]; taken: number;
  /** me: the body's x, z, yaw and forward speed; free: take what is ahead by itself (a run button held). */
  update(dt: number, me: { x: number; z: number; yaw?: number; speed?: number; free?: boolean }, free?: boolean): this;
  /** The move for what is ahead, on a press (from a stand too). False when there is nothing to take. */
  go(me: { x: number; z: number; yaw?: number; speed?: number }): boolean;
  cast(x: number, z: number, yaw: number, far: number, y?: number, skip?: RunThing | null): { thing: RunThing; d: number; out: number } | null;
  moveFor(hit: { thing: RunThing; d: number; out: number }, y?: number): string | null;
  reset(): void;
}
export interface FleeT {
  state: 'run' | 'tired' | 'caught' | 'lost';
  /** Breath left (seconds of sprinting). */
  left: number;
  /** This frame: 'tired', 'second wind', 'caught', 'lost'. */
  events: string[];
  think(dt: number, me: { x: number; z: number; yaw?: number; speed?: number }, chaser: { x: number; z: number }): { yaw: number; speed: number; free: boolean; look: boolean };
  reset(): void;
}
export interface ClimbPart {
  Ledges: { new (): { list: Loose[]; add(a: P3, b: P3, normal: { x: number; z: number }, o?: Loose): Loose; closest(p: P3, filter?: (l: Loose) => boolean): Loose }; fromLevel(level: Loose, o?: { min?: number }): Loose };
  Climber: new (ledges: Loose, o?: { height?: number; reach?: number; shimmy?: number; leap?: number; upTime?: number; leapTime?: number; out?: number }) => {
    state: 'free' | 'hang' | 'shimmy' | 'up' | 'leap' | 'swing'; pos: P3; facing: number; ledge: Loose; events: string[]; launch: P3 | null; fling: P3 | null;
    grab(feet: P3, vy?: number): boolean; update(dt: number, input?: { x?: number; y?: number; jump?: boolean }): Loose; leapOrKick(x: number, y: number): Loose; letGo(up?: number, kick?: boolean): Loose; swing(rope: Loose, vel?: P3): Loose;
  };
  /**
   * Free running: goes over, across, up and under what is in the way at a run (a bin vaulted, a car's bonnet slid across, a
   * wall climbed over, a barrier slid under, a drop rolled out of). things: boxes { x, z, w, d, h, y0?, turn?, kind? } near
   * x, z ((x, z, r) => list, e.g. city.runThings), or a list. update() each frame; while busy it places the body (pos) and
   * names the pose (gs.poses vault, hoodSlide, mantle, slideUnder, roll, land) with at 0..1.
   */
  Runner: new (o?: { things?: RunThing[] | ((x: number, z: number, r: number) => RunThing[]); height?: number; look?: number; min?: number; moves?: Loose }) => RunnerT;
  /**
   * A foot chase: someone running from the player through the streets, choosing the open way and the way over things,
   * away from who chases (and towards goal), sprinting while it has breath, tiring, caught within catch metres or lost past
   * lose metres for gone seconds. think() gives { yaw, speed, free, look } for its own Runner and walker.
   */
  Flee: new (o?: { things?: RunThing[] | ((x: number, z: number, r: number) => RunThing[]); speed?: number; sprint?: number; breath?: number; back?: number; tired?: number; catch?: number; lose?: number; gone?: number; goal?: { x: number; z: number } | null; rng?: () => number; ways?: number; far?: number; /** How much it likes putting what it can go over between it and a close chaser (.45; 0: goes round). */ bold?: number }) => FleeT;
  /** What each free-running move takes: the highest top (most), the furthest across, how long it lasts, its pose. */
  RUN_MOVES: Loose;
  Rope: new (anchor: P3, length?: number, o?: { gravity?: number; pump?: number; damping?: number }) => { anchor: P3; length: number; catch(feet: P3, vel: P3, height?: number): Loose; update(dt: number, push?: number): Loose; readonly hands: P3; feet(height?: number): P3; release(): P3 };
  /**
   * Swimming: wading in the shallows (slower the deeper), swimming at the surface, treading water, diving under with a breath that runs
   * out, coming up for air, and climbing out onto an edge up to `climb` metres over the water. water: left out, every gs.outdoors Water
   * and Sea the game made; a number (a level); (x, z) => height or null; anything with height(x, z); a gs.flow Streams (its current carries
   * them). body: a World3D mover (call after your own walk(): in the water it takes over) or { x, y, z } feet you move by vel.
   */
  Swimmer: new (o?: { height?: number; breath?: number; speed?: number; fast?: number; dive?: number; wade?: number; deep?: number | null; hurt?: number; climb?: number; water?: Loose; world?: Loose; sounds?: boolean; link?: boolean }) => {
    state: 'out' | 'wade' | 'swim' | 'dive' | 'climb';
    /** For rig.play: 'wade' | 'tread' | 'swim' | 'dive' | 'diveDown' | 'diveUp' | 'climbOut' (null: on foot, your own), with at (climbOut's progress). */
    pose: 'wade' | 'tread' | 'swim' | 'dive' | 'diveDown' | 'diveUp' | 'climbOut' | null; at: number | null;
    /** The way they swim (yaw), null when not moving. */ facing: number | null;
    vel: P3; depth: number; surface: number; under: boolean; slow: number; tilt: number;
    /** Seconds of breath left; air 0..1. */ left: number; readonly air: number;
    /** Damage this frame from being out of breath under water. */ hurt: number;
    /** This frame's: 'in', 'out', 'swim', 'under', 'surface', 'gasp', 'low', 'empty', 'climb'. */ events: string[];
    update(dt: number, input?: { move?: { x: number; z?: number; y?: number } | null; up?: boolean; down?: boolean; fast?: boolean }, body?: Loose): Loose;
    /** The water's surface over (x, z), and its current: y -Infinity where there is none. */
    waterAt(x: number, z: number, y?: number): { y: number; current: { x: number; z: number } | null };
    reset(): Loose;
  };
}
/** A place: x, z on the ground in 3D (y is optional), or x, y in 2D. */
export interface Spot { x: number; y?: number; z?: number }
/** A marker for a map, a GPS or an arrow in the world: gs.missions Mission.markers and Jobs.markers. */
export interface MissionMarker { at: { x: number; y: number; z: number }; kind: string; text: string; icon: string | null; pinned?: boolean; job?: string }
export interface Mission {
  objectives: { text: string; at: Spot | (() => Spot) | null; done: boolean; kind: string; icon: string | null }[]; lines: { text: string; who: string | null; life: number }[]; flags: Record<string, Loose>; time: number;
  done: boolean; failed: string | false | null; readonly current: { text: string; at: P3 | null } | null; readonly replaying: boolean;
  /** The objectives still to do that have a place, read now (a moving `at` is followed). */
  readonly markers: MissionMarker[];
  /** Where to put the player after restart(): the last checkpoint's `at`, or null. */
  respawn: { x: number; y: number; z: number } | null;
  /** The countdown from timer(): { left, total, reason }, or null. */
  clock: { left: number; total: number; reason: string } | null;
  /** Seconds left to get back while a leash() test is false, or null. */
  away: number | null;
  /** True after abandon(). */
  quit: boolean;
  update(dt: number): Mission; restart(fresh?: boolean): Mission; wait(s: number): Loose; until(test: () => boolean): Loose; all(...w: Loose[]): Loose; any(...w: Loose[]): Loose;
  objective(text: string, o?: { at?: Spot | (() => Spot) | null; keep?: boolean; kind?: string; icon?: string }): Loose; say(text: string, o?: { who?: string; time?: number }): void;
  checkpoint(name?: string, o?: { at?: Spot | (() => Spot) | null }): Loose; flag(name: string, v?: Loose): Mission;
  /** A countdown: fails with reason at 0. timer(null) stops it. */
  timer(seconds: number | null, reason?: string): Mission;
  /** While test() is false a countdown of `time` seconds runs (mission.away); 0 fails with reason. leash(null) lets go. */
  leash(test: (() => boolean) | null, time?: number, reason?: string): Mission;
  complete(): void; fail(reason?: string): void; abandon(): Mission; save(): Loose; load(s: Loose): Mission; on(ev: 'objective' | 'say' | 'checkpoint' | 'complete' | 'fail' | 'restart' | 'abandon', fn: (...a: Loose[]) => void): Mission;
}
/** A job in an open world (gs.missions Jobs). */
export interface Job {
  id: string; name?: string;
  /** Where it starts: a point, a thing that moves, or a function. */
  at?: Spot | (() => Spot) | null;
  script: (m: Mission, job: Job) => Generator<Loose, void, Loose>;
  from?: string; pay?: number; icon?: string; radius?: number; repeat?: boolean;
  needs?: string[] | string | ((jobs: Loose) => boolean) | null;
  /** A Phone made in the same game rings with this once the job opens. */
  call?: { from?: string; say: string | string[]; voice?: Loose };
  save?: () => Loose; load?: (d: Loose) => void;
  [k: string]: Loose;
}
export interface PhoneCall { from: string; say: string[]; voice?: Loose; job?: string; line?: string | null; at?: number; [k: string]: Loose }
export interface MissionsPart {
  zone(at: P3 | { x: number; y: number; w: number; h: number }, r?: number | null): { has(p: P3): boolean; any(list: P3[]): boolean; count(list: P3[]): number };
  /** save() gives your state at a checkpoint, load(data) puts it back after restart(). */
  Mission: new (script: (m: Mission, ctx?: Loose) => Generator<Loose, void, Loose>, o?: { save?: () => Loose; load?: (d: Loose) => void; ctx?: Loose }) => Mission;
  /**
   * The jobs of an open world: a marker for each open one, start from it (a tap, or walking on with start: 'enter'),
   * pay, unlocks (needs), retry from a checkpoint mid-city (put the player at mission.respawn), and a Phone made in
   * the same game rings with each job's call by itself.
   */
  Jobs: new (list: Job[], o?: { radius?: number; start?: 'tap' | 'enter'; phone?: Loose | false; calls?: number; link?: boolean }) => On<Loose> & {
    list: Job[]; done: Set<string>; counts: Record<string, number>; money: number; pinned: string | null;
    /** The job running now, its Mission, and the reason after a fail (then retry() or quit()). */
    active: Job | null; mission: Mission | null; failed: string | null;
    /** The open job whose marker the player is standing on. */
    offer: Job | null;
    readonly open: Job[]; readonly markers: MissionMarker[];
    isOpen(job: Job | string): boolean; where(job: Job): { x: number; y: number; z: number } | null; next(): Job | null; pin(id: string | null): Loose;
    start(id: string): Mission | null; retry(): Mission | null; quit(): Loose;
    /** player: { x, z } (or x, y in 2D). */
    update(dt: number, player?: Spot | null): Loose; pack(): Loose; unpack(d: Loose): Loose;
  };
  /** The player's phone: calls that ring, spoken on a phone line and shown as text, and texts. The car radio waits while it rings. */
  Phone: new (o?: { rings?: number; every?: number; buzz?: boolean; link?: boolean; jobs?: Loose | false; radio?: Loose | false }) => On<Loose> & {
    state: 'idle' | 'ringing' | 'call'; call: PhoneCall | null; inbox: { from: string; text: string; read: boolean }[]; missed: PhoneCall[]; readonly unread: number;
    ring(call: { from?: string; say: string | string[]; voice?: Loose; job?: string }, o?: { after?: number }): PhoneCall;
    text(from: string, text: string): Loose; answer(): Loose; decline(): Loose; skip(): Loose; update(dt: number): Loose; pack(): Loose; unpack(d: Loose): Loose;
  };
  /** The world's state in api.save()'s 8 KB: parts you keep, plus Jobs, Phone, Radio and the gs.rpg Quests, Growth, Reputation and Flags found by themselves; rounded, measured, saved when it changes; local parts and save slots on this phone (api.saveLocal). */
  WorldSave: new (api: GameApi, o?: { every?: number; places?: number; limit?: number; link?: boolean; slots?: number }) => {
    size: number; readonly room: number; dropped: string[]; /** Seconds of play, kept with the save. */ played: number;
    keep(name: string, give: (() => Loose) | { pack(): Loose; unpack(d: Loose): Loose }, take?: ((d: Loose) => void) | null, o?: { optional?: boolean; local?: boolean }): Loose;
    pack(): { text: string; data: Loose; size: number; dropped: string[]; fits: boolean; local: Loose | null };
    load(): boolean; now(force?: boolean): boolean; update(dt: number): Loose;
    /** Saves in a moment (a quest moving on or a level gained calls it by itself). */ soon(after?: number): Loose;
    /** Saves the world now into a slot on this phone (1..slots). */ slot(n: number, label?: string): boolean;
    /** Puts the world back from a slot and makes that the save. */ restore(n: number): boolean;
    clear(n: number): Loose; readonly slots: ({ n: number; label: string; played: number; at: number } | null)[];
  };
  /** Rounds every number in it to `places`. */
  compact<T>(v: T, places?: number): T;
  /** A list of records as rows of values (the names once, in `keys`), and back. */
  rows(list: Record<string, Loose>[], keys: string[]): Loose[][];
  unrows(data: Loose[][], keys: string[]): Record<string, Loose>[];
}
/**
 * A Next Gen view's lens (v.lens): a camera like a real one. fstop (2.8): the aperture; lower is a shallower focus. focal: the lens in mm
 * on a full-frame camera (sets the camera's field of view; left out, it comes from the field of view, so a zoomed scope is a long lens).
 * focus: metres, a thing or point (along the camera's look), or 'auto' (what is under spot, [x, y] 0..1 from the top left, [.5, .5]).
 * pull (0.5): seconds a change of focus takes, eased; 0 snaps. blades: 0 round bokeh, 5 to 9 a bladed aperture's polygons, turned by
 * turn degrees. bokeh (1): how strongly bright points out of focus show as discs (0 none). max (24): the widest blur in pixels of a
 * 640-high picture. blur (1): scales the blur past what the lens says. sensor (24): the picture's height in mm. shutter: seconds (sets
 * motion blur's smear when v.motionBlur is on). iso: a number with shutter for a manual exposure (f/16, 1/125 s and ISO 100 show the
 * game's own look; each stop more light doubles it), or 'auto' for a camera's meter (towards mid grey, a night only part of the way:
 * key, night (0.5), speed); left out, the lens leaves exposure alone. ev: exposure compensation in stops. Read back: at (metres in
 * focus now), stops (the exposure it adds).
 */
export interface Lens { fstop?: number; focal?: number; focus?: number | 'auto' | P3 | Loose; spot?: [number, number]; pull?: number; blades?: number; turn?: number; bokeh?: number; max?: number; blur?: number; sensor?: number; shutter?: number; iso?: number | 'auto'; ev?: number; key?: number; night?: number; speed?: number; readonly at?: number; readonly stops?: number }
export interface CutsceneStep { /** A person it directs: walk to { x, z } at speed, turn (an angle or a point), look (a point or thing; null: free), play (a gesture or move), mood + amount, and say in voice with the mouth moving. */ actor?: Loose; walk?: { x: number; z: number }; speed?: number; turn?: number | P3; play?: string; mood?: string; amount?: number; voice?: SayVoice | null; pitch?: number; rate?: number; fx?: SayFx | null; size?: number; at?: number; cam?: P3[]; look?: P3 | ((t: number) => P3); time?: number; ease?: 'linear' | 'in' | 'out' | 'inOut'; say?: string; who?: string; /** The voice's mood for say (a smile on the step is said happy). */ sayMood?: SayMood; do?: (c: Loose) => void; shake?: number; bars?: number; /** a Next Gen lens from then on (the game sets v.lens = cutscene.lens), null for none */ lens?: Lens | null;
  /** The one this line is said to (with actor and say): eye to eye, each on the other's face; they listen (person.act). */ to?: Loose;
  /** A shot for this line, of its actor speaking to `to`: 'over' (the listener's shoulder) | 'close' | 'two' | 'wide' | 'none'; side: 1 or -1, which side of the two the camera keeps to (the first shot's holds). */ shot?: 'over' | 'close' | 'two' | 'wide' | 'none'; side?: number;
  /** true: the scene holds before the next step while this line is still being said, and moves on gap seconds (.35) before it once it ends. */ wait?: boolean; gap?: number }
export interface CutscenePart {
  along(points: P3[], u: number): P3;
  /**
   * Two (or more) people talking, as steps: each line said to the one it is said to (to; else the last who spoke to them, or the other of the two),
   * eye to eye, waiting while it is said, the next following it by gap (.35 s), and a shot each ('two' first, then 'over'; a line's own shot, or
   * shots: false) from one side of the two. pause: seconds before a line. Any step option goes on a line (voice, mood, who...).
   */
  talk(lines: (CutsceneStep & { actor: Loose; say: string; pause?: number })[], o?: { at?: number; gap?: number; shots?: boolean; side?: number }): CutsceneStep[];
  Cutscene: new (steps: CutsceneStep[], o?: { bars?: number; skippable?: boolean; cues?: Cues; /** A Next Gen view: the actors lit by its key lights (v.keyLight) while the cutscene plays, faded in and out. */ light?: Loose }) => On<Loose> & {
    readonly cues: Cues | null; readonly paused: boolean; pause(): Loose; resume(): Loose;
    playing: boolean; done: boolean; bars: number; line: { text: string; who: string | null } | null; shot: { x: number; y: number; z: number; look: P3; /** true on the frame of a cut (a step's shot): view.cut() then */ cut?: boolean } | null; readonly progress: number; /** the lens the last lens step set (for v.lens) */ lens: Lens | null;
    /** What an actor is doing, for its rig: person.rig.update(dt, cut.motion(person)). */ motion(person: Loose): { speed?: number };
    update(dt: number): Loose; skip(): Loose; reset(): Loose; drawBars(c: CanvasRenderingContext2D, w: number, h: number, colour?: string): void; drawLine(c: CanvasRenderingContext2D, w: number, h: number, o?: Loose): void;
  };
}
export interface Prompt { kind: 'tap' | 'hold' | 'swipe' | 'mash'; x?: number; y?: number; time?: number; dir?: 'up' | 'down' | 'left' | 'right'; hold?: number; count?: number; [k: string]: Loose }
export interface PromptsPart {
  Prompts: new (o?: { radius?: number; swipe?: number }) => On<Loose> & {
    active: boolean; timeScale: number; passed: number; readonly now: Prompt | null; readonly left: number;
    start(list: Prompt[], o?: { slow?: number; ease?: number }): Loose; update(dt: number): Loose; down(x: number, y: number): void; move(x: number, y: number): void; up(): void; cancel(): Loose;
    draw(c: CanvasRenderingContext2D, w: number, h: number, o?: { colour?: string; ink?: string }): void;
  };
}
export interface StealthPart {
  lightAt(p: Pt2, lights: { x: number; y: number; r?: number; i?: number; cone?: number; dir?: number }[], o?: { ambient?: number; sees?: (light: Pt2, p: Pt2) => boolean }): number;
  Takedown: { check<T>(player: Pt2, guards: T[], o?: { reach?: number; behind?: number; moods?: string[] }): T | null; front(player: Pt2, g: Loose, o?: { reach?: number }): boolean };
  Bodies: new (o?: { range?: number }) => On<Loose> & { list: Loose[]; add(x: number, y: number, who?: Loose): Loose; carry(b: Loose): Loose; drop(b: Loose, x: number, y: number): Loose; hide(b: Loose): Loose; near(p: Pt2, reach?: number): Loose[]; update(dt: number, guards: Loose[], sees?: (g: Loose, b: Loose) => boolean): Loose };
  Floors: new (kinds?: Record<string, number>, at?: (p: Pt2) => string | null, o?: { walk?: number; run?: number }) => { noise(p: Pt2, speed: number, o?: { sneak?: number; runSpeed?: number }): number };
  Disguise: new (o?: { fools?: Record<string, string[]>; close?: number }) => { wearing: string | null; wear(kind: string): Loose; off(): Loose; blow(seconds?: number): Loose; update(dt: number): Loose; fooling(g: Loose, player?: Pt2): boolean; light(g: Loose, lit: number, player?: Pt2): number };
}
type Pt2 = { x: number; y: number };
export interface GadgetsPart {
  /** mass: the user's (kg): hooked onto a loose body in a World3D, the pull is shared by mass (a light crate comes to you, you go to a truck). */
  Grapple: new (o?: { range?: number; reel?: number; swing?: boolean; flyTime?: number; min?: number; mass?: number; link?: boolean }) => {
    attached: boolean; flying: number; point: P3 | null; length: number; arrived?: boolean; miss: { from: P3; to: P3 } | null;
    /** The body it hooked in a World3D (null for still things). */ thing: Loose | null;
    /** ray: your own (from, dir, max) => { point } | null, or a World3D (not: the user's own body, which it passes); left out: the World3D the game made. */
    fire(from: P3, dir: P3, ray?: ((from: P3, dir: P3, max: number) => { point: P3 } | null) | Loose | null, not?: Loose): boolean; update(dt: number, pos: P3, vel: P3, o?: { reel?: boolean }): P3; release(): Loose;
  };
  Zipline: new (a: P3, b: P3, o?: { gravity?: number; drag?: number; grab?: number; hang?: number }) => { riding: boolean; done?: boolean; t: number; speed: number; near(p: P3, handsUp?: number): boolean; ride(p?: P3 | null, speed?: number): Loose; update(dt: number): Loose; closest(p: P3): { t: number; point: P3; d: number }; readonly hands: P3; readonly pos: P3; readonly vel: P3 };
  Wires: new (cols?: number, rows?: number, o?: { seed?: number }) => { cols: number; rows: number; cells: number[]; moves: number; readonly solved: boolean; get(c: number, r: number): number; turn(c: number, r: number): Loose; lit(c: number, r: number): boolean };
  Lock: new (o?: { pins?: number; speed?: number; gap?: number; shrink?: number; seed?: number }) => { pin: number; pins: number; a: number; at: number; gap: number; failed: boolean; readonly solved: boolean; update(dt: number): Loose; stop(): boolean; reset(): Loose };
  Code: new (o?: { keys?: number; start?: number; seed?: number }) => { seq: number[]; i: number; failed: boolean; readonly done: boolean; press(k: number): boolean; grow(): Loose; retry(): Loose };
}
export interface CampaignMission { id: string; name?: string; stars?: (number | string)[]; collect?: number; needs?: { stars?: number; done?: string }; state?: 'locked' | 'open' | 'done'; got?: number; best?: number | null; found?: number; [k: string]: Loose }
export interface CampaignPart {
  Campaign: new (chapters: { id: string; name?: string; needs?: { stars?: number; done?: string }; missions: CampaignMission[]; [k: string]: Loose }[], o?: { extras?: Record<string, number> }) => On<Loose> & {
    chapters: Loose[]; missions: CampaignMission[]; readonly stars: number; readonly maxStars: number; readonly progress: number; readonly unlocked: Record<string, boolean>;
    attach(api: Loose, key?: string): Loose; clear(save?: boolean): Loose; done(id: string): boolean; best(id: string): number | null; starsOf(id: string): number; starList(id: string): boolean[];
    state(id: string): 'locked' | 'open' | 'done'; open(id: string): boolean; next(): CampaignMission | null; has(extra: string): boolean;
    finish(id: string, o?: { score?: number; stars?: boolean[] }): { stars: number; newStars: number; best: number | null; unlocked: string[] } | null;
    collect(id: string, i: number): boolean; picked(id: string, i: number): boolean; collected(id: string): number; pack(): Loose; unpack(d: Loose): Loose;
  };
}
export interface BallCar {
  team: number; boost: number; maxBoost: number; readonly pos: P3; readonly vel: P3; readonly rot: Loose; readonly speed: number; readonly grounded: boolean; readonly boosting: boolean;
  readonly forward: P3; readonly up: P3; readonly right: P3; readonly upsideDown: boolean;
  control(i: { throttle?: number; steer?: number; brake?: boolean; boost?: boolean; jump?: boolean; pitch?: number; yaw?: number; roll?: number }): BallCar; update(dt: number): BallCar; spawn(s: P3 & { facing?: number }): BallCar; rightUp(): BallCar; remove(): void;
}
export interface ArenaPart {
  Arena: new (world: Loose, o?: { w?: number; l?: number; h?: number; curve?: number; segments?: number; goal?: { w?: number; h?: number; d?: number }; ball?: Loose; ballR?: number; bounce?: number; time?: number; punch?: number; replay?: number; pads?: boolean }) => On<Loose> & {
    ball: Loose; cars: Loose[]; score: [number, number]; clock: number; overtime: boolean; over: boolean; wait: number; pads: { x: number; z: number; big: boolean; wait: number }[]; spawns: (P3 & { facing: number })[][]; lastTouch: Loose; frames: Loose[];
    restart(): Loose; kickoff(countdown?: number): Loose; inGoal(p: P3): number; update(dt: number): Loose; /** Where the ball will be, ignoring cars: the physics world is asked where it next meets the arena. Worked out once a frame however many ask. */ predict(seconds?: number, step?: number): (P3 & { t: number; bounce: boolean })[]; danger(seconds?: number): number;
    playback(t: number): { p: P3; q: Loose }[] | null; readonly replayLength: number; readonly clockText: string;
  };
  BallCar: new (world: Loose, mesh: Loose, o?: { team?: number; at?: P3; wheels?: Loose[]; power?: number; steer?: number; top?: number; boostTop?: number; maxBoost?: number; boostUse?: number; boostPush?: number; jump?: number; dodge?: number; air?: number; start?: number; w?: number; h?: number; l?: number }) => BallCar;
  chaseBall(car: BallCar, arena: Loose, o?: { skill?: Skill }): { throttle: number; steer: number; boost: boolean; jump: boolean };
}
/** What gs.models.vehicle takes. Colours are '#rrggbb'. */
export interface VehicleOptions {
  /**
   * Which one of its kind (the first is what you get with none; vehicle.kinds lists them): a car 'saloon' | 'hatch' | 'estate' | 'sports' | 'van' | 'pickup' | 'jeep' | 'police' | 'taxi' | 'ambulance'; a truck 'flat' | 'canvas' | 'box' | 'fire' (a fire engine with a ladder on a turntable: aim(turn, lift)) | 'tanker';
   * a bus 'city' | 'double' (a double decker) | 'coach'; a motorbike ('bike') 'road' | 'sport' | 'scooter' | 'dirt'; a helicopter 'light' | 'police' (a searchlight) | 'medic';
   * a tank 'medium' | 'light' | 'heavy'; a train's engine 'steam' (it brings its tender) | 'diesel', or one wagon 'tender' | 'van' | 'open' | 'flat' | 'tanker' | 'guard' (a guard's van) | 'coach'; a boat 'rowboat' | 'motor' | 'fishing' | 'patrol' | 'police' (a police launch: wheelhouse, light bar, rails); a plane 'prop' | 'biplane' | 'twin' | 'jet'.
   */
  style?: string;
  /** Which of its kind's colours it gets, and where its wear falls: the same on every phone. */
  seed?: number;
  /** Its paint, and its second colour (a coach's band, a boat's deck house, a plane's stripe). */
  colour?: string; color?: string; trim?: string;
  /** 'gloss' a new car, 'satin', 'matt' army paint, 'worn' paint rubbed through to the metal, 'rusty'. Each kind has its own to start with. */
  finish?: 'gloss' | 'satin' | 'matt' | 'worn' | 'rusty';
  /** How aged, 0..1 (worn edges, dirt low down), or false: straight from the factory. */
  wear?: number | false;
  /** Its lamps glow (lights(on) changes it later). */
  lit?: boolean;
  /** A car's or a truck's shell and wheels: 1, or .5 a little coarser (about a fifth fewer triangles). */
  detail?: number;
  /** A closed car: false leaves out its inside (seats, dashboard, door cards, headliner, about 9,000 triangles) and gives it dark glass in place of see-through glass. */
  inside?: boolean;
  /** A car's seats' colour (one of five from its seed when none is given). */
  seat?: string;
  /** How much its gloss paint sparkles with metal flakes close up, 0..1 (some colours have them by their seed). */
  flakes?: number;
  /** A truck: the colour of a 'canvas' tilt (a train: of the canvas over a wagon's load); 3 axles (2); tyres with lugs for mud. */
  canvas?: string; axles?: 2 | 3; offroad?: boolean;
  /**
   * A train: what its engine pulls, in order (['van', 'open', 'tanker', 'flat', 'guard', 'coach'...]), and the gauge between its rails in metres (1.435).
   * A wagon can also be { style, load, colour, canvas }: its boards (or its tank) in a colour of its own, and what it carries.
   */
  cars?: (string | WagonOptions)[]; gauge?: number;
  /** A train: smoke deflectors on a steam engine (a plate each side of its smokebox); and what a wagon made by itself carries (see WagonOptions). */
  deflectors?: boolean; load?: 'tarp' | 'coal' | 'crates';
  /** A train: false is a working engine with nothing kept bright: a steam engine's dome and boiler bands painted over, and every wheel's rim as dark as the wheel (only its tread shows steel). */
  polished?: boolean;
  /**
   * A train that keeps to a straight line, drawn in as few draws as it can be: every car's shell joined into one mesh for each kind of surface (colours in its corners) and every wheelset of one shape in one draw.
   * A seven-car goods train is 16 draws where it was 58, the same triangles and the same picture. It rolls, moves, lights and twins as before and its cars keep their `points`; along() throws, as its cars are one shape.
   */
  fuse?: boolean;
  /** A bus: the side its doors are on, 'right' (where the kerb is when you drive on the right) or 'left'. */
  side?: 'right' | 'left';
  /** A car: false keeps its doors in its body (they don't open; about 12 fewer draws, for a car nobody gets into). */
  doors?: boolean;
}
/** One wagon of a train, when a name is not enough: `cars: ['van', { style: 'open', load: 'coal', colour: '#565c50' }, 'guard']`. */
export interface WagonOptions {
  /** 'van' | 'open' | 'flat' | 'tanker' | 'guard' | 'coach' | 'tender'. */
  style: string;
  /** What it carries: an 'open' wagon's 'tarp' (a load under canvas) or 'coal'; a 'flat' wagon's 'crates' (crates, oil drums and something under canvas). */
  load?: 'tarp' | 'coal' | 'crates';
  /** Its own colour: a wagon's boards, a tank wagon's tank (with none, bare wood and the train's second colour). */
  colour?: string; color?: string;
  /** The colour of the canvas over its load. */
  canvas?: string;
}
/** What gs.models.vehicle gives back: a Group, its nose along -z and +x its right side, in metres. A road vehicle and a train stand on y = 0, a boat floats with its waterline there, a plane's origin is on its centre line. */
export type VehicleT = Loose & {
  kind: 'car' | 'truck' | 'tank' | 'bus' | 'bike' | 'train' | 'boat' | 'plane' | 'helicopter'; style: string;
  /** Its body (a Group): everything but the wheels. */
  shell: Loose;
  /** Its wheels' pivots: front left, front right, back left, back right (then a third axle's); each has `radius`, `width` and `steers`. A tank's and a train's are drawn as copies and are not here. */
  wheels: Loose[];
  /** A tank: where its two caterpillar tracks run (x: metres either side of its middle) and how wide each is. gs.outdoors.Marks lays their marks. */
  belts?: { x: number; width: number };
  /** The parts that turn, by name, each a Group to turn yourself: a tank's `turret` and `gun`; a rowboat's `oarL`, `oarR`; a motor boat's `motor` and its `prop`; a patrol boat's `radar`, `turret`, `gun`; a plane's `prop` (a twin's `propL`, `propR`); a helicopter's `rotor` and `tail`; a fire engine's `turntable` and `ladder`; a motorbike's `fork` (its bars and front wheel turn with it); a steam engine's `rods`, `mainRods`. */
  parts: Record<string, Loose>;
  /** Places on it (Object3Ds that move with it and are turned as it is: getWorldPosition(v), or add a thing to one; a seat is the top of its cushion): `driver`, `passenger`, `exhaust`, `lampL`, `lampR`, `hitch`; a truck's `load`; a tank's `muzzle`, `commander`; a train's `front`, `back`, `smoke`, `steam`, `whistle`, `fire`, a tender's `coal`, a van's and a guard's van's `roof`, a guard's van's `veranda` and `tail`, a tank wagon's `filler`; a boat's `helm`, `bow`, `wake`; a plane's `pilot`, `guns`, `smoke`; a bus's `door` (and `door0`, `door1`...), `aisle`; a motorbike's `rider`, `pillion`, `pegL`, `pegR`, `barL`, `barR`, `stand`; a helicopter's `pilot`, `copilot`, `door`, `cabin`, `hook`, `tailRotor` (a police one's `spot`); a fire engine's `tip` (the ladder's end), `hose`, `crewL`, `crewR`; a car or truck with lights on its roof `beacon0`, `beacon1`... as its kind has them. */
  points: Record<string, Loose>;
  /** Metres over everything that does not turn. */
  size: { length: number; width: number; height: number };
  /** Between its axles, between its wheels across, and a wheel's radius, in metres (0 where it has none). */
  wheelbase: number; track: number; radius: number;
  /** A plane: how high its origin stands above the ground on its wheels, and how far its nose points up there (radians). A boat: how deep it floats. */
  gear?: number; sit?: number; draft?: number;
  /** How many triangles it draws. */
  tris: number;
  /** What it was made with: kind, style, seed, colour, trim, finish. */
  look: Record<string, Loose>;
  /** Turns its wheels for a distance travelled so far, in metres (a tank: its left and right tracks). */
  roll(d: number, right?: number): VehicleT;
  /** Turns its front wheels: radians, + to the right. */
  steer(a: number): VehicleT;
  /**
   * The easy way to keep it alive each frame: rolls its wheels (or tracks) for its speed in metres a second, eases its front wheels to `steer` (-1..1, + right; lock: radians at 1), rolls its body outwards in a turn and rocks it with its speeding up and
   * slowing down (sway: how much, 1), spins its propellers up to a blur (power 0..1), turns a boat's motor and radar. A tank: `turn` -1..1 runs one track ahead of the other, `aim` [turn, lift] eases its turret and gun there. ground: false keeps a plane's wheels still in the air.
   */
  move(dt: number, speed?: number, o?: { steer?: number; lock?: number; sway?: number; turn?: number; aim?: [number, number] | null; power?: number; ground?: boolean; /** A motorbike: lean this far (radians, + right) instead of what the turn asks. */ lean?: number }): VehicleT;
  /**
   * Cars and trucks, for gs.physics3d: `world.vehicle(car, car.chassis({ power: 14 }))` gives it springs and grip. It returns what World3D.vehicle wants (w, h, l, radius, rest, travel and its four wheels, plus anything you pass) and moves the body so its
   * origin is the middle of the chassis and not on the road. Call it once; a third axle's wheels follow the second's.
   * A motorbike: `world.vehicle(bike, bike.chassis())` (it says bike: true): its rider keeps it upright and it leans into turns by itself, until it hits something at 8 m/s or more (fall) and goes over (`fallen`; rightUp() stands it again).
   */
  chassis?(o?: Record<string, Loose>): Record<string, Loose>;
  // (chassis() also gives how each drives: density (its weight against what it hits), power, top (the speed its pull fades to), steerFade (the speed its
  // wheels turn half as far), brakes, grip; a lorry or a bus is heavy and slow to turn, a sports car quick. On the World3D.vehicle it makes:
  // drive(throttle, steer, brake, handbrake): the handbrake locks the back wheels so it slides round.)
  /** A turret turned (radians from straight ahead, + to its left) and its gun lifted (radians up, held within its stops); a fire engine's turntable and ladder (up to 1.25). */
  aim(turn?: number, lift?: number): VehicleT;
  /** Its lamps on or off (a taxi's roof sign too). */
  lights(on?: boolean): VehicleT;
  /** A police car, an ambulance, a fire engine, a police helicopter: its flashing lights, each its own lamp you can light a scene with (point: where it is, colour '#rrggbb', on: lit this frame). Empty on anything else. */
  beacons: { point: Loose; colour: string; slot: string; on: boolean }[];
  /** A car's doors that open, each hung on its front edge (a van's back ones slide): name 'doorL' | 'doorR' | 'backL' | 'backR', side -1 left 1 right, open 0..1 now, and for one frame opened or slammed (its sound). */
  doors?: VehicleDoor[];
  /** Opens doors (amount 0..1 of the way) over the next frames as update(dt) or move() runs. which: a door's name, a seat's ('driver': the door beside it), a side (-1, 1), 'all' (the default) or a list. speed: how many times a second it would swing all the way (3). */
  open?(which?: string | number | (string | number)[], amount?: number, o?: { speed?: number }): VehicleT;
  /** Shuts doors (as open(which, 0)). */
  shut?(which?: string | number | (string | number)[], o?: { speed?: number }): VehicleT;
  /** A door by its name or by a seat's, or null. */
  door?(which: string | number): VehicleDoor | null;
  /** Its seats by name: a car's 'driver', 'passenger', 'backL', 'backR'; a motorbike's 'rider', 'pillion'; a helicopter's 'pilot', 'copilot'; a boat's 'helm', 'seat', 'passenger', 'deck'... point (where the cushion is), the door beside it, side, saddle (astride), steer (it has the wheel), hold (hands on the wheel or the bars while sat: false frees them, to shoot out of the window), stand (stood there, as at a boat's helm or on its deck) and who sits there. */
  seats: Record<string, { name: string; point: Loose; door: string | null; side: number; saddle: boolean; steer: boolean; hold: boolean; stand: boolean; who: Loose | null }>;
  /**
   * Someone gets in: walks to the door (round the car if need be, at walk metres a second), opens it with a hand on its handle, steps in and sits, and pulls it shut (shut: false leaves it open); a motorbike is got astride from its left.
   * seat: a seat's name (the one with the wheel when left out). From the start the person is the vehicle's: its update(dt) runs their rig and puts their hands on the wheel, so the game leaves anyone with person.vehicle set alone.
   * Someone already in that seat is pulled out (pull()).
   * A boat is boarded by stepping over its rail from a dock beside it, or from the water (from: 'water', or anyone below the waterline) by climbing out over the side.
   */
  enter?(person: Loose, o?: { seat?: string; walk?: number; shut?: boolean; from?: 'land' | 'water'; pace?: number }): VehicleTrip;
  /**
   * Someone gets out (a seat's name, or the person; the wheel's seat when left out): opens the door, steps out, stands clear and shuts it. They are the game's again when the trip is done. null if nobody sits there.
   * Off a boat: over the rail onto `to`, else onto a dock or shore beside it (the World3D's floor), else into the water, treading it (trip.into 'land' | 'water').
   */
  exit?(which?: string | Loose | null, o?: { shut?: boolean; to?: P3; pace?: number }): (VehicleTrip & { into?: 'land' | 'water' }) | null;
  /** by pulls whoever sits in the seat out (thrown down by their gs.characters.Reactions where they have one: made for them or person.react), then gets in and shuts the door. trip.thrown is who came out, from that moment. With nobody there it is enter(). */
  pull?(which: string | null, by: Loose, o?: { walk?: number; throw?: number; pace?: number }): VehicleTrip;
  /** Puts someone in a seat at once (a car that comes with its driver), posed and holding the wheel. */
  putIn?(person: Loose, which?: string | null): VehicleT;
  /** Takes someone out of their seat at once and stands them beside it, the game's again (null if they were in none). */
  takeOut?(person: Loose): Loose | null;
  /** Who sits where ({ driver: person | null, ... }), or who sits in one seat. */
  who?(which?: string): Loose;
  /** The people getting in and out now. */
  readonly trips?: VehicleTrip[];
  /** Its flashing lights on or off (they flash in bursts, one side then the other, in update(dt) or move()). No sound: play your own. */
  siren(on?: boolean): VehicleT;
  readonly sirenOn: boolean;
  /** A motorbike: how far it leans now, radians, + to its right (move() leans it into a turn for its speed, or to o.lean). */
  readonly lean: number;
  /** A car's and a truck's: how dirty, 0 clean .. 1 caked (road grime low down and behind, dust on top, a film on the glass the wipers cleared). With no number, how dirty it is. This car only (its twins keep theirs). */
  dirt?(v?: number): VehicleT;
  /** How wet of its own, 0..1: beading on its paint and glass (a car just out of the wash or the rain). In the rain the view's air beads it by itself (gs.sky.Weather), so this is for when the air is dry. */
  wet?(v?: number | null): VehicleT;
  /** A dent where it was hit (a point in the world): the panels pushed in (along `dir`, or toward its middle), crumpled, the paint scraped to primer and metal. power 0..1.5 sets its size; radius and depth (metres) to set them yourself. Dents add up. */
  dent?(point: Loose, o?: { power?: number; dir?: Loose; radius?: number; depth?: number }): VehicleT;
  /** Glass hit at a point: a lamp breaks and goes dark; the windscreen crazes and stays; a side or back window cracks from a soft hit (power under .45) or breaks, its bits falling and lying on the ground. Says which: 'lamp' | 'screen' | 'crack' | 'window', or null for no glass near. */
  smash?(point: Loose, o?: { power?: number }): 'lamp' | 'screen' | 'crack' | 'window' | null;
  /** A knock: dent(), then smash() as well when power is over .25. */
  hit?(point: Loose, o?: { power?: number; dir?: Loose }): 'lamp' | 'screen' | 'crack' | 'window' | null;
  /** Mended: its shapes and materials shared again, the broken glass gone, health back, fire out, tyres whole, doors and bumpers back on (its dirt and wet stay). */
  mend?(): VehicleT;
  /** Each frame (move() calls it): falling glass, doors swinging, flashing lamps, and the people in it or getting in and out. */
  update?(dt: number): VehicleT;
  /** What it has taken: dents, panes of glass broken or crazed, lamps broken. */
  readonly damage?: { dents: number; glass: number; lamps: number };
  /**
   * A car's, a truck's, a bus's, a motorbike's crashes. How much more it can take, 1 (new) .. 0: each hit() takes some (a hard knock about a sixth of a
   * car's; a lorry or a bus takes about half that), so World3D.vehicle crashes wear it down by themselves. Under .55 its engine smokes, under .3 black
   * smoke, under .12 it is on fire, and some seconds later it blows up (blow()).
   */
  readonly health?: number;
  /** How much of its engine's pull is left, 0..1: less as it smokes, none once it has blown up (World3D.vehicle reads it). */
  readonly engine?: number;
  /** True once it has blown up: a burnt-out shell. Boats and helicopters wreck too: a helicopter's rotor flies off and it falls; a boat burns and sinks. */
  readonly wrecked?: boolean;
  /** A boat's: how far it has gone down, 0 afloat .. 1 under (it sinks over some seconds once blown up; low on health it sits lower and lists). gs.craft.Boat follows it. */
  readonly sinking?: number;
  /** True while it is on fire. */
  readonly burning?: boolean;
  /** Takes health off for the game's own reasons (shots, a fire, a fall): amount as a hit takes it (.16 a hard knock for a car). */
  harm?(amount?: number): VehicleT;
  /** Puts its fire out: it smokes on and needs another hit to catch again. */
  putOut?(): VehicleT;
  /**
   * Blows it up now: a fireball, its paint charred, its glass blown out, most doors and bumpers thrown off, its tyres burnt flat; the blast is felt
   * round it as an Explosives blast is (the World3D's bodies, people who react, smoke, buildings that come apart, other vehicles, which may catch fire).
   * on('blow', e => ...) gets where (e.at), how far (e.radius) and e.hurt(point) 0..1 for the game's own damage.
   */
  blow?(o?: { power?: number }): VehicleT;
  /** Its tyres, as its wheels: flat once burst (a sharp hit() on a tyre bursts it by itself). World3D.vehicle sits a flat one lower and lets it grip less. */
  readonly tyres?: { wheel: Loose; flat: boolean; i: number }[];
  /** Bursts a tyre: a wheel's number, or the one nearest a point in the world. */
  burst?(which?: number | Loose): VehicleT;
  /** Knocks a door or bumper loose ('doorL', 'bumperF'...): a door hangs and swings, a bumper droops. A hard hit() there does it by itself, and the next takes it off. */
  loosen?(name: string): VehicleT;
  /** A door or bumper comes off and falls into the road (a body of its own in the game's World3D when it has one), flung by push (m/s, in the world; out from it by default). mend() puts it back. */
  detach?(name: string, o?: { push?: Loose }): VehicleT;
  /** fn(e) when it starts to smoke ('smoke'), catches fire ('fire'), blows up ('blow': e.at, e.radius, e.hurt(point)), a tyre bursts ('burst': e.tyre) or a part comes off ('off': e.name, e.part). */
  on?(event: 'smoke' | 'fire' | 'blow' | 'burst' | 'off', fn: (e: Loose) => void): VehicleT;
  /** Another just like it, sharing its shapes and materials. */
  twin(): VehicleT;
};
/** A car's door (VehicleT.doors). */
export interface VehicleDoor { name: string; side: number; slide: boolean; part: Loose; length: number; open: number; want: number; speed: number; opened: boolean; slammed: boolean; handle?: Loose; inside?: Loose }
/** Someone getting in or out of a vehicle: what they are doing now ('walk', 'open', 'in', 'close', 'out', 'grab', 'throw', then 'done'); then(fn) when it is done. */
export interface VehicleTrip { person: Loose; seat: string; kind: 'enter' | 'exit' | 'pull'; step: string; done: boolean; busy: boolean; thrown?: Loose | null; victim?: Loose; then(fn: (trip: VehicleTrip) => void): VehicleTrip }
/** A train from gs.models.vehicle('train', ...): its cars coupled nose to tail, the engine first, the middle of the train at its origin. */
export type TrainT = Loose & {
  kind: 'train'; style: string;
  /** Each car, a vehicle of its own (its `length` over its buffers; `parts`, `points`, `lights`...), the engine first. Made with fuse: true they have no meshes of their own, but stay where they are for their points and for what you add to them. */
  cars: (VehicleT & { length: number; reach: number; back: number })[];
  /** true on a train made with fuse: true: its meshes are in `shell`, one a kind of surface, and along() throws. */
  fused?: boolean; shell?: Loose;
  /** The engine's. */
  parts: Record<string, Loose>; points: Record<string, Loose>;
  size: { length: number; width: number; height: number };
  /** Metres over its buffers, end to end; and the radius of its engine's driving wheels. */
  length: number; radius: number; tris: number; look: Record<string, Loose>;
  /** Turns every wheel (and a steam engine's rods) for a distance travelled so far, in metres. */
  roll(d: number): TrainT;
  /** Each frame: rolls its wheels for its speed in metres a second. */
  move(dt: number, speed?: number): TrainT;
  /**
   * Lays it along a track with its front `d` metres along it, each car between its own wheels, so it bends round curves and tips on slopes. track: (metres along) => { x, y, z } on top of the rails, or a gs.paths.Path;
   * the points are in the train's own space, so leave the train itself where the track's points are measured from.
   * A train made with fuse: true keeps to a straight line: this throws.
   */
  along(track: ((d: number) => { x: number; y?: number; z?: number }) | Loose, d: number): TrainT;
  lights(on?: boolean): TrainT;
  twin(): TrainT;
};
/** What gs.models.fur takes (a creature's `fur` and a person's `strands` take the same, less what they work out themselves). Lengths are in the mesh's own units. */
export interface FurOptions {
  /** How long the strands are (.03). A creature and a person take theirs in metres. */
  length?: number;
  /** How many layers: by the phone's quality unless given (none on the slowest phones, then 5, 7 and 10). */
  layers?: number;
  /** 'fur': strands on end; 'hair': long strands lying side by side. */
  kind?: 'fur' | 'hair';
  /** How much of `length` grows at each point: a Float32Array of 0..1 a point, or (i, x, y, z) => 0..1. 0: none there. */
  where?: Float32Array | ((i: number, x: number, y: number, z: number) => number);
  /** The triangles to cover, as indices into the mesh's points (the mesh's own index otherwise). */
  index?: ArrayLike<number>;
  /** How wide the picture of strands is on the surface (.1; fur has 32 strands across it, hair 36). */
  tile?: number;
  /** 'box' (strands on end from every side), or for hair the crown they stream from on a head whose middle is `centre`: around (whole pictures round the head), droop (how much they hang: .35). */
  uv?: 'box' | { centre?: number[]; crown?: number[]; around?: number; droop?: number };
  /** 0..1.5 how far the strands lie over (.5). */
  lean?: number;
  /** The way they lie: [x, y, z] or a function of each point and its normal. Down and back (-z) otherwise. */
  flow?: number[] | ((x: number, y: number, z: number, nx: number, ny: number, nz: number) => number[]);
  /** No strand longer than this much of how thick the mesh is where it grows, so ears, thin tails and legs keep their shape (.45; 0: any length). */
  thin?: number;
  /** How quickly strands lengthen away from where none grow, as a part of `length` an edge (.5). */
  ease?: number;
  rough?: number;
  /** How dark the roots are and how light the tips (.65, 1.5). */
  root?: number; tip?: number;
  /** A tint over the mesh's vertex colours. */
  colour?: string; color?: string;
  /** The strands' colours where they differ from the mesh's: three numbers a point. */
  colors?: Float32Array;
  /** How thick the coat is at each point besides its length, 0..1 a point: a beard thinning out strand by strand toward its edges. */
  cover?: Float32Array;
  /** 0..1: a shine stretched across the strands, as off hair (three's anisotropy). */
  aniso?: number;
  /** 0..1: a pale rim on the outer layers, the light the tips of a coat catch (a creature's fur has .8). */
  sheen?: number;
  /** Which picture of strands (1). */
  seed?: number;
  /** false: don't thin out with distance. */
  auto?: boolean;
  /** How big the furry thing is (mesh units), for thinning with distance. */
  size?: number;
  /** Another coat's `shell`, to share its geometry (twins). */
  shell?: Loose;
}
/** A coat of fur or hair: layers of strands over a mesh. */
export interface FurCoat {
  /** Its meshes, the outermost first, children of the mesh it grows on. */
  shells: Loose[];
  layers: number;
  /** The geometry every layer shares (null on a phone that draws no layers). */
  shell: Loose | null;
  /** Triangles drawn when every layer shows. */
  tris: number;
  /** Set any time: 1 as made, 1.5 fur standing on end, .5 flattened by water. */
  length: number;
  /** Set any time: how far the strands lie over (wind, speed). */
  lean: number;
  /** How much of it shows: 1 every layer, .5 every other, 0 none. Set by itself from how big the mesh is on screen (unless auto: false). */
  level: number;
  /** Sets level for a camera; returns it. */
  see(camera: Loose, screenHeightPx?: number): number;
  dispose(): void;
}
/** What gs.models.creature takes. Colours are '#rrggbb'. */
export interface CreatureOptions {
  kind?: 'quad' | 'bird' | 'fish' | 'insect' | 'monster';
  like?: 'dog' | 'cat' | 'horse' | 'deer' | 'cow' | 'pig' | 'bear' | 'rabbit' | 'mouse' | 'lizard' | 'songbird' | 'crow' | 'duck' | 'hawk' | 'owl' | 'chicken' | 'heron' | 'fish' | 'shark' | 'eel' | 'puffer' | 'angler' | 'beetle' | 'ladybird' | 'ant' | 'bee' | 'butterfly' | 'dragonfly' | 'spider' | 'dragon' | 'beast' | 'ogre' | 'imp' | 'blob' | 'serpent'
    | 'lion' | 'tiger' | 'leopard' | 'wolf' | 'fox' | 'panda' | 'zebra' | 'giraffe' | 'hippo' | 'rhino' | 'elephant' | 'camel' | 'sheep' | 'crocodile' | 'monkey';
  /** Its own build, coat, pattern and size (none: the animal as the book shows it). */
  seed?: number;
  /** Metres from nose to rump (a bird: beak to tail; one that stands up: its height). An insect is tiny at its real size: give it one the camera can see. */
  size?: number;
  colour?: string; color?: string; belly?: string; accent?: string;
  /** zebra: close crisp stripes; rosettes: a leopard's; dots: a cheetah's; net: a giraffe's patches; panda: black legs, a band and ears, patches round the eyes; mask: a raccoon's band across the eyes, a ringed tail; face: a monkey's pale face; orca: a killer whale's white chin, belly and eye patches, a grey saddle. */
  pattern?: 'plain' | 'spots' | 'stripes' | 'patches' | 'bands' | 'socks' | 'back' | 'tips' | 'hood' | 'panda' | 'zebra' | 'rosettes' | 'dots' | 'net' | 'mask' | 'face' | 'orca';
  /** Colours of its parts: eyes (the iris), horn (and tusks), hoof, claw, beak, legs (a bird's, an insect's), comb, mane, wing, fin, nose, shell, lure, quill and quilltip (build quills), paddle (build tail 'paddle'). */
  eyes?: string; horn?: string; hoof?: string; claw?: string; beak?: string; legs?: string; comb?: string; mane?: string; wing?: string; fin?: string; nose?: string; shell?: string; lure?: string; quill?: string; quilltip?: string; paddle?: string;
  /** Any of its measures by name, as creature.look.build lists them ({ neck: .5, horns: 'antlers', wings: 1 }; four legs: quills, quillL, scutes, tail 'paddle'; a fish: tusks, ray, sweep, whip, lobes). */
  build?: Record<string, number | string>;
  /** .5 coarser .. 2 finer (1). */
  detail?: number; shadows?: boolean;
  /**
   * Fur in layers (gs.models.fur) over a coat of fur, and over a mane and a tail of hair on any coat: on by itself, close up, on all but the slowest phones. false: none.
   * Or { length (metres), layers, lean, tile (metres), rough, root, tip, auto, from (0: grown on the finest level's triangles everywhere) }.
   */
  fur?: boolean | (Pick<FurOptions, 'length' | 'layers' | 'lean' | 'tile' | 'flow' | 'ease' | 'rough' | 'root' | 'tip' | 'seed' | 'auto' | 'sheen'> & { from?: number });
  /** Sculpt on the spot (tools and tests: the page stops while it does). */
  now?: boolean;
  /** A statue of it: one surface all over (its creases still shaded), no fur, and uv (boxed, .4 m a picture) for a material of your own on its meshes (gs.models.generate's 'a stone duck'). */
  statue?: boolean;
}
export type CreatureT = Loose & {
  rig: RigT;
  /** Moves its legs, wings, fins or coils for a speed in metres a second (0: it stands, hovers or drifts). fly: in the air; swim: a serpent in water; turn: -1..1, it leans. */
  move(dt: number, speed?: number, o?: { fly?: boolean; swim?: boolean; turn?: number }): CreatureT;
  /** Metres a second where each of its gaits sits. */
  speeds: { walk?: number; trot?: number; run?: number; fly?: number; swim?: number };
  bones: Record<string, Loose>; mesh: Loose; lods: Loose[];
  /** 0 close .. 2 far. */
  lod: number;
  /** Picks the level of detail by its size on screen; returns it. */
  see(camera: Loose, screenHeightPx?: number): number;
  size: { length: number; height: number; width: number };
  /** What the seed chose: kind, like, seed, size, colour, belly, accent, pattern, eyes, build (its measures). */
  look: Record<string, Loose>;
  kind: string; like: string;
  /** Its coat of fur (null: it has none, or this phone draws none): fur.length = 1.5 stands it on end, fur.lean lays it flat. move() lays it back a little as it runs. */
  fur: FurCoat | null;
  /** Another of the very same creature, sharing everything but its skeleton. */
  twin(): CreatureT;
};
export interface RigT {
  state: string;
  /** True once a pose added with { once: true } has played through (it then holds its last frame). */
  readonly done: boolean;
  /** How far through its cycle the pose is, 0..1 (blendPhase: the same for a blend space: footsteps fall at 0 and .5). */
  phase: number; blendPhase: number;
  /** Lean and bank (0: none; 1: a person): the body tips into a change of speed and into a turn (update's speed and turn). */
  weight: number;
  /** Blends to a pose. at: where in the pose it stands (0..1), for a pose the game drives itself (call each frame); from: where it starts; again: start a playing pose over. */
  play(name: string, o?: { fade?: number; at?: number | null; from?: number | null; again?: boolean }): RigT; upper(name: string | null): RigT;
  /** How a pose moves on: rate: cycles a metre (walks and runs; 0 for the rest), per: cycles a second (0: it stands still), once: it plays through and holds. null: no such pose. */
  pace(name: string): { rate: number; per: number; once: boolean } | null;
  /** Your own pose: fn(phase 0..1) => { j: { joint: [x, y, z] }, drop, shift: [x, y, z] metres }. rate: cycles a metre moved; or { time: seconds a cycle, once: play through and hold the end }. keys() makes fn from key poses. ground: true says the feet stand on the ground in it, so a gs.models.human keeps them where they are put down (see steps); a walk of your own also gives stance, the share of a stride a foot is down (.6). */
  add(name: string, fn: Loose, rate?: number | { time?: number; once?: boolean; rate?: number; ground?: boolean; stance?: number; cues?: Cues }): RigT;
  readonly cues?: Cues | null;
  /** 1D blend space: { pose: value }, mixed at v with every cycle in step. */
  blend(space: Record<string, number>, v: number): RigT;
  /** 2D blend space: { pose: [x, y] }, mixed at (x, y). */
  blend2(space: Record<string, [number, number]>, x: number, y: number): RigT;
  /** Foot IK after update(): feet on the floor at ground(x, z); body is the character. A gs.models.human's feet lie along a slope (as far as an ankle tilts) and keep the point they stand on. */
  plant(ground: (x: number, z: number) => number, body: Loose, o?: { most?: number }): RigT;
  /**
   * speed: metres a second (strides follow it); aim: up/down aim for the upper layer (radians); turn: radians a second (with weight: banks into it).
   * toward: where the person means to go, a point { x, z } in the world or a heading (radians, as the body's rotation.y): a person with lead (see
   * lead) looks there before the body turns. Left out, the turn is read from how the body is turning.
   */
  /** aim: up and down for an aiming upper pose (aim, carAimL/R/F); aimYaw: its turn at the waist (radians, left +: aiming from a seat). */
  update(dt: number, o?: { speed?: number; aim?: number; aimYaw?: number; turn?: number; toward?: { x: number; z: number } | number | null }): RigT;
  /** A full skeleton (gs.models.human's): brings the joints in between into line (the waist with the rib cage, the neck with the head, a collar bone with each arm, the forearm's skin with the hand). update() does it; call it after turning joints yourself. Nothing on a plain figure. */
  fill(pose?: Record<string, number[]> | null): RigT;
  /** A full skeleton: false leaves the forearm's turn and the toes alone (a person seen from further off sets it by itself: person.lod, see()). */
  fine?: boolean;
  /** A gs.models.human person's breathing and soft flesh (the same as person.breath); update() steps it. */
  breath?: BreathT;
  /** A gs.models.human person's wet, mud, dust and snow (the same as person.grime): drawn on WebGPU. */
  grime?: GrimeT;
  /** A gs.models.human person standing about: fidgets, the head after the eyes, glances, gestures (the same as person.idle). */
  idle?: IdleT;
  /** A gs.models.human person acting what they say, and listening (the same as person.act). */
  act?: ActT;
  /**
   * Steps that are really taken (gs.models.human people; on by itself): in the poses that stand on the ground (the lifelike walks and runs, standing easy,
   * and your own added with { ground: true }) a foot stays where it was put down while the body goes on over it, footfalls follow the way the body really
   * goes (a bend, a body faster or slower than its walk), and a person turned or shifted while standing steps round, a foot at a time (a kneel turns on its knee, and a change from one way of standing to another
   * moves the feet as drawn). Move the person,
   * then call update(dt, { speed }). false leaves every pose as drawn (a person riding on something slow). It stands down by itself for a walk on the
   * spot, a person carried along, a far-off person and one that gs.characters.Reactions has off its balance.
   */
  steps?: boolean;
  /**
   * The feet as they stand (people with steps): feet[0] the left, feet[1] the right; landed is true on the update a foot touches the ground (a footstep sound), down while it stands.
   * plan (true): starts, stops and turns stepped as a person keeps their balance: setting off, the foot that bears less weight (or the one on the side
   * the body turns to) goes first; stopping, the braking foot comes down where it will stand and the other is brought up square beside it (a hard
   * stop a little further ahead, a run in more steps); round a bend each foot comes down already turned into it. false: the walk's own footfalls.
   */
  readonly stride?: { readonly feet: { readonly down: boolean; readonly landed: boolean }[]; plan: boolean } | null;
  /**
   * The eyes and the head go first into a turn (gs.models.human people; on by itself): the eyes flick round, the head follows, then the rib cage,
   * and the hips and feet come last. Round a curve the gaze goes about to where the person will be in half a second; told where they mean to go
   * (update(dt, { toward })), it goes there before the body has begun to turn. Nothing while aiming, off balance or far off; little while the
   * face is set on something (face.look). amount: 0 turns it off, 1 as a person does it, more to make it plainer; reset() stills it (a new round).
   */
  readonly lead?: { amount: number; reset(): void } | null;
  /**
   * A walk of one's own (gs.models.human people; on by itself): from the body (an older person takes shorter, quicker steps, swings the arms
   * less, leans and stands wider; a heavy one walks wider and rolls more; a muscled one carries the arms out) and the seed (how much the arms
   * swing, one more than the other, the hips, how upright, a habit of the head), the same on every phone; a twin() walks a little differently.
   * No two strides alike (their time, the arms' swing, the feet's width and the lean wander from stride to stride, 1/f), each footfall felt
   * (the hips give, the rib cage dips, the elbows bounce), and slopes read from how the body rises as it goes (uphill it leans in and takes
   * shorter steps, downhill leans back with the knees bent; with rig.plant the feet lie along the slope). mood: 'brisk' | 'tired' | 'wary' |
   * 'proud' | 'sad' | 'limp' (side: the leg that hurts, 'L' or 'R'), or { tired: .5, limp: 1 }, eased in over a second; null for none. A mood
   * changes how a person walks at the speed you give: slow a tired or hurt person yourself. amount: 0 the walk as drawn, 1 a person's own.
   */
  manner?: { mood: string | Record<string, number> | null; side: 'L' | 'R'; amount: number; readonly pace: number; readonly limp: number; reset(): void;
    /** The person's temper (each 0..1, .5 the middle; from the seed): how big, quick and steady they move, fidget and breathe. Set some of it to change them; the rest is kept. */
    temper: Partial<Record<'outgoing' | 'nervy' | 'tidy' | 'warm' | 'curious', number>>;
    /** Laban's Efforts from the temper, each -1..1: space (direct +), weight (strong +), time (sudden +), flow (bound +). */
    readonly effort: { space: number; weight: number; time: number; flow: number } } | null;
  /**
   * Momentum between moves (gs.models.human people; on by itself): a new move begins at once and takes up what the body was doing. How far each joint was
   * from where the new move has it, and how fast it was turning, die away smoothly in about the fade asked for, so a limb in mid swing swings on a
   * little, the hips come down with weight, and nobody is half in one pose and half in another. play(name, { fade: 0 }) is still a cut. false: moves
   * cross-fade, as on other rigs.
   */
  momentum?: boolean;
  /**
   * Follow-through (gs.models.human people; on by itself): what the body carries goes on a moment and settles when the game starts it, stops it, turns
   * it or drops it. The arms swing on, the head nods, the rib cage and the head come round after the hips, the shoulders give on a landing, and a pack
   * or what hangs from the belt swings and bounces. Nothing is added to a steady walk or to a body moved at a stroke. amount: 0 turns it off, 2 doubles
   * it; reset() stills everything (a new round).
   */
  readonly follow?: { amount: number; clothAtDistance: boolean; reset(): void } | null;
  /**
   * Something that hangs from the body and swings as it moves (a slung rifle, a lantern, a satchel): thing is an Object3D on one of the joints, as it
   * hangs at rest. pivot: the point it hangs from, in its parent's space (default: its own place); swing: radians for each metre a second a second its
   * pivot is pushed (.03 a bag on a strap, .008 a pack); bounce: metres up and down (.0016 a pack); stiff, damp: its spring (120, 10); most: the
   * furthest it swings (radians); away: the way out from the body where it hangs, in its parent's space (on the back: [0, 0, -1]), so it never swings
   * into the body. apply: false leaves the thing alone, for one you place yourself each frame: add the returned x and z (radians about the pivot,
   * forward-and-back and side to side) and y (metres) to it. Close up only. A person's own pack, bag, canteen and holster are hung already, and so are their long hair (two links a side and
   * behind), a jacket's or a loose top's hem (each front and the back) and a hoodie's hood and drawstrings.
   */
  hang(thing: Loose, o?: { pivot?: [number, number, number]; swing?: number; bounce?: number; stiff?: number; damp?: number; most?: number; away?: [number, number, number]; apply?: boolean; /** 0..1: keeps hanging toward the ground by that much as its parent tips (hair on a nodding head). */ down?: number; /** From the pivot to the middle of what hangs, in its parent's space: the push is that point's, so it also swings as its parent turns (a jacket's back in a spin, hair as the head turns). */ arm?: [number, number, number] }): { readonly x: number; readonly z: number; readonly y: number };
}
export interface PosesPart {
  POSES: Record<string, Loose>;
  /** Gestures every rig has, played once from standing at ease: rig.play('nod'): nod, shake, bow, shrug, point, cheer, laugh, think, beckon. */
  GESTURES: Record<'nod' | 'shake' | 'bow' | 'shrug' | 'point' | 'cheer' | 'laugh' | 'think' | 'beckon', Loose>;
  /** A joint in between (a person's shoulders, elbows, hips and knees: bones.elbowL...): a bone that takes half of another joint's turn by itself whenever the skeleton is worked out, for the skin round the joint to go with, so a bent limb keeps its girth. Kit use: gs.models.human() makes them; nothing poses them. of: the joint it follows; home: its place; out: where the outside of the bend is (metres), or null. */
  Between: new () => Loose & { of: Loose | null; home: Loose | null; out: [number, number, number] | null };
  /** A muscle that bulges (a person's biceps: bones.bicepL...): a bone that moves out from its place as another joint bends (of), by out (metres) at a right angle's bend times size, for the skin over it to swell. Kit use: gs.models.human() makes them; nothing poses them. */
  Bulge: new () => Loose & { of: Loose | null; home: Loose | null; out: [number, number, number] | null; size: number };
  /** Lifelike idle, walk, jog, run, sprint and sneak for a figure with feet and hands (heel strike, push off the toes, planted feet that don't slide): new Rig(parts, { poses: LIFELIKE, weight: 1 }). gs.models.human people move with it. */
  LIFELIKE: Record<string, Loose>;
  /** A pose that moves through key poses on curves that never overshoot, for rig.add(): keys([[0, { spine: [.2, 0, 0] }], [.4, { armL: [-1, 0, 0], drop: .1, shift: [0, 0, .2] }], [1, {}]]). A key names only what changes. loop: the end joins the start. */
  keys(list: [number, Record<string, number[] | number>][], o?: { loop?: boolean }): (phase: number) => { j: Record<string, number[]>; drop: number; shift?: number[] };
  /** A pose function mirrored, left for right: rig.add('waveL', mirror(rig.poses.wave.cycle)). */
  mirror(fn: (phase: number) => Loose): (phase: number) => Loose;
  /** parts: the joints (hips, spine, head, arms, legs; hands and feet too if the figure has them). weight: lean and bank (0 none, 1 a person); size: the figure's scale (for moves in metres); joints: the names of the joints, for a body that isn't a person's. body: the object the game moves (steps that are really taken, follow-through); momentum, follow, lead: see RigT (gs.models.human asks for all of them; lead comes with follow unless false). */
  Rig: new (parts: Loose, o?: { fade?: number; height?: number; poses?: Record<string, Loose>; weight?: number; size?: number; full?: boolean; joints?: string[]; body?: Loose; momentum?: boolean; follow?: boolean; lead?: boolean }) => RigT;
  /** A skinned person: one smooth mesh over the figure's bones, with a Rig and a Face. */
  person(o?: { body?: string; skin?: string; legs?: string; shoes?: string; hair?: string | null; eyes?: string; lips?: string; sleeves?: 'long' | 'short'; girth?: number; mat?: (colour: string) => Loose; scale?: number; shadows?: boolean }): Loose & { rig: RigT; face: FaceT; mesh: Loose; bones: Record<string, Loose> };
  Face: CharactersPart['Face']; shapes: CharactersPart['shapes']; visemes: CharactersPart['visemes']; FACE_SHAPES: string[];
  figure(o?: { body?: string; skin?: string; legs?: string; shoes?: string; hair?: string; mat?: (colour: string) => Loose; scale?: number; shadows?: boolean }): Loose;
  /**
   * Motion matching: starts, stops and turns that look captured, from moves made in code. A library of the lifelike walks, jogs
   * and runs played along starts, stops, turns of 45 to 180 degrees, circles and changes of speed (each frame posed knowing the
   * course ahead, its steps really taken) is searched ten times a second for the frame that best fits where the stick says to
   * go over the next 0.7 s, how fast they go now and where their feet are and in their stride; a jump is carried over and dies
   * away (nothing pops). A rig with steps of its own (gs.models.human) takes them over it; any other has its feet locked where
   * they are put down. Make it in make() (the library takes about half a second, once):
   *   const mm = new gs.poses.MotionMatch(person.rig);
   *   const m = mm.step(dt, { x: stickX * 5, z: stickY * 5 });   // the velocity wanted, m/s
   *   person.position.set(m.x, 0, m.z); person.rotation.y = m.yaw; person.rig.update(dt, { speed: m.speed });
   * o: half (the velocity spring's half-life, .22 s), faceHalf (.14), every (seconds between searches, .1), blend (half-life of
   * a jump dying away, .1), at { x, z, yaw } (where they stand), keep (.8: how much better a jump must be than playing on),
   * make / key (a figure to make the library with, and the name it is kept under: people of another build).
   */
  MotionMatch: new (rig: RigT, o?: { half?: number; faceHalf?: number; every?: number; blend?: number; at?: { x: number; z: number; yaw?: number } | null; keep?: number; keepBy?: number; make?: (() => Loose) | null; key?: string; library?: MotionLibraryT | null }) => MotionMatchT;
  /** The library MotionMatch searches (made once a key: frames, how long it took, its courses' names). */
  motionLibrary(o?: { half?: number; faceHalf?: number; make?: (() => Loose) | null; key?: string }): MotionLibraryT;
  /** The controller's two springs, for a game moving someone else the same way: velocity moves s { x, z, vx, vz, ax, az } towards the speed (gx, gz) with half-life half; heading moves s { yaw, w } towards goal, the short way round. Both return s. */
  motionSpring: {
    velocity(s: { x: number; z: number; vx: number; vz: number; ax: number; az: number }, gx: number, gz: number, half: number, dt: number): { x: number; z: number; vx: number; vz: number; ax: number; az: number };
    heading(s: { yaw: number; w: number }, goal: number, half: number, dt: number): { yaw: number; w: number };
  };
}
export interface MotionLibraryT { readonly frames: number; readonly ms: number; readonly courses: string[]; readonly joints: string[]; readonly feet: Uint8Array; readonly poses: Float32Array; readonly drawn: Float32Array }
export interface MotionMatchT {
  /** One frame: want, the velocity wanted (m/s, world x and z); face: a heading to face (radians, as rotation.y; default the way they go). Where the person is now, the way they face, and how fast they go. */
  step(dt: number, want?: { x: number; z: number }, face?: number | null): { x: number; z: number; yaw: number; speed: number; vx: number; vz: number };
  /** Puts them somewhere at once, standing still. */
  place(x: number, z: number, yaw?: number): MotionMatchT;
  /** Hands the rig back to its own moves (its sway and steps): play() another move after. */
  stop(): MotionMatchT;
  readonly state: { x: number; z: number; yaw: number; speed: number };
  /** The library course the frame playing comes from (for a test or a look). */
  readonly course: string;
  readonly lib: MotionLibraryT;
  /** Searches made, frames jumped to, and the time spent searching (ms in all). */
  readonly searches: number; readonly jumps: number; readonly ms: number;
}
export interface DestructionPart {
  shatter(mesh: Loose, o?: { pieces?: number; at?: P3; flat?: boolean; inside?: Loose; /** Left out: the World3D the game made; false: none. */ world?: Loose | false; push?: number; seed?: number; density?: number; radius?: number }): Loose[];
  /** world: a World3D: both halves become bodies going on as the mesh did (its own body there is given up); apart: m/s they part along the cut. */
  slice(mesh: Loose, point: P3, normal: P3, o?: { inside?: Loose; /** Left out: the World3D the game made; false: none. */ world?: Loose | false; apart?: number; density?: number }): Loose[];
  Rubble: new (scene?: Loose, o?: { max?: number; life?: number; shrink?: number }) => { add(pieces: Loose | Loose[]): Loose; update(dt: number): Loose; clear(): Loose; readonly count: number };
  /**
   * A building that comes apart (Next Gen). It is made of pieces, and each knows what holds it up: shoot one away or set off a
   * blast and whatever no longer reaches the ground through the pieces left comes down a moment later. Make it once in make()
   * (scene: a view's scene or any group; null: not drawn), `reset()` it each round, `update(dt)` after the physics step, and
   * read `broke` for your dust, sound and shake.
   */
  Structure: new (scene?: Loose | null, o?: StructureOptions) => StructureT;
}
export interface BuildingOptions {
  style?: 'brick' | 'plaster' | 'concrete' | 'stone' | 'timber' | 'cottage' | 'timberframe' | 'keep' | Record<string, Loose>; w?: number; d?: number; floors?: number; roof?: 'flat' | 'gable' | 'thatch' | 'battlement'; floor?: number; bay?: number; win?: [number, number]; lit?: number; colour?: string; color?: string; door?: boolean; logs?: boolean; seed?: number; wear?: false | Record<string, Loose>;
  /** three.js materials of your own in place of the style's recipes: any of wall, trim, frame, roof, door, glass, lit, floor. */
  materials?: { wall?: Loose; trim?: Loose; frame?: Loose; roof?: Loose; door?: Loose; beam?: Loose; glass?: Loose; lit?: Loose; floor?: Loose };
}
export interface StructureOptions {
  /** What gs.models.building() takes (style, w, d, floors, roof, seed, materials...): the building, cut into pieces. */
  building?: BuildingOptions;
  /** Or your own boxes (a bridge, a tower, a wall): size [w, h, d] and at [x, y, z] (the box's centre, from the structure's foot). */
  pieces?: StructurePiece[];
  /** With pieces: a three.js material, or a gs.models.material recipe as [name, options], for each material name used. */
  materials?: Record<string, Loose>;
  /** With pieces: how many pieces can hang out sideways from what holds them (1: masonry; 2: timber, steel, concrete). */
  span?: number;
  /** Where its foot is ([x, y, z] or { x, y, z }) and its turn about y (radians). A building's door faces +z before the turn. */
  at?: number[] | XYZ; turn?: number;
  /** A gs.physics3d World3D: the walls are solid in it (movers, rays, sound that knows the level), and what falls tumbles and piles up as real bodies. Left out: the one the game made (reset() finds a new round's). false, or none made: it keeps a small physics world of its own (its walls, the ground under it, what has fallen), stepped by update() only while something is falling. */
  world?: Loose | null | false;
  /** false: it keeps to itself (it finds nothing else the game made, and is not found). */ link?: boolean;
  /** The height rubble lands at, (x, z) => y. Default: flat at its foot. */
  ground?: ((x: number, z: number) => number) | null;
  /** How much small rubble is kept for each material (240; the oldest goes first). */
  bits?: number;
  /** How many fallen pieces stay as bodies (40); the oldest break up. */
  keep?: number;
  /** How hard falling pieces hit what they land on (1; 0: they break nothing). */
  crush?: number;
  gravity?: number; seed?: number;
  /** With pieces: wear options for gs.models.wear, or false for none. */
  wear?: false | Record<string, Loose>;
}
export interface StructurePiece {
  size: [number, number, number]; at: [number, number, number];
  /** A material name ('brick' by default: a gs.models.material recipe, or a name in `materials`) or a three.js material. */
  material?: string | Loose;
  /** What it is made of, for its weight, strength and rubble, when the material's name does not say: 'brick', 'stone', 'concrete', 'planks', 'wood', 'metal', 'glass'... */
  stuff?: string;
  /** How hard it is to break (1.5 brick, 2 stone, 2.5 concrete, .8 wood, .1 glass). */
  strength?: number;
  /** true: it never moves or breaks, and holds the rest up as the ground does (a cliff the bridge is built into). */
  fixed?: boolean;
  kind?: string;
}
/** Something that happened to a piece this frame, in world units: it broke up where it stood, it began to fall, or a fallen one landed (crumbled: it broke up there). size: metres across; mass: tonnes; speed: metres a second. */
export interface StructureEvent { how: 'broke' | 'fell' | 'landed'; kind: 'wall' | 'window' | 'door' | 'roof' | 'floor' | string; x: number; y: number; z: number; size: number; mass: number; speed: number; crumbled?: boolean }
export interface StructureT {
  /** What happened this frame (after update): feed your dust, sound and shake from it. */
  broke: StructureEvent[];
  /** How much of it still stands, by weight: 1 whole, 0 flat. */
  readonly standing: number;
  /** Pieces about to fall or in the air; busy: true while anything is still coming down (pieces or rubble). */
  readonly falling: number; readonly busy: boolean;
  /** How many pieces it is made of, and how many still stand. */
  readonly pieces: number; readonly left: number;
  /** The standing building (a Group in the scene) and what has come off it. */
  group: Loose; debris: Loose;
  /** A hit at a world point (a bullet, a wrecking ball): pieces within radius (.4) are hurt by power (1 breaks a timber wall, 1.5 brick, 2 stone, 2.5 concrete; .1 a window; hurt adds up), and one that breaks goes to rubble along dir at push metres a second. Returns how many broke. */
  hit(point: number[] | XYZ, o?: { radius?: number; power?: number; dir?: number[] | XYZ | null; push?: number }): number;
  /** An explosion at a world point: every piece within radius (3) is hurt (power at the centre, 4, none at the edge), the nearest go to rubble, the rest of the broken ones are thrown whole at up to push metres a second (8); what they held up follows. Returns how many broke. */
  blast(point: number[] | XYZ, radius?: number, o?: { power?: number; push?: number }): number;
  /** The first standing piece along a ray (for shots without a physics world), or null. */
  ray(from: number[] | XYZ, dir: number[] | XYZ, max?: number): { point: Loose; normal: Loose; distance: number; kind: string; piece: number } | null;
  /** Each frame, after the physics step. */
  update(dt: number): StructureT;
  /** Whole again, for a new round. { world }: the round's new physics world (or call it after `world.clear()`). */
  reset(o?: { world?: Loose | null }): StructureT;
  /** Out of the scene and the physics world. */
  remove(): void;
}
/** One of a gs.props.Crowd: change these as your game likes, then call crowd.update(dt). */
/**
 * Colours over a gs.models.human's clothes and hair: [top, legs, jacket, feet, hair], each a hex colour or null (as the figure has it); the hair also
 * 'darker' | 'lighter' | 'grey' (from its own). Each point of a garment keeps its shade (creases, wear, the light it was sculpted in) in the new colour.
 */
export type CrowdWear = [top?: string | null, legs?: string | null, jacket?: string | null, feet?: string | null, hair?: string | null];
export interface CrowdMember {
  x: number; y: number; z: number;
  /** Which way it faces, radians, as rotation.y (0 faces +z). */
  turn: number;
  /** Which of the crowd's figures it is a copy of (0, 1...). */
  readonly kind: number;
  /** The pose it plays, one of the crowd's `moves`. A new one blends in over a quarter of a second; a walk or run steps on by the ground the member covers, the rest by the clock. */
  move: string;
  size: number;
  /** A colour its own colours are multiplied by (a THREE.Color: member.tint.set('#c9d8ff')). */
  tint: Loose;
  /** Other colours for its clothes and hair (set a new array to change them: it is worked out again when the array is another one). */
  wear: CrowdWear | null;
  /** true: not drawn (and not hit by ray()). */
  hide: boolean;
  /** Where in its move it is, 0..1. */
  phase: number;
  /** true once a move that plays once has ended. */
  readonly done: boolean;
  /** Yours: whatever you gave add(). */
  data?: Loose;
}
/**
 * Hundreds of animated people or animals in a few draws (Next Gen). Each kind's moves are written into a texture once and
 * the graphics chip bends every member into its pose, so nobody has a skeleton to work out in JavaScript.
 */
export interface CrowdT {
  /** The members, in the order they were added. */
  readonly list: CrowdMember[];
  /** false: nobody is drawn (their moves still step on). */
  visible: boolean;
  /** 0, 1 or 2: every member at that one of its figure's own levels of detail. null (the default): by its size on screen. */
  lod: number | null;
  /** Coarsest own level allowed when picking by size on screen (0: all levels; 1: skip level 0). */
  minLod: number;
  /** Metres past which nobody is drawn. */
  far: number;
  /** What the last update() drew: members, how many were sent to be drawn, how many at each level of detail (finest first), draws and triangles a frame. */
  readonly info: { members: number; drawn: number; levels: number[]; draws: number; triangles: number };
  /** Adds a member. move: one of the crowd's moves (the first by default); phase: where in it to start (by default each starts somewhere else, so the crowd is out of step); tint: a colour its own are multiplied by; wear: other colours for its clothes and hair where its figure is a gs.models.human (CrowdWear: gs.models.human.streetWear(folk, seed) draws a set); data: yours. */
  add(o?: { x?: number; y?: number; z?: number; turn?: number; kind?: number; move?: string; size?: number; tint?: string | number; wear?: CrowdWear | null; phase?: number; data?: Loose }): CrowdMember;
  remove(member: CrowdMember): CrowdT;
  /** Takes everyone out (call in reset()). */
  clear(): CrowdT;
  /** The members within r metres of (x, z). */
  near(x: number, z: number, r: number, out?: CrowdMember[]): CrowdMember[];
  /** The first member a ray meets (a shot, a tap through the camera). dir has length 1. Each member counts as an upright rounded post as tall as it stands. height: 0 at its feet .. 1 at the top of its head. */
  ray(origin: XYZ, dir: XYZ, far?: number): { member: CrowdMember; distance: number; height: number } | null;
  /** Each frame, after the members and the camera have moved. */
  update(dt?: number): CrowdT;
  /** Out of the scene, and what it made freed. */
  dispose(): void;
}
export interface PropsPart {
  /**
   * A crowd in a Next Gen view. of: the figures its members are copies of, one a kind (each a gs.models.human(), gs.poses.person() or
   * gs.models.creature() made for the crowd: don't put it in the scene); moves: the poses of their rigs the members will use
   * (['idle', 'walk', 'run'] by default; add your own to a figure's rig with rig.add() first); far: metres past which nobody is drawn (160);
   * shadows: whether they cast them (true); reach: how many metres out of view a member is still drawn, for its shadow (5).
   * Make it in make(), clear() and add() in reset(), update(dt) each frame. Not in a crowd: faces, hair in strands and fur, hands onto things.
   */
  Crowd: new (view: Loose, o: { of: Loose[]; moves?: string[]; far?: number; shadows?: boolean; reach?: number }) => CrowdT;
  /** A simpler copy of a geometry with about keep (0..1) of its points; one with a part for each material keeps them (each simplified on its own). */
  simplify(geometry: Loose, keep?: number): Loose;
  /** A thing of several meshes (a gs.models thing) as one geometry with a part for each material and its list of materials: { geometry, material } (one, or an array the parts pick from). Hidden and skinned meshes are left out. */
  merge(thing: Loose): { geometry: Loose; material: Loose };
  /** A finished InstancedMesh of still things, swapped in place for one that skips the copies off screen (same look). Returns the new mesh. */
  perCopy(instancedMesh: Loose, o?: { renderer?: Loose }): Loose;
  /** Frees the perCopy() / Props meshes under root once it's thrown away (a rebuilt level). */
  freeCopies(root: Loose): void;
  Props: new (scene: Loose, o?: { renderer?: Loose; shadows?: boolean }) => {
    /** A kind of prop. lod: distances where simpler shapes made for you take over, [[distance, geometry, material?], ...] for your own, 'auto' (levels made in the background, each copy drawn at the simplest one whose change can't be seen: the Next Gen, AR and Board views do this by themselves for a big enough kind with no lod) or false (every copy whole). */
    kind(name: string, geometry: Loose, material: Loose, o?: { lod?: (number | [number, Loose] | [number, Loose, Loose])[] | 'auto' | false; keep?: number[]; shadows?: boolean; shadowFar?: number; capacity?: number }): Loose;
    /** A kind made from a thing of several meshes (a gs.models.generate sword, a car, a crate): merged into one shape with a part for each material, then as kind() (one draw a material for every copy). */
    kind(name: string, thing: Loose, o?: { lod?: (number | [number, Loose] | [number, Loose, Loose])[] | 'auto' | false; keep?: number[]; shadows?: boolean; shadowFar?: number; capacity?: number }): Loose;
    mesh(name: string): Loose; add(name: string, x: number, y: number, z: number, o?: { rot?: number | P3; scale?: number | P3; color?: string }): number;
    move(name: string, id: number, x: number, y: number, z: number): Loose; remove(name: string, id: number): Loose; hide(name: string, id: number, hidden?: boolean): Loose;
    scatter(name: string, count: number, area: { x0: number; z0: number; x1: number; z1: number } | ((rnd: () => number) => { x: number; z: number }), o?: { gap?: number; seed?: number; y?: (x: number, z: number) => number; keepOut?: (x: number, z: number) => boolean; scale?: [number, number]; spin?: boolean }): number[];
    done(o?: { margin?: number }): Loose; near(name: string, p: P3, r: number): { id: number; x: number; y: number; z: number; d: number }[]; count(name?: string): number; clear(): Loose;
    /**
     * Makes a kind's copies solid in a World3D: shape 'box' (bounds), 'trunk' (an upright pole r thick: trees, posts), 'ball', 'hull'. Still copies
     * are one fixed body (a ray's hit.part is { props, kind, id }); loose: true makes each a body of its own that falls and is knocked over,
     * drawn where its body is. Returns the body, or a Map of id to body.
     */
    solid(world: Loose, name: string, o?: { shape?: 'box' | 'trunk' | 'ball' | 'hull'; r?: number | null; loose?: boolean; density?: number; tag?: string; sound?: string; friction?: number; bounce?: number; /** Still copies: something moving at least this fast (m/s) knocks one over (it falls as a body of its own; what hit it carries on, a little slower). */ knock?: number }): Loose;
    /** Knocks a still copy over now (solid() with knock does it by itself): by, what hit it, gets most of its speed (was: how it moved before). Returns the copy's body. */
    knock(name: string, id: number, by?: Loose, was?: Loose): Loose;
    /** Stands the copies that were knocked over back up, solid again (one kind, or all). */
    mend(name?: string | null): Loose;
    unsolid(name: string): Loose;
  };
  Areas: new (o?: { depth?: number }) => { current: string | null; add(name: string, object: Loose, box?: Loose): Loose; link(a: string, b: string): Loose; at(p: P3): string | null; update(p: P3): Loose; readonly shown: string[] };
  Chunks: new (scene: Loose, o: { size?: number; radius?: number; make: (cx: number, cz: number) => Loose; drop?: (o: Loose, cx: number, cz: number) => void; perFrame?: number }) => { update(p: P3): Loose; ready(p: P3): boolean; clear(): Loose; readonly count: number };
}

export interface LandPart {
  object: Loose; mesh: Loose; /** A gs.outdoors Wind: the grass sways with it. */ wind?: WindPart | null; size: number; segments: number; low: number; high: number;
  height(x: number, z: number): number; normal(x: number, z: number): P3; slope(x: number, z: number): number; inside(x: number, z: number): boolean;
  flatten(x: number, z: number, r: number, h?: number, soft?: number): LandPart; paint(stops: [number, string][]): LandPart; masks(fn: (x: number, z: number, y: number, slope: number) => number[]): LandPart; solid(world: Loose, o?: Loose): Loose;
  grass(o?: { count?: number; colour?: string; /** [from, to]: tufts get a colour between the two. */ tint?: string[]; width?: number; height?: number; blades?: number; above?: number; below?: number; steep?: number; far?: number; seed?: number; wind?: number }): Loose;
  /**
   * Thick grass round the camera: a square of tufts that travels with it over the land (each tuft stays where it grows), bending with land.wind.
   * reach: metres to the square's edge; gap: metres between tufts; bends: 1..3 pieces a blade; stalks: seed stalks a tuft; where(x, z) => 0..1 how
   * thickly it grows; tall(x, z) => 0..1 how high. Call again for another ring (fine close by, coarse further out); false takes them all away.
   * Needs update(dt, camera) each frame: after a camera cut the square fills in over a few frames, nearest first (budget: milliseconds a frame); update(0, camera) plants it all at once.
   */
  meadow(o?: false | { reach?: number; gap?: number; height?: number; width?: number; blades?: number; bends?: number; stalks?: number; spread?: number; colours?: string[]; where?: ((x: number, z: number) => number) | null; tall?: ((x: number, z: number) => number) | null; steep?: number; seed?: number; budget?: number }): Loose;
  /** The meadow rings on this land (each an instanced mesh). */
  meadows: Loose[];
  scatter(props: Loose, name: string, count: number, o?: { above?: number; below?: number; steep?: number; keepOut?: (x: number, z: number) => boolean; inset?: number; [k: string]: Loose }): number[];
  /**
   * Rock on the land: cliffs with ledges and overhangs where it is steep, caves cut through it, and rock of your own shape (arches, blocks) melted into it.
   * A height map has one height for each spot; this is real rock that folds over itself. Call it once the land has its shape and colours (after flatten()
   * and paint()), before meadow(), scatter() and solid(), in make(). Afterwards height() is the top of whatever is highest and floor() what a thing stands on.
   * Returns the group of rock meshes (on the land already); rocks(false) takes it away. docs/maker-kit.md "Cliffs, caves and overhangs".
   */
  rocks(o?: false | LandRocks): Loose;
  /** What land.rocks() made: its group and material (one stock material for all the rock: give it a look with gs.outdoors.looks.rock), how many triangles in how many pieces, and how long the number work took. null with no rock. */
  rock: { group: Loose; material: Loose; tris: number; pieces: number; ms: number; holes: Uint32Array; [k: string]: Loose } | null;
  /** What a thing at height y stands on at x, z: the highest ground or rock at or under y + reach (.6): a cave's floor, a ledge, the ground under an overhang. Feed it the thing's own last height each frame. Without rocks: height(x, z). */
  floor(x: number, y: number, z: number, reach?: number): number;
  /** The underside of what is over a point (Infinity: open sky). */
  roof(x: number, y: number, z: number): number;
  /** Does rock show at x, z, or has a cave taken the ground away there? (Grass and scattered things keep off it; marks are not taken there.) */
  rocky(x: number, z: number): boolean;
  /** How much daylight reaches a point: 1 in the open, .7 under an overhang, down to .1 deep in a cave (dim your fill light by it). */
  sky(x: number, y: number, z: number): number;
  /** Metres from `from` along the unit direction `dir` to the ground or the rock: { distance }, or null within max (100). So a Land can be the `level` of a gs.sound Ears or a gs.sky Weather. */
  ray(from: P3, dir: P3, max?: number): { distance: number } | null;
  /** The height map's own height at x, z, whatever rock stands there. */
  height0(x: number, z: number): number;
  /**
   * Real bumps near the camera (true by default): drawn with gs.outdoors.looks.ground in a Next Gen view, the ground's own lumps, stones, furrows,
   * ruts and puddle hollows are real shape out to 10-24 m by quality (none on low; gs.hd.HD.groundRelief = false turns them off everywhere).
   * They only go down, so nothing on the ground is buried, and height(), raycasts and physics are unchanged. Needs update(dt, camera) each frame.
   */
  bumps: boolean;
  /** The rings of real bumps round the camera while they are shown (null otherwise): their plan (levels, triangles) and group. */
  relief: { level: number; plan: { levels: number; tris: number; fadeOut: number; [k: string]: Loose }; group: Loose; [k: string]: Loose } | null;
  update(dt: number, camera?: Loose): LandPart; dispose(): void;
}
/** What land.rocks() is asked for. */
export interface LandRocks {
  /**
   * Cliffs where the land is steep (true by default; false: none). steep: how steep the land must be, as land.slope() (.42); depth: how far the rock stands
   * out, x (1); beds: metres thick the layers of stone (1.8); ledge: metres a hard bed stands out past a soft one (1.1); lip: metres a bed leans out towards
   * its top, which is what overhangs (.7); rough (.45); cracks: the joints that run down the face (.5); area: [x0, z0, x1, z1] only here.
   */
  cliffs?: boolean | { steep?: number; depth?: number; beds?: number; ledge?: number; lip?: number; rough?: number; cracks?: number; area?: [number, number, number, number] };
  /** Tunnels: each along a path of [x, y, z, radius?] points (radius 2.5 m, rough .35). Open wherever the path comes out of the ground: the land's own squares are left out there. */
  caves?: { path: number[][]; radius?: number; rough?: number }[];
  /**
   * Rock of your own shape melted into the land: a box [wide, high, deep], a ball (radius), an arch [span, rise, thick, deep] or a tube along a path, at
   * [x, y, z] (its middle; an arch's feet), turned by `turn` radians. blend: metres over which it melts into what it touches (.6); rough (.3).
   * cut: true takes the shape out instead: a hollow, a notch, a pit.
   */
  shapes?: { box?: [number, number, number]; ball?: number; arch?: [number, number, number, number]; path?: number[][]; radius?: number; at?: [number, number, number]; turn?: number; round?: number; rough?: number; blend?: number; cut?: boolean }[];
  /** Metres a cell of the rock (.4: halve it and there are four times the triangles and the work; .6 to .8 for slower phones or far rock). */ cell?: number;
  seed?: number;
  /** rock and dark: the stone's two tints (beds differ between them); top: flat tops and where rock meets the ground (default: the land's own colour there); floor: a cave's. */
  colours?: { rock?: string; dark?: string; top?: string; floor?: string };
  /** Your own material for the rock instead of the plain one (the rock has positions, normals and vertex colours: no uvs). */
  material?: Loose;
}
export interface MarksOptions {
  /** The gs.outdoors Land it lies on (its sheets follow the land's own triangles, and its meadows part); or ground: (x, z) => height for ground of your own; neither: flat at y = 0. */
  land?: LandPart | null | false; ground?: ((x: number, z: number) => number) | null;
  /** Left out, the land, the weather and the wind are the ones the game made (a weather made later is found too); false: none. */ link?: boolean;
  /** A gs.sky.Weather made with the level: snow takes prints where it has settled, earth is soft where the rain has wet it, and fresh snow and rain take marks away. */
  weather?: WeatherPart | null | false;
  /** Where the ground is bare earth, and where it is sand: (x, z) => 0..1 (the same functions that paint your ground). */
  mud?: ((x: number, z: number) => number) | null; sand?: ((x: number, z: number) => number) | null;
  /** Where grass grows: (x, z) => 0..1; true (the default): wherever the land's meadows grow; false: nowhere, and no grass field is kept. */
  grass?: boolean | ((x: number, z: number) => number);
  /** Metres from the centre that prints are drawn (10). */ reach?: number;
  /** Metres a texel of the print picture (.025: a boot is eleven long; .04 is a third of the work). */ cell?: number;
  /** How many marks are remembered (4000: the oldest are forgotten). */ keep?: number;
  /** The bottom of a print and the rim round it, to match your ground: { snow: { floor, top }, mud: {...}, sand: {...} } (also edge, rim, rough). */
  colours?: Partial<Record<'snow' | 'mud' | 'sand', { floor?: string; top?: string; edge?: number; rim?: number; rough?: number; [k: string]: Loose }>>;
  /** How much fresh snow fills a print in (of a full cover: .3); seconds of rain that wash one out of mud (90); metres of wind that blow one out of sand (400). */
  fill?: number; wash?: number; blow?: number;
  /** Seconds a mark lasts whatever the weather (0: until it is filled in). */ last?: { snow?: number; mud?: number; sand?: number };
  /** Seconds trodden grass takes to stand again (40). */ mend?: number;
  /** A gs.outdoors Wind (the land's, if it has one), or { speed }. */ wind?: WindPart | { speed: number } | null;
  /** Metres the sheets lie above the ground (.02). */ above?: number;
  /** false draws nothing (the numbers and the grass only). */ sheet?: boolean;
  /** How many texels of prints are made again a frame as marks fill in or come into reach (20000). */ budget?: number;
  /** The grass field: { cells (128 a side), reach (12 metres from the centre), spring (how fast blades stand up again: 7) }. */ parting?: { cells?: number; reach?: number; spring?: number };
}
/** A mark as marks.made reports it this frame (for a sound, a puff of snow): where, in what, how deep (metres), who made it, and whether it is a wheel rolling. */
export interface MarkMade { x: number; z: number; kind: 'snow' | 'mud' | 'sand' | 'grass'; depth: number; by: Loose; rolling?: boolean }
/** What a watched thing leaves: see marks.watch(). */
export interface MarksWatch {
  /** 2, or 4 for an animal. */ feet?: number; /** A print's length and width, metres. */ size?: number; width?: number;
  shape?: 'boot' | 'bare' | 'paw' | 'hoof' | 'shoe' | 'round';
  /** Metres between its left and right prints, from one print to the next, and from front feet to back (four feet). */ gap?: number; pace?: number; long?: number;
  /** How hard it presses (1: a person). */ press?: number; tread?: 'tyre' | 'cleat' | 'rim' | 'smooth';
  /** How far round it the grass parts, metres (0: not at all), and how flat it leaves the grass it wades through (0..1: .6). */ radius?: number; trample?: number;
  /** What marks.trail() and marks.made call it (the thing itself). */ by?: Loose;
  /** Is it on the ground now? (default: within .3 m of it). */ grounded?: () => boolean; height?: number;
}
/** gs.outdoors.Ground: painted ground (yard, asphalt, paving, plaza, grass) with marks on it. */
export interface GroundOptions { /** a stamp's or line's width in metres (a line .12; a lane 3) */ width?: number; /** 'white' | 'yellow' | 'red' | 'blue' | 'black' | 'green' | 'orange' or any colour */ colour?: string; /** a dash's length in metres (0: solid); a hatch's stripe spacing */ dash?: number; /** 0..1: how fresh the paint is (lower is more worn), how strong a stain or lane */ strength?: number; size?: number; angle?: number; track?: number; seed?: number }
export interface GroundPart {
  /** the ground's mesh (in the view's scene): give it to a World3D's ground() to stand on it */
  mesh: Loose;
  kind: string;
  /** the painter underneath (ground-paint.js): info, levels */
  paint: Loose;
  /** More ground painted the same way: a kerb's top, a pavement (kind: as the constructor's). */
  add(mesh: Loose, kind?: 'yard' | 'asphalt' | 'paving' | 'plaza' | 'grass', o?: { base?: string; order?: number }): Loose;
  /** A mark at x, z: 'oil' (size across), 'skid' (size long, track between the wheels), 'scorch', 'line', 'lane', 'hatch'. Returns it, for unstamp(). */
  stamp(x: number, z: number, kind?: 'oil' | 'skid' | 'scorch' | 'line' | 'lane' | 'hatch', o?: GroundOptions): Loose;
  unstamp(mark: Loose): void;
  /** A painted line from (x0, z0) to (x1, z1), chipped and worn where wheels run. */
  line(x0: number, z0: number, x1: number, z1: number, o?: GroundOptions): Loose;
  /** A lane worn by traffic from (x0, z0) to (x1, z1): polished, darker, rubber in its two wheel tracks; lines in it wear through. */
  lane(x0: number, z0: number, x1: number, z1: number, o?: GroundOptions): Loose;
  /** A hatched box w x d metres centred at x, z: a border and stripes spacing apart. */
  hatch(x: number, z: number, w: number, d: number, o?: GroundOptions & { spacing?: number }): Loose;
  /** A bay w x d metres centred at x, z: lines on three sides (four with open: false). Returns its lines. */
  bay(x: number, z: number, w: number, d: number, o?: GroundOptions & { open?: boolean }): Loose[];
  /** Each frame before the view draws (at: the camera's place; the view's camera by default). */
  update(at?: Loose): GroundPart;
  readonly busy: boolean;
  dispose(): void;
}
export interface MarksPart {
  /** What the ground at x, z is like now. kind null: firm ground that takes no mark. depth: metres a foot sinks in. */
  kindAt(x: number, z: number, out?: Loose): { kind: 'snow' | 'mud' | 'sand' | 'grass' | null; soft: number; depth: number; y: number };
  /** One print. turn: which way the foot points (radians round y, 0 towards +z; or dir: [x, z]); side: 1 a left foot, -1 a right one. Null on firm ground and on grass (which is trodden down instead). */
  step(x: number, z: number, o?: { turn?: number; dir?: [number, number]; size?: number; width?: number; shape?: 'boot' | 'bare' | 'paw' | 'hoof' | 'shoe' | 'round'; side?: number; press?: number; by?: Loose }): Loose | null;
  /** A round dent r metres from its middle to its edge: something fell here, or knelt. */
  press(x: number, z: number, r?: number, o?: { press?: number; by?: Loose }): Loose | null;
  /** A track that joins up: call it each frame with where the wheel (or sled, or dragged thing) is now, under a name of its own. lift(id) when it leaves the ground. */
  roll(id: Loose, x: number, z: number, o?: { width?: number; tread?: 'tyre' | 'cleat' | 'rim' | 'smooth'; press?: number; by?: Loose }): Loose | null;
  lift(id: Loose): void;
  /** Parts the grass within r metres of a point this frame, away from it (vx, vz: the way the thing there is moving). */
  push(x: number, z: number, r?: number, o?: { vx?: number; vz?: number; amount?: number }): void;
  /**
   * From now on this thing leaves marks by itself: a gs.models.human a boot print where each foot really comes down, a gs.models.vehicle a track behind each
   * wheel (a tank its two belts), anything else that moves (an Object3D, or { position }) prints paced out along its way; and the grass parts round it.
   */
  watch<T>(thing: T, o?: MarksWatch): T;
  unwatch(thing: Loose): void;
  /** Each frame, after the things that leave marks have moved. centre: where prints are drawn round (the camera). update(0, centre) makes everything in reach at once, before a cut. */
  update(dt: number, centre?: P3): MarksPart;
  /** The marks made this frame. */
  made: MarkMade[];
  /** How deep the ground is pressed at x, z, in metres (0: not at all, or out of reach of the centre). */
  at(x: number, z: number): number;
  /** The marks within r metres of a point, the newest first (a trail to follow, or to read). by: only this one's; newer: only those made in the last so many seconds; max: how many (24). */
  trail(x: number, z: number, r?: number, o?: { by?: Loose; newer?: number; max?: number }): { x: number; z: number; turn: number; kind: 'snow' | 'mud' | 'sand'; age: number; by: Loose; depth: number }[];
  /** How many marks are remembered, and how many tiles of them are being drawn. */
  readonly count: number; readonly drawn: number;
  /** The grass field (null with grass: false): at(x, z) => { x, z (which way it leans, 0..1 long), flat (0..1 trodden) }, busy. */
  grass: { at(x: number, z: number, out?: Loose): { x: number; z: number; flat: number }; readonly busy: boolean; texture: Loose; where: Loose; [k: string]: Loose } | null;
  /** Metres a tile of prints is across, and a texel of it. */
  size: number; cell: number;
  /** Takes every mark away and stands the grass up (in reset()); what is watched stays watched. */
  clear(): MarksPart;
  dispose(): void;
}
/** Something that landed in gs.outdoors.Water since the last update (water.splashes): where, how big across (metres) and how fast it hit (metres a second). */
export interface WaterSplash { x: number; y: number; z: number; size: number; speed: number }
/** What water.watch() returns: remove() stops the watching. wet: it is in the surface now. */
export interface WaterWatch { thing: Loose; radius: number; readonly wet: boolean; remove(): void }
export interface WaterOptions {
  level?: number; waves?: number | { height: number; length: number; dir?: number; speed?: number }[]; size?: number; segments?: number; colour?: string; opacity?: number; material?: Loose; seed?: number;
  /** Water you can disturb: true (or how many cells across: 128) makes the water within `reach` metres of the centre a ripple field for ring(), splash() and watch(). It is made by itself the first time something disturbs the water; ask for it here so nothing new is built in the middle of a round. */
  ripples?: boolean | number;
  /** Metres from the centre to the edge of the ripple field (24). */
  reach?: number;
  /** The ground under the water, (x, z) => its height (land.height): the shallows are paler and clearer, and foam laps the shore. */
  bed?: ((x: number, z: number) => number) | null;
  /** The shallows' colour (default: a paler, greener `colour`). */
  shallow?: string | null;
  /** Metres of water that hide the bed (2.5). */
  clear?: number;
  /** The foam's colour ('#f2f8fa'); false: no foam. */
  foam?: string | false;
  /** How many drops splashes and rain can throw at once (80). 0: no spray, and no rings from rain. */
  spray?: number;
  /** The view it is drawn in (only needed for a water made outside make() and reset(), so the rest of what the game made finds it). */
  view?: Loose;
  /** false: the game's weather does not rain on it, its blasts and shots do not splash in it and its Foley does not hear it. */
  link?: boolean;
}
export interface SeaOptions {
  /** The calm height (0). */
  level?: number;
  /** The wind, metres a second: it sets the swell (longer and higher the stronger it blows), the fine waves and, from about 5, whitecaps. Left out: what the Wind the game made blows at (else 7). */
  wind?: number;
  /** The way it blows and the waves run, radians (0: +x, PI/2: +z). Left out: the way the game's Wind blows (else 0). */
  dir?: number;
  /** How big the swell is for that wind (1), or your own list of waves as for Water. */
  waves?: number | { height: number; length: number; dir?: number; speed?: number }[];
  /** The near patch that follows the camera: metres across (160) and points a side (96). */
  size?: number; segments?: number;
  /** Metres out the sea reaches round the patch, to the horizon (4000; 0: none). */
  far?: number;
  /** The ground under it, (x, z) => height (land.height): shallows, waves that rise and break at the shore, a swash that runs up the beach and back, and wet sand. */
  bed?: ((x: number, z: number) => number) | null;
  /** How big the breakers are (1; 0: none). */
  shore?: number;
  /** Seconds the sand takes to dry after the waves leave it (40; 0: no wet sand). */
  sand?: number;
  /** Your HDView: on WebGPU the fine waves are an FFT on the graphics chip, and on high and ultra the bottom shows through, bent, with caustics. */
  view?: Loose;
  /** Colours: the deep water, the shallows, the foam. */
  deep?: string; shallow?: string; foam?: string;
  /** Metres of water that hide the bottom (3). */
  clear?: number;
  /** How rough the fine waves are (1) and how sharp the swell's crests (1.2). */
  fine?: number; choppy?: number;
  seed?: number; ripples?: boolean | number; reach?: number; spray?: number;
}
export interface SeaPart extends WaterPart {
  /** The shore's waves, worked out from the wind: their period (seconds), height (H0, metres), the depth they start to feel the bottom at (feel), wind and dir. */
  readonly sea: { wind: number; dir: number; period: number; H0: number; feel: number; on: boolean; [k: string]: Loose };
  /** The swell's waves (length, height, dir) as Water's list. */
  readonly list: { length: number; height: number; dir: number }[];
  /** Water height at x, z now: the swell, the breakers and the swash (the beach under it where it reaches), and the ripples; what a boat floats at. */
  height(x: number, z: number, t?: number): number;
  /** Whether the beach at x, z is under water now (the sea, or the swash running up it). */
  covered(x: number, z: number): boolean;
  /** How wet the sand is at x, z, 0..1: 1 where the waves reach, drying behind them (near the centre). */
  wetAt(x: number, z: number): number;
  /** Each frame: moves the waves on and keeps the patch under centre (the camera, or what is being looked at). */
  update(dt: number, centre?: P3 | null): SeaPart;
}
export interface WaterPart {
  mesh: Loose; level: number; t: number;
  /** Rain falling on it, 0..1 (set it each frame from your weather): the water is duller, rings open where the drops land round the centre, and little drops hop back up. Works on any water, ripples or not. */
  rain: number;
  /** 1 while the camera of the view given to underwater() is below the surface (for your sound: gs.sound.mixer.muffle). */
  readonly under: number;
  /** What landed in the water since the last update: your splash() calls and watched things going in or leaping out. For your sound and score. */
  readonly splashes: WaterSplash[];
  /** True while ripples are moving. Calm water costs nothing more than its waves. */
  readonly busy: boolean;
  /** Water height at x, z now: the waves, and the ripples where there are any. */
  height(x: number, z: number, t?: number): number;
  /** The waves' height over the calm level at x, z (no ripples). */
  swellAt(x: number, z: number, t?: number): number;
  normal(x: number, z: number, t?: number): P3; depth(p: P3): number;
  /** Makes the ripple field now (see the `ripples` option). cells: how fine (128 a side); reach: metres from the centre to its edge; speed: how fast ripples travel (2.6 m/s). */
  ripples(o?: { cells?: number; reach?: number; speed?: number }): WaterPart;
  /** Something small dropped in at x, z: rings spread out. size: metres across it (.4); strength: 1. */
  ring(x: number, z: number, o?: { size?: number; strength?: number }): WaterPart;
  /** Something landed in the water at x, z: spray goes up, rings go out, a patch of foam is left, and it is listed in `splashes` for a frame. size: metres across it (1); speed: how fast it hit, metres a second (4). */
  splash(x: number, z: number, o?: { size?: number; speed?: number }): WaterPart;
  /**
   * Watches something that can be in the water (a mesh, a body, a boat: anything with a position, or x, y, z) and does the rest by itself: a splash when it lands or leaps out,
   * the water it pushes aside, rings and a wake behind it, a trail of foam when it is fast, spray off its bow. radius: half its width in the water (.5); bottom, top: how far
   * below and above its position it reaches (default: the radius each way; a person standing: bottom 0, top 1.8); foam, splash: 0 turns that off, or scales it.
   */
  watch(thing: Loose, o?: { radius?: number; bottom?: number; top?: number; foam?: number; splash?: number }): WaterWatch;
  unwatch(thing: Loose): WaterPart;
  /**
   * The look for a camera that goes under the surface: the view's air becomes murky, tinted water (darker the deeper it is), the surface can be seen from below, and it all
   * goes back to the game's own air on the way up. view: your HDView. colour: the water's colour down there; murk: how thick (.14: about 15 metres of view); dark: how fast it
   * darkens with depth (.06 a metre). Call water.update() after sky.update() and your own view.air().
   */
  underwater(view: Loose, o?: { colour?: string | null; murk?: number; dark?: number }): WaterPart;
  /** Calm again, for a new round: no ripples, foam, spray or rain rings. */
  calm(): WaterPart;
  update(dt: number, centre?: P3 | null): WaterPart; dispose(): void;
}
export interface WindPart {
  x: number; z: number; gust: number; gustSize: number; sway: number; grass: number; readonly speed: number; readonly angle: number;
  uniforms: { lkWind: { value: number }; lkWindDir: { value: Loose } };
  update(dt: number, at?: P3 | null): WindPart; at(x: number, z: number, out?: Loose): { x: number; z: number; speed: number; gust: number };
}
/**
 * What every Cloth piece takes. colour, or colours: stripes (along it, or across: true, from the top down); weight: kilograms a square metre (.15 nylon, .4 canvas);
 * open: how much of the wind reaches it (1; .3 in the lee of a wall; 0 indoors); stiff: 1 (2: a stiffer cloth); carry: how much of the air round what it rides
 * goes along with it (0; worn clothes .5 to .75: a cape at a walk hangs, at a run it flies); arms: which of people's arms it goes round (true; 'upper': the upper
 * arms only; false: none, a skirt, which a hand at the side would only push into the hips).
 */
export interface ClothPieceOptions { colour?: string; colours?: string[]; across?: boolean; weight?: number; open?: number; stiff?: number; carry?: number; arms?: boolean | 'upper' }
export interface ClothPiece {
  readonly kind: 'flag' | 'banner' | 'awning' | 'rope' | 'sheet' | 'skirt' | 'cape'; readonly cols: number; readonly rows: number; open: number; weight: number; carry: number;
  /** Its last column joined to its first all the way down (a skirt). */
  readonly loop: boolean;
  /** The wind on it now: x, y, z and its speed. */
  readonly wind: [number, number, number, number];
  /** The point at column i, row j now: [x, y, z]. */
  at(i: number, j: number): [number, number, number];
  /** Its pins ride a moving thing (an Object3D: a mast, a boat, a person) and keep their place on it; null: they stay where they are. */
  ride(thing: Loose | null): ClothPiece;
  /** Moves its pins by (dx, dy, dz) metres; the cloth follows. */
  move(dx: number, dy: number, dz: number): ClothPiece;
  remove(): void;
}
/** A solid the cloth goes round: set() moves it. r: its radius (rb: at its far end, a rod that narrows). */
export interface ClothSolid { r: number; rb?: number; set(...to: Loose[]): ClothSolid; remove(): void }
/** A person's body as solids (cloth.body): rods on their trunk, thighs, seat, shins and arms that follow their bones each frame. */
export interface ClothBody { readonly on: Loose; readonly solids: ClothSolid[]; remove(): void }
export interface ClothPart {
  readonly mesh: Loose; readonly N: number; readonly fine: number; readonly pieces: ClothPiece[]; solids: ClothSolid[]; readonly bodies: ClothBody[];
  /** The small steps it took last frame: more while limbs swing fast through clothes (a run), up to three times steps. */
  readonly lastSteps: number;
  /** 'gpu' once the graphics chip runs it (WebGPU), else 'cpu'. */
  readonly mode: 'cpu' | 'gpu';
  wind: WindPart | { x?: number; y?: number; z?: number } | null; ground: number | ((x: number, z: number) => number) | null;
  /** A flag: at, the top of its edge on the pole; size [across, down]; dir: the way it flies out at rest (radians about up, 0 = +x); taper: how much narrower its far end (0 to .95; a pennant .9). */
  flag(o?: ClothPieceOptions & { at?: Arr3; size?: [number, number]; dir?: number; taper?: number }): ClothPiece;
  /** A banner pinned all along a rail from `from` to `to`, hanging `drop` metres. */
  banner(o?: ClothPieceOptions & { from?: Arr3; to?: Arr3; drop?: number }): ClothPiece;
  /** An awning over a door or window: at, the middle of where it meets the wall; width; depth out from the wall; fall (its front below the wall's edge); dir (radians about up, 0 = +z); valance (metres hanging from the front). */
  awning(o?: ClothPieceOptions & { at?: Arr3; width?: number; depth?: number; fall?: number; dir?: number; valance?: number }): ClothPiece;
  /** A washing line between two posts that gives under its load: items, how many things hang from it or [{ at: 0..1, size: [w, h], colour }]. Gives [the line, ...the things]. */
  line(o?: ClothPieceOptions & { from?: Arr3; to?: Arr3; sag?: number; items?: number | { at: number; size?: [number, number]; colour?: string }[] }): ClothPiece[];
  /** Curtains on a rail from `from` to `to`, hanging `drop` metres, hooked along the top in pleats: gather (cloth width / rail width, 2), folds (pleats along the rail; one every 12 cm). No wind by default (open: 0). */
  curtain(o?: ClothPieceOptions & { from?: Arr3; to?: Arr3; drop?: number; gather?: number; folds?: number | null }): ClothPiece;
  /** A tablecloth: at, the middle of the table's top; size [width, depth]; overhang (.25); thick (.04); turn (radians about up). The top becomes a solid box (piece.top) and the cloth is let fall for settle seconds (1.5) at once. */
  drape(o?: ClothPieceOptions & { at?: Arr3; size?: [number, number]; overhang?: number; thick?: number; turn?: number; /** seconds it is let fall before the first frame (1.2); after that it rests, at no cost, until something moves it */ settle?: number; /** its points a metre (20) */ fine?: number }): ClothPiece & { top: ClothSolid };
  /** Lets the cloth hang for this many seconds now, before it is drawn, so a scene starts with it at rest. */
  settle(seconds?: number): ClothPart;
  /** A cloth of your own: cols x rows points at place(i, j); pins: the points (j * cols + i) held where they start. */
  sheet(o: ClothPieceOptions & { cols?: number; rows?: number; place: (i: number, j: number) => Arr3; pins?: number[] }): ClothPiece;
  /** A solid ball it drapes over and is pushed aside by: set(x, y, z) moves it. */
  ball(o?: { x?: number; y?: number; z?: number; r?: number }): ClothSolid;
  /** A solid rod with round ends (a leg, a post): set(a, b) moves it; rb: its radius at b, if it narrows. */
  capsule(o?: { a?: Arr3; b?: Arr3; r?: number; rb?: number }): ClothSolid;
  /** A solid box (a wall, a crate, a table): at its middle, size [w, h, d], turn (radians about up) or q (a quaternion); set(at, q) moves it. With a world the still boxes, balls and capsules in it are these by themselves. */
  box(o?: { at?: Arr3; size?: Arr3; turn?: number; q?: { x: number; y: number; z: number; w: number } | null }): ClothSolid;
  /**
   * A skirt (a kilt, a long coat's skirts) worn by on, a gs.models.human: it rides their hips, cut to fit round them, and goes round their legs (body()).
   * length: metres down from the waist (.5); flare: how much wider round the hem than at the waist (.15); waist: its half widths across and front to back
   * ([.2, .16]); at: the waist's height on them (1.02). Goes by their arms unless arms: true.
   */
  skirt(o: ClothPieceOptions & { on: Loose; length?: number; flare?: number; waist?: [number, number]; at?: number }): ClothPiece;
  /** A cape worn by on, a gs.models.human: pinned across the back of their shoulders, hanging length (.95), width across (.46), from at (1.46); goes round their body and arms. */
  cape(o: ClothPieceOptions & { on: Loose; length?: number; width?: number; at?: number }): ClothPiece;
  /** A person's body as rods the cloth goes round (skirt() and cape() add it for whoever wears them): on, a gs.models.human or anything with bones named hips, spine, legL, shinL, footL, armL, foreL, handL... arms: false leaves the arms out. */
  body(on: Loose, o?: { arms?: boolean }): ClothBody;
  /** Takes every piece, solid and body away (reset()). */
  clear(): ClothPart;
  /** Each frame, after the wind and anything its pins ride have moved. */
  update(dt: number): ClothPart;
  dispose(): void;
}
export interface OutdoorsPart {
  /** Terrain (THREE.Terrain): kind 'hills' | 'mountains' | 'rolling' | 'islands' | 'bumps' | 'dunes' | 'cracked' | 'ridges' | 'smooth', or (x, z) => height. */
  Land: new (o?: { kind?: string | ((x: number, z: number) => number); size?: number; segments?: number; low?: number; high?: number; seed?: number; smooth?: number; steps?: number; colours?: [number, string][]; material?: Loose; edge?: number; /** false: it keeps to itself (it finds nothing else the game made, and is not found). */ link?: boolean; /** false: no real bumps on the ground near the camera (see LandPart.bumps). */ bumps?: boolean }) => LandPart;
  /** Waves (a sum of sines) you can read anywhere: height, normal, depth. And water you can disturb: rings, splashes with spray and foam, wakes behind watched things, rain, shallows and shore foam over a `bed`, and the look from under the surface. */
  Water: new (o?: WaterOptions) => WaterPart;
  /**
   * The open sea to the horizon: a swell the wind has made (what height() answers, so boats float on it on both renderers), fine waves (an FFT on the graphics chip on
   * WebGPU), whitecaps in a fresh wind, colour by depth, and with a `bed` waves that rise and break at the shore, a swash up the beach and back, and wet sand that dries.
   * `view.scene.add(sea.mesh)`; `sea.update(dt, view.cam.position)` each frame. Everything Water does too (ripples, watch, splash, rain, underwater).
   */
  Sea: (new (o?: SeaOptions) => SeaPart) & { swell(wind?: number, dir?: number, amount?: number, seed?: number): { dir: number; length: number; height: number; speed: number }[] };
  tree(o?: { kind?: 'pine' | 'round' | 'palm' | 'bush'; trunk?: string; leaves?: string; height?: number; seed?: number }): Loose;
  rock(o?: { size?: number; colour?: string; seed?: number }): Loose;
  /** Outdoor looks for Next Gen worlds, as patches on standard materials. Colours: '#hex' or [r, g, b] linear. Numbers can be shared uniforms ({ value }). */
  looks: {
    /** Painted ground; needs land.masks(). */
    ground(material: Loose, o?: { detail?: Loose; colours?: Partial<Record<'grassA' | 'grassB' | 'dry' | 'dirt' | 'mud' | 'rock' | 'forest' | 'cropA' | 'cropB' | 'plough' | 'hedge', string | number[]>>; fields?: false | { angle?: number; size?: [number, number]; furrows?: number; hedge?: number }; roads?: [number, number, number, number][]; road?: { width?: number; edge?: number; ruts?: number }; bank?: { low?: number; high?: number; shiny?: number; shinier?: number }; wet?: number | { value: number }; scale?: [number, number, number] }): { uniforms: Record<string, { value: Loose }>; wet: number };
    hills(material: Loose, o?: { wood?: string | number[]; scale?: number; woods?: number }): { uniforms: Record<string, { value: Loose }> };
    rock(material: Loose, o?: { detail?: Loose; scale?: number; moss?: string | number[]; mossy?: number }): { uniforms: Record<string, { value: Loose }> };
    leaves(material: Loose, o?: { time?: number | { value: number }; wind?: number | { value: number } | WindPart; sun?: Loose; sway?: number; above?: number; glow?: number; atlas?: [number, number]; /** A gs.outdoors.Marks' grass field: leaves pushed aside by what passes. */ part?: Loose | null; push?: [number, number] }): { uniforms: Record<string, { value: Loose }>; part(field: Loose | null): void };
    /** Long leaves that grow from one point (palm fronds, banana leaves, ferns, reeds, ivy, moss): each bounces, flutters and leans downwind more towards its tip. The mesh gives lkFrond (where its leaf starts, x y z, and 0..1 along) and lkFrondId (which leaf, its length): gs.models' plants do. sway (metres a tip moves per metre of leaf in wind 1: .08), part (a Marks grass field), push ([metres, metres along a leaf that gets all of it]). */
    fronds(material: Loose, o?: { time?: number | { value: number }; wind?: number | { value: number } | WindPart; sun?: Loose; sway?: number; glow?: number; atlas?: [number, number]; part?: Loose | null; push?: [number, number] }): { uniforms: Record<string, { value: Loose }>; part(field: Loose | null): void };
    /** Grass blades for an instanced meadow (land.meadow() uses it): tufts shrink to their roots towards reach[1] metres from the camera and bend with the wind. The mesh needs an instanced vec4 'lkRoot' (each tuft's root) and uv.y from root to tip. */
    meadow(material: Loose, o?: { reach?: [number, number]; time?: number; bend?: number; dir?: Loose; /** A gs.outdoors.Marks' grass field (marks.grass): the blades lean away from what passes and lie flat where trodden. */ part?: Loose | null }): { uniforms: Record<string, { value: Loose }>; /** Gives the blades a Marks' grass field to read (null: none). On WebGPU before they are first drawn. */ part(field: Loose | null): void };
    /** Moving water for a River mesh (its lkFlow / lkDir attributes). */
    flow(material: Loose, o?: { deep?: string | number[]; shallow?: string | number[]; foam?: string | number[]; scale?: number; ripple?: number; froth?: number; time?: number | { value: number } }): { uniforms: Record<string, { value: Loose }> };
    /** Molten lava for a River mesh: glowing cracks, cooling crust. */
    lava(material: Loose, o?: { glow?: string | number[]; crust?: string | number[]; heat?: number; cool?: number; scale?: number; time?: number | { value: number }; length?: number }): { uniforms: Record<string, { value: Loose }> };
  };
  /** Draws a gs.flow river, waterfall or pool: moving water with foam, or lava (kind 'lava'), acid, mud. update(dt) each frame. */
  River: new (stream: Loose, o?: { step?: number; across?: number; lift?: number; look?: Loose; material?: Loose }) => { mesh: Loose; stream: Loose; look: { uniforms: Record<string, { value: Loose }> }; update(dt: number): Loose; dispose(): void };
  /** Draws a gs.flow Flood (and runs it on the graphics chip on WebGPU when given the view). update() each frame after flood.update(dt). */
  FloodWater: new (flood: FloodPart, o?: { view?: Loose; deep?: string; shallow?: string; opacity?: number; rough?: number; full?: number }) => { mesh: Loose; flood: FloodPart; update(): Loose; dispose(): void };
  /**
   * Ground that takes marks: feet leave prints and wheels leave tracks in snow (where a gs.sky.Weather with a level has let it settle), mud (bare earth the
   * rain has wet) and sand, and the land's meadow parts round whatever moves through it and stays trodden where it was walked on. Fresh snow fills prints in,
   * rain washes them out of mud, wind blows them out of sand. Make it in make() (before the meadow is first drawn), marks.watch(thing) what should leave marks,
   * marks.update(dt) each frame after they have moved, marks.clear() in reset(). view: the 3D view (null: the numbers alone). docs/nextgen-3d.md "Ground that takes marks".
   */
  Marks: new (view: Loose | null, o?: MarksOptions) => MarksPart;
  /**
   * A yard, a street or a square to stand on, painted round the camera with nothing repeating: kind 'yard' (cast concrete slabs with tar in their
   * joints, cracks, some sealed, pale stones, wear where traffic runs, oil and rust), 'asphalt', 'paving', 'plaza' or 'grass'. Lay painted lines,
   * bays and hatched boxes on it (chipped, worn where wheels run), lanes polished by traffic, oil, skid marks and scorches. In the rain (gs.sky.Weather)
   * puddles gather with a soaked band and a damp halo, and water stays in the joints and cracks. Its mesh is put in the view's scene. Make it in make()
   * or reset(); update() each frame before the view draws. Next Gen views. docs/kits/outdoors.md.
   */
  Ground: new (view: Loose, o?: { /** metres across, or [width, depth] (60) */ size?: number | [number, number]; kind?: 'yard' | 'asphalt' | 'paving' | 'plaza' | 'grass'; colour?: string; color?: string; /** [x, z] of its middle */ at?: [number, number]; y?: number; /** how rough its face is up close, 0..1 (.3) */ bumps?: number; /** the two pictures painted round the camera, fine first: [[metres, texels], [metres, texels]] */ levels?: [number, number][] }) => GroundPart;
  /**
   * Cloth in the wind: flags, banners, awnings, washing lines and sheets of your own that sag, ripple, fly and snap, drape over solid balls and capsules
   * and lie on the ground; and clothes people wear (skirt, cape) that go round their legs and body and fly as they run. All of a view's cloth is one set, run on the graphics chip on WebGPU (finer: 14 points a metre) and here elsewhere (7).
   * Make it and its pieces in make() (a piece added later starts as made); clear() in reset(); update(dt) each frame. wind: a gs.outdoors Wind (gusts
   * where each piece is) or { x, z } metres a second (3 along x without one); ground: a height or (x, z) => height; steps: small steps a frame (4).
   */
  Cloth: new (view: Loose | null, o?: { /** Left out: the Wind the game made (else a breeze of 3). */ wind?: WindPart | { x?: number; y?: number; z?: number } | null; link?: boolean; fine?: number; ground?: number | ((x: number, z: number) => number) | null; rough?: number; /** the soft bright edge of woven cloth seen at a slant (0; cotton .4, velvet 1) */ sheen?: number; /** how much linen's uneven threads and mottling show, 0 to 1 (0: plain) */ weave?: number; steps?: number; /** a World3D: its bodies near the cloth are solids it goes round by themselves. Left out: the one the game made; false: none. */ world?: Loose | false }) => ClothPart;
  /**
   * One wind for a world: made in make() or reset(), everything else the game makes there is blown by it with nothing to pass: grass and meadows, trees and plants, rain and snow,
   * flags and washing (Cloth), smoke in the open (Gas), particles, the sea's swell and prints in sand. at(x, z) for bullets and your own things.
   */
  Wind: new (o?: { x?: number; z?: number; gust?: number; gustSize?: number; sway?: number; grass?: number; /** false: it keeps to itself (it finds nothing else the game made, and is not found). */ link?: boolean }) => WindPart;
  /** Far stand-in for a tree: crossed cards with baked pictures of it (null without 3D). Use as a props lod level: [dist, imp.geometry, imp.material]. */
  impostor(geometry: Loose, material: Loose, o?: { cards?: number; size?: number; round?: number; material?: Loose }): { geometry: Loose; material: Loose; texture: Loose; dispose(): void } | null;
  /** Tiling detail, normal and ripple textures for ground and rock, made in code (shared: clone() before changing repeat). */
  groundDetail(o?: { seed?: number }): { detail: Loose; normal: Loose; ripple: Loose };
  /** A ring of far hills round a Land, with the hills look. */
  horizon(land: LandPart, o?: { inner?: number; outer?: number; height?: number; seed?: number; lower?: ((x: number, z: number) => number) | null; colours?: { meadow?: string; forest?: string; rock?: string }; segments?: number; rings?: number; look?: false | Loose }): Loose;
}
export interface CityPlan {
  seed: number; side: 'right' | 'left'; nx: number; nz: number; style: Record<string, Loose>;
  /** Road centre lines (x for the roads running north-south, z for east-west) and their widths. */
  xs: number[]; zs: number[]; wx: number[]; wz: number[];
  bounds: { x0: number; x1: number; z0: number; z1: number };
  blocks: { id: number; i: number; j: number; x0: number; x1: number; z0: number; z1: number; sw: number; kind: 'build' | 'park' | 'plaza' | 'pond'; /** A pond block's water (wetland styles). */ pond?: { x0: number; x1: number; z0: number; z1: number } }[];
  buildings: CityBuilding[];
  nodes: { id: number; i: number; j: number; x: number; z: number; hx: number; hz: number; out: number[]; signal: boolean; phase: number }[];
  edges: { id: number; a: number; b: number; len: number; dx: number; dz: number; axis: 'x' | 'z'; lanes: number; width: number; speed: number }[];
  /** kind: 'round' | 'pine' | 'palm' | 'cypress' | 'bush' (by the climate); y: on the promenade or quay where given. */
  trees: { x: number; y?: number; z: number; s: number; kind: string }[]; lamps: { x: number; z: number; face: number }[]; benches: { x: number; z: number; rot: number }[];
  /** The climate its trees and grass are of. */ climate?: 'temperate' | 'tropical' | 'wetland';
  /**
   * Where the city's people and games go: doors, rooftops, corners, parks; on a coast shore (the quay or promenade's edge),
   * beach (on the sand), slip (a marina's berth: where a boat lies, facing out, at the water) and dock (the pier beside a slip:
   * where a person steps aboard; slip is the slip's index in spots.slip).
   */
  spots: { door: CitySpot[]; rooftop: CitySpot[]; corner: CitySpot[]; park: CitySpot[]; shore?: CitySpot[]; beach?: CitySpot[]; slip?: CitySlip[]; dock?: (CitySpot & { slip: number; pier: number })[] };
  /** The water on one side: 'quay' (a stone edge, deep water at once), 'beach' (sand down into the surf) or 'marina' (a quay with piers); edge: the city's edge on that side; from: metres past it where the water starts; z (south or north) or x (east or west) where it starts. */
  water?: { side: 'south' | 'north' | 'east' | 'west'; kind: 'quay' | 'beach' | 'marina'; edge: number; from: number; z?: number; x?: number };
  /** A beach's things: parasols, loungers, lifeguard towers, towels ({ x, y, z, rot, colour }). */
  beach?: { parasols: Loose[]; loungers: Loose[]; towers: Loose[]; towels: Loose[] };
  /** A marina's piers and the fingers off them (boxes { x0, x1, z0, z1, y }). */
  marina?: { piers: Loose[]; fingers: Loose[] };
  /** Reeds round the ponds. */ reeds?: { x: number; z: number; s: number }[];
  /** A hillside's ground (style hill): each cross street level at its own height (rise metres a street, up away from the water: up -1 climbs towards -z), climbing steadily between them; gs.city groundAt(plan, x, z) reads it. */
  hill?: { rise: number; zs: number[]; wz: number[]; up: 1 | -1 };
  /** Narrow ways between the towers (style alleys). */ alleys?: { x0: number; x1: number; z0: number; z1: number }[];
  /** The night market's streets (style market): the cross street's row, its z and its edges; stalls: how many stalls (on the buildings: CityBuilding.stalls). */
  markets?: { row: number; z: number; edges: number[] }[]; stalls?: number;
  /** Roofs a runner can cross: buildings a and b side by side, from a spot on a's roof to one on b's, the gap between them and how much higher b is. */
  roofHops?: { a: number; b: number; from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number }; gap: number; rise: number }[];
}
/** A plan laid out by hand (layout({ hand })): block widths west to east (x) and north to south (z), the road widths between and round them (one more than the blocks), each block's kind by rows north to south ('b' buildings, 'p' a park, 'z' a plaza) and the floors of a block's buildings (0: the style's). */
export interface CityHandPlan { x: number[]; z: number[]; streets?: { x?: number[]; z?: number[] }; kinds?: string[]; floors?: number[][] }
/** A marina's berth: where a boat lies (x, z at the water, heading out to the open water), its length and width, and its pier. */
export interface CitySlip { x: number; y: number; z: number; heading: number; len: number; width: number; pier: number }
/**
 * The water of a City or a Metro as one thing (gs.climb Swimmer, gs.craft boats and floating things, gs.sky Weather's rain,
 * splashes and impacts find it by themselves): height(x, z) the surface (-Infinity on dry land), bed(x, z) the ground under it.
 * With { sea } it is drawn as a gs.outdoors Sea (swell, surf up the beach, wet sand), whose splashes and ripples it hands on.
 */
export interface CityWater {
  height(x: number, z: number): number; bed(x: number, z: number): number; wet(x: number, z: number): boolean; normal(x: number, z: number): { x: number; y: number; z: number };
  level: number; rain: number; readonly sea: Loose | null; splash(x: number, z: number, o?: Loose): CityWater; watch(thing: Loose, o?: Loose): { wet: boolean; remove(): void }; ripples(o?: Loose): CityWater;
}
export interface CityBuilding {
  id: number; block: number; facade: string; floors: number; shops: boolean; face: 0 | 1 | 2 | 3; x0: number; x1: number; z0: number; z1: number; h: number;
  /** Its boxes, bottom up (towers step back as they rise). */
  parts: { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number }[];
  roof: 'flat' | 'gable'; colour: string | null; door: CitySpot; fire?: boolean; bits: { kind: string; x: number; y: number; z: number; s: number; rot?: number }[];
  /** The sides of it that face a street (0 north, 1 east, 2 south, 3 west; a corner building has two), when the city is dressed. */
  streets?: number[];
  /** Its own front door in its street wall, as plain numbers (made by the City whatever its options): s the wall (0 -z, 1 +x, 2 +z, 3 -x), t0..t1 along it from its first corner (ax, az; tx, tz the way along), x, z the middle of the hole on the wall's face, nx, nz out of the wall, w, h, y (its sill), glass (a shop's or an office's), shed (a warehouse's wide one), storey (the ground storey's height). */
  doorway?: CityDoorway | null;
  /** The room behind the door while gs.city Interiors has it made, else null. */
  room?: CityRoom | null;
  /** On a hillside: the ground at its front (its ground floor stands on it) and the lowest ground under it (its walls reach down to it). */
  gy?: number; foot?: number;
  /** Market stalls in front of it (style market): a table under an awning on the pavement, y its foot, n the way out to the street. */
  stalls?: { x0: number; x1: number; z0: number; z1: number; y: number; n: 1 | -1; col: string; goods: number }[];
}
export interface CityDoorway { s: 0 | 1 | 2 | 3; t0: number; t1: number; x: number; z: number; ax: number; az: number; tx: number; tz: number; nx: number; nz: number; w: number; h: number; y: number; glass: boolean; shed: boolean; storey: number }
/** A spot in a room: where to stand or sit, and which way to face (turn, radians, as a person's rotation.y). */
export interface CityRoomSpot { x: number; y: number; z: number; turn: number }
/** A room behind a front door (gs.city roomPlan, and Interiors once made). */
export interface CityRoomPlan {
  kind: 'store' | 'diner' | 'bar' | 'home' | 'lobby' | 'warehouse' | string; building: number;
  /** Its floor (world), the floor's height and the ceiling's. */ x0: number; z0: number; x1: number; z1: number; y: number; top: number;
  /** Where it stands for the building in city.collide(): the floor and its doorway. */ area: { x0: number; z0: number; x1: number; z1: number };
  /** What is solid in it: walls and furniture. */ boxes: { x0: number; z0: number; x1: number; z1: number; y0: number; y1: number }[];
  /** The shut door's box. */ doorBox: { x0: number; z0: number; x1: number; z1: number; y0: number; y1: number };
  /** What is drawn: { m: material name, box: [x0, y0, z0, x1, y1, z1], col } or { m, prism: [x, z, r, y0, y1, sides], col }. */ pieces: Loose[];
  /** In its street wall: the door and the windows onto the street. */ holes: Loose[];
  /** Its ceiling lamps (lit through the city's lamps by day and by night). */ lamps: { x: number; y: number; z: number; col: string; i: number; reach: number }[];
  /** keeper: where the one who works there stands; counter: where a customer stands to be served; seats; stand (places to stand about); door (just inside); exit (just outside). */
  spots: { keeper?: CityRoomSpot; counter?: CityRoomSpot; seats: CityRoomSpot[]; stand: CityRoomSpot[]; door: CityRoomSpot; exit: CityRoomSpot };
}
export interface CityRoom extends CityRoomPlan {
  name: string; city: CityWorld; door: CityDoorway; /** False once let go of. */ live: boolean; /** Its door is (mostly) shut. */ shut: boolean; group: Loose;
  /** Is p on its floor? */ inside(p: { x: number; z?: number; y?: number }): boolean;
  /** Its people while made (Interiors people): each a gs.models human with role 'keeper' | 'patron', and the keeper (or null). */ people?: Loose[]; keeper?: Loose | null;
  /** Is there room for a body of radius r at x, z (in it and clear of its walls and furniture)? */ free(x: number, z: number, r?: number): boolean;
}
/** A parked car (City option parked): where it is, which way it faces and its box. */
export interface CityParkedCar { parked: true; x: number; y: number; z: number; heading: number; style: number; colour: string; len: number; wid: number; x0: number; x1: number; z0: number; z1: number }
export interface CitySpot { x: number; y: number; z: number; nx?: number; nz?: number; building?: number; block?: number; heading?: number; lane?: number; edge?: Loose }
export interface CityCar { id: number; kind: 'car' | 'van'; taxi: boolean; colour: string; x: number; z: number; heading: number; v: number; vmax: number; braking: boolean; stun: number; edge: Loose; lane: number;
  /** 'lane' (in the traffic), 'chase' (off its lanes after something: Traffic.chase), 'loose' (crashed, sliding or a body), 'wreck' (stays put). */
  mode: 'lane' | 'chase' | 'loose' | 'wreck';
  /** Lanes across from the middle, fractional while it changes lane or swerves; latTo where it is heading. */
  lat: number; latTo: number;
  /** Why it is slowing or moving over: 'car', 'light', 'junction', 'hazard', 'siren', 'overtake', 'turn', 'stuck'... (null: cruising). */
  why: string | null;
  /** 0..1: how hurt it is. */ damage: number; police: boolean; siren: boolean; keep: boolean;
  /** Its tilt as a quaternion while loose (null on its wheels), and how upright it is (1 upright, 0 on its side). */ q: Loose | null; up: number;
  /** While chasing: { target, how, top, keep, face, sees (it can see the target), parked (a roadblock) }. */
  chase: { target: Loose; how: 'pursue' | 'ram' | 'go' | 'flee' | 'block' | 'join'; top: number; keep: number; face?: number; sees?: boolean; parked?: boolean; onRoute?: boolean } | null;
  /** Its World3D body while loose (after city.solid(world)), else null. */ body: Loose | null }
/** One person in the street, as gs.city's People keeps them. */
export interface CityPerson { id: number; x: number; z: number; heading: number; speed: number; panic: number; down: number; shirt: string; block: Loose;
  /** What they are doing, or null (walking the pavement): move 'sit' | 'phone' | 'talk' | 'look' | 'in' | 'cower' | 'idle', t seconds left. */
  act: { move: string; t: number; [k: string]: Loose } | null;
  /** Off the pavement ring, walking to a point (a bench, a crash to look at, a door). */ free: { x: number; z: number } | null;
  /** On the phone to the police: { at, about } until they finish. */ calling: Loose | null;
  /** A full person while near the camera (Next Gen): body (a gs.models human), react (gs.characters Reactions); else null. */
  full: { body: Loose; react: Loose } | null }
/** Something that happened in a gs.city City this frame (city.events). */
/** carjack: a car taken (cars.take; parked, police, by who); gs.city Wanted hears it as 'theft' (a police car: 'cop'). */
export interface CityEvent { kind: 'crash' | 'wreck' | 'knock' | 'call' | 'bang' | 'shots' | 'block' | 'carjack' | string; at?: { x: number; z: number }; car?: CityCar; person?: CityPerson; by?: Loose; power?: number; about?: Loose; [k: string]: Loose }
/** gs.city's police (Wanted): a unit is one police car and its officers. */
export interface WantedUnit { car: CityCar; tactic: 'chase' | 'ram' | 'cutoff' | 'block' | 'hang'; officers: Loose[]; roadblock?: boolean; blocked?: boolean }
/** gs.models: things made in code for Next Gen scenes (no image or model files). */
export type ExtrudeProfileName = 'blade' | 'dagger' | 'axe' | 'wing' | 'fin' | 'shield' | 'crystal' | 'crest';
export interface SculptShape {
  ball?: number; box?: [number, number, number]; cylinder?: [number, number] | [number, number, number]; torus?: [number, number]; cone?: [number, number];
  capsule?: [[number, number, number], [number, number, number]]; r?: number; round?: number;
  /** A closed outline [[x, y], ...] blown up like a cushion: round at its edges, `depth` thick in the middle (`soft`: how far in its edge curves). */
  puff?: [number, number][]; soft?: number;
  /** Half an outline [[radius, y], ...] spun round the upright axis, crisp (rigid): a vase, a bottle. seg: steps round (32). */
  lathe?: [number, number][];
  /** A lathe's lobes: that many rounded ribs round it (a pumpkin, a paper cake case), `rib` deep as a share of the radius (.08). */
  ribs?: number; rib?: number; ribSharp?: number;
  /** A lathe's faces each flat, not smoothed round: a cut gem's facets. */
  facets?: boolean;
  /** A round section swept along a smooth path [[x, y, z], ...], crisp (rigid): a banana, a carrot, a stalk, a hose. `r` one radius or one a point
   * (the ends close); `sides` round it (24), `faces` flat sides (a banana's five; `face` 0..1 how flat), `ribs` lobes along it, `flat` [across, up]
   * squashes the section (a leaf: [1, .14]), `normal` which way its up starts, `twist` turns round it end to end, `smooth` points a step (6), `caps`. */
  sweep?: [number, number, number][]; sides?: number; faces?: number; face?: number; flat?: [number, number]; normal?: [number, number, number]; twist?: number; smooth?: number; caps?: boolean;
  at?: [number, number, number]; rot?: [number, number, number]; scale?: number | [number, number, number];
  blend?: number; cut?: boolean; colour?: string; color?: string;
  material_slot_id?: string | number; materialSlot?: string | number; slot?: string | number; material?: string | number; mat?: string | number;
  rigid?: boolean | number | [number, number, number];
  extrude?: [number, number][] | ExtrudeProfileName; depth?: number; bevel?: number; holes?: [number, number][][]; taper?: number | { amount?: number }; curveSegments?: number; seg?: number; arc?: number; tubSeg?: number;
  /** A rigid ball, cylinder, cone, torus or lathe: keep its own wrap-round texture coordinates, [around, along] repeats (a ball's stripes meeting at its poles), not the per-face projection. */
  uv?: [number, number];
}
export interface BlendGraphLimits { readonly maxDepth: number; readonly maxNodes: number; readonly maxOctaves: number; readonly maxRecipes: number; readonly minPeriod: number; readonly maxPeriod: number }
export interface BlendGraphMeta { P: number; metal: boolean; emissive: boolean; recipes: string[]; nodes: number; depth: number }
export type BlendGraphSlotSpec = string | [string, Record<string, Loose>?] | BlendGraph;
export interface BlendGraph {
  P?: number; glow?: number; recipe?: string;
  blend?: [BlendGraph | string, BlendGraph | string, Loose?];
  mix?: [BlendGraph | string, BlendGraph | string, Loose?];
  heightBlend?: [BlendGraph | string, BlendGraph | string, Loose?, number?];
  bias?: number; contrast?: number;
  layers?: ({ surface?: BlendGraph | string; material?: BlendGraph | string; mask?: Loose; height?: number; contrast?: number } & Record<string, Loose>)[];
  base?: BlendGraph | string;
  surface?: { col?: Loose; h?: Loose; rough?: Loose; metal?: Loose; emit?: Loose };
  [k: string]: Loose;
}
export interface AssemblePartSpec extends AssetSpec { as?: string; at?: [number, number, number]; rot?: [number, number, number]; scale?: number | [number, number, number] }
export interface AssetSpec {
  domain?: 'sculpt' | 'prop' | 'weapon' | 'vehicle' | 'building' | 'fort' | 'creature' | 'tree';
  kind?: string; prop?: string; weapon?: string; vehicle?: string; building?: string; fort?: string; creature?: string; tree?: string;
  seed?: number; blend?: number; res?: number; bounds?: [[number, number, number], [number, number, number]];
  colour?: string; color?: string; wear?: boolean | Record<string, Loose>; finish?: string; style?: string;
  anchor?: 'origin' | 'bottom' | 'center'; targetSize?: number; name?: string;
  materials?: BlendGraphSlotSpec[] | Record<string, BlendGraphSlotSpec>;
  shapes?: SculptShape[] | ((x: number, y: number, z: number) => number);
  parts?: AssemblePartSpec[]; points?: Record<string, [number, number, number]>; options?: Record<string, Loose>;
  /** Seeded variation of a sculpt's proportions (on when seed > 0; its points and parts move with it). */
  vary?: boolean;
  /** A sculpt's texture repeat: metres of the shape a tile covers (.25: 4 a metre). */
  uvTile?: number;
  /** generate(): the network's materials for a builder's thing, not put on unless reskin: true. */
  suggested?: BlendGraphSlotSpec[];
  /** A sculpt's triangles thinned where it hardly bends: how far the surface may move, a share of its size (generate(): .001). */
  simplify?: number;
  /** generate(): how sure the network was of what it made (0..1; 1 for a thing the prompt names). */
  confidence?: number;
  /** generate(): true when the prompt names what was made ('a knight shield' is a shield), false when it is a guess (a word it never learnt read as one near it, 'a walrus' as a dog, or the network's best). */
  sure?: boolean;
  /** generate(): words of the prompt it could not read at all ('a zorbleflux sword': ['zorbleflux']). */
  unknown?: string[];
  /** generate(): the pattern the words named, now its main material ('a polka dot mug': 'dots'; camo, checks, tartan, leopard, zebra, tiger, rainbow, glitter, gingham). */
  pattern?: string;
  /** generate(): a small place of several things ('a campsite'): its key, the name it was asked by and each part's words (the spec is its first part's). */
  place?: { key: string; name: string; parts: string[] };
  /** generate(): words it made as a stand-in of their family, having no near thing for them ('nachos': food, made as bread; 'a duvet' a pillow): a game can say "made a stand-in for nachos". */
  standIn?: string[];
  /** generate(): a prompt of two things put together ('a shield with a lion on it', 'a cat on a table', 'a dog and a cat'): how, the second thing's spec (none for a symbol drawn as a crest), and the crest drawn in code for it ('lion', 'star', 'swords') when it goes on the first thing's face. */
  with?: { how: 'with' | 'on' | 'under' | 'and'; spec?: AssetSpec; crest?: string };
  [k: string]: Loose;
}
export interface AssembleSchema {
  readonly version: number; readonly tensorSize: number; readonly domains: readonly string[];
  readonly domainKinds: Readonly<Record<string, readonly string[]>>;
  readonly recipes: readonly string[]; readonly profiles: readonly ExtrudeProfileName[];
  readonly primitiveKinds: readonly string[]; readonly maskKinds: readonly string[]; readonly anchors: readonly ('origin' | 'bottom' | 'center')[];
  readonly layout: { readonly header: { readonly offset: number; readonly length: number }; readonly slots: { readonly offset: number; readonly count: number; readonly stride: number }; readonly primitives: { readonly offset: number; readonly count: number; readonly stride: number } };
}
/**
 * A weapon in someone's hands (gs.models.human, a gs.poses person or figure): each frame after rig.update(), update(dt, { how, pitch, yaw })
 * puts it where that way of holding has it, eased from the last (how 'aim' | 'ready' | 'hip' | 'low' | 'slung', or 'none': hidden), with both
 * hands on it for a two-handed one. Up to aim it points where the body faces, turned about the shoulder by pitch (up +) and yaw (left +).
 */
export interface Wield {
  person: Loose; gun: Loose; how: string; ease: number;
  /** Where shots leave (world) and the way it points (a thing swung: along its length). */ muzzle: Loose; dir: Loose;
  /** keep: false lets it go into its holder and walls (by default it is turned about the grip out of both: gs.characters.Solid). */
  update(dt: number, o?: { how?: 'aim' | 'ready' | 'hip' | 'low' | 'slung' | 'none'; pitch?: number; yaw?: number; hands?: boolean; keep?: boolean }): Wield;
  /** How far it was turned out of the body or a wall this frame (radians). */ readonly turned?: number;
  /** Takes it off the person: the weapon. */ drop(): Loose;
}
export type LookShape = 'weight' | 'muscle' | 'age' | 'jaw' | 'chin' | 'cheeks' | 'nose' | 'lips' | 'brow' | 'eyes';
export interface LookValues { weight?: number; muscle?: number; age?: number; jaw?: number; chin?: number; cheeks?: number; nose?: number; lips?: number; brow?: number; eyes?: number; lean?: number; skin?: string | null; hair?: string | null; height?: number }
export interface LookMarkOptions {
  kind?: 'tattoo' | 'scar' | 'paint'; at?: 'cheekL' | 'cheekR' | 'brow' | 'chin' | 'eyeL' | 'eyeR' | 'neck' | 'armL' | 'armR' | 'foreL' | 'foreR' | 'handL' | 'handR' | 'chest' | 'back' | { bone: string; off?: [number, number, number]; facing?: [number, number, number] };
  design?: 'band' | 'spiral' | 'star' | 'rune' | 'leaf' | 'wing' | 'dots' | 'slash' | 'claw' | 'burn' | 'stitch' | 'stripes' | 'mask'; colour?: string; size?: number; turn?: number; seed?: number; strength?: number;
}
export interface LookMark { strength: number; readonly o: LookMarkOptions; mesh: Loose; remove(): void }
/** person.looks (gs.models.human): how a person looks, changed while the game runs with no sculpting again. */
export interface PersonLooks {
  /** Shapes -1..1 (muscle and age 0..1), lean -1 (evil) .. 1 (good), skin / hair colours (null: as made), height a scale (1 as made). Only what is named changes. */
  set(o: LookValues): PersonLooks; get(k: keyof LookValues): number | string | null;
  /** A scar, a tattoo or paint on the skin that rides the body; strength fades it. */
  mark(o: LookMarkOptions): LookMark; readonly marks: LookMark[];
  pack(): Loose; unpack(d: Loose): PersonLooks;
}
export interface CreatorSlider { id: string; group: string; label: string; min: number; max: number; live: boolean }
export interface CreatorPick { id: string; group: string; label: string; choices: (string | number)[] }
export interface CharacterCreator {
  /** The person to show (a new one after each swap). */
  person: Loose; readonly sliders: CreatorSlider[]; readonly picks: CreatorPick[]; readonly busy: boolean;
  set(id: string, value: number | string): CharacterCreator; value(id: string): number | string;
  /** Each frame: a moment after the last pick (or colour) the person is made again in the background, then onSwap(old, now). */
  update(dt?: number): CharacterCreator;
  /** What to give gs.models.human for this person (and looks: person.looks.unpack(o.looks) after). */
  options(): Loose; pack(): Loose; unpack(d: Loose): CharacterCreator;
}
/** What gs.models.fits says a thing fits (null: it does not). */
export interface ModelFits {
  name: string | null; domain: string | null; kind: string | null; family: string | null; kits: string[]; size: XYZ;
  words: { element: string | null; flying: boolean; bouncy: boolean };
  body: { kit: 'physics3d'; shape: { hull?: XYZ[]; box?: [number, number, number]; off?: XYZ }; density: number; mass: number; sound: FoleyMaterial; floats: boolean; bounce: number | null; gravity: number | null } | null;
  sound: FoleyMaterial;
  breaks: { kit: 'destruction'; how: 'shatter'; pieces: number; power: number; flat: boolean } | null; burns: boolean;
  fire: { kit: 'fx3d'; at: XYZ; size: number } | null;
  explodes: { kit: 'combat'; radius: number; damage: number; fuse: number } | null;
  light: { colour: string; intensity: number; distance: number; at: XYZ; flicker: boolean } | null;
  hold: { kit: 'combat'; arsenal: string | null; how: 'melee' | 'gun' | 'thrown' | 'bow' | 'shield'; hands: 1 | 2; element?: string | null } | null;
  pickup: { kit: 'combat'; kind: string; bob: number; spin: number; float: number } | null;
  drive: { kit: 'craft' | 'physics3d'; with: 'Boat' | 'Plane' | 'Hover' | 'vehicle' | 'rider'; size: number[]; chassis?: boolean; bike?: boolean; mass?: number; slides?: boolean; flying?: boolean } | null;
  ride: { kit: 'mounts'; fly: boolean; seat: number } | null;
  sit: { kit: 'poses'; height: number } | null;
  /** Whether it keeps you warm: 'fire' (alight: a campfire, a fireplace, a candle, a flaming thing), 'heat' (warm by itself: the sun, a heater, a hot drink), 'wrap' (worn or wrapped round you: a coat, a scarf, a blanket), or null. */
  warm: 'fire' | 'heat' | 'wrap' | null;
  parts: { part: string; names?: string[]; spin?: number; by: string }[];
  /** Its small movement of its own when brought: an animal breathing ('breathe'), a flag flying as gs.outdoors Cloth ('wave'), a ghost or a balloon bobbing ('bob'), or null. */
  idle: { how: 'breathe' | 'wave' | 'bob'; kit?: string; height?: number; rate?: number; by: string } | null;
}
/** What gs.models.bring hands back: the thing in play and what it was wired to. */
export interface ModelBrought {
  thing: Loose; fits: ModelFits; body: Body3D | null; vehicle: Loose | null; light: Loose | null; fire: Loose | null; blast: Loose | null; pickup: Loose | null;
  /** The pieces once broken (each with .body in a world), else null. */ broken: Loose[] | null;
  /** Its own moving parts (groups: userData.part 'wheel' | 'rotor' | 'blades' | 'lid' | 'door', userData.axis). */ parts: Loose[];
  /** How fast its rotors and blades turn, radians a second (0 stops them). */ spin: number;
  /** A flag's cloth (gs.outdoors Cloth) while it flies, else null. */ cloth: Loose | null;
  /** Opens a lid or a door (its name, or 'lid', 'door', 'doors'), 0 shut to 1 wide open; it swings there. */ open(name?: string, amount?: number): this;
  /** Breaks it now (hit: where): its pieces. */ shatter(hit?: XYZ | null): Loose[];
  update(dt: number): this; remove(): this;
}
export interface ModelsPart {
  /** A material from a recipe or bounded blend graph: 'wood' | 'planks' | 'bark' | 'brick' | 'stone' | 'cobbles' | 'tiles' | 'concrete' | 'metal' | 'rust' | 'paint' (worn paint on metal: chips to the undercoat, stains, rust runs) | 'hull' (welded plates, heavily worn) | 'corrugated' (sheet with ribs, rust down the valleys) | 'asphalt' | 'epoxy' (a painted floor) | 'galvanised' | 'diamond' (tread plate) | 'brushed' | 'gunmetal' | 'polymer' | 'plastic' | 'tarp' | 'cardboard' | 'rubber' | 'carbon' | 'fabric' | 'leather' | 'marble' | 'dirt' | 'sand' | 'snow' | 'thatch' | 'skin' (pores and fine lines) | 'palm' (a palm trunk: rings, leaf scars, fibres) | 'stripes' | 'emblem' | 'scales' | 'crystal' | 'runes' (glowing incised stone runes) | 'peel' (fruit and vegetable skin: streaks, specks, citrus pores, a waxy shine) | 'seeded' (a strawberry's seeds in dimples) | 'crust' (baked bread and pastry, browned in patches, flour) | 'pattern' (a printed or woven pattern, kind 0 camo, 1 dots, 2 checks, 3 tartan, 4 leopard, 5 zebra, 6 tiger, 7 rainbow, 8 glitter, 9 gingham: colour the ground, a b c its own colours, count across a tile, gloss), or a BlendGraph object (`{ heightBlend }`, `{ blend }`, `{ layers }`, `{ surface }`). Options: the recipe's colours/numbers (planks: long: 1, a floor of long boards), wear, seed, repeat [u, v], size (256), depth, closeUp, solid, scatter; others go to gs.hd.pbr. */
  material(nameOrGraph: string | BlendGraph, o?: { colour?: string; color?: string; wear?: number; seed?: number; repeat?: [number, number]; size?: number; depth?: number; closeUp?: boolean; solid?: boolean | number; scatter?: boolean; [k: string]: Loose }): Loose;
  /** Safe, bounded PBR blend graph without eval or new Function (`{ blend }`, `{ heightBlend }`, `{ layers }`, `{ recipe }`, `{ surface }`, procedural scalar/color masks), evaluated identically in workers and WebGPU shaders. `.validate(g)`, `.hash(g)`, `.meta(g)`, `.limits`. */
  materialGraph: {
    (spec: BlendGraph, o?: { seed?: number; repeat?: [number, number]; size?: number; depth?: number; closeUp?: boolean; solid?: boolean | number; scatter?: boolean; [k: string]: Loose }): Loose;
    validate(spec: BlendGraph): { ok: boolean; meta?: BlendGraphMeta; error?: string };
    hash(spec: BlendGraph): string;
    meta(spec: BlendGraph): BlendGraphMeta;
    readonly limits: BlendGraphLimits;
  };
  /** The recipe names. */
  readonly materials: readonly string[];
  /** Ages a mesh in place (and returns it), from its own shape: outer edges rubbed lighter, creases and the part near the ground grimy, moss or snow on what faces up. Baked once into vertex colours (free to draw). edges, dirt, moss, snow 0..1; ground: metres up from its bottom that get dirty (.4); edgeColour, dirtColour, mossColour; seed; split (false: don't add corners first). */
  wear<M = Loose>(mesh: M, o?: { edges?: number; edgeColour?: string; dirt?: number; dirtColour?: string; ground?: number; moss?: number; mossColour?: string; snow?: number; /** 0..1: moss and snow in patches down its sides too, fewer the more a face turns down (0). */ creep?: number; seed?: number; split?: boolean }): M;
  /** An everyday thing built in code from the recipes and aged with wear(): a Group (one mesh per material), foot at y = 0, facing +z. seed (small differences), size (its main measure, metres), colour (main material), wear (wear() options, or false), tile (metres per texture repeat), lit (lamp brightness). The same options again give a copy sharing shapes and materials. */
  prop(name: 'crate' | 'barrel' | 'drum' | 'pallet' | 'table' | 'chair' | 'bench' | 'shelf' | 'lamp' | 'fence' | 'sign' | 'bucket' | 'sack' | 'chest' | 'cone' | 'bin' | 'door' | 'pipe' | 'stall' | 'well' | 'anvil' | 'torch' | 'lever' | 'bed' | 'hay' | 'signboard' | 'container' | 'crane' | 'barrier' | 'waterbarrier' | 'mesh' | 'oildrum' | 'pallets' | 'reel' | 'cable' | 'bollard' | 'skip', o?: { seed?: number; size?: number; colour?: string; color?: string; metal?: string; wear?: false | Record<string, Loose>; tile?: number; lit?: number }): Loose;
  /** The prop names. */
  readonly props: readonly string[];
  /** A mesh (BufferGeometry) from soft SDF shapes, or a multi-material THREE.Group when shapes use `material_slot_id` / `slot`, `rigid: true` (un-voxelized box/ball/cylinder/cone/torus/capsule), or `{ extrude: [[x, y], ...], depth, bevel, holes, taper }` (thin blades/wings/fins), or when `o.materials` / `o.group` is set. Plain SDF shapes return a shared BufferGeometry; multi-material calls return a Group of per-slot Meshes whose cached BufferGeometries reuse across re-skins. */
  sculpt(shapes: SculptShape[] | ((x: number, y: number, z: number) => number), o?: { blend?: number; res?: number; bounds?: [[number, number, number], [number, number, number]]; colour?: string; color?: string; materials?: BlendGraphSlotSpec[] | Record<string, BlendGraphSlotSpec>; wear?: boolean | Record<string, Loose>; group?: boolean; uvTile?: number; shadows?: boolean; receiveShadow?: boolean; name?: string; simplify?: number }): Loose;
  /** Unified Option A + B + C procedural/hybrid 3D builder: accepts an `AssetSpec` (custom multi-slot/extruded `sculpt` + blend-graph `materials`, or Option C `domain` builder `prop`/`weapon`/`vehicle`/`building`/`fort`/`creature`/`tree` with `materials` by part name, `main` or `default` (an array: by slot, its first also `main`; parts nobody named keep the builder's own), nested `parts`, `wear`, `anchor`, `targetSize`, `points`) or a normalized 320-float tensor from on-device NPU/ONNX inference. */
  assemble(spec: AssetSpec | Float32Array | number[], o?: Partial<AssetSpec>): Loose;
  /** Decodes a normalized [0..1] 320-float NPU/ONNX output tensor into a deterministic Option A+B+C `AssetSpec`. */
  decodeSpec(vec: Float32Array | number[], o?: { seed?: number }): AssetSpec;
  /** Encodes an Option A+B+C `AssetSpec` into a normalized [0..1] `Float32Array(320)` tensor matching `ASSEMBLE_SCHEMA`. */
  encodeSpec(spec?: AssetSpec): Float32Array;
  /** Versioned schema describing the 320-float NPU tensor layout, supported domains, recipes, extrude profiles and mask kinds. */
  readonly ASSEMBLE_SCHEMA: AssembleSchema;
  /** Generates a 3D asset (`THREE.Group`) live on-device from a text prompt, 2D sketch strokes (`[[{x, y}]]`), or `{ prompt, sketch, seed }`. Lazy-loads compact ~416 KB int8 weights on first call (`await generate.load()` to preload). Supports `{ mode: 'freeform' }` (or `'auto'` fallback on novel sketches) to extrude arbitrary 2D strokes directly into a beveled 3D sculpt. A builder's thing (prop, weapon, vehicle...) keeps the builder's own materials: a colour named in the prompt is its colour, a vehicle style named (police, taxi, fire, jet...) its style, a surface named in it ('rusty barrel', 'stone car') goes on its main material only; the network's materials are on the spec as `suggested`, all go on with `reskin: true`, none with `reskin: false`. Sculpts' textures repeat 4 times a metre (`uvTile`, .25). A colour named is that colour exactly; a metal named ('golden pistol') goes on a weapon's or prop's metal parts. A drawing of a thing it knows (gs.doodle's 200, from Google's Quick, Draw!) is made as that thing when the drawing model is sure (a drawn cat is a cat from the creature builder; `userData.drawn` and the spec's `drawn` say { name, sure }; `among` narrows what it may be, `doodle: false` leaves it to the network; the drawing model loads with `load({ drawings: true })` or the first drawing `make()` is given). A drawing (freeform, or a shape it doesn't know) is cut out flat, puffed up or spun round (`shape`: 'auto' picks: half an outline is spun, a fat closed one puffed). Generated sculpts are thinned where flat (`simplify`, .001). Several things in one prompt: a count ('three apples', '12 barrels', 'a pair of boots', 'a dozen eggs', 'a few', 'several') is one thing made and copied (up to three of them each a little different by seed, animals each made with their own bones), as a loose group, a pile ('a pile of apples'), a stack ('a stack of crates') or a row ('a row of trees'), at most 12 (`userData.count`: { asked, made, how }; the spec's `count`); a list of three or more ('a cat, a dog and a mouse') each made as itself and laid side by side (the spec's `list`). A thing's own name is not a count ('a pile of coins', 'a bunch of grapes'). Game words give a look of their own: broken (snapped, the piece beside it), cursed, poison, royal, pirate (a skull and crossbones), alien, robot, cartoon (outlined), low poly, voxel, pixel, 'made of lego' (toy bricks), old, ancient, haunted. `choices()` gives the top guesses, `known()` the words it never saw, `make()` builds without stopping the game. */
  /**
   * How a thing made by gs.models (a generated sword, a crate, a car) handles as a solid. shape: for a gs.physics3d World3D's shape(thing, shape, { density, sound }):
   * { hull: points } (its outline) or { box: [w, h, d], off } when a box fits it nearly as well; density: for its body, on the scale where water is 1, so it weighs
   * `mass` against other things given densities this way (a wooden crate floats, a golden pistol sinks); mass: kilograms from what each part is made of and how much
   * room it takes (a crate or barrel as the empty shell it is, a vehicle as one of its kind weighs); volume: cubic metres of stuff; material: the recipe most of it is;
   * sound: for gs.sound.Foley; size: its bounds in metres. o.metal ('gold'): what its metal parts are, read from generate's prompt by itself. Worked out once a thing.
   */
  solid(thing: Loose, o?: { metal?: string }): { shape: { hull?: XYZ[]; box?: [number, number, number]; off?: XYZ }; density: number; mass: number; volume: number; floats: boolean; material: string; sound: FoleyMaterial; size: XYZ };
  /**
   * Which kits a thing made by gs.models fits, with the settings for each (null where one does not fit), worked out once a thing:
   * body (gs.physics3d world.shape), breaks (gs.destruction shatter, and how hard a hit must be), burns, fire (gs.fx3d fire, a flaming
   * thing), explodes (gs.combat Explosives), light (a candle's, a lamp's, a glowing thing's), hold (gs.combat's arsenal kind: a sword,
   * a hammer as a mace; its element from the words: 'an ice staff' frost), pickup (gs.combat Pickups kind, bob, spin), drive (gs.craft
   * Boat/Plane/Hover or gs.physics3d vehicle/rider; 'a flying car' a Hover), ride (gs.mounts, fly), sit (gs.poses seat height) and
   * parts (wheels, doors, rotors, blades, lids: what turns them). words: what the prompt asked it to do. Kits give answers, games decide.
   */
  fits(thing: Loose, o?: { metal?: string }): ModelFits;
  /**
   * Puts a thing made by gs.models into a game with the kits fits() says, wired: its body in the World3D (a vehicle on its chassis), its
   * light, its fire, breaking when hit hard enough, going up in a gs.combat Explosives, lying about as a pickup that bobs and spins, its
   * wheels rolling as it moves, rotors and blades spinning, lids and doors to open. Each part can be off (o.body, o.light, o.fire,
   * o.breaks, o.explodes, o.drive, o.parts: false). Its small movement of its own (fits().idle: an animal breathing whenever the game has not
   * moved it, a flag flying as cloth, a ghost bobbing) unless o.idle: false. view: a view or scene (it is added); world: a World3D (else the
   * game's own, links.js; false: none). Call update(dt) each frame.
   */
  bring(thing: Loose, view?: Loose, world?: Loose | false | null, o?: { as?: 'body' | 'pickup'; at?: XYZ; fx?: Loose; explosives?: Loose; pickups?: Loose; chassis?: Loose; bodyOptions?: Body3DOptions; spin?: number; body?: boolean; light?: boolean; fire?: boolean; breaks?: boolean; explodes?: boolean; drive?: boolean; pickup?: boolean; parts?: boolean; idle?: boolean }): ModelBrought;
  /**
   * A small picture of a 3D thing for a game's menus (an inventory slot, a "did you mean" list, a shop): a canvas size × size (128) to drawImage, three-quarter on and lit
   * softly on a clear background; null where nothing can be drawn. On WebGPU it is drawn in the background (canvas.ready resolves then; clear until then), on WebGL at once.
   * turn: how far round from the front (radians, .6); tilt: how far from above (.35); background: a CSS colour; light: brightness (1). Asked for again: the same canvas.
   */
  icon(thing: Loose, o?: { size?: number; turn?: number; tilt?: number; background?: string; light?: number }): (HTMLCanvasElement & { ready: Promise<HTMLCanvasElement> }) | null;
  generate: {
    (input: string | { x: number; y: number }[][] | { points: { x: number; y: number }[] }[] | Float32Array | { prompt?: string; text?: string; sketch?: { x: number; y: number }[][] | Float32Array; strokes?: { x: number; y: number }[][]; seed?: number }, o?: { seed?: number; temperature?: number; mode?: 'auto' | 'archetype' | 'freeform'; shape?: 'auto' | 'flat' | 'puffy' | 'round'; freeformThreshold?: number; depth?: number; bevel?: number; vary?: boolean; reskin?: boolean; uvTile?: number; simplify?: number; options?: Record<string, Loose>; targetSize?: number; anchor?: 'origin' | 'bottom' | 'center'; wear?: boolean | Record<string, Loose>; colour?: string; color?: string; res?: number; blend?: number; name?: string; /** Its main material's recipe ('crystal', 'wood', 'brushed'...): what 'made of' says. */ stuff?: string; /** The same thing every time: no seed and nothing varied (a game's own hero sword, a level's door). Without it a seed varies a thing: a creature's coat, a tree's shape, a car's paint, a house's storeys and size, a keep's height, a wooden prop's wood; no seed at all is the same thing too. */ same?: boolean; /** A drawing: false leaves it to the network (no naming by gs.doodle). */ doodle?: boolean; /** A drawing: the few things (gs.doodle names) it may be: 'cat', 'tree'... */ among?: string[]; /** A place ('a campsite', 'a market stall', 'a haunted house') as its first thing alone: false. */ place?: boolean }): Loose;
    /**
     * The same thing changed by more words: 'bigger', 'tiny', 'tall', 'make it red', 'with spikes', 'no spikes', 'glowing', 'shiny', 'old', 'made of gold'.
     * Made again from what it was asked as and the new words (the newer words win). A new thing; the old one is left as it was.
     */
    edit(thing: Loose, words: string, o?: Loose): Loose;
    /**
     * How a prompt is read: each word it never saw put as one it knows (the word map: 'kayak' a boat, 'flamingo' a pink bird, guess: true; or spelt wrong: 'bananna'). swaps lists them, for saying "made a pink bird for flamingo".
     * thing: what the prompt names by its last words ('a knight shield': 'shield'; 'a rocking horse': 'rocking horse'), null when its last word is no name it knows; that thing is what generate() makes.
     * sure: it is that thing by name, not a guess, so a game can ask "did you mean" (choices()) only when it is false; unknown: the words it could not read at all.
     * A word with no near thing is made as a stand-in of its own family, never another family's (a condor a bird, nachos bread): standIn: true on its swap.
     * later: people and monsters it cannot make yet ('a witch', 'a knight', 'a pirate'): "not known yet". generate() makes the nearest thing it can (a witch hat, a helmet, a pirate flag; swaps has it, later: true) and choices() offers the nearest few (standIn: the word).
     */
    understood(input: Loose): { prompt: string; swaps: { word: string; as: string; colour?: string; spelt?: string; guess?: boolean; standIn?: boolean; later?: boolean; /** Taught by the player (generate.learn). */ learnt?: boolean }[]; thing: string | null; sure: boolean; unknown: string[]; later: string[] };
    spec(input: Loose, o?: Loose): AssetSpec;
    /** The best guesses, best first ("did you mean..."): up to n (3) things it can make, each with how sure it is of all it knows, and its spec (build one with gs.models.assemble(c.spec)). A drawing also gets itself made solid last ({ label: 'your drawing', freeform: true }). */
    choices(input: Loose, o?: Loose & { n?: number }): { label: string; domain: string; kind: string | null; confidence: number | null; freeform?: boolean; /** One of the everyday things (an apple, a teapot, a guitar), drawn as its code says. */ thing?: boolean; /** A stand-in for a person or monster it cannot make yet: that word ('witch'). */ standIn?: string; /** A drawing named by gs.doodle: confidence is how sure the drawing model is. */ drawn?: boolean; spec: AssetSpec }[];
    /** Which words of a prompt the network learned and which it never saw ('pumpkin'), so a game can say it doesn't know a thing. Plurals count as their word. */
    known(input: Loose): { known: string[]; unknown: string[] };
    /** Whether to ask the player "did you mean": null when it is sure and read every word; else the words it guessed or could not read, and up to n (3) choices: its guess first, then that thing's kin (kin: true, its family or its animal kind) and the network's other guesses. */
    didYouMean(input: Loose, o?: Loose & { n?: number }): { words: string[]; choices: { label: string; domain: string; kind: string | null; confidence: number | null; thing?: boolean; standIn?: string; /** One of the guess's kin, not the network's. */ kin?: boolean; spec: AssetSpec }[] } | null;
    /** The player picked this for the prompt (a choice, or its label): the words that name the thing ('seal' of 'a big grey seal') are made as it from now on, on this device, in every game, and are sure. false when nothing was learnt (a drawing, a list, the thing the words already make, a pick it cannot make by name). */
    learn(input: Loose, choice: string | { label: string; freeform?: boolean }): boolean;
    /** Forgets what the player taught for these words, or everything taught. */
    forget(words?: string): void;
    /** What the player taught on this device: [words, thing], oldest first (200 at most). */
    learnt(): [string, string][];
    /** generate() without stopping the game: the mesh and textures made in background workers, the rest a few ms a frame (share: 4). For a thing asked for during play. */
    make(input: Loose, o?: Loose & { share?: number }): Promise<Loose>;
    /** The things a game will ask for, made while its card loads (call in make() or reset()): asked for in play they come back at once, and their meshes and textures are kept on the phone for the next launch. Returns them in the list's order. */
    prepare(list: Loose[], o?: Loose): Loose[];
    tensor(input: Loose, o?: Loose): Float32Array;
    /** drawings: true also loads the drawing model (gs.doodle, about 440 KB) that names a drawing as a thing. */
    load(o?: { drawings?: boolean }): Promise<Loose>;
    readonly ready: boolean;
  };
  /**
   * A tree or plant grown in code with the bark recipe and leaves drawn in code that sway and glow with the sun behind. A Group, foot at y = 0; the same options again give a copy sharing shapes and materials.
   * EZ-Tree kinds (branches that split, bend and taper): 'oak' | 'ash' | 'aspen' | 'pine' | 'bush'; size 'small' | 'medium' | 'large' (its shape).
   * Plants grown by their own rules: 'palm' (a leaning ringed trunk, arching fronds, a few dead ones and nuts; lean, fronds, dead, fruit), 'fan' (a fan palm with a skirt of dry leaves; fronds, skirt),
   * 'banana' (paddle leaves torn along their veins; fronds), 'fern' (trunk: metres for a tree fern; fronds), 'taro' (elephant ears; fronds), 'cypress' (a swamp cypress with a flared foot, knees and hanging moss; branches, knees, moss: false or a colour),
   * 'reeds' (blades and cattails; blades, cattails), 'flowers' (stems, petals: a colour or a list), 'lily' (pads on still water, the foot at the water's top; pads, blooms, petals, spread).
   * All: height (metres), seed, leaves / bark (colours), wind (.6, or a gs.outdoors Wind), bend (a gs.outdoors.Marks: leaves and bushes brushed aside by whoever it watches walking through).
   * With wind or bend left out, a plant made in make() or reset() sways in the gs.outdoors Wind the game made there and is brushed aside through its Marks (made before the plant); false: a breeze of its own, nothing brushes it.
   * A plant's leaves bounce, flutter and lean downwind from where each grows; group.userData.fronds lists them ({ id, root, dir, len }).
   */
  tree(kind?: 'oak' | 'ash' | 'aspen' | 'pine' | 'bush' | 'palm' | 'fan' | 'banana' | 'fern' | 'taro' | 'cypress' | 'reeds' | 'flowers' | 'lily', o?: { size?: 'small' | 'medium' | 'large'; height?: number; seed?: number; leaves?: string; /** the leaves' colour when leaves is not given ('a golden tree') */ colour?: string; bark?: string; wind?: number | Loose | false; bend?: Loose | false;
    lean?: number; fronds?: number; dead?: number; fruit?: boolean; skirt?: boolean; trunk?: number; branches?: number; knees?: number; moss?: false | string; blades?: number; cattails?: number; stems?: number; petals?: string | string[]; pads?: number; blooms?: number; spread?: number }): Loose;
  /**
   * Ivy grown over meshes (walls, a house, a stump, a statue; their world places as they are now): vines start at the foot of steep faces (or from: points) and climb, keeping to the surface, branching out sideways,
   * going over edges and hanging where there is nothing to hold, with clusters of leaves facing out, bigger on older vine. roots (vines that start: 8), length (metres each may climb: 5), size (a leaf, metres: .13),
   * density (leaf clusters per 10 cm: 1.2), up (how hard they climb: 1), leaves / stem (colours), seed, wind, bend. A Group in world metres ('branches', 'leaves'); userData.ivy { vines, metres, leaves }.
   * 30 to 150 ms, kept for the same targets and options: make it while loading.
   */
  ivy(targets: Loose, o?: { seed?: number; roots?: number; from?: [number, number, number][]; length?: number; size?: number; density?: number; up?: number; leaves?: string; stem?: string; wind?: number | Loose | false; bend?: Loose | false }): Loose;
  /**
   * Weeds where nobody weeds, in one InstancedMesh (one draw): along cracks and kerbs (lines: [[[x, z], ...], ...] or points with y), at the foot of walls (walls: meshes; where their steep faces meet the ground)
   * and at spots ([[x, z] | [x, y, z], ...]). ground(x, z): the height to plant at. gap (metres along a line: .4), height (.22), colours ([green, green, dry]), seed, wind, bend, max (2000). userData.weeds: how many.
   */
  weeds(o?: { lines?: ([number, number] | [number, number, number])[][]; walls?: Loose; spots?: number[][]; ground?: (x: number, z: number) => number; gap?: number; height?: number; colours?: string[]; seed?: number; wind?: number | Loose | false; bend?: Loose | false; max?: number }): Loose;
  /** The tree and plant kinds. */
  readonly trees: readonly string[];
  /** A close-up building from a shape grammar: floors split into bays, each a real window opening (frame, glass set back, sill) or the door; string course, cornice, flat roof with parapet or gable roof; recipe materials, aged. style 'brick' | 'plaster' | 'concrete' | 'stone' | 'timber' (or an object like gs.models.buildings' own), w, d (metres, 8 x 6), floors (2), roof 'flat' | 'gable', floor (storey height), bay (metres per window), win [w, h], lit (0..1 of windows glowing), colour (walls), door (false: none), seed, wear, materials (your own three.js materials in place of the style's). A Group centred on x/z, foot at y = 0, door facing +z. One that comes apart: gs.destruction.Structure. */
  building(o?: BuildingOptions): Loose;
  /**
   * A piece of a castle: kind 'wall' (length 12, height 7, thick 2.6: a curtain wall along x, walk and battlements on top, its outside +z), 'tower' (radius 3; roof: true a slate cone),
   * 'gate' (width of the way through 3.4: a gatehouse with a tower each side and a portcullis, the child named 'portcullis', userData.lift metres up to open it). colour, seed, wear,
   * materials ({ wall, trim, roof, wood, iron }). userData.solid: [{ at, size }] boxes for physics in its own frame; userData.walk: the height of its wall walk.
   */
  /** A character creator on human(): sliders that show at once (person.looks), picks that make the person again in the background and swap them in (onSwap). Draw your own panel from sliders and picks. */
  Creator: new (o?: Loose, opts?: { onSwap?: (old: Loose, now: Loose) => void; wait?: number }) => CharacterCreator;
  /** The shapes person.looks can set. */
  readonly looks: readonly LookShape[];
  readonly CREATOR_SLIDERS: readonly CreatorSlider[]; readonly CREATOR_PICKS: readonly CreatorPick[];
  fort(o?: { kind?: 'wall' | 'tower' | 'gate'; length?: number; height?: number; thick?: number; radius?: number; width?: number; roof?: boolean; style?: 'wizard' | null; colour?: string; color?: string; seed?: number; wear?: false | Record<string, Loose>; materials?: Record<string, Loose> }): Loose;
  /** The castle pieces fort() makes. */
  readonly forts: readonly string[];
  /** The building styles (copy one and change it: { ...gs.models.buildings.brick, bay: 3 }). */
  readonly buildings: Record<string, Record<string, Loose>>;
  /**
   * Real surface detail for a mesh (or every mesh under a group): the bumps its material only paints (the height layer of pbr({ tex: surface() }) or gs.models.material(): roof tiles, mortar, bark) made into real triangles in a worker and drawn by the Next Gen view through cluster detail, so they cost triangles only where near enough to show. The mesh draws as before until its relief arrives and keeps its own geometry (raycasts and physics are unchanged; nothing is pushed out, only in). Returns what it was given.
   * Lengths in metres: depth (how far the lowest parts go in; default the material's parallax depth, or 3% of a tile), fine (the smallest detail made, half the depth), coarse (no edge longer than this), error (how far it may be from the picture, a tenth of the depth), maxTris (150,000 a mesh), height (a surface() set or its height texture, when the material has none), mid (0..1: the height that stays where the flat surface was; 1, nothing is pushed out).
   * auto: made the cheaper way a Next Gen view makes it by itself (nothing finer than 1.2 cm, at most 40,000 triangles).
   * relief(target, false) takes it off. mesh.userData.relief: 'building' | 'ready' | 'failed'. Not for materials laid on by position (solid, scatter), skinned, morphing, instanced, multi-material or see-through meshes;
   * rock drawn with gs.outdoors looks.rock is the one laid on by position it takes (its joints and grit, read where the look lays them).
   * In a Next Gen view it comes by itself, so most games never call this: bricks, stone, cobbles, roof tiles and bark (a gs.models.material recipe, or pbr({ tex, depth }), seen from its front; not a surface() with no depth) and looks.rock
   * rock get it the first time the view sees them (gs.hd.HD.autoRelief / HD.rockRelief = false: not; userData.noRelief = true on a mesh or its material: not that one).
   */
  relief: {
    <M = Loose>(target: M, o?: false | { depth?: number; fine?: number; coarse?: number; error?: number; maxTris?: number; height?: Loose; mid?: number; auto?: boolean }): M;
    /** Resolves once the relief of every mesh under target has arrived (or failed), with the number that arrived. */
    ready(target: Loose): Promise<number>;
  };
  /**
   * A person to see up close, sculpted in code (a face with eyes, hands with fingers, clothes cut and worn, hats, webbing, a pack; creases in soft shadow, no texture files), on gs.poses' skeleton in three levels of detail.
   * Returns a Group with rig, bones, mesh, lods, shadowBody (what casts its shadow: its far level on a layer only shadows draw; null with shadows: false), near (the near level: shown in place of the close one on WebGPU from a few metres off, with about half its triangles and its fine surface baked into a picture; null where nothing has one), nearLevel (undefined: by how big it is on screen; true or false to choose), lod (0 close .. 2 far), see(camera, screenHeightPx), twin() (another of the same person, nearly free), dress(wear) (other colours over this one's clothes and hair, CrowdWear, or null for its own: instant, the same as a gs.props.Crowd member's wear), hold(thing, rightPoint, leftPoint) (both hands onto a thing: after rig.update()), touch({ handL, handR, footL, footR }, { blend, elbows, knees, palms, level, round }) (hands and feet onto points in the world, after rig.update(): a rung, a bar, a ledge; a hand's grip or palm and the ball of a foot land on the point; palms: { L: [x, y, z] } the way a palm faces; level: 0..1 the sole held flat; elbows and knees: the way they point; blend: 0..1 or one for each; round: the radius of the bar a hand closes its fingers round, metres, or { L, R }), gear (gear.hat.visible = false; gear.hat.loose(): a loose copy, a plain mesh), armour (outfit.armour: { chest: 'plate' | 'leather' | 'brigandine' | [kinds ready], shoulders, arms, hands, thighs, shins, feet, colour, leather, cloth, rivets }: armour.wear(part, kind | null) at once, armour.worn, armour.kinds(part), armour.over(bone) for what a hit there strikes; helms are hats: 'nasal' | 'kettle' | 'sallet' | 'great' | 'circlet'; tops add 'gambeson', legs 'hose'), fingers({ L: 0..1, R: [thumb, index, middle, ring, little] }) (how far each hand is closed: 0 flat, 1 a fist, null as sculpted; they stay as set until 'auto' gives a hand back: left to themselves hands lie relaxed, each person's a little their own, and close round what hold() or touch() puts them on, each finger until it meets it), carry('phone' | 'cup' | 'tote' | 'shopping' | Object3D | null, { hand: 'L' | 'R', colour, lid, sleeve, lit }) (something carried in a hand, drawn in code; a bag hangs straight down from its handles and a cup stays upright; the fingers close round it; carrying: { L, R } what each hand holds), face.
   * The skeleton: the joints poses turn (hips, spine (the rib cage), head, armL/R, foreL/R, handL/R, legL/R, shinL/R, footL/R) and, between them, a waist, a neck, a collar bone to each arm, the turn along each forearm, toes and three joints a finger, which the rig sets by itself (rig.fill() after turning joints yourself). Further off the small ones stand still and cost nothing.
   * A cut of clothes this phone hasn't sculpted yet takes a second or two in the background: the app shows "Loading…" and makes the game again (make people in make() or reset()); it is then saved. Several kinds: human.all([...]) first thing.
   * A painted face and combed hair, with no texture files: brows, lashes, the line of the lids and the lips are painted in a small picture the engine makes itself for each look, and the hair is a clean sculpted shape with a crisp hairline and combed strands in a second picture, laid round the head from the crown. Nothing to set, and the same on WebGL and WebGPU.
   * Strands that stand up: close up, layers of strands (gs.models.fur) lie over a moustache and a beard (beard: 0..1.5 how long, true = .6; painted stubble stays as it is; with look 'real' they are single hairs in the head's mesh instead, and wear no coat), and over the hair of the head when asked for (strands: true, streaming from the crown, or from the bun for hair tied back). person.hair is that coat (null: no beard or moustache and no strands asked for, under a hat (the hair there stays as sculpted), strands: false, or the slowest phones); strands: { length (metres), layers, lean, tile } asks for them on the head too and tunes them.
   * A live face: person.face (a LiveFaceT) blinks and moves its eyes by itself close up, with nothing to call; face.look(point) puts the eyes on something, face.say(text) speaks a line and moves the mouth to it, face.set('smile' | 'frown' | 'surprise' | 'sad' | 'angry' | 'squint' | ..., 0..1) eases an expression in, face.wince() is a flinch, and the eyes of someone lying on the ground close (face.awake = true keeps them open).
   * Two looks (look): 'clean' (the default: a simpler, friendlier face, the way a good character model is) and 'real' (a head the shape of a real one, fitted to a real head scan by measurement; skin
   * a real skin's colour, redder on the lids, nose, cheeks and ears; life-size eyes, a jaw as broad as a real one, the folds and
   * hollows of a real face pressed into its skin, its two sides not quite alike, quieter brows, lashes and lips, and skin that works out the light under it on WebGPU: a soft warm edge where it turns from the light, a two-lobe shine; skin with fine lines that come with age, freckles, moles and an oily T-zone; wet, deep eyes close up: an iris set back under a clear cornea, a film of tears, real lashes that blink with the lids; brows of single hairs, hair with a shine across its strands, a beard down to a real neckline that thins out at its edges, a moustache grown from the lip). A real person's face comes from seed (the same seed, the same face on every phone; with no skin, hair or iris
   * given, those come from the seed too), age (years, 16..95: older, the folds deepen, the lips thin, the lids hood and the hair greys) and weight (0 thin .. 1 heavy).
   * A real head's shape is a real man's or woman's of a background (heritage: 'african' | 'east-asian' | 'european' | 'middle-eastern', or a mix such as
   * { european: .6, 'east-asian': .4 }; fitted to Google's GNM Head by measurement), from the seed and the skin when not given; heritage: false keeps the one scan's fit.
   * And the face itself is one of GNM Head's, learned from real scans: its whole shape, eyes, nose and lips from this seed, sex and heritage, joined to our neck,
   * hair and hats, sagging with age as a real face does; gnm: false keeps the older sculpted face. Its numbers (2.9 MB) load the first time one is made; with now: true,
   * await human.gnmReady() first.
   * A real person's body comes from the same seed, age and weight, and muscle (0 slight .. 1 built): broader shoulders and thicker arms with muscle, a thicker waist and
   * belly with weight and age, a woman's hips and bust from her weight, and a height a few centimetres either way (build and scale, when given, win).
   * The body lives: biceps swell as an elbow bends (more on a muscled arm), elbows, shoulders, hips and knees keep their girth in a deep bend, and person.breath (a BreathT)
   * breathes the chest and belly and lets a heavy belly settle behind a stride, by itself.
   * Their clothes on WebGPU: each cloth woven its own way at the size of its threads (outfit.top.weave, outfit.legs.weave, outfit.hat.weave: 'plain' | 'twill' | 'denim' | 'knit' |
   * 'canvas' | 'wool' | 'fine'; from the kind of garment when not given), leather with its grain, creases at the inside of an elbow and the back of a knee as far as it bends,
   * and person.grime (a GrimeT): wet, muddy, dusty and snowy, by itself in the weather and in gs.outdoors Marks' mud, or set by the game.
   * Options: look, seed, age, weight, muscle, sex, heritage, gnm, build, girth, scale, skin, hair, hairStyle ('short' | 'long' | 'bun' | 'ponytail' | 'curly' | 'afro' | 'bald'), hairTexture (a real face's hair: 'straight' | 'wavy' | 'curly' | 'coily' or 0..1; by heritage if not given), hairStrands (false: no single strands on a real face's hair, WebGPU), iris, lips, moustache, stubble, beard, strands, face ({ jaw, chin, brow, nose, lips, cheeks, eyes }), hands ('open' | 'grip'), outfit ({ top, legs, feet, hat, belt, webbing, gloves, pack, extras, jacket }; top.kind 'tee' | 'hoodie' hang loose, legs.kind 'jeans', feet.kind 'trainers', jacket: { kind: 'denim' | 'leather' | 'bomber' | 'blazer', colour } open over the top; human.street(seed) dresses a person so; camo: [colour, colour] on top, legs or hat brushes blotches over its colour), gear, slots, now (sculpt on the spot: tools). The plain options (body, legs, shoes: colours) still dress a simple person.
   */
  human: {
    (o?: { bakedNear?: boolean; look?: 'clean' | 'real'; seed?: number | string; age?: number; weight?: number; muscle?: number; sex?: 'm' | 'f'; heritage?: 'african' | 'east-asian' | 'european' | 'middle-eastern' | Partial<Record<'african' | 'east-asian' | 'european' | 'middle-eastern', number>> | false; gnm?: boolean; build?: Record<string, number>; girth?: number; scale?: number; shadows?: boolean; skin?: string; hair?: string | null; hairStyle?: 'short' | 'long' | 'bun' | 'ponytail' | 'curly' | 'afro' | 'bald'; hairTexture?: 'straight' | 'wavy' | 'curly' | 'coily' | number; hairStrands?: boolean; streamStrands?: boolean; eyes?: string; iris?: string; lips?: string; moustache?: boolean; stubble?: number; beard?: number | boolean; strands?: boolean | Pick<FurOptions, 'length' | 'layers' | 'lean' | 'tile' | 'rough' | 'root' | 'tip' | 'seed' | 'auto'>; cards?: boolean; jaw?: number; nose?: number; face?: Record<string, number>; hands?: 'open' | 'grip'; body?: string; legs?: string; shoes?: string; sleeves?: 'long' | 'short'; outfit?: Record<string, Loose>; gear?: Loose[]; slots?: Record<string, Loose>; now?: boolean }): Loose;
    /** Several people at once, in the same order: everything that still needs sculpting is started together, so the app waits once. */
    all(list: Loose[]): Loose[];
    /** Starts sculpting whatever these people still need and makes the app wait if anything does; nothing otherwise. First thing in make(), before anything costly. */
    need(list: Loose[]): void;
    /** Loads the numbers of GNM faces (gnm: true) if they aren't in yet: await it before human({ gnm: true, now: true }). */
    gnmReady(): Promise<boolean>;
    /** The 51 single movements a person's face can be set to, face.set(move, 0..1): face capture's own, by ARKit's names. */
    readonly moves: readonly FaceMove[];
    /** For tools and tests: resolves once human(options) for each of these would come straight back. */
    ready(list: Loose | Loose[]): Promise<boolean>;
    /** Forgets every saved sculpt. */
    clear(): Promise<void>;
    /**
     * The options for one person on a town's pavements today, from a seed (the same seed, the same person on every phone): a real face, build and hair, in a
     * T-shirt or a hoodie worn loose, a shirt or a blouse; jeans or trousers; trainers or shoes; often a jacket open over it ('denim' | 'leather' | 'bomber' | 'blazer').
     * human(human.street(7)). o: sex, age, jacket (0..1: how likely a jacket is, .4), smart (0..1: how likely shirt, blazer and shoes are, .2), and any of human()'s options, which win.
     */
    street(seed: number | string, o?: { sex?: 'm' | 'f'; age?: number; jacket?: number; smart?: number; [k: string]: Loose }): Loose;
    /**
     * Another set of colours for a street person's clothes and hair, from a seed (the same seed, the same colours): each garment from the colours its own
     * kind comes in (a leather jacket stays a leather colour), the hair near its own. For a gs.props.Crowd member's wear, or person.dress(wear).
     */
    streetWear(folk: Loose, seed: number | string): CrowdWear;
  };
  /**
   * Fur or hair on any mesh, in layers: copies of the surface pushed out along its normals, each cut by one picture of strands made in code, so strands seem to stand in the coat. three.js's own materials (a map with an alpha cut, vertex colours, two morph targets the layers share), so WebGL and WebGPU draw it alike, skinned or not.
   * The mesh's vertex colours colour the coat. It thins out with distance by itself (every layer, every other one, none). Creatures and people use it by themselves: creature({ fur }) and human({ strands, beard }).
   * Each layer is one more draw of the furry triangles, lit like everything else: keep a coat to what is seen close, and `layers` low (5 to 10).
   */
  fur: {
    (mesh: Loose, o?: FurOptions): FurCoat;
    /** The geometry a coat's layers share, by itself (hand it to several coats as `shell`). */
    shell(geometry: Loose, o?: FurOptions): Loose;
    /** The picture of strands for a kind and seed: a texture whose alpha is each strand's height and whose colour is its shade. */
    strands(kind?: 'fur' | 'hair', seed?: number): Loose;
    /** How many layers a coat gets on this phone unless it is told (0 on the slowest). */
    layers(): number;
  };
  /**
   * An animal or a monster made in code from a seed, sculpted the way gs.models.human is (no model or texture files): one skinned mesh in three levels of detail on a skeleton of its own, with gaits made for its own legs, wings, fins or coils.
   * like: 'dog' | 'cat' | 'horse' | 'deer' | 'cow' | 'pig' | 'bear' | 'rabbit' | 'mouse' | 'lizard' (kind 'quad'), 'songbird' | 'crow' | 'duck' | 'hawk' | 'owl' | 'chicken' | 'heron' ('bird'), 'fish' | 'shark' | 'eel' | 'puffer' | 'angler' ('fish'), 'beetle' | 'ladybird' | 'ant' | 'bee' | 'butterfly' | 'dragonfly' | 'spider' ('insect'), 'dragon' | 'beast' | 'ogre' | 'imp' | 'blob' | 'serpent' ('monster').
   * And 15 more, only when named (a seed with kind 'quad' never draws them): 'lion' (a mane), 'tiger', 'leopard', 'wolf', 'fox', 'panda', 'zebra', 'giraffe', 'hippo', 'rhino' (nose horns), 'elephant' (trunk, tusks, fan ears), 'camel' (a hump), 'sheep', 'crocodile', 'monkey' (stands up).
   * No seed: the animal as the book shows it. A seed: its own build, coat, pattern and size, the same on every phone. kind alone: the seed picks which animal of that kind; neither: any creature at all.
   * Returns a Group, feet at y = 0 (a fish: its middle), facing +z: move(dt, speed, { fly, swim, turn }) each frame (the easy way: it picks and blends walk, trot, run, fly or swim for a speed in metres a second), or rig.play('eat') and rig.update(dt, { speed }) yourself; speeds (where each gait sits), bones, lod / see(camera, screenHeightPx), size (metres), look (what the seed chose), twin() (another of the very same creature, nearly free: a herd).
   * Poses by kind: 'idle', 'walk', 'run', 'attack', 'hurt', 'dead' everywhere; four legs add 'trot', 'eat', 'sit', 'jump'; birds 'fly', 'glide', 'hover', 'eat', 'sit', 'jump'; fish 'swim'; flying insects 'fly', 'hover'; a dragon and an imp 'fly', 'glide', 'hover'; an ogre and an imp every pose a person has; a serpent 'rear', 'swim'.
   * A shape this phone hasn't sculpted yet takes a few tenths of a second in the background: the app shows "Loading…" and makes the game again (make creatures in make() or reset()); it is then saved. Several kinds: creature.all([...]) first thing. Creatures of one shape share it whatever their colours and size.
   */
  creature: {
    (o?: CreatureOptions): CreatureT;
    /** The kinds: 'quad', 'bird', 'fish', 'insect', 'monster'. */
    readonly kinds: readonly string[];
    /** Every animal a creature can be like, and its kind: { dog: 'quad', owl: 'bird', ... }. */
    readonly likes: Readonly<Record<string, string>>;
    /** Several creatures at once, in the same order: everything that still needs sculpting is started together, so the app waits once. */
    all(list: CreatureOptions[]): CreatureT[];
    /** Starts sculpting whatever these creatures still need and makes the app wait if anything does; nothing otherwise. First thing in make(), before anything costly. */
    need(list: CreatureOptions[]): void;
    /** For tools and tests: resolves once creature(options) for each of these would come straight back. */
    ready(list: CreatureOptions | CreatureOptions[]): Promise<boolean>;
    /** Forgets every saved sculpt. */
    clear(): Promise<void>;
  };
  /**
   * A vehicle made in code (no model or texture files): a shell skinned over cross-sections from a few measures, in paint, glass, chrome and rubber, aged, with the parts that turn on their own pivots.
   * kind: 'car' (saloon, hatch, estate, sports, van, pickup, jeep, police, taxi, ambulance), 'truck' (flat, canvas, box, fire, tanker), 'tank' (medium, light, heavy), 'bus' (city, double, coach), 'bike' (road, sport, scooter, dirt), 'train' (steam, diesel; wagons van, open, flat, tanker, guard, coach), 'boat' (rowboat, motor, fishing, patrol), 'plane' (prop, biplane, twin, jet), 'helicopter' (light, police, medic).
   * Its nose points along -z, as gs.vehicles, gs.craft and World3D.vehicle push things. Each frame: move(dt, speed, { steer }) (wheels roll and steer, the body rocks on its springs, tracks run, propellers spin); or roll(d), steer(a), aim(turn, lift) yourself.
   * Physics: world.vehicle(car, car.chassis({ power: 14 })) for a car, a truck, a bus or a motorbike; a helicopter flies on a gs.craft.Hover; a boat rides a gs.craft.Boat or Floater, a plane a gs.craft.Plane (the vehicle is only the look).
   * A train: vehicle('train', { style: 'steam', cars: ['van', { style: 'open', load: 'coal' }, 'guard'] }) is the whole train; along(track, d) lays it on your rails, or fuse: true makes one that keeps to a straight line in a third of the draws.
   * 3,000 to 21,000 triangles and 4 to 24 draws each; made in about a tenth of a second or less on a desktop, and the same vehicle asked for again is a copy that shares its shapes and materials. Make them in make().
   */
  vehicle: {
    (kind: 'train', o?: VehicleOptions): TrainT;
    (kind?: 'car' | 'truck' | 'tank' | 'bus' | 'bike' | 'boat' | 'plane' | 'helicopter', o?: VehicleOptions): VehicleT;
    /** Schedule vehicle geometry on workers. Call vehicle() with the same options to build each ride. */
    prepare(recipes: Parameters<ModelsPart['vehicle']>[]): void;
    /** Every kind and its styles: { car: ['saloon', ...], truck: [...], tank, train, boat, plane }. */
    readonly kinds: Readonly<Record<string, readonly string[]>>;
  };
  /**
   * A weapon made in code (no model files), our own designs: 'pistol' | 'revolver' | 'smg' | 'shotgun' | 'rifle' | 'sniper' | 'launcher' |
   * 'grenade' | 'bat' | 'pipe' | 'wrench' | 'baton'. The right hand's grip at the origin, the muzzle towards -z (things swung: their length up +y),
   * points grip, fore (the left hand), muzzle, eject, sight, stock; userData.weapon { kind, hands, long, melee, length, upright }. A few draws each;
   * the same weapon asked for again shares its shapes. finish: the colour of its polymer parts. wield(person) holds it.
   */
  weapon(kind?: WeaponKind, o?: { finish?: string | null; metal?: string | null; seed?: number; shadows?: boolean; style?: 'round' | 'heater' | 'kite' | 'lance' | 'javelin' | 'harpoon' | null }): Loose & { points: Record<'grip' | 'fore' | 'muzzle' | 'eject' | 'sight' | 'stock', Loose | null> & { nock?: Loose }; wield(person: Loose): Wield;
    /** A bow's: draws it (k 0..1, or the string to a point in the world: the drawing hand); load(arrow) puts an arrow on the string. */ pull?(k?: number, point?: Loose): Loose; load?(arrow?: Loose | null): Loose; draw?: number; arrow?: Loose | null };
  /** The weapons there are. */
  readonly weapons: readonly WeaponKind[];
  /** A weapon in someone's hands: weapon.wield(person) or new Wield(person, weapon). */
  Wield: new (person: Loose, weapon: Loose) => Wield;
  /** Per-vertex curvature of a geometry (convex > 0, concave < 0) and how much each vertex faces up. */
  curvature(geometry: Loose): { curve: Float32Array; up: Float32Array };
  /** Props that move like they're alive: pop in, squash as they land, stretch as they are lifted, wobble when poked, swell and twist away, and bring()'s own small movements. A prop is its pivot (with its shape in a flexFor() group), or an object with it as `pivot`. */
  Springy: new (o?: { view?: Loose; fx?: Loose; feel?: Partial<ModelsPart['SPRINGY']>; sound?: Loose }) => {
    FEEL: ModelsPart['SPRINGY']; appear(p: Loose, delay?: number): void; land(p: Loose, amount?: number): void; lift(p: Loose): void; wobble(p: Loose, amount?: number): void;
    vanish(p: Loose, then?: (p: Loose) => void, delay?: number): void; life(p: Loose, o?: { still?: boolean }): Loose; stop(p: Loose): void; going(p: Loose): boolean; apply(p: Loose): void;
    update(dt: number, all?: Loose[]): void; readonly busy: number; sound: Loose;
  };
  /** How Springy's moves feel: springs (freq Hz, damp), kicks, lights at once, glow ({ i, reach } or null). */
  readonly SPRINGY: { size: { freq: number; damp: number }; squash: { freq: number; damp: number }; tilt: { freq: number; damp: number }; pop: number; land: number; lift: number; poke: number; bump: number; vanish: { freq: number; swell: number }; lights: number; glow: { i: number; reach: number } | null };
  /** Puts a thing (already centred on its pivot) in a group at the middle of its base, so it squashes onto what it stands on. size: its box size. */
  flexFor(pivot: Loose, thing: Loose, size: XYZ): Loose;
  /** The scale a squash value gives: taller and thinner above 0, flatter and wider below, about the same volume. */
  squashScale(q: number, k?: number): { y: number; xz: number };
  /** What the generator really made, in words: short ('a gold dragon') and text (colours and materials from its meshes, finish, parts, shape, what the maker could not make). read: generate.understood(words). */
  describe(thing: Loose, words: string, o?: { size?: Loose; read?: Loose; asked?: string }): { short: string; text: string };
  /** A colour's name ('gold', 'steel blue', 'light grey'), matched in OKLab. metal: name it as a metal. */
  colourName(hex: string, o?: { metal?: boolean | null }): string;
  /** Surface grain painted in code, for materials of your own: 'plaster', 'weave', 'brushed', 'ceramic'. { bumpMap, roughnessMap? }, shared. */
  surface(name: 'plaster' | 'weave' | 'brushed' | 'ceramic', o?: { repeat?: number[] }): { bumpMap: Loose; roughnessMap?: Loose };
  readonly SURFACES: readonly string[];
}
export interface CityPart {
  /**
   * A made-up city from a seed, in a gs.hd HDView (or any view with .scene and .cam). Call reset() from
   * your reset() and update(dt, player) each frame. Cars brake for what you pass to avoid().
   */
  City: (new (view: Loose, o?: { seed?: number; blocks?: number | [number, number]; style?: CityStyleName | Record<string, Loose>; side?: 'right' | 'left';
    /** The trees and grass: 'temperate' (round trees and pines), 'tropical' (palms, bushes; drier grass), 'wetland' (bald cypresses, bushes, olive grass); the style's own by default. kinds / parkKinds: your own weights of tree kinds ({ palm: 8, round: 2 }) for the streets / parks. */ climate?: CityClimate; kinds?: Record<string, number>; parkKinds?: Record<string, number>;
    /** The water side ('south' | 'north' | 'east' | 'west' | false) and its shore ('quay' | 'beach' | 'marina'): the style's by default. */ water?: 'south' | 'north' | 'east' | 'west' | false; shore?: 'quay' | 'beach' | 'marina';
    /** The water drawn as a gs.outdoors Sea (swell, surf up the beach, wet sand), or its options ({ waves, wind... }); default false: flat water. Either way city.water answers swimmers and boats. */ sea?: boolean | Loose;
    traffic?: number; people?: number; night?: number; /** A gs.sky.Sky: the city lights up as it darkens. Left out (and no night given): the Sky the game made. */ sky?: Loose; link?: boolean; lamps?: boolean; sound?: boolean; at?: { x: number; z: number } | null; detail?: number;
    /** Rooms behind every window (default true). */ rooms?: boolean; /** Every building's own front door in its street wall, shut, that city.door() swings and gs.city Interiors opens onto a room (default true). */ doors?: boolean; /** Real cars (default: on a Next Gen view). */ fleet?: boolean; /** Sculpted people as one crowd (default: on a Next Gen view). */ crowd?: boolean; /** People seen close cost less (default false): the full people nearest the camera, officers on foot and drivers pulled from cars stay at the middle level of detail, without planted steps, breathing and idle shifts, and calm ones are posed every other frame. For a game short of frame time. */ lean?: boolean; /** 1 caps the street crowd at its middle mesh. Combine with lean to skip preparing the unused close mesh. */ crowdLod?: 0 | 1; /** Street and park trees on a Next Gen view (default 'plain'): 'plain' turns each grown tree into its plain low shape past 70 m (and an ash into a thinner one past 20 m); 'grown' keeps the grown tree at every distance, simpler copies of it far off (fewer triangles, fewer but bigger leaves), so no tree changes into another as you near it. Costs more triangles far away. */ trees?: 'plain' | 'grown'; /** The budget governor may thin this city on a Next Gen view (default true): when the frames fall behind, before any of the picture gives, fewer of its people and cars (the far ones, out of sight), street lamps lit nearer round the player, and the far cars' copies without shadows; all of it back as the frames have room again. Not a big city's districts. */ shed?: boolean;
    /** A wet night on a Next Gen view (default on): water running in the gutters once the street is wet through, steam out of the drains at night (more when wet; the budget governor may turn it off); false: neither; { gutters, steam } for one. */ wet?: boolean | { gutters?: boolean; steam?: boolean };
    /** Neon tubes and lit shop signs light what is round them at night (default: on WebGPU, where the lights are clustered; true: on WebGL too, where they take the few lights from the street lamps; false: they only glow). */ signs?: boolean;
    /** The weather the city is out in (default: the gs.sky Weather the game made): its gutters and steam read it, and its full people are watched for rain. */ weather?: Loose;
    /** Umbrellas up over a little over half the people walking or waiting in the rain (Next Gen, with the crowd; default true). */ brollies?: boolean;
    /** What each district sells, made by gs.models.generate a piece a frame and set out on its market stalls' trays and on stands in front of its shops, with its shop signs' names to go with it (default false; needs dress). Call gs.models.generate.load() in make() so the card waits for what makes them. */ wares?: boolean;
    /** What hangs over a busy street, by the city's style (default true; needs dress): blade signs down the walls over the shopfronts, box signs on the floors above, boards over the shops and billboards on the flat roofs on iron legs (made-up words and brands, lit at night, the neon and billboards lighting the street as lamp spots), bundles of cables strung wall to wall, and strings of bulbs and paper lanterns across the narrow streets, glowing at night. A hillside packs every shopfront and narrow street; a downtown has fewer; a suburb none; fewer on a slower phone. false keeps the street as it was. */ street?: boolean;
    /** Its light in the night sky over it: the gs.sky Sky it follows glows over the streets (the horizon, haze and clouds) and the fill light takes that colour, so the street between lamps is dark blue, not black. Default on a Next Gen view; false: none; or { colour, amount, fill, ground } (Sky cityGlow). */ glow?: boolean | { colour?: string; amount?: number; fill?: number; ground?: string };
    /** How many of the nearest people are full people (gs.models humans with Reactions; default by the machine: 3 on a fast phone, 20 on a PC or the Ally; the budget governor's 'full people' thins them). */ full?: number;
    /** Allow distant off-camera walkers to skip at most one pose. Default false. Movement and reactions keep their usual schedule. */ farPoses?: boolean;
    /** Street dressing and depth on the fronts (ledges, balconies, shop signs with made-up names, kerbs, drains, name signs, bins, wires, roof huts...; default true). */ dress?: boolean;
    /** Parked cars along the kerbs wide enough for them, solid to collide() (default: on a Next Gen view). */ parked?: boolean;
    /** The ground painted round the camera with no repeats (patches, cracks and tar lines in the asphalt, slabs in a bond, stains, oil under parked cars, skid marks), read in place of the tiled ground pictures (default: on a Next Gen view). */ paint?: boolean;
    /** What the street walls wear: posters between the ground floor's windows, made-up tags, damp streaks, grime at the foot (default true). */ walls?: boolean;
    /** The city to the horizon: stand-ins past the streets in its colours (true: out to 6 km, or metres), lit windows and far street lights at night, land with hills to 10 km, and its skyline: a business district off the water where the blocks climb round landmark towers (stepped, spired, crowned with light, twins; six for a downtown, none for a suburb), lit boards on the taller roofs facing the city and red lights on the tallest tops, the masts' blinking; raises the camera's far to 10.8 km; needs thin air to be seen (default false). */ far?: boolean | number;
    /** Its buildings and far skyline given to the view's distance field (v.distanceField: far soft shadows, deep streets' shade and bounce light on a PC or the Ally, WebGPU; default true; it turns the field on unless the game set v.distanceField). */ shapes?: boolean;
    /** Metres from the player within which the blocks are built (600); past it they are let go and stand as lit boxes, so a big city's memory stays bounded (less while the phone is short of memory; Infinity keeps all). */ keep?: number;
    /** Where the city's middle is, [x, z] (a moved city is the same city, moved: districts side by side). */ centre?: [number, number] | null; [style: string]: Loose }) => CityWorld) & { readonly folk: Loose[]; prepareOpening(looks: Loose[], styles: CityStyleName[], crowd?: { lean?: boolean; crowdLod?: 0 | 1 }): void };
  /**
   * One big city of districts side by side (a downtown, an old town, suburbs, a harbour on the south edge with the sea past it),
   * joined by roads across open land. Only the districts near the player are made (each a City), a few milliseconds a frame as
   * the player comes near, and let go once well past; the rest stand as lit boxes, and with { far } the city goes on to the horizon.
   * The districts share one crowd of people, one ground painter and one set of lamps. update(dt, player) each frame.
   */
  Metro: new (view: Loose, o?: { seed?: number; /** How many (4), or styles, or { style, blocks, seed, name }; the first is the middle. */ districts?: number | (string | { style?: string; blocks?: number | [number, number]; seed?: number; name?: string; [style: string]: Loose })[];
    /** [least, most] metres of land between districts ([120, 240]). */ between?: [number, number];
    /** 'south' (the harbours, marinas and beaches along the south edge, the sea past them) or 'bay' (the marinas and harbours along the mainland's east side facing a bay, the beaches out on an island across it facing the open sea, reached by causeways that boats pass under). */ coast?: 'south' | 'bay'; /** Metres across the bay (420). */ bay?: number;
    /** The climate of the land and of every district that has none of its own (its style's, else this). Its hills by default: tropical .1, wetland 0. */ climate?: CityClimate; /** The water drawn as one gs.outdoors Sea (as City's). */ sea?: boolean | Loose; /** Metres from a district within which it is made (380). */ live?: number; /** ms a frame spent making one (3). */ budget?: number;
    /** How hilly the land between and round the districts is, 0..1 (.5; districts stay level). */ hills?: number; /** A river down the gap between the first two districts, bridged (true). */ river?: boolean;
    /** A highway round the whole city on piers, with a slip road to each district it can reach (true). */ highway?: boolean;
    /** Grid spacing in metres for the land mesh between districts (6). */ landCell?: number;
    side?: 'right' | 'left'; at?: { x: number; z: number } | null; keep?: number; far?: boolean | number; night?: number; sky?: Loose; lamps?: boolean; sound?: boolean; traffic?: number; people?: number; paint?: boolean; crowd?: boolean; lean?: boolean; crowdLod?: 0 | 1; link?: boolean; [option: string]: Loose }) => CityMetro;
  /** A driving route across a plan's roads (from layout()), with no 3D: as City.route(). */
  routeOn(plan: CityPlan, a: { x: number; z?: number; y?: number }, b: { x: number; z?: number; y?: number }): { points: [number, number][]; path: Loose; length: number; nodes: CityPlan['nodes'] };
  /** The nearest point in a lane of a plan's roads: as City.road(). */
  roadOn(plan: CityPlan, x: number, z: number): { x: number; z: number; heading: number; edge: Loose; lane: number; s: number; d: number };
  /**
   * Finding the way round a City or a Metro: a route to where the player is going that follows them (worked out again when
   * they leave it), the next turn, markers (a game's own, and those of anything watched, such as gs.missions Jobs), a minimap
   * that turns with the player, a full map to pan, zoom and tap for a waypoint, and the way shown on the road in 3D.
   */
  Gps: new (city: CityWorld | CityMetro, o?: { /** Metres off the route before it is worked out again (18). */ off?: number; /** Seconds between routes worked out anyway (0). */ every?: number; /** Metres a target moves before it is (25). */ moved?: number; /** Metres from the end that count as there (14). */ arrive?: number; /** Degrees that count as a turn (30). */ turn?: number; /** Draws a marker's icon: gs.icons.icon. */ icon?: ((c: CanvasRenderingContext2D, name: string, x: number, y: number, size: number, o?: Loose) => void) | null; colour?: string }) => CityGps;
  /** Where a big city's districts go, as plain numbers (no view). */
  metroPlan(o?: { seed?: number; districts?: Loose; between?: [number, number]; side?: 'right' | 'left'; coast?: 'south' | 'bay'; bay?: number; climate?: CityClimate; [style: string]: Loose }): { districts: CityDistrict[]; bounds: { x0: number; x1: number; z0: number; z1: number }; /** The bay and the open sea round the island (coast: 'bay'), else null. */ waters: { x0: number; x1: number; z0: number; z1: number; name: 'bay' | 'sea' }[] | null };
  /**
   * The police and the wanted level for a City or a Metro (the chase goes on across districts, causeways and the highway): crimes seen by police (counted at once) or by people in the street
   * (phoned in a few seconds later, if nobody stops them), stars 0..5, police cars that come with sirens and chase,
   * ram (3 stars), cut you off and park roadblocks across the road ahead (4 stars) where it guesses you will turn,
   * officers on foot, a search when they lose sight of you, and busted or escaped. The tactics are a Tiny Brain
   * (gs.brains Brain + Wave: each police car an experiment) taught by rules at first, that learns what makes a chase
   * exciting for this player and holds their escape rate near half; a Predict learns which way they turn.
   * A car taken (a 'carjack' event, from cars.take) is a crime by itself: theft, or cop for a police car.
   * Options: max stars (5), cars (most police cars at once), officers (people on foot; Next Gen), brains (false:
   * the rules alone), sight (metres a police car sees by day, 70).
   */
  /**
   * The police. From two stars officers who get out are armed (Health, a gs.combat gun, gs.characters Reactions; a gs.tactics Squad
   * takes cover and flanks) and fire at the player; from three a helicopter comes (its searchlight on the player by night, keeping
   * them seen); on the water police launches come after a player in a boat or swimming. Tiny Brains choose how the helicopter and
   * the launches close in (brains), learning from escapes and busts like the cars' brain.
   */
  /**
   * Action hijack: a car alongside the one you drive (beside, going your way at about your speed, a moment) is ready; jump(me)
   * leaps onto its roof, you hold on (hold() on each tap) while it swerves, and swing in: the car is taken (city.cars.take,
   * driver in it) and said in events as { kind: 'hijacked', car, vehicle }; a grip that runs out throws you off ({ kind:
   * 'fell', why, at, vel }). While busy, pos, yaw, pose (gs.poses carLeap, roofHold, swingIn) and at place the person.
   * me: { x, z, heading, speed, wid?, len? } (heading as the city's: 0 drives +z).
   */
  Hijack: new (city: CityWorld | CityMetro, o?: { reach?: number; ahead?: number; match?: number; steady?: number; leap?: number; roof?: number; into?: number; grip?: number; by?: string }) => {
    target: Loose | null; side: number; ready: boolean; readonly busy: boolean; state: 'drive' | 'leap' | 'roof' | 'in'; pos: P3; yaw: number; pose: string | null; at: number; grip: number;
    events: { kind: string; car?: Loose; vehicle?: Loose; why?: string; at?: P3; vel?: P3; speed?: number }[]; stats: { jumps: number; hijacked: number; fell: number };
    update(dt: number, me: Loose): unknown; jump(me: Loose): boolean; hold(k?: number): unknown; alongside(me: Loose): Loose | null;
  };
  /**
   * Ram: hit(side) shoves the car you drive across (-1 left, 1 right; 0 a shunt from behind) for time s at push m/s (shift:
   * that move, for your car to add); a car of the traffic met on that side is knocked off its line (city.cars.crash) and
   * said in events as { kind: 'rammed', car, power, side }. cool s between shoves; aim(me, side) the car a shove would meet.
   */
  Ram: new (city: CityWorld | CityMetro, o?: { push?: number; time?: number; cool?: number; reach?: number; power?: number; by?: string }) => {
    readonly busy: boolean; shift: { x: number; z: number }; side: number; events: { kind: string; car: Loose; power: number; side: number }[]; stats: { shoves: number; rammed: number };
    hit(side?: number): boolean; update(dt: number, me: Loose): unknown; aim(me: Loose, side: number): Loose | null;
  };
  Wanted: (new (city: CityWorld | CityMetro, api?: Loose | null, o?: { max?: number; cars?: number | null; officers?: boolean; brains?: boolean; sight?: number;
    /** Officers armed from two stars (true). */ armed?: boolean; /** The police helicopter at three stars and up (true). */ air?: boolean; /** Police launches on the water (true). */ water?: boolean }) => {
    stars: number; heat: number; seen: boolean; /** Seconds the police still know where you are after losing sight (a radio call). */ know: number;
    /** Where they search while you are out of sight ({ x, z, r }), else null. */ search: { x: number; z: number; r: number } | null;
    /** Seconds until you are clear, out of sight. */ left: number; /** 0..1: how close to being caught (stopped near police). */ busting: number;
    units: WantedUnit[]; officers: Loose[]; /** 0..1: the brain's skill dial (follows this player's escape rate). */ readonly skill: number; readonly escapeTime: number;
    /** Back to no stars and no police (in reset(), after city.reset()). */ reset(): Loose;
    /**
     * 'stars' (stars, was), 'seen' (at), 'lost' (last seen), 'busted', 'escaped', 'call' ({ at, about }), 'block' (unit);
     * 'shot' ({ by, from, to, dir, hit, damage, kind }: an officer or a launch fired at the player; hit: it struck them, damage is the game's to take off),
     * 'heli' and 'boat' (one arrived), 'officer down' (officer), 'heli down' and 'boat down' (shot down or wrecked).
     */
    on(name: 'stars' | 'seen' | 'lost' | 'busted' | 'escaped' | 'call' | 'block' | 'shot' | 'heli' | 'boat' | 'officer down' | 'heli down' | 'boat down' | string, fn: (...a: Loose[]) => void): Loose;
    /** The player fires: the first officer, helicopter or launch along the line within range (not through walls) is hit (officers: head shots twice), and it counts as shooting at the police. What was hit, or null. */
    shoot(from: P3, dir: P3, o?: { damage?: number; range?: number }): { kind: 'officer' | 'helicopter' | 'boat'; target: Loose; point: P3; d: number; head?: boolean } | null;
    /** Hurts one officer (from the game's own blast, car or fists). */ hitOfficer(o: Loose, damage: number, at?: P3 | null, from?: P3 | null): void;
    /** The police helicopter while it is out: craft (gs.craft Hover), model, tactic, down. */ readonly heli: { craft: Loose; model: VehicleT; tactic: string; down: boolean; arrived: boolean } | null;
    /** The police launches out now: craft (gs.craft Boat), model, tactic, down. */ readonly boats: { craft: Loose; model: VehicleT; tactic: string; down: boolean }[];
    /** Its Tiny Brains, to save (brain.save()) or look into: the cars' tactics, the turn guesser, the helicopter's and launches' support brain, the squad's coach. */
    readonly brains: { cars: Loose | null; turns: Loose | null; support: Loose | null; squad: Loose | null };
    /** The player did something: 'police' (seen by them), 'reported' (a witness will phone it in) or 'unseen'. Weight with o.weight, else CRIMES[kind]. */
    crime(kind: 'speeding' | 'crash' | 'wreck' | 'theft' | 'fight' | 'hit' | 'cop' | 'shots' | string, at: { x: number; z?: number; y?: number }, o?: { weight?: number }): 'police' | 'reported' | 'unseen';
    /** Straight to a number of stars (0 clears them). */ set(stars: number): Loose;
    /** Seen now, at a point (a sighting called in). */ seenNow(at: { x: number; z: number; vx?: number; vz?: number }): void;
    /** Once a frame after city.update(): the player, and their World3D body so the crashes and knocks it causes count by themselves. */
    update(dt: number, player: { x: number; z: number; heading: number; v: number; car?: boolean; body?: Loose; /** Height (on foot, for shots and the water). */ y?: number; /** In a boat / in the water: police launches come. */ boat?: boolean; swim?: boolean }): Loose;
    /** Can a police car or officer see this point? */ policeSee(p: { x: number; z?: number; y?: number }, r?: number | null): boolean;
    /** The road out of the player's next junction they are likely to take, d metres along it (on a Metro's roads between, d metres on along the road: road, s). */ ahead(d?: number): { x: number; z: number; y?: number; heading: number; edge?: Loose; road?: CityRoad; s?: number; turn: 'left' | 'straight' | 'right'; node?: Loose } | null;
  }) & { /** Resolves when the officers are sculpted (tools and tests). */ ready(): Promise<unknown>; readonly looks: Loose[];
    /** Plan patrol vehicles on workers before constructing the city. */
    prepareVehicles(o?: { air?: boolean; water?: boolean }): void };
  /** How bad each crime is, in heat (stars at 1, 4, 9, 16 and 26 heat). */
  CRIMES: Record<string, number>;
  /**
   * The rooms behind the city's front doors (a City, or every district of a Metro): walk up to one and the room behind it is
   * made, a few pieces a frame (a corner shop, a diner, a bar, a front room, an office lobby, a warehouse); once it is made the
   * door swings open as the player comes to it and they walk straight in, with no loading and no cut. city.collide() keeps a
   * walker inside it, and with a World3D its walls and furniture are bodies. Make it in make() (its materials are made then),
   * update(dt, player) each frame after the city's update.
   */
  Interiors: new (city: CityWorld | CityMetro, o?: { /** A World3D for the rooms' bodies (the game's own, if left out; false for none). */ world?: Loose | false | null; /** Metres from a door within which the room behind it is made (22). */ reach?: number;
    /** Which room is behind a door: a name from INSIDE_KINDS, or null for a door that stays shut (default roomKind). */ kinds?: ((b: CityBuilding) => string | null) | null;
    /** The doors open by themselves as the player comes to a made room (true; false: the game opens them with city.door(b, 1)). */ auto?: boolean; /** ms a frame for making a room (2). */ budget?: number; seed?: number; link?: boolean;
    /** People in the rooms on a Next Gen view (true, or how many patrons): a keeper behind the counter and patrons sat or stood about, as many as ROOM_PEOPLE for the phone. */ people?: boolean | number;
    /** Called as the player comes into a room / goes out of it (as on('enter') and on('leave')). */ onEnter?: (room: CityRoom) => void; onLeave?: (room: CityRoom) => void }) => CityInteriors;
  /** How many patrons a room gets on a top, mid and low phone. */
  ROOM_PEOPLE: { top: number; mid: number; low: number };
  /** The plan of the room behind building b's door, as plain numbers (no view); the same every time for a building. */
  roomPlan(b: CityBuilding, o?: { kind?: string | null; seed?: number }): CityRoomPlan | null;
  /** The kind of room behind a door when none is chosen: shops a store, a diner or a bar, houses a home, sheds a warehouse, the rest a lobby. */
  roomKind(b: CityBuilding): string;
  /** The room kinds and their most [width, depth] in metres. */
  INSIDE_KINDS: Record<string, [number, number]>;
  /** What a police car can do: chase, ram, cutoff, block, hang. */
  TACTICS: string[];
  /**
   * A gs.town plan built in a Next Gen view: its buildings, a castle's walls, towers and gate, the square's well and stalls, torches by the doors, roads and fields, solid in the
   * game's World3D (found by itself). Windows glow and torches light the streets at night, following the game's Clock or Sky (found by themselves). update(dt) each frame.
   */
  Town: new (view: Loose, o?: { plan?: TownPlan | TownPlanOptions; seed?: number; kind?: 'village' | 'castle'; houses?: number; name?: string; ground?: (x: number, z: number) => number; world?: Loose | false; floor?: boolean; clock?: Loose; sky?: Loose; lamps?: boolean; materials?: { road?: Loose; square?: Loose; field?: Loose; grass?: Loose }; link?: boolean }) => Town3D;
  /** The plan alone, as plain numbers (no 3D): for a map, a route or your own drawing. */
  layout(o?: { seed?: number; blocks?: number | [number, number]; style?: string | Record<string, Loose>; side?: 'right' | 'left'; climate?: CityClimate; /** Blocks, streets, kinds and heights laid out by hand (the rest from the style and seed). */ hand?: CityHandPlan; [style: string]: Loose }): CityPlan;
  /** How high a plan's ground is at x, z (no kerb): 0 in a flat city, the slope of a hillside (plan.hill). */
  groundAt(plan: CityPlan, x: number, z: number): number;
  /** City styles (copy one and change it: { ...STYLES.oldtown, floors: [2, 4] }). hillside: a dense harbour hill of tall narrow towers, terraced streets climbing from the water, alleys, a night market under awnings and roofs close enough to cross. beach: pastel art-deco hotels lit with neon at night, a palm promenade and a sandy beach with parasols, loungers and lifeguard huts down into the surf; marina: towers on a quay with piers and berths for boats; glades: a low wetland town round ponds with reeds and bald cypresses. */
  STYLES: Record<CityStyleName, Record<string, Loose>>;
  /** The climates: what grows in the streets and parks, and the colour and hills of the land round. */
  CLIMATES: Record<CityClimate, { street: Record<string, number>; park: Record<string, number>; grass: string; hills: number }>;
  /** Facade looks: kind, wall, trim, glass, win (window width m), floor (storey m), lit, warm. */
  FACADES: Record<string, Record<string, Loose>>;
}
export interface CityDistrict { name: string; style: string; plan: CityPlan; rect: { x0: number; x1: number; z0: number; z1: number }; harbour: boolean; /** The City while it is made, else null. */ city: CityWorld | null }
/** A road between two districts: points along it every few metres, from junction `from` of district a to junction `to` of b. */
/**
 * A road between districts, a slip road (ramp: from a district to beside the highway, b the highway marker, ringS and join where and
 * which way it joins) or the highway itself (ring, loop). y: its height at each point; kind: 0 on the land, 1 a bridge, 2 a tunnel,
 * 3 the cutting before a tunnel; bridges and tunnels: their stretches in metres along it.
 */
export interface CityRoad { id: number | string; a: CityDistrict | Loose; b: CityDistrict | Loose; from: Loose; to: Loose; points: [number, number][]; at: number[]; len: number; width: number; lanes: number; speed: number;
  y: Float32Array; kind: Uint8Array; bridges: { s0: number; s1: number }[]; tunnels: { s0: number; s1: number }[]; ring?: boolean; loop?: boolean; median?: boolean; ramp?: boolean; ringS?: number; join?: 1 | -1 }
export type CityStyleName = 'downtown' | 'oldtown' | 'harbour' | 'suburb' | 'beach' | 'marina' | 'glades' | 'hillside';
export type CityClimate = 'temperate' | 'tropical' | 'wetland';
export interface CityMetro {
  /** The water of every district and between them (rivers, the bay, the sea), as one: what swimmers, boats and the rain find. Null with no water. */ water: CityWater | null; /** With { sea }: the gs.outdoors Sea drawn for it. */ sea: Loose | null;
  districts: CityDistrict[]; connectors: CityRoad[]; bounds: { x0: number; x1: number; z0: number; z1: number }; start: { x: number; z: number }; night: number;
  /** The highway round the city (null with highway: false), and the slip roads up to it. */ ring: CityRoad | null; ramps: CityRoad[];
  /** The land and roads between the districts: river { axis, c, from, to }, landAt(x, z), natural(x, z) (before the roads), hills(x, z), near(x, z, reach) the nearest road point, roads (every one), traffic (its cars: list). */
  ways: { river: Loose; roads: CityRoad[]; landAt(x: number, z: number): number; natural(x: number, z: number): number; hills(x: number, z: number): number; near(x: number, z: number, reach?: number): { d: number; road: CityRoad; s: number; x: number; y: number; z: number; lateral: number } | null; traffic: { list: Loose[] } | null };
  /** Lamp spots lit by day and by night in every district (gs.city Interiors sets them). */ indoor: { x: number; y: number; z: number; col?: string; i?: number; reach?: number }[] | null;
  /** The made districts. */ readonly cities: CityWorld[]; /** The made district the player is in, or null on the roads between. */ readonly city: CityWorld | null;
  /** The district being made a step at a time, or null. */ making: CityDistrict | null;
  /**
   * Every car of the city, as a City's cars: each made district's traffic, the cars on the roads between (the connectors, slip roads
   * and highway: they pull over for sirens, crash into World3D bodies after solid(world), and come back further on), and the big city's
   * own cars (add({ police }) or keep, chase, crash): those drive on across districts, causeways and the highway and are not lost when
   * the district they were in is let go. A car keeps its object when it moves between them. owner(car) says whose it is.
   */
  cars: Omit<CityWorld['cars'], 'take' | 'near'> & {
    near(p: { x: number; z?: number; y?: number }, r: number, o?: { parked?: boolean; police?: boolean; moving?: boolean }): CityCar[];
    /** Any car: a district's moving or parked one, a car on the roads between, a police car. A 'carjack' event, which Wanted hears. */
    take(car: CityCar, o?: { driver?: boolean; by?: Loose }): VehicleT | null;
    /** Whose a car is: a district's traffic, the big city's own (roam), 'ways' (the roads between), or null. */ owner(car: CityCar): Loose | 'ways' | null;
    /** The big city's own cars (police, chases, crashes on the roads between). */ roam: CityWorld['cars'];
    /** Police cars with sirens on, last frame: the traffic of every district and the roads between pull over for them. */ readonly sirens: CityCar[];
  };
  /** Every made district's people, as a City's (near and witness nearest first across districts). */ people: CityWorld['people'];
  /** What happened last frame in every made district and on the roads between (crashes, wrecks, carjacks, calls...). */ events: CityEvent[];
  /** Adds something that happened: to the made district at e.at, else to the big city's own, for everything that reads events next frame. */ event(e: CityEvent): CityMetro;
  /** What hears the city's sounds: the district's Ears, or the big city's own on the roads between. */ readonly ears: Loose | null;
  /** The plan (a district's) a road edge belongs to, or null. */ planOf(edge: Loose): Loose | null;
  /**
   * The player somewhere else at once (a second lead, a taxi ride, a cutscene): the districts far from there are let go first
   * (a half made one too), then the ones there are made now (under a fade or loading screen), and with reset (true) the traffic and people
   * start afresh. The shaders of every district were built when the Metro was made, so none are built in play.
   */
  switchTo(at: { x: number; z?: number; y?: number }, o?: { reset?: boolean }): CityMetro;
  update(dt: number, focus?: { x: number; z?: number; y?: number }): CityMetro; reset(focus?: { x: number; z: number }): CityMetro;
  /** Makes now every district the player at `at` wants (from reset(), under the loading screen). */ prepare(at?: { x: number; z?: number; y?: number }): CityMetro;
  districtAt(x: number, z: number, margin?: number): CityDistrict | null;
  /** A driving route across districts and the roads between: as City.route(), plus its legs in order. */
  route(a: { x: number; z?: number; y?: number }, b: { x: number; z?: number; y?: number }): { points: [number, number][]; path: Loose; length: number; legs: ({ district: CityDistrict; from: Loose; to: Loose } | { road: CityRoad; from: number; to: number })[] } | null;
  /** The nearest point in a lane: as City.road(), plus district, or road (between districts) with back (driving from its second district); heading (radians) picks the side going that way. */
  road(x: number, z: number, heading?: number | null): Loose;
  /** A point s metres along a road between districts, a slip road or the highway { x, y, z, dx, dz, kind, grade }, and the middle of its lane k (back: driving from its second end). */
  along(r: CityRoad, s: number, out?: Loose): { x: number; y: number; z: number; dx: number; dz: number; kind: number; grade: number }; lanePos(r: CityRoad, k: number, s: number, back?: boolean, out?: Loose): { x: number; y: number; z: number; dx: number; dz: number; grade: number };
  /** The ground at x, z: in a district as City.ground(); between them the road or the land, under height y when given (under a bridge, the land; in a tunnel, the road). */
  ground(x: number, z: number, y?: number): number;
  /** The height of the road at x, z (on a bridge its deck, in a tunnel its floor), else the land: for things drawn on the road. */ roadY(x: number, z: number): number;
  avoid(p: { x: number; z?: number; y?: number }, r?: number): CityMetro; buildingAt(x: number, z: number): CityBuilding | null;
  collide(p: { x: number; z?: number; y?: number }, r?: number, y?: number): CityBuilding | Loose | null; ray(from: P3, dir: P3, far?: number): { point: P3; normal: P3; dist: number; building: CityBuilding } | null;
  /** A spot in a made district (in: its name), or for 'street' also a lane of the roads between ({ x, y, z, heading, road, lane, s, back }). */
  spot(kind?: 'door' | 'rooftop' | 'corner' | 'street' | 'pavement' | 'park', o?: { in?: string; near?: { x: number; z?: number; y?: number } | null; min?: number; max?: number; rnd?: () => number }): CitySpot | null;
  occluders(near?: { x: number; z?: number; y?: number } | null, r?: number): { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number }[]; walls(): Loose[];
  /** Solid in a World3D: the ground, and each made district as City.solid() (one made later is made solid as it is made). */ solid(world: Loose, o?: { furniture?: boolean; parked?: boolean; cars?: number; people?: number; within?: number }): CityMetro;
  drawMap(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, o?: { at?: { x: number; z?: number; y?: number }; range?: number; turn?: number; colours?: Partial<Record<'road' | 'block' | 'park' | 'building' | 'water' | 'land', string>> }): void;
  mapPoint(p: { x: number; z?: number; y?: number }): [number, number];
  dispose(): void;
}
/** Something to find: at (a point, or a thing that moves, read each frame), kind ('target', 'waypoint', 'job', 'shop', 'danger', 'friend', 'home', or your own), text, icon (a gs.icons name), pinned (held at the minimap's edge when off it; the first pinned one is where the route goes with nothing else set). */
export interface CityMarker { at: { x: number; y?: number; z?: number }; kind?: string; text?: string; icon?: string; pinned?: boolean; colour?: string; [k: string]: Loose }
export interface CityGps {
  route: { points: [number, number][]; path: Loose; length: number; at: number[]; turns: { s: number; x: number; z: number; turn: 'left' | 'right'; angle: number }[]; to: { x: number; z: number } } | null;
  /** Metres to go along the route; how far along it the player is (s); there yet. */ left: number; s: number; arrived: boolean;
  /** The next thing to do: turn left or right, keep on to the end, or arrived; in metres, and where. */ next: { turn: 'left' | 'right' | 'arrive'; in: number; at: { x: number; z: number } } | null;
  /** The player's own waypoint (set by tap() on the full map), or null. */ waypoint: CityMarker | null; markers: CityMarker[]; readonly target: { x: number; z?: number; y?: number } | null; readonly opened: boolean;
  /** How many routes it has worked out. */ routes: number;
  to(target: { x: number; z?: number; y?: number } | null): CityGps; add(m: CityMarker): CityMarker; remove(m: CityMarker): CityGps; clear(): CityGps;
  /** Also shows the markers of something else, read each frame: an array, or anything with .markers (gs.missions Mission or Jobs). */ watch(source: CityMarker[] | { markers: CityMarker[] }): CityGps; unwatch(source: Loose): CityGps; all(out?: CityMarker[]): CityMarker[];
  reroute(): void;
  /** Once a frame: player { x, z } (or a car's x, y) and its heading (radians, atan2(dx, dz)) to turn the minimap. */ update(dt: number, player: { x: number; z?: number; y?: number; heading?: number }, heading?: number): CityGps;
  /** The point d metres along the route ahead of the player (an arrow over the car). */ ahead(d?: number, out?: Loose): { x: number; z: number } | null;
  /** The minimap: streets round the player in a circle that turns with them, the route, markers (pinned ones held at the edge), the player's arrow. */
  mini(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, o?: { range?: number; turn?: 'heading' | 'north' | number; round?: boolean; route?: boolean; colours?: Record<string, string> }): Loose;
  /** The full map, north up: open() (it starts on the player), then map() each frame; pan(dx, dy), zoom(f, x, y) from your gestures, tap(x, y) for a waypoint (again on it clears it). */
  open(range?: number): CityGps; close(): CityGps; map(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, o?: { colours?: Record<string, string> }): Loose;
  pan(dx: number, dy: number): CityGps; zoom(f: number, x?: number, y?: number): CityGps; tap(x: number, y: number): CityMarker | null; pointAt(x: number, y: number): { x: number; z: number } | null;
  /** Draws one marker at a canvas point. */ mark(c: CanvasRenderingContext2D, m: CityMarker, x: number, y: number, size: number): void;
  /** The way on the road ahead in a view, as glowing arrows; hide() takes it away. */ show(view: Loose, o?: { reach?: number; width?: number; colour?: string; opacity?: number }): CityGps; hide(): CityGps;
  dispose(): void;
}
export interface CityInteriors {
  /** The room the player is in, or null. */ room: CityRoom | null; /** True on the frame the player came in / went out. */ entered: boolean; left: boolean;
  /** Made rooms, by name. */ rooms: Map<string, CityRoom>;
  /** The nearest front door to p within r (6): its building, door, city, and room once made (ready). */
  near(p: { x: number; z?: number; y?: number }, r?: number): { building: CityBuilding; door: CityDoorway; city: CityWorld; room: CityRoom | null; ready: boolean } | null;
  /** The made room p is in, or null. */ at(p: { x: number; z?: number; y?: number }): CityRoom | null;
  /** Once a frame, after the city's update: makes the room behind the nearest door, opens and shuts the doors, says where the player is. */
  update(dt: number, player: { x: number; z?: number; y?: number }): this;
  /** 'enter' and 'leave' (room) as the player comes in and goes out; 'made' (room) once a room and its people are made. */
  on(name: 'enter' | 'leave' | 'made' | string, fn: (room: CityRoom) => void): this;
  dispose(): void;
}
export interface CityWorld {
  plan: CityPlan; group: Loose; seed: number; start: CitySpot; t: number;
  /** The city's water (its shore and ponds) as one thing that swimmers, boats and the rain find; a Metro's district: the Metro's. Null with none. */ water: CityWater | null; /** With { sea }: the gs.outdoors Sea drawn for it. */ sea: Loose | null;
  /** With { far }: the city to the horizon (stand-ins, far lamps and land), else null. */
  far: { count: number; lampCount: number; readonly triangles: number; readonly draws: number; group: Loose } | null;
  /** 0 day .. 1 night: windows, shop signs, street lamps and car lights. Follows sky.night when made with { sky }. */
  night: number;
  /** The traffic: cars that keep to their lanes, change lanes, overtake, swerve round what is in the way, pull over for sirens, and crash. */
  cars: { list: CityCar[];
    /** Cars within r, nearest first: o.parked adds the kerbside parked cars ({ parked: true }), police: false leaves police cars out, moving: false only parked ones. */
    near(p: { x: number; z?: number; y?: number }, r: number, o?: { parked?: boolean; police?: boolean; moving?: boolean }): CityCar[];
    /** Whether a car is this traffic's (one taken, removed or handed to another district is not). */ has(car: CityCar): boolean; hit(p: { x: number; z?: number; y?: number }, r?: number): CityCar | null; bump(car: CityCar, seconds?: number): CityCar;
    /** Counts since the city was made: laneChanges, swerves, overtakes, yields, crashes, wrecks, dodges. */ stats: Record<'laneChanges' | 'swerves' | 'overtakes' | 'yields' | 'crashes' | 'wrecks' | 'dodges', number>;
    /** A car of the game's own (a police car, a getaway car) in the nearest lane to x, z (or edge, lane, s); keep: never sent elsewhere when far. Null when there is no room. */
    add(o?: { x?: number; z?: number; edge?: Loose; lane?: number; s?: number; style?: number; colour?: string; police?: boolean; keep?: boolean }): CityCar | null;
    remove(car: CityCar): Loose;
    /** Off its lanes after a target ({ x, z }, a car or the player, read each frame): pursue (keep metres behind), ram, go, flee, block (parks across the road there, facing face); along the roads, round the traffic, slowing for corners. */
    chase(car: CityCar, target: { x: number; z?: number; y?: number; [k: string]: Loose }, o?: { how?: 'pursue' | 'ram' | 'go' | 'flee' | 'block'; top?: number; keep?: number; face?: number; siren?: boolean }): CityCar;
    /** Back into the traffic (it finds the nearest lane going its way). */ release(car: CityCar): CityCar;
    /** A crash: push is the change in its speed (m/s), at where it was hit (spin from how far off its middle), spin to set it, by who did it. A World3D body after city.solid(world). */
    crash(car: CityCar, push?: { x: number; z: number }, o?: { at?: { x: number; z: number }; spin?: number; by?: Loose }): CityCar;
    /** Whether a circle at x, z of radius r overlaps the car's body. */ overlaps(car: CityCar, x: number, z: number, r?: number): boolean;
    /** The point s metres along edge e, k lanes across from the middle (fractional, or under 0 for the other side's). */ lanePos(e: Loose, k: number, s: number, out?: Loose): { x: number; z: number };
    /** Where x, z is on edge e: s along, k lanes across, m metres from the middle. */ across(e: Loose, x: number, z: number, out?: Loose): { s: number; k: number; m: number };
    ends(e: Loose): [number, number]; back(e: Loose): Loose | null;
    /** A car taken: a moving one out of the traffic (one of the city's people at the wheel, driver: false for none, ready for car.pull('driver', player); a police car with its light bar and no driver), or a parked one from cars.near(p, r, { parked: true }) (no driver). A gs.models vehicle where it was, in its style and colour; it is the game's from then on. Adds a 'carjack' event (by: who took it), which Wanted hears. Null if it isn't this traffic's. */
    take(car: CityCar, o?: { driver?: boolean; by?: Loose }): VehicleT | null };
  /** The parked cars along the kerbs within r of x, z ({ parked: true }), nearest first. */ parkedNear(x: number, z: number, r: number): CityCar[];
  /** A parked car taken off the kerb (out of the props, its body dropped): a gs.models vehicle where it stood, and a 'carjack' event. cars.take() calls it for a parked car. */ unpark(car: CityCar, o?: { by?: Loose }): VehicleT | null;
  /** The people in the street: walking, waiting and crossing, sitting on benches, on the phone, chatting, looking in windows, going in at doors; they jump out of the way, gather to look at a crash and phone the police; near the camera on Next Gen they are full people who stagger and fall when hit. */
  people: { list: CityPerson[]; near(p: { x: number; z?: number; y?: number }, r: number): CityPerson[]; hit(p: { x: number; z?: number; y?: number }, r?: number): CityPerson | null;
    scare(p: { x: number; z?: number; y?: number }, r?: number, t?: number): unknown;
    /** Knocks someone over the way of dx, dz: o.speed (m/s, how hard), o.by (who did it). A ragdoll near the camera after city.solid(world). */
    knock(person: CityPerson, dx?: number, dz?: number, seconds?: number, o?: { speed?: number; by?: Loose }): CityPerson;
    /** Everyone within r ducks a moment, then runs. */ cower(p: { x: number; z?: number; y?: number }, r?: number): Loose;
    /** Who can see a point (within r, nothing in between, on their feet), nearest first. */ witness(at: { x: number; z?: number; y?: number }, r?: number): CityPerson[];
    /** Has someone look at a point and phone it in (a 'call' event with about when they finish). */ report(person: CityPerson, at: { x: number; z: number }, about?: Loose): Loose;
    /** The driver gets out of a car and stands looking at it, then calls it in. */ fromCar(car: CityCar): Loose;
    /** Someone at x, z, walking off from there (the furthest person brought here). */ join(x: number, z: number): CityPerson;
    /** A full person now (Next Gen): { body, react }. */ promote(person: CityPerson): { body: Loose; react: Loose } | null; demote(person: CityPerson): Loose;
    /**
     * A ring gathers to watch (a fight in the street): up to n people (14) from within `from` metres (45) walk over and stand r metres
     * round it (4.5), two deep if need be, facing it for t seconds (12), a share filming it on their phones (film .35), some cheering
     * (cheer .3). Called again on the same spot (within 3 m) it keeps them and tops it up. city.event({ kind: 'fight', at }) does it too.
     */
    gather(at: { x: number; z?: number; y?: number }, o?: { r?: number; n?: number; t?: number; film?: number; cheer?: number; from?: number }): CityPerson[];
    /** The ring watching now ({ x, z, list }), or null. */ gathering?: { x: number; z: number; list: CityPerson[] } | null;
    /** The hawkers behind the market stalls (crowd members, Next Gen). */ hawks: Loose[];
    /** The umbrellas (Next Gen): n up this frame. */ brollies: { n: number; mesh: Loose } | null;
    /** The full people now. */ fulls: Set<CityPerson> };
  /** The district's wares (wares: true), else null: what it sells (plan: six trades of three things each, its sixteen shop names), done once every thing is made and set out, info: { made, copies, kinds, steps, most (its longest step, ms), ms, words }, the props kinds it made ('ware:' + word, 'ware-stand'). */
  wares: { plan: { seed: number; style: string; trades: { key: string; words: string[]; stand: boolean }[]; names: string[]; shops: { name: string; trade: string }[] }; done: boolean; failed: unknown; info: { made: number; copies: number; kinds: number; steps: number; most: number; ms: number; words: number; parts: Record<string, number> }; kinds: string[]; spots: { spots: { word: string; x: number; y: number; z: number; w: number; d: number; rot: number }[]; stands: { x: number; y: number; z: number; rot: number; n: [number, number]; k: number }[] } } | null;
  /** What happened last frame (crashes, wrecks, knocks, calls, bangs, and anything a game or kit added with event()). */
  events: CityEvent[];
  /** Adds something that happened, for everything that reads city.events next frame. */
  event(e: CityEvent): CityWorld;
  props: PropsPart['Props'] extends new (...a: Loose[]) => infer P ? P : Loose;
  reset(focus?: { x: number; z: number }): CityWorld;
  update(dt: number, focus?: { x: number; z?: number; y?: number }): CityWorld;
  /** Cars brake for this point (radius r) this frame and swerve round it; with vx, vz (or v and heading) cars and people get out of its way. */
  avoid(p: { x: number; z?: number; y?: number; vx?: number; vz?: number; v?: number; heading?: number }, r?: number): CityWorld;
  /** Builds every chunk now (otherwise they're built a few a frame, nearest first). */
  warm(): CityWorld;
  /** Traffic light state for traffic along axis at a junction: 'g' | 'a' | 'r'. */
  signal(node: CityPlan['nodes'][number], axis: 'x' | 'z', t?: number): 'g' | 'a' | 'r';
  signalLeft(node: CityPlan['nodes'][number], axis: 'x' | 'z', t?: number): number;
  /** The things near x, z (within r m, 4) a hold can be finished on (gs.fight Finishes): bins, lamp posts and poles, benches, parked cars (the side towards x, z), walls (the nearest point of each, its face out). */
  finishSpots(x: number, z: number, r?: number): FinishSpot[];
  /** Things lying about to fight with (gs.fight Weapons.add each): a plank, a pipe, a lid, a broom or a bat beside some of the bins (share, .35), the same for a seed. */
  /** What is in the way of someone running near x, z (gs.climb Runner and Flee's things): bins, benches, parked cars, posts, the buildings. */
  runThings(x: number, z: number, r?: number): RunThing[];
  /** The neon tubes and lit shop signs within signReach (35 m) of f as lamp spots, pushed onto out (a tube light along each tube, a glowing rect on each sign; at night, on WebGPU or with signs: true). update() and lampList() do this. */
  signLights(f: { x: number; z: number }, out: Loose[]): Loose[];
  /** Metres from the player within which signs light (35; the budget governor's 'sign lights' steps it to 18, then 0). */
  signReach: number;
  /** The weather the city is out in: the one given, or the game's gs.sky Weather, or null. */
  weather(): Loose;
  streetWeapons(o?: { share?: number; seed?: number }): { kind: string; x: number; z: number; y: number; turn: number }[];
  buildingAt(x: number, z: number): CityBuilding | null;
  ground(x: number, z: number): number;
  /** Pushes a circle out of the buildings and parked cars (changes p); the building (or parked car) touched, or null. */
  collide(p: { x: number; z?: number; y?: number }, r?: number, y?: number): CityBuilding | CityParkedCar | null;
  /** Opens (1 or true) or shuts (0) building b's front door: it swings over the next frames, and after solid(world) it stops being solid while open. Returns how far open it is now, 0..1. (gs.city Interiors does this by itself.) */
  door(b: CityBuilding, open?: number | boolean): number;
  /** Every building's front door (null with { doors: false }): open(b) says how far open, 0..1. */
  doors: { open(b: CityBuilding): number; set(b: CityBuilding, want: number): void } | null;
  /** Lamp spots lit by day and by night along with the street's (gs.city Interiors sets them for the rooms near the player). */
  indoor: { x: number; y: number; z: number; col?: string; i?: number; reach?: number }[] | null;
  /** The parked cars (empty without the parked option). */
  parked: CityParkedCar[];
  ray(from: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, far?: number): { point: { x: number; y: number; z: number }; normal: { x: number; y: number; z: number }; dist: number; building: CityBuilding } | null;
  /** The nearest point in a lane. */
  road(x: number, z: number, heading?: number | null): { x: number; z: number; heading: number; edge: Loose; lane: number; s: number; d: number };
  route(a: { x: number; z?: number; y?: number }, b: { x: number; z?: number; y?: number }): { points: [number, number][]; path: Loose; length: number; nodes: CityPlan['nodes'] };
  spot(kind?: 'door' | 'rooftop' | 'corner' | 'street' | 'pavement' | 'park', o?: { near?: { x: number; z?: number; y?: number } | null; min?: number; max?: number; rnd?: () => number }): CitySpot | null;
  /** Building boxes for occlusion culling (optionally only those within r of near). */
  occluders(near?: { x: number; z?: number; y?: number } | null, r?: number): { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number }[];
  walls(): Loose[];
  /**
   * The city solid in a gs.physics3d World3D: buildings and kerbs, street furniture (trunks, posts, benches, bins, roof tanks), parked cars,
   * and bodies for the nearest `cars` and `people` that move with them (refreshed in update()): a car hit hard stops a moment and a
   * person hit falls over by themselves. A hit body's .car or .person says which.
   */
  solid(world: Loose, o?: { buildings?: boolean; floor?: boolean; furniture?: boolean; parked?: boolean; cars?: number; people?: number; within?: number; /** true: a car going fast enough knocks lamp posts, signals, signs, benches, hydrants and bins over (city.props.mend() stands them up). */ knock?: boolean }): CityWorld;
  /** How many blocks' chunks have been let go behind the player (keep). */
  freed: number;
  drawMap(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, o?: { at?: { x: number; z?: number; y?: number }; range?: number; turn?: number; colours?: Partial<Record<'road' | 'block' | 'park' | 'building' | 'water', string>> }): void;
  mapPoint(p: { x: number; z?: number; y?: number }): [number, number];
  dispose(): void;
}
export interface CraftPart {
  /** Arcade-true flight. Events this frame in events[]: 'stall', 'land', 'touch', 'crash', 'takeoff'. */
  Plane: new (o?: { at?: P3; heading?: number; speed?: number; power?: number; lift?: number; drag?: number; stall?: number; top?: number; turn?: [number, number, number]; assist?: number; grip?: number; gravity?: number; ground?: ((x: number, z: number) => number) | null; gear?: number; crashSpeed?: number; /** a World3D to fly in, solid: it lands on what is there and crashes into it. Left out: the one the game made before this; false: none. */ world?: Loose | false; size?: [number, number, number]; link?: boolean }) => {
    pos: P3; vel: P3; quat: Loose; throttle: number; stalled: boolean; onGround: boolean; crashed: boolean; events: string[]; crash: { thing: Loose; normal: P3; point: P3; speed: number } | null; rider?: Loose;
    readonly forward: P3; readonly up: P3; readonly right: P3; readonly speed: number; readonly altitude: number; readonly heading: number; readonly pitch: number; readonly bank: number;
    update(dt: number, i?: { throttle?: number; pitch?: number; roll?: number; yaw?: number; brake?: boolean }): Loose; reset(at: P3, heading?: number, speed?: number): Loose;
  };
  /** water: anything with height(x, z) (a gs.outdoors Water or Sea, gs.flow level(x, z), a function's object); null, or the options in its place: the newest Water or Sea the game made; world: a World3D, solid: it shoves floating crates and stops at docks; height: its hull's (m). */
  Boat: new (water?: { height?(x: number, z: number): number; normal?(x: number, z: number): P3; [k: string]: Loose } | null, o?: { at?: P3; heading?: number; power?: number; top?: number; turn?: number; drift?: number; drag?: number; length?: number; width?: number; draft?: number; /** A World3D, solid. Left out: the one the game made; false: none. */ world?: Loose | false; height?: number; link?: boolean;
    /** A gs.models.vehicle('boat') it moves and floats: its size sets length and width, crashes hit() it, its engine and sinking slow it, it lists and goes down once wrecked. */ vehicle?: VehicleT | Loose | null }) => {
    x: number; y: number; z: number; heading: number; vx: number; vz: number; quat: Loose; wake: Loose[]; air: number; readonly pos: P3; readonly speed: number; readonly forward: P3; crash: { thing: Loose; normal: P3; point: P3; speed: number } | null; rider?: Loose;
    /** True once its vehicle has gone under. */ sunk: boolean;
    update(dt: number, i?: { throttle?: number; steer?: number }): Loose;
  };
  Hover: new (o?: { at?: P3; heading?: number; climb?: number; speed?: number; accel?: number; turn?: number; tilt?: number; gravity?: number; ground?: ((x: number, z: number) => number) | null; /** a World3D, solid. Left out: the one the game made before this; false: none. */ world?: Loose | false; size?: [number, number, number]; link?: boolean;
    /** A gs.models.vehicle('helicopter') it flies (pos is its skids): a failing engine sinks it and swings its tail, a wrecked one falls spinning; landing harder than crashSpeed (m/s, 6), or falling, crashes it (harm or blow). */ vehicle?: VehicleT | Loose | null; crashSpeed?: number }) => {
    pos: P3; vel: P3; heading: number; quat: Loose; onGround: boolean; readonly speed: number; crash: { thing: Loose; normal: P3; point: P3; speed: number } | null; rider?: Loose;
    /** True once its vehicle came down hard (crashed). */ crashed: boolean;
    update(dt: number, i?: { x?: number; y?: number; up?: number; yaw?: number }): Loose;
  };
  /** Makes a physics3d body float on Water (or anything with height(x, z)). */
  /** water: null (or the options in its place): the newest Water or Sea the game made. */
  Floater: new (body: Loose, water?: Loose | null, o?: { size?: [number, number, number]; points?: P3[]; float?: number; drag?: number; spinDrag?: number; gravity?: number; link?: boolean }) => { under: number; update(dt: number): Loose };
}
export interface SoftPoint { x: number; y: number; z: number; px: number; py: number; pz: number; pinned: boolean; mass: number; r: number }
export interface SoftBody { points: SoftPoint[]; sticks: Loose[]; [k: string]: Loose }
export interface SoftPart {
  /** world: a 2D gs.physics world whose shapes the points stay out of; weight: kg a point, to push loose things there back. */
  Soft: new (o?: { gravity?: P3 | null; dims?: 2 | 3; iterations?: number; damping?: number; bounds?: [number, number, number, number] | null; floor?: number | null; bounce?: number; friction?: number; step?: number; /** A physics world the points stay out of, pressing on its loose things by `weight`: a 2D Physics, or with dims: 3 a World3D. Left out: the one the game made before this; false: none. */ world?: Loose | false; weight?: number; link?: boolean }) => On<Loose> & {
    points: SoftPoint[]; sticks: Loose[]; bodies: SoftBody[]; solids: Loose[];
    point(x: number, y: number, z?: number, o?: { pinned?: boolean; mass?: number; r?: number }): SoftPoint;
    stick(a: SoftPoint, b: SoftPoint, o?: { stiff?: number; len?: number | null; tear?: number; slack?: boolean }): Loose;
    cloth(x: number, y: number, w: number, h: number, cols?: number, rows?: number, o?: { pin?: 'top' | 'left' | 'corners' | 'none' | ((c: number, r: number) => boolean); tear?: number; stiff?: number; z?: number; plane?: 'xy' | 'xz'; mass?: number }): SoftBody & { cols: number; rows: number; at(c: number, r: number): SoftPoint };
    rope(a: P3 | SoftPoint, b: P3 | SoftPoint, n?: number, o?: { pinA?: boolean; pinB?: boolean; tear?: number; mass?: number; slack?: boolean }): SoftBody;
    jelly(x: number, y: number, r: number, n?: number, o?: { pressure?: number; stiff?: number; mass?: number }): SoftBody;
    circle(x: number, y: number, r: number): Loose; box(x: number, y: number, w: number, h: number): Loose; remove(thing: Loose): Loose;
    grab(x: number, y: number, reach?: number, z?: number): { point: SoftPoint; move(x: number, y: number, z?: number): Loose; drop(): void } | null;
    cut(x0: number, y0: number, x1: number, y1: number): number; push(p: P3, radius: number, strength: number): Loose; wind(w: P3): Loose; update(dt: number): Loose;
    centre(body: SoftBody): P3; toGeometry(body: SoftBody, geometry: Loose): Loose;
  };
  /** A simple 2D liquid (particles that pool and splash). */
  Liquid: new (o?: { r?: number; gravity?: number; stiff?: number; near?: number; rest?: number; viscosity?: number; bounds?: [number, number, number, number]; max?: number; bounce?: number; /** a 2D gs.physics world the drops stay out of. Left out: the one the game made before this; false: none. */ world?: Loose | false; link?: boolean; /** kg a drop: pushes loose things (floats a ball) */ weight?: number }) => {
    list: { x: number; y: number; vx: number; vy: number }[]; solids: Loose[];
    add(x: number, y: number, vx?: number, vy?: number): Loose; pour(x: number, y: number, n?: number, spread?: number, vx?: number, vy?: number): Loose;
    circle(x: number, y: number, r: number): Loose; box(x: number, y: number, w: number, h: number): Loose; near(x: number, y: number, r: number): Loose[]; count(test?: (p: Loose) => boolean): number; update(dt: number): Loose;
  };
}
export interface Card { suit: 's' | 'h' | 'd' | 'c' | 'j'; rank: number; id: string; name: string; red: boolean; joker: boolean }
export interface CardsPart {
  SUITS: string[]; SUIT_SIGN: Record<string, string>;
  card(suit: string, rank: number): Card;
  Deck: new (o?: { suits?: string[]; ranks?: number[]; jokers?: number; decks?: number; seed?: number | null; cards?: Card[] | null }) => {
    cards: Card[]; discards: Card[]; all: Card[]; readonly size: number; readonly empty: boolean;
    shuffle(): Loose; draw(n?: number, o?: { reshuffle?: boolean }): Card[]; top(): Card | null; peek(n?: number): Card[]; deal(players: number, n: number): Card[][];
    discard(...cards: (Card | Card[])[]): Loose; put(cards: Card | Card[], o?: { bottom?: boolean; anywhere?: boolean }): Loose; refill(): Loose; reset(): Loose; save(): Loose; load(s: Loose): Loose;
  };
  sort(cards: Card[], o?: { by?: 'suit' | 'rank'; aceHigh?: boolean; suits?: string[] }): Card[];
  total(cards: Card[], o?: { face?: number; limit?: number; aceHigh?: number }): { total: number; soft: boolean; bust: boolean };
  groups(cards: Card[], o?: { min?: number; aceHigh?: boolean }): { sets: Card[][]; runs: Card[][] };
  poker(cards: Card[]): { name: string; describe: string; rank: number; cards: Card[]; solved: Loose };
  winners(hands: Card[][]): number[];
  stacks(a: Card, b: Card | null, o?: { down?: boolean; alternate?: boolean; sameSuit?: boolean }): boolean;
}
export interface DicePart {
  roll(text: string, random?: number | (() => number) | null): { total: number; rolls: number[][]; kept: number[][]; text: string };
  odds(count: number, sides: number): Record<number, number>;
  Dice: new (count?: number, o?: { sides?: number; time?: number; seed?: number | null }) => On<Loose> & {
    values: number[]; shown: number[]; held: boolean[]; readonly settled: boolean; readonly total: number; readonly tumble: number;
    throw(): number[]; hold(i: number, on?: boolean): Loose; update(dt: number): Loose;
  };
  FACES: Record<number, P3>; faceUp(q: { x: number; y: number; z: number; w: number }): number;
  Dice3D: new (world: Loose, meshes?: number | Loose[], o?: { size?: number; bounce?: number; friction?: number; density?: number; seed?: number | null }) => On<Loose> & {
    bodies: Loose[]; readonly settled: boolean; readonly values: number[]; readonly total: number; throw(at?: P3, push?: P3): Loose; update(dt: number): Loose; remove(): void;
  };
}
export interface WordsPart {
  /** The dictionary (loads on first use: make it in make() or reset()). */
  Words: new () => {
    readonly size: number; has(w: string): boolean; safe(w: string): boolean; of(len: number): string[];
    random(o?: { length?: number | null; min?: number; max?: number; seed?: number | string | (() => number) | null; starts?: string; has?: string }): string | null;
    from(letters: string, o?: { min?: number; max?: number; common?: boolean }): string[]; anagrams(w: string): string[];
    match(pattern: string, o?: { common?: boolean; limit?: number }): string[];
    find(grid: string[], o?: { min?: number; diagonal?: boolean; common?: boolean }): { word: string; path: [number, number][] }[];
  };
  compare(guess: string, answer: string): ('hit' | 'near' | 'miss')[];
  LETTERS: Record<string, number>; VALUES: Record<string, number>;
  score(word: string, o?: { values?: Record<string, number>; mult?: number }): number;
  Bag: new (o?: { size?: number; blanks?: number; seed?: number | string | null; letters?: Record<string, number> }) => { tiles: string[]; readonly left: number; shuffle(): Loose; draw(n?: number): string[]; put(...tiles: (string | string[])[]): Loose };
}
export interface TriviaQuestion { id: number; text: string; answers: string[]; kind: 'choice' | 'truefalse'; difficulty: 'easy' | 'medium' | 'hard'; category: string; categoryId: string; correct?: undefined }
export interface TriviaPart {
  /** A quiz from the question bank (loads on first use: make it in make() or reset()). Show CREDIT somewhere in the game. */
  Quiz: new (o?: { categories?: string | string[] | null; difficulty?: 'easy' | 'medium' | 'hard' | ('easy' | 'medium' | 'hard')[] | null; kind?: 'choice' | 'truefalse' | null; climb?: boolean | number; seed?: number | string | (() => number) | null; resume?: { s: number; u: number } | null }) => {
    score: number; asked: number; streak: number; best: number; readonly left: number; readonly difficulty: 'easy' | 'medium' | 'hard' | null;
    next(): TriviaQuestion | null; answer(i: number): { right: boolean; correct: number; streak: number; score: number }; timeout(): { right: boolean; correct: number; streak: number; score: number };
    fifty(): number[]; pack(): { s: number; u: number };
  };
  categories(): { id: string; name: string; count: number }[];
  CREDIT: string;
}
export interface UINode {
  id?: string; kids: UINode[]; parent: UINode | null; box: { x: number; y: number; w: number; h: number }; clip: { x: number; y: number; w: number; h: number }; shown: boolean;
  pressed: boolean; focused: boolean; press: number; depth: number; sx: number; sy: number; contentW: number; contentH: number; data?: Loose; [k: string]: Loose;
}
export interface HudBox { x: number; y: number; w: number; h: number }
export interface HudRegion extends HudBox {
  /** Stable across frames. The array order determines keyboard and screen reader order. */
  id: string; role?: 'button' | 'switch' | 'checkbox'; name: string; value?: string | number;
  disabled?: boolean; pressed?: boolean;
  /** Use the same action as a touch. False means the action was ignored. */
  action(): boolean | void;
}
export interface HudOptions {
  /** Use the phone's language when omitted. The fallback defaults to English. */
  name?: string; locale?: string; fallback?: string; dir?: 'ltr' | 'rtl'; scale?: number;
  /** Language to message table. A message is text or named plural forms selected by fields.count. */
  messages?: Record<string, Record<string, string | { other: string; [key: string]: string }>>;
}
export interface Hud {
  readonly locale: string; readonly dir: 'ltr' | 'rtl'; readonly scale: number;
  /** The player's sound caption setting. Call caption in draw with a message key or cue track. */
  readonly captions: boolean;
  caption(c: Ctx, source: string | Cues | null | undefined, box: HudBox): boolean;
  /** Format a local message, substituting {key} fields and formatting numbers. */
  text(key: string, fields?: Record<string, string | number>): string;
  number(value: number): string;
  /** Apply Settings' game text size to a font size, optionally capped at the available height. */
  size(base: number, cap?: number): number;
  /** Space below the app score badge, in game units. Call again after resizing. */
  safeBox(w: number, h: number, padding?: number): HudBox;
  /** Keep line breaks, joined emoji and logical text order. Uses the current font. */
  wrap(c: Ctx, text: string, width: number): string[];
  /** Draw localised text with the current fill colour. Scales and aligns to a game-space box. */
  label(c: Ctx, text: string, box: HudBox, options?: { size?: number; weight?: string | number; font?: string; align?: 'start' | 'center' | 'end'; dir?: 'ltr' | 'rtl'; lines?: number }): void;
  /** Replace controls in reading order, with a single polite status announcement when it changes. */
  set(regions?: HudRegion[], status?: string): this;
  add(region: HudRegion): this;
  activate(id: string): boolean;
  hit(x: number, y: number): boolean;
}
export interface UIPart {
  /** Accessible controls and localised canvas labels. Works independently of Yoga. Return as game.hud. */
  Hud: new (api: GameApi, options?: HudOptions) => Hud;
  /** Flexbox layout (Yoga) and input with no look: your game draws every box. Loads on first use: make it in make() or reset(). */
  UI: new (w: number, h: number, tree?: Loose) => On<UINode> & {
    root: UINode | null; w: number; h: number; readonly focusable: UINode[]; readonly focused: UINode | null;
    set(tree: Loose): Loose; layout(): Loose; update(idOrDt: string | number, fields?: Loose): Loose; tick(dt: number): Loose; resize(w: number, h: number): Loose;
    node(id: string): UINode | null; each(fn: (n: UINode, box: UINode['box'], clip: UINode['clip']) => void): Loose; hit(x: number, y: number, o?: { any?: boolean }): UINode | null;
    down(x: number, y: number, id?: number): Loose; move(x: number, y: number, id?: number): Loose; up(x: number, y: number, id?: number): Loose;
    activate(n: UINode): void; show(id: string): Loose; focus(id: string | null): Loose; step(dir: 'up' | 'down' | 'left' | 'right'): Loose; key(k: string, isDown?: boolean): boolean; free(): void;
  };
  /** Splits text into lines that fit width (with c's current font). */
  wrap(c: CanvasRenderingContext2D, text: string, width: number): string[];
  /**
   * An on-screen keyboard for typing in a game (a name, a word, a prompt for gs.models.generate), in game units, with no look
   * unless you want draw()'s: letters, a page of numbers and marks, shift (twice: caps lock), backspace that repeats while held,
   * up to three suggestions over the keys (suggest(text) => words), and a real keyboard's keys too. A tap types on release, on
   * the key under the finger or the nearest in its row. Ready at once (no loading).
   */
  Keyboard: KeyboardClass;
}
export interface KeyboardKey {
  id: string; kind: 'char' | 'shift' | 'back' | 'space' | 'enter' | 'page' | 'suggest'; label: string; x: number; y: number; w: number; h: number; row: number;
  /** Pressed now (each()). */ down?: boolean; /** Shift that is on (each()). */ on?: boolean;
}
export interface KeyboardClass {
  /** x, y, w, h: its box in game units; text: typed already; max: the most letters (80); enter: the enter key's label ('Go'); suggest: text => up to three words to offer (a strip a sixth of its height); onEnter: called with the text when enter is pressed (or read next()); gap: between keys, a share of a key's width (.12). */
  new (o?: { x?: number; y?: number; w?: number; h?: number; text?: string; max?: number; enter?: string; suggest?: ((text: string) => string[]) | null; onEnter?: ((text: string) => void) | null; gap?: number }): Keyboard;
  /** Its height for a width: keys a little taller than wide (and the strip, with suggest). */
  height(w: number, suggest?: boolean): number;
}
export interface Keyboard {
  /** What is typed so far. */ text: string; x: number; y: number; w: number; h: number; max: number; enter: string;
  page: 'letters' | 'numbers'; /** 0 off, 1 the next letter, 2 caps lock. */ shift: 0 | 1 | 2; keys: KeyboardKey[]; suggestions: string[];
  /** True for the frame after the text changed (update() clears it). */ changed: boolean;
  /** Lays the keys out again in a new box (a turned or folded phone). */
  layout(x?: number, y?: number, w?: number, h?: number): Keyboard;
  /** The key at x, y: the one under it, else the nearest in its row; null outside the keyboard. */
  hit(x: number, y: number): KeyboardKey | null;
  /** Pass your game's touches on; each returns true when the keyboard took it. */
  down(x: number, y: number, id?: number): boolean; move(x: number, y: number, id?: number): boolean; up(x: number, y: number, id?: number): boolean;
  /** A real keyboard's key (from your game's key(k, isDown)): letters, Backspace, Enter, space. */
  key(k: string, isDown?: boolean): boolean;
  /** Each frame: backspace repeats while held. */
  update(dt: number): Keyboard;
  /** Puts this text in (and works the suggestions out again). */
  set(text: string): Keyboard; clear(): Keyboard;
  /** The text entered (enter pressed), each once, oldest first; null when there is none. */
  next(): string | null;
  /** Calls fn for each key, with down and on set: draw them your own way. */
  each(fn: (k: KeyboardKey) => void): Keyboard;
  /** Draws it plainly in these colours: back (behind the keys; null for none), key, mod (shift, back, page, enter), text, down, accent (enter, shift when on), font (a family), round (corners, a share of a key's width). */
  draw(c: CanvasRenderingContext2D, look?: { back?: string | null; key?: string; mod?: string; text?: string; down?: string; accent?: string; font?: string; round?: number }): Keyboard;
}

/** gs.hear: everyday sounds (YAMNet) and spoken words, recognised on the phone itself. Always give a touch way to play. */
/** A gs.hear Voice. */
export interface HearVoice {
  available: boolean | null; listening: boolean; heard: string[];
  /** Which recogniser listens, once known: the phone's, the browser's on-device one, or ours. */
  readonly by: 'phone' | 'browser' | 'model' | null;
  /** Ours: true until its models are in (the first time, a download). */
  readonly loading: boolean;
  /** Call from a tap. Resolves to true if it's listening. */
  start(): Promise<boolean>; stop(): void;
  /** True once for each time the word was said (since the last call). */
  said(word: string): boolean;
  /** free: what is being said now, as it is heard ('' between). */
  readonly text: string;
  /** free: the next thing said, whole, once it is finished ('a red dragon with wings'), oldest first; null when none. */
  next(): string | null;
  /** free: next() with more: at (when its last word was heard, ms), more (the whole of a phrase whose first part came before: answer this instead). */
  turn(): { text: string; more: boolean; at: number } | null;
  /** free: words that have stood still for ms are taken as finished now (true when it took them). */
  settle(ms: number, now?: number): boolean;
  /** The words settle() took, while the recogniser may still go on. */
  readonly early: string;
  /** How loud a voice is in the mic now, 0..1. */ readonly level: number;
  /** Someone is talking now (ours: within 32 ms). */ readonly speakingNow: boolean;
  /** The game's own voice is playing: ours takes more to count as the player. */ talking(on: boolean): void;
  /** Words to favour (ours): a name it was just told. */ hot(words: string[]): void;
}

export interface HearPart {
  /** Hears everyday sounds: 'Dog', 'Whistling', 'Clapping', 'Laughter', 'Knock', 'Bell'... Make it in make() or reset(); start() from a tap. */
  Sounds: new (o?: { want?: string[]; sure?: number; every?: number }) => {
    ready: boolean; running: boolean; failed: unknown; top: { name: string; sure: number } | null;
    start(): Promise<Loose>; stop(): void; update(dt?: number): Loose;
    /** True once for each time the sound started (since the last call). */
    heard(name: string): boolean;
    /** How sure it is that the sound is going on now, 0..1. */
    hearing(name: string): number;
    /** What is heard now as 32 numbers for gs.brains.Examples (of: 'sound'): sounds under names of your own. Null in silence. */
    shape: number[] | null;
  };
  /**
   * Spoken commands, on the phone itself: the phone's own recogniser, or where it has none ours (Silero VAD and a 20M
   * Zipformer, English only, about 30 MB downloaded the first time). available is false where neither can run: use
   * touch then.
   */
  Voice: new (o?: { words?: string[]; also?: Record<string, string[]>; language?: string; /** Also keep whatever is said (text, next(), turn()): for gs.models.generate, or talking with a character. */ free?: boolean;
    /** Use our own recogniser where there is none of the phone's (default true). */ local?: boolean; /** [pattern, replacement] pairs for words ours mishears. */ fixes?: [RegExp, string][] }) => HearVoice;
  /** Talking with a character: whose turn it is, being talked over, "mm-hm" while it talks. The kit says what happened; the game decides. */
  Conversation: new (o: { voice: HearVoice; /** Its own names: they stop it too ("hey Pip"). */ names?: string[]; /** Short answers the game expects, taken as finished sooner. */ quick?: string[];
    /** True: what was heard is not the player (a video's sound). */ ignore?: (text: string) => boolean; /** Scales the pause that ends their turn (a slow talker: more). */ pace?: () => number;
    /** Play the game's sound through the echo canceller on start() (default true). */ echo?: boolean; /** ms a "yeah" said as it asked something still answers it. */ answerWait?: number; /** Words about to be said (a reply still coming in). */ ahead?: () => string; now?: () => number }) => {
    readonly state: 'off' | 'listening' | 'hearing' | 'thinking' | 'speaking'; readonly ducking: boolean; readonly own: InstanceType<HearPart['OwnWords']>;
    readonly echo: { live: boolean; why: string };
    /** From a tap: the microphone, and the game's sound through the echo canceller. */ start(): Promise<boolean>; stop(): void;
    /** A line the character starts to say. */ saying(line: string): void; /** The line is over (finished or cut off). */ said(): void;
    yours(text: string): { words: string[]; yours: string[] };
    /** Each frame. take: their turn is over, answer it (more: answer this instead of the last one); stop: they talked over it or hushed it (why); nod: "mm-hm" while it talks; duck: its voice should dip. */
    update(dt: number, o?: { speaking?: boolean; thinking?: boolean }): { take: { text: string; more: boolean; at: number } | null; stop: string | null; nod: boolean; duck: boolean; hearing: boolean; heard: string; state: string; ignored?: string };
  };
  /** The character's own words, to tell them from the player's when the mic hears both. */
  OwnWords: new (o?: { keep?: number; lines?: number; ahead?: () => string; now?: () => number }) => { saying(line: string): Loose; said(): Loose; yours(text: string): { words: string[]; yours: string[] } };
  /** Do these words (heard while it talks) talk over it? h: own.yours(text). */
  isBargeIn(text: string, h?: { words: string[]; yours: string[] } | null, o?: { names?: string[] }): boolean;
  /** "yeah", "mm-hm", "oh wow": listening, not taking the turn. */
  isBackchannel(text: string): boolean;
  /** Only asking it to stop talking ("stop", "shush", "Pip, quiet"). */
  isPureHush(text: string, o?: { names?: string[] }): boolean;
  /** How long (ms) a pause must be before their words are taken as finished: 320 after a short whole answer, 1100 after "and", "um", "the". */
  settleDelay(text: string, o?: { quick?: string[] }): number;
  /** The same words, near enough (a recogniser's final often differs from what it showed by a word). */
  sameWords(a: string, b: string): boolean;
  /** Plays the game's sound through the browser's echo canceller (a local WebRTC loop: nothing leaves the device), so the mic hears the player while a character talks. Chromium browsers; elsewhere it resolves false. Call from a tap. */
  talkOver(): Promise<boolean>;
  /** The game's sound straight to the speakers again (the end of a round does this). */
  stopTalkOver(): void;
  /** Whether talkOver() is on, and why not. */
  talkOverState(): { live: boolean; why: string };
  /** The beat of music in the room, heard through the mic. start() from a tap; now(dt) each frame: { beat, phase 0..1, bpm, sure } or null. steady: a beat of its own when it hears none. */
  Groove: new (o?: { ahead?: number; steady?: number }) => {
    readonly on: boolean; readonly bpm: number; readonly sure: number; readonly raw: boolean | null; readonly tracker: Loose;
    start(): Promise<boolean>; stop(): void; now(dt?: number): { beat: number; phase: number; bpm: number; sure: number } | null; onBeat(fn: (b: { beat: number; phase: number; bpm: number; sure: number }) => void): Loose;
  };
  /** The beat finder's sums alone (no audio): push([low, high] log loudness, t) every 10 ms; bpm, confidence, where(t). */
  BeatTracker: new (o?: { hop?: number; keep?: number }) => { bpm: number; confidence: number; push(bands: number[], t: number): Loose; where(t: number): { beat: number; phase: number } | null };
}

/** gs.doodle: what the player drew, from 200 things (a small model on the phone; most accurate when `among` lists the few a game cares about). */
export interface DoodlePart {
  /** Make it in make() or reset() (the model loads first). */
  Doodle: {
    /** new Doodle(): the model alone. new Doodle(api, { name }): what learn() is shown is kept on the phone with the game's brains (name: 'doodle'; save: false: this session only). */
    new (api?: GameApi | null, o?: { name?: string; save?: boolean }): {
      readonly things: string[];
      /** Most likely first, sures adding up to 1. strokes: arrays of { x, y } or gs.strokes Strokes. `yours: true` on a thing this drawing was made like the player's own way of drawing it (learn). */
      guess(strokes: Loose[], o?: { among?: string[] }): { name: string; sure: number; yours?: true }[];
      /** "That drawing was a cat": keeps this player's way of drawing a thing (the newest three of each), so a later drawing made the same way is guessed as it. Call it when the game knows what was drawn. False, and nothing learned, for a thing the model doesn't know or a drawing that looks nothing like it. */
      learn(strokes: Loose[], name: string): boolean;
      /** Forgets what learn() was shown: one thing's, or all of it. */
      forget(name?: string): Loose;
      /** The things it has learned this player's way of drawing, and how many examples of each. */
      readonly learned: Record<string, number>;
    };
    /** Every thing it can recognise. */
    readonly things: string[];
  };
  /** The strokes drawn into a 28 x 28 picture (0..1), the way the model sees them. */
  picture(strokes: Loose[], size?: number): Float32Array;
  scores(img: Float32Array, model: Loose): Float32Array;
  /** What the network makes of a picture just before it names it (its last hidden layer). */
  features(img: Float32Array, model: Loose): Float32Array;
}

/** gs.phoneai: the phone's own built-in AI, for flavour only. Every ask has a fallback; play must never depend on it. */
export interface PhoneaiPart {
  PhoneAI: new (o?: { persona?: string; words?: number; temperature?: number; timeout?: number }) => {
    available: boolean | null; last: string | null;
    ready(): Promise<boolean>;
    /** Resolves to a short checked answer, or fallback. */
    ask(prompt: string, o?: { fallback?: string; words?: number; fresh?: boolean }): Promise<string>;
    forget(): Loose;
  };
  /** Tidies a model's answer, or null if it shouldn't be shown. */
  tidy(text: string, words?: number): string | null;
}

export interface GS {
  sound: SoundPart; device: DevicePart; util: UtilPart; math: MathPart; palettes: PalettesPart;
  juice: JuicePart; effects: { Feel: typeof Feel }; controls: ControlsPart; pad: PadPart; moves: MovesPart;
  pixel: PixelPart; gfx: GfxPart; physics: PhysicsPart; vision: VisionPart; geo: GeoPart; real: RealPart; fonts: FontsPart;
  things: ThingsPart; rounds: RoundsPart; pacing: PacingPart; aim: AimPart; senses: SensesPart; prefs: PrefsPart; tick: TickPart; solve: SolvePart;
  camera2d: Camera2dPart; tiles: TilesPart; movers: MoversPart; anim: AnimPart; story: StoryPart; replay: ReplayPart; look2d: Look2dPart;
  tweak: TweakFn; brains: BrainsPart;
  board: BoardPart; battle: BattlePart; stats: StatsPart; rpg: RpgPart; gen: GenPart; drag: DragPart; idle: IdlePart; history: HistoryPart; items: ItemsPart; town: TownPart; adventure: AdventurePart; hex: HexPart; rts: RtsPart; fight: FightPart; bullets: BulletsPart; sand: SandPart; flow: FlowPart; art: ArtPart; sports: SportsPart; party: PartyPart; rhythm: RhythmPart; strokes: StrokesPart; vehicles: VehiclesPart; paths: PathsPart; bones: BonesPart;
  level3d: Level3dPart; sky: SkyPart;
  combat: CombatPart; tactics: TacticsPart; climb: ClimbPart; missions: MissionsPart; cutscene: CutscenePart; prompts: PromptsPart;
  stealth: StealthPart; gadgets: GadgetsPart; campaign: CampaignPart; arena: ArenaPart; magic: MagicPart; monsters: MonstersPart; companions: CompanionsPart; poses: PosesPart; destruction: DestructionPart; props: PropsPart;
  outdoors: OutdoorsPart; city: CityPart; models: ModelsPart; voxels: VoxelsPart; fluid: FluidPart; gas: GasPart; regions: RegionsPart; dungeon: DungeonPart; mounts: MountsPart; craft: CraftPart; soft: SoftPart; cards: CardsPart; dice: DicePart; words: WordsPart; trivia: TriviaPart; ui: UIPart;
  hear: HearPart; doodle: DoodlePart; phoneai: PhoneaiPart;
  sketch: SketchPart; icons: IconsPart;
  toon: ToonPart; hd: HdPart; ar: ArPart; bricks: BricksPart; physics3d: Physics3dPart; fx3d: Fx3dPart;
  /** Board games: a table in a 3D room or in your real room (AR). */
  tabletop: TabletopPart;
  camera: CameraPart; nav3d: Nav3dPart; characters: CharactersPart; ai: AiPart;
  /** three.js itself. */
  THREE: Loose;
}

// App-only helpers (games don't use these).
export declare const HIDDEN: Record<string, string[]>;
export declare const LAZY_PARTS: string[];
export declare function loadParts(names?: string[]): Promise<void>;
export declare function partsReady(names?: string[]): boolean;
export declare function offers(names: string[]): boolean;

declare const gs: GS;
export default gs;
