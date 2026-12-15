import assert from 'node:assert/strict';
import { pauseAll, stopAll } from '../../src/kit/cleanup.js';

// A fresh feed can scroll through several games before the first tap. Even
// asking the browser to stop vibration is refused until that gesture.
const calls = [], pad = [];
globalThis.window = globalThis;
globalThis.addEventListener = globalThis.removeEventListener = () => {};
Object.defineProperty(globalThis, 'navigator', { value: {
  userActivation: { hasBeenActive: false },
  vibrate(pattern) { calls.push(pattern); return true; },
} });
const { haptic, buzz, hapticPattern, stopHaptics, hapticHooks, setHaptics } = await import('../../src/kit/device.js');
pauseAll(); stopAll();
hapticHooks.pad = (k, ms) => pad.push([k, ms]);
haptic('tick'); hapticHooks.pad = null;
assert.equal(pad.length, 1, 'the browser gesture requirement does not affect a controller');
buzz([0]); hapticPattern('tap'); stopHaptics();
assert.deepEqual(calls, []);

navigator.userActivation.hasBeenActive = true;
haptic('light'); buzz([0, 1], 12, 40, 30); pauseAll();
assert.deepEqual(calls.splice(0), [12, [12, 30, 40], 0]);
hapticPattern('tap');
assert.ok(Array.isArray(calls.at(-1)));
setHaptics({ on: false });
assert.equal(calls.at(-1), 0);
setHaptics({ on: true });
delete navigator.userActivation;
haptic('light');
assert.equal(calls.at(-1), 12, 'browsers without userActivation keep the original vibration path');
