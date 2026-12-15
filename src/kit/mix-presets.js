// Layer game mix settings above the ordinary mixer controls. Keep the latest base value
// even while a temporary choice masks it (e.g. the listener walked out of a cave).
import { currentLifetime } from './cleanup.js';
import { isolatedClock } from './tick.js';

const volume = name => 'volume:' + name;
const level = value => Math.max(0, Math.min(1, +value || 0));
const copy = value => value && typeof value === 'object' ? { ...value } : value;
const seconds = value => Number.isFinite(value) ? Math.max(0, value) : .1;

export function withPresets(raw, limit) {
  const defaults = { room: 'none', muffle: 0, place: null, voices: limit };
  const voices = n => Math.max(4, Math.min(128, n | 0 || limit));
  const create = () => ({ base: new Map(), stack: [] });
  const live = create(), replay = new WeakMap();
  function current() {
    const clock = isolatedClock();
    if (!clock) return live;
    if (!replay.has(clock)) replay.set(clock, create());
    return replay.get(clock);
  }
  function owner({ stack }, key) {
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i].values.has(key)) return stack[i];
    return null;
  }
  function read(state, key) {
    const layer = owner(state, key), { base } = state;
    if (layer) return layer.values.get(key);
    return base.has(key) ? base.get(key) : key.startsWith('volume:') ? 1 : defaults[key];
  }
  function apply(state, key, value, fade) {
    if (state !== live) return;
    if (key.startsWith('volume:')) raw.volume(key.slice(7), value, seconds(fade));
    else raw[key](value, seconds(fade));
  }
  function write(key, value, fade) {
    const state = current();
    state.base.set(key, value);
    if (!owner(state, key)) apply(state, key, value, fade);
    return mixer;
  }
  const mixer = {
    ...raw,
    volume(name, value, fade = .1) { return write(volume(name), level(value), fade); },
    muffle(value = 0, fade = .15) { return write('muffle', level(value), fade); },
    room(value = 'none') { return write('room', copy(value)); },
    place(value = null, fade = .6) { return write('place', copy(value), fade); },
    voices(value = limit) { return write('voices', voices(value)); },
    /** Apply only the fields supplied. Restore handles are idempotent and can run in any order. */
    push(preset, fade = .1) {
      const state = current(), { stack } = state;
      const values = new Map();
      for (const [name, value] of Object.entries(preset.volume || {})) values.set(volume(name), level(value));
      if (preset.room !== undefined) values.set('room', copy(preset.room));
      if (preset.place !== undefined) values.set('place', copy(preset.place));
      if (preset.muffle !== undefined) values.set('muffle', level(preset.muffle));
      if (preset.voices !== undefined) values.set('voices', voices(preset.voices));
      const entry = { values };
      stack.push(entry);
      const restore = (back = fade) => {
        if (state !== current()) return false;
        const index = stack.indexOf(entry);
        if (index < 0) return false;
        const affected = [...values.keys()].filter(key => owner(state, key) === entry);
        stack.splice(index, 1); entry.detach?.();
        for (const key of affected) apply(state, key, read(state, key), back);
        return true;
      };
      try {
        for (const [key, value] of values) apply(state, key, value, fade);
      } catch (error) { restore(0); throw error; }
      entry.detach = currentLifetime()?.onRelease(() => restore(.05));
      return restore;
    },
    /** Effective game settings, independent of the player's master mute and volume. */
    settings() {
      const state = current(), { base, stack } = state;
      const keys = new Set(['volume:music', 'volume:sfx', 'volume:voice', ...base.keys()]);
      for (const layer of stack) for (const key of layer.values.keys()) keys.add(key);
      const channels = [...keys].filter(k => k.startsWith('volume:')).map(k => [k.slice(7), read(state, k)]);
      return {
        volume: Object.fromEntries(channels), voices: read(state, 'voices'),
        room: copy(read(state, 'room')), muffle: read(state, 'muffle'), place: copy(read(state, 'place')),
      };
    },
    reset() {
      const state = current(), { base, stack } = state;
      for (const entry of stack) entry.detach?.();
      stack.length = 0; base.clear();
      if (state === live) raw.reset();
      return mixer;
    },
  };
  return mixer;
}
