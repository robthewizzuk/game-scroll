// How a line of dialogue is meant, read from its words on the device (no network, no model to download): its feeling and how
// strongly, whether it asks, doubts, denies or agrees, where it hesitates, and which words carry its stress. A person's face and
// body act it while it is said (gs.models.human: person.act, models/human-act.js); a game can read a line itself to pick a voice's
// mood or a face of its own.
//   const r = gs.characters.readLine("No! I told you never to come back here!");
//   r.mood 'angry' (the voice's mood names: happy, angry, sad, scared, or surprise; null for calm), r.face 'angry' (the face shape),
//   r.amount 0..1, r.ask, r.think, r.doubt, r.deny, r.agree (the places in the text where each is said: [at, ...], or false),
//   r.stress [{ at, end, w }] (the stressed words, w 0..1), r.phrases [end, ...] (where each phrase ends, for a breath or a blink)
// The reading is a word list with rules (not a learned model): each feeling's words, turned by "not", "never" and "n't" just before
// them, made stronger by "so", "really", "very" and by capitals and "!"; a question by its mark or by how it starts; hesitation by
// "well", "um", "hmm" or "...". Its words are the kit's own. It is right on 92% of the kit test's own lines (scripts/kit-tests/acting.mjs),
// which is a check that it works, not a measure against people's readings.

