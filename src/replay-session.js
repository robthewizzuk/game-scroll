// Load on demand in maker tools or for an opted-in local challenge. A replay runs
// a fresh game. It never drives the live card or calls the player's real API.
import { Replayer } from './kit/replay.js';
import { rng } from './kit/math.js';
import { isolatedTicks, tickRate, runTicks, beforeDraw } from './kit/tick.js';
import { drawGame, ownedBy, ownedRound, release } from './kit/cleanup.js';
import { cancelControls } from './kit/control-owner.js';
import { hapticSettings } from './kit/device.js';
import { sound } from './sfx.js';
import { isolatedApi } from './play-isolation.js';
import { checkFrame, checks, observation, replayHeader } from './replay-tape.js';
import { replayKnobs } from './replay-knobs.js';
import { freshReplay, gameVersion } from './game-version.js';
export { captureInputs } from './replay-tape.js';

// Keep the substitution synchronous. Loading a kit, yielding to the browser or
// awaiting an ordinary promise must never leave a clock installed on another card.
function sandbox() {
  const ticks = isolatedTicks();
  return (random, seconds, fn) => {
    const previous = Math.random, date = Date.now, now = Object.getOwnPropertyDescriptor(performance, 'now');
    const muted = sound.muted, haptics = hapticSettings.on;
    try {
      Math.random = random;
      Date.now = () => 1704067200000 + Math.round(seconds * 1000);
      Object.defineProperty(performance, 'now', { configurable: true, value: () => 1000 + seconds * 1000 });
      sound.muted = true; hapticSettings.on = false;
      return ticks(fn);
    } finally {
      Math.random = previous; Date.now = date;
      if (now) Object.defineProperty(performance, 'now', now);
      else delete performance.now;
      sound.muted = muted; hapticSettings.on = haptics;
    }
  };
}

function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
}

