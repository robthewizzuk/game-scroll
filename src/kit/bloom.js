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
import { vec2, vec3, float, dot, max, min, clamp, smoothstep, pow, distance } from 'three/tsl';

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

// Lens starbursts (v.star): the spikes a camera draws round a street lamp or a headlight at night. They are the lens's
// aperture diffracting light: far from a point of light, a lens images it as the Fraunhofer pattern of the aperture's
// shape (its Fourier transform), and each straight edge of the iris's blades throws a spike out at right angles to it.
// So the iris's blade count makes the star: an even number of blades, that many spikes (opposite edges are parallel and
// share their spikes); an odd number, twice as many (7 blades: 14 spikes). Along a spike the light falls off as one over
// the distance squared (a straight edge's diffraction) out of a bright core, and how far a spike reaches grows with the
// wavelength (a pattern's size goes with lambda / aperture), so the tips run red and the inner part blue-white.
// Worked out once from the shape, not by an FFT each frame: what is far brighter than what is round it (STAR.lift: lamps,
// headlights, glints, not a lit sign's face) is gathered at a quarter of the screen (starHot: four reads a pixel, each 2 x 2 pixels of the
// picture, so a lamp of a few pixels is never missed between them; not the bloom's own bright parts, which weigh a lone
// bright pixel down so it doesn't flicker as a square, and so held a headlight to a third of white), then read along each
// spike's line, each read weighed per colour by that pattern. Nothing is traced. Two passes at a sixteenth of the pixels.
export const STAR = {
  /** Reads a pixel at most, across all the spikes (lines x 2 sides x taps a side). */
  taps: 96,
  /** The spikes' core, as a part of their length: past it they fall as 1 / r (a lamp is a few times brighter than white
   *  in the picture, not the thousands of times a real one is to a camera, so a spike that fell as 1 / r^2 would be gone
   *  a few pixels out: this keeps it as long as a photo's). */
  core: .04,
  /** How bright a spike is at its root, as a part of the light it comes out of (each of a star's spikes). */
  peak: .35,
  /** The brightness (a colour's strongest channel, before exposure) under which nothing throws a star. */
  thr: 1.25,
  /** ...and how much brighter than what is round it (the bloom's wide level, a sixteenth of the screen) a point has to be:
   *  a lamp, a headlight or a glint is far brighter than the dark round it, the inside of a lit sign or a white wall is
   *  as bright as what is round it, so it throws none (all of what blooms smeared into spikes made a lit shop window a
   *  blur of streaks; a threshold alone could not tell them apart, as a night street's headlight is no brighter than its signs). */
  lift: 1.3,
  /** The most a quarter-screen pixel of light gives the spikes, so the sun or a welding spark is a big star, not a white screen. */
  max: 48,
  /** How far each colour's spikes reach against green's (550 nm against 620 nm red and 460 nm blue: the pattern scales with the wavelength). */
  chroma: [620 / 550, 1, 460 / 550],
};
/**
 * The spikes of an aperture of `blades` straight blades (3..12; 0 or 1: a round iris, taken as 6, the usual): lines
 * (each read both ways), their angles (radians, before the view's turn: at right angles to the blades' edges), and the
 * taps along a line (f: a part of the spike's length; w: [r, g, b], how much of the light a tap there throws, peak at the
 * root falling as 1 / r and fading out at the tip, red reaching furthest). The key names the shader it makes.
 */
