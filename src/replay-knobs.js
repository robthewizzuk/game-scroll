// Inspector recordings keep knob values, never panel text, functions or the live game's references.
import { knobRows } from './kit/tweak.js';

const limit = 256 * 1024;
const encoder = new TextEncoder();
const editBytes = row => encoder.encode(JSON.stringify(row)).byteLength + 1;
const key = /^[A-Za-z][ A-Za-z0-9_-]{0,47}\.[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const colour = x => typeof x === 'string' && /^#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(x);
const primitive = x => Number.isFinite(x) || typeof x === 'boolean';
const nameOf = row => row.folder + '.' + row.key;
const supported = row => key.test(nameOf(row)) && (primitive(row.from) || colour(row.from) || row.choices?.includes(row.from));
function check(test, field = '') { if (!test) throw Error('Invalid replay knob ' + field); }
function allowed(row, value) {
  if (typeof row.from !== typeof value) return false;
  if (Number.isFinite(value)) return value === row.from || value >= row.min && value <= row.max;
  return typeof value === 'boolean' || (row.choices ? row.choices.includes(value) : colour(value));
}
function values(map) {
  check(map && typeof map === 'object' && !Array.isArray(map), 'values');
  const entries = Object.entries(map);
  check(entries.length <= 128, 'count');
  for (const [name, value] of entries) {
    check(key.test(name) && (primitive(value) || typeof value === 'string' && value.length <= 64), 'value');
  }
  return map;
}

function sample(source) {
  const rows = typeof source === 'function' ? source() : source;
  if (!Array.isArray(rows)) {
    const map = values(rows);
    // A bare map cannot certify that a string belongs to a game's declared choice list.
    check(Object.values(map).every(v => primitive(v) || colour(v)), 'snapshot');
    return { ...map };
  }
  const map = {};
  for (const row of rows) if (supported(row)) {
    check(allowed(row, row.value), nameOf(row));
    map[nameOf(row)] = row.value;
  }
  return values(map);
}

export function recordKnobs(source) {
  let last, initial, bytes = 0;
  const changes = [];
  return {
    read(recorder) {
      const next = sample(source);
      if (!last) { initial = last = next; return; }
      const patch = {};
      for (const name of Object.keys(next)) if (last[name] !== next[name]) patch[name] = next[name];
      if (!Object.keys(patch).length) return;
      // Keep the order even for two touches with a slider move in between.
      const change = [recorder.frames.length, recorder.pending.length, patch];
      bytes += editBytes(change);
      check(changes.length < 4096 && bytes <= limit, 'timeline length');
      changes.push(change); last = next;
    },
    data(ticks) {
      return { knobs: initial, knobChanges: changes.filter(([t]) => t < ticks) };
    },
  };
}

// Validate ordering and event offsets in one pass before instantiating a game.
export function knobTimeline({ knobs = {}, knobChanges = [] }, { ticks, inputs }) {
  values(knobs);
  check(Array.isArray(knobChanges) && knobChanges.length <= 4096, 'changes');
  let start = 0, end = 0, last = -1, offset = -1, bytes = 0;
  for (const row of knobChanges) {
    check(Array.isArray(row) && row.length === 3, 'change');
    const [tick, after, patch] = row;
    check(Number.isInteger(tick) && tick >= 0 && tick >= last && tick < ticks, 'tick');
    if (tick !== last) {
      while (inputs[end]?.[0] < tick) end++;
      start = end;
      while (inputs[end]?.[0] === tick) end++;
      offset = -1;
    }
    check(Number.isInteger(after) && after > offset && after <= end - start, 'input offset');
    check(Object.keys(values(patch)).length, 'empty change');
    bytes += editBytes(row);
    check(bytes <= limit, 'timeline length');
    last = tick; offset = after;
  }
  return { knobs, knobChanges };
}

// Register during make/reset so initial values take effect before any game logic reads them.
// Pins override both the starting values and subsequent slider changes for their keys.
export function replayKnobs({ knobs, knobChanges }, overrides = {}) {
  const pins = values(overrides), entries = new Map(), bindings = new Map();
  function validate(patch) {
    for (const [name, value] of Object.entries(patch)) {
      const binding = bindings.get(name);
      check(binding && allowed(binding.row, value), name);
    }
  }
  function setKnobs(patch) {
    validate(values(patch));
    for (const [name, value] of Object.entries(patch)) {
      const { row, targets } = bindings.get(name);
      for (const target of targets) target[row.key] = value;
    }
    return rows();
  }
  const rows = () => knobRows(entries.values()).filter(supported);
  return {
    register(entry) {
      entries.set(entry.name, entry);
      for (const row of knobRows([entry]).filter(supported)) {
        const name = nameOf(row);
        if (!bindings.has(name)) bindings.set(name, { row, targets: [] });
        bindings.get(name).targets.push(entry.values);
        const value = pins[name] ?? knobs[name] ?? row.from;
        check(allowed(row, value), name);
        entry.values[row.key] = value;
      }
      return entry.values;
    },
    prepared() {
      validate(knobs); validate(pins);
      const changes = [];
      for (const [tick, after, patch] of knobChanges) {
        validate(patch);
        const next = Object.fromEntries(Object.entries(patch).filter(([name]) => !Object.hasOwn(pins, name)));
        if (Object.keys(next).length) changes.push([tick, after, next]);
      }
      return { knobs: sample(rows()), knobChanges: changes };
    },
    knobs: rows, setKnobs,
  };
}
