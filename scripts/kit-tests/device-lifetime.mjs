import assert from 'node:assert/strict';
import { ownedBy, release, stopAll, pauseAll, resumeAll } from '../../src/kit/cleanup.js';

// A fresh event source per permission model, and fake tracks so even the error
// paths are observable. No actual camera/microphone, hardware prompts or timers.
const turn = () => new Promise(resolve => setImmediate(resolve));
const listeners = new Map();
const emit = (event, data = {}) => { for (const fn of listeners.get(event) || []) fn(data); };
const count = () => ['deviceorientation', 'deviceorientationabsolute', 'devicemotion'].map(k => listeners.get(k)?.size || 0);
const off = [0, 0, 0], on = [1, 1, 1];
const visible = hidden => { document.hidden = hidden; emit('visibilitychange'); };
globalThis.window = globalThis;
globalThis.addEventListener = (event, fn) => {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
};
globalThis.removeEventListener = (event, fn) => listeners.get(event)?.delete(fn);
globalThis.screen = { orientation: { angle: 0 } };
globalThis.document = { hidden: false, addEventListener };
let pending, play, audioFail, closed;
Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => {
  const request = Promise.withResolvers();
  pending.push(request);
  return request.promise;
} } });
document.createElement = () => ({ play: () => play?.promise });
window.AudioContext = class {
  createMediaStreamSource() { if (audioFail) throw Error('setup failed'); return { connect() {} }; }
  createAnalyser() { return { frequencyBinCount: 1024 }; }
  async close() { closed++; }
};
const stream = () => {
  const track = { stops: 0, stop() { this.stops++; } };
  return { getTracks: () => [track], get stopped() { return track.stops; } };
};
const failed = [];
async function check(name, test) {
  pending = []; play = null; audioFail = false; closed = 0;
  try { await test(); }
  catch (e) { failed.push(name); console.error(name, e.stack); }
  finally {
    stopAll();
    for (const req of pending) req.reject(Error('cancelled fixture'));
    await turn();
  }
}

const device = await import('../../src/kit/device.js');
for (const kind of ['Mic', 'Camera']) {
  const start = device['start' + kind], stop = device['stop' + kind];
  await check(kind + ' cancelled while asking', async () => {
    const stale = start();
    assert.equal(start(), stale, 'shared permission request');
    stopAll();
    const fresh = start();
    assert.notEqual(fresh, stale, 'new round must make a fresh request');
    const [a, b] = [stream(), stream()];
    pending[0].resolve(a);
    assert.equal(await stale, null);
    assert.equal(a.stopped, 1);
    assert.equal(start(), fresh, 'late answer must not clear the new request');
    pending[1].resolve(b);
    const live = await fresh;
    assert(live);
    assert.equal(await start(), live, 'active consumers still share one stream');
    assert.equal(b.stopped, 0);
    stop(); stop();
    assert.equal(b.stopped, 1);
  });
}
await check('failed audio setup releases stream and context', async () => {
  audioFail = true;
  const s = stream(), p = device.startMic();
  pending[0].resolve(s);
  assert.equal(await p, null);
  assert.deepEqual([s.stopped, closed], [1, 1]);
});
await check('camera cancelled while play is pending', async () => {
  play = Promise.withResolvers();
  const s = stream(), p = device.startCamera();
  pending[0].resolve(s);
  await turn();
  stopAll();
  const stopped = s.stopped;
  play.resolve();
  assert.equal(await p, null);
  assert.equal(stopped, 1, 'do not wait for video.play() to settle on exit');
  assert.equal(s.stopped, 1);
});
for (const kind of ['Mic', 'Camera']) {
  const start = device['start' + kind];
  await check(kind + ' unavailable, then retry', async () => {
    const media = navigator.mediaDevices, old = media.getUserMedia;
    try {
      media.getUserMedia = () => { throw Error('no device'); };
      assert.equal(await start(), null);
    } finally { media.getUserMedia = old; }
    const retry = start();
    assert.equal(pending.length, 1);
    pending[0].reject(Error('denied'));
    assert.equal(await retry, null);
  });
}
await check('motion belongs to the active, unpaused card', async () => {
  const a = {}, b = {}, log = [];
  let current;
  const host = device.deviceSession;
  if (host) host.active = () => current;
  const play = card => { current = card; current.state = 'playing'; host?.play(); };
  const move = x => emit('devicemotion', { accelerationIncludingGravity: { x, y: 0, z: 0 } });
  const lean = gamma => emit('deviceorientation', { alpha: 1, beta: 70, gamma });
  const register = s => ownedBy(s, () => device.onMotion(() => log.push(s)));
  register(a); register(b);
  assert.deepEqual(count(), off, 'constructing previews must not start listeners');
  play(a);
  assert.deepEqual(count(), on);
  move(0);
  assert.deepEqual(log, [a]);
  lean(10); lean(40);
  assert.deepEqual(device.tilt(), { x: 1, y: 0 });
  ownedBy(b, () => {
    assert.equal(device.tilt(), null);
    device.calibrateTilt();
  });
  lean(40);
  assert.deepEqual(device.tilt(), { x: 1, y: 0 }, 'preview reset must not alter current calibration');
  a.paused = true; pauseAll(); visible(true); visible(false);
  assert.deepEqual(count(), off);
  assert.equal(device.tilt(), null);
  assert.deepEqual(count(), off);
  a.paused = false; resumeAll();
  move(0);
  assert.deepEqual(log, [a, a]);
  a.state = 'ready'; stopAll(); current = null; visible(true); visible(false);
  assert.deepEqual(count(), off);
  play(b); move(0); lean(40);
  assert.deepEqual(log, [a, a, b]);
  assert.deepEqual(device.tilt(), { x: 0, y: 0 }, 'first reading of the next round is neutral');
  stopAll(); release(b); play(a); move(0);
  assert.deepEqual(log, [a, a, b, a]);
  release(a);
});
await check('a preview cannot use or stop the live capture', async () => {
  const a = { state: 'playing' }, b = {};
  device.deviceSession.active = () => a;
  const camera = device.startCamera(), mic = device.startMic(), video = stream(), audio = stream();
  pending[0].resolve(video); pending[1].resolve(audio);
  await Promise.all([camera, mic]);
  const attempt = ownedBy(b, () => {
    device.stopCamera(); device.stopMic();
    return Promise.all([device.startCamera(), device.startMic()]);
  });
  assert.deepEqual(await attempt, [null, null]);
  assert.deepEqual([video.stopped, audio.stopped], [0, 0]);
  stopAll(); release(b);
  assert.deepEqual([video.stopped, audio.stopped], [1, 1]);
});
listeners.clear();
const requests = [];
window.DeviceOrientationEvent = class {
  static requestPermission() {
    assert.equal(this, window.DeviceOrientationEvent);
    const req = Promise.withResolvers();
    requests.push(req);
    return req.promise;
  }
};
const gated = await import('../../src/kit/device.js?orientation-only');
await check('iOS gesture ownership and late permission', async () => {
  let active;
  const host = gated.deviceSession;
  if (host) host.active = () => active;
  const tap = () => emit('pointerup', { target: active.overlay });
  const card = uses => ({ state: 'ready', def: { uses }, overlay: { contains(node) { return node === this; } } });
  const a = card(['motion']), other = card([]);
  ownedBy(a, () => gated.want('motion'));
  active = other; tap();
  assert.equal(requests.length, 0, 'permission must not follow a neighbour');
  assert.deepEqual(count(), off, 'orientation-only platforms still gate motion');
  active = a; tap(); tap();
  assert.equal(requests.length, 1);
  stopAll(); active = other;
  requests[0].resolve('granted'); await turn();
  assert.deepEqual(count(), off, 'a late answer must not start on another card');
  active = a; a.state = 'playing'; host?.play(); gated.tilt();
  assert.deepEqual(count(), on, 'the grant is remembered for the next intentional play');
  release(a);
});
assert.deepEqual(failed, []);


