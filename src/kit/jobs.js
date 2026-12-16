// Work off the main thread: the kit's heavy number work (a texture's normal map and roughness
// copies, a recipe material's pixels, a sculpted mesh) done in background workers while a card says
// "Loading…", so the feed and the game being played keep moving. Plain data in, plain arrays out
// (job-worker.js; path maps in nav-worker.js, barcodes in code-worker.js). Up to three workers, started when there is work and
// let go a few seconds after.
// A phone with no workers, or a worker that won't start, just means the work is done on the main
// thread as before: every caller keeps its own way of doing the job there.
// What a loading card waits for goes first. A sound (a gun's takes, a score's stems) has its live stand-in until
// its render is in, and a game with guns and music asks for seventy of them (seconds of work on a slow phone)
// before it asks for its textures: in one line, the textures the loading screen was waiting for stood behind
// all of them. So a sound is taken only when nothing else is waiting, and sounds never hold every worker at once: the
// next texture finds one free instead of waiting for a render to finish.
// Kit use only (slices.js decides when a builder may wait for a worker).
const MOST = () => Math.max(1, Math.min(3, (typeof navigator !== 'undefined' && navigator.hardwareConcurrency || 4) - 1));

// Options are inherited only by synchronous launches. Async producers capture the signal and
// pass it explicitly when starting another job. Shared caches can choose their own lifetime.
let options = {};
export const currentJobOptions = () => options;
export function withJobOptions(overrides, fn) {
  const previous = options;
  options = { ...options, ...overrides };
  try { return fn(); } finally { options = previous; }
}

// Pools have different worker programs but compete for the same CPU and memory. Budget active
// jobs across all of them. Count transferable inputs and explicit estimates, allowing one large
// job to run alone. This is a scheduling estimate, not an estimate of the device's free memory.
export function jobBudget(limit = MOST() + 1, bytes = 32 * 1024 * 1024) {
  const required = new Set(), optional = new Set();
  let waking = false;
  return {
    active: 0, bytes: 0,
    take(q, retry) {
      required.delete(retry); optional.delete(retry);
      const cap = q.low ? Math.max(1, limit - 1) : limit;
      // A pool refills its own worker immediately. Reserve the freed
      // capacity for visible jobs in other pools until they get a turn.
      if ((q.low && required.size) || this.active >= cap || (this.active && this.bytes + q.bytes > bytes)) {
        (q.low ? optional : required).add(retry); return false;
      }
      this.active++; this.bytes += q.bytes;
      return true;
    },
    give(q) {
      this.active--; this.bytes -= q.bytes;
      if ((required.size || optional.size) && !waking) {
        waking = true;
        Promise.resolve().then(() => {
          waking = false;
          const ready = [...required, ...optional]; required.clear(); optional.clear();
          for (const f of ready) f();
        });
      }
    },
  };
}
const shared = jobBudget();
const now = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
const cancelled = () => Object.assign(Error('Job cancelled'), { name: 'AbortError' });

// These three module workers announce when their imports have run. A
// WebView that never starts the script should not take a whole sculpt's
// time to fall back. The first real reply also counts on older workers.
export function watchStart(w) {
  if (w.addEventListener) {
    const timer = setTimeout(() => w.onerror?.({ type: 'timeout' }), 1800);
    w.addEventListener('message', () => clearTimeout(timer), { once: true });
  }
  return w;
}

// Some WebViews can lose a worker without delivering an error. Start the
// clock on dispatch, never in the queue. Reuse the normal failure path so
// we give the slot and its bytes back and the caller builds locally. Leave
// longer for large sculpts and for a bundled head's 5 s file read.
export function watchJob(w, kind) {
  const ms = /^(vehicle|surface|recipe|slim|foliage|wares)$/.test(kind) ? 3500 : kind === 'head' ? 7500 : 20000;
  return setTimeout(() => w.onerror?.({ type: 'timeout' }), ms);
}

