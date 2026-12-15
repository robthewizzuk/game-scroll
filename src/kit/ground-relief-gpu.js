// Real bumps on the ground near the camera on WebGPU, as nodes (hd3d-gpu.js gpuLooks): ground-relief.js's 'relief'
// look (a ring's points laid on the land and pushed down by the ground's own shape) and 'sink' look (the land
// lowered under the rings), and looks.js's GROUND_DEPTH_GLSL. The same sums as the WebGL version: change both.
// Kit use only.
import { Fn, If, Loop, uniform, uniformArray, texture, textureLoad, positionLocal, positionWorld, positionPrevious, normalLocal, modelWorldMatrix, modelWorldMatrixInverse, varyingProperty, positionView, normalViewGeometry, dFdx, dFdy, cross, inverseSqrt,
  vec2, vec3, vec4, float, int, ivec2, floor, fract, abs, min, max, clamp, dot, length, sqrt, cos, sin, smoothstep, step, mix, select, log2, normalize } from 'three/tsl';
import { Matrix3, Vector4 } from 'three';
import { ORIGIN } from './origin.js';
import { lookSpec } from './looks.js';

const ORG = uniform(ORIGIN);
const HASH = Fn(([p]) => { const a = fract(vec3(p.x, p.y, p.x).mul(.1031)).toVar(); a.addAssign(dot(a, a.yzx.add(33.33))); return fract(a.x.add(a.y).mul(a.z)); })
  .setLayout({ name: 'gsRgHash', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });
const sm3 = x => x.mul(x).mul(float(3).sub(x.mul(2)));

// looks.js lkGroundDepth: how far below the land the ground's own shape lies at world point wp (metres)
function groundDepth(u, L) {
  const det = u.lkDetail.value, noise = u.lkNoise.value, sc = L('lkScale'), R = L('lkRoad'), rn = L('lkRoadN'), roads = uniformArray(u.lkRoads.value, 'vec4');
  const FA = L('lkFieldAngle'), FS = L('lkFieldSize'), FU = L('lkFurrows'), FON = L('lkFieldsOn');
  return (wp, mk, lod, w) => {
    const p = wp.xz;
    const dt = texture(det, p.mul(sc.x)).level(lod), dt2 = texture(det, p.mul(sc.y).add(.37)).level(max(float(0), lod.sub(2.47))), nz = texture(noise, p.mul(sc.z)).level(0);
    const lump = dt.a.mul(.55).add(dt.g.mul(.3)).add(dt.r.mul(.15));
    const d = float(1).sub(lump).mul(mix(float(.05), float(.07), mk.y)).add(float(1).sub(dt2.a).mul(.02)).toVar();
    const rk = smoothstep(.35, .7, mk.z.add(dt2.b.sub(.5).mul(.5)));
    d.assign(mix(d, float(1).sub(dt.b).mul(.075).add(float(1).sub(dt.a).mul(.02)), rk));
    d.mulAssign(float(1).sub(mk.w.mul(.5)));
    const farm = mk.x.mul(smoothstep(.3, .5, nz.b.add(.25))).mul(FON);
    If(farm.greaterThan(.01), () => {
      const f0 = vec2(cos(FA).mul(p.x).sub(sin(FA).mul(p.y)), sin(FA).mul(p.x).add(cos(FA).mul(p.y)));
      const fp = vec2(f0.x.add(HASH(vec2(floor(f0.y.div(FS.y)), 3.1)).mul(FS.x)), f0.y);
      const cell = floor(fp.div(FS)), f = fract(fp.div(FS));
      const ns = floor(HASH(cell).mul(3)).add(1), si = floor(f.y.mul(ns)), kind = HASH(cell.mul(1.7).add(si.mul(13.3)).add(2));
      const amp = select(kind.lessThan(.34), float(0), select(kind.lessThan(.58), float(.025), select(kind.lessThan(.72), float(.06), select(kind.lessThan(.86), float(.04), float(.025)))));
      const fur = float(.5).sub(sin(fp.y.mul(FU)).mul(.5)).mul(amp).mul(float(1).sub(smoothstep(.12, .3, w)));
      d.assign(mix(d, d.mul(.4).add(fur), farm.mul(step(.34, kind))));
    });
    const rd0 = float(1e4).toVar();
    Loop({ start: int(0), end: int(rn), type: 'int', condition: '<' }, ({ i }) => {
      const sg = roads.element(i), pa = p.sub(sg.xy), ba = sg.zw.sub(sg.xy), h = clamp(dot(pa, ba).div(max(dot(ba, ba), 1e-6)), 0, 1);
      rd0.assign(min(rd0, length(pa.sub(ba.mul(h)))));
    });
    const rd = rd0.add(dt2.g.sub(.5).mul(.9)), road = float(1).sub(smoothstep(R.x, R.y, rd));
    const rut = smoothstep(.62, 0, abs(rd.sub(R.z))), worn = float(1).sub(smoothstep(R.z.add(.2), R.y, rd));
    d.assign(mix(d, d.mul(.3).add(sm3(rut).mul(.1).add(worn.mul(.015)).mul(float(1).sub(smoothstep(.35, .9, w)))), road));
    return d.add(smoothstep(.45, .85, dt2.a.mul(.6).add(rut.mul(road).mul(.5)).add(nz.g.mul(.3))).mul(.025));
  };
}

