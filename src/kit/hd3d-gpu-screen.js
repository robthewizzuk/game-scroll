// A single diffuse bounce from visible surfaces. Everything is in linear
// scene light. Gather at a fraction of the *drawn* resolution, before any
// phone upscaling. The gather and its scratch target use portable RGBA16F,
// even without rg11b10ufloat-renderable. No ray scene, additional geometry pass,
// history of the full colour buffer or texture readback.
import { Node, QuadMesh, NodeMaterial, RendererUtils, RenderTarget, HalfFloatType, NearestFilter, LinearFilter, Vector2, Matrix4 } from 'three/webgpu';
import { Fn, NodeUpdateType, uniform, uv, vec2, vec3, vec4, ivec2, int, float, floor, fract, abs, sin, cos, dot, max, min, clamp, select, Loop, If, Continue, getViewPosition, passTexture, texture, context } from 'three/tsl';
import { noDepth } from './depth-gpu.js';

const quad = new QuadMesh();
let state;
const target = (name, spread) => {
  const filter = spread ? LinearFilter : NearestFilter;
  const rt = new RenderTarget(1, 1, {
    type: HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: filter, magFilter: filter,
  });
  rt.texture.name = name;
  rt.gsPart = 'bounce light'; rt.gsStep = name;
  return rt;
};

// Designed together with the 5×5 filter in SpreadNode. See
// scripts/ssgi-pattern.mjs for the calculation and camera-cut tests
// in scripts/detail-test/ssgi.html for the final selection.
export const screenPattern = {
  taps: 5, turns: 2, cutTaps: 10, cutTurns: 3,
  phase: [.60151238, .92372901], radius: [.19857662, .83187066], time: [.08169199, .62165068],
};
// A phone drawing a taller internal picture should not have to take four
// times the samples. The effect governor can still halve each dimension.
const tapCount = spread => spread ? screenPattern.taps : 32;
export function screenBudget(width, height, scale = 1, spread = true) {
  const k = Number.isFinite(scale) ? Math.max(.5, Math.min(1, scale)) : 1;
  const ratio = Math.min(.25, 256 / Math.max(1, width, height)) * k;
  const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
  // SpreadNode owns the two extra targets for the result and its history.
  // The scene's diffuse attachment, when needed, is separate from these.
  const taps = tapCount(spread);
  return { w, h, taps, samples: w * h * taps, bytes: w * h * (spread ? 32 : 16) };
}

// Normals come from the same picture used for AO. A zero normal marks a
// transparent or unlit pixel. A normalised zero would be an invalid vector.
const safeUnit = v => v.div(max(dot(v, v), 1e-8).sqrt());
const texel = (q, U) => floor(q.div(U.pixel)).add(.5).mul(U.pixel);
// Steep surfaces can change distance quickly even between adjacent
// texels. Give those a wider depth range, still rejecting other normals.
const nearPlane = (a, b, n, m) => {
  const dz = a.sub(b).div(a.mul(float(.18).sub(abs(n.z).mul(.14))).add(.018));
  const agree = m ? clamp(dot(n, m).mul(4).sub(3), 0, 1) : float(1);
  return agree.div(dz.mul(dz).add(1));
};

