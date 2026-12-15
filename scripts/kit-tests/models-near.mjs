// Kit test part "models-near": node scripts/kit-test.mjs models-near   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// Pick the same seam twin from a close mesh with or without compact lists.
// A bone or colour used only at close range can require wider storage.
{
  const { BufferGeometry, BufferAttribute } = await import('three');
  const { nearLevel } = await import('../../src/kit/models/human.js');
  const { SLIM, slim } = await import('../../src/kit/slim.js');
  const initial = SLIM.on, stats = { ...SLIM.stats };
  try {
    for (const mode of ['plain', 'packed', 'wide', 'bright']) {
      SLIM.on = mode !== 'plain';
      const P = Float32Array.of(0, 1, 0, .05, 1, 0, 0, 1.05, 0, .05, 1.05, 0, .1, 1.05, 0);
      const attrs = {
        position: new BufferAttribute(P, 3),
        normal: new BufferAttribute(Float32Array.of(0, 1, 0, 1, 0, 1, 0, .3, .7, 0, 0, 1, 1, 0, 0), 3),
        color: new BufferAttribute(Float32Array.of(.3, .4, .5, .9, .1, .7, .1, .08, .2, mode === 'bright' ? 70000 : 1, .1, 0, 0, 0, 0), 3),
        skinIndex: new BufferAttribute(Uint16Array.of(3, 0, 0, 0, 4, 5, 7, 8, 1, 6, 0, 0, mode === 'wide' ? 300 : 1, 0, 0, 0, 2, 0, 0, 0), 4),
        skinWeight: new BufferAttribute(Float32Array.of(1, 0, 0, 0, .1, .25, .35, .3, .6, .4, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0), 4),
      };
      const close = new BufferGeometry(), expected = new BufferGeometry();
      for (const [name, a] of Object.entries(attrs)) {
        close.setAttribute(name, a);
        const s = a.itemSize, values = [2, 0, 1, 1].flatMap(i => [...a.array.subarray(i * s, (i + 1) * s)]);
        expected.setAttribute(name, new BufferAttribute(new a.array.constructor(values), s));
      }
      slim(close, { force: true });
      slim(expected, { force: true });
      const piece = { near: { src: [2, 0, 1], uv: [0, 1, 0, 0, 1, 0], I: [0, 1, 2] } };
      const near = nearLevel([piece], [0], [{ lay: [2, 0, 2, 2, 2] }], {
        P, attrs, U: new Float32Array(10), TU: new Float32Array(20), WR: [3, 2, 1, 4, 5], cls: [2, 2, 2, 2, 2],
      }, close);
      assert.deepEqual([...near.index.array], [0, 1, 3]);
      assert.deepEqual(near.groups, [{ start: 0, count: 3, materialIndex: 10 }]);
      assert.deepEqual([...near.userData.wear], [1, 3, 2, 2]);
      assert.deepEqual([...near.userData.bake.uv], [0, 1, 0, 0, 1, 0, 1, 0]);
      assert.deepEqual(near.userData.gsSlim, expected.userData.gsSlim);
      for (const [name, original] of Object.entries(expected.attributes)) {
        const got = near.attributes[name];
        assert.deepEqual(got.array, original.array, mode + ' ' + name);
        assert.equal(got.normalized, original.normalized);
        assert.equal(got.offset, original.offset);
        assert.notEqual(got.array.buffer, close.attributes[name].array.buffer);
      }
      if (SLIM.on) assert.equal(near.attributes.skinIndex.data, near.attributes.skinWeight.data);
      close.dispose(); near.dispose(); expected.dispose();
      assert.deepEqual(SLIM.stats, stats);
    }
  } finally { SLIM.on = initial; }
}