listeners.clear();
const gesture = [], gates = [];
function permission(name) {
  return class Gate {
    static requestPermission() {
      assert.equal(this, Gate, 'static sensor permission receiver');
      gesture.push(name);
      const gate = Promise.withResolvers();
      gates.push(gate);
      return gate.promise;
    }
  };
}
window.DeviceMotionEvent = permission('motion');
window.DeviceOrientationEvent = permission('orientation');
const waking = await import('../../src/kit/device.js?warmup');
const overlay = { contains: target => target === overlay || target.shop };
const sleeping = { def: { uses: ['motion'] }, state: 'ready', overlay };
waking.deviceSession.active = () => sleeping;
// No make() yet. The metadata must suffice for an iOS Play gesture before asynchronous loading.
emit('pointerup', { target: { shop: true, closest: selector => selector.includes('.chip') } });
assert.deepEqual(gesture, []);
emit('pointerup', { target: overlay });
assert.deepEqual(gesture, ['motion', 'orientation'], 'both calls happen inside the Play gesture');
sleeping.starting = {};
gates.forEach(g => g.resolve('granted'));
await turn();
assert.deepEqual(count(), on, 'gyro can warm during an async start');
stopAll();
assert.deepEqual(count(), off);

listeners.clear();
gesture.length = gates.length = 0;
const board = await import('../../src/kit/device.js?explicit-gesture');
const table = { def: { uses: [] }, state: 'playing', canvas: {} };
board.deviceSession.active = () => table;
const press = () => emit('pointerup', { target: table.canvas });
press();
assert.deepEqual(gesture, [], 'playing a table must not automatically request motion');
board.want('motion');
press();
assert.deepEqual(gesture, ['motion', 'orientation'], 'explicit AR toggle in the current game');
gates.forEach(g => g.resolve('denied'));
await turn();
press();
assert.equal(gesture.length, 2, 'a refusal does not prompt repeatedly');
assert.deepEqual(count(), off);

console.log('Device lifetime OK — motion ownership, late grants, shared capture, cancellation, denied and setup failures');
