// The light cache (computers: a PC, a Mac, a handheld; WebGPU, wherever rays are traced): how much bounced light reaches
// each patch of surface in the whole world, kept in one table on the graphics chip, so light that has bounced off a wall
// lights what is far from the camera, behind it and in reflections, not only the small grid of probes round the camera
// (hd3d-gpu-bounce.js). After NVIDIA's SHaRC (spatially hashed radiance cache), with no learning in it.
//
// The table: a patch is a cell of the world, small near the camera and twice as big each time the distance doubles (a
// sixty-fourth of the distance, from a quarter of a metre), and one of six facings (which way its surface faces most:
// the two sides of a wall are two patches, so light doesn't come through it). A patch's place in the table is a hash of
// its cell, its size and its facing; it holds the light reaching it (as three's materials take it: irradiance, the
// light from the sky left out, which every material has already) and how many rays have told it so.
//
// Each frame (one compute pass on the chip, then a second that settles the table):
//   - rays from the camera: three in four spread over the screen (a new spread each frame, so over the frames every
//     part of it is tried), the rest in every direction, for what is behind and beside the camera;
//   - where one meets a surface the table counts, a second ray goes off it in a direction picked as diffuse light
//     comes in; what that one meets is lit as a traced reflection's unseen hit is (the sun through a shadow ray, the
//     sky's light, the nearest lamps, its own glow) plus what the table already holds there, so light bounces on and
//     on over the frames;
//   - its light goes into the patch the first ray met; the second pass takes each patch's rays this frame into what
//     it held (the newest count more, so a lamp switched on shows in a fraction of a second) and forgets patches no ray
//     has met for a while.
// Read by: traced reflections' hits the camera can't see, the bounce grid's rays (where they leave the grid), and the
// screen (v.liveBounce 'traced': past the grid, each pixel's own patch, its place jittered across the patch so the
// upscaler's history blends patches together).
// Guards: a ray that meets the back of something after leaving a surface says that surface is pressed against or inside
// something: it tells nothing (light doesn't leak in from under a wall). Moving things (cars, doors, people) neither
// write nor read it: a patch is a place in the world and a car leaves it, so they keep the light they had before, and
// leave no trail of their own light behind them.
// Kit use only (hd3d.js makes it and decides when; this file loads with the ray tracing part).
import { StorageBufferAttribute, Vector2, Vector3, Vector4, Matrix4 } from 'three/webgpu';
import {
  Fn, wgslFn, storage, uniform, vec2, vec3, vec4, uint, int, float, If, Loop, Break, select, max, min, clamp, floor, log2, exp2, abs, length,
  normalize, dot, cross, sqrt, cos, sin, fract, mix, instanceIndex, atomicLoad, atomicStore, atomicAdd, atomicMax, packHalf2x16, unpackHalf2x16,
  pmremTexture, texture, uv, getViewPosition, interleavedGradientNoise, screenCoordinate, smoothstep,
} from 'three/tsl';
import { hitShader } from './hd3d-gpu-trace.js';
import { ORIGIN } from './origin.js';

const ORG = uniform(ORIGIN);
// BASE: the smallest patch (m); LOD: a patch's size as a share of its distance from the camera; LEVELS: the most doublings;
// PROBE: places tried in the table for a patch; MAXN: rays a patch counts before each new one counts the same share;
// SURE: rays for a patch's light to count whole when read; STALE: frames a patch is kept with no ray meeting it;
// EMAX: the most a ray may bring (a stray bright speck can't light a patch for seconds); FX: fixed point for the adds;
// GATHER: how far the second ray looks (m); FRUSTUM: the share of rays spread over the screen
const BASE = .25, LOD = 1 / 64, LEVELS = 14, PROBE = 8, MAXN = 24, SURE = 3, STALE = 900, EMAX = 48, FX = 512, GATHER = 60, FRUSTUM = .75;
const R2 = [.7548776662, .5698402910];   // (Roberts' R2: points spread evenly however many are taken)
// a 32 bit hash (PCG, after Jarzynski and Olano)
const HASH = wgslFn('fn gsCacheHash( v: u32 ) -> u32 { let s = v * 747796405u + 2891336453u; let w = ( ( s >> ( ( s >> 28u ) + 4u ) ) ^ s ) * 277803737u; return ( w >> 22u ) ^ w; }');
const hsh = v => HASH({ v });
let IDS = 0;

