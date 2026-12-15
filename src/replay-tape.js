// Only the host exports a checked run. The smaller in-game Recorder also accepts custom
// callbacks, which must never be dispatched from a file supplied to the maker tools.
import { Recorder } from './kit/replay.js';
import { knobTimeline, recordKnobs } from './replay-knobs.js';

export const ENGINE = typeof __GS_ENGINE_REV__ === 'string' ? __GS_ENGINE_REV__ : 'test';
export const validVersion = hash => typeof hash === 'string' && /^([a-f0-9]{64}|file:([a-f0-9]{12}|[a-f0-9]{64}))$/.test(hash);
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_TICKS = 18000, MAX_EVENTS = 60000, MAX_CHECK_BYTES = 2 * 1024 * 1024;
const KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Enter', 'Escape']);
const label = s => typeof s === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,30}$/.test(s);
const integer = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
const point = x => Number.isFinite(x) && Math.abs(x) <= 65536;
const pointer = id => integer(id, 0, 15);
const duration = d => Number.isFinite(d) && d > 0 && d <= 1;
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const scalar = v => v === null || typeof v === 'boolean' || Number.isFinite(v);
const sample = v => scalar(v) || Array.isArray(v) && v.length <= 128 && v.every(Number.isFinite);

// A large recording can fit each individual stream budget while exceeding
// the file limit. Check the exact bytes written by both exporters.
export function replayText(tape) {
  const text = JSON.stringify(tape) + '\n';
  if (new TextEncoder().encode(text).byteLength > MAX_FILE_BYTES) throw Error('Replay exceeds 5 MiB. Record a shorter run.');
  return text;
}

const logical = ([kind, x, y, p, id, ...more], n) => {
  if (more.length) return false;
  if (kind === 'key') return n === 3 && KEYS.has(x) && typeof y === 'boolean';
  if (kind === 'cancel') return n === 1 || n === 2 && pointer(x);
  if (!point(x) || !point(y)) return false;
  if (kind === 'move') return n === 5 && typeof p === 'boolean' && pointer(id);
  return n === 4 && (kind === 'down' || kind === 'up') && pointer(p);
};

export function checkFrame(events, dt) {
  assert(duration(dt) && Array.isArray(events) && events.length <= MAX_EVENTS
    && events.every(e => Array.isArray(e) && e.length <= 5 && logical(e, e.length)), 'frame');
}

// These are named buttons in the game's input map. Leave out analogue readings, device
// details, pointer IDs and keystrokes. The input sequence uses game-space taps and buttons.
function actions(game) {
  const snapshot = game?.actions?.snapshot?.();
  if (!snapshot || !label(snapshot.context)) return null;
  const flags = {};
  for (const name of Object.keys(snapshot.actions).sort().slice(0, 32)) {
    if (!label(name)) continue;
    const a = snapshot.actions[name];
    flags[name] = (+!!a.held) | (+!!a.pressed << 1) | (+!!a.released << 2) | (+!!a.cancelled << 3);
  }
  return { context: snapshot.context, flags };
}

// Inspectors can include arbitrary text. A game must name the small numeric observations
// that are safe to copy to a tape. A declaration is optional even on a game with inspect().
export function observation(game, score, won = false, over = false) {
  const state = { score: Number.isFinite(score) ? score : 0 };
  // A changed end condition can leave the score and every position identical.
  if (won) state.won = true;
  if (over) state.over = true;
  const map = actions(game);
  if (map) state.actions = map;
  if (game?.replayFields?.length && game.inspect) {
    const view = game.inspect(), simulation = {};
    for (const key of game.replayFields.slice(0, 32)) {
      if (!label(key)) continue;
      const value = view[key];
      if (!sample(value)) throw Error('Replay field needs a finite number, boolean, null or short numeric array');
      simulation[key] = Array.isArray(value) ? value.slice() : value;
    }
    state.simulation = simulation;
  }
  return state;
}

// Imported checks have the same shape and budget as generated ones. Reject
// nested objects and text before comparing or reporting a divergent state.
function fields(map, valid) {
  if (!object(map)) return false;
  const names = Object.keys(map);
  return names.length <= 32 && names.every(k => label(k) && valid(map[k]));
}
function validState(state) {
  if (!object(state) || !Number.isFinite(state.score)) return false;
  return Object.keys(state).every(key => {
    if (key === 'score') return true;
    if (key === 'won' || key === 'over') return state[key] === true;
    if (key === 'simulation') return fields(state.simulation, sample);
    const a = state.actions;
    return key === 'actions' && object(a) && Object.keys(a).length === 2 &&
      label(a.context) && fields(a.flags, bits => integer(bits, 0, 15));
  });
}

// Store one complete state whenever it changes. Every tick is checked, including quiet ticks.
export function checks() {
  const list = [];
  let previous, bytes = 0;
  return {
    list,
    append(tick, state) {
      const text = JSON.stringify(state);
      if (text === previous) return true;
      if ((bytes += text.length + 10) > MAX_CHECK_BYTES) return false;
      list.push([tick, state]); previous = text;
      return true;
    },
  };
}

