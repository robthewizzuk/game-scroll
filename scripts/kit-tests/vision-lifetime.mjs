import assert from 'node:assert/strict';
import { Face, Hands, stopVision } from '../../src/kit/vision.js';

// Keep the real tracker lifecycle. Substitute the lazy model and the permission
// prompt, so the checks never download a detector or access a user's camera.
const turn = () => new Promise(resolve => setImmediate(resolve));
const asks = [];
const tracker = (Type, makeTask = async () => ({})) =>
  Object.assign(Object.create(Type.prototype), { L: {}, makeTask, ready: false, running: false });
const stream = () => {
  const track = { stops: 0, stop() { this.stops++; } };
  return { getTracks: () => [track], get stops() { return track.stops; } };
};
let play;
globalThis.document = { createElement: () => ({ play: () => play?.promise }) };
Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia() {
  const request = Promise.withResolvers();
  asks.push(request);
  return request.promise;
} } });

const face = tracker(Face), hands = tracker(Hands), first = stream();
const shared = Promise.all([face.start(), hands.start()]);
assert.equal(asks.length, 1);
asks.shift().resolve(first);
await shared;
assert(face.ready && hands.ready && face.video === hands.video);
face.stop();
assert.equal(first.stops, 0, 'Hands still uses the stream');
stopVision();
assert.equal(first.stops, 1);

const failedModel = new Error('model unavailable');
const retry = tracker(Face, async () => { throw failedModel; });
const late = stream();
await retry.start();
assert.equal(retry.failed, failedModel);
asks.shift().resolve(late);
await turn();
assert.equal(late.stops, 1, 'the model failed before permission arrived');
retry.makeTask = async () => ({});
const again = retry.start(), recovered = stream();
asks.shift().resolve(recovered);
await again;
assert(retry.ready && !retry.failed, 'retry after model failure');
retry.stop();
assert.equal(recovered.stops, 1);

play = Promise.withResolvers();
const badVideo = stream(), failedVideo = hands.start();
asks.shift().resolve(badVideo);
await turn();
play.reject(Error('no playback'));
await failedVideo;
assert.equal(badVideo.stops, 1);
assert(!hands.ready && !hands.picture);
play = Promise.withResolvers();
const blocked = stream(), opening = face.start();
asks.shift().resolve(blocked);
await turn();
stopVision();
assert.equal(blocked.stops, 1, 'leaving during video.play releases the hardware immediately');
play.resolve();
await opening;
play = null;

const pending = face.start(), old = asks.shift();
face.stop();
const fresh = face.start(), active = stream();
assert.equal(asks.length, 1);
asks.shift().resolve(active);
await fresh;
old.reject(Error('late refusal'));
await pending;
assert(face.ready && !face.failed && face.picture.srcObject === active);
assert.equal(active.stops, 0);
stopVision();
assert.equal(active.stops, 1);

const missing = tracker(Hands, async () => { throw failedModel; });
const one = stream(), two = Promise.all([face.start(), missing.start()]);
asks.shift().resolve(one);
await two;
assert(face.ready && !missing.running && !missing.ready);
assert.equal(one.stops, 0, 'a failed model must not close a shared healthy capture');
stopVision();
assert.equal(one.stops, 1);
console.log('Front camera lifetime OK — Face + Hands sharing, failed detectors, denied or blocked video, stop and retry');
