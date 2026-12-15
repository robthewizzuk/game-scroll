// Kit test part "kept-starts": node scripts/kit-test.mjs kept-starts   (every part: npm run kit-test)
// What a 3D start keeps from one launch to the next (rendered sounds, far trees' pictures) and the phone's own list of
// where each start's wait went (src/starts.js).
import assert from 'node:assert/strict';

// This line spans downloading a card through the first real input. Frames
// under the cover and inputs after leaving cannot satisfy the measurement.
{
  const { cardTiming, shown, playPressed, markPlay, gateTrace, finishStart, accepted, drawn, playLine, playTraces } = await import('../../src/first-play.js');
  const s = { def: { id: 'first' } };
  cardTiming(s, { requested: 0, code: 2, promoted: 1, kits: 4, evaluated: 5 });
  shown(s);
  const a = playPressed(s);
  accepted(s, 'key'); drawn(s);
  assert.equal(a.input, undefined); assert.equal(a.timing.draw, undefined);
  s.starting = { phase:'warm', frames:6, steady:{ calm:3 }, skipped:2 };
  drawn(s);
  gateTrace(s,{hard:0,soft:1},0,false);
  s.starting = null;
  assert.ok(a.timing.covered >= a.timing.play && a.timing.settled >= a.timing.covered);
  assert.deepEqual(a.gate,{ frames:6, steady:3, skipped:2, pending:0, required:0, optional:1, timedOut:false });
  finishStart(s, 'canvas');
  drawn(s); assert.equal(a.timing.afterInput, undefined);
  accepted(s, 'pointer'); accepted(s, 'key'); drawn(s);
  assert.equal(a.input, 'pointer');
  assert.ok(a.timing.afterInput >= a.timing.input && a.timing.input >= a.timing.ready);
  assert.match(playLine(a), /download 2 ms.*kits 3 ms.*input to draw/);
  const b = playPressed(s); markPlay(s, 'left'); finishStart(s, 'canvas'); accepted(s, 'pointer');
  assert.equal(b.input, undefined);
  assert.ok(b.playId > a.playId);
  const c = playPressed(s);
  const queue = { built: 6, jobs: 7, pipelines: 4, peakInFlight: 3, serialMs: 1, buildMs: 9, yieldMs: 2, capacityMs: 5, tailMs: 7 };
  s.starting = { phase:'warm', frames:5, steady:{calm:3}, queueTrace:() => queue };
  gateTrace(s,{hard:0,soft:0},0,false);
  assert.deepEqual(JSON.parse(JSON.stringify(c)).gate.queue, queue);
  assert.match(playLine(c), /shader queue 6\/7 jobs, 4 pipelines, peak 3 in flight.*at capacity 5 ms, final wait 7 ms/);
  s.starting = null;
  for (let i = 0; i < 40; i++) playPressed(s);
  assert.equal(playTraces().length, 30);
}

// The animation callback was due a second ago. The final make pass ran
// before that callback got control. Its cost belongs to making the game.
{
  const { startFrame, startPart, startDone } = await import('../../src/starts.js');
  const st = { at: performance.now() - 1030, phase: 'load', was: true };
  const s = { starting: st, asleep: true };
  startFrame(s, st.at);
  s.asleep = false; s.loading = true; s.what = 'Models';
  startFrame(s, st.at + 30);
  s.loading = false;
  startFrame(s);
  const arrived = st.lt;
  startPart(st, arrived, 'reset');
  st.phase = 'warm';
  startFrame(s, arrived + 20);
  const r = startDone('late-frame', st, arrived + 70, 'webgpu');
  assert.equal(r.parts[0][1], 30, 'wake work before the first animation callback');
  assert.equal(r.parts[1][0], 'making (Models)');
  assert.ok(r.parts[1][1] >= 1000, 'the callback accounts for the whole last construction pass');
  assert.deepEqual(r.parts.slice(2), [['reset', 20, 1, 20], ['first frames', 50, 1, 50]]);
  assert.equal(r.parts.reduce((sum, p) => sum + p[1], 0), r.ms);
}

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
  const { impostorKey, IMPOSTORS, keepImpostor, keptImpostor } = await import('../../src/kit/impostor-store.js');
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
  const { forceMemory, memory } = await import('../../src/kit/memory.js');
  const before = memory.level, block = 4 * 1048576, src = new Uint8Array(block);
  try {
    forceMemory(1);
    keepImpostor('test:a', src); src[0] = 1;
    keepImpostor('test:b', src);
    const inScene = keptImpostor('test:a', block);
    assert.equal(inScene[0], 0, 'owns its copy after the texture is changed');
    inScene[0] = 2;
    keepImpostor('test:c', src);
    assert.ok(keptImpostor('test:b', block) === null, 'tight memory retains only 8 MiB, recently drawn first');
    assert.equal(keptImpostor('test:a', block)[0], 0);
    forceMemory(2);
    assert.ok(keptImpostor('test:a', block) === null);
    assert.ok(keptImpostor('test:c', block) === null);
    assert.equal(inScene[0], 2, 'live texture remains usable after dropping the copies');
    keepImpostor('test:d', src);
    forceMemory(0);
    assert.ok(keptImpostor('test:d', block) === null, 'no extra copies made under pressure');
  } finally { forceMemory(before); IMPOSTORS.v = null; }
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
