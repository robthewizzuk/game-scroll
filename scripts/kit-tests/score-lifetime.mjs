// Hold the fallback renderer until the card has paused or gone away. Run one
// real stem and count any attempt to open audio after the life of its player.
import assert from 'node:assert/strict';
import { ownedBy, release, stopAll, pauseAll, resumeAll } from '../../src/kit/cleanup.js';
globalThis.window = globalThis;
globalThis.addEventListener ||= () => {};
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {} } });
const { score, scoreStats } = await import('../../src/kit/score.js');
const { setSound } = await import('../../src/sfx.js');
const tasks = [], schedule = globalThis.setTimeout;
let opens = 0;
globalThis.AudioContext = class { constructor() { opens++; throw Error('No hardware'); } };
globalThis.setTimeout = fn => tasks.push(fn);
try {
  const card = {}, options = { mood: 'dark', key: 'D', seed: 524 };
  const dropped = ownedBy(card, () => score(options).start());
  release(card);
  dropped.start();
  const stopped = score(options).start();
  stopAll();
  const paused = score(options).start();
  pauseAll();
  assert.equal(tasks.length, 1, 'all three cards share the render');
  const before = opens;
  while (tasks.length && !scoreStats().parts) tasks.shift()();
  assert.equal(scoreStats().parts, 1);
  assert.equal(opens, before, 'late stems skip paused, stopped and released cards');
  resumeAll();
  assert.equal(opens, before + 1, 'only the paused card resumes');
  paused.stop();
  dropped.start();
  assert.equal(opens, before + 1, 'a released owner cannot restart');
  stopped.start();
  assert.equal(opens, before + 2, 'a stopped card can still start again');
  stopped.stop();
  while (tasks.length && scoreStats().parts < 2) tasks.shift()();
  assert.equal(opens, before + 2, 'no stale listeners on the next stem');

  setSound({ music: false });
  const asleep = score(options).start();
  const hidden = score(options).start().pause();
  const discarded = {};
  ownedBy(discarded, () => score(options).start());
  release(discarded);
  assert.equal(opens, before + 2, 'starting while music is disabled opens no audio');
  setSound({ music: true });
  assert.equal(opens, before + 3, 'only the live score can start when music is enabled');
  asleep.stop();
  hidden.resume();
  assert.equal(opens, before + 4, 'an explicitly paused score waits for resume');
  hidden.stop();
  setSound({ muted: true });
  score(options).start();
  stopAll();
  setSound({ muted: false });
  assert.equal(opens, before + 4, 'leaving a muted card cancels pending music');
} finally {
  globalThis.setTimeout = schedule;
  delete globalThis.AudioContext;
}