// a person's near level (bake-normals.js bakeNear): the close triangles thinned, laid out in charts on one square picture, and the close
// surface's normal and shade baked into it in the frame a shader makes for itself (hd3d-gpu.js bakedN). Here on a bumpy ball: the near
// level has to keep under half the triangles, every locked point, and a picture that gives the bumps back far better than its own
// normals do; then the shared array of pictures (bake-atlas.js): squares handed out, shared, and given back whole.
{
  const F = await import('../../src/kit/models/field.js'); await F.thinReady;
  const { bakeNear, frame, SIDES, SHADE } = await import('../../src/kit/models/bake-normals.js');
  // a ball 10 cm round with ripples 2 mm high two centimetres apart (cloth's creases, a lock's turns), as a fine grid of triangles
  const R = .1, A = .002, K = 30, rad = (t, p) => R + A * Math.sin(K * t) * Math.sin(K * .8 * p);
  const nt = 220, np = 440, P = [], I = [];
  for (let i = 0; i <= nt; i++) for (let j = 0; j < np; j++) { const t = Math.PI * i / nt, p = 2 * Math.PI * j / np, r = rad(t, p); P.push(r * Math.sin(t) * Math.cos(p), r * Math.cos(t), r * Math.sin(t) * Math.sin(p)); }
  for (let i = 0; i < nt; i++) for (let j = 0; j < np; j++) { const a = i * np + j, b = i * np + (j + 1) % np, c = a + np, d = b + np; if (i) I.push(a, b, c); if (i < nt - 1) I.push(b, d, c); }
  const n = P.length / 3, Pf = Float32Array.from(P), If = Uint32Array.from(I), N = new Float32Array(n * 3), C = new Float32Array(n * 3);
  for (let t = 0; t < If.length; t += 3) {
    const a = If[t] * 3, b = If[t + 1] * 3, c = If[t + 2] * 3, ux = Pf[b] - Pf[a], uy = Pf[b + 1] - Pf[a + 1], uz = Pf[b + 2] - Pf[a + 2], vx = Pf[c] - Pf[a], vy = Pf[c + 1] - Pf[a + 1], vz = Pf[c + 2] - Pf[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx; for (const q of [a, b, c]) { N[q] += fx; N[q + 1] += fy; N[q + 2] += fz; }
  }
  for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l; C[i * 3] = C[i * 3 + 1] = C[i * 3 + 2] = .5; }
  // (the top cap locked, as a face is; a shade that is darker in the ripples' troughs, as a point's own darkening by how shut in it is)
  const lock = new Uint8Array(n), shade = new Float32Array(n);
  for (let i = 0; i < n; i++) { lock[i] = Pf[i * 3 + 1] > .085 ? 1 : 0; const r = Math.hypot(Pf[i * 3], Pf[i * 3 + 1], Pf[i * 3 + 2]); shade[i] = .6 + .4 * (r - R + A) / (2 * A); }
  const t0 = performance.now(), b = bakeNear(If, Pf, N, C, { lock, shade, keep: .25, error: .002, texel: .0012, coarse: .003, most: 512 }), ms = performance.now() - t0;
  assert.ok(b, 'the ball has a near level');
  const tris = If.length / 3;
  assert.ok(b.tris < tris * .5, `the near level keeps under half the triangles: ${b.tris} of ${tris}`);
  assert.ok(SIDES.includes(b.size) && b.map.length === b.size * b.size * 4 && b.uv.length === b.src.length * 2, `its picture is ${b.size} a side, four bytes a texel, a place on it for each of its ${b.src.length} points`);
  assert.ok(b.missed < .02, `nearly every texel finds the close surface: ${(b.missed * 100).toFixed(1)}% missed`);
  assert.ok(ms < 8000, `baked in ${ms.toFixed(0)} ms`);
  // every locked point is kept, with every triangle round it
  const kept = new Set(b.src); let lost = 0; for (let i = 0; i < n; i++) if (lock[i] && !kept.has(i)) lost++;
  assert.ok(lost === 0, `every locked point kept (${lost} lost)`);
  // the picture gives the ripples back: at each near triangle's middle, the baked normal (turned out of its frame as the shader does) against
  // the close surface's own there, and against the near triangle's own normals, which have lost the ripples
  const S = b.size, T = [0, 0, 0], B = [0, 0, 0], Nn = [0, 0, 0], ang = (x, y, z, u, v, w) => Math.acos(Math.max(-1, Math.min(1, (x * u + y * v + z * w) / Math.hypot(x, y, z) / Math.hypot(u, v, w)))) * 180 / Math.PI;
  // (the ball's own surface: its radius that way, and its normal from how that changes)
  const radAt = (x, y, z) => { const r = Math.hypot(x, y, z), p = Math.atan2(z, x); return rad(Math.acos(y / r), p < 0 ? p + 2 * Math.PI : p); };
  const trueN = (x, y, z) => { const e = 1e-5, f = (x, y, z) => Math.hypot(x, y, z) - radAt(x, y, z); return [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)]; };
  let eb = 0, el = 0, cnt = 0, sh = 0, shN = 0;
  for (let t = 0; t < b.I.length; t += 3) {
    const a = b.I[t], c1 = b.I[t + 1], c2 = b.I[t + 2], va = b.src[a], vb = b.src[c1], vc = b.src[c2];
    if (lock[va] && lock[vb] && lock[vc]) continue;
    const x = (Pf[va * 3] + Pf[vb * 3] + Pf[vc * 3]) / 3, y = (Pf[va * 3 + 1] + Pf[vb * 3 + 1] + Pf[vc * 3 + 1]) / 3, z = (Pf[va * 3 + 2] + Pf[vb * 3 + 2] + Pf[vc * 3 + 2]) / 3;
    for (let k = 0; k < 3; k++) Nn[k] = N[va * 3 + k] + N[vb * 3 + k] + N[vc * 3 + k];
    const l = Math.hypot(...Nn); for (let k = 0; k < 3; k++) Nn[k] /= l;
    const u = (b.uv[a * 2] + b.uv[c1 * 2] + b.uv[c2 * 2]) / 3, v = (b.uv[a * 2 + 1] + b.uv[c1 * 2 + 1] + b.uv[c2 * 2 + 1]) / 3, i = Math.min(S - 1, Math.floor(v * S)) * S + Math.min(S - 1, Math.floor(u * S));
    const mx = b.map[i * 4] / 127.5 - 1, my = b.map[i * 4 + 1] / 127.5 - 1, mz = Math.sqrt(Math.max(0, 1 - mx * mx - my * my));
    frame(Pf, va, vb, vc, b.uv, a, c1, c2, Nn, T, B);
    const d = Math.max(T[0] ** 2 + T[1] ** 2 + T[2] ** 2, B[0] ** 2 + B[1] ** 2 + B[2] ** 2), s = d > 0 ? 1 / Math.sqrt(d) : 0;
    const bx = (T[0] * mx + B[0] * my) * s + Nn[0] * mz, by = (T[1] * mx + B[1] * my) * s + Nn[1] * mz, bz = (T[2] * mx + B[2] * my) * s + Nn[2] * mz;
    // (the close surface along the near normal from the middle: the ball's own normal there)
    const [gx, gy, gz] = trueN(x, y, z);
    eb += ang(bx, by, bz, gx, gy, gz); el += ang(Nn[0], Nn[1], Nn[2], gx, gy, gz); cnt++;
    // the shade: the close surface's over the near one's, as a power of two
    const lo = (shade[va] + shade[vb] + shade[vc]) / 3, ratio = 2 ** ((b.map[i * 4 + 2] - 128) / SHADE); sh += Math.abs(lo * ratio - (.6 + .4 * (radAt(x, y, z) - R + A) / (2 * A))); shN++;
  }
  eb /= cnt; el /= cnt; sh /= shN;
  // (the close level's own normals are only so true to the ball: what the bake can give back at best)
  let ec = 0, nc = 0; for (let i = 0; i < n; i += 7) { ec += ang(N[i * 3], N[i * 3 + 1], N[i * 3 + 2], ...trueN(Pf[i * 3], Pf[i * 3 + 1], Pf[i * 3 + 2])); nc++; } ec /= nc;
  assert.ok(el > ec + 2, `the thinned surface has lost the ripples: its own normals are ${el.toFixed(1)}° off the ball's on average (the close level's ${ec.toFixed(1)}°)`);
  assert.ok(eb < ec + 1 && eb < el * .6, `the baked normals give them back: ${eb.toFixed(1)}° off on average, against ${el.toFixed(1)}° without (the close level's own ${ec.toFixed(1)}°)`);
  assert.ok(sh < .06, `the baked shade gives the close surface's shade back: ${sh.toFixed(3)} off on average`);
  // the same ball bakes to the same picture
  const again = bakeNear(If, Pf, N, C, { lock, shade, keep: .25, error: .002, texel: .0012, coarse: .003, most: 512 });
  assert.ok(again.size === b.size && again.map.every((x, i) => x === b.map[i]), 'the same piece bakes to the same picture');
  // and a piece mostly locked has none (not worth it)
  assert.ok(bakeNear(If, Pf, N, C, { lock: new Uint8Array(n).fill(1) }) === null, 'a piece locked whole has no near level');

  // ---- the shared array: squares handed out by size, shared by everyone wearing the same piece, given back and joined up again
  const THREE = await import('three'), AT = await import('../../src/kit/models/bake-atlas.js');
  const geoOf = (...nears) => {
    let count = 0; const spans = nears.map(nr => { const s = { start: count, count: nr ? nr.src.length : 3, near: nr }; count += s.count; return s; });
    const g = new THREE.BufferGeometry(), tb = new THREE.InterleavedBuffer(new Float32Array(count * 7), 7);
    g.setAttribute('gsBake', new THREE.InterleavedBufferAttribute(tb, 3, 4)); g.userData.bake = { spans, uv: new Float32Array(count * 2).fill(.5) };
    return g;
  };
  const fake = (size, k) => ({ src: new Uint32Array(4), size, map: new Uint8Array(size * size * 4).fill(k) });
  const head = fake(512, 200), coat = fake(256, 150), cuff = fake(64, 90);
  const g1 = geoOf(head, coat, null), g2 = geoOf(fake(512, 201), coat, cuff);
  assert.ok(AT.ready(g1) && AT.ready(g2), 'two people placed');
  assert.ok(AT.ATLAS.taken === 4 && AT.ATLAS.layers === 4, `the coat they both wear takes one square: ${AT.ATLAS.taken} squares on ${AT.ATLAS.layers} layers`);
  const at = g => { const a = g.attributes.gsBake; return g.userData.bake.spans.map(s => [a.getX(s.start), a.getY(s.start), a.getZ(s.start)]); };
  const [h1, c1, f1] = at(g1), [, c2] = at(g2);
  assert.ok(c1.every((x, i) => x === c2[i]), 'both are pointed at the same square of the coat');
  assert.ok(Math.abs(f1[0] - 32 / 512) < 1e-6 && f1[2] === 0, 'a piece with no picture reads the flat square');
  // (what is written where its square went: the head's bytes in its layer)
  const tex = AT.ATLAS.tex, L = Math.round(h1[2]), d = tex.image.data, x0 = Math.round(h1[0] * 512 - 256), y0 = Math.round(h1[1] * 512 - 256);
  assert.ok(d[(L * 512 * 512 + (y0 + 10) * 512 + x0 + 10) * 4] === 200, 'the head\'s picture is written into its square');
  assert.ok(tex.image.data.length === 512 * 512 * 4 * AT.ATLAS.layers, 'four bytes a texel, a 512 square a layer');
  AT.atlasClear();
  assert.ok(AT.ATLAS.taken === 0, `every square given back: ${AT.ATLAS.taken} taken`);
  // (and whole again: 512 pictures go into the layers that held small squares, all but the first, which keeps the flat square)
  assert.ok(AT.ready(geoOf(fake(512, 1), fake(512, 2), fake(512, 3))) && AT.ATLAS.layers === 4, `three 512 pictures in the four layers there are: ${AT.ATLAS.layers}`);
  AT.atlasClear();
  console.log(`  near level: ${b.tris} of ${tris} triangles, a ${b.size} picture, normals ${eb.toFixed(1)}° off (its own ${el.toFixed(1)}°), baked in ${ms.toFixed(0)} ms`);
}
