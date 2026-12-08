// Talking with a character the way people talk: one turn-taking loop that knows whose turn it is and what each side
// has said. The kit says what happened; the game decides what to do about it (answer, stop talking, nod).
//
//   listening ──they talk──▶ hearing ──a pause that sounds finished──▶ thinking ──first words──▶ speaking
//       ▲                       ▲                                                                 │
//       └──────── it finishes ──┴────── they talk over it (it is told to stop, and where it got to) ◀┘
//
//   const voice = new gs.hear.Voice({ free: true });
//   const talk = new gs.hear.Conversation({ voice, names: ['Pip'] });
//   tap: talk.start();                        // the mic, and the game's sound through the echo canceller (talkOver)
//   when the character starts a line: talk.saying(line); when it ends or is cut off: talk.said();
//   update(dt) {
//     const e = talk.update(dt, { speaking, thinking });
//     if (e.take) answer(e.take.text, e.take.more);   // their turn is over: answer it (more: instead of the last one)
//     if (e.stop) stopTalking(e.stop);                // they talked over it, or said "stop": e.stop says why
//     if (e.nod) nod();                               // "mm-hm" while it talks: they are listening
//     voiceVolume(e.duck ? .3 : 1);                   // they started talking over it: quieter, so they can be heard
//   }
//
// - Its own voice is played through the echo canceller where it can (talkOver), so it hears the player while it talks;
//   the words it has just said are still left out of what it hears (OwnWords), in case.
// - "Yeah", "mm-hm", "oh wow" while it talks are listening: e.nod. Said just as it asks something, they answer it.
// - A pause is the end of their turn sooner after a short whole answer, later after "and", "um" or "the" (settleDelay),
//   times pace() (the game can learn how this player talks: a dial, gs.brains).
// - Going on after it has started answering takes the answer back: e.stop is 'they went on', and the whole of what
//   they said comes as e.take with more: true.
// opts: voice (a gs.hear Voice with free: true), names (its own names: they stop it too), quick (short answers the game
// expects, taken as finished sooner), ignore(text) (true: not the player's, e.g. a video's sound), pace() (scales the
// pause), echo (true: play its sound through the echo canceller on start()), answerWait (ms a "yeah" said as it asked
// something still answers it), now (the clock, ms).
import { OwnWords, isBargeIn, isBackchannel, isPureHush, settleDelay, sameWords } from './turns.js';
import { talkOver, echo } from './own-voice.js';

const NOD_GAP = 2.2;   // s between nods

export class Conversation {
  constructor({ voice, names = [], quick = [], ignore = () => false, pace = () => 1, echo: useEcho = true, answerWait = 3000, ahead = () => '', now = () => performance.now() } = {}) {
    this.voice = voice; this.names = names; this.quick = quick; this.ignore = ignore; this.pace = pace; this.useEcho = useEcho;
    this.answerWait = answerWait; this.now = now;
    this.own = new OwnWords({ ahead, now });
    /** 'off' (not listening), 'listening', 'hearing' (they are talking), 'thinking', 'speaking'. */
    this.state = 'off';
    this.ducking = false; this.overMs = 0; this.nodT = 0; this.held = null; this.lastLine = '';
  }
  /** Starts listening (call from a tap: the browser shows its microphone prompt). Resolves to true if it is. */
  async start() {
    if (this.useEcho) talkOver();
    return this.voice.start();
  }
  stop() { this.voice.stop(); this.state = 'off'; this.ducking = false; }
  /** Whether the game's sound is going through the echo canceller, and why not. */
  get echo() { return { ...echo }; }
  /** A line it starts to say. */
  saying(line) { this.lastLine = String(line || ''); this.own.saying(line); }
  /** The line is over (finished, or cut off). */
  said() { this.own.said(); }
  /** What the mic heard that is the player's: { words, yours } (own.yours). */
  yours(text) { return this.own.yours(text); }

