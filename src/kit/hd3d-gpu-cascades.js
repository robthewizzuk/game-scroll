// Bounce light from screen-space radiance cascades (v.liveBounce = 'cascades', WebGPU, high and ultra, phones too): light
// that has hit the floor and the walls on screen lights what is round it, soft and with no noise, from no ray tracing and
// no history, so it costs the same every frame, holds still on a still picture and follows a moving sun or a lamp at once.
//
// How (Sannikov 2023, "Radiance Cascades", as Path of Exile 2 lights its scenes from the screen): probes stand on the
// surfaces on screen, in cascades. Cascade 0's probes are SPACING pixels apart and each looks D0 x D0 ways (an
// octahedral map of the whole sphere, in the camera's space) a short way out; each cascade up has probes twice as far
// apart that look four times as many ways four times further. A probe's ray is marched through the depth picture over
// its own stretch only, and what lies past that is taken from the cascade above (the four probes round it, those on
// another surface counting less): so far light is seen in many fine directions by few probes, near light in few
// directions by many. Merging goes from the top cascade down; a parent's four finer directions under a child's one are
// read in one filtered read. Then each cascade 0 probe adds up its light over the side its surface faces (irradiance),
// and each pixel takes the four probes round it, by how near their surface is to its own.
//   - what a ray meets gives the light that point gives off on screen (the lit picture, from a pyramid of smaller
//     copies of it: a cascade further out reads a smaller one, so far light is already averaged and does not shimmer);
//   - a ray that meets nothing, or leaves the screen, adds nothing: the sky's light is the scene's environment's, as before;
//   - a ray that meets the back of something (its normal facing away) is stopped and adds nothing.
// Everything is fixed: the directions, the steps, the probes. Nothing is random, so nothing needs averaging over frames.
// Measured against three's SSGI on the same room: scripts/detail-test.cjs --page cascades --webgpu.
//
// Kit use only (hd3d-gpu.js's chain makes it for v.liveBounce = 'cascades', hd3d.js decides when).
import { Node, QuadMesh, StorageTexture, NodeMaterial, RendererUtils, RenderTarget, HalfFloatType, NearestFilter, LinearFilter, Vector2, Matrix4 } from 'three/webgpu';
import { Fn, NodeUpdateType, instanceIndex, textureStore, uint, uniform, uv, vec2, vec3, vec4, ivec2, float, floor, abs, sign, normalize, dot, max, clamp, select, If, Loop, Break, getViewPosition, getScreenPosition, passTexture, texture, context } from 'three/tsl';
import { noDepth } from './depth-gpu.js';

/** The cascades (each cascade's probes twice as far apart, looking four times as many ways, four times further). */
export const CASCADES = 4;
/** Cascade 0: a probe's directions each way of its octahedral map (D0 x D0 over the whole sphere, about half facing out). */
export const D0 = 4;
/** Cascade 0: drawn pixels between probes (the default; v.liveBounce { spacing }). */
export const SPACING = 8;
// steps marched along each cascade's stretch of a ray (the further out, the longer the stretch: a few more)
const STEPS = [4, 6, 8, 8];
// each cascade's stretch of a ray, in cascade 0's stretch (L0): 0 to 1, 1 to 5, 5 to 21, 21 to 85
const FROM = i => (4 ** i - 1) / 3, TO = i => (4 ** (i + 1) - 1) / 3;
// how much a probe of the cascade above, or a cascade 0 probe round a pixel, counts less for standing at another distance (its
// distance's difference as a share of this one's, times this: weight 1 / (1 + (that)^2))
const PARENT_W = 4, PIXEL_W = 12;
// how much of the light the last frame bounced goes on bouncing (1: all of it, as light does; the room's own colours keep it in hand)
const AGAIN = 1;
// each smoothing pass's reach, as a share of the picture's height (an even count: the last one writes the picture read). In probes
// apart, at least 1: on the Fold's 860 pixels high at spacing 8, 1, 2, 3 and 6; at 320, 1, 1, 1 and 2 (in probes, the same
// wide smoothing took a red wall's tint off the white beside it)
const SMOOTH = [.01, .02, .03, .06];
const Q = new QuadMesh();
let RS;   // (three fills it in: undefined, not null, the first time)

