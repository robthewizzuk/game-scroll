import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';

// Use Capacitor's real proxy with a phone that cannot vibrate. Every operation can reject
// after haptic() has returned and pause or leaving the game can happen while play is pending.
globalThis.window = globalThis;
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.androidBridge = {};
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {} } });
const calls = [], pending = [];
const header = (name, methods) => ({ name, methods: methods.map(name => ({ name, rtype: 'promise' })) });
globalThis.Capacitor = {
  PluginHeaders: [header('Haptics', ['selectionChanged', 'notification', 'impact']), header('RichHaptics', ['play', 'stop'])],
  async nativePromise(plugin, method) {
    calls.push(method);
    if (plugin === 'RichHaptics' && method === 'play')
      return new Promise((resolve, reject) => pending.push({ resolve, reject }));
    throw Error('Unavailable on this phone');
  },
};
const { haptic, buzz, hapticPattern, setHaptics } = await import('../../src/kit/device.js');
const { pauseAll } = await import('../../src/kit/cleanup.js');

await Promise.all(['tick', 'success', 'heavy'].map(haptic));
assert.deepEqual(calls.splice(0), ['selectionChanged', 'notification', 'impact']);

// Only advance the timers for taps due now. The native calls still settle on their real microtasks.
const timers = new Set();
globalThis.setTimeout = (fn, ms) => { const job = { fn, ms }; timers.add(job); return job; };
globalThis.clearTimeout = job => timers.delete(job);
async function taps() {
  await setImmediate();
  for (const job of timers) if (!job.ms) { timers.delete(job); job.fn(); }
  await setImmediate();
  return calls.splice(0);
}
buzz([0], 10);
assert.deepEqual(await taps(), ['impact']);
hapticPattern('tap');
await setImmediate();
pending.shift().reject(Error('No pattern playback'));
assert.deepEqual(await taps(), ['play', 'impact'], 'use a single tap if pattern playback fails');

hapticPattern('heartbeat');
hapticPattern('tap');
await setImmediate();
pending.shift().reject(Error('Superseded'));
assert.deepEqual(await taps(), ['stop', 'play', 'stop', 'play'], 'a replaced pattern cannot fire late taps');
pauseAll();
pending.shift().resolve({ played: false });
assert.deepEqual(await taps(), ['stop'], 'a paused pattern cannot restart on a late fallback');
assert.equal(timers.size, 0);

hapticPattern('tap');
await setImmediate();
pending.shift().resolve({ played: true });
assert.deepEqual(await taps(), ['play'], 'a supported pattern plays only once');
buzz([0, 1]);
setHaptics({ on: false });
setHaptics({ on: true });
assert.deepEqual(await taps(), ['stop'], 'turning haptics off cancels the pending taps');
assert.equal(timers.size, 0);