/** Which way a surface faces most: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z (a node). */
const faceOf = n => {
  const a = abs(n);
  return select(a.x.greaterThanEqual(a.y).and(a.x.greaterThanEqual(a.z)), select(n.x.greaterThan(0), uint(0), uint(1)),
    select(a.y.greaterThanEqual(a.z), select(n.y.greaterThan(0), uint(2), uint(3)), select(n.z.greaterThan(0), uint(4), uint(5))));
};
/** The doublings of a patch at a spot (a float node): by its distance from the camera. */
const levelAt = (Pw, cam) => clamp(floor(log2(max(length(Pw.sub(cam)).mul(LOD / BASE), 1))), 0, LEVELS);
/** A patch's first place in the table and the number that says a place is its own (never 0: an empty place). */
function keyOf(Pw, lv, face, mask) {
  const q = Pw.div(exp2(lv).mul(BASE)).floor(), qi = vec3(q).toVar();
  const h = hsh(uint(int(qi.x)).add(hsh(uint(int(qi.y)).add(hsh(uint(int(qi.z)).add(hsh(uint(lv).mul(8).add(face)))))))).toVar();
  return { at: h.bitAnd(uint(mask)), check: hsh(h.bitXor(uint(0x5bd1e995))).bitOr(uint(1)) };
}

