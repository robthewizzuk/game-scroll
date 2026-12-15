// The light cache (computers: a PC, a Mac, a handheld; WebGPU, wherever rays are traced): how much bounced light reaches
// each patch of surface in the whole world, kept in one table on the graphics chip, so light that has bounced off a wall
// lights what is far from the camera, behind it and in reflections, not only the small grid of probes round the camera
// (hd3d-gpu-bounce.js). After NVIDIA's SHaRC (spatially hashed radiance cache), with no learning in it.
//
// The table: a patch is a cell of the world, small near the camera and twice as big each time the distance doubles (a
// thirty-second of the distance, from a quarter of a metre), and one of six facings (which way its surface faces most:
// the two sides of a wall are two patches, so light doesn't come through it). A patch's place in the table is a hash of
// its cell, its size and its facing; it holds the light reaching it from all round (irradiance: the sky it can see and
// the light off everything else, not the sun's or the lamps' own) and how many rays have told it so.
//
// Each frame (one compute pass on the chip, then a second that settles the table):
//   - rays from the camera: three in four spread over the screen (a new spread each frame, so over the frames every
//     part of it is tried), the rest in every direction, for what is behind and beside the camera;
//   - where one meets a surface the table counts, a second ray goes off it in a direction picked as diffuse light
//     comes in; what that one meets is lit as a traced reflection's unseen hit is (the sun through a shadow ray, the
//     nearest lamps, its own glow) with the light all round it from the table, so light bounces on and on over the
//     frames; one that meets nothing brings the sky's light that way;
//   - its light goes into the patch the first ray met; the second pass takes each patch's rays this frame into what
//     it held (the newest count more; after the lights change, only the last few) and forgets patches no ray
//     has met for a while.
// Read by: traced reflections' hits the camera can't see, the bounce grid's rays (where they leave the grid), and the
// screen (v.liveBounce 'traced': past the grid, four reads a pixel across its patch and the next, jittered each frame so
// the upscaler's history blends patches together). What is read for a picture only ever adds to the sky's light every
// material has: what bounced off other things, where it is more than the sky the place can't see (a material seen by
// the camera can't give its sky light back, and a reflection has to agree with it). Inside the table the light is what
// really arrives, so a closed room doesn't fill with light bounced round from a sky it can't see.
// Guards: a ray that meets the back of something after leaving a surface says that surface is pressed against or inside
// something: it tells nothing (light doesn't leak in from under a wall). Moving things (cars, doors, people) neither
// write nor read it: a patch is a place in the world and a car leaves it, so they keep the light they had before, and
// leave no trail of their own light behind them.
// Kit use only (hd3d.js makes it and decides when; this file loads with the ray tracing part).
import { StorageBufferAttribute, RenderTarget, FloatType, RGBAFormat, NearestFilter, NodeMaterial, QuadMesh, RendererUtils, Vector2, Vector3, Vector4, Matrix4 } from 'three/webgpu';
import {
  Fn, wgslFn, storage, uniform, vec2, vec3, vec4, uint, int, float, If, Loop, Break, select, max, min, clamp, floor, log2, exp2, abs, length,
  normalize, dot, cross, sqrt, cos, sin, fract, mix, instanceIndex, atomicLoad, atomicStore, atomicAdd, atomicMax, packHalf2x16, unpackHalf2x16,
  pmremTexture, texture, uv, getViewPosition, interleavedGradientNoise, screenCoordinate, smoothstep, property, outputStruct, ivec2,
} from 'three/tsl';
import { hitShader, skyAround } from './hd3d-gpu-trace.js';
import { ORIGIN } from './origin.js';

