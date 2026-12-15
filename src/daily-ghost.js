// One local route for the current calendar day. The game can draw the best path
// but never receives the recording or storage key. Normal rounds do none of this.
import { gameVersion } from './game-version.js';
import { roundLifetime } from './kit/cleanup.js';
import { Ghost } from './kit/replay.js';
import { tickRate } from './kit/tick.js';
import { captureInputs, runReplay } from './replay-session.js';
import { validVersion } from './replay-tape.js';
import { store } from './util.js';

const PATH_LIMIT = 4096;
const dayOf = now => Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
const yieldTurn = () => new Promise(resolve => setTimeout(resolve, 0));
// A failed read must never be mistaken for an empty slot and replace a
// faster run. A missing key returns null. An unreadable one returns undefined.
function readRecord(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return undefined; }
}

function readBest(saved, route, def, rate) {
  if (!saved || saved.v !== 1 || saved.day !== route.day || saved.hash !== route.hash ||
    saved.rules !== route.rules || saved.room !== route.room || !Number.isInteger(saved.ticks) ||
    saved.ticks < 1 || saved.ticks > 18000 || typeof saved.path !== 'string' || saved.path.length > PATH_LIMIT) return null;
  const ghost = Ghost.unpack(saved.path);
  if (!ghost.length || Math.abs(ghost.length - saved.ticks / rate) > .011) return null;
  if (!ghost.v.every(v => v.length === 2 && v[0] >= 0 && v[0] <= def.w && v[1] >= 0 && v[1] <= def.h)) return null;
  return { ghost, ticks: saved.ticks };
}

/** After a normal reset, before the first input. The host keeps daily rounds outside ordinary rewards. */
export function startDaily(card, { now = () => new Date() } = {}) {
  const { def, game } = card, { rooms, rules } = def.dailyRoute || {};
  const hash = gameVersion(def), rate = tickRate(def);
  if (!validVersion(hash) || !rate || def.uses?.length || def.location ||
    !Number.isSafeInteger(rooms) || rooms < 1 || !Number.isSafeInteger(rules) || rules < 1 ||
    !game.challenge || !game.inspect || !['x', 'y', 'room', 'solved'].every(k => game.replayFields?.includes(k))) return false;
  const day = dayOf(now()), room = day % rooms;
  const route = { day, room, hash, rules };
  const key = ['gs_daily_ghost', def.id, rules, hash].join('/');
  const signal = roundLifetime(card)?.signal;
  const best = () => readBest(readRecord(key), route, def, rate);
  const currentRoute = () => card.replay === session && !signal?.aborted && card.game === game &&
    card.def === def && gameVersion(def) === hash && def.dailyRoute?.rules === rules &&
    def.dailyRoute?.rooms === rooms && tickRate(def) === rate && dayOf(now()) === day;
  const previous = best();
  let bestTicks = previous?.ticks, ticks = 0, state = 'waiting', pending;
  let capture = captureInputs({ seed: day >>> 0, checks: true });
  const status = () => ({ state, room: room + 1, seconds: ticks / rate, best: bestTicks ? bestTicks / rate : null });
  game.challenge({ room, rules, ghost: previous?.ghost ?? null, best: status().best });

  async function verify(input) {
    // Replay only a candidate for a new best. Work in short batches off the live update path.
    await yieldTurn();
    if (!currentRoute()) return 'interrupted';
    const ghost = new Ghost({ every: 0 });
    let last = -1;
    const result = await runReplay(def, {
      ...input, hash, route, hz: 0, signal, yieldTurn,
      onTick(i, { simulation }) {
        if (i === 0 || i === ticks - 1 || i - last >= Math.ceil(rate / 10)) {
          ghost.record((i - last) / rate, simulation.x, simulation.y);
          last = i;
        }
      },
    });
    if (!currentRoute()) return 'interrupted';
    if (!result.ok || !result.final.simulation.solved || result.final.simulation.room !== room) return 'mismatch';
    const saved = { v: 1, ...route, ticks, path: ghost.pack(PATH_LIMIT) };
    if (!readBest(saved, route, def, rate)) return 'unavailable';
    // Another run may have finished in the meantime. Never replace a faster time with a slower one.
    const prior = readRecord(key);
    if (prior === undefined || prior?.v > 1 || prior?.day > day) return 'unavailable';
    const current = readBest(prior, route, def, rate);
    if (current && current.ticks <= ticks) { bestTicks = current.ticks; return 'finished'; }
    if (!store.set(key, saved) || best()?.ticks !== ticks) return 'unavailable';
    bestTicks = ticks;
    return 'best';
  }

  const session = {
    status,
    settled: async () => { await pending; return status(); },
    event(kind, ...args) {
      if (state === 'waiting' && (kind === 'down' || kind === 'key' && args[1] === true)) state = 'running';
      if (state === 'running') capture.event(kind, ...args);
    },
    frame(dt, current, score) {
      if (state !== 'running') return;
      ticks++;
      const sample = capture.frame(dt, current, score, card.won, card.state === 'over');
      if (!sample?.simulation || dt !== 1 / rate) state = 'unavailable';
      else if (sample.simulation.solved) {
        if (bestTicks && bestTicks <= ticks) state = 'finished';
        else {
          state = 'checking';
          try {
            pending = verify(capture.data()).then(outcome => { state = outcome; }, error => {
              state = error.name === 'AbortError' ? 'interrupted' : 'unavailable';
            });
          } catch { state = 'unavailable'; }
        }
      } else if (card.state === 'over') state = 'timeout';
      if (state !== 'running') capture = null;
    },
  };
  card.replay = session;
  return true;
}
