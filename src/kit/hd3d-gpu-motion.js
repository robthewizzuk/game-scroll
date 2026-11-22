// The scene pass's motion pictures on WebGPU, and two things made from finished frames (hd3d-gpu.js uses all three):
//
//   motionMRT()             the scene's pass also writes each pixel's motion (velocity) and a mask of what is
//                           see-through (reactive): GSSR (SGSR 2) follows a pixel back along its motion and takes
//                           see-through things from the new frame, and motion blur, the passes spread over frames
//                           and ray traced reflections read the same motion
//   sharpAt(), sharpStill() a picture read sharp between its pixels (GSSR's read of its last frame)
//   StillCheck              counts the pixels that changed since the last frame, so a scene where nothing moves
//                           is shown again instead of drawn again (hd3d.js stillSkip)
//
// (These were part of frame generation, GSFG, which made frames between drawn ones. It was taken out on 2026-11-22:
// on a phone a made frame took the chip two thirds of a drawn one's time, and each 3D game now runs at a locked 60 or
// 30 frames a second, every one of them drawn: src/kit/speed.js.)
// Kit use only.
import { StorageBufferAttribute, DataTexture, Vector2, Node, BlendMode, MaterialBlending, NormalBlending, NoBlending } from 'three/webgpu';
import { Fn, instanceIndex, uint, int, vec2, vec4, ivec2, uniform, storage, atomicStore, texture, If, clamp, abs, max, dot, mrt, output, velocity, diffuseColor } from 'three/tsl';
import { halfFn } from './half.js';
import { whole, addUp, subgroupsWanted } from './subgroups.js';

const LUMA = vec4(.299, .587, .114, 0);

/** True for a material drawn see-through or with added light (glass, water, smoke, sparks, glows). */
export const seeThrough = m => !!m && (m.transparent === true || (m.blending !== NormalBlending && m.blending !== NoBlending));
// Picks one of two outputs by the material being drawn (worked out once per material, when it compiles).
// (whole: a see-through thing marked userData.reactive, whose pixels are taken from the new frame wherever it covers at all)
class ByMaterial extends Node {
  constructor(solid, see, whole = null) { super('vec4'); this.solid = solid; this.see = see; this.whole = whole; }
  setup(builder) { const m = builder.material; return !seeThrough(m) ? this.solid : this.whole && m.userData?.reactive ? this.whole : this.see; }
}
const BLEND = new BlendMode(MaterialBlending);

/**
 * The scene pass's outputs with motion: the picture, motion (velocity) and the see-through mask (reactive). Solid
 * things write their motion; see-through things write motion with no weight (alpha 0), so with their own blending the
 * motion under them stays, and they add their coverage to the mask (x). A see-through material with userData.reactive
 * (rain streaks, steam: faint things that move a long way between frames) marks its pixels whole however faint it is,
 * so the upscaler (SGSR 2) takes them from the new frame and doesn't average them away into the frames before. Extra
 * outputs can be passed in.
 */
export function motionMRT(extra = {}) {
  const a = clamp(diffuseColor.a, 0, 1);
  const m = mrt({
    output,
    velocity: new ByMaterial(vec4(velocity, 0, 1), vec4(0)),
    reactive: new ByMaterial(vec4(0, 0, 0, 1), vec4(1, 0, 0, a), vec4(1, 0, 0, clamp(a.mul(50), 0, 1))),
    ...extra,
  });
  return m.setBlendMode('velocity', BLEND).setBlendMode('reactive', BLEND);
}

/**
 * A picture read sharp between its pixels: a Catmull-Rom curve through the 4 x 4 pixels round uv, in five
 * linear samples (the corners left out), on the picture's own pixels (its size, read from it). A plain
 * linear sample softens whatever it moves by a fraction of a pixel; this keeps it as sharp as it was drawn,
 * and on a pixel's centre gives that pixel back exactly. Never below 0. half: the curve's weights and the
 * sum in half precision where the chip has it (half.js; the places it reads stay full: they are on the
 * picture's pixels), as SGSR 2 wants.
 */
