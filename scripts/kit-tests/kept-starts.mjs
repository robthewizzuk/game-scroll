// Kit test part "kept-starts": node scripts/kit-test.mjs kept-starts   (every part: npm run kit-test)
// What a 3D start keeps from one launch to the next (rendered sounds, far trees' pictures) and the phone's own list of
// where each start's wait went (src/starts.js).
import assert from 'node:assert/strict';

// where a start's wait went: each part's time, its frames and its longest frame, kept as one line for the QA report
{
  const { startPart, startDone, starts, startLine } = await import('../../src/starts.js');
  const st = { at: 0, first: true, was: true };
  startPart(st, 0, 'making (Graphics)'); startPart(st, 300, 'making'); startPart(st, 1300, 'making'); startPart(st, 3300, 'first frames (waiting for Shaders)');
  for (let t = 3300; t < 4300; t += 100) startPart(st, t, 'first frames (waiting for Shaders)');
  startPart(st, 4300, 'cover');
  const r = startDone('long-shadow', st, 4600, 'webgpu'), parts = Object.fromEntries(r.parts.map(p => [p[0], p.slice(1)]));
  assert.equal(r.ms, 4600, 'Play to the round');
  assert.deepEqual(parts['making (Graphics)'], [300, 1, 300], 'the wait for the graphics chip');
  assert.deepEqual(parts.making, [3000, 2, 2000], 'the making: two frames, the longest two seconds (a block of the main thread)');
  assert.deepEqual(parts['first frames (waiting for Shaders)'], [1000, 10, 100], 'the first frames, waiting for shaders');
  assert.equal(starts().at(-1), r, 'kept in the list');
  const line = startLine(r);
  assert.ok(/^long-shadow webgpu made at Play, first round: 4\.6 s/.test(line) && line.includes('making 3.0 s (2 frames, longest 2.0 s)') && line.includes('cover 0.3 s (1 frame)'), line);
}

// a far tree's picture is kept by what it is drawn from: the same tree and leaves give the same key, any change another
{
  const THREE = await import('three');
  const { impostorKey, IMPOSTORS } = await import('../../src/kit/impostor-store.js');
  assert.equal(impostorKey(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), {}), null, 'no code version (the dev server, Node): nothing kept');
  IMPOSTORS.v = 'test';
  const pic = (fill = 7) => { const t = new THREE.DataTexture(new Uint8Array(16 * 16 * 4).fill(fill), 16, 16); return t; };
  const mat = (o = {}) => new THREE.MeshStandardMaterial({ map: pic(o.fill), color: o.color || '#4c7a3c', alphaTest: .5, vertexColors: true });
  const geo = (h = 2) => new THREE.ConeGeometry(1, h, 7);
  const S = { cards: 3, size: 256, round: .6 }, k = impostorKey(geo(), mat(), S);
  assert.ok(typeof k === 'string' && k.startsWith('test:'), k);
  assert.equal(impostorKey(geo(), mat(), { ...S }), k, 'the same tree, leaves and settings: the same key');
  assert.notEqual(impostorKey(geo(2.1), mat(), S), k, 'another shape');
  assert.notEqual(impostorKey(geo(), mat({ fill: 8 }), S), k, 'another leaf picture');
  assert.notEqual(impostorKey(geo(), mat({ color: '#ff0000' }), S), k, 'another colour');
  assert.notEqual(impostorKey(geo(), mat(), { ...S, size: 128 }), k, 'other settings');
  const canvasLike = { width: 4, height: 4, getContext: () => null };   // (a picture that can't be read back here: not kept)
  assert.equal(impostorKey(geo(), new THREE.MeshStandardMaterial({ map: new THREE.Texture(canvasLike) }), S), null, 'a picture that can not be read: not kept');
  IMPOSTORS.v = null;
}

// a rendered sound is kept by its options and the version of the code that renders it
{
  const { soundKey, SOUNDS } = await import('../../src/kit/sound-store.js');
  assert.equal(soundKey({ what: 'gun', kind: 'rifle', n: 0 }), null, 'no code version: nothing kept');
  SOUNDS.v = 'v1'; const a = soundKey({ what: 'gun', kind: 'rifle', n: 0, seed: 3 });
  assert.equal(soundKey({ what: 'gun', kind: 'rifle', n: 0, seed: 3 }), a); assert.notEqual(soundKey({ what: 'gun', kind: 'rifle', n: 1, seed: 3 }), a);
  SOUNDS.v = 'v2'; assert.notEqual(soundKey({ what: 'gun', kind: 'rifle', n: 0, seed: 3 }), a, 'new rendering code: rendered again');
  SOUNDS.v = null;
}

// the feed's late frames: a gap while the feed moves is kept with what was noted just before it; a round's, or the app's
// first frame after being away, is not (src/hitches.js, src/kit/hitchnotes.js)
{
  const { hitchFrame, hitches, hitchLine } = await import('../../src/hitches.js');
  const { hitchNote } = await import('../../src/kit/hitchnotes.js');
  const n = hitches().length, what = () => ({ card: 'solis-bay', era: 'nextgen', rested: 'warm', asleep: true, moving: 'finger on' });
  const t = performance.now() - 1000;   // (frames a second ago, then the note, then a late frame now)
  hitchFrame(t, true, what);   // (the first frame: the app was away)
  hitchFrame(t + 16, true, what);
  hitchFrame(t + 33, true, what);
  hitchFrame(t + 300, false, what);   // (a round's frame: not the feed's)
  assert.equal(hitches().length, n, 'nothing kept for a quick frame, the first one or a round\'s');
  hitchFrame(t + 316, true, what); hitchNote('graphics device made');
  const now = performance.now() + 5; hitchFrame(now, true, what);
  assert.equal(hitches().length, n + 1, 'a long gap while the feed moved is kept');
  const r = hitches().at(-1), line = hitchLine(r);
  assert.equal(r.ms, Math.round(now - t - 316)); assert.equal(r.card, 'solis-bay');
  assert.ok(line.includes(r.ms + ' ms on solis-bay nextgen (resting: warm), a picture, finger on') && line.includes('graphics device made'), line);
}
