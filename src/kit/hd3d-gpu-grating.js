// Scratch glints on WebGPU (hd3d.js pbr's `grating`, the look 'grating'): the rainbow a scratched or brushed surface
// throws back from a lamp, as a CD does. Grooves a micron or two apart are a diffraction grating: light off each groove
// meets light off the next a little out of step, and each colour comes back strongest at its own angle,
// d (sin(in) + sin(out)) = n lambda, so a point of light is drawn out across the grooves into a fan of spectra, one for
// each order n. It is worked out for each light in the material's own lighting, three's physical model with one more
// term (Stam's diffraction shader, as GPU Gems 1 chapter 8 has it): no rays, no pictures, a few dozen sums a light where
// a surface has the look. Kit use only (hd3d-gpu.js gpuLooks.grating).
//
// patterns: 'brushed' (straight grooves along the surface's u: brushed steel, a machined plate), 'radial' (round a
// centre in uv: a CD, a turned knob, a watch face; the grooves run round, the spectra stand out from the centre),
// 'scratched' (fine scratches every way, as wiping leaves on car paint and polished steel: each lights up where it lies
// across the light, so a lamp seen in it wears a ring of glints, and a soft rainbow halo far off where they are too fine to see).
// WebGL keeps the surface's own shine (pbr's aniso for brushed metal): the spectra are WebGPU's.
import { PhysicalLightingModel } from 'three/webgpu';
import { Fn, vec2, vec3, float, dot, cross, normalize, length, abs, max, clamp, exp, fract, floor, sin, cos, smoothstep, mix, fwidth, dFdx, dFdy,
  positionView, positionViewDirection, normalView, uv, specularColor, select, positionLocal, normalLocal } from 'three/tsl';
import { computer } from './speed.js';

// Zucconi's fit of the colours of the spectrum (two sets of three bumps, "Improving the Rainbow"), w in nanometres
const C1 = vec3(3.54585104, 2.93225262, 2.41593945), X1 = vec3(.69549072, .49228336, .27699880), Y1 = vec3(.02312639, .15225084, .52607955);
const C2 = vec3(3.90307140, 3.21182957, 3.96587128), X2 = vec3(.11748627, .86755042, .66077860), Y2 = vec3(.84897130, .88445281, .73949448);
const bump = v => clamp(float(1).sub(v.mul(v)), 0, 1);
export const spectrum = Fn(([w]) => {
  const x = clamp(w.sub(400).div(300), 0, 1);
  return max(bump(C1.mul(x.sub(X1))).sub(Y1).add(bump(C2.mul(x.sub(X2))).sub(Y2)), vec3(0)).mul(smoothstep(370, 400, w)).mul(smoothstep(720, 690, w));
}).setLayout({ name: 'gsSpectrum', type: 'vec3', inputs: [{ name: 'w', type: 'float' }] });

const hash = p => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
/**
 * The settings as numbers (pbr's grating option): pattern, spacing (nm between grooves), strength, spread (how far a groove
 * strays: the lobe's width), orders, scale (scratches a unit, 'scratched'), by: 'uv' (the mesh's uv) or 'position' (its own
 * position laid on flat by the way each face points: for a mesh with no real uv, as a car's body; scale is then a metre),
 * phones: false (only on computers and games handhelds: for a look on many things at once, as every car's paint).
 */
export function gratingSpec(g) {
  const o = g === true ? {} : typeof g === 'string' ? { pattern: g } : g;
  const pattern = ['brushed', 'radial', 'scratched'].includes(o.pattern) ? o.pattern : 'brushed';
  return { pattern, by: o.by === 'position' ? 'position' : 'uv', spacing: Math.max(300, o.spacing ?? (pattern === 'radial' ? 1600 : pattern === 'scratched' ? 1200 : 2400)), strength: Math.max(0, o.strength ?? 1), spread: Math.max(.02, o.spread ?? (pattern === 'scratched' ? .06 : .12)), orders: Math.max(1, Math.min(3, Math.round(o.orders ?? 3))), scale: o.scale ?? 160, phones: o.phones !== false };
}