/** The sizes a picture w x h makes (pure: tests): each cascade's probes [x, y], directions a side and atlas [w, h]; the colour pyramid's sizes. */
export function cascadeSizes(w, h, spacing = SPACING) {
  const s = Math.max(2, spacing | 0), px = Math.max(1, Math.ceil(w / s)), py = Math.max(1, Math.ceil(h / s)), out = [];
  for (let i = 0; i < CASCADES; i++) {
    const k = 2 ** i, d = D0 * k, p = [Math.max(1, Math.ceil(px / k)), Math.max(1, Math.ceil(py / k))];
    out.push({ probes: p, dirs: d, atlas: [p[0] * d, p[1] * d], spacing: s * k, from: FROM(i), to: TO(i), steps: STEPS[i] });
  }
  const pyr = []; for (let i = 0; i < CASCADES; i++) pyr.push([Math.max(1, Math.ceil(w / 2 ** (i + 1))), Math.max(1, Math.ceil(h / 2 ** (i + 1)))]);
  return { cascades: out, pyramid: pyr, probes: px * py, rays: out.reduce((a, c) => a + c.atlas[0] * c.atlas[1], 0) };
}

// the direction at an octahedral map's point e (-1..1 each way): the whole sphere, z towards the camera
const octDir = e => {
  const z = float(1).sub(abs(e.x)).sub(abs(e.y));
  const xy = select(z.lessThan(0), vec2(float(1).sub(abs(e.y)), float(1).sub(abs(e.x))).mul(sign(e)), e);
  return normalize(vec3(xy, z));
};

const colourTarget = name => {
  const t = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter });
  t.texture.name = name; t.gsPart = 'bounce light'; t.gsStep = name;   // (the frame lab's chip time by part)
  return t;
};

const probeTarget = (name, filter = NearestFilter) => {
  const t = new StorageTexture();
  t.type = HalfFloatType; t.generateMipmaps = false;
  t.minFilter = t.magFilter = filter;
  t.name = name;
  return t;
};

/**
 * Screen-space radiance cascades. colour: the lit picture (a texture node), depth: the scene's depth, normals: the
 * scene's normals (view space, a node with .sample), cam: the camera. at(q) is the bounce light reaching the pixel
 * at q (irradiance over pi: multiply by the surface's colour).
 */