export class ScreenBounce extends Node {
  static get type() { return 'ScreenBounce'; }
  get isScreenBounce() { return true; }
  constructor(colour, depth, normals, cam, spread, diffuse) {
    super('vec4');
    this.updateBeforeType = NodeUpdateType.FRAME;
    Object.assign(this, { colour, depth, normals, cam, spread, diffuse, scale: 1, radius: 6 });
    this.light = target('Screen bounce', spread);
    this.scratch = target(spread ? 'Screen bounce reference' : 'Screen bounce filter', spread);
    this.out = passTexture(this, this.light.texture);
    this.U = {
      count: uniform(0, 'int'), ring: uniform(new Vector2()), advance: uniform(0),
      grid: uniform(new Vector2(1, 1)), invProj: uniform(new Matrix4()), turn: uniform(new Vector2()),
      pixel: uniform(new Vector2(1, 1)), radius: uniform(6), focal: uniform(1),
    };
    this.materials = [];
  }
  updateBefore({ renderer }) {
    const img = this.depth.value?.image;
    if (!img?.width || !img.height) return;
    const { width, height } = img;
    if (width !== this.drawWidth || height !== this.drawHeight || this.applied !== this.scale) {
      this.drawWidth = width; this.drawHeight = height; this.applied = this.scale;
      this.info = screenBudget(width, height, this.scale, this.spread);
      this.info.packed = !!this.packed;
      this.info.albedoBytes = this.packed ? 0 : width * height * 4;
      const { w, h } = this.info;
      this.light.setSize(w, h);
      this.scratch.setSize(w, h);
      this.U.grid.value.set(w, h);
      this.U.pixel.value.set(1 / width, 1 / height);
    }
    this.U.focal.value = Math.max(.01, Math.abs(this.cam.projectionMatrix.elements[5]) * .5 * height);
    this.U.radius.value = this.radius;
    if (this.spread) {
      const f = this.spread.f;
      // Spend extra on the one frame where no history is usable. Changing
      // a loop uniform avoids compiling another shader on the second frame.
      const { taps, turns, cutTaps, cutTurns, time } = screenPattern;
      const count = f === 0 ? cutTaps : taps;
      if (this.U.count.value !== count) {
        const advance = (f === 0 ? cutTurns : turns) / count;
        this.U.count.value = count;
        this.U.advance.value = advance;
        this.U.ring.value.set(Math.cos(2 * Math.PI * advance), Math.sin(2 * Math.PI * advance));
      }
      if (this.info.taps !== count)
        this.info = { ...this.info, taps: count, samples: this.info.w * this.info.h * count };
      this.U.turn.value.set(f * time[0] % 1, f * time[1] % 1);
    }
    this.U.invProj.value.copy(this.cam.projectionMatrixInverse);
    state = RendererUtils.resetRendererState(renderer, state);
    try {
      for (let i = 0; i < this.materials.length; i++) {
        renderer.setRenderTarget(i === 1 ? this.scratch : this.light);
        quad.material = this.materials[i];
        quad.name = quad.material.name;
        quad.render(renderer);
      }
    } finally { RendererUtils.restoreRendererState(renderer, state); }
  }
  setup(builder) {
    this.depth.build(builder);
    this.colour.build(builder);
    for (const m of this.materials) m.dispose();
    const shared = context(builder.getSharedContext());
    const material = (name, fragment) => {
      const m = new NodeMaterial();
      m.name = name; m.contextNode = shared; m.fragmentNode = fragment;
      return m;
    };
    this.materials = [
      material('Screen bounce', this.gather()),
    ];
    if (!this.spread) this.materials.push(
      material('Screen bounce horizontal', this.filter(texture(this.light.texture), vec2(1, 0))),
      material('Screen bounce vertical', this.filter(texture(this.scratch.texture), vec2(0, 1))),
    );
    return this.out;
  }