// each feeling's words: [mood, weight, words]. A word may end in * (any ending: "furious*" is furious, furiously).
const WORDS = [
  ['happy', 1, 'happy glad great wonderful brilliant lovely love loved loving lovelier fantastic amazing awesome excellent perfect delighted delight joy joyful thrilled cheer* hooray yay hurray marvellous marvelous splendid superb beautiful thank* grateful pleased smile* laugh* fun funny celebrate* congratulations congrats welcome nice sweet best won win winner wins finally proud enjoy* adore* wow excit* glorious treasure friend friends hug* kiss* home safe saved rescued free'],
  ['happy', .6, 'good fine okay ok yes yeah sure fair kind warm bright easy ready cool well-done hello hi morning'],
  ['angry', 1, 'angry furious* rage* hate* hated loathe* idiot* stupid fool* damn blast curse* liar lied lie lying cheat* betray* traitor shut get-out out enough how-dare dare disgust* disgrac* outrag* insult* useless pathetic ridiculous nonsense rubbish annoy* irritat* fed-up sick-of ruin* ruined destroy* kill smash* thief stole steal* robbed scum filthy rotten fault blame* warned warn* stop'],
  ['angry', .6, 'never mad cross wrong bad worst unfair fight* punch* get lose last-time'],
  ['sad', 1, 'sad sorry miss missed missing lost lose loss alone lonely cry* cried tears tear grief griev* mourn* died dead death dying gone goodbye farewell heartbroken broken hurt* hurts pain painful sorrow* regret* wish unhappy miserable hopeless gloomy tired weary empty forgot* forgotten failed fail* afraid-so unfortunately alas poor'],
  ['sad', .5, 'nothing nobody no-one never-again quiet cold grey gray late last'],
  ['scared', 1, 'scared afraid fear* frighten* terrif* panic* help run hide horror horrible nightmare ghost* monster* danger* dangerous trap* trapped dark shaking trembl* creep* hunt* chase* behind-you watch-out look-out careful quick hurry escape'],
  ['scared', .6, 'worried worry* nervous anxious uneasy strange noise something someone what-was'],
  ['surprise', 1, 'wow whoa woah really what huh oh no-way seriously unbelievable incredible impossible surprise* shock* astonish* amazing suddenly sudden can\'t-believe'],
];
const LEX = new Map(), STEMS = [];
for (const [mood, w, list] of WORDS) for (const raw of list.split(/\s+/)) {
  const word = raw.replace(/-/g, ' ');
  if (word.endsWith('*')) STEMS.push([word.slice(0, -1), mood, w]);
  else if (!LEX.has(word) || LEX.get(word).w < w) LEX.set(word, { mood, w });
}
const NEG = new Set(['not', 'no', 'never', 'nothing', 'nobody', 'none', 'neither', 'nor', 'without', 'hardly', 'barely']);
const MORE = new Set(['so', 'very', 'really', 'too', 'totally', 'absolutely', 'completely', 'utterly', 'extremely', 'such', 'incredibly', 'truly', 'most', 'just']);
const ASKS = /^(who|what|where|when|why|how|which|whose|is|are|am|was|were|do|does|did|can|could|will|would|shall|should|may|might|have|has|had|isn't|aren't|don't|doesn't|didn't|won't|wouldn't|can't|couldn't)\b/i;
const THINK = /^(well|um+|uh+|er+m?|hmm+|hm+|so+|look|listen|i mean|you know|let me see|let's see|right then)\b/i;
// cue words a body shows: a shrug for doubt, a shake for no, a nod for yes (each found as words, or two words together)
const CUES = {
  doubt: ['maybe', 'perhaps', 'guess', 'suppose', 'probably', 'possibly', 'not sure', 'dunno', "don't know", 'no idea', 'who knows', 'might', 'whatever', 'sort of', 'kind of', 'i think', 'somehow'],
  deny: ['no', 'not', 'never', 'nope', 'nah', "don't", "won't", "can't", 'nothing', 'nobody', 'neither', 'no way'],
  agree: ['yes', 'yeah', 'yep', 'sure', 'exactly', 'indeed', 'agreed', 'of course', 'certainly', 'absolutely', 'deal', 'okay', 'ok', 'fine', 'true'],
};
// small words that are seldom stressed
const LIGHT = new Set("i'm you're we're they're he's she's it's that's there's i'll you'll we'll i've you've i'd let's".split(' ').concat('a an the and or but if of to in on at by for with from as is am are was were be been being it its it\'s this that these those i me my we us our you your he him his she her they them their do does did have has had will would shall should can could may might must there here then than so just up out off over into onto about very not no yes oh'.split(' ')));
const FACE = { happy: 'smile', angry: 'angry', sad: 'sad', scared: 'fear', surprise: 'surprise' };

const moodOf = w => {
  const hit = LEX.get(w); if (hit) return hit;
  let best = null; for (const [s, mood, wt] of STEMS) if (w.startsWith(s) && (!best || s.length > best.len)) best = { mood, w: wt, len: s.length };
  return best;
};
const CUE_RX = Object.fromEntries(Object.entries(CUES).map(([k, list]) => [k, list.map(c => new RegExp(`(^|[^a-z'\\u00c0-\\u024f])${c}(?=$|[^a-z'\\u00c0-\\u024f])`, 'gi'))]));
const CACHE = new Map();

/** How a line is meant (see the top of this file). Cheap (a few hundredths of a millisecond); the last 64 lines are kept. */
export function readLine(text) {
  text = String(text ?? '');
  const kept = CACHE.get(text); if (kept) return kept;
  const words = [], re = /[A-Za-z0-9'\u00c0-\u024f]+/g; let m;
  while ((m = re.exec(text))) words.push({ w: m[0].toLowerCase().replace(/^'+|'+$/g, ''), at: m.index, end: m.index + m[0].length, raw: m[0] });
  const score = { happy: 0, angry: 0, sad: 0, scared: 0, surprise: 0 };
  // the phrases: where each ends (a comma, a full stop, a question or exclamation mark, a dash, dots), and its own marks
  const phrases = [], marks = []; { const pr = /[,;:.!?…]+|\s[-–—]\s/g; let q; while ((q = pr.exec(text))) { phrases.push(q.index); marks.push(q[0].trim()); } if (!phrases.length || phrases[phrases.length - 1] < text.trimEnd().length - 1) { phrases.push(text.length); marks.push(''); } }
  const markAt = at => { for (let i = 0; i < phrases.length; i++) if (at <= phrases[i]) return marks[i]; return ''; };
  const shout = (text.match(/!/g) || []).length, caps = words.filter(x => x.raw.length > 1 && x.raw === x.raw.toUpperCase() && /[A-Z\u00c0-\u00de]/.test(x.raw)).length;
  const stress = [];
  for (let i = 0; i < words.length; i++) {
    const x = words[i], two = i + 1 < words.length ? x.w + ' ' + words[i + 1].w : null;
    let hit = (two && LEX.get(two)) || moodOf(x.w); const big = x.raw.length > 1 && x.raw === x.raw.toUpperCase() && /[A-Z\u00c0-\u00de]/.test(x.raw);
    let k = 1, neg = false;
    for (let j = Math.max(0, i - 3); j < i; j++) { const p = words[j].w; if (NEG.has(p) || p.endsWith("n't")) neg = !neg; if (MORE.has(p)) k *= 1.5; }
    if (big) k *= 1.6;
    const mk = markAt(x.at); if (mk.includes('!')) k *= 1.3;
    if (hit) {
      let mood = hit.mood, w = hit.w * k;
      // "not happy" is sad, "not sad" a little happy, "not afraid" calm, "not angry" nothing much; "no" and "never" counted once
      if (neg && !NEG.has(x.w)) { if (mood === 'happy') { mood = 'sad'; w *= .7; } else if (mood === 'sad') { mood = 'happy'; w *= .4; } else w *= .25; }
      score[mood] += w;
    }
    // stress: words of weight (not the small ones), more for a feeling's word, a word in capitals or after "so"/"very", and the last
    // such word of each phrase (where English puts its main stress)
    if (!LIGHT.has(x.w) || big || hit) {
      let s = .45 + Math.min(.3, x.w.length * .03) + (hit ? .2 : 0) + (big ? .35 : 0) + (k > 1.4 ? .15 : 0);
      const next = words[i + 1], last = !next || phrases.some(e => e >= x.end && e < next.at);
      if (last) s += .25;
      stress.push({ at: x.at, end: x.end, w: Math.min(1, s) });
    } else if (NEG.has(x.w) && score.angry + score.sad > 0) stress.push({ at: x.at, end: x.end, w: .55 });
  }
  // keep the strongest words: about one in each phrase, and never two side by side
  stress.sort((a, b) => b.w - a.w);
  const keep = [], most = Math.max(1, Math.round(phrases.length * 1.5));
  for (const s of stress) { if (keep.length >= most) break; if (keep.some(q => Math.abs(q.at - s.at) < 6 && q !== s)) continue; keep.push(s); }
  keep.sort((a, b) => a.at - b.at);
  // the marks: "!" lifts anger, joy and surprise, a "?!" is surprise, "..." sorrow or doubt
  if (shout) { const k = Math.min(2, shout) * .35; let top = null; for (const q of ['angry', 'scared', 'happy']) if (score[q] > 0 && (!top || score[q] > score[top])) top = q; if (top) score[top] += k; else score.surprise += k * .8; }
  if (/\?!|!\?/.test(text)) score.surprise += .9;
  if (/\.\.\.|…/.test(text)) score.sad += .25;
  if (caps >= 2) score.angry += .3;
  const lead = text.trim(), ask = /\?/.test(text) || ASKS.test(lead) && !/[.!]\s*$/.test(lead);
  if (ask && score.surprise > 0) score.surprise += .2;
  let mood = null, best = 0, total = 0;
  for (const k in score) { total += score[k]; if (score[k] > best) { best = score[k]; mood = k; } }
  if (best < .5) mood = null;
  const amount = mood ? Math.min(1, (best - .35) / 1.4 + .25) * (best / Math.max(1e-6, total) > .6 ? 1 : .75) : 0;
  const cue = name => { const out = []; for (const rx of CUE_RX[name]) { rx.lastIndex = 0; let q; while ((q = rx.exec(text))) out.push(q.index + q[1].length); } return out.length ? [...new Set(out)].sort((a, b) => a - b) : false; };
  const think = THINK.test(lead) || /^\s*(\.\.\.|…)/.test(text) || /\b(um+|uh+|er+m?|hmm+)\b/i.test(text) ? [0] : false;
  const r = {
    text, mood, face: mood ? FACE[mood] : null, amount: +amount.toFixed(3), score,
    ask: ask ? [Math.max(0, (phrases.filter(e => /\?/.test(text[e] || '')).pop() ?? text.length) - 12)] : false,
    think, doubt: cue('doubt'), deny: cue('deny'), agree: cue('agree'),
    stress: keep, phrases, loud: Math.min(1, shout * .3 + caps * .2),
  };
  CACHE.set(text, r); if (CACHE.size > 64) CACHE.delete(CACHE.keys().next().value);
  return r;
}
