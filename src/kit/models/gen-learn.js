// What the player taught gs.models.generate on this device: when a game asks "did you mean" and the player picks a
// thing (generate.learn), the words of the prompt that name the thing ('seal', 'zorbleflux sword') are made as that
// thing from then on, in every game ('a big grey seal' too, 'three seals'), and are sure (no more asking). Kept on the
// device only (the app's own storage), the newest MOST of them; generate.forget() takes one or all back. Kit use only.
import { store } from '../../util.js';

const KEY = 'gs_models_learnt', MOST = 200;
let LEARNT = null;
const all = () => LEARNT || (LEARNT = new Map((store.get(KEY, []) || []).filter(e => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string')));
const save = () => store.set(KEY, [...all()]);
const clean = s => String(s || '').toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Remembers that these words are this thing (its name, as generate makes it by name). */
export function learnWords(words, as) {
  const k = clean(words), v = clean(as);
  if (!k || !v || k === v) return false;
  const m = all(); m.delete(k); m.set(k, v);
  while (m.size > MOST) m.delete(m.keys().next().value);   // (the oldest first)
  save(); return true;
}
/** Forgets what these words were taught to be, or everything taught when none are given. */
export function forgetWords(words) {
  const m = all();
  if (words === undefined) m.clear(); else m.delete(clean(words));
  save();
}
/** What was taught, as [words, thing] pairs, oldest first. */
export const learnt = () => [...all()];

/**
 * A prompt with what was taught put in: { text, swaps } (each swap { word, as, learnt: true }). Longer words first ('grey
 * seal' before 'seal'); a plural is its word ('three seals' are three of the thing 'seal' was taught to be).
 */
export function withLearnt(text) {
  const m = all(), swaps = [];
  if (!m.size || !text) return { text, swaps };
  let out = String(text);
  for (const k of [...m.keys()].sort((a, b) => b.length - a.length)) {
    const re = new RegExp(`\\b${k.split(' ').map(w => w.replace(/[^a-z]/g, '')).join('[^A-Za-z]+')}(s|es)?\\b`, 'i');
    const hit = out.match(re);
    if (!hit) continue;
    const as = m.get(k), plural = !!hit[1] && !/s$/.test(as);
    out = out.slice(0, hit.index) + as + (plural ? 's' : '') + out.slice(hit.index + hit[0].length);
    swaps.push({ word: k, as, learnt: true });
  }
  return { text: out, swaps };
}