const SHARP_BODY = `  let ts = vec2<f32>(textureDimensions(T, 0)); let P = uv * ts; let c = floor(P - 0.5) + 0.5;
  let f = hf2(P - c); let f2 = f * f; let f3 = f2 * f;
  let w0 = f3 * hf(-0.5) + f2 - f * hf(0.5); let w1 = f3 * hf(1.5) - f2 * hf(2.5) + hf(1.0);
  let w2 = f3 * hf(-1.5) + f2 * hf(2.0) + f * hf(0.5); let w3 = f3 * hf(0.5) - f2 * hf(0.5);
  let w12 = w1 + w2; let t12 = (c + vec2<f32>(w2 / w12)) / ts; let t0 = (c - 1.0) / ts; let t3 = (c + 2.0) / ts;
  let a = w12.x * w0.y; let b = w0.x * w12.y; let m = w12.x * w12.y; let d = w3.x * w12.y; let e = w12.x * w3.y;
  let sum = hf4(textureSampleLevel(T, S, vec2<f32>(t12.x, t0.y), 0.0)) * a + hf4(textureSampleLevel(T, S, vec2<f32>(t0.x, t12.y), 0.0)) * b
    + hf4(textureSampleLevel(T, S, t12, 0.0)) * m + hf4(textureSampleLevel(T, S, vec2<f32>(t3.x, t12.y), 0.0)) * d + hf4(textureSampleLevel(T, S, vec2<f32>(t12.x, t3.y), 0.0)) * e;
  return max(vec4<f32>(sum / (a + b + m + d + e)), vec4<f32>(0.0));
`;
const SHARP = halfFn('gsSharpAt', `(T: texture_2d<f32>, S: sampler, uv: vec2<f32>) -> vec4<f32> {
${SHARP_BODY}}`);
// The same, with a quick way for a pixel that hasn't moved (still: 1): uv is then on a pixel's centre, where the curve gives
// that pixel back exactly, so it is read once instead of five times. A real branch: where a whole patch of the screen
// is still (a still camera), the chip skips the five reads there.
const SHARP_STILL = halfFn('gsSharpStill', `(T: texture_2d<f32>, S: sampler, uv: vec2<f32>, still: f32) -> vec4<f32> {
  if (still > 0.5) { let d = textureDimensions(T, 0); return max(textureLoad(T, min(vec2<u32>(uv * vec2<f32>(d)), d - vec2<u32>(1u)), 0), vec4<f32>(0.0)); }
${SHARP_BODY}}`);
export const sharpAt = (T, uv, half = false) => SHARP({ T, S: T, uv }, half);
/** sharpAt, read once where still is 1 (a pixel that hasn't moved: uv on its centre). */
export const sharpStill = (T, uv, still, half = false) => SHARP_STILL({ T, S: T, uv, still }, half);

const BLANK = (() => { const t = new DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; })();

/**
 * Still-picture check (src/kit/hd3d-gpu.js): compares a sixteenth of the finished frame's pixels with the
 * last frame's and counts the ones that changed visibly, so the app can stop redrawing a scene where
 * nothing moves. check(color, w, h) queues it; changed() is the count from a frame or two ago (a read back
 * that never waits), or -1 while none has come back.
 */
export class StillCheck {
  constructor(r) { this.r = r; this.key = ''; this.count = -1; this.busy = false; this.seen = 0; }
  build(w, h) {
    const sw = Math.max(1, w >> 2), sh = Math.max(1, h >> 2), sg = subgroupsWanted(this.r), key = `${sw}x${sh}${sg ? ' sg' : ''}`;
    if (key === this.key) return;
    this.dispose(); this.key = key; this.n = sw * sh; this.fresh = true;
    this.lumA = new StorageBufferAttribute(new Float32Array(this.n), 1);
    this.cntA = new StorageBufferAttribute(new Uint32Array(1), 1);
    const lum = storage(this.lumA, 'float', this.n), cnt = storage(this.cntA, 'uint', 1).toAtomic();
    const col = this.colN = texture(BLANK), sz = this.sz = uniform(new Vector2(1, 1)), SW = max(int(sz.x).shiftRight(2), int(1));   // (the size as a uniform: a number written into the shader would have it built again for every size)
    this.cZero = Fn(() => { atomicStore(cnt.element(0), uint(0)); })().compute(1, [1]);
    this.cCmp = Fn(() => {
      whole(sg);   // (the count adds up a subgroup at a time where the chip can: subgroups.js)
      const i = int(instanceIndex), changed = uint(0).toVar();
      If(i.lessThan(int(this.n)), () => {
        const q = vec2(ivec2(i.mod(SW), i.div(SW))).mul(4).add(2).div(sz);
        const l = dot(col.sample(q).level(0), LUMA), was = lum.element(i);
        If(abs(l.sub(was)).greaterThan(2 / 255), () => { changed.assign(uint(1)); });
        lum.element(i).assign(l);
      });
      addUp(cnt.element(0), changed, sg);
    })().compute(this.n, [64]);
  }
  check(color, w, h) {
    this.build(w, h); this.colN.value = color; this.sz.value.set(w, h);
    this.r.compute([this.cZero, this.cCmp]);
    if (this.fresh) { this.fresh = false; return; }   // the first compare is against nothing
    if (this.busy) return;
    this.busy = true; const key = this.key;
    this.r.getArrayBufferAsync(this.cntA).then(b => { if (key === this.key) { this.count = new Uint32Array(b)[0]; this.seen++; } }).catch(() => {}).finally(() => { this.busy = false; });
  }
  /** Changed pixels (a sixteenth sampled) in a recent frame, or -1 if not known yet. */
  changed() { return this.count; }
  reset() { this.count = -1; this.fresh = true; }
  dispose() { for (const k of ['cZero', 'cCmp']) { this[k]?.dispose?.(); this[k] = null; } this.lumA = this.cntA = null; this.key = ''; }
}
