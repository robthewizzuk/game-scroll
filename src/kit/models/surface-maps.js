// Surface grain painted in code (gs.models.surface): the fine bumps and roughness that make a plain material read as a
// real one close up. Limewash plaster for walls, a woven weave for rugs and cushions, brushed metal, a potter's
// wheel's rings on glazed ceramic. Each is painted once on a small canvas (seeded, so it is the same every time) and
// shared; lay them on a material of your own:
//
//   const wall = new THREE.MeshStandardMaterial({ color: '#efe9df', ...gs.models.surface('plaster') });
//   const rug = gs.hd.pbr('#c9b9a6', { rough: .95 }); Object.assign(rug, gs.models.surface('weave', { repeat: [10, 10] }));
//
// (gs.models.material's recipes are whole materials, colour and all; these are only the grain, for your own colours.)
import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');   // (painted in memory: getContext below)
  c.width = w; c.height = h;
  return c;
}

// a seeded random, so the grain is the same every time
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function asTex(canvas, repeat = [1, 1], srgb = false) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = 8;
  if (srgb && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const cache = new Map();

/** Soft limewash plaster: broad trowel clouds and a fine mineral grain (bump and roughness). */
export function plasterMaps(repeat = [5, 3]) {
  const key = 'plaster:' + repeat.join(',');
  if (cache.has(key)) return cache.get(key);
  const S = 256, rng = mulberry32(101);
  const bump = makeCanvas(S, S), rough = makeCanvas(S, S);
  const bc = bump.getContext('2d', { willReadFrequently: true }), rc = rough.getContext('2d', { willReadFrequently: true });
  bc.fillStyle = '#808080'; bc.fillRect(0, 0, S, S);
  rc.fillStyle = '#dcdcdc'; rc.fillRect(0, 0, S, S);
  // Broad soft trowel clouds
  for (let i = 0; i < 65; i++) {
    const x = rng() * S, y = rng() * S, r = 24 + rng() * 54;
    const g = bc.createRadialGradient(x, y, 2, x, y, r);
    const v = Math.round(114 + rng() * 28);
    g.addColorStop(0, `rgba(${v},${v},${v},.18)`);
    g.addColorStop(1, 'rgba(128,128,128,0)');
    bc.fillStyle = g; bc.beginPath(); bc.arc(x, y, r, 0, Math.PI * 2); bc.fill();
    const rv = Math.round(205 + rng() * 38);
    const rg = rc.createRadialGradient(x, y, 2, x, y, r);
    rg.addColorStop(0, `rgba(${rv},${rv},${rv},.22)`);
    rg.addColorStop(1, 'rgba(220,220,220,0)');
    rc.fillStyle = rg; rc.beginPath(); rc.arc(x, y, r, 0, Math.PI * 2); rc.fill();
  }
  // Fine mineral grain
  const img = bc.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - .5) * 18;
    d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, d[i] + n));
  }
  bc.putImageData(img, 0, 0);
  const out = { bumpMap: asTex(bump, repeat), roughnessMap: asTex(rough, repeat) };
  cache.set(key, out);
  return out;
}

/** A woven weave of wool or linen, in a basket pattern (bump and roughness). */
export function weaveMaps(repeat = [10, 10]) {
  const key = 'weave:' + repeat.join(',');
  if (cache.has(key)) return cache.get(key);
  const S = 128, rng = mulberry32(202);
  const bump = makeCanvas(S, S), rough = makeCanvas(S, S);
  const bc = bump.getContext('2d', { willReadFrequently: true }), rc = rough.getContext('2d', { willReadFrequently: true });
  bc.fillStyle = '#686868'; bc.fillRect(0, 0, S, S);
  rc.fillStyle = '#ececec'; rc.fillRect(0, 0, S, S);
  const step = 8;
  for (let y = 0; y < S; y += step) {
    for (let x = 0; x < S; x += step) {
      const horiz = ((x / step) + (y / step)) % 2 === 0;
      const v = Math.round(145 + rng() * 45);
      bc.fillStyle = `rgb(${v},${v},${v})`;
      if (horiz) bc.fillRect(x + 1, y + 2, step - 2, step - 4);
      else bc.fillRect(x + 2, y + 1, step - 4, step - 2);
      const rv = Math.round(220 + rng() * 30);
      rc.fillStyle = `rgb(${rv},${rv},${rv})`;
      rc.fillRect(x, y, step, step);
    }
  }
  const out = { bumpMap: asTex(bump, repeat), roughnessMap: asTex(rough, repeat) };
  cache.set(key, out);
  return out;
}

/** Brushed metal: fine lines along one way (bump and roughness; the roughness is low, as polished metal's is). */
export function brushedMaps(repeat = [2, 4]) {
  const key = 'brushed:' + repeat.join(',');
  if (cache.has(key)) return cache.get(key);
  const S = 128, rng = mulberry32(303);
  const bump = makeCanvas(S, S), rough = makeCanvas(S, S);
  const bc = bump.getContext('2d', { willReadFrequently: true }), rc = rough.getContext('2d', { willReadFrequently: true });
  bc.fillStyle = '#808080'; bc.fillRect(0, 0, S, S);
  rc.fillStyle = '#424242'; rc.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y++) {
    const v = Math.round(115 + rng() * 26);
    bc.fillStyle = `rgb(${v},${v},${v})`; bc.fillRect(0, y, S, 1);
    const rv = Math.round(48 + rng() * 34);
    rc.fillStyle = `rgb(${rv},${rv},${rv})`; rc.fillRect(0, y, S, 1);
  }
  const out = { bumpMap: asTex(bump, repeat), roughnessMap: asTex(rough, repeat) };
  cache.set(key, out);
  return out;
}

/** A potter's wheel's soft rings on glazed ceramic (bump only: the glaze's shine is the material's own). */
export function ceramicMaps(repeat = [1, 3]) {
  const key = 'ceramic:' + repeat.join(',');
  if (cache.has(key)) return cache.get(key);
  const S = 128, rng = mulberry32(404);
  const bump = makeCanvas(S, S), bc = bump.getContext('2d', { willReadFrequently: true });
  for (let y = 0; y < S; y++) {
    const wave = Math.sin(y * .7) * 14 + (rng() - .5) * 10;
    const v = Math.round(128 + wave);
    bc.fillStyle = `rgb(${v},${v},${v})`; bc.fillRect(0, y, S, 1);
  }
  const out = { bumpMap: asTex(bump, repeat) };
  cache.set(key, out);
  return out;
}

const MAKERS = { plaster: plasterMaps, weave: weaveMaps, brushed: brushedMaps, ceramic: ceramicMaps };
/** The surfaces by name. */
export const SURFACES = Object.keys(MAKERS);
/**
 * A surface's maps by name ('plaster', 'weave', 'brushed', 'ceramic'): { bumpMap, roughnessMap? }, to spread onto a
 * material (Object.assign(mat, surface('plaster'))). repeat: [x, y] times across the material's uvs. Shared: don't
 * dispose them.
 */
export function surface(name, { repeat } = {}) {
  const f = MAKERS[name]; if (!f) throw new Error(`gs.models.surface: no surface "${name}" (${SURFACES.join(', ')})`);
  return repeat ? f(repeat) : f();
}