  // Stratify radius and turn around the point. A sample represents a
  // patch of the emitting surface. Correct its area for perspective and
  // foreshortening. Multiply by the two facing cosines and inverse square
  // distance. Deliberately bound the grazing case and tiny, very hot lights.
  gather() {
    const { U, depth, normals, colour, spread, diffuse } = this;
    const taps = tapCount(spread);
    return Fn(() => {
      // A half-texel boundary can blend the normals of two walls while
      // depth picks just one. Always gather on a real scene texel.
      const centre = x => texel(x, U);
      const q = centre(uv()).toConst(), d = depth.sample(q).r.toConst();
      const p = getViewPosition(q, d, U.invProj).toConst(), n = safeUnit(normals.sample(q).rgb).toConst();
      const z = max(.001, p.z.negate()).toConst();
      const valid = noDepth(d).not().and(dot(n, n).greaterThan(.5));
      const cell = floor(q.mul(U.grid)).toConst();
      // Plan all 25 cells in the filter together. Tie the start angle to
      // the radial offset. The spatial and temporal increments put most
      // of the resulting repetition where the filter rejects it.
      const jitter = (spread
        ? fract(dot(cell, vec2(...screenPattern.radius)).add(U.turn.y))
        : fract(dot(cell, vec2(.366, .211))).mul(.75).add(.125)).toConst();
      const phase = (spread
        ? fract(dot(cell, vec2(...screenPattern.phase)).add(U.turn.x).add(jitter.mul(U.advance)))
        : fract(fract(dot(cell, vec2(.06711056, .00583715))).mul(52.982))).toConst();
      const angle = phase.mul(Math.PI * 2).toConst();
      const dir = vec2(cos(angle), sin(angle)).toVar();
      // A ceiling is far more likely to see light from below. Shift the
      // direction circle towards the receiving normal, then renormalise.
      // Keep the whole circle reachable. The local change of angle is
      // (1 + dot(dir, bias)) / |dir + bias|². Weight each patch by this
      // factor so steering samples doesn't add light. Screen y points down.
      const bias = n.xy.mul(vec2(.68, -.68)).toConst();
      const co = spread ? U.ring.x : float(-.737368879), si = spread ? U.ring.y : float(.675490294);
      const samples = spread ? float(U.count) : float(taps);
      const span = min(U.focal.mul(U.radius).div(z), float(.85).div(min(U.pixel.x, U.pixel.y))).toConst();
      const sum = vec3(0).toVar(), total = float(0).toVar(), nearby = vec3(0).toVar();
      If(valid, () => { Loop(spread ? { start: int(0), end: U.count, type: 'int' } : taps, ({ i }) => {
        const r = float(i).add(jitter).div(samples).toConst();
        const t = r.mul(r.mul(.75).add(.25)).toConst();
        const v = dir.add(bias).toConst(), len2 = dot(v, v).toConst();
        const arc = dot(dir, v).div(len2).toConst();
        const s = centre(q.add(v.div(len2.sqrt()).mul(U.pixel).mul(span).mul(t))).toConst();
        dir.assign(vec2(dot(dir, vec2(co, si.negate())), dot(dir, vec2(si, co))));
        const inside = s.x.greaterThan(0).and(s.x.lessThan(1)).and(s.y.greaterThan(0)).and(s.y.lessThan(1));
        If(inside.not(), () => { Continue(); });
        const sd = depth.sample(s).r.toConst();
        const b = getViewPosition(s, sd, U.invProj).toConst();
        const delta = b.sub(p).toConst(), distance2 = dot(delta, delta).toConst();
        If(noDepth(sd).or(dot(n, delta).lessThanEqual(0)).or(distance2.greaterThanEqual(U.radius.mul(U.radius))), () => { Continue(); });
        const m = safeUnit(normals.sample(s).rgb).toConst();
        const l = delta.div(max(distance2, .0001).sqrt()).toConst();
        const cosines = max(0, dot(n, l).sub(.02)).mul(max(0, dot(m, l).negate())).toConst();
        If(cosines.lessThanEqual(0), () => { Continue(); });
        const facing = max(.22, dot(m, safeUnit(b).negate())).toConst();
        const width = b.z.negate().mul(span).div(U.focal).toConst();
        const area = t.mul(r.mul(1.5).add(.25)).mul(float(2).div(samples)).mul(width).mul(width).div(facing).toConst();
        const dist = distance2.div(U.radius.mul(U.radius)).toConst();
        const falloff = clamp(float(1).sub(dist.mul(dist)), 0, 1);
        // On a segment joining two visible points, a foreground silhouette
        // between them should block the transfer. In perspective, halfway
        // on screen is the harmonic mean of the two depths.
        const mid = q.add(s).mul(.5).toConst();
        const mz = getViewPosition(mid, depth.sample(mid).r, U.invProj).z.negate().toConst();
        const expected = z.mul(b.z).mul(-2).div(max(.001, z.sub(b.z)));
        If(mz.add(.035).lessThan(expected.mul(.98)), () => { Continue(); });
        // Limit a patch by its share of the sampling budget. Using the
        // same cap at 5 and 32 taps would lose light from narrow openings.
        const w = min(float(32 * .38).div(samples), area.mul(arc).mul(cosines).mul(falloff).div(max(.001, distance2))).toConst();
        const c = max(vec3(0), colour.sample(s).rgb).toConst();
        const limited = c.div(max(1, max(c.r, max(c.g, c.b)).mul(.25)));
        sum.addAssign(limited.mul(w)); total.addAssign(w);
        nearby.addAssign(clamp(diffuse.sample(s).rgb, 0, 1).mul(w));
      }); });
      // Blend missing coverage towards black so one weak sample can't
      // stand in for a whole room. Approximate repeated diffuse exchange
      // with the nearby reflectance as a geometric series. Clamp the gain
      // to 1/.56 and never feed previous light back into this estimate.
      const energy = max(total.mul(.75).add(.25), total).toConst();
      // Repeated reflection from a coloured surface loses more energy
      // in its weak channels. Keep .54 of a neutral reflector and more
      // of the colour difference, which the spatial average dilutes.
      const grey = dot(nearby, vec3(.3, .6, .1)).toConst();
      const returned = max(vec3(0), nearby.mul(.9).sub(grey.mul(.36)));
      const result = sum.div(max(vec3(energy).mul(.56), vec3(energy).sub(returned)));
      if (spread) {
        // Share an estimate of incoming power and its coverage across
        // neighbours before dividing. Normalising each small batch first
        // overcounts empty samples in dark rooms with narrow openings.
        // Part of the return is common to all channels. Subtract that
        // share from the scalar weight, keeping the tint in the numerator.
        // grey <= total <= energy, so coverage is always positive.
        const coverage = energy.sub(grey.mul(.38)).toConst();
        return select(valid, vec4(result.mul(coverage), coverage), vec4(0));
      }
      return select(valid, vec4(result, min(z, 65000)), vec4(0));
    })();
  }

