// Taking turns in a spoken conversation with a character: when the player has finished, when they are talking over the
// character, when "mm-hm" is only listening, and which words the mic heard were the character's own voice coming back.
// Pure (no browser, no engine), so node can test it; gs.hear Conversation (hear.js) puts it together with a Voice.
//
//   const own = new OwnWords();
//   own.saying(line);  ...  own.said();              // round each line the character says
//   const h = own.yours(voice.text);                 // { words, yours }: what was heard, and the words that weren't its own
//   if (speaking && isBargeIn(voice.text, h)) stopTalking();
//   if (speaking && isBackchannel(voice.text)) nod();
//   voice.settle(settleDelay(voice.text));           // a pause after "and" or "um" is not the end of their turn
//
// names: the character's own name(s), which also stop it ("hey Pip!"); quick: extra short answers the game expects
// ("hit", "stand", "b4"), taken as finished sooner.

const STOP = ['stop', 'wait', 'hold on', 'hang on', 'actually', 'never ?mind', 'shush', 'quiet', 'excuse me', 'pause', 'hush'];
const HUSH = ['stop', 'stop talking', 'be quiet', 'quiet', 'shush', 'hush', 'never ?mind', "that'?s enough"];
const QUICK = ['yes', 'yeah', 'yep', 'no', 'nope', 'ok', 'okay', 'sure', 'stop', 'wait', 'skip', 'next', 'pause', 'resume', 'again',
  'done', 'undo', 'hint', 'higher', 'lower', 'top left', 'top right', 'bottom left', 'bottom right', 'middle', 'centre', 'center'];
const HESITATION = /\b(and|but|or|so|because|like|um+|uh+|er+|erm+|well|if|when|that|which|to|of|for|with|in|on|at|from|a|an|the|my|your)$/i;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = list => list.map(w => w.includes('?') ? w.replace(/ \?/g, '\\s*') : esc(w)).join('|');
const nameList = names => (Array.isArray(names) ? names : names ? [names] : []).map(n => String(n).toLowerCase().trim()).filter(Boolean);

// (only these words, one to three of them: "yeah right" is a backchannel, "yeah but" is the start of a turn)
const BACK = new Set(['yeah', 'yep', 'yes', 'yup', 'ya', 'mm', 'mmm', 'mhm', 'mmhmm', 'hmm', 'uh', 'huh', 'aha', 'ah', 'oh', 'ooh', 'right', 'okay', 'ok', 'sure', 'cool', 'nice', 'wow', 'whoa', 'ha', 'haha', 'hahaha', 'true', 'really', 'lovely', 'great', 'totally', 'exactly', 'indeed', 'see', 'i', 'got', 'it', 'gotcha', 'no', 'way', 'aw', 'aww']);
const NOT_BACK = /^(i|it|got|see|no|way)$/;   // (never one of these alone: "no" is an answer, "i" the start of one)

/**
 * The little sounds of listening ("yeah", "mm-hm", "uh huh", "oh wow", "ha ha", "I see"): said while the character talks
 * they show the player is with it, and it should carry on (a nod), not stop as if it had been interrupted.
 */
export function isBackchannel(text) {
  const w = String(text || '').toLowerCase().replace(/mm+[- ]?hm+/g, 'mhm').replace(/uh[- ]huh/g, 'uh huh').replace(/[^a-z ]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (!w.length || w.length > 3) return false;
  if (w.length === 1 && NOT_BACK.test(w[0])) return false;
  return w.every(x => BACK.has(x) || /^(m+|hm+|ha+|(ha)+|a+h+|o+h+)$/.test(x));
}

/** The words as OwnWords counts them: lower case, no accents, 3 letters or more. */
export const wordsOf = s => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 2);
const keyWords = s => wordsOf(s);

/**
 * Do these words (heard while the character speaks) talk over it? h: own.yours(text), or null with no echo check.
 * A stop word ("wait", "hang on", its name) counts only when it is the player's: the mic hears the character say "wait"
 * too. Otherwise two or more words that are all the player's, or three or more that are at least half of what was heard.
 */
