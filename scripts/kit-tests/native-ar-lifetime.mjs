import assert from 'node:assert/strict';
import { Capacitor, registerPlugin } from '@capacitor/core';

const probe = Promise.withResolvers(), requests = [], events = {};
const turn = () => new Promise(resolve => setImmediate(resolve));
let stopped = 0, visible = false;
globalThis.document = { documentElement: { classList: { add() { visible = true; }, remove() { visible = false; } } } };
registerPlugin('NativeAR', { web: {
  available: () => probe.promise,
  addListener(event, callback) { events[event] = callback; return { remove() {} }; },
  start() { const p = Promise.withResolvers(); requests.push(p); return p.promise; },
  async stop() { stopped++; },
} });
Capacitor.isNativePlatform = () => true;
Capacitor.isPluginAvailable = k => k === 'NativeAR';
const { nativeStart, nativeStop } = await import('../../src/kit/native-ar.js');

const frames = [], a = { frame: () => frames.push('A') }, b = { frame: () => frames.push('B') };
const abandoned = nativeStart(a);
await nativeStop(a);
probe.resolve({ supported: true });
await turn();
assert.equal(requests.length, 0, 'do not start capture on a late availability answer');
assert.equal((await abandoned).started, false);

const first = nativeStart(a);
await turn();
await nativeStop(a);
const second = nativeStart(a);
await turn();
assert.equal(requests.length, 2);
requests[0].resolve({ started: false, reason: 'camera' });
assert.equal((await first).reason, 'switched');
requests[1].resolve({ started: true });
assert((await second).started, 'an earlier failure must not stop the new round of the same view');
assert(visible);
events.frame();
const last = nativeStart(b);
await turn();
requests[2].resolve({ started: true });
assert((await last).started);
await nativeStop(a);
events.frame();
assert(visible);
assert.deepEqual(frames, ['A', 'B']);
await nativeStop(b);
assert(!visible);
events.frame();
assert.deepEqual(frames, ['A', 'B']);
assert(stopped >= 2);
console.log('Native AR ownership OK — probes, re-entry, stale failure and view replacement');