export class LightCache {
  /**
   * r: the renderer. cells: places in the table (a power of two; 16 bytes each, and 16 more while it runs); rays: rays
   * from the camera a frame (each brings a second ray and a shadow ray).
   */
  constructor(r, { cells = 1 << 18, rays = 8192 } = {}) {
    const N = 1 << Math.round(Math.log2(Math.max(1024, cells))), K = Math.max(256, Math.round(rays));
    Object.assign(this, { r, N, K, id: ++IDS, gen: -1, failed: false, trial: 0, frames: 0 });
    // the table: a place is four words, the number that says whose it is (0: empty), the light (red and green as two
    // halves), the light (blue) and the rays it counts, and how many frames since a ray last met it
    this.ent = new StorageBufferAttribute(new Uint32Array(N * 4), 1);
    // this frame's rays, added up: red, green, blue (fixed point) and how many
    this.acc = new StorageBufferAttribute(new Uint32Array(N * 4), 1);
    this.Er = storage(this.ent, 'uint', N * 4).toReadOnly().setName('gs_cache_read');
    this.Ea = storage(this.ent, 'uint', N * 4).toAtomic().setName('gs_cache');
    this.Aa = storage(this.acc, 'uint', N * 4).toAtomic().setName('gs_cache_add');
    this.U = {
      cam: uniform(new Vector3()), invProj: uniform(new Matrix4()), camRot: uniform(new Matrix4()),
      turn: uniform(new Vector4()), seed: uniform(0, 'uint'),
    };
    this.info = { cells: N, rays: K, frames: 0, mb: +(N * 32 / 1048576).toFixed(1) };
  }
  /**
   * The light the table holds for a spot, as a node: rgb the light reaching it (irradiance, the sky's own left out), a
   * how sure it is (0: nothing known, 1: enough rays). Pw: the spot in the world's own numbers; n: its surface's facing
   * (toward where it is seen from); jit: a vec3 node of numbers in -0.5..0.5 to move the spot across its patch by (null:
   * not moved). For any shader: compute passes read the table as the pass that fills it does (read: true).
   */
  read(Pw, n, jit = null, own = false) {
    const U = this.U, E = own ? this.Ea : this.Er, word = i => (own ? atomicLoad(E.element(i)) : E.element(i));
    const lv = levelAt(Pw, U.cam).toVar();
    let P = Pw;
    if (jit) { const j = jit.sub(n.mul(dot(jit, n))); P = Pw.add(j.mul(exp2(lv).mul(BASE))); }   // (across the patch, not off its surface)
    const { at, check } = keyOf(P, lv, faceOf(n), this.N - 1), out = vec4(0).toVar(), base = at.toVar(), want = check.toVar();
    Loop(PROBE, ({ i }) => {
      const s = base.add(uint(i)).bitAnd(uint(this.N - 1)).mul(4).toVar();
      If(word(s).equal(want), () => {
        const a = unpackHalf2x16(word(s.add(1))), b = unpackHalf2x16(word(s.add(2)));
        out.assign(vec4(a.x, a.y, b.x, min(b.y.div(SURE), 1)));
        Break();
      });
    });
    return out;
  }
  /** Bounce light a hit gets from the table (for hitShader): E (irradiance, the sky's own left out), nothing where unknown. */
  bounce(jit = null) {
    return (Pw, n) => { const c = this.read(Pw, n, jit); return c.rgb.mul(c.a); };
  }
  // the passes, made again when the tracer's lists on the chip are made anew
  build(tr) {
    this.dispose(true);
    const { N, K, U, Ea, Aa } = this, L = tr.U, S = tr.S, pal = texture(tr.pal), envs = this.envs = [];
    const envAt = (dir, rough) => { const e = pmremTexture(this.envTex, dir, rough); envs.push(e); return e.rgb.mul(L.envI); };
    const shade = hitShader(L, S, pal, envAt, null);
    const KF = Math.round(K * FRUSTUM);
    const rnd = (i, k) => float(hsh(uint(i).mul(8).add(uint(k)).add(U.seed))).mul(1 / 4294967296);
    // rays from the camera, each to a patch: lit by a second ray from it, added into the patch's place
    this.trace = Fn(() => {
      const i = int(instanceIndex), fi = float(i);
      If(i.lessThan(K), () => {
        // (over the screen: the R2 points turned each frame; the rest over the whole sphere)
        const rd = vec3(0).toVar();
        If(i.lessThan(KF), () => {
          const q = fract(vec2(fi.mul(R2[0]), fi.mul(R2[1])).add(U.turn.xy)), ndc = q.mul(2).sub(1), b = U.invProj.mul(vec4(ndc, .5, 1));
          rd.assign(normalize(U.camRot.mul(vec4(b.xyz.div(b.w), 0)).xyz));
        }).Else(() => {
          const q = fract(vec2(fi.mul(R2[0]), fi.mul(R2[1])).add(U.turn.zw)), z = q.x.mul(2).sub(1), s = sqrt(max(float(1).sub(z.mul(z)), 0)), a = q.y.mul(6.2831853);
          rd.assign(vec3(s.mul(cos(a)), z, s.mul(sin(a))));
        });
        const H = S.hit(U.cam, rd, L.far).toVar(), hn = H.element(int(0)), did = H.element(int(2)).w.greaterThan(.5), H3 = H.element(int(3));
        // (a surface met from its front, of something that stays put)
        If(did.and(H3.x.greaterThan(0)).and(H3.y.lessThan(.5)), () => {
          const n = hn.xyz.toVar(), X = U.cam.add(rd.mul(hn.w)).toVar();
          // a direction off it as diffuse light comes in (more of them near its facing)
          const u1 = rnd(i, 0), u2 = rnd(i, 1), tx = normalize(cross(select(abs(n.y).lessThan(.99), vec3(0, 1, 0), vec3(1, 0, 0)), n)).toVar(), ty = cross(n, tx);
          const rr = sqrt(u1), ph = u2.mul(6.2831853), d2 = normalize(tx.mul(rr.mul(cos(ph))).add(ty.mul(rr.mul(sin(ph)))).add(n.mul(sqrt(max(float(1).sub(u1), 0))))).toVar();
          const O = X.add(n.mul(.03)).toVar();
          const G = S.hit(O, d2, min(L.far, GATHER)).toVar(), gn = G.element(int(0)), gl = G.element(int(1)), gdid = G.element(int(2)).w.greaterThan(.5), G3 = G.element(int(3));
          // (the second ray met the back of something: this surface is pressed against or under it, and says nothing)
          If(gdid.and(G3.x.lessThan(0)).not(), () => {
            const e = vec3(0).toVar();
            If(gdid, () => {
              const Y = O.add(d2.mul(gn.w)).toVar(), metal = gl.w.greaterThan(127.5);
              const lit = shade(Y.sub(ORG), gn.xyz, gl.xyz, gl.w, d2).toVar();
              // (light that had bounced already, from the table: not on moving things, not on polished metal, which has no diffuse light)
              If(G3.y.lessThan(.5).and(metal.not()), () => { const c = this.read(Y.add(gn.xyz.mul(.02)), gn.xyz, null, true); lit.addAssign(gl.xyz.mul(c.rgb.mul(c.a)).mul(1 / Math.PI)); });
              e.assign(min(lit.mul(Math.PI), vec3(EMAX)));
            });
            // into the patch's place: the one it has, else the first empty one taken
            const lv = levelAt(X, U.cam), { at, check } = keyOf(X, lv, faceOf(n), N - 1), base = at.toVar(), want = check.toVar(), slot = int(-1).toVar();
            Loop(PROBE, ({ i: k }) => {
              const s = base.add(uint(k)).bitAnd(uint(N - 1)).toVar();
              If(atomicLoad(Ea.element(s.mul(4))).equal(want), () => { slot.assign(int(s)); Break(); });
            });
            If(slot.lessThan(0), () => {
              Loop(PROBE, ({ i: k }) => {
                const s = base.add(uint(k)).bitAnd(uint(N - 1)).toVar();
                If(atomicLoad(Ea.element(s.mul(4))).equal(uint(0)), () => {
                  // (two rays may take one empty place at once: the larger number keeps it, the other goes on looking)
                  const was = atomicMax(Ea.element(s.mul(4)), want).toVar();
                  If(was.equal(uint(0)).or(was.equal(want)), () => { slot.assign(int(s)); Break(); });
                });
              });
            });
            If(slot.greaterThanEqual(0), () => {
              const w = uint(slot).mul(4).toVar(), f = e.mul(FX).add(.5);
              atomicAdd(Aa.element(w), uint(f.x)); atomicAdd(Aa.element(w.add(1)), uint(f.y)); atomicAdd(Aa.element(w.add(2)), uint(f.z)); atomicAdd(Aa.element(w.add(3)), uint(1));
            });
          });
        });
      });
    })().compute(K).setName('Light cache rays');
    // each place: this frame's rays taken into what it held, or a frame older (forgotten after STALE frames)
    this.settle = Fn(() => {
      const s = uint(instanceIndex).mul(4).toVar(), key = atomicLoad(Ea.element(s)).toVar();
      If(key.notEqual(uint(0)), () => {
        const n = atomicLoad(Aa.element(s.add(3))).toVar(), age = atomicLoad(Ea.element(s.add(3))).toVar();
        If(n.greaterThan(uint(0)), () => {
          const a = unpackHalf2x16(atomicLoad(Ea.element(s.add(1)))), b = unpackHalf2x16(atomicLoad(Ea.element(s.add(2)))), fn = float(n);
          const now = vec3(float(atomicLoad(Aa.element(s))), float(atomicLoad(Aa.element(s.add(1)))), float(atomicLoad(Aa.element(s.add(2))))).div(fn.mul(FX));
          const cnt = min(b.y.add(fn), MAXN), c = mix(vec3(a.x, a.y, b.x), now, fn.div(cnt)).toVar();
          atomicStore(Ea.element(s.add(1)), packHalf2x16(c.xy)); atomicStore(Ea.element(s.add(2)), packHalf2x16(vec2(c.z, cnt))); atomicStore(Ea.element(s.add(3)), uint(0));
          for (let k = 0; k < 4; k++) atomicStore(Aa.element(s.add(k)), uint(0));
        }).ElseIf(age.greaterThan(uint(STALE)), () => {
          for (let k = 0; k < 4; k++) atomicStore(Ea.element(s.add(k)), uint(0));
        }).Else(() => { atomicStore(Ea.element(s.add(3)), age.add(1)); });
      });
    })().compute(N).setName('Light cache settle');
    this.trace.gsPart = this.settle.gsPart = 'light cache';
    this.list = [this.trace, this.settle];
    this.gen = tr.gen; this.trial = 6;
  }
  /**
   * Once a frame, after the tracer's frame (its lists and lights this frame's) and before anything reads the table.
   * cam: the camera (its matrices up to date); env: the scene's environment. Returns false when it can't run.
   */
  frame(tr, cam, env) {
    if (this.failed || !tr?.ready || !env) return false;
    this.envTex = env;
    if (this.gen !== tr.gen || !this.trace) this.build(tr);
    for (const n of this.envs) if (n.value !== env) n.value = env;
    const U = this.U;
    cam.getWorldPosition(U.cam.value).add(ORIGIN);
    U.invProj.value.copy(cam.projectionMatrixInverse); U.camRot.value.copy(cam.matrixWorld);
    U.turn.value.set(Math.random(), Math.random(), Math.random(), Math.random()); U.seed.value = (Math.random() * 4294967295) >>> 0;
    const dev = this.trial > 0 ? this.r.backend?.device : null;
    if (dev?.pushErrorScope) {
      this.trial--; dev.pushErrorScope('validation');
      try { this.r.compute(this.list); } finally { dev.popErrorScope().then(e => { if (e) this.fail(e); }, () => {}); }
    } else this.r.compute(this.list);
    this.info.frames = ++this.frames;
    return true;
  }
  /** Tests: how many places hold a patch, and how many of those have light (read back from the chip). */
  async count() {
    const a = new Uint32Array(await this.r.getArrayBufferAsync(this.ent)), f = new Float32Array(1), u = new Uint32Array(f.buffer);
    let used = 0, lit = 0, sum = 0;
    for (let s = 0; s < a.length; s += 4) if (a[s]) { used++; if (a[s + 1] & 0x7fff || a[s + 2] & 0x7fff) lit++; }
    void f; void u; void sum;
    return { used, lit, of: this.N };
  }
  fail(e) { this.failed = true; console.warn('[gs] light cache stopped: ' + (e?.message || e)); }
  dispose(keep = false) {
    this.trace?.dispose?.(); this.settle?.dispose?.(); this.trace = this.settle = null; this.list = null;
    if (!keep) { this.failed = true; this.ent.array = new Uint32Array(4); this.acc.array = new Uint32Array(4); }
  }
}

