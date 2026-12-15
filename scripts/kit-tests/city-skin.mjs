// Kit test part "city-skin": node scripts/kit-test.mjs city-skin   (every part: npm run kit-test)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// gs.city close up: the walls' skins (city-skin.js) and the grown street trees' middle level (city.js thinLeaves)
{
  const { speed } = await import('../../src/kit/speed.js'), { facadeSkin, paintFacade } = await import('../../src/kit/city-skin.js'), { FACADES, thinLeaves } = await import('../../src/kit/city.js');
  // a low phone keeps the painted facade picture: no skin, nothing painted
  speed.klass = 'low'; for (const n of Object.keys(FACADES)) assert.equal(facadeSkin(n, FACADES[n], [.24, .22, .76, .8]), null, n + ': no skin on a low phone');
  speed.klass = null;
  // Record the grain's position, size, colour and byte alpha on all 16 bays. These fingerprints come
  // from the original CSS painter. Omitting even a hidden chip's random numbers moves every later speck.
  const noop = () => {}, gradient = () => ({ addColorStop: noop });
  const layer = () => ({
    setTransform: noop, save: noop, restore: noop, beginPath: noop, rect: noop, clip: noop, fillRect: noop, strokeRect: noop,
    createLinearGradient: gradient, createRadialGradient: gradient, moveTo: noop, lineTo: noop, stroke: noop,
  });
  for (const [name, original] of Object.entries({ brick: 633090542, plaster: 1816786529, deco: -456453165 })) {
    const col = layer();
    let count = 0, parsed = 0, fingerprint = 0;
    const mix = value => { fingerprint = Math.imul(fingerprint ^ value, 16777619); };
    col.fillRect = (x, y, w, h) => {
      if (w !== h || w < .003 || w > .011) return;
      const style = col.fillStyle;
      const dark = style === '#1e1a16' || style.startsWith('rgba(30,26,22,');
      if (!dark && style !== '#fffaf0' && !style.startsWith('rgba(255,250,240,')) return;
      count++;
      const css = style.startsWith('rgba');
      if (css) parsed++;
      const alpha = css ? parseFloat(style.slice(style.lastIndexOf(',') + 1)) : col.globalAlpha;
      mix(Math.round(x * 1e6)); mix(Math.round(y * 1e6)); mix(Math.round(w * 1e6));
      mix(Math.round(alpha * 255) * (dark ? 1 : -1));
    };
    paintFacade({ col, h: layer(), r: layer() }, name, FACADES[name], [.24, .22, .76, .8], 4, 1024);
    assert.equal(count, 16 * 1800, name + ' grain count');
    assert.equal(fingerprint, original, name + ' seeded grain');
    assert.ok(parsed > 0 && parsed < count * .02, name + ' parses CSS only near alpha rounding boundaries');
  }

  // the facade material lays the skin over the facade picture's bays: the colour picture repeats, and WebGL finds the bays (and
  // the lit windows) from the facade picture's own uvs, not the repeated ones (the WebGPU rooms read the uvs themselves)
  const rooms = readFileSync(new URL('../../src/kit/city-rooms.js', import.meta.url), 'utf8'), city = readFileSync(new URL('../../src/kit/city.js', import.meta.url), 'utf8');
  assert.ok(/gsUv0 = vMapUv \/ gsRmRep/.test(rooms) && /gsRooms\(gsUv0,/.test(rooms) && /floor\(gsU\)/.test(rooms) && !/gsRooms\(vMapUv/.test(rooms), 'WebGL rooms: the bays from the facade picture\'s uvs');
  assert.ok(/rep = sk \? CELLS \/ sk\.cells : 1/.test(city) && /, rep \}\); \}\);/.test(city), 'the facade material tells its rooms how often the skin repeats');
  // thinLeaves: a share of the leaves (a leaf and its crossed twin together), each kept one bigger so the crown is as full
  const { BufferGeometry, BufferAttribute } = await import('three');
  const leaves = 400, pos = [], uv = [], idx = [];
  for (let q = 0; q < leaves * 2; q++) { const x = q * 3, s = .1; pos.push(x - s, 0, 0, x + s, 0, 0, x + s, s * 2, 0, x - s, s * 2, 0); uv.push(0, 0, 1, 0, 1, 1, 0, 1); idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx);
  const t = thinLeaves(g, .3), quads = t.attributes.position.count / 4, P = t.attributes.position.array;
  assert.ok(quads % 2 === 0 && quads > leaves * 2 * .22 && quads < leaves * 2 * .38, `about three leaves in ten kept (${quads} of ${leaves * 2} quads)`);
  assert.equal(t.index.count, quads * 6); assert.equal(t.attributes.uv.count, quads * 4);
  for (let j = 0; j < quads; j += 2) assert.ok(Math.abs(P[(j + 1) * 12] - P[j * 12] - 3) < 1e-4, 'a leaf\'s crossed twin is kept with it');
  const w = P[3] - P[0]; assert.ok(Math.abs(w - .2 / Math.sqrt(.3)) < 1e-4, `each kept leaf grows to make up the crown (${w.toFixed(3)} m wide)`);
  const c = (P[0] + P[3] + P[6] + P[9]) / 4; assert.ok(Math.abs(c - Math.round(c / 3) * 3) < 1e-4, 'about its own middle');
  console.log('city-skin: low phones keep the painted walls; the skin repeats over the bays the rooms still find; grown trees thin their leaves past 20 m');
}
