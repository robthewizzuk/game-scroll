// Caustics under glass and liquid (v.caustics): the light a wine glass, a bottle or a jug of water throws on what it
// stands on. Two thin pictures lie on the surface its shadow falls on: one takes light away (the glass's tinted shadow,
// darker at its rim where the sides bend the light away), one adds it (the light its round body gathers, as a lens does:
// a bright patch in the shadow of a round bowl, a bright line down the shadow of a round bottle). Their shape is the
// thing's own: it is cut into slices by height when it is made, each slice's width kept, and the shadow is each slice
// laid on the surface along the sun (painted again when the sun has moved a degree or two). Both are drawn as plain
// meshes on WebGL and WebGPU alike, follow the thing and the sun, and fade where the sun doesn't reach (a ray to the sun
// from the middle of the shadow, every few frames). The thing's own shadow is turned off while it has caustics: the
// first picture is its shadow. It is made for upright round things; anything else gets the shadow of its round hull.
// Kit use only (HDView.caustics in hd3d.js).
import { Mesh, PlaneGeometry, MeshBasicMaterial, CanvasTexture, NoColorSpace, Color, Vector3, Matrix4, Box3, Raycaster,
  CustomBlending, ReverseSubtractEquation, ZeroFactor, DstColorFactor, OneFactor, AdditiveBlending, LinearFilter } from 'three';

const SLICES = 24, PW = 256, PH = 128;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const L = new Vector3(), C = new Vector3(), N = new Vector3(), S = new Vector3(), A = new Vector3(), P = new Vector3(), Q = new Vector3(), M = new Matrix4(), B = new Box3();
const RAY = new Raycaster(), CORNER = [0, 1].flatMap(a => [0, 1].flatMap(b => [0, 1].map(c => [a, b, c])));
// what a ray may stop at: shown, solid things other than this thing and other caustics, outside the thing's box (what it holds, the wine
// in a glass, the label on a bottle, is part of it)
const solid = (h, own, box) => { if (box.containsPoint(h.point)) return false; let o = h.object; if (o.userData.gsCaustic || !o.visible || o.material?.transparent || o.material?.visible === false) return false; for (; o; o = o.parent) if (o === own) return false; return true; };

// the thing in slices by height, in its own frame: each slice's middle (x, z) and how far out it reaches
export function slicesOf(thing) {
  thing.updateWorldMatrix(true, true);
  const inv = new Matrix4().copy(thing.matrixWorld).invert(), m = new Matrix4(), v = new Vector3(), pts = [];
  let y0 = Infinity, y1 = -Infinity;
  thing.traverse(o => {
    if (!o.isMesh || !o.geometry?.attributes.position) return;
    const p = o.geometry.attributes.position; m.multiplyMatrices(inv, o.matrixWorld);
    const step = Math.max(1, Math.floor(p.count / 6000));
    for (let i = 0; i < p.count; i += step) { v.fromBufferAttribute(p, i).applyMatrix4(m); pts.push(v.x, v.y, v.z); if (v.y < y0) y0 = v.y; if (v.y > y1) y1 = v.y; }
  });
  if (!pts.length) return null;
  const h = Math.max(1e-4, y1 - y0), lo = new Float32Array(SLICES * 2).fill(Infinity), hi = new Float32Array(SLICES * 2).fill(-Infinity);
  for (let i = 0; i < pts.length; i += 3) { const k = Math.min(SLICES - 1, Math.floor((pts[i + 1] - y0) / h * SLICES)); lo[k * 2] = Math.min(lo[k * 2], pts[i]); hi[k * 2] = Math.max(hi[k * 2], pts[i]); lo[k * 2 + 1] = Math.min(lo[k * 2 + 1], pts[i + 2]); hi[k * 2 + 1] = Math.max(hi[k * 2 + 1], pts[i + 2]); }
  const got = [];
  for (let k = 0; k < SLICES; k++) if (lo[k * 2] < Infinity) got.push({ k, x: (lo[k * 2] + hi[k * 2]) / 2, z: (lo[k * 2 + 1] + hi[k * 2 + 1]) / 2, r: Math.max(hi[k * 2] - lo[k * 2], hi[k * 2 + 1] - lo[k * 2 + 1]) / 2 });
  // (a slice with no points of its own, between rings of a lathe, takes its width from the slices either side)
  const out = [];
  for (let k = 0; k < SLICES; k++) {
    let a = null, b = null; for (const g of got) { if (g.k <= k) a = g; if (g.k >= k && !b) b = g; }
    a ||= b; b ||= a; const t = b.k > a.k ? (k - a.k) / (b.k - a.k) : 0, mix = (p, q) => p + (q - p) * t;
    out.push({ y: y0 + (k + .5) / SLICES * h, x: mix(a.x, b.x), z: mix(a.z, b.z), r: mix(a.r, b.r) });
  }
  const most = Math.max(...out.map(s => s.r));
  // (the round body that gathers light: the bowl, not the stem or the neck; the widest part most, so a bowl brings it to a spot and a
  // bottle's even sides to a line)
  for (const s of out) s.body = sm(.5, .97, s.r / most) ** 2;
  return out;
}