// a ring's own numbers, read from the material being drawn (one shader for every ring)
const own = k => uniform(new Vector4()).onObjectUpdate(({ material }) => lookSpec(material, 'relief')?.uniforms[k].value);

/** ground-relief.js 'relief': a ring's points laid on the land and pushed down by the ground's shape; its normal map read by where it is. */
export function reliefLook(m, s, o, { frameWide, live }) {
  const u = s.uniforms, F = k => frameWide(u[k]), C = own('gsRgC'), I = own('gsRgI');
  const G = F('gsRgGrid'), N = F('gsRgN'), P = F('gsRgP'), K = F('gsRgK'), UU = F('gsRgUvU'), UV = F('gsRgUvV');
  const land = u.gsRgLand.value, maskT = u.gsRgMaskT.value;
  const ground = s.ground ? groundDepth(lookSpec(m, 'ground').uniforms, k => live(lookSpec(m, 'ground').uniforms[k])) : null;
  const vMask = varyingProperty('vec4', 'vGsRgMask'); m.gsMaskNode = vMask;
  const fetch = (t, c) => textureLoad(t, c);
  m.positionNode = Fn(builder => {
    const q = positionLocal.xz, sp = C.z, Rr = N.y.mul(.5).mul(sp);
    const xz0 = C.xy.add(q.mul(sp)), k = clamp(max(abs(q.x), abs(q.y)).mul(sp).div(Rr).sub(.7).div(.2), 0, 1);
    const xz = xz0.sub(fract(q.mul(.5)).mul(2).mul(sp).mul(k)).toVar();
    // the land under it: the three points of its triangle
    const g = xz.sub(G.xy).div(G.zw), segs = N.x, c = clamp(floor(g), 0, segs.sub(1)), f = clamp(g.sub(c), 0, 1).toVar(), a = ivec2(c);
    const lo = f.x.add(f.y).lessThanEqual(1);
    const A = select(lo, a, a.add(ivec2(0, 1))), B = select(lo, a.add(ivec2(0, 1)), a.add(ivec2(1, 1))), Cc = a.add(ivec2(1, 0));
    const w = select(lo, vec3(float(1).sub(f.x).sub(f.y), f.y, f.x), vec3(float(1).sub(f.x), f.x.add(f.y).sub(1), float(1).sub(f.y)));
    const t = fetch(land, A).mul(w.x).add(fetch(land, B).mul(w.y)).add(fetch(land, Cc).mul(w.z));
    const mk = select(N.z.greaterThan(.5), fetch(maskT, A).mul(w.x).add(fetch(maskT, B).mul(w.y)).add(fetch(maskT, Cc).mul(w.z)), vec4(0)).toVar();
    const on = g.x.greaterThanEqual(0).and(g.y.greaterThanEqual(0)).and(g.x.lessThanEqual(segs)).and(g.y.lessThanEqual(segs));
    const keep = select(on, fetch(land, a).w, float(0));
    const n = vec3(t.y, sqrt(max(float(0), float(1).sub(t.y.mul(t.y)).sub(t.z.mul(t.z)))), t.z);
    const e = abs(xz.sub(P.xy)), dP = max(e.x, e.y);
    const wd = max(K.x.mul(1.5), dP.div(12)), lod = log2(max(float(1), wd.div(K.z))), Am = float(1).sub(smoothstep(P.z, P.w, dP)).mul(K.y);
    const ie = abs(xz0.sub(I.xy)), gone = keep.lessThan(.5).or(I.w.greaterThan(.5).and(max(ie.x, ie.y).lessThan(I.z.sub(sp.mul(.25))))).toVar();
    const dep = float(0).toVar(), hx = float(0).toVar(), hz = float(0).toVar();
    if (ground) {
      If(Am.greaterThan(0).and(gone.not()), () => {
        // The ring grid is already in world metres. Only positions from the drawing matrices
        // (the normal map and lowered land below) need the centre added back.
        const o = max(sp, .02), at = xy => vec3(xy.x, t.x, xy.y);
        dep.assign(ground(at(xz), mk, lod, wd).mul(Am));
        hx.assign(ground(at(xz.add(vec2(o, 0))), mk, lod, wd).mul(Am).sub(dep).div(o));
        hz.assign(ground(at(xz.add(vec2(0, o))), mk, lod, wd).mul(Am).sub(dep).div(o));
      });
    }
    const out = vec3(xz.x, t.x, xz.y).sub(n.mul(dep)).sub(select(gone, vec3(0, 3, 0), vec3(0)));
    normalLocal.assign(normalize(vec3(n.x.div(max(n.y, .2)).add(hx), 1, n.z.div(max(n.y, .2)).add(hz))));
    vMask.assign(mk);
    if (builder.needsPreviousData()) positionPrevious.assign(out);   // (the ground stands still: the rings moving over it is no motion)
    return out;
  })();
  // its normal map, read where the land's own would be read there (the rings have no uvs of their own)
  const nm = m.normalMap;
  if (nm) {
    const T = uniform(new Matrix3()).onRenderUpdate(() => { if (nm.matrixAutoUpdate) nm.updateMatrix(); return nm.matrix; });
    const at = positionWorld.xz.add(ORG.xz), uvW = vec2(dot(UU, vec3(at, 1)), dot(UV, vec3(at, 1))), uvT = T.mul(vec3(uvW, 1)).xy, ns = live({ get value() { return m.normalScale; } });
    // (three's own normalMap() finds its tangents from the mesh's uvs, which the rings have none of: the same sums
    // as its perturbNormal2Arb, from these uvs)
    m.normalNode = Fn(() => {
      const q0 = dFdx(positionView), q1 = dFdy(positionView), s0 = dFdx(uvT), s1 = dFdy(uvT), N = normalViewGeometry;
      const q1p = cross(q1, N), q0p = cross(N, q0), Tn = q1p.mul(s0.x).add(q0p.mul(s1.x)), Bn = q1p.mul(s0.y).add(q0p.mul(s1.y));
      const det = max(dot(Tn, Tn), dot(Bn, Bn)), k = select(det.equal(0), float(0), inverseSqrt(det));
      const mp = texture(nm, uvT).xyz.mul(2).sub(1).mul(vec3(ns, 1));
      return normalize(Tn.mul(mp.x.mul(k)).add(Bn.mul(mp.y.mul(k))).add(N.mul(mp.z)));
    })();
  }
}

/** ground-relief.js 'sink': the land's points near the camera lowered under the rings (after anything else that moves them). */
export function sinkLook(m, s, o, { frameWide }) {
  const u = s.uniforms, S = frameWide(u.gsSink), out = frameWide(u.gsSinkOut), prev = m.positionNode;
  m.gsSinkOnly = !prev;
  m.positionNode = Fn(builder => {
    const p = (prev || positionLocal).toVar(), wp = modelWorldMatrix.mul(vec4(p, 1)).xyz, e = abs(wp.xz.add(ORG.xz).sub(S.xy));
    const k = S.w.mul(float(1).sub(smoothstep(S.z, out, max(e.x, e.y))));
    const r = p.sub(modelWorldMatrixInverse.mul(vec4(0, k, 0, 0)).xyz);
    if (builder.needsPreviousData()) positionPrevious.assign(r);
    return r;
  })();
}
