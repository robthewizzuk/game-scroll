// Bloom and lens flare of a Next Gen view: the numbers and the maths the two renderers share, so they cannot drift
// apart (hd3d.js BRIGHT, FinalPass and FINAL_EFFECTS 'flare' on WebGL; hd3d-gpu.js bloomChain and GpuChain on
// WebGPU). Kit use only.
//
// Bloom is the light a lens scatters round what is far brighter than the rest of the picture: a lamp, a neon tube,
// a glint on wet ground. Three rules keep it to that (docs/look-rules.md: "bloom is for lights and glints, not for
// white walls"):
//
// - Only what is OVER the threshold blooms, with a soft knee under it. A white wall in the sun is just over it and
//   gives a faint sheen; a lamp ten times brighter gives nearly all of itself. (Until November 2026 anything over
//   the threshold bloomed with its FULL colour, so a sunlit white van glowed like a lamp.)
// - A colour is as bright as its strongest channel, not as the eye weighs it, so a deep blue or red lamp blooms
//   like a white one of the same strength (weighed as the eye does, a blue one never reached the threshold).
// - Each wider, softer level of the chain adds `fall` of the one before it: 1, 1/2, 1/4, 1/8, 1/16. That is how a
//   camera lens spreads light (it falls off faster than the square of the distance), and the levels together hold
//   under twice the light that went in. (They used to be added whole: a bright thing bigger than the widest blur
//   got five times its own light back on top of itself, which washed a tunnel's lit wall out to white.)
//
// The lens flare (v.flare) draws ghosts of what blooms, mirrored through the middle of the picture. A ghost is a
// faint, soft thing on a real lens, so here too: ghosts are read from the bloom's softer level (a blob, not a sharp
// copy of the lamp), nothing wraps round from past the picture's edge, and all the ghosts together add at most
// `flareMax` of white to a pixel however bright the lamp. (Read sharp, with no limit, a lamp near the middle of the
// view drew a row of three white copies of itself across the floor.)
import { vec2, vec3, float, dot, max, clamp, smoothstep, pow, distance } from 'three/tsl';

export const BLOOM = {
  /** The brightness (a colour's strongest channel, before exposure) over which light blooms. */
  thr: 1,
  /** The soft knee: bloom fades in from thr - knee and is plain "what is over" from thr + knee. */
  knee: .25,
  /** What each wider level adds of the one before it. */
  fall: .5,
  /** The most the flare's ghosts add to a pixel together (in the picture's light before tone mapping; white is about 1). */
  flareMax: .1,
  /** How far from the picture's edge (a part of its size) a ghost fades out, so none pops in or wraps round. */
  flareEdge: .08,
};
const f = n => (Number.isInteger(n) ? n + '.' : String(n));

/** GLSL: float bloomOver(vec3 c), the share of a colour that blooms (0..1). */
// v.film's anamorphic streaks: how many reads a side when the streak is smeared sideways, once, at an eighth of the screen
// (hd3d.js STREAK, hd3d-gpu.js bloomChain streak). Read straight in the final pass at six wide steps, a bright thin thing
// (Gravity Grip's light rings, 2026-11-23) came out as six copies of itself either side: rings before and after the real one.
// Sixteen keep the steps under two of that picture's pixels for a streak a quarter of the screen long.
export const STREAK_TAPS = 16;
export const BLOOM_OVER_GLSL = `float bloomOver(vec3 c){ float b = max(c.r, max(c.g, c.b)), k = clamp(b - ${f(BLOOM.thr - BLOOM.knee)}, 0., ${f(2 * BLOOM.knee)});
    return max(k * k * ${f(1 / (4 * BLOOM.knee))}, b - ${f(BLOOM.thr)}) / max(b, 1e-4); }`;
/** TSL: the same for a vec3 node. */
export const bloomOver = c => {
  const b = max(c.r, max(c.g, c.b)), k = clamp(b.sub(BLOOM.thr - BLOOM.knee), 0, 2 * BLOOM.knee);
  return max(k.mul(k).mul(1 / (4 * BLOOM.knee)), b.sub(BLOOM.thr)).div(max(b, 1e-4));
};

/**
 * GLSL: the body of FINAL_EFFECTS 'flare' (under #ifdef FLARE). Reads tBloom (the bloom), tBloom1 (its softer level),
 * tDirt, bloom, flareTh, flareSp, flareFade, flareK, dirtK, flareTint, aspect and vUv; adds to col.
 */
export const FLARE_GLSL = `  #ifdef FLARE
    { vec2 fv = 1. - vUv, gv = (vec2(.5) - fv) * flareSp; vec3 fl = vec3(0.);
      for (int i = 0; i < 4; i++) { vec2 q = fv + gv * float(i), e = smoothstep(0., ${f(BLOOM.flareEdge)}, q) * smoothstep(0., ${f(BLOOM.flareEdge)}, 1. - q);
        fl += max(texture2D(tBloom1, q).rgb * bloom - flareTh, 0.) * flareTint * pow(max(1. - distance(q, vec2(.5)), 0.), flareFade) * e.x * e.y; }
      // (faint however bright the lamp: the ghosts together never add more than flareMax)
      fl *= flareK; fl /= 1. + dot(fl, vec3(.2126, .7152, .0722)) * ${f(1 / BLOOM.flareMax)};
      vec2 du = (vUv - .5) * vec2(min(aspect, 1.), min(1. / aspect, 1.)) + .5;
      col += fl + texture2D(tDirt, du).rgb * (texture2D(tBloom, vUv).rgb * bloom + fl) * dirtK; }
  #endif
`;
/**
 * TSL: the ghosts (a vec3 node, already times the flare's strength and limited). soft: the bloom's softer level
 * (a texture node), k: the bloom's strength (a node), uv: the picture's 0..1, F: { th, sp, fade, k, tint } uniforms.
 */
export const flareGhosts = (soft, k, uv, F) => {
  const fv = vec2(1).sub(uv), gv = vec2(.5).sub(fv).mul(F.sp); let fl = vec3(0);
  for (let i = 0; i < 4; i++) {
    const q = fv.add(gv.mul(i)), e = smoothstep(0, BLOOM.flareEdge, q).mul(smoothstep(0, BLOOM.flareEdge, vec2(1).sub(q)));
    fl = fl.add(max(soft.sample(q).rgb.mul(k).sub(F.th), 0).mul(F.tint).mul(pow(max(float(1).sub(distance(q, vec2(.5))), 0), F.fade)).mul(e.x).mul(e.y));
  }
  fl = fl.mul(F.k);
  return fl.div(dot(fl, vec3(.2126, .7152, .0722)).mul(1 / BLOOM.flareMax).add(1));
};