// A pool of up to most() workers. A running job has a dedicated worker until it settles. Its
// caller owns cancellation, so keyed builders can keep the worker until the last subscriber goes.
export function pool(start, most, after = 4000, budget = shared) {
  const idle = [], waiting = new Map(), queue = [], slow = [];
  const stats = { started: 0, done: 0, failed: 0, cancelled: 0, workers: 0, waitMs: 0, runMs: 0, bytes: 0 };
  let off = typeof Worker !== 'function', seq = 0, rest = 0, lows = 0, keepUntil = 0, keepMost = 0;
  let limit = Infinity;
  function stop(w) {
    w.onmessage = w.onerror = w.onmessageerror = null;
    w.terminate?.();
    stats.workers--;
  }
  function letGo() {
    limit = Infinity;
    const keep = now() < keepUntil ? Math.min(keepMost, idle.length) : 0;
    for (const w of idle.splice(keep)) stop(w);
    if (keep) rest = setTimeout(letGo, keepUntil - now() + 10);
  }
  function finish(q, error, result) {
    q.signal?.removeEventListener('abort', q.cancel);
    if (q.w) {
      clearTimeout(q.timer);
      waiting.delete(q.id);
      if (q.low) lows--;
      budget.give(q);
      stats.runMs += now() - q.start;
    }
    if (error) {
      if (error.name === 'AbortError') stats.cancelled++; else stats.failed++;
      q.reject(error);
    } else { stats.done++; q.resolve(result); }
  }
  function worker() {
    const w = start(); stats.workers++;
    w.onmessage = e => {
      if (e.data?.id == null && e.data?.error) return w.onmessageerror?.();   // the worker couldn't read the request
      const q = waiting.get(e.data?.id);
      if (!q || q.w !== w) return;   // a queued message from a terminated worker
      idle.push(w);
      finish(q, e.data.error === undefined ? null : new Error(e.data.error), e.data.r);
      pump();
    };
    // A transfer can fail at either end. A messageerror has no usable job
    // id, but a worker has at most one outstanding request.
    w.onmessageerror = w.onerror = event => {
      if (!w.onerror) return;
      const i = idle.indexOf(w); if (i >= 0) idle.splice(i, 1);
      stop(w);
      // A slow job says nothing about its neighbours. Drain on the
      // survivors without starting replacements in a busy WebView.
      if (event?.type === 'timeout' && stats.workers) limit = stats.workers;
      else off = true;
      for (const q of waiting.values()) if (q.w === w) finish(q, new Error('worker'));
      pump();
    };
    return w;
  }
  function pump() {
    clearTimeout(rest);
    while ((queue.length || slow.length) && !off) {
      const list = queue.length ? queue : slow, q = list[0];
      if (q.signal?.aborted) { list.shift(); finish(q, cancelled()); continue; }
      const slots = Math.min(limit, most());
      if (q.low && lows >= Math.max(1, slots - 1)) break;
      if (!idle.length && stats.workers >= slots) break;
      if (!budget.take(q, pump)) break;
      let w;
      try { w = idle.pop() || worker(); }
      catch { budget.give(q); off = true; break; }
      list.shift();
      q.w = w; q.id = ++seq; waiting.set(q.id, q);
      if (q.low) lows++;
      q.start = now(); stats.waitMs += q.start - q.queued; stats.bytes += q.bytes;
      q.timer = watchJob(w, q.kind);
      try { w.postMessage({ id: q.id, kind: q.kind, data: q.data }, q.transfer); }
      catch (e) { idle.push(w); finish(q, e); }
    }
    if (off) for (const q of [...queue.splice(0), ...slow.splice(0)]) finish(q, new Error('worker'));
    if (idle.length && !queue.length && !slow.length && !waiting.size) rest = setTimeout(letGo, after);
  }
  return {
    stats, canRun: () => !off,
    // Studio gets counts and short timings only. No job arguments, buffers or callbacks.
    inspect: import.meta.env && import.meta.env.MODE === 'bundled' ? () => {
      const t = now();
      const task = q => ({ kind: q.kind, optional: q.low, bytes: q.bytes, ms: Math.round(t - (q.start ?? q.queued)) });
      return { workers: stats.workers, running: [...waiting.values()].map(task),
        queued: queue.length + slow.length, next: queue.slice(0, 6).concat(slow.slice(0, 6)).slice(0, 6).map(task) };
    } : undefined,
    /** Keeps up to most idle workers for ms more (from now), for repeated work during play. */
    hold(ms, most = Infinity) { keepUntil = Math.max(keepUntil, now() + ms); keepMost = most; },
    run(kind, data, transfer = [], { signal, priority, bytes = 0 } = options) {
      if (signal?.aborted) return Promise.reject(cancelled());
      if (off) return Promise.reject(new Error('worker'));
      stats.started++;
      const low = kind === 'sound' || priority === 'optional';
      bytes = Math.max(bytes, transfer.reduce((n, buffer) => n + (buffer.byteLength || 0), 0));
      return new Promise((resolve, reject) => {
        const q = { kind, data, transfer, resolve, reject, low, queued: now(), signal, bytes };
        const list = low ? slow : queue;
        if (signal) {
          q.cancel = () => {
            if (q.w) stop(q.w);
            else { const i = list.indexOf(q); if (i < 0) return; list.splice(i, 1); }
            finish(q, cancelled());
            pump();
          };
          signal.addEventListener('abort', q.cancel, { once: true });
        }
        list.push(q); pump();
      });
    },
  };
}
const work = pool(() => watchStart(new Worker(new URL('./job-worker.js', import.meta.url), { type: 'module' })), MOST);
// path maps have a worker of their own: it carries the path-finding engine, which the others don't need
const maps = pool(() => new Worker(new URL('./nav-worker.js', import.meta.url), { type: 'module' }), () => 1);
// and so does the barcode reader (gs.vision's Scanner): it carries ZXing
const codes = pool(() => new Worker(new URL('./code-worker.js', import.meta.url), { type: 'module' }), () => 1);