/** Can this chip read the table where a traced reflection's pixels are drawn? (The tracer's four lists and the table.) */
export function cacheFits(r) {
  const l = r.backend?.device?.limits; if (!l) return false;
  return Math.min(l.maxStorageBuffersInFragmentStage ?? l.maxStorageBuffersPerShaderStage ?? 0, l.maxStorageBuffersPerShaderStage ?? 0) >= 6;
}

/* ---------- bounce light on the screen, past the grid ---------- */
// (v.liveBounce 'traced', where the light cache runs: hd3d-gpu.js builds it as the bounce light's stage, giOn 'cache')
// Each pixel's own patch, read at a place jittered across it each frame (the upscaler's history blends the patches into
// each other), where the camera's grid of probes doesn't reach: outside its box, and over its last step at a side it
// fades out at (a grid that follows the camera). Its light, as three's materials take a grid's: by the surface's colour.
/** The scene's colour with the table's bounce light added past the grid (a node). */
export function cacheStage(ch, sp, C, cache, giK) {
  const U = ch.lcU = { invProj: uniform(new Matrix4()), camWorld: uniform(new Matrix4()), gMin: uniform(new Vector3(1e9, 1e9, 1e9)), gMax: uniform(new Vector3(-1e9, -1e9, -1e9)), gSp: uniform(new Vector3(1, 1, 1)), gFade: uniform(0), turn: uniform(new Vector2()) };
  const dT = sp.getTextureNode('depth'), nT = ch.nrmN, dif = sp.getTextureNode('diffuse');
  return Fn(() => {
    const q = uv(), c = C.sample(q), a = dif.sample(q).rgb, out = vec3(c.rgb).toVar();
    If(a.r.add(a.g).add(a.b).greaterThan(1e-3), () => {
      const nv = nT.sample(q), vp = getViewPosition(q, dT.sample(q).r, U.invProj);
      const wp = U.camWorld.mul(vec4(vp, 1)).xyz.toVar(), nw = normalize(U.camWorld.mul(vec4(nv, 0)).xyz).toVar();
      // how much the grid lights it (three reads the grid half a step off the surface, inside its box only)
      const g = wp.add(nw.mul(U.gSp).mul(.5)), lo = g.sub(U.gMin).div(U.gSp), hi = U.gMax.sub(g).div(U.gSp);
      const side = min(min(lo.x, hi.x), min(lo.z, hi.z)), up = min(lo.y, hi.y);
      const inGrid = select(up.greaterThanEqual(0).and(side.greaterThanEqual(0)), mix(float(1), smoothstep(.5, 1.5, side), U.gFade), float(0));
      const w = float(1).sub(inGrid).toVar();
      If(w.greaterThan(.01), () => {
        const sc = screenCoordinate.xy, jit = fract(vec3(interleavedGradientNoise(sc), interleavedGradientNoise(sc.add(vec2(47.3, 11.9))), interleavedGradientNoise(sc.add(vec2(13.1, 71.7)))).add(vec3(U.turn, U.turn.x.add(U.turn.y)))).sub(.5);
        const e = cache.read(wp.add(ORG), nw, jit);
        out.addAssign(a.mul(e.rgb.mul(e.a)).mul(giK.mul(w).mul(1 / Math.PI)));
      });
    });
    return vec4(out, 1);
  })();
}
/** Once a frame (the chain's): the camera and where the grid stands (grid: the LightProbeGrid, follow: it fades at its sides). */
export function cacheFrame(ch, cam, grid, follow) {
  const U = ch.lcU; if (!U) return;
  U.invProj.value.copy(cam.projectionMatrixInverse); U.camWorld.value.copy(cam.matrixWorld);
  if (grid) { const bb = grid.boundingBox, r = grid.resolution; U.gMin.value.copy(bb.min); U.gMax.value.copy(bb.max); U.gSp.value.set((bb.max.x - bb.min.x) / r.x, (bb.max.y - bb.min.y) / r.y, (bb.max.z - bb.min.z) / r.z); U.gFade.value = follow ? 1 : 0; }
  else { U.gMin.value.set(1e9, 1e9, 1e9); U.gMax.value.set(-1e9, -1e9, -1e9); }
  U.turn.value.set(Math.random(), Math.random());
}