export function isBargeIn(text, h = null, { names = [] } = {}) {
  const t = String(text || '').trim();
  if (!t) return false;
  const ns = nameList(names);
  const re = new RegExp(`\\b(${words(STOP)}${ns.length ? '|' + ns.map(n => `(hey\\s+)?${esc(n)}`).join('|') : ''})\\b`, 'i');
  const m = t.match(re);
  if (m && (!h || keyWords(m[0]).some(w => h.yours.includes(w)))) return true;
  if (!h) return false;
  if (h.words.length >= 2 && h.yours.length === h.words.length) return true;
  return h.yours.length >= 3 && h.yours.length / Math.max(1, h.words.length) >= .5;
}

/** Only asking it to stop talking ("stop", "shush", "that's enough", "Pip, quiet"): nothing more to answer. */
export function isPureHush(text, { names = [] } = {}) {
  const ns = nameList(names);
  const who = ns.length ? `(hey\\s+)?((${ns.map(esc).join('|')})[\\s,]+)?` : '(hey\\s+)?';
  return new RegExp(`^\\s*${who}(${words(HUSH)})\\s*[.!?]*\\s*$`, 'i').test(String(text || ''));
}

/**
 * How long (ms) a pause in the player's words must last before they are taken as finished: 320 after a short whole
 * answer ("yes", "top left", or one of `quick`), 1100 after "and", "um", "the" (still thinking), 420 for one or two
 * words, else 580. Scale it by how the player talks (a slow talker needs longer).
 */
export function settleDelay(text, { quick = [] } = {}) {
  const t = String(text || '').trim();
  if (!t) return 580;
  if (new RegExp(`^\\s*(${words([...QUICK, ...quick.map(q => String(q).toLowerCase())])})\\s*[.!?]*\\s*$`, 'i').test(t)) return 320;
  if (HESITATION.test(t)) return 1100;
  return t.split(/\s+/).length <= 2 ? 420 : 580;
}

/** The same words, near enough: a recogniser's final often differs from what it showed by a word ("to" for "two"). */
export function sameWords(a, b) {
  const x = String(a).split(' ').filter(Boolean), y = String(b).split(' ').filter(Boolean);
  if (x.length !== y.length) return false;
  let d = 0; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) d++;
  return d <= Math.max(1, Math.floor(x.length / 5));
}

/** The same word, near enough to be its own voice misheard (one letter off, or the same first four letters). */
export function nearWord(a, b) {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && a.slice(0, 4) === b.slice(0, 4)) return true;   // (magic / magical, colour / colours)
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } }
  return d + (a.length - i) + (b.length - j) <= 1;
}

/**
 * The character's own words, to tell them from the player's when the mic hears both. A line's words count while it is
 * said and for `keep` ms after (a recogniser's last word on a phrase can come 2 to 3 s late); `ahead` gives words about
 * to be said (a reply still streaming in). now: the clock, in ms.
 */
export class OwnWords {
  constructor({ keep = 4000, lines = 6, ahead = () => '', now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) } = {}) {
    this.keep = keep; this.lines = lines; this.ahead = ahead; this.now = now; this.list = [];
  }
  /** A line it is starting to say. */
  saying(line) { this.list.push({ words: new Set(wordsOf(line)), until: Infinity }); if (this.list.length > this.lines) this.list.shift(); return this; }
  /** The line it was saying is over (finished, or cut off). */
  said() { const t = this.now(); for (const x of this.list) if (x.until === Infinity) x.until = t; return this; }
  /** What was heard, as words, and those of them that are the player's (not its own voice coming back). */
  yours(text) {
    const t = this.now(), mine = new Set();
    for (const x of this.list) if (t - x.until < this.keep) for (const w of x.words) mine.add(w);
    for (const w of wordsOf(this.ahead() || '')) mine.add(w);
    const heard = wordsOf(text);
    return { words: heard, yours: mine.size ? heard.filter(w => !mine.has(w) && ![...mine].some(m => nearWord(w, m))) : heard };
  }
}