const ORG = uniform(ORIGIN);
// BASE: the smallest patch (m); LOD: a patch's size as a share of its distance from the camera; LEVELS: the most doublings;
// PROBE: places tried in the table for a patch; MAXN: rays a patch counts before each new one counts the same share
// (while the lights stay as they were: when they change, every patch counts FAST_N rays at most for FAST frames, then
// its cap grows back, so its next rays count most);
// SURE: rays for a patch's light to count whole when read; STALE: frames a patch is kept with no ray meeting it;
// EMAX: the most a ray may bring (a stray bright speck can't light a patch for seconds); FX: fixed point for the adds;
// GATHER: how far the second ray looks (m); FRUSTUM: the share of rays spread over the screen
const BASE = .25, LOD = 1 / 32, LEVELS = 14, PROBE = 8, MAXN = 64, SURE = 3, STALE = 900, EMAX = 48, FX = 512, GATHER = 60, FRUSTUM = .75;
// AWAY_COS: the cosine past which a spot is off to the side of the view; AWAY: doublings more there
const AWAY_COS = .35, AWAY = 2;
// TAPS: reads a pixel past the grid takes of the table; SPREAD: how far apart, in patches
const TAPS = 4, SPREAD = 2;
// FAST_N, FAST: after the lights change, rays a patch counts at most, for how many frames; OLD: the age word's mark for a
// patch no ray has met since
const FAST_N = 4, FAST = 30, OLD = 0x80000000;
const R2 = [.7548776662, .5698402910];   // (Roberts' R2: points spread evenly however many are taken)
// a 32 bit hash (PCG, after Jarzynski and Olano)
const HASH = wgslFn('fn gsCacheHash( v: u32 ) -> u32 { let s = v * 747796405u + 2891336453u; let w = ( ( s >> ( ( s >> 28u ) + 4u ) ) ^ s ) * 277803737u; return ( w >> 22u ) ^ w; }');
const hsh = v => HASH({ v });
let IDS = 0, RS;
const Q = new QuadMesh();

/** Which way a surface faces most: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z (a node). */
const faceOf = n => {
  const a = abs(n);
  return select(a.x.greaterThanEqual(a.y).and(a.x.greaterThanEqual(a.z)), select(n.x.greaterThan(0), uint(0), uint(1)),
    select(a.y.greaterThanEqual(a.z), select(n.y.greaterThan(0), uint(2), uint(3)), select(n.z.greaterThan(0), uint(4), uint(5))));
};
/**
 * The doublings of a patch at a spot (a float node): by its distance from the camera, and AWAY more off to the sides and
 * behind it (fwd: the way the camera looks), where only reflections and bounce read it and fewer rays go: patches four
 * times as wide there are told sixteen times as often.
 */
const levelAt = (Pw, cam, fwd) => {
  const v = Pw.sub(cam), d = length(v);
  return clamp(floor(log2(max(d.mul(LOD / BASE), 1))).add(select(dot(v, fwd).lessThan(d.mul(AWAY_COS)), float(AWAY), float(0))), 0, LEVELS);
};
/** How wide a patch is d metres from the camera (away: off to the side of the view or behind it): levelAt's sizes, for tests and pages. */
export function patchSize(d, away = false) { return BASE * 2 ** Math.min(LEVELS, Math.max(0, Math.floor(Math.log2(Math.max(d * LOD / BASE, 1)))) + (away ? AWAY : 0)); }
/** A patch's first place in the table and the number that says a place is its own (never 0: an empty place). */
// (the spot is taken half a patch out from its surface first, along the way it faces: a wall on a patch's edge, as walls
// on round numbers are, would otherwise fall into one patch or the next by rounding, splitting its rays and its reads
// between two; and the two sides of a thin wall move apart)
function keyOf(Pw, lv, face, mask) {
  const w = exp2(lv).mul(BASE), ax = face.div(uint(2)), out = select(face.bitAnd(uint(1)).equal(uint(0)), float(.5), float(-.5)).mul(w);
  const q = Pw.add(vec3(select(ax.equal(uint(0)), out, float(0)), select(ax.equal(uint(1)), out, float(0)), select(ax.equal(uint(2)), out, float(0)))).div(w).floor(), qi = vec3(q).toVar();
  const h = hsh(uint(int(qi.x)).add(hsh(uint(int(qi.y)).add(hsh(uint(int(qi.z)).add(hsh(uint(lv).mul(8).add(face)))))))).toVar();
  return { at: h.bitAnd(uint(mask)), check: hsh(h.bitXor(uint(0x5bd1e995))).bitOr(uint(1)) };
}