export class Caustic {
  /**
   * thing: a glass, a bottle, a vase (a mesh or a group, upright). o: tint (the colour of the glass or what is in it), shade (how
   * much of the light its tinted shadow holds back, .6), strength (how bright the gathered light, 1), focus (how far into its
   * slice's shadow the light gathers, from its middle towards the far edge, .45), every (frames between looks at where it falls, 6).
   */
  constructor(view, thing, o = {}) {
    this.view = view; this.thing = thing;
    this.tint = new Color(o.tint ?? '#ffffff'); this.strength = o.strength ?? 1; this.shadeK = o.shade ?? .6; this.focus = o.focus ?? .45; this.every = o.every ?? 6;
    this.slices = slicesOf(thing);
    const mk = () => { const c = document.createElement('canvas'); c.width = PW; c.height = PH; const t = new CanvasTexture(c); t.colorSpace = NoColorSpace; t.minFilter = t.magFilter = LinearFilter; t.generateMipmaps = false; return t; };
    this.shadeT = mk(); this.lightT = mk(); this.painted = '';
    const plane = new PlaneGeometry(1, 1).translate(.5, 0, 0);   // (x 0..1 along the shadow, y across)
    // the tinted shadow: what is under it less itself times what this draws (picture x colour), so under * (1 - shade * (1 - tint)) in
    // the picture's shape: dst - src * dst, a reversed subtraction
    const sh = new MeshBasicMaterial({ map: this.shadeT, color: 0x000000, transparent: true, depthWrite: false, fog: false, toneMapped: false,
      blending: CustomBlending, blendEquation: ReverseSubtractEquation, blendSrc: DstColorFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const li = new MeshBasicMaterial({ map: this.lightT, color: 0x000000, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.shade = new Mesh(plane, sh); this.light = new Mesh(plane, li);
    for (const m of [this.shade, this.light]) {
      m.matrixAutoUpdate = false; m.castShadow = m.receiveShadow = false; m.frustumCulled = false; m.visible = false; m.renderOrder = 3;
      Object.assign(m.userData, { gsCaustic: true, noTrace: true, noAO: true, noBundle: true, noFar: true, decal: true });
      view.scene.add(m);
    }
    this.light.renderOrder = 4;
    this.wasShadow = []; thing.traverse(m => { if (m.isMesh) { this.wasShadow.push([m, m.castShadow]); m.castShadow = false; } });
    this.vis = 1; this.n = 0; this.key = ''; this.on = false;
  }
  /** Each frame (the view calls it). */
  update() {
    const v = this.view, sun = v.sun, thing = this.thing;
    const lit = !!(this.slices && sun?.parent && sun.visible !== false && thing.parent && thing.visible !== false);
    if (!lit) { this.shade.visible = this.light.visible = false; return; }
    v.sunDir(L).normalize(); thing.updateWorldMatrix(true, true);
    if (L.y < .02) { this.shade.visible = this.light.visible = false; return; }
    const e = thing.matrixWorld.elements, key = `${L.x.toFixed(4)},${L.y.toFixed(4)},${L.z.toFixed(4)},${e[12].toFixed(4)},${e[13].toFixed(4)},${e[14].toFixed(4)},${e[0].toFixed(3)},${e[5].toFixed(3)},${e[10].toFixed(3)}`;
    if (key !== this.key || this.n++ % this.every === 0) this.place(key);
    if (!this.on) { this.shade.visible = this.light.visible = false; return; }
    // the light the sun brings to the surface here, by how square it falls and whether it gets there
    const k = Math.max(0, N.dot(L)) * this.vis, sc = sun.color, I = sun.intensity;
    const s = this.shadeK * Math.min(1, k * 1.5);
    this.shade.material.color.setRGB(s * (1 - this.tint.r * .75), s * (1 - this.tint.g * .75), s * (1 - this.tint.b * .75));   // (clear glass still holds back a quarter)
    const g = this.strength * I * k * .25;
    this.light.material.color.setRGB(sc.r * this.tint.r * g, sc.g * this.tint.g * g, sc.b * this.tint.b * g);
    this.shade.visible = this.light.visible = k > .002;
  }
  // where the shadow falls: the surface below along the sun's way (a ray from the thing's middle), the thing's box laid on that surface
  // along the sun, the slices painted into it, and whether the sun reaches the middle of it
  place(key) {
    this.key = key; const thing = this.thing, scene = this.view.scene;
    B.setFromObject(thing); if (B.isEmpty()) { this.on = false; return; }
    B.getCenter(C); B.expandByScalar(.004);
    RAY.set(C, A.copy(L).negate()); RAY.far = 50;
    const hit = RAY.intersectObjects(scene.children, true).find(h => solid(h, thing, B) && h.face);
    if (!hit) { this.on = false; return; }
    N.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).normalize(); if (N.dot(L) < 0) N.negate();
    const p0 = hit.point.clone(), nl = N.dot(L); if (nl < .05) { this.on = false; return; }
    // along the surface: the shadow's way (the sun's way, flattened onto it) and across it
    S.copy(L).negate().addScaledVector(N, L.dot(N)); if (S.lengthSq() < 1e-6) S.set(1, 0, 0).addScaledVector(N, -N.x); S.normalize();
    A.crossVectors(N, S).normalize();
    const lay = p => { const t = N.dot(Q.copy(p).sub(p0)) / nl; Q.copy(p).addScaledVector(L, -t).sub(p0); return [Q.dot(S), Q.dot(A)]; };   // (a point laid on the surface along the sun)
    let s0 = Infinity, s1 = -Infinity, w0 = Infinity, w1 = -Infinity;
    for (const [a, b, c] of CORNER) {
      const [su, wu] = lay(P.set(a ? B.max.x : B.min.x, b ? B.max.y : B.min.y, c ? B.max.z : B.min.z));
      s0 = Math.min(s0, su); s1 = Math.max(s1, su); w0 = Math.min(w0, wu); w1 = Math.max(w1, wu);
    }
    const len = Math.max(s1 - s0, 1e-3), wid = Math.max(w1 - w0, 1e-3), mid = (w0 + w1) / 2;
    // origin at the foot of the shadow, x along it (its length), y across (its width), z the surface's normal; a hair above it
    const O = C.copy(p0).addScaledVector(S, s0).addScaledVector(A, mid).addScaledVector(N, .0015);
    M.makeBasis(P.copy(S).multiplyScalar(len), Q.copy(A).multiplyScalar(wid), N).setPosition(O);
    for (const m of [this.shade, this.light]) { m.matrix.copy(M); m.matrixWorldNeedsUpdate = true; }
    // the slices laid on the surface, as discs in the picture (painted again when the sun or the thing has turned)
    const sc = Math.max(thing.matrixWorld.getMaxScaleOnAxis(), 1e-6), lk = `${Math.round(L.x * 60)},${Math.round(L.y * 60)},${Math.round(L.z * 60)},${len.toFixed(3)},${wid.toFixed(3)}`;
    if (lk !== this.painted) {
      this.painted = lk;
      const one = s => { const [su, wu] = lay(P.set(s.x, s.y, s.z).applyMatrix4(thing.matrixWorld)); return { u: (su - s0) / len, v: (wu - mid) / wid, ru: s.r * sc / len, rv: s.r * sc / wid, body: s.body }; };
      const sl = this.slices.map(one), discs = [];
      // (three more between each two, so the shadow of a tall thing seen from a low sun is whole, not beads)
      for (let i = 0; i < sl.length; i++) { discs.push(sl[i]); if (i + 1 < sl.length) for (let q = 1; q < 4; q++) { const a = sl[i], b = sl[i + 1], t = q / 4, d = {}; for (const k in a) d[k] = a[k] + (b[k] - a[k]) * t; discs.push(d); } }
      this.paint(discs);
    }
    // does the sun reach the middle of the shadow? (other things in the way; this one and what it holds don't count)
    P.copy(O).addScaledVector(S, len * .5).addScaledVector(N, .01);
    RAY.set(P, L); RAY.far = 60;
    const blocked = RAY.intersectObjects(scene.children, true).some(h => solid(h, thing, B));
    const want = blocked ? 0 : 1; this.vis = this.on ? this.vis + (want - this.vis) * .5 : want; this.on = true;
  }
  // the two pictures: shade, the union of the slices' discs (darker at the rim); light, each round slice's light gathered past its
  // middle, away from the sun (a ball or a bowl of wine brings it to a patch, a bottle's sides to a line along it), brightest at the
  // far edge of the gathered patch, where the rays cross
  paint(discs) {
    const sh = new Float32Array(PW * PH), li = new Float32Array(PW * PH), f = this.focus;
    for (const d of discs) {
      const x0 = Math.max(0, Math.floor((d.u - d.ru) * PW) - 2), x1 = Math.min(PW - 1, Math.ceil((d.u + d.ru) * PW) + 2);
      const y0 = Math.max(0, Math.floor((.5 - d.v - d.rv) * PH) - 2), y1 = Math.min(PH - 1, Math.ceil((.5 - d.v + d.rv) * PH) + 2);   // (the picture's top row is the plane's +y)
      const fu = d.u + d.ru * f, fr = .32, edge = Math.min(.25, 1.5 / (d.ru * PW + 1e-6));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const du = ((x + .5) / PW - d.u) / d.ru, dv = (.5 - (y + .5) / PH - d.v) / d.rv, r = Math.hypot(du, dv), i = y * PW + x;
        const inside = 1 - sm(1 - edge, 1 + edge, r);
        if (inside <= 0) continue;
        const shade = inside * (.62 + .38 * sm(.6, .95, r));
        if (shade > sh[i]) sh[i] = shade;
        if (d.body > 0) {
          const gu = ((x + .5) / PW - fu) / (d.ru * fr), gv = dv / (fr * 1.1), g = Math.exp(-(gu * gu + gv * gv) * 1.6);
          const tip = Math.exp(-(((x + .5) / PW - fu - d.ru * fr * .5) ** 2) / (d.ru * d.ru * .004) - dv * dv / .02);
          li[i] = Math.max(li[i], d.body * inside * (g * .8 + tip * .6));
        }
      }
    }
    for (const [t, a] of [[this.shadeT, sh], [this.lightT, li]]) {
      const c = t.image.getContext('2d', { willReadFrequently: true }), img = c.createImageData(PW, PH);
      for (let i = 0; i < a.length; i++) { const q = Math.round(255 * Math.min(1, a[i])); img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = q; img.data[i * 4 + 3] = 255; }
      c.putImageData(img, 0, 0); t.needsUpdate = true;
    }
  }
  dispose() {
    for (const m of [this.shade, this.light]) { m.removeFromParent(); m.material.dispose(); }
    this.shade.geometry.dispose(); this.shadeT.dispose(); this.lightT.dispose();
    for (const [m, c] of this.wasShadow) m.castShadow = c;
  }
}
