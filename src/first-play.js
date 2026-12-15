// A local timeline per Play. All marks share performance.now's origin. Code,
// kit and surface waits can overlap, so these are timestamps, never a sum.
// No event payloads, camera data, player identifiers or save contents.
const attempts = [];
let sequence = 0;
export const playTraces = () => attempts;
export function cardTiming(s, load) {
  s.cardTiming = { ...load, card: performance.now() };
}
export function shown(s) {
  s.cardTiming.shown = performance.now();
}
export function playPressed(s) {
  const timing = { ...s.cardTiming, play: performance.now() };
  s.attempt = { id: s.def.id, playId: ++sequence, timing };
  attempts.push(s.attempt);
  if (attempts.length > 30) attempts.shift();
  return s.attempt;
}
export function markPlay(s, name) {
  const t = s.attempt?.timing;
  if (t && t.left == null) t[name] ??= performance.now();
}
// Take this while the cover is still up. New shaders can legitimately be
// requested by the very first movement, or by the next section of a level.
export function gateTrace(s, waits, pending, timedOut) {
  const queue = s.starting?.queueTrace?.();
  if (s.starting) s.starting.queueTrace = null;
  if (!s.attempt || s.attempt.timing.left != null) return;
  const { frames, steady, skipped } = s.starting;
  s.attempt.gate = { frames, steady: steady.calm, skipped: skipped || 0, pending: pending || 0,
    required: waits.hard, optional: waits.soft, timedOut };
  if (queue) s.attempt.gate.queue = queue;
  markPlay(s, 'settled');
}
export function finishStart(s, backend, parts) {
  if (!s.attempt) return;
  s.attempt.backend = backend;
  if (parts) s.attempt.parts = parts;
  markPlay(s, 'ready');
}
export function accepted(s, kind) {
  const a = s.attempt;
  if (a && a.timing.ready != null && a.timing.left == null && !a.input) {
    a.input = kind;
    markPlay(s, 'input');
  }
}
export function drawn(s) {
  const t = s.attempt?.timing;
  if (!t || t.left != null || t.afterInput != null) return;
  if (t.ready != null) t.draw ??= performance.now();
  else if (s.starting?.phase === 'warm') t.covered ??= performance.now();
  if (t.input != null) t.afterInput = performance.now();
}
export function playLine(attempt) {
  const t = attempt.timing, parts = [];
  const span = (name, a, b) => {
    if (t[a] != null && t[b] != null) parts.push(name + ' ' + Math.round(t[b] - t[a]) + ' ms');
  };
  span(t.cache ? 'cached file' : 'download', 'requested', 'code');
  span('kits', 'promoted', 'kits');
  span('card wait', 'evaluated', 'card');
  span('construction', 'making', 'made');
  span('surfaces', 'surfaces', 'textured');
  span('shaders settled', 'shaderWait', 'shaders');
  const q = attempt.gate?.queue;
  if (q) {
    parts.push(`shader queue ${q.built}/${q.jobs} jobs, ${q.pipelines} pipelines, peak ${q.peakInFlight} in flight`);
    parts.push(`prior work ${q.serialMs} ms, preparing ${q.buildMs} ms, yielded ${q.yieldMs} ms, at capacity ${q.capacityMs} ms, final wait ${q.tailMs} ms`);
  }
  span('Play to covered draw', 'play', 'covered');
  span('Play to ready', 'play', 'ready');
  span('ready to input', 'ready', 'input');
  span('input to update', 'input', 'afterUpdate');
  span('input to draw', 'input', 'afterInput');
  if (attempt.gate?.timedOut) parts.push('loading timeout');
  if (!t.ready && t.left) parts.push('left during loading');
  return 'Play #' + attempt.playId + ' · ' + attempt.id + ' · ' + parts.join(' · ');
}
