// The feed's late frames on this phone: a frame of the feed (no round being played, no loading screen) that came
// HITCH ms or more after the one before, while a finger was on the feed or it was still moving or had just come to
// rest, is kept with what was going on: the card on screen, whether it was resting (main.js REST), how much of the gap
// the page's own main thread was busy (the browser's long animation frames, where it has them, with the scripts that
// ran longest), and what the app and its kits had started just before (src/kit/hitchnotes.js: the graphics device made,
// shaders made ahead, kept shader texts read or written, cards made or let go). A gap the main thread was mostly free
// in was the graphics process or the phone itself (the device being made, a shader compiled, memory being found).
// Kept on the phone (the last 30), shown in the QA report and the phone tour. Only this phone's own: nothing is sent.
import { store } from './util.js';
import { hitchNotes } from './kit/hitchnotes.js';

const K = 'gs_feed_hitches', MOST = 30, HITCH = 100;
const list = store.get(K, []);
// the browser's long animation frames (Chrome 123+, Android's web view): when, how long, and the scripts in them
const loafs = [];
let away = true;
try {
  new PerformanceObserver(l => { for (const e of l.getEntries()) { loafs.push(e); if (loafs.length > 40) loafs.shift(); } }).observe({ type: 'long-animation-frame', buffered: false });
} catch (_) { /* not in this browser: the gap is kept without them */ }
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { away = true; });
const file = u => String(u || '').split('/').pop().replace(/\?.*$/, '');

let last = 0;
/**
 * The app, at the top of each frame. feed: this frame is the feed's (not a round, not a loading screen) and the
 * feed was touched or moving a moment ago. what(): the state to keep with a late frame ({ card, rested, ... }).
 */
export function hitchFrame(now, feed, what) {
  const gap = last ? now - last : 0; last = now;
  if (away) { away = typeof document !== 'undefined' && document.visibilityState !== 'visible'; return; }   // (the app was put away: that gap is not the feed's)
  if (!feed || gap < HITCH || gap > 20000) return;
  const from = now - gap;
  let main = 0; const scripts = [];
  for (const e of loafs) {
    const a = Math.max(from, e.startTime), b = Math.min(now, e.startTime + e.duration); if (b <= a) continue;
    main += b - a;
    for (const x of e.scripts || []) scripts.push([Math.round(x.duration), x.invoker || x.invokerType || '', x.sourceFunctionName || '', x.sourceURL ? file(x.sourceURL) + ':' + (x.sourceCharPosition ?? '') : '']);
  }
  scripts.sort((a, b) => b[0] - a[0]);
  const notes = hitchNotes(from - 300, now).map(([t, w, ms]) => [Math.round(t - from), w, Math.round(ms)]);
  let state = {}; try { state = what() || {}; } catch (_) { /* kept without it */ }
  const mem = typeof performance !== 'undefined' && performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
  const r = { at: Date.now(), ms: Math.round(gap), main: loafs.length || main ? Math.round(main) : null, scripts: scripts.slice(0, 3), notes: notes.slice(-8), mem, ...state };
  list.push(r); if (list.length > MOST) list.splice(0, list.length - MOST);
  store.set(K, list);
}
/** This phone's last late feed frames, oldest first. */
export const hitches = () => list;
/** One as a line: "24 Nov 21:40 · 640 ms on solis-bay (resting, warm) · main thread busy 40 ms · just before: +0 ms graphics device made (610 ms)" */
export function hitchLine(r) {
  const d = new Date(r.at), when = `${d.getDate()} ${d.toLocaleString('en', { month: 'short' })} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const busy = r.main == null ? 'main thread not measured' : r.main >= r.ms / 2 ? `main thread busy ${r.main} ms` : `main thread free (busy ${r.main} ms): the graphics process or the phone`;
  const sc = (r.scripts || []).filter(x => x[0] >= 20).map(([ms, inv, fn, src]) => `${ms} ms ${inv}${fn ? ' ' + fn : ''}${src ? ' ' + src : ''}`).join('; ');
  const nt = (r.notes || []).map(([t, w, ms]) => `${t >= 0 ? '+' : ''}${t} ms ${w}${ms ? ' (' + ms + ' ms)' : ''}`).join('; ');
  return `${when} · ${r.ms} ms on ${r.card || '?'}${r.era ? ' ' + r.era : ''}${r.rested ? ' (resting: ' + r.rested + ')' : ''}${r.asleep ? ', a picture' : ''}${r.moving ? ', ' + r.moving : ''} · ${busy}${sc ? ' · scripts: ' + sc : ''}${nt ? ' · just before: ' + nt : ''}${r.making ? ' · being made: ' + r.making : ''}${r.mem ? ' · ' + r.mem + ' MB' : ''}`;
}
