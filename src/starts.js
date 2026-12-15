// How each 3D start went on this phone: where the time between Play and the round went. The loading screen's
// wait (main.js getReady) is cut into what the card was doing frame by frame: being made (and what the making
// waited for: the graphics chip, people, textures), the round's reset(), its first frames drawn under the cover
// (and what they waited for: shaders, cluster detail), the first step, and the cover's last moment. Each part has
// its time, its frames, and its longest frame (a long one is the main thread held: the game's own code, or a
// build in one go). Kept on the phone (the last 30), shown in the QA report and the phone tour, and read by
// scripts/second-start.cjs. Only this phone's own starts: nothing is sent anywhere.
import { store } from './util.js';

const K = 'gs_starts', MOST = 30;
const list = store.get(K, []);

// The animation timestamp is for pacing. A long make() can finish between
// that timestamp and this callback. Measure on the same clock as reset().
export function startFrame(s, at = performance.now()) {
  const st = s.starting;
  const label = s.loading || s.asleep ? 'making' + (s.what ? ' (' + s.what + ')' : '')
    : st.phase !== 'warm' ? 'cover'
    : (st.stepped ? 'first step' : 'first frames') + (st.hard && st.what ? ' (waiting for ' + st.what + ')' : '');
  startPart(st, at, label);
}

/** The app: a start's time from now on is `label`'s (the time since the last call is the last label's). */
export function startPart(st, now, label) {
  if (st.lab !== undefined && st.lt != null && now > st.lt) {
    const g = now - st.lt, p = (st.parts ||= {})[st.lab] ||= [0, 0, 0];
    p[0] += g; p[1]++; if (g > p[2]) p[2] = g;
  }
  st.lab = label; st.lt = now;
}
/** The app: the round has started. Keeps the start's parts and returns them. */
export function startDone(id, st, now, backend) {
  startPart(st, now, '');
  const r = { id, at: Date.now(), ms: Math.round(now - st.at), first: !!st.first, made: !!st.was, rest: st.rest || '', backend: backend || '',
    parts: Object.entries(st.parts || {}).map(([k, [ms, n, most]]) => [k, Math.round(ms), n, Math.round(most)]) };
  list.push(r); if (list.length > MOST) list.splice(0, list.length - MOST);
  store.set(K, list);
  return r;
}
/** This phone's last starts, oldest first. */
export const starts = () => list;
/** One start as a line: "long-shadow, made again: 6.2 s · making 3.1 s (longest frame 2.9 s) · ..." */
export function startLine(r) {
  const s = ms => (ms / 1000).toFixed(1) + ' s';
  const parts = r.parts.filter(p => p[1] >= 50);   // (the parts under a twentieth of a second are left out)
  return `${r.id}${r.backend ? ' ' + r.backend : ''} ${r.made ? 'made at Play' : 'already made'}${r.rest === 'made' ? ' (made while it rested on screen)' : r.rest ? ' (readied while it rested on screen)' : ''}${r.first ? ', first round' : ''}: ${s(r.ms)} · ` +
    parts.map(([k, ms, n, most]) => `${k} ${s(ms)} (${n} frame${n === 1 ? '' : 's'}${n > 1 ? ', longest ' + s(most) : ''})`).join(' · ');
}