/** The lighting model with the spectra added (S: gratingSpec). Built for each material that has the look, keyed by its settings. */
export class GratingModel extends PhysicalLightingModel {
  constructor(flags, S) { super(...flags); this.S = S; }
  start(builder) {
    // the grooves' way across the surface, in view space, before the lights' loop (derivatives are only sound out of it)
    const S = this.S, N = normalView, p = positionView, q0 = dFdx(p), q1 = dFdy(p), t = S.by === 'position' ? flat() : uv(), s0 = dFdx(t), s1 = dFdy(t);
    const q1p = cross(q1, N), q0p = cross(N, q0);
    const du = q1p.mul(s0.x).add(q0p.mul(s1.x)), dv = q1p.mul(s0.y).add(q0p.mul(s1.y));   // (which way u and v grow, on screen in view space)
    const nz = v => v.div(max(length(v), 1e-8));
    let across, on = float(1);
    if (S.pattern === 'brushed') across = nz(dv);   // (grooves along u: the grating runs across them, along v)
    else if (S.pattern === 'radial') {
      const c = t.sub(.5); across = nz(du.mul(c.x).add(dv.mul(c.y)));   // (grooves round the centre: across them is outwards)
      on = smoothstep(.06, .12, length(c));   // (none in the hole at the middle)
    } else {
      // scratches: in cells over the surface (by uv, scale a unit), two layers, each cell one scratch at its own angle,
      // a thin line through the cell; where they are finer than a pixel, the rest of the lobe as a soft halo (far below)
      const fu = nz(du), fv = nz(dv);
      let a = float(0), w = float(0), far = float(0);
      for (let k = 0; k < 2; k++) {
        const g = t.mul(S.scale * (k ? 1.7 : 1)).add(k * 13.7), c = floor(g), f = fract(g).sub(.5), h = hash(c.add(k * 31)), an = h.mul(Math.PI);
        const dir = vec2(cos(an), sin(an)), d = abs(dot(f.sub(vec2(hash(c.add(7.1)), hash(c.add(3.3))).sub(.5).mul(.6)), vec2(dir.y.negate(), dir.x)));
        const fw = max(fwidth(g.x), fwidth(g.y)), line = smoothstep(fw.mul(1.2).add(.015), .01, d).mul(step1(hash(c.add(17)), .7));
        // (the scratch's way across, in view space: at right angles to its line)
        const acr = fu.mul(dir.y.negate()).add(fv.mul(dir.x));
        a = k ? a : acr; w = w.add(line); if (!k) far = smoothstep(.25, .8, fw);
      }
      across = nz(a);
      on = clamp(w, 0, 1);
      this.far = far.toVar('gsGrFar');
    }
    this.across = across.toVar('gsGrA'); this.on = on.toVar('gsGrOn');
    super.start(builder);
  }
  direct(data, builder) {
    super.direct(data, builder);
    const { lightDirection: L, lightColor, reflectedLight } = data, S = this.S, N = normalView, V = positionViewDirection;
    const s = L.add(V);
    // (scratches finer than a pixel: of all the ways they lie, some lie right for this light, so a soft share of the lobe, across the light's way)
    let T = this.across, on = this.on;
    if (this.far) { const sp = s.sub(N.mul(dot(N, s))); T = normalize(mix(T, sp.div(max(length(sp), 1e-6)), this.far).add(1e-6)); on = mix(on, float(S.spread * .5), this.far); }
    const B = cross(N, T), u = abs(dot(T, s)), b = dot(B, s);
    // the light comes off in the plane across the grooves (b near 0), spread as far as the grooves stray
    const nl = dot(N, L), lobe = exp(b.mul(b).div(-(S.spread * S.spread))).mul(smoothstep(0, .15, nl)).mul(smoothstep(0, .15, dot(N, V)));
    let col = vec3(0);
    for (let n = 1; n <= S.orders; n++) col = col.add(spectrum(u.mul(S.spacing / n)).div(n));
    // (as bright as the shine it takes the place of: what the surface reflects, spread over the lobe's width across the
    // grooves and an order's stretch of angles along them, about a fifth, so a narrow lobe is a bright one)
    reflectedLight.directSpecular.addAssign(lightColor.mul(col).mul(lobe).mul(on).mul(clamp(nl, 0, 1)).mul(max(specularColor, vec3(.04))).mul(S.strength / (Math.sqrt(Math.PI) * S.spread * .2)));
  }
}
// a mesh's own position laid flat by the way its face points (the two axes across the biggest of its normal's)
const flat = () => { const n = normalLocal.abs(), p = positionLocal; return select(n.y.greaterThan(max(n.x, n.z)), p.xz, select(n.x.greaterThan(n.z), p.zy, p.xy)); };
const step1 = (h, k) => select(h.lessThan(k), float(1), float(0));

/** gpuLooks.grating: m a classic standard or physical material, spec its look's settings. */
export function gratingLook(m, spec) {
  const S = gratingSpec(spec);
  if (!S.phones && !computer()) return;   // (a phone keeps the material's own shine: a term a lamp on every car's whole body is a phone's frame time)
  m.setupLightingModel = function () { return new GratingModel([this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion], S); };
}