export function captureInputs({ seed = 1, checks: verify = false, knobs } = {}) {
  const recorder = new Recorder({ seed, max: MAX_TICKS }), active = new Map(), states = checks();
  const sliders = knobs && recordKnobs(knobs);
  let truncated = false, count = 0;
  function readKnobs() {
    try { sliders.read(recorder); }
    catch { truncated = true; }  // A bad picker must never interrupt the live game.
  }
  if (sliders) readKnobs();
  return {
    event(kind, ...args) {
      if (truncated) return;
      if (kind === 'key') args = args.slice(0, 2);
      if (kind === 'cancel' && args[0] == null) { args = []; active.clear(); }
      else if (kind !== 'key') {
        // Never retain the browser's identifier in a recording. Reuse a slot after up/cancel.
        const index = kind === 'cancel' ? 0 : kind === 'move' ? 3 : 2, physical = args[index];
        if (kind === 'down' && !active.has(physical)) {
          let id = 0;
          const used = new Set(active.values());
          while (used.has(id)) id++;
          if (!pointer(id)) { truncated = true; return; }
          active.set(physical, id);
        }
        if (!active.has(physical)) return;
        args[index] = active.get(physical);
        if (kind === 'up' || kind === 'cancel') active.delete(physical);
      }
      const event = [kind, ...args];
      if (!logical(event, event.length)) return;
      if (++count > MAX_EVENTS) { truncated = true; return; }
      if (sliders) readKnobs();
      recorder.event(...event);
    },
    frame(dt, game, score, won, over) {
      if (truncated) return;
      const i = recorder.frames.length;
      if (i === MAX_TICKS || !duration(dt)) { truncated = true; return; }
      if (sliders) readKnobs();
      recorder.frame(dt);
      if (verify) {
        try {
          const state = observation(game, score, won, over);
          if (states.append(i, state)) return state;
          truncated = true;
        }
        catch { truncated = true; }  // A broken inspector may stop its recording, never the game.
      }
    },
    data() {
      if (truncated) throw Error('Recording exceeded the replay limits');
      return { ...recorder.compact(), ...(sliders && sliders.data(recorder.frames.length)), ...(verify && { checks: states.list.slice() }) };
    },
  };
}

function assert(test, name) { if (!test) throw Error('Invalid or incompatible replay ' + name); }
function timeline(input) {
  const { ticks, seed = 1, rate = 60, inputs = [], dts } = input;
  assert(integer(ticks, 1, MAX_TICKS), 'length');
  assert(integer(seed, 0, 0xffffffff), 'seed');
  assert(rate === 0 ? Array.isArray(dts) && dts.length === ticks && dts.every(duration)
    : integer(rate, 1, 240) && dts === undefined, 'clock');
  assert(Array.isArray(inputs) && inputs.length <= MAX_EVENTS, 'inputs');
  let last = -1;
  for (const row of inputs) {
    assert(Array.isArray(row) && row.length <= 6 && integer(row[0], Math.max(0, last), ticks - 1)
      && logical(row.slice(1), row.length - 1), 'input at tick ' + (last + 1));
    last = row[0];
  }
  return { ticks, seed, rate, inputs, ...(!rate && { dts }) };
}

export function replayHeader(def, opts) {
  const input = opts.tape || opts, { hash } = opts;
  const width = input.width ?? def.w, height = input.height ?? def.h;
  assert(!def.uses?.length && !def.location, 'device requirements');
  assert(validVersion(hash), 'content hash');
  assert(integer(width, 1, 4096) && integer(height, 1, 4096) && width * height <= 4194304, 'size');
  const meta = { format: 1, game: def.id, hash, engine: ENGINE, algorithm: 'mulberry32', inputVersion: 1 };
  if (opts.tape) for (const [key, value] of Object.entries(meta)) assert(input[key] === value, key);
  if (input.route != null) {
    const route = def.dailyRoute, { room, rules } = input.route;
    assert(route && rules === route.rules && integer(room, 0, route.rooms - 1), 'challenge rules');
    meta.route = { room, rules };
  }
  const data = timeline(input);
  const streams = { setup: (data.seed ^ 0x9e3779b9) >>> 0, simulation: data.seed, draw: (data.seed ^ 0x85ebca6b) >>> 0 };
  if (opts.tape) for (const [key, value] of Object.entries(streams)) assert(input.streams?.[key] === value, 'random streams');
  if (opts.tape || input.checks) {
    const list = input.checks;
    assert(Array.isArray(list) && list.length <= data.ticks && list[0]?.[0] === 0, 'checks');
    let last = -1, bytes = 0;
    for (const row of list) {
      assert(Array.isArray(row) && row.length === 2 && integer(row[0], last + 1, data.ticks - 1)
        && validState(row[1]), 'check');
      bytes += JSON.stringify(row[1]).length + 10;   // only ASCII labels, numbers and flags
      assert(bytes <= MAX_CHECK_BYTES, 'checks over 2 MiB');
      last = row[0];
    }
  }
  return { ...meta, width, height, streams, ...data, ...knobTimeline(input, data) };
}
