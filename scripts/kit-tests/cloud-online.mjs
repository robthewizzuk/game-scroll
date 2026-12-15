import assert from 'node:assert/strict';

const disk = new Map(), events = new EventTarget();
globalThis.document = new EventTarget();
globalThis.addEventListener = events.addEventListener.bind(events);
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: k => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v),
} });
const { createCloudSync } = await import('../../src/kit/cloud-sync.js');
const account = 'same';
const online = () => events.dispatchEvent(new Event('online'));
let behavior, reads, writes, pending;
const provider = {
  async signIn() { return { signedIn: true, account }; },
  async loadGame() {
    reads++;
    if (reads === 1 || behavior === 'always') {
      await new Promise(resolve => { pending = resolve; });
      if (behavior === 'offline' || behavior === 'always') throw Error('offline');
      if (behavior === 'corrupt') return { account, state: 'loaded', count: 1, all: ['{'], revision: 'rev' };
    }
    return { account, state: 'empty', count: 0, all: [], revision: 'empty' };
  },
  async saveGame({ data }) {
    const queued = ++writes === 1 && behavior === 'queue';
    return { account, revision: 'ack', acknowledged: !queued, pending: queued, bytes: Buffer.byteLength(data) };
  },
};
const cloud = createCloudSync(provider, () => {}, () => {});
for (const [mode, state, expected] of [
  ['offline', 'synced', 2], ['queue', 'synced', 2], ['success', 'synced', 1],
  ['corrupt', 'blocked', 1], ['always', 'failed', 2],
]) {
  behavior = mode; reads = writes = 0; pending = null;
  const running = cloud.retry();
  await new Promise(setImmediate);
  assert.equal(cloud.status.state, 'loading');
  online(); online(); pending();
  if (mode === 'always') {
    await new Promise(setImmediate);
    online(); pending();
  }
  await running;
  assert.equal(cloud.status.state, state, mode);
  assert.equal(reads, expected, mode);
}