  /**
   * Each frame. speaking: its voice is playing; thinking: it is working out an answer. Returns what happened:
   * { take: { text, more, at } | null, stop: why | null, nod, duck, hearing (the player is talking now), heard (their
   * words so far, or ''), state }.
   */
  update(dt, { speaking = false, thinking = false } = {}) {
    const v = this.voice, out = { take: null, stop: null, nod: false, duck: false, hearing: false, heard: '', state: 'off' };
    if (!(v.listening || v.want)) { this.ducking = false; this.state = out.state = thinking ? 'thinking' : speaking ? 'speaking' : 'off'; return out; }
    v.talking?.(speaking);
    const hearing = !!v.speakingNow;
    out.hearing = hearing;
    // the moment they start talking over it, its voice dips so the recogniser can hear them
    if (speaking && hearing) { this.overMs += dt * 1000; this.ducking = true; }
    else { this.overMs = Math.max(0, this.overMs - dt * 2000); if (this.overMs === 0) this.ducking = false; }
    const heard = (v.text || '').trim(), skip = !!heard && this.ignore(heard), h = heard && !skip ? this.own.yours(heard) : null, mine = h ? h.yours.length : 0;
    if (mine || (h && !h.words.length)) out.heard = heard;
    this.nodT -= dt;
    const o = { names: this.names }, early = v.early || '';
    const rest = early && heard.startsWith(early + ' ') ? this.own.yours(heard.slice(early.length)) : null;
    // still going after a pause it took as the end: it stops and waits for the rest (answered whole, not cut short)
    if (rest && rest.yours.length && (speaking || thinking)) out.stop = 'they went on';
    // (short sounds such as "mm-hm" have no words OwnWords counts: they are the player's unless they are its own words)
    else if (speaking && h && (mine || !h.words.length) && isBackchannel(heard)) {
      if (this.nodT <= 0) { this.nodT = NOD_GAP; out.nod = true; }
      this.ducking = false;
    } else if (speaking && !(early && sameWords(heard, early)) && isBargeIn(heard, h, o)) { this.ducking = false; out.stop = `talked over: "${heard}"`; }
    // the end of their turn: quick after a short whole phrase, longer after "and" or "um"
    if (mine && !speaking) v.settle?.(Math.round(settleDelay(heard, { quick: this.quick }) * (this.pace() || 1)), this.now());
    // a "yeah" kept from while it talked: an answer, if what it said last was a question and it has just finished
    if (this.held && !speaking && !thinking) {
      const h0 = this.held; this.held = null;
      if (/\?\s*$/.test(this.lastLine) && this.now() - h0.at < this.answerWait) out.take = h0;
    }
    const next = v.turn ? v.turn() : (t => t && { text: t, more: false, at: this.now() })(v.next());
    let text = next?.text;
    if (text && this.ignore(text)) text = null;
    if (text) {
      this.ducking = false;
      // only "stop", "shush", "quiet" while it talked: it stops, and there is nothing to answer
      if (isPureHush(text, o) && (speaking || thinking)) { out.stop = `hushed: "${text}"`; text = null; }
    }
    if (text) {
      const f = this.own.yours(text), all = f.words.length > 0 && f.yours.length === f.words.length;
      if (speaking && (f.yours.length || !f.words.length) && isBackchannel(text)) { this.held = { text, more: false, at: next.at ?? this.now() }; text = null; }
      const ok = text && (speaking ? isBargeIn(text, f, o) : thinking ? isBargeIn(text, f, o) || all : !f.words.length || f.yours.length / f.words.length > .3);
      if (ok) { this.held = null; out.take = { text, more: !!next.more, at: next.at ?? this.now() }; }
      else if (text) out.ignored = text;
    }
    out.duck = this.ducking;
    this.state = out.state = speaking ? 'speaking' : thinking ? 'thinking' : mine || hearing ? 'hearing' : 'listening';
    return out;
  }
}