const cancelled = () => new DOMException('Replay cancelled', 'AbortError');
// A shared kit can still be loading when Studio closes or the player
// leaves. End this replay without cancelling work another card may need.
function waitFor(task, signal) {
  if (!signal) return task;
  let stop;
  const gone = new Promise((_, reject) => {
    stop = () => reject(cancelled());
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
  return Promise.race([task, gone]).finally(() => signal.removeEventListener('abort', stop));
}

/**
 * Record with {hash, seed, ticks, inputs: [[tick, 'down', x, y, 0], ...]} or a captureInputs().data().
 * Verify with {hash, tape}. overrides pins named knobs. drive optionally runs the isolated game interactively.
 * hz sets display cadence. Tick indices start at 0.
 */
export async function runReplay(def, opts = {}) {
  if (opts.signal?.aborted) throw cancelled();
  const version = gameVersion(def);
  if (version && opts.hash && opts.hash !== version) throw Error('Incompatible replay content hash');
  const tape = replayHeader(def, { ...opts, hash: version || opts.hash });
  const expected = opts.tape?.checks ?? opts.checks, actual = checks(), hz = opts.hz ?? 60;
  if (!Number.isInteger(hz) || hz < 0 || hz > 240) throw Error('Invalid replay display rate');
  const { width, height, streams } = tape;
  let simulate;
  const play = new Replayer(tape), drawRandom = rng(streams.draw);
  // Sampling belongs to this clock too. An inspector must never consume
  // randomness from either the simulation or the live player's card.
  const inspectRandom = rng(streams.setup), inspect = fn => simulate(inspectRandom, seconds, fn);
  const rate = tickRate(def);
  if (rate && tape.rate !== rate) throw Error('Replay clock differs from the fixed game tick');
  let owner, game, score = 0, won = false, over = false, draws = 0, seconds = 0, phase = 0, final, index = 0;
  let open = true;
  function ensureOpen() { if (!open || opts.signal?.aborted) throw cancelled(); }
  function closePass() {
    if (!owner) return;
    try {
      simulate(rng(streams.setup), seconds, () => {
        try { game?.dispose?.(); } finally { release(owner); }
      });
    } finally { owner = game = null; }
  }
  const ctx = opts.ctx ?? (hz ? document.createElement('canvas').getContext('2d') : null);
  if (ctx?.canvas) { ctx.canvas.width = width; ctx.canvas.height = height; }
  const draw = () => {
    if (++draws > 72001) throw Error('Replay display budget exceeded');
    simulate(drawRandom, seconds, () => {
      const alpha = beforeDraw(owner, rate);
      if (game.draw) drawGame(owner, ctx, alpha);
      opts.onDraw?.(ctx, play.i, score);
    });
  };
  try {
    for (let pass = 0; ; pass++) {
      ensureOpen();
      simulate = sandbox();   // A failed kit setup may already have changed its clock or mixer.
      owner = { def, replay: true, w: width, h: height };
      owner.replayKnobs = replayKnobs(tape, opts.overrides);
      const api = isolatedApi(width, {
        score(n) {
          if (!Number.isFinite(n)) return;
          score = n;
          if (def.goal && n >= def.goal) won = true;
        },
        win() { won = true; },
        over() { over = true; },
      });
      try {
        simulate(rng(streams.setup), 0, () => ownedBy(owner, () => {
          owner.def = freshReplay(def);
          owner.game = game = owner.def.make(api);
          ownedRound(owner, () => game.reset());
          if (tape.route) game.challenge({ ...tape.route });
          game.resize?.(width, height);
        }));
        break;
      } catch (e) {
        if (!e?.kitLoading || pass >= 32) throw e;
        closePass();
        await waitFor(e.kitLoading, opts.signal);
        score = 0; won = over = false;
      }
    }
    const { knobs, setKnobs, prepared } = owner.replayKnobs;
    Object.assign(tape, prepared());
    // Tabletop hit testing uses the first draw's projection, just as it does after Play.
    if (hz) draw();
    else simulate(drawRandom, seconds, () => beforeDraw(owner, rate));   // tick.slow on the very first input needs its card
    const receiver = {
      down: (...args) => game.down?.(...args),
      move: (...args) => game.move?.(...args),
      up: (...args) => game.up?.(...args),
      key: (...args) => game.key?.(...args),
      cancel(id) { try { game.cancel?.(id); } finally { cancelControls(owner, id); } },
      update(dt) { runTicks(owner, rate, dt, h => game.update(h)); },
    };
    if (opts.drive) {
      ensureOpen();
      const controls = {
        owner, game, knobs,
        get score() { return score; }, get won() { return won; }, get over() { return over; },
        setKnobs(patch) { ensureOpen(); return setKnobs(patch); },
        draw() { ensureOpen(); draw(); },
        // Extra Studio reads have no fixed cadence. Give each its own random
        // stream so polling never advances the exported checks or simulation.
        sample(fn) { ensureOpen(); return simulate(rng(streams.setup), seconds, fn); },
        captureFrame(capture, dt) { ensureOpen(); return inspect(() => capture.frame(dt, game, score, won, over)); },
        update(events = [], dt = 1 / tape.rate) {
          ensureOpen();
          checkFrame(events, dt);
          if (rate && dt !== 1 / rate) throw Error('Replay frame differs from the fixed game tick');
          simulate(play.rng, seconds, () => {
            for (const [kind, ...args] of events) receiver[kind](...args);
            receiver.update(dt);
          });
          seconds += dt; play.i++;
          return dt;
        },
      };
      return await waitFor(opts.drive(controls), opts.signal);
    }
    let change = 0, offset = 0;
    function apply(tick, after) {
      const row = tape.knobChanges[change];
      if (row?.[0] === tick && row[1] === after) { setKnobs(row[2]); change++; }
    }
    if (tape.knobChanges.length) for (const kind of ['down', 'move', 'up', 'key', 'cancel']) {
      const send = receiver[kind];
      receiver[kind] = (...args) => { send(...args); apply(play.i - 1, ++offset); };
    }
    while (!play.done) {
      if (opts.yieldTurn && play.i && play.i % 128 === 0) await waitFor(opts.yieldTurn(), opts.signal);
      if (opts.signal?.aborted) throw cancelled();
      const tick = play.i;
      if (change < tape.knobChanges.length) apply(tick, offset = 0);
      const dt = simulate(play.rng, seconds, () => play.step(receiver));
      seconds += dt;
      // Table tween completions and their continuations run between simulation steps,
      // independently of how often the display paints. No timers or real device input.
      if (def.era === 'board') { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
      ensureOpen();
      final = inspect(() => observation(game, score, won, over));
      if (!actual.append(tick, final)) throw Error('Replay observations exceed 2 MiB');
      if (expected) {
        if (expected[index + 1]?.[0] === tick) index++;
        const reference = expected[index][1];
        if (!same(reference, final)) return { ok: false, tick, expected: reference, actual: final, tape: opts.tape || { ...tape, checks: expected } };
      }
      opts.onTick?.(tick, final);
      phase += hz * dt;
      while (phase >= 1 - 1e-8) { phase--; draw(); }
      if (over && !play.done) throw Error('Round ended at tick ' + tick + ' before the final recorded tick');
    }
    return { ok: true, tick: tape.ticks - 1, final, draws, won, over, tape: { ...tape, checks: actual.list } };
  } finally {
    open = false;
    closePass();
  }
}