export class LightCache {
  /**
   * r: the renderer. cells: places in the table (a power of two; 16 bytes each, and 16 more while it runs); rays: rays
   * from the camera a frame (each brings a second ray and a shadow ray).
   */
  constructor(r, { cells = 1 << 18, rays = 8192 } = {}) {
    const N = 1 << Math.round(Math.log2(Math.max(1024, cells))), K = Math.max(256, Math.round(rays)), RW = 128, RH = Math.ceil(K / RW);
    Object.assign(this, { r, N, K, RW, RH, id: ++IDS, gen: -1, failed: false, trial: 0, frames: 0 });
    // this frame's rays, a pixel each (rays a multiple of 128: a whole number of rows)
    this.rays = new RenderTarget(RW, RH, { type: FloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false, generateMipmaps: false, count: 2 });
    this.rays.gsPart = 'light cache';
    // the table: a place is four words, the number that says whose it is (0: empty), the light (red and green as two
    // halves), the light (blue) and the rays it counts, and how many frames since a ray last met it
    this.ent = new StorageBufferAttribute(new Uint32Array(N * 4), 1);
    // this frame's rays, added up: red, green, blue (fixed point) and how many
    this.acc = new StorageBufferAttribute(new Uint32Array(N * 4), 1);
    this.Er = storage(this.ent, 'uint', N * 4).toReadOnly().setName('gs_cache_read');
    this.Ea = storage(this.ent, 'uint', N * 4).toAtomic().setName('gs_cache');
    this.Aa = storage(this.acc, 'uint', N * 4).toAtomic().setName('gs_cache_add');
    this.U = {
      cam: uniform(new Vector3()), fwd: uniform(new Vector3(0, 0, -1)), invProj: uniform(new Matrix4()), camRot: uniform(new Matrix4()),
      turn: uniform(new Vector4()), seed: uniform(0, 'uint'), cap: uniform(MAXN), drop: uniform(0),
    };
    this.sig = null;
    this.info = { cells: N, rays: K, frames: 0, mb: +(N * 32 / 1048576).toFixed(1) };
  }
  /**
   * The light the table holds for a spot, as a node: rgb the light reaching it (irradiance, the sky's own left out), a
   * how sure it is (0: nothing known, 1: enough rays). Pw: the spot in the world's own numbers; n: its surface's facing
   * (toward where it is seen from); jit: a vec3 node of numbers in -0.5..0.5 to move the spot across its patch by (null:
   * not moved). For any shader: compute passes read the table as the pass that fills it does (own: true); fresh: a patch
   * no ray has met since the lights changed counts as unknown (the table's own rays).
   */
  read(Pw, n, jit = null, own = false, fresh = false) {
    const U = this.U, E = own ? this.Ea : this.Er, word = i => (own ? atomicLoad(E.element(i)) : E.element(i));
    const lv = levelAt(Pw, U.cam, U.fwd).toVar();
    let P = Pw;
    if (jit) { const j = jit.sub(n.mul(dot(jit, n))); P = Pw.add(j.mul(exp2(lv).mul(BASE))); }   // (across the patch, not off its surface)
    const { at, check } = keyOf(P, lv, faceOf(n), this.N - 1), out = vec4(0).toVar(), base = at.toVar(), want = check.toVar();
    Loop(PROBE, ({ i }) => {
      const s = base.add(uint(i)).bitAnd(uint(this.N - 1)).mul(4).toVar();
      If(word(s).equal(want), () => {
        const a = unpackHalf2x16(word(s.add(1))), b = unpackHalf2x16(word(s.add(2)));
        // (the table's own rays take nothing from a patch no ray has met since the lights changed: what it holds is the old
        // light, and light bounced on from it would keep the old light going round for seconds)
        const sure = min(b.y.div(SURE), 1);
        out.assign(vec4(a.x, a.y, b.x, fresh ? select(word(s.add(3)).bitAnd(uint(OLD)).notEqual(uint(0)), float(0), sure) : sure));
        Break();
      });
    });
    return out;
  }
  /**
   * The light all round a hit (hitShader's ambient): what the table holds, where it knows; sky is what every material
   * takes from the sky (skyAround). Read for a picture (own false), the table only ever adds to the sky's light: a
   * material seen by the camera can't take any of its sky light away, and what the camera sees and what a reflection
   * shows must agree; so the light bounced off other things counts, and the sky a place can't see is still counted.
   * Read by the table's own rays (own true), it says what really reaches the spot, so light doesn't go on bouncing
   * round inside a closed room from a sky it can't see.
   */
  ambient(jit = null, own = false) {
    return (Pw, n, sky) => { const c = this.read(Pw, n, jit, false, own); return own ? mix(sky, c.rgb, c.a) : sky.add(max(c.rgb.sub(sky), 0).mul(c.a)); };
  }
  // the passes, made again when the tracer's lists on the chip are made anew
  build(tr) {
    this.dispose(true);
    const { N, K, U, Ea, Aa, RW } = this, L = this.L = tr.U, S = tr.S, pal = texture(tr.pal), envs = this.envs = [];
    const envAt = (dir, rough) => { const e = pmremTexture(this.envTex, dir, rough); envs.push(e); return e.rgb.mul(L.envI); };
    const shade = hitShader(L, S, pal, envAt, null, null, this.ambient(null, true));
    const KF = Math.round(K * FRUSTUM);
    const rnd = (i, k) => float(hsh(uint(i).mul(8).add(uint(k)).add(U.seed))).mul(1 / 4294967296);
    // rays from the camera, a pixel each, each to a patch, lit by a second ray from it: [0] where it met the patch (in the
    // world's own numbers) and which way the patch faces (-1: nothing to add), [1] the light the second ray brought
    // (a pass of pixels, not of compute: the sky's light is read as the bounce grid's rays read it)
    const o0 = property('vec4'), o1 = property('vec4');
    this.rayMat = new NodeMaterial(); this.rayMat.name = 'Light cache rays';
    this.rayMat.colorNode = Fn(() => {
      const i = int(screenCoordinate.x).add(int(screenCoordinate.y).mul(RW)), fi = float(i);
      o0.assign(vec4(0, 0, 0, -1)); o1.assign(vec4(0));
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
            // (what it met, lit as a reflection's hit is, with the light all round it from the table where it knows: so light
            // goes on bouncing over the frames; not on moving things)
            const Y = O.add(d2.mul(gn.w)).toVar();
            e.assign(min(shade(Y.sub(ORG), gn.xyz, gl.xyz, gl.w, d2, G3.y.lessThan(.5)).mul(Math.PI), vec3(EMAX)));
          }).Else(() => {
            // (out to the sky: the sky's light that way, the hemisphere's and the environment's)
            e.assign(select(d2.y.greaterThan(0), L.sky, L.ground).add(envAt(d2, float(.5)).mul(Math.PI)));
          });
          o0.assign(vec4(X, float(faceOf(n)))); o1.assign(vec4(e, 1));
        });
      });
      return o0;
    })();
    this.rayMat.outputNode = outputStruct(o0, o1);
    const hitsN = texture(this.rays.textures[0]), litN = texture(this.rays.textures[1]);
    // each ray's light into its patch's place: the one it has, else the first empty one taken
    this.store = Fn(() => {
      const i = int(instanceIndex), px = ivec2(i.mod(RW), i.div(RW)), h = hitsN.load(px).toVar();
      If(i.lessThan(K).and(h.w.greaterThan(-.5)), () => {
        const X = h.xyz, lv = levelAt(X, U.cam, U.fwd), { at, check } = keyOf(X, lv, uint(h.w), N - 1), base = at.toVar(), want = check.toVar(), slot = int(-1).toVar();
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
          const w = uint(slot).mul(4).toVar(), f = litN.load(px).rgb.mul(FX).add(.5);
          atomicAdd(Aa.element(w), uint(f.x)); atomicAdd(Aa.element(w.add(1)), uint(f.y)); atomicAdd(Aa.element(w.add(2)), uint(f.z)); atomicAdd(Aa.element(w.add(3)), uint(1));
        });
      });
    })().compute(this.RW * this.RH).setName('Light cache store');
    // each place: this frame's rays taken into what it held, or a frame older (forgotten after STALE frames)
    this.settle = Fn(() => {
      const s = uint(instanceIndex).mul(4).toVar(), key = atomicLoad(Ea.element(s)).toVar();
      If(key.notEqual(uint(0)), () => {
        const n = atomicLoad(Aa.element(s.add(3))).toVar(), age = atomicLoad(Ea.element(s.add(3))).toVar();
        // (the lights changed: what each patch holds counts as only a few rays' worth for a while, never under SURE, so the
        // picture doesn't dim meanwhile; and it is marked old, for the table's own rays, until a ray meets it again)
        If(U.cap.lessThan(MAXN), () => { const b = unpackHalf2x16(atomicLoad(Ea.element(s.add(2)))); atomicStore(Ea.element(s.add(2)), packHalf2x16(vec2(b.x, min(b.y, U.cap)))); });
        If(U.drop.greaterThan(.5), () => { age.assign(age.bitOr(uint(OLD))); atomicStore(Ea.element(s.add(3)), age); });
        If(n.greaterThan(uint(0)), () => {
          const a = unpackHalf2x16(atomicLoad(Ea.element(s.add(1)))), b = unpackHalf2x16(atomicLoad(Ea.element(s.add(2)))), fn = float(n);
          const now = vec3(float(atomicLoad(Aa.element(s))), float(atomicLoad(Aa.element(s.add(1)))), float(atomicLoad(Aa.element(s.add(2))))).div(fn.mul(FX));
          const cnt = min(b.y.add(fn), MAXN), c = mix(vec3(a.x, a.y, b.x), now, fn.div(cnt)).toVar();
          atomicStore(Ea.element(s.add(1)), packHalf2x16(c.xy)); atomicStore(Ea.element(s.add(2)), packHalf2x16(vec2(c.z, cnt))); atomicStore(Ea.element(s.add(3)), uint(0));
          for (let k = 0; k < 4; k++) atomicStore(Aa.element(s.add(k)), uint(0));
        }).ElseIf(age.bitAnd(uint(OLD - 1)).greaterThan(uint(STALE)), () => {
          for (let k = 0; k < 4; k++) atomicStore(Ea.element(s.add(k)), uint(0));
        }).Else(() => { atomicStore(Ea.element(s.add(3)), age.add(1)); });
      });
    })().compute(N).setName('Light cache settle');
    this.store.gsPart = this.settle.gsPart = 'light cache';
    this.list = [this.store, this.settle];
    this.gen = tr.gen; this.trId = tr.id; this.trial = 6;
  }
  /**
   * Once a frame, after the tracer's frame (its lists and lights this frame's) and before anything reads the table.
   * cam: the camera (its matrices up to date); env: the scene's environment. Returns false when it can't run.
   */
  frame(tr, cam, env) {
    if (this.failed || !tr?.ready || !env) return false;
    this.envTex = env;
    if (this.gen !== tr.gen || this.trId !== tr.id || !this.rayMat) this.build(tr);
    for (const n of this.envs) if (n.value !== env) n.value = env;
    const U = this.U;
    cam.getWorldPosition(U.cam.value).add(ORIGIN);
    U.invProj.value.copy(cam.projectionMatrixInverse); U.camRot.value.copy(cam.matrixWorld); cam.getWorldDirection(U.fwd.value);
    U.turn.value.set(Math.random(), Math.random(), Math.random(), Math.random()); U.seed.value = (Math.random() * 4294967295) >>> 0;
    const ch = this.changed(tr.U); U.drop.value = ch ? 1 : 0; if (ch) this.info.drops = (this.info.drops || 0) + 1;
    this.since = ch ? 0 : (this.since ?? 1e6) + 1;
    U.cap.value = Math.min(MAXN, FAST_N + Math.max(0, this.since - FAST) * 2);
    const r = this.r, run = () => {
      RS = RendererUtils.resetRendererState(r, RS);
      try { r.setRenderTarget(this.rays); Q.material = this.rayMat; Q.name = 'Light cache rays'; Q.render(r); } finally { RendererUtils.restoreRendererState(r, RS); }
      r.compute(this.list);
    };
    const dev = this.trial > 0 ? r.backend?.device : null;
    if (dev?.pushErrorScope) {
      this.trial--; dev.pushErrorScope('validation');
      try { run(); } finally { dev.popErrorScope().then(e => { if (e) this.fail(e); }, () => {}); }
    } else run();
    this.info.frames = ++this.frames;
    return true;
  }
  // have the lights changed since the table last settled to them? (the sun's colour, strength or way, the sky's:
  // by more than a few percent; a sun turning a step at a time, HD.sunStep, counts at each step)
  changed(L) {
    // (not the lamps: the nearest few are the ones a hit is lit by, and which they are changes as the camera moves)
    const lum = c => .2126 * c.r + .7152 * c.g + .0722 * c.b, a = [lum(L.sunCol.value), lum(L.sky.value) + lum(L.ground.value), L.envI.value];
    const d = L.sunDir.value, was = this.sig;
    this.sig = { a, d: d.clone() };
    if (!was) return false;
    for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - was.a[i]) > .08 * Math.max(Math.abs(a[i]), Math.abs(was.a[i]), 1e-3)) return true;
    return d.dot(was.d) < .9995;
  }
  /** Tests: how many places hold a patch, and how many of those have light (read back from the chip). */
  async count() {
    const a = new Uint32Array(await this.r.getArrayBufferAsync(this.ent));
    let used = 0, lit = 0;
    let met = 0, old = 0;
    for (let s = 0; s < a.length; s += 4) if (a[s]) { used++; if (a[s + 1] & 0x7fff || a[s + 2] & 0x7fff) lit++; if ((a[s + 3] & 0x7fffffff) < 2) met++; if (a[s + 3] & 0x80000000) old++; }
    return { used, lit, of: this.N, met, old };
  }
  fail(e) { this.failed = true; console.warn('[gs] light cache stopped: ' + (e?.message || e)); }
  dispose(keep = false) {
    if (Q.material === this.rayMat) Q.material = null;
    this.rayMat?.dispose(); this.store?.dispose?.(); this.settle?.dispose?.(); this.rayMat = this.store = this.settle = null; this.list = null;
    // The storage attributes own two buffers, separate from the target.
    // Shader rebuilds keep the table. Card removal and device changes do not.
    if (!keep && !this.dead) {
      this.dead = this.failed = true;
      this.ent.dispose(); this.acc.dispose(); this.rays.dispose();
      this.envTex = this.envs = this.L = null;
    }
  }
}

