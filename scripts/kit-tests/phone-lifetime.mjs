import assert from 'node:assert/strict';
import { ownedBy, ownedRound, release } from '../../src/kit/cleanup.js';
const { PhoneAI } = await import('../../src/kit/phoneai.js');
let active = 0, peak = 0, destroyed = 0, calls = 0, complete;
const turn = () => new Promise(r => setImmediate(r));
const ask = (model, text) => model.ask(text, { fallback: 'written' });
let available = true;
globalThis.window = {
  LanguageModel: {
    async availability() { return available ? 'available' : 'unavailable'; },
    async create() {
      return {
        async prompt() {
          calls++; peak = Math.max(peak, ++active);
          const value = await new Promise(resolve => { complete = resolve; });
          active--; return value;
        },
        destroy() { destroyed++; },
      };
    },
  },
};
const a = {}, b = {}, first = ownedBy(a, () => new PhoneAI()), other = ownedBy(b, () => new PhoneAI());
const one = ask(first, 'one'), two = ask(other, 'two');
await turn();
assert.equal(calls, 1);
assert.equal(await two, 'written');
complete('Welcome!');
assert.equal(await one, 'Welcome!');
assert.equal(destroyed, 1);
assert.equal(await ask(first, 'one'), 'Welcome!');
assert.equal(await ask(first, 'another'), 'written');
assert.equal(await ask(ownedBy(a, () => new PhoneAI()), 'same card'), 'written');
ownedRound(b, () => {});
const late = ask(other, 'late');
await turn();
assert.equal(active, 1);
ownedRound(b, () => {});
assert.equal(await late, 'written');
assert.equal(destroyed, 2);
complete('stale');
await turn();
assert.equal(other.last, null);
assert.equal(other.kept.size, 0);
const slow = new PhoneAI({ timeout: .01 });
assert.equal(await ask(slow, 'slow'), 'written');
assert.equal(destroyed, 3);
assert.equal(await ask(new PhoneAI(), 'blocked'), 'written');
complete('late');
await turn();
assert.equal(slow.last, null);
assert.equal(peak, 1);
available = false;
assert.equal(await ask(new PhoneAI(), 'denied'), 'written');
release(a); release(b);
assert.equal(await ask(first, 'one'), 'written');
assert.equal(first.last, null);
assert.equal(calls, 3);
console.log('phone AI: single request, per-card rate limit, timeout, delayed backend, cancellation and permission loss ok');

// A reading and error event from an old browser sensor cannot reach the next round.
const sensors = [];
globalThis.AmbientLightSensor = class {
  constructor() { sensors.push(this); }
  addEventListener(name, fn) { this[name] = fn; }
  start() {}
  stop() { this.stopped = true; }
};
const { light, stopSensors } = await import('../../src/kit/sensors.js');
assert.equal(light(), null);
sensors[0].illuminance = 99; sensors[0].reading();
assert.equal(light().lux, 99);
stopSensors();
assert(sensors[0].stopped);
assert.equal(light(), null);
sensors[0].reading(); sensors[0].error();
assert.equal(light(), null);
sensors[1].illuminance = 2; sensors[1].reading();
assert.equal(light().lux, 2);
stopSensors();

// The native analogue can finish installing its listeners after a stop. A stale handle
// must be removed once, and neither of its callbacks may enter a restarted Voice.
{
  const { Capacitor, registerPlugin } = await import('@capacitor/core');
  const handles = [];
  let starts = 0, removed = 0;
  registerPlugin('PhoneAI', { web: {
    speechAvailable: async () => ({ available: true }),
    addListener(name, fn) {
      return new Promise(resolve => handles.push({ name, fn, install() { resolve({ async remove() { removed++; } }); } }));
    },
    speechStart: async () => { starts++; return { started: true }; },
    speechStop: async () => {},
  } });
  Capacitor.isNativePlatform = () => true;
  Capacitor.isPluginAvailable = name => name === 'PhoneAI';
  const { phonePlugin } = await import('../../src/kit/phone-plugins.js');
  const { Voice } = await import('../../src/kit/hear.js');
  assert.equal(phonePlugin('PhoneAI'), phonePlugin('PhoneAI'));
  const card = {}, voice = ownedBy(card, () => new Voice({ words: ['jump'] }));
  const first = voice.start();
  await turn();
  assert.equal(handles.length, 2);
  voice.stop();
  handles[0].install(); handles[1].install();
  assert.equal(await first, false);
  await turn();
  assert.deepEqual([starts, removed], [0, 2]);
  const restarted = voice.start();
  await turn();
  handles[2].install(); handles[3].install();
  assert.equal(await restarted, true);
  handles[0].fn({ text: 'jump', final: true });
  assert.equal(voice.said('jump'), false);
  handles[2].fn({ text: 'jump', final: true });
  assert.equal(voice.said('jump'), true);
  release(card); await turn();
  assert.deepEqual([starts, removed], [1, 4]);
  assert.equal(await voice.start(), false);
  console.log('phone listeners: stop during native registration, restart, stale events and disposal ok');
}
