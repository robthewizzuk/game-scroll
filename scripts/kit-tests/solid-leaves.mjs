// Kit test part "solid-leaves": node scripts/kit-test.mjs solid-leaves   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// ---- leaves as solid shapes (src/kit/models/solid-cards.js): a picture's outline traced where its alpha crosses the cut, kept
// within the asked texels, cut into triangles; a card cut to it with every number it carries worked out from its corners; a card
// whose picture is one spot kept whole where that spot is solid; each point's way out of the shape; the picture's colour carried
// out past the outline
{
  const T = await import('three'), { pictureShape, solidCards, solidPicture, solidify, solidLevels, solidRungs, fitSolidRungs, LEAF_PX } = await import('../../src/kit/models/solid-cards.js');
  // a picture: a disc 20 texels across the middle of 64 (a DataTexture: row 0 is v 0), green where it is solid, see-through round it
  const W = 64, R = 20, px = new Uint8Array(W * W * 4);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const d = Math.hypot(x + .5 - 32, y + .5 - 32), a = Math.max(0, Math.min(1, R + .5 - d)), i = (y * W + x) * 4; px[i + 1] = a > 0 ? 200 : 0; px[i + 3] = Math.round(a * 255); }
  const tex = new T.DataTexture(px, W, W);
  const s = pictureShape(tex, { tol: .5 }), disc = Math.PI * R * R / (W * W);
  assert.ok(Math.abs(s.cover / disc - 1) < .03 && s.tris > 10, `the disc's shape covers ${(s.cover * 100).toFixed(1)}% of the picture (a disc ${(disc * 100).toFixed(1)}%), in ${s.tris} triangles`);
  let far = 0; for (let i = 0; i < s.P.length; i += 2) far = Math.max(far, Math.abs(Math.hypot(s.P[i] * W - 32, s.P[i + 1] * W - 32) - R));
  assert.ok(far < .8, 'its outline stays within the asked texels of the disc\'s edge (' + far.toFixed(2) + ')');
  const coarse = pictureShape(tex, { tol: 3 });
  assert.ok(coarse.tris < s.tris / 2, `kept coarser, it is fewer triangles (${coarse.tris} against ${s.tris})`);

  // a card: a 2 m square, uv 0..1, its colour and a frond's numbers at each corner (lkFrond.w as its v), and a stalk whose picture is one spot
  const card = (spot) => {
    const g = new T.BufferGeometry(), P = [0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0], U = [0, 0, 1, 0, 1, 1, 0, 1];
    if (spot) { P.push(0, 0, 1, .1, 0, 1, .1, .5, 1); U.push(...spot, ...spot, ...spot); }
    const n = P.length / 3;
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(Array.from({ length: n }, () => [0, 0, 1]).flat(), 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setAttribute('color', new T.Float32BufferAttribute(Array(n * 3).fill(.5), 3));
    g.setAttribute('lkFrond', new T.Float32BufferAttribute(Array.from({ length: n }, (_, i) => [1, 2, 3, U[i * 2 + 1]]).flat(), 4));
    g.setIndex(spot ? [0, 1, 2, 0, 2, 3, 4, 5, 6] : [0, 1, 2, 0, 2, 3]); return g;
  };
  const g = solidCards(card(null), s), Pg = g.attributes.position, Ug = g.attributes.uv, Fg = g.attributes.lkFrond, Cg = g.attributes.color, Ng = g.attributes.normal;
  assert.equal(solidCards(card(null), s, g.index.count / 3 - 1), null, 'stop when a coarser mesh would exceed its triangle limit');
  assert.deepEqual(solidCards(card(null), s, g.index.count / 3).index.array, g.index.array, 'keep a mesh exactly at the limit');
  // The first two x coordinates collide in a 32-bit hash after rounding.
  // Both points must survive, and the second triangle must find both again.
  const stalk = new T.BufferGeometry(), triangle = [0, 0, 0, 2 ** 32 / 1e4, 0, 0, 0, 1, 0];
  stalk.setAttribute('position', new T.BufferAttribute(new Float64Array([...triangle, ...triangle]), 3));
  stalk.setAttribute('uv', new T.Float32BufferAttribute(Array(12).fill(.5), 2));
  stalk.setAttribute('leafId', new T.Uint16BufferAttribute([20, 21, 22, 23, 24, 25], 1));
  stalk.setAttribute('tint', new T.Uint8BufferAttribute([0, 128, 255, 0, 0, 0], 1, true));
  const joined = solidCards(stalk, s);
  assert.deepEqual([...joined.index.array], [0, 1, 2, 0, 1, 2]);
  assert.deepEqual(joined.attributes.leafId.array, new Uint16Array([20, 21, 22]));
  assert.deepEqual(joined.attributes.tint.array, new Float32Array([0, 128 / 255, 1]));
  // Matching UVs, different position, width and colour. Cutting the second
  // card in a batch must match cutting it with an empty cache.
  const other = card(null).scale(2, 1, 1).translate(3, 0, 0);
  other.attributes.color.array.fill(.25);
  const pair = card(null);
  for (const [name, attr] of Object.entries(pair.attributes)) {
    pair.setAttribute(name, new T.Float32BufferAttribute([...attr.array, ...other.attributes[name].array], attr.itemSize));
  }
  pair.setIndex([...pair.index.array, ...Array.from(other.index.array, i => i + 4)]);
  const both = solidCards(pair, s), second = solidCards(other, s);
  for (const [name, attr] of Object.entries(second.attributes)) {
    assert.deepEqual(both.attributes[name].array.subarray(g.attributes[name].array.length), attr.array, name);
  }
  assert.deepEqual(Array.from(both.index.array.subarray(g.index.count), i => i - Pg.count), Array.from(second.index.array));
  let off = 0, area = 0, facing = 0;
  for (let i = 0; i < Pg.count; i++) off = Math.max(off, Math.abs(Pg.getX(i) - Ug.getX(i) * 2), Math.abs(Pg.getY(i) - Ug.getY(i) * 2), Math.abs(Pg.getZ(i)), Math.abs(Fg.getW(i) - Ug.getY(i)), Math.abs(Cg.getX(i) - .5), Math.abs(Ng.getZ(i) - 1));
  for (let t = 0; t < g.index.count; t += 3) { const [a, b, c] = [0, 1, 2].map(k => g.index.getX(t + k)), z = (Pg.getX(b) - Pg.getX(a)) * (Pg.getY(c) - Pg.getY(a)) - (Pg.getY(b) - Pg.getY(a)) * (Pg.getX(c) - Pg.getX(a)); area += z / 2; if (z > 0) facing++; }
  assert.ok(off < 1e-5, 'each new point is where the card puts its uv, with the card\'s colour, normal and frond numbers worked out there (' + off.toExponential(1) + ')');
  assert.ok(Math.abs(area / (4 * s.cover) - 1) < 1e-3 && facing === g.index.count / 3, `the cut card is the shape's share of it (${area.toFixed(3)} m², each triangle facing as the card does)`);
  assert.ok(Pg.count < g.index.count, `points along the cut between the card's two triangles are shared (${Pg.count} points, ${g.index.count / 3} triangles)`);
  // the way out of the shape: a point at the disc's right edge grows to +x, by about a texel of the card (2 m / 64)
  const G = g.attributes.lkGrow; let best = -1, bx = 0;
  for (let i = 0; i < Pg.count; i++) if (Pg.getX(i) > bx && Math.abs(Pg.getY(i) - 1) < .15) { bx = Pg.getX(i); best = i; }
  assert.ok(best >= 0 && G.getX(best) > .025 && G.getX(best) < .04 && Math.abs(G.getY(best)) < .012, `a point at the edge grows outward by a texel (${G.getX(best).toFixed(4)}, ${G.getY(best).toFixed(4)} m)`);
  const kept = solidCards(card([.5, .5]), s), gone = solidCards(card([.02, .02]), s);
  assert.equal(kept.index.count - g.index.count, 3, 'a stalk whose picture is one solid spot is kept whole');
  assert.equal(gone.index.count, g.index.count, 'one whose spot is see-through is left out');

  // the picture: colour carried out past the outline, whole; or with its own alpha (for leaves that stay cut-outs)
  const sp = solidPicture(tex), cp = solidPicture(tex, true), c0 = 0, mid = (32 * W + 32) * 4;
  assert.ok(sp.image.data[c0 + 1] > 150 && sp.image.data[c0 + 3] === 255 && cp.image.data[c0 + 1] > 150 && cp.image.data[c0 + 3] === 0 && cp.image.data[mid + 3] === 255,
    'the picture keeps its colour where it is see-through (green in the corner, not black), whole or with its own alpha');
  assert.equal(solidPicture(tex), sp, 'made once a picture');
  // coarser levels for where they're small (hd3d.js autoLod draws one whose outline is off by under LEAF_PX): fewer triangles each,
  // further off by more, made with the leaves drawn whole; none of their own for a coarser level, nor anything for a mesh that isn't leaves
  const whole = solidify(card(null), tex, 'heart'), L = solidLevels(whole);
  assert.ok(L && L.length >= 2 && L[0].g === whole && L.every((l, i) => !i || (l.tris < L[i - 1].tris && l.err > L[i - 1].err && l.g.userData.gsLodOf === whole && l.g.attributes.lkGrow && l.g.boundingSphere === whole.boundingSphere)),
    `coarser levels: ${L?.map(l => `${l.tris} triangles off by ${(l.err * 1000).toFixed(0)} mm`).join(', ')}`);
  assert.ok(Math.abs(L[0].err - 2 / W) < .5 * 2 / W, `level 0 is off by about a texel of the card (${(L[0].err * 1000).toFixed(1)} mm; a texel ${(2000 / W).toFixed(1)} mm)`);
  assert.ok(solidLevels(L[1].g) === null && solidLevels(card(null)) === undefined && LEAF_PX > 0, 'a coarser level has none of its own; other meshes none');
  // a level is traced from a smaller copy of the picture that covers as much as the whole one; for gs.props, at a distance each
  const m0 = pictureShape(tex), m2 = pictureShape(tex, { mip: 2, tol: 2, keep: true });
  assert.ok(m2.cover / m0.cover > .94 && m2.cover / m0.cover < 1.12 && m2.tris < m0.tris, `four times smaller: as much covered (${(m2.cover / m0.cover * 100).toFixed(1)}%), fewer triangles (${m0.tris} -> ${m2.tris})`);
  const R2 = solidRungs(whole);
  const distances = R2.map(([d]) => d), calls = [];
  const set = { userData: { gsLeafRungs: { distances, scale: 1 } }, updateLOD(i, d) { calls.push([i, d]); } };
  const k = 360 / (2 * Math.tan(50 * Math.PI / 360));
  fitSolidRungs(set, k);
  fitSolidRungs(set, k * 1.01);
  assert.deepEqual(calls.splice(0), distances.map((d, i) => [i + 1, d / 2]), 'half-resolution picture uses the same outline error, without jitter');
  fitSolidRungs(set, k * 4);
  assert.deepEqual(calls, distances.map((d, i) => [i + 1, d]), 'zoom restores every original distance without moving the thinned copies');
  assert.ok(R2.length === L.length - 1 && R2.every(([d, g], i) => g === L[i + 1].g && d > 0 && (!i || d > R2[i - 1][0])) && solidRungs(card(null)).length === 0, 'rungs for copies: each level at a distance, further off by more');
  // A city stops before its first thinned copy. Don't cut any farther
  // levels until the same tree is requested at a longer range.
  const input = card(null), deferred = solidify(input, tex, 'heart', 0, true);
  const read = input.index.getX;
  input.index.getX = () => assert.fail('cut a level beyond the city distance');
  assert.deepEqual(solidRungs(deferred, { before: R2[0][0] }), []);
  input.index.getX = read;
  const first = solidRungs(deferred, { before: R2[0][0] + .001 });
  assert.equal(first.length, 1);
  const full = solidLevels(deferred);
  assert.equal(first[0][1], full[1].g);
  assert.deepEqual(solidRungs(deferred, { before: R2[0][0] }), []);
  assert.equal(full.length, L.length);
  full.forEach(({ g, err }, i) => {
    assert.equal(err, L[i].err);
    assert.deepEqual(g.index.array, L[i].g.index.array);
    for (const [name, attr] of Object.entries(g.attributes)) assert.deepEqual(attr.array, L[i].g.attributes[name].array);
  });
  // Simulate both message boundaries and make sure the first level and
  // all subsequent ones still share the right bounds and source cards.
  const { prepareSolid, cutFoliage, solidFrom } = await import('../../src/kit/models/solid-cards.js');
  const worker = async (kind, request) => {
    assert.equal(kind, 'foliage');
    const reply = cutFoliage(structuredClone(request));
    return structuredClone(reply, { transfer: [...reply.meshes.buffers, ...(reply.copies?.buffers || []), reply.colour.buffer] });
  };
  const cards = card(null), map = new T.DataTexture(px.slice(), W, W);
  const distant = [card([.5, .5]), card([.02, .02])];
  const result = await prepareSolid(cards, map, 'heart', R2[0][0] + .001, worker, () => distant);
  cards.index.getX = () => assert.fail('cut the same leaf on the main thread');
  const primed = solidify(cards, map, 'heart', 0, true);
  assert.equal(result.g, primed);
  distant.forEach((source, i) => {
    const direct = solidify(source, map, 'heart', i + 1), copy = result.copies[i];
    assert.deepEqual(copy.index.array, direct.index.array);
    for (const [name, attr] of Object.entries(copy.attributes)) assert.deepEqual(attr.array, direct.attributes[name].array);
  });
  assert.equal(solidRungs(primed, { before: R2[0][0] + .001 }).length, 1);
  delete cards.index.getX;
  assert.deepEqual(solidPicture(map).image.data, sp.image.data);
  const restored = solidLevels(primed);
  assert.equal(restored.length, L.length);
  restored.forEach(({ g, err }, i) => {
    assert.equal(err, L[i].err);
    assert.equal(g.boundingSphere, primed.boundingSphere);
    assert.equal(solidFrom(g).cards, cards);
    if (i) assert.equal(g.userData.gsLodOf, primed);
    assert.deepEqual(g.index.array, L[i].g.index.array);
    for (const [name, attr] of Object.entries(g.attributes)) assert.deepEqual(attr.array, L[i].g.attributes[name].array);
  });
  const late = card(null), pending = prepareSolid(late, tex, 'heart', Infinity, worker);
  const immediate = solidify(late, tex, 'heart');
  await pending;
  assert.deepEqual(immediate.index.array, whole.index.array, 'Play can overtake a pending job');
  const failed = card(null);
  await prepareSolid(failed, tex, 'heart', Infinity, async () => { throw new Error('worker unavailable'); });
  assert.deepEqual(solidify(failed, tex, 'heart').index.array, whole.index.array);
  console.log('solid leaves: traced shapes, cut cards with their numbers, stalks kept or left out, the way out, the colour carried out, coarser levels and their distances ok');
}