/** Can this chip read the table where a traced reflection's pixels are drawn? (The tracer's four lists and the table.) */
export function cacheFits(r) {
  const l = r.backend?.device?.limits; if (!l) return false;
  return Math.min(l.maxStorageBuffersInFragmentStage ?? l.maxStorageBuffersPerShaderStage ?? 0, l.maxStorageBuffersPerShaderStage ?? 0) >= 6;
}

/* ---------- bounce light on the screen, past the grid ---------- */
// (v.liveBounce 'traced', where the light cache runs: hd3d-gpu.js builds it as the bounce light's stage, giOn 'cache')
// Each pixel's own patch and its neighbours, read at places jittered across them each frame (four reads, weighed by how
// sure each is; the upscaler's history blends what is left), where the camera's grid of probes doesn't reach: outside
// its box, and over its last step at a side it
// fades out at (a grid that follows the camera). Its light, as three's materials take a grid's: by the surface's colour.
/** The scene's colour with the table's bounce light added past the grid (a node). */
export function cacheStage(ch, sp, C, cache, giK) {
  const U = ch.lcU = { invProj: uniform(new Matrix4()), camWorld: uniform(new Matrix4()), gMin: uniform(new Vector3(1e9, 1e9, 1e9)), gMax: uniform(new Vector3(-1e9, -1e9, -1e9)), gSp: uniform(new Vector3(1, 1, 1)), gFade: uniform(0), turn: uniform(new Vector2()) };
  const dT = sp.getTextureNode('depth'), nT = ch.nrmN, dif = sp.getTextureNode('diffuse'), L = cache.L, envs = ch.lcEnvs = [];
  const envAt = (dir, rough) => { const n = pmremTexture(ch.scene.environment, dir, rough); envs.push(n); return n.rgb.mul(L.envI); };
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
        const sc = screenCoordinate.xy, j0 = fract(vec3(interleavedGradientNoise(sc), interleavedGradientNoise(sc.add(vec2(47.3, 11.9))), interleavedGradientNoise(sc.add(vec2(13.1, 71.7)))).add(vec3(U.turn, U.turn.x.add(U.turn.y)))).toVar();
        // (TAPS reads spread over a patch either way, each patch's light weighed by how sure it is: neighbouring patches
        // blend, and one patch's own noise is shared out, so far walls show no grain even before the upscaler's history)
        const sum = vec4(0).toVar(), Pw = wp.add(ORG).toVar();
        for (let k = 0; k < TAPS; k++) {
          const e = cache.read(Pw, nw, fract(j0.add(vec3(R2[0] * k, R2[1] * k, (R2[0] + R2[1]) * k))).sub(.5).mul(SPREAD));
          sum.addAssign(vec4(e.rgb.mul(e.a), e.a));
        }
        // (what bounced off other things: what the table says arrives, over the sky's light the material has already)
        const more = max(sum.rgb.div(max(sum.a, 1e-4)).sub(skyAround(L, envAt, nw)), 0).mul(sum.a.div(TAPS));
        out.addAssign(a.mul(more).mul(giK.mul(w).mul(1 / Math.PI)));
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
  const e = ch.scene.environment; if (e) for (const n of ch.lcEnvs || []) if (n.value !== e) n.value = e;
}