// and so do creatures (gs.models.creature): they carry the sculptor people are made with
const beasts = pool(() => new Worker(new URL('./models/creature-worker.js', import.meta.url), { type: 'module' }), MOST);
// and so does the traced level (ray traced reflections): it carries the tree builder
const traces = pool(() => new Worker(new URL('./trace-worker.js', import.meta.url), { type: 'module' }), () => 2);

// tests and the loading measurements read this (nothing else does)
export const stats = work.stats, navStats = maps.stats;
export const jobSnapshots = () => Object.fromEntries(Object.entries({ work, maps, codes, beasts, traces })
  .map(([key, pool]) => [key, pool.inspect?.()]).filter(([, row]) => row && (row.workers || row.queued)));
/** Can work be handed to a worker here? (No: do it on the spot.) */
export const canRun = work.canRun, canRunNav = maps.canRun;
/**
 * Runs one job in a worker: kind is a job job-worker.js knows ('surface', 'recipe', 'sculpt', 'rock', 'sound'), data
 * what it needs (plain values and arrays), transfer the array buffers in data to hand over without a
 * copy (they are gone from here afterwards). A promise of the answer; it rejects when the job failed
 * or there are no workers, and the caller then does the work itself.
 */
export const run = work.run;
/**
 * Things will be asked for in play for a while (gs.models.generate.make): the workers for jobs (a thing's textures go to
 * several at once) and one for creatures (a creature is one job; a worker's memory is not given back while it lives, and
 * a big animal's sculpt takes a lot) stay started for ms after their last job, not a few seconds.
 */
export const holdWorkers = (ms = 30000) => { work.hold(ms); beasts.hold(ms, 1); };
/** The same for a path map (nav-worker.js): data { pos, idx, cfg }, the answer the map's bytes. */
export const runNav = (data, transfer) => maps.run('nav', data, transfer);
/** The same for a creature (creature-worker.js): data its plan, the answer its sculpted piece. canRunCreature(): is there a worker for it? */
export const runCreature = plan => beasts.run('creature', plan), canRunCreature = beasts.canRun;
/**
 * A creature sculpted on several workers at once: its grid measured in `of` parts in the job workers (data { job, part, of },
 * the answer a part, or null: they are the ones kept started in play, holdWorkers), then sculpted from them in a creature
 * worker (runCreatureFrom: data { job, grid }, the parts' arrays handed over). creatureWorkers(): how many parts.
 */
export const runCreaturePart = data => work.run('creatureGrid', data), creatureWorkers = MOST;
export const runCreatureFrom = (data, transfer) => beasts.run('creature', data, transfer);
/** A creature dressed (creature-dress.js) in the same workers: data { job, p, plan, o, layers, slim }, the answer { w (geo-wire.js), lo, hi }. */
export const runCreatureDress = data => beasts.run('dress', data);
/** The same for a look for barcodes (code-worker.js): data { pixels, w, h, opts }, the answer what it found. canRunCode(): is there a worker for it? */
export const runCode = (data, transfer) => codes.run('code', data, transfer), canRunCode = codes.canRun;
/** The same for a block of the traced level (trace-worker.js): data what trace-build.js's buildBlock takes, the answer the block. canRunTrace(): is there a worker for it? */
export const runTrace = (data, transfer) => traces.run('block', data, transfer), canRunTrace = traces.canRun;
