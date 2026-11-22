// Kit test part "cutscene": node scripts/kit-test.mjs cutscene   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { Cutscene, along } = await import('../../src/kit/cutscene.js');
  const mid = along([{ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }], .5); assert.ok(Math.abs(mid.x - 5) < .01);
  let lines = 0, ended = 0; const cs = new Cutscene([{ cam: [{ x: 0, y: 2, z: 0 }, { x: 10, y: 2, z: 0 }], look: { x: 0, y: 0, z: -5 }, time: 1 }, { say: 'Hello', who: 'Ana', time: 1 }]);
  cs.on('say', () => lines++).on('end', () => ended++); for (let i = 0; i < 30; i++) cs.update(1 / 60); assert.ok(cs.shot && cs.shot.x > 0 && cs.shot.x < 10, 'camera moves along the path');
  cs.skip(); assert.ok(ended === 1 && !cs.playing, 'skip ends it');
  console.log('cutscene: camera path, lines, skip ok');
  // actors: walk, gesture, mood, a line in their voice, turn; skip puts them where they were going
  const played = [], p = { position: { x: 0, y: 0, z: 0 }, rotation: { y: 0 }, rig: { play: n => played.push(n), blend() {} }, face: { look(t) { this.l = t; }, set(n, a) { this[n] = a; }, say(t) { this.s = t; return Promise.resolve(true); } } };
  const c2 = new Cutscene([{ at: 0, actor: p, walk: { x: 2, z: 0 } }, { at: .5, actor: p, play: 'bow', mood: 'smile' }, { at: 1, actor: p, say: 'Hello.', who: 'M', look: { x: 0, y: 1, z: 0 } }, { at: 4, actor: p, turn: 0, time: 2 }]);
  for (let i = 0; i < 30; i++) c2.update(1 / 60); assert.ok(c2.motion(p).speed > 0 && p.position.x > 0, 'walking');
  for (let i = 0; i < 150; i++) c2.update(1 / 60);
  assert.ok(Math.abs(p.position.x - 2) < .04 && Math.abs(p.rotation.y - Math.PI / 2) < .05, 'walked there, facing the way it went');
  assert.ok(played.includes('bow') && played.includes('idle') && p.face.s === 'Hello.' && p.face.smile === 1 && p.face.l, 'gesture, stop, line in its voice, mood, eyes');
  c2.skip(); assert.equal(p.rotation.y, 0, 'skip turns it as it was told');
  const { GESTURES, Rig } = await import('../../src/kit/poses.js');
  for (const [n, g] of Object.entries(GESTURES)) { assert.ok(g.once && g.time > 0, n); const a = g.cycle(0).j, b = g.cycle(1).j; for (const k of Object.keys(a)) assert.ok(a[k].every((x, i) => Math.abs(x - b[k][i]) < 1e-9), n + ' ends where it began: ' + k); }
  console.log('cutscene actors and gestures ok');
}
