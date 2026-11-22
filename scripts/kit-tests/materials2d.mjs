// Kit test part "materials2d": node scripts/kit-test.mjs materials2d   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// gs.gfx materials: textures made in code that repeat without a seam (drawing them is checked in a browser by scripts/app-test.cjs)
{
  const { texture, MATERIALS } = await import('../../src/kit/materials2d.js');
  const names = Object.keys(MATERIALS); assert.deepEqual(names, ['paper', 'wood', 'stone', 'metal', 'cloth', 'water']);
  const lum = (t, x, y) => { const i = (((y % t.size) + t.size) % t.size * t.size + ((x % t.size) + t.size) % t.size) * 4; return t.data[i] * .3 + t.data[i + 1] * .59 + t.data[i + 2] * .11; };
  // how much the picture changes from one column (or row) to the next, on average
  const step = (t, a, b, down) => { let s = 0; for (let k = 0; k < t.size; k++) s += Math.abs(down ? lum(t, k, a) - lum(t, k, b) : lum(t, a, k) - lum(t, b, k)); return s / t.size; };
  for (const [name, o] of [...names.map(n => [n, {}]), ['wood', { planks: 4 }], ['stone', { blocks: 4 }], ['cloth', { threads: 20 }], ['wood', { seed: 9, color: '#553311' }]]) {
    const t = texture(name, { px: 128, ...o }), again = texture(name, { px: 128, ...o });
    assert.equal(t.size, 128); assert.equal(t.data.length, 128 * 128 * 4);
    assert.deepEqual(t.data, again.data, name + ': the same options give the same picture');
    let inside = 0; for (let k = 0; k < 127; k++) inside = Math.max(inside, step(t, k, k + 1, false), step(t, k, k + 1, true));   // the biggest step anywhere inside (a gap between planks, say)
    const seamX = step(t, 127, 128, false), seamY = step(t, 127, 128, true);
    assert.ok(seamX <= inside * 1.15 + .5 && seamY <= inside * 1.15 + .5, `${name} ${JSON.stringify(o)} repeats without a seam (across ${seamX.toFixed(1)}, down ${seamY.toFixed(1)}, inside ${inside.toFixed(1)})`);
    let lo = 255, hi = 0, opaque = true; for (let k = 0; k < t.data.length; k += 4) { const l = t.data[k] * .3 + t.data[k + 1] * .59 + t.data[k + 2] * .11; lo = Math.min(lo, l); hi = Math.max(hi, l); opaque &&= t.data[k + 3] === 255; }
    assert.ok(opaque && hi - lo > 12, name + ' has texture in it (' + (hi - lo).toFixed(0) + ' shades) and no holes');
  }
  const mean = t => { const m = [0, 0, 0]; for (let k = 0; k < t.data.length; k += 4) for (let j = 0; j < 3; j++) m[j] += t.data[k + j]; return m.map(v => v / (t.data.length / 4)); };
  const red = mean(texture('cloth', { px: 64, color: '#c03020' })); assert.ok(red[0] > red[1] * 2 && red[0] > red[2] * 2, 'color sets the material\'s colour: ' + red.map(v => v | 0));
  assert.notDeepEqual(texture('stone', { px: 64 }).data, texture('stone', { px: 64, seed: 2 }).data, 'another seed is another piece of it');
  const flat = texture('stone', { px: 64, contrast: 0 }); assert.ok(flat.data.every((v, k) => v === flat.data[k % 4]), 'contrast 0 is the flat colour');
  assert.throws(() => texture('lava'), /no material called "lava".*paper, wood, stone, metal, cloth, water/);
  console.log('gs.gfx materials: six materials, planks, blocks, threads, seeds and colours; every tile repeats without a seam');
}