export class CascadesNode extends Node {
  static get type() { return 'CascadesNode'; }
  get isCascades() { return true; }
  constructor(colour, depth, normals, cam, { spacing = SPACING, diffuse = null } = {}) {
    super('vec4');
    this.updateBeforeType = NodeUpdateType.FRAME;
    Object.assign(this, { colour, depth, normals, cam, diffuse, spacing: Math.max(2, spacing | 0) });
    this.pyr = Array.from({ length: CASCADES }, (_, i) => colourTarget('Cascades colour ' + i));
    this.atl = Array.from({ length: CASCADES }, (_, i) => probeTarget('Cascade ' + i, LinearFilter));
    this.irr = probeTarget('Cascades light'); this.irr2 = probeTarget('Cascades light smoothed');
    this.U = {
      screen: uniform(new Vector2(1, 1)), proj: uniform(new Matrix4()), invProj: uniform(new Matrix4()),
      // (cascade 0's probe spacing in the world a metre from the camera, and how far rays reach against it: v.liveBounce { reach })
      unit: uniform(.01), reach: uniform(1), sp: uniform(this.spacing), gaps: SMOOTH.map(() => uniform(1)),
      probes: this.atl.map(() => uniform(new Vector2(1, 1))), atlas: this.atl.map(() => uniform(new Vector2(1, 1)))
    };
    this.mats = []; this.jobs = []; this.sizes = null; this.key = '';
    this.irrN = passTexture(this, this.irr);
  }
  /** The light reaching the pixel at q (vec3: irradiance over pi), from the four cascade 0 probes round it, those whose surface is nearest its own counting most. */
  at(q, irrN = this.irrN) {
    const { U, depth: D } = this, s = U.sp;
    return Fn(() => {
      const d = D.sample(q).r, z = getViewPosition(q, d, U.invProj).z.negate().toConst();
      const f = q.mul(U.screen).div(s).sub(.5).toConst(), b = floor(f).toConst(), fr = f.sub(b).toConst(), top = U.probes[0].sub(1);
      const sum = vec3(0).toVar(), ws = float(0).toVar(), any = vec3(0).toVar(), wa = float(0).toVar();
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const p = clamp(b.add(vec2(i, j)), vec2(0), top), v = irrN.load(ivec2(p)).toConst();
        const bil = (i ? fr.x : fr.x.oneMinus()).mul(j ? fr.y : fr.y.oneMinus()).add(1e-4), ok = select(v.a.greaterThan(0), float(1), float(0));
        const r = abs(v.a.sub(z)).div(max(z, 1e-3)).mul(PIXEL_W), w = bil.mul(ok).div(r.mul(r).add(1));
        sum.addAssign(v.rgb.mul(w)); ws.addAssign(w); any.addAssign(v.rgb.mul(bil.mul(ok))); wa.addAssign(bil.mul(ok));
      }
      // (a pixel with no probe on its own surface near it, a thin chair leg: the probes round it as they are)
      return select(noDepth(d), vec3(0), select(ws.greaterThan(.02), sum.div(ws), any.div(max(wa, 1e-4))));
    })();
  }
  updateBefore(frame) {
    const r = frame.renderer, img = this.depth.value?.image, w = img?.width | 0, h = img?.height | 0;
    if (!w || !h) return;
    const key = w + 'x' + h + 'x' + this.spacing;
    if (key !== this.key) {
      this.key = key; const S = this.sizes = cascadeSizes(w, h, this.spacing);
      S.pyramid.forEach(([a, b], i) => this.pyr[i].setSize(a, b));
      S.cascades.forEach((c, i) => { this.atl[i].setSize(c.atlas[0], c.atlas[1]); this.U.probes[i].value.set(c.probes[0], c.probes[1]); this.U.atlas[i].value.set(c.atlas[0], c.atlas[1]); });
      this.irr.setSize(S.cascades[0].probes[0], S.cascades[0].probes[1]); this.irr2.setSize(S.cascades[0].probes[0], S.cascades[0].probes[1]);
    }
    const U = this.U, cam = this.cam;
    U.sp.value = this.spacing; U.screen.value.set(w, h); U.proj.value.copy(cam.projectionMatrix); U.invProj.value.copy(cam.projectionMatrixInverse);
    // (cascade 0's spacing a metre out: spacing pixels of a picture h high, the projection's [1][1] being 1 / tan(half the field))
    U.unit.value = this.spacing * 2 / (Math.abs(cam.projectionMatrix.elements[5]) * h);
    RS = RendererUtils.resetRendererState(r, RS);
    try {
      const pass = (rt, m) => { r.setRenderTarget(rt); Q.material = m; Q.name = m.name; Q.render(r); };
      for (let i = 0; i < CASCADES; i++) pass(this.pyr[i], this.mats[i]);

      // The four edge-aware smoothing passes keep probe boundaries from showing up as patches.
      // Their reach follows the size of the picture, even when the effect ladder changes spacing.
      for (let k = 0; k < SMOOTH.length; k++) this.U.gaps[k].value = Math.max(1, Math.round(SMOOTH[k] * h / this.spacing));
      for (const job of this.jobs) job.count = job.outputImage.width * job.outputImage.height;
      r.compute(this.jobs);
    } finally { RendererUtils.restoreRendererState(r, RS); }
  }
  setup(builder) {
    // (what this reads is drawn first: the scene's pass)
    this.depth.build(builder); this.colour.build(builder);
    for (const m of this.mats) m.dispose();
    for (const j of this.jobs) j.dispose();
    const ctx = context(builder.getSharedContext()), mk = (name, node) => { const m = new NodeMaterial(); m.name = name; m.contextNode = ctx; m.fragmentNode = node; m.needsUpdate = true; return m; };
    const pyrN = this.pyr.map(t => texture(t.texture)), atlN = this.atl.map(t => texture(t));
    this.mats = [
      // (the first picture of the pyramid: the lit picture, and where the surfaces' own colours are known, the light the last
      // frame's cascades bounced onto them, so light goes on bouncing: a wall lit only by the floor lights the next with its colour)
      mk('Cascades colour 0', vec4(this.diffuse ? this.colour.sample(uv()).rgb.add(this.diffuse.sample(uv()).rgb.mul(this.at(uv(), texture(this.irr))).mul(AGAIN)) : this.colour.sample(uv()).rgb, 1)),
      ...this.pyr.slice(1).map((_, i) => mk('Cascades colour ' + (i + 1), vec4(pyrN[i].sample(uv()).rgb, 1))),
    ];
    // Keep raster sampling at the original pixel centres for the colour pyramid. The
    // atlases use integer texels. Run them from far to near, then gather and smooth
    // in one compute pass. Each dispatch reads only pictures the previous ones finished.
    const job = (target, size, f, name = target.name) => {
      const j = Fn(() => {
        const width = uint(size.x), p = ivec2(instanceIndex.mod(width), instanceIndex.div(width)).toConst();
        textureStore(target, p, f(vec2(p)));
      })().compute(1).setName(name);
      j.outputImage = target.image;   // setSize changes the same image when the view or spacing changes
      return j;
    };
    this.jobs = [
      ...this.atl.map((t, i) => job(t, this.U.atlas[i], p => this.cascade(i, pyrN[i], atlN[i + 1], p))).reverse(),
      job(this.irr, this.U.probes[0], p => this.gather(atlN[0], p)),
      ...SMOOTH.map((_, k) => job(k % 2 ? this.irr : this.irr2, this.U.probes[0],
        p => this.smooth(texture(k % 2 ? this.irr2 : this.irr), this.U.gaps[k], p), 'Cascades light smoothed ' + (k + 1)))
    ];
    this.jobs.gsPart = 'bounce light';   // charge the entire compute pass to the same effect as the pyramid
    return this.irrN;
  }
  // a probe's surface: its place in the camera's space, its distance and normal (n zero where nothing solid was drawn)
  probeAt(pq) {
    const { U, depth: D, normals: N } = this;
    const d = D.sample(pq).r, p = getViewPosition(pq, d, U.invProj);
    return { d, p, z: p.z.negate(), n: N.sample(pq).xyz };
  }
  // the probe pixel q belongs to, in a cascade of spacing s and probes P: [index, the screen point it stands on]
  probeOf(probe, s) { const U = this.U; return clamp(probe.add(.5).mul(s).div(U.screen), vec2(0), vec2(1).sub(vec2(.5).div(U.screen))); }
  // one cascade: each texel is one probe's one direction, traced over the cascade's own stretch, then what lies beyond from the cascade above
  cascade(i, colN, upN, t) {
    const U = this.U, D = this.depth, N = this.normals, dirs = D0 * 2 ** i, s = U.sp.mul(2 ** i), steps = STEPS[i], from = FROM(i), to = TO(i);
    return Fn(() => {
      const probe = floor(t.div(dirs)).toConst(), dt = t.sub(probe.mul(dirs)).toConst();
      const pq = this.probeOf(probe, s).toConst(), P = this.probeAt(pq), z = P.z.toConst(), n = P.n.toConst();
      const dir = octDir(dt.add(.5).div(dirs).mul(2).sub(1)).toConst();
      const out = vec4(0).toVar();
      // (no surface here, or a direction into it: nothing)
      If(noDepth(P.d).not().and(dot(n, n).greaterThan(.5)).and(dot(dir, n).greaterThan(-.05)), () => {
        const unit = U.unit.mul(z).toConst(), L0 = unit.mul(2).mul(U.reach).toConst();
        const o = P.p.add(n.mul(unit.mul(.5))).toConst(), a = L0.mul(from).toConst(), len = L0.mul(to - from).toConst(), step = len.div(steps).toConst();
        const vis = float(1).toVar(), lit = vec3(0).toVar();
        Loop({ start: 0, end: steps }, ({ i: k }) => {
          const pt = o.add(dir.mul(a.add(step.mul(float(k).add(1))))).toConst();
          // (behind the camera, or off the screen: nothing more is known)
          If(pt.z.greaterThan(-1e-3), () => { vis.assign(0); Break(); });
          const q = getScreenPosition(pt, U.proj).toConst();
          If(q.x.lessThan(0).or(q.x.greaterThan(1)).or(q.y.lessThan(0)).or(q.y.greaterThan(1)), () => { vis.assign(0); Break(); });
          const d = D.sample(q).r;
          If(noDepth(d).not(), () => {
            const sz = getViewPosition(q, d, U.invProj).z.negate(), behind = pt.z.negate().sub(sz);
            // (behind the surface drawn there, by less than the thickness we give it: met. A small margin keeps a ray off its own surface)
            If(behind.greaterThan(sz.mul(.004).add(.004)).and(behind.lessThan(step.mul(1.5).add(sz.mul(.02)).add(.05))), () => {
              // (its back: stopped, no light)
              const nh = N.sample(q).xyz, front = select(dot(nh, dir).lessThan(.1), float(1), float(0));
              lit.assign(colN.sample(q).rgb.mul(front)); vis.assign(0); Break();
            });
          });
        });
        if (upN) {
          // what lies beyond: the four probes of the cascade above round this one, by where it stands among them and how near
          // their surface is to its own; the four finer directions under this one, read as one filtered read
          const up = i + 1, ud = D0 * 2 ** up, us = U.sp.mul(2 ** up), top = U.probes[up].sub(1);
          const f = probe.add(.5).mul(.5).sub(.5).toConst(), b = floor(f).toConst(), fr = f.sub(b).toConst();
          const sum = vec3(0).toVar(), ws = float(0).toVar();
          If(vis.greaterThan(0), () => {
            for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
              const pp = clamp(b.add(vec2(x, y)), vec2(0), top).toConst(), uq = this.probeOf(pp, us), ud0 = D.sample(uq).r, uz = getViewPosition(uq, ud0, U.invProj).z.negate();
              const bil = (x ? fr.x : fr.x.oneMinus()).mul(y ? fr.y : fr.y.oneMinus()).add(1e-4), r = abs(uz.sub(z)).div(max(z, 1e-3)).mul(PARENT_W);
              const w = select(noDepth(ud0), float(0), bil.div(r.mul(r).add(1)));
              sum.addAssign(upN.sample(pp.mul(ud).add(dt.mul(2)).add(1).div(U.atlas[up])).rgb.mul(w)); ws.addAssign(w);
            }
          });
          lit.addAssign(sum.div(max(ws, 1e-4)).mul(vis));
        }
        out.assign(vec4(lit, 1));
      });
      return out;
    })();
  }
  // each cascade 0 probe's irradiance over pi (its light over the side its surface faces, by the cosine), and its distance in alpha (0: none)
  gather(atlN, probe) {
    const U = this.U;
    return Fn(() => {
      const P = this.probeAt(this.probeOf(probe, U.sp)), n = P.n.toConst();
      const e = vec3(0).toVar();
      for (let y = 0; y < D0; y++) for (let x = 0; x < D0; x++) {
        const dir = octDir(vec2((x + .5) / D0 * 2 - 1, (y + .5) / D0 * 2 - 1));
        e.addAssign(atlN.load(ivec2(probe.mul(D0).add(vec2(x, y)))).rgb.mul(max(dot(dir, n), 0)));
      }
      // (each direction is about 4 pi / D0^2 of the sphere; irradiance over pi)
      const ok = noDepth(P.d).not().and(dot(n, n).greaterThan(.5));
      return select(ok, vec4(e.mul(4 / (D0 * D0)), max(P.z, 1e-3)), vec4(0));
    })();
  }
  // the probes' light smoothed over the 3 x 3 round each, `gap` probes apart, by how near each one's surface is to its own
  // (distance and normal); a probe with none stays none
  smooth(src, gap, probe) {
    const U = this.U;
    return Fn(() => {
      const c = src.load(ivec2(probe)).toConst(), n = this.normals.sample(this.probeOf(probe, U.sp)).xyz.toConst(), top = U.probes[0].sub(1);
      const sum = vec3(0).toVar(), ws = float(0).toVar();
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const p = clamp(probe.add(vec2(i, j).mul(gap)), vec2(0), top).toConst(), v = src.load(ivec2(p)).toConst();
        const r = abs(v.a.sub(c.a)).div(max(c.a, 1e-3)).mul(PIXEL_W), nd = max(dot(this.normals.sample(this.probeOf(p, U.sp)).xyz, n), 0);
        const w = select(v.a.greaterThan(0), float((i ? 1 : 2) * (j ? 1 : 2)).mul(nd.mul(nd).mul(nd).mul(nd)).div(r.mul(r).add(1)), float(0));
        sum.addAssign(v.rgb.mul(w)); ws.addAssign(w);
      }
      return select(c.a.greaterThan(0), vec4(sum.div(max(ws, 1e-4)), c.a), vec4(0));
    })();
  }
  /** What it draws a frame: probes, rays (texels of all the cascades) and pictures. */
  get info() { const S = this.sizes; return S ? { probes: S.probes, rays: S.rays, cascades: CASCADES, spacing: this.spacing } : null; }
  dispose() {
    super.dispose();
    for (const t of [...this.pyr, ...this.atl, this.irr, this.irr2]) t.dispose();
    for (const m of this.mats) m.dispose();
    for (const j of this.jobs) j.dispose();
  }
}
