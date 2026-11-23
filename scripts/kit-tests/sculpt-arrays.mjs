// Kit test part "sculpt-arrays": node scripts/kit-test.mjs sculpt-arrays   (every part: npm run kit-test)
// The quick mesher (sculpt-arrays.js) must give the same mesh, to the last bit, as measuring every point of the grid
// with every shape and the isosurface library's own surface nets: saved sculpts and the picture checks lean on it.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { surfaceNets as theirs } from 'isosurface';

const { sculptArrays, surfaceNets } = await import('../../src/kit/models/sculpt-arrays.js');
const { THING_KINDS, thingSpec } = await import('../../src/kit/models/gen-things.js');
const hash = a => { const h = createHash('sha1'); for (const x of [a.P, a.N, a.U, a.C, a.I]) if (x) h.update(Buffer.from(x.buffer, x.byteOffset, x.byteLength)); return h.digest('hex'); };

// surface nets reading the grid straight: the same points and faces as the library's, on a lumpy field
{
  const dims = [23, 19, 21], lo = [-1.1, -.9, -1], cell = .1, F = new Float32Array(dims[0] * dims[1] * dims[2]);
  for (let k = 0, i = 0; k < dims[2]; k++) for (let j = 0; j < dims[1]; j++) for (let a = 0; a < dims[0]; a++, i++) { const x = lo[0] + a * cell, y = lo[1] + j * cell, z = lo[2] + k * cell; F[i] = Math.hypot(x, y * 1.3, z) - .7 + .12 * Math.sin(x * 9) * Math.cos(z * 7) + (Math.abs(y) < .05 ? .3 : 0); }
  const hi = lo.map((v, i) => v + dims[i] * cell), ic = 1 / cell, nx = dims[0], nxy = dims[0] * dims[1];
  const want = theirs(dims, (x, y, z) => F[(((x - lo[0]) * ic + .5) | 0) + nx * (((y - lo[1]) * ic + .5) | 0) + nxy * (((z - lo[2]) * ic + .5) | 0)], [lo, hi]), got = surfaceNets(dims, F, [lo, hi]);
  assert.ok(got.n === want.positions.length && got.nf === want.cells.length && got.n > 100, `surface nets: ${got.n} points, ${got.nf} faces (the library's ${want.positions.length}, ${want.cells.length})`);
  for (let i = 0; i < got.n; i++) for (let q = 0; q < 3; q++) assert.ok(Object.is(got.positions[i * 3 + q], want.positions[i][q]), 'surface nets: point ' + i);
  for (let t = 0; t < got.nf; t++) for (let q = 0; q < 3; q++) assert.ok(got.cells[t * 3 + q] === want.cells[t][q], 'surface nets: face ' + t);
}

// far blocks filled from bounds, each block's own list of shapes, the quick outline: the same as measuring it all.
// Every kind of shape, cuts, stretches and puffs (whose rim rises steeply) among them; a spread of the everyday things
{
  const own = [
    [{ ball: .4 }, { box: [.5, .3, .6], at: [.3, .1, 0], rot: [.3, .5, 0], round: .05 }, { ball: .2, at: [.35, .3, .1], cut: true }],
    [{ cylinder: [.2, .8], scale: [1, 1.6, .5] }, { torus: [.35, .08], rot: [1.2, 0, 0], at: [0, .3, 0] }, { cone: [.3, .5], at: [0, .4, 0] }, { capsule: [[0, 0, 0], [.4, .5, .2]], r: .07 }],
    [{ puff: Array.from({ length: 40 }, (_, i) => { const a = i / 40 * Math.PI * 2; return [Math.cos(a) * (.4 + .1 * Math.sin(a * 5)), Math.sin(a) * .4]; }), depth: .12 }, { ball: .1, at: [.3, 0, .05], blend: .03 }],
    [{ puff: [[-.3, 0], [.3, 0], [.2, .5], [0, .2], [-.2, .5]], depth: .3, soft: .02, scale: [1, 1.4, .7], rot: [0, .7, 0] }],
  ];
  const things = THING_KINDS.filter((k, i) => i % 9 === 0 || /clover|puddle|apron|seahorse|gingerbread|heart|bow tie|toast|jigsaw|gamepad/.test(k));
  let n = 0;
  for (const [what, shapes, o] of [...own.map((s, i) => ['shapes ' + i, s, { res: 40, blend: .06 }]), ...things.map(k => { const sp = thingSpec(k); return [k, sp.shapes, { res: sp.res, blend: sp.blend }]; })]) {
    const sdf = shapes.filter(s => !s.rigid && s.extrude === undefined && s.lathe === undefined);
    const bySlot = new Map(); for (const s of sdf) { const k = s.slot ?? 0; if (!bySlot.has(k)) bySlot.set(k, []); bySlot.get(k).push(s); }
    for (const [slot, list] of bySlot) {
      const quick = sculptArrays(list, o), all = sculptArrays(list, { ...o, every: true });
      assert.ok(quick.P.length > 0 && hash(quick) === hash(all), `the quick mesher differs from measuring every point: ${what}, material ${slot}`);
      n++;
    }
  }
  assert.ok(n > 30, 'meshes compared: ' + n);
}
console.log('sculpt-arrays ok');
