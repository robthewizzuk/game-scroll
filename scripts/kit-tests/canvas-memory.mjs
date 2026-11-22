// Kit test part "canvas-memory": node scripts/kit-test.mjs canvas-memory   (every part: npm run kit-test)
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// A picture a kit paints to put on a 3D thing is painted in the phone's memory ({ willReadFrequently: true }), not on
// the chip: handing WebGPU a canvas painted on the chip makes the main thread wait until the chip's process has
// finished it, and while a card loads that process is busy building shaders. Solis Bay's far windows, wall posters,
// shop signs and route arrow, four such canvases, held its loading for 22 to 40 s on the test machine (the other 230
// pictures took 23 ms in all). Every kit file that makes textures from canvases passes the option, or says on the
// line why that canvas is never a texture.
{
  const root = new URL('../../src/kit/', import.meta.url), bad = [];
  const walk = d => readdirSync(new URL(d, root), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(d + e.name + '/') : e.name.endsWith('.js') ? [d + e.name] : []);
  for (const f of walk('')) {
    const src = readFileSync(new URL(f, root), 'utf8'); if (!/CanvasTexture/.test(src)) continue;
    src.split('\n').forEach((l, i) => { if (/getContext\(\s*['"`]2d['"`]\s*\)/.test(l) && !/not a texture/.test(l)) bad.push(`src/kit/${f}:${i + 1}`); });
  }
  assert.deepEqual(bad, [], "a kit's canvas for a texture is painted in memory: getContext('2d', { willReadFrequently: true }) (or the line says it is not a texture)");
  console.log('kit pictures for 3D painted in memory, not on the chip ok');
}
