import assert from 'node:assert/strict';

// Synthetic bundled app. The optional request must never hold the opening pass.
const file = 'cast-street-0123456789abcdef-' + 'a'.repeat(64) + '.bin';
globalThis.__GS_CAST__ = { ':street': file };
const { City } = await import('../../src/kit/city.js');
const { ownedBy, release, releasePass } = await import('../../src/kit/cleanup.js');
const { begin, end } = await import('../../src/kit/slices.js');
const { memory } = await import('../../src/kit/memory.js');
const signals = [], net = { saveData: false }, lean = { lean: true, crowdLod: 1 };
globalThis.navigator ??= {};
Object.defineProperty(navigator, 'connection', { value: net });
globalThis.fetch = (url, { signal }) => new Promise((_, reject) => {
  assert(url.endsWith('/' + file));
  signals.push(signal);
  signal.addEventListener('abort', () => reject(signal.reason));
});
const card = {};
function start(crowd) {
  begin(card);
  try { ownedBy(card, () => City.prepareOpening([], [], crowd)); }
  finally { assert.equal(end(card, false), null); }
}
start(null);
start({ lean: false, crowdLod: 1 });
start({ lean: true, crowdLod: 0 });
net.saveData = true; start(lean); net.saveData = false;
memory.level = 2; start(lean); memory.level = 0;
ownedBy(card, () => City.prepareOpening([], [], lean));
assert.equal(signals.length, 0, 'only a matching opening pass with capacity may start a read');
start(lean);
releasePass(card);
start(lean);
assert.equal(signals.length, 1, 'make retries join the same read');
assert(!signals[0].aborted);
release(card);
assert(signals[0].aborted, 'a swipe cancels the read');
start(lean);
assert.equal(signals.length, 2, 'a new visit can read again');
release(card);
assert(signals[1].aborted);
// In an installed app this is a local file even with a remote catalogue.
net.saveData = true;
globalThis.androidBridge = {};
start(lean);
assert.equal(signals.length, 3, 'Data Saver still permits an installed street table on Play');
release(card);
assert(signals[2].aborted);
