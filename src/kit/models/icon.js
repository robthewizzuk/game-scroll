// gs.models.icon(thing): a small picture of a 3D thing for a game's menus (an inventory slot, a "did you mean" list, a
// shop): drawn once, three-quarter on, lit softly, on a clear background, into a canvas the game draws with drawImage.
// Drawn with the renderer the game's view uses: on WebGL the shared one (at once), on WebGPU the view's own into a
// picture read back a frame or two later (a second graphics context only for icons would build every material's
// shaders again: half a minute on a software chip). Kit use only: games reach it as gs.models.icon.
import { Scene, PerspectiveCamera, Box3, Vector3, Vector4, Color, HemisphereLight, DirectionalLight, RenderTarget, HalfFloatType, DataUtils } from 'three';
import { bakeRenderer, bakeEnv } from '../hd3d.js';
import { webgpu } from '../gpu.js';

const made = new WeakMap();   // thing -> Map(options key -> canvas)
const B = new Box3(), S = new Vector3(), M = new Vector3();

// the thing alone in a little studio, and a camera three-quarter on that fits it
function studio(thing, { turn, tilt, light }, env) {
  const copy = thing.clone(true);
  copy.position.set(0, 0, 0); copy.quaternion.identity(); copy.scale.setScalar(1);
  copy.traverse(o => { if (o.isMesh && o.userData.gsGlMat) o.material = o.userData.gsGlMat; });   // (its own materials, not twins a view is drawing)
  const scene = new Scene(); scene.add(copy); scene.environment = env || null;
  scene.add(new HemisphereLight('#ffffff', '#5a5f6a', 1.1 * light));
  const sun = new DirectionalLight('#ffffff', 2.4 * light); sun.position.set(-1, 2.2, 2.4); scene.add(sun);
  copy.updateMatrixWorld(true); B.setFromObject(copy, true);
  if (B.isEmpty()) return null;
  B.getCenter(M); const rad = Math.max(1e-3, B.getSize(S).length() / 2);
  const cam = new PerspectiveCamera(28, 1, rad * .05, rad * 20), d = rad / Math.sin(14 * Math.PI / 180) * 1.02;
  cam.position.set(M.x + Math.sin(turn) * Math.cos(tilt) * d, M.y + Math.sin(tilt) * d, M.z + Math.cos(turn) * Math.cos(tilt) * d); cam.lookAt(M);
  return { scene, cam };
}

// three's ACES filmic curve (as the views' tone) and the sRGB step, for a picture read back in linear light
const aces = x => { x *= .6; return Math.min(1, Math.max(0, (x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14))); };
const srgb = x => x <= .0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - .055;

/**
 * A picture of a thing: a canvas size × size (128), or null where nothing can be drawn (no 3D). On WebGPU it is drawn a
 * frame or two later (canvas.ready resolves then; it is clear until then); on WebGL at once. turn: how far round from
 * the front (radians, .6), tilt: how far from above (.35), background: a CSS colour (none: clear), light: brightness (1).
 * The same thing asked for again with the same options is the same canvas.
 */
export function icon(thing, { size = 128, turn = .6, tilt = .35, background = null, light = 1 } = {}) {
  const key = [size, turn, tilt, background, light].join('|'), have = made.get(thing)?.get(key); if (have) return have;
  if (typeof document === 'undefined') return null;
  const G = webgpu(), r = G ? G.r : bakeRenderer(); if (!r) return null;
  const set = studio(thing, { turn, tilt, light }, bakeEnv(G)); if (!set) return null;
  const out = document.createElement('canvas'); out.width = out.height = size;
  const c = out.getContext('2d'), px = size * 2;
  if (G) {
    // into a picture of its own in linear light, read back, toned and halved here
    // its shaders built in the background first (compileAsync), so the game's frames don't wait for them
    const rt = new RenderTarget(px, px, { type: HalfFloatType }), draw = () => {
      const was = r.getRenderTarget(), wc = r.getClearColor(new Color()), wa = r.getClearAlpha();
      try { r.setRenderTarget(rt); r.setClearColor(background ? new Color(background) : '#000000', background ? 1 : 0); r.clear(); r.render(set.scene, set.cam); }
      finally { r.setRenderTarget(was); r.setClearColor(wc, wa); }
    };
    const was = r.getRenderTarget(); r.setRenderTarget(rt);
    let built; try { built = r.compileAsync ? r.compileAsync(set.scene, set.cam) : Promise.resolve(); } finally { r.setRenderTarget(was); }
    // (WebGPU reads rows top first, as a canvas has them)
    out.ready = built.catch(() => {}).then(() => { draw(); return r.readRenderTargetPixelsAsync(rt, 0, 0, px, px); }).then(buf => {
      const img = c.createImageData(size, size), D = img.data, half = buf instanceof Uint16Array, f = half ? DataUtils.fromHalfFloat : v => v / 255;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        let R = 0, Gg = 0, Bb = 0, A = 0;
        for (let k = 0; k < 4; k++) { const sx = x * 2 + (k & 1), sy = y * 2 + (k >> 1), i = (sy * px + sx) * 4; R += f(buf[i]); Gg += f(buf[i + 1]); Bb += f(buf[i + 2]); A += f(buf[i + 3]); }
        const o = (y * size + x) * 4, a = Math.min(1, A / 4), un = a > 1e-4 ? 1 / a : 0;   // (three keeps colours multiplied by their cover)
        D[o] = 255 * srgb(aces(R / 4 * un)); D[o + 1] = 255 * srgb(aces(Gg / 4 * un)); D[o + 2] = 255 * srgb(aces(Bb / 4 * un)); D[o + 3] = 255 * a;
      }
      c.putImageData(img, 0, 0); rt.dispose(); return out;
    }).catch(() => { rt.dispose(); return out; });
  } else {
    // on the renderer's own canvas (its tone and colour as a view's), then halved into the icon
    const was = { rt: r.getRenderTarget(), w: r.domElement.width, h: r.domElement.height, col: r.getClearColor(new Color()), a: r.getClearAlpha(), vp: r.getViewport(new Vector4()) };
    try {
      r.setRenderTarget(null); r.setSize(px, px, false); r.setViewport(0, 0, px, px);
      r.setClearColor(background ? new Color(background) : '#000000', background ? 1 : 0); r.clear();
      r.render(set.scene, set.cam);
      c.imageSmoothingQuality = 'high'; c.drawImage(r.domElement, 0, 0, px, px, 0, 0, size, size);
    } finally { r.setSize(was.w, was.h, false); r.setViewport(was.vp); r.setClearColor(was.col, was.a); r.setRenderTarget(was.rt); }
    out.ready = Promise.resolve(out);
  }
  if (!made.has(thing)) made.set(thing, new Map());
  made.get(thing).set(key, out);
  return out;
}
