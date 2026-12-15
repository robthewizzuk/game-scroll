// Exercise Three's actual texture state and disposal with uploads we can hold
// across a repaint or a swipe. No graphics adapter is needed for this test.
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { Texture } from 'three';
import Textures from 'three/src/renderers/common/Textures.js';
import Info from 'three/src/renderers/common/Info.js';
import DataMap from 'three/src/renderers/common/DataMap.js';
import { installPack, packing } from '../../src/kit/pack.js';

const handles = [], renders = [];
function alloc() {
  const handle = { format: 'bc1-rgba-unorm', released: 0, destroy() { this.released++; } };
  handles.push(handle);
  return handle;
}
const backend = Object.assign(new DataMap(), {
  device: {},
  createTexture(t) {
    const d = this.get(t);
    assert.ok(!d.texture, 'discard the previous backend handle before rebinding');
    d.texture = t.isExternalTexture ? t.sourceTexture : alloc();
  },
  updateTexture() {},
  destroyTexture(t) { this.get(t).texture?.destroy(); this.delete(t); },
});
const info = new Info(), textures = new Textures({}, backend, info);
const r = { backend, _textures: textures };
const encoder = { encodeTexture() { return new Promise(resolve => renders.push(resolve)); } };
installPack(r, encoder);
const upload = t => { textures.updateTexture(t); return backend.get(t).texture; };
const finish = async () => {
  await wait(0);
  const h = alloc();
  assert.ok(renders.length, 'requested a pack');
  renders.shift()(h);
  await wait(0);
  return h;
};
const make = () => {
  const t = new Texture({ width: 16, height: 16 });
  t.generateMipmaps = false;
  t.userData.gsPack = 'srgb';
  t.needsUpdate = true;
  return t;
};
const empty = async () => {
  await wait(5);
  assert.equal(info.memory.textures, 0);
  assert.equal(info.memory.texturesSize, 0);
  assert.equal(textures._tracked.size, 0);
  assert.equal(packing.packed, 0);
  assert.equal(packing.saved, 0);
  assert.equal(r.gsPacking, 0);
  assert.equal(renders.length, 0);
  for (const h of handles) assert.equal(h.released, 1, 'each GPU allocation retired once');
};

// Packing keeps one shared image and two independent repeat settings.
{
  const a = make(), b = a.clone();
  b.repeat.x = 4;
  const plain = upload(a), entry = textures.get(a);
  upload(b);
  const shared = await finish();
  assert.equal(upload(a), shared);
  assert.equal(upload(b), shared);
  assert.equal(info.memory.textures, 2, 'rebinding cannot increase the texture count');
  assert.equal(textures.get(a), entry, 'bindings keep the texture record captured during update');
  assert.equal(plain.released, 0, 'earlier draws in this frame can still submit');
  a.dispose();
  await wait(5);
  assert.equal(shared.released, 0);
  assert.equal(plain.released, 1);
  b.dispose();
  await empty();
}

// Repaint while one alias is still using the original uncompressed upload.
{
  const a = make(), b = a.clone();
  upload(a); const old = upload(b);
  const shared = await finish();
  assert.equal(upload(a), shared);
  a.needsUpdate = true;
  assert.notEqual(upload(a), shared);
  const next = await finish();
  assert.equal(old.released, 1);
  assert.equal(upload(b), next);
  assert.equal(upload(a), next);
  a.dispose(); b.dispose();
  await empty();
}

// Disposed during encode, then reused, or removed from a waiting queue.
{
  const a = make(), b = make();
  upload(a); upload(b);
  await wait(0);
  a.dispose(); b.dispose();
  assert.equal((await finish()).released, 1);
  await empty();
  upload(b);
  const fresh = await finish();
  assert.equal(upload(b), fresh);
  b.dispose();
  await empty();
}

// A late result from before a repaint must never replace the current image.
{
  const a = make();
  upload(a);
  await wait(0);
  a.needsUpdate = true;
  const first = await finish();
  assert.equal(first.released, 1);
  assert.notEqual(upload(a), first);
  const second = await finish();
  assert.equal(upload(a), second);
  a.dispose();
  await empty();
}