export function starPlan(blades = 6) {
  const N = blades >= 3 ? Math.min(12, Math.round(blades)) : 6, L = N % 2 ? N : N / 2, T = Math.max(6, Math.min(16, Math.floor(STAR.taps / (2 * L))));
  const angles = Array.from({ length: L }, (_, k) => (k + .5) * 2 * Math.PI / N + Math.PI / 2);
  const f = [], w = [];
  for (let j = 1; j <= T; j++) {
    // (denser near the root, where the spike is brightest: f = (j / T)^1.4; each tap reads one point of the line, so its
    // weight is the spike's brightness there, not times the stretch it stands for: a lamp lights the tap that lands on it)
    const fj = Math.pow(j / T, 1.4);
    f.push(fj); w.push(STAR.chroma.map(s => { const x = fj / s; return STAR.peak * Math.exp(-2.5 * x * x) / (1 + fj / STAR.core); }));
  }
  return { N, L, T, angles, f, w, key: `${N}` };
}
const g = x => (Number.isInteger(x) ? x + '.' : x.toPrecision(6));
/** GLSL: the star pass (WebGL: hd3d.js FinalPass). tDiffuse: the bloom's bright parts; len (part of the height), turn (radians), aspect (w / h). */
export function starGlsl(P) {
  let s = `uniform sampler2D tDiffuse; uniform float len, turn, aspect; varying vec2 vUv;
  void main(){ vec3 c = vec3(0.); vec2 o;
`;
  for (const a of P.angles) {
    s += `    o = vec2(cos(turn + ${g(a)}) / aspect, sin(turn + ${g(a)})) * len;\n`;
    P.f.forEach((f, j) => { s += `    c += (texture2D(tDiffuse, vUv + o * ${g(f)}).rgb + texture2D(tDiffuse, vUv - o * ${g(f)}).rgb) * vec3(${P.w[j].map(g).join(', ')});\n`; });
  }
  return s + '    gl_FragColor = vec4(c, 1.); }';
}
/** TSL: the same, a vec3 node. src: the bright parts (a texture node), uv, len, turn, aspect: nodes. */
export const starNode = (P, src, uv, len, turn, aspect) => {
  let c = vec3(0);
  for (const a of P.angles) {
    const t = turn.add(a), o = vec2(t.cos().div(aspect), t.sin()).mul(len);
    P.f.forEach((f, j) => { c = c.add(src.sample(uv.add(o.mul(f))).rgb.add(src.sample(uv.sub(o.mul(f))).rgb).mul(vec3(...P.w[j]))); });
  }
  return c;
};
/** GLSL: the star's hot points (a quarter of the screen): tDiffuse the picture, tSur the bloom's wide level (what is round
 *  each point), px a quarter of one of this pass's pixels in uv. */
export const STAR_HOT_GLSL = `uniform sampler2D tDiffuse, tSur; uniform vec2 px; varying vec2 vUv; float th;
  vec3 hot(vec2 o){ vec3 c = texture2D(tDiffuse, vUv + o * px).rgb; float b = max(c.r, max(c.g, c.b)); return c * (max(b - th, 0.) / max(b, 1e-4)); }
  void main(){ vec3 s = texture2D(tSur, vUv).rgb; th = max(${f(STAR.thr)}, (max(s.r, max(s.g, s.b)) + ${f(BLOOM.thr)}) * ${f(STAR.lift)});
    vec3 c = (hot(vec2(-1., -1.)) + hot(vec2(1., -1.)) + hot(vec2(-1., 1.)) + hot(vec2(1., 1.))) * .25; float b = max(c.r, max(c.g, c.b));
    gl_FragColor = vec4(c * min(1., ${f(STAR.max)} / max(b, 1e-4)), 1.); }`;
/** TSL: the same, a vec3 node. src: the picture (a texture node), sur: the bloom's wide level (a texture node), px: a quarter
 *  of one of this pass's pixels (uv, a node), k: what the picture is multiplied by first. */
export const starHot = (src, sur, uv, px, k = 1) => {
  const sc = sur.sample(uv).rgb, th = max(float(STAR.thr), max(sc.r, max(sc.g, sc.b)).add(BLOOM.thr).mul(STAR.lift));
  const hot = o => { const c = src.sample(uv.add(o.mul(px))).rgb.mul(k), b = max(c.r, max(c.g, c.b)); return c.mul(max(b.sub(th), 0).div(max(b, 1e-4))); };
  const c = hot(vec2(-1, -1)).add(hot(vec2(1, -1))).add(hot(vec2(-1, 1))).add(hot(vec2(1, 1))).mul(.25), b = max(c.r, max(c.g, c.b));
  return c.mul(min(1, float(STAR.max).div(max(b, 1e-4))));
};