  // Two short separable filters are cheap at the gather size. Stay on the
  // same surface, avoiding both depth jumps and corners at similar depth.
  filter(src, axis) {
    const { U, normals } = this;
    return Fn(() => {
      const q = uv(), centre = src.sample(q).toConst(), n = normals.sample(texel(q, U)).rgb.toConst();
      const sum = centre.rgb.mul(3).toVar(), weight = float(3).toVar();
      for (const i of [-2, -1, 1, 2]) {
        const s = q.add(axis.mul(i).div(U.grid)).toConst();
        const v = src.sample(s).toConst();
        const w = nearPlane(centre.a, v.a, n, normals.sample(texel(s, U)).rgb).mul(3 - Math.abs(i));
        sum.addAssign(v.rgb.mul(w)); weight.addAssign(w);
      }
      return vec4(sum.div(weight), centre.a);
    })();
  }

  // A bilinear sample of the four neighbours, weighted by linear depth.
  // A thin foreground pixel with no match receives no light from behind.
  at(q, src = this.out) {
    const { U, depth, normals } = this;
    return Fn(() => {
      const d = depth.sample(q).r, z = getViewPosition(q, d, U.invProj).z.negate().toConst();
      const n = normals.sample(q).rgb;
      const p = q.mul(U.grid).sub(.5).toConst(), a = floor(p).toConst(), f = fract(p).toConst();
      const sum = vec3(0).toVar(), weight = float(0).toVar();
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const b = clamp(a.add(vec2(i, j)), vec2(0), U.grid.sub(1)).toConst();
        const s = src.load(ivec2(b)).toConst();
        const bil = (i ? f.x : f.x.oneMinus()).mul(j ? f.y : f.y.oneMinus());
        const w = nearPlane(z, s.a, n).mul(bil);
        sum.addAssign(s.rgb.mul(w)); weight.addAssign(w);
      }
      return select(noDepth(d).or(dot(n, n).lessThan(.5)), vec3(0), sum.div(max(.12, weight)));
    })();
  }
  dispose() {
    super.dispose();
    this.light.dispose(); this.scratch.dispose();
    for (const m of this.materials) m.dispose();
    if (this.materials.includes(quad.material)) quad.material = null;
    this.materials = [];
  }
}
