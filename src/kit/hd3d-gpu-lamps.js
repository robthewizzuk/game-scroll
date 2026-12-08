// Every lamp lights the scene (WebGPU, where the level is traced: the best computers and games handhelds).
//
// The pool of real lights (lamps.js) lights the nearest few dozen lamps of a frame, and only the nearest that ask for
// one have a shadow; a reflection's ray lit what it hit by the nearest 8, with no shadows at all. Here every lamp spot a
// game places (street lamps, neon tubes, shop signs, headlights, flashes) and every lamp of the scene goes into one list
// on the graphics chip, and a grid over the ground says which of them reach each patch of it. A point picks one lamp
// of the ones that reach it, at random but by how much light each would give it (resampled importance sampling: a few
// at random, each weighed by its light there, one of them kept by its weight), and sends one ray to it through the
// traced copy of the level for its shadow. The light of the one lamp, weighed by how likely it was to be picked, is
// on average the light of them all.
//
//   - what a traced ray hits (reflections the camera can't see, the bounce light's probes: hd3d-gpu-trace.js
//     hitShader) is lit by one lamp picked this way, with its shadow, in place of the nearest 8 with none. Ray
//     Regeneration and the probes' own averaging smooth what one lamp a frame leaves.
//   - what the camera sees (lampStage, below) is lit by ReSTIR (Bitterli et al. 2020, "Spatiotemporal reservoir
//     resampling for real-time ray tracing with dynamic direct lighting"): each pixel, at half size, keeps the lamp
//     it picked (its reservoir) from frame to frame, takes the one its pixel had last frame and those of a few
//     neighbours on the same surface into the draw by their weights, and sends one shadow ray to the lamp it keeps.
//     So the picks of many frames and many pixels count, for one ray a pixel. What it adds is only what the pool's
//     lights leave out: the light of the lamps they don't light (further off, or past their number), the share of a
//     lamp fading in or out, and the shadows of the lamps they light without one (the light they put where the ray
//     finds the way blocked is taken off again). The lamps with a shadow of their own (a slot of the atlas) keep it.
//     What each pixel finds is then averaged over the frames before it (found again where it was), and laid on the
//     picture at its full size by the pixel's own colour.
// Kit use only (hd3d-gpu-trace.js builds both; hd3d.js decides when).
import { StorageBufferAttribute, Vector2, Vector3, Vector4, Matrix4, Color, FloatType, RenderTarget, Node, NodeMaterial, QuadMesh, RendererUtils, NodeUpdateType } from 'three/webgpu';
import { storage, uniform, uv, rtt, Fn, vec2, vec3, vec4, float, int, ivec2, max, min, abs, dot, normalize, length, clamp, floor, If, Loop, select, texture, getViewPosition, screenCoordinate, interleavedGradientNoise, fract, cos, sin, passTexture, context, property, outputStruct } from 'three/tsl';
import { wgslTagFn } from 'three-mesh-bvh/src/webgpu/nodes/WGSLTagFnNode.js';
import { ORIGIN } from './origin.js';
import { noDepth } from './depth-gpu.js';
import { lampFlick, lampPictureMean, lampShare } from './lamps.js';

// MAX: lamps in the list (the nearest, past that); REC: four-number rows a lamp; GN: the grid's cells a side, CELL: metres
// a cell (40 x 8 m: 320 m round the camera; a point further off has no lamp light); IDX: the most lamp numbers the grid
// lists (a lamp is listed in every cell its light reaches); MC: the lamps a point weighs at random (all of them where its
// cell lists no more); FAR_REACH: how far a lamp with no reach of its own (three's distance 0) is listed
export const MAX = 1024, REC = 5;
const GN = 40, CELL = 8, IDX = 65536, MC = 8, FAR_REACH = 60;
const CELLS_V = GN * GN / 2, IDX0 = CELLS_V, IDX_V = IDX / 4, LIT0 = IDX0 + IDX_V, ALL_V = LIT0 + MAX * REC;
// SHORT: metres a shadow ray stops short of its lamp (a lamp's own head and glass, in the traced copy, are not in its
// way); LIFT: metres a shadow ray starts off the surface (the traced copy is the level made simpler: its surfaces are a
// few centimetres from the drawn ones), and LIFT_FAR more each metre from the camera (depth is less exact further off)
const SHORT = .25, LIFT = .05, LIFT_FAR = .004;
const KIND = { point: 0, cone: 1, tube: 2, rect: 3 };
const SH = [0, 0], V = new Vector3(), W = new Vector3(), Bv = new Vector3(), DOWN = new Vector3(0, -1, 0);
const vec = (d, x, y, z) => (Array.isArray(d) ? V.set(d[0], d[1], d[2]) : V.set(d.x ?? x, d.y ?? y, d.z ?? z));

/**
 * The list of every lamp on the chip and the grid over it, made again each frame (hd3d.js traceLights hands it the
 * frame's lamp spots, the pool and the scene's other lights). A lamp keeps its place in the list while it stays, so a
 * pixel's pick from last frame still names it.
 */
export class LampList {
  constructor() {
    this.attr = new StorageBufferAttribute(new Float32Array(ALL_V * 4), 4);
    this.F = this.attr.array; this.cnt = new Uint32Array(GN * GN); this.at = new Uint32Array(GN * GN);
    this.node = storage(this.attr, 'vec4', ALL_V).toReadOnly().setName('gs_lamps');
    // the grid: its corner (x, z, in the drawing's numbers), cells a metre, cells a side; and the frame (for the picks' noise)
    this.U = { grid: uniform(new Vector4(0, 0, 1 / CELL, GN)), frame: uniform(0), n: uniform(0) };
    this.slots = new Map(); this.free = []; this.top = 0; this.seen = new Set(); this.n = 0; this.listed = 0; this.f = 0;
    this.info = { lamps: 0, listed: 0, cut: 0, pool: 0, shadowed: 0 };
    this.fns = null;
  }
  /** A place in the list for a spot or a light (the one it had last frame, while it stays). */
  slot(k) {
    let i = this.slots.get(k);
    if (i == null) { i = this.free.length ? this.free.pop() : this.top < MAX ? this.top++ : -1; if (i < 0) return -1; this.slots.set(k, i); }
    this.seen.add(k); return i;
  }
  /**
   * m: hd3d.js traceLights' frame: m.spots (every lamp spot placed this frame), m.pool (the view's lamp pool), m.extra
   * (the scene's other point and spot lights, lit as they are), m.cam (the camera, in the drawing's numbers).
   */
  update(m) {
    const F = this.F, ox = ORIGIN.x, oy = ORIGIN.y, oz = ORIGIN.z, t = m.pool?.t ?? 0;
    this.seen.clear(); this.f++; this.U.frame.value = this.f % 65521;
    let shown = 0, cut = 0, pool = 0, shad = 0;
    const put = (i, px, py, pz, reach, r, g, b, decay, kind, ax, ay, az, bx, by, bz, ha, hb, c0, c1, share) => {
      const o = (LIT0 + i * REC) * 4;
      F[o] = px; F[o + 1] = py; F[o + 2] = pz; F[o + 3] = reach;
      F[o + 4] = r; F[o + 5] = g; F[o + 6] = b; F[o + 7] = decay;
      F[o + 8] = ax; F[o + 9] = ay; F[o + 10] = az; F[o + 11] = kind;
      F[o + 12] = bx; F[o + 13] = by; F[o + 14] = bz; F[o + 15] = ha;
      F[o + 16] = hb; F[o + 17] = c0; F[o + 18] = c1; F[o + 19] = share;
    };
    // the nearest MAX, where there are more (rare: a city lists the lamps within 70 m)
    const cam = m.cam, spots = m.spots || [];
    let list = spots;
    if (spots.length + (m.extra?.length || 0) > MAX) {
      list = (this._near ||= []); list.length = 0; for (const s of spots) if (s.i !== 0) list.push(s);
      list.sort((a, b) => ((a.x - ox - cam.x) ** 2 + (a.z - oz - cam.z) ** 2) - ((b.x - ox - cam.x) ** 2 + (b.z - oz - cam.z) ** 2));
      if (list.length > MAX - (m.extra?.length || 0)) { cut = list.length - MAX + (m.extra?.length || 0); list.length = Math.max(0, MAX - (m.extra?.length || 0)); }
    }
    const dist = m.pool?.dist ?? 7;
    for (let j = 0; j < list.length; j++) {
      const s = list[j]; if (s.i === 0) continue;
      const i = this.slot(s); if (i < 0) { cut++; continue; }
      lampShare(m.pool, s, SH); if (SH[0] > 0) pool++; if (SH[1]) shad++;
      const k = (s.i ?? 6) * lampFlick(s, t), reach = s.reach ?? dist, c = col(s);
      let r = c.r * k, g = c.g * k, b = c.b * k;
      const mean = s.rect && s.picture ? lampPictureMean(s) : null; if (mean) { r *= mean[0]; g *= mean[1]; b *= mean[2]; }
      const share = SH[0] + 2 * SH[1], px = s.x - ox, py = s.y - oy, pz = s.z - oz;
      if (s.tube) {
        vec(s.tube, s.x, s.y, s.z); const mx = (s.x + V.x) / 2, my = (s.y + V.y) / 2, mz = (s.z + V.z) / 2;
        W.set(V.x - s.x, V.y - s.y, V.z - s.z); const ha = W.length() / 2; if (ha > 0) W.divideScalar(ha * 2);
        put(i, mx - ox, my - oy, mz - oz, reach, r, g, b, s.decay ?? 1.6, KIND.tube, W.x, W.y, W.z, 0, 0, 0, ha, 0, 0, 0, share);
      } else if (s.rect) {
        // a sign: its face's sideways (a) and upward (b) edges, as the pool's light has them (lamps.js place)
        const R = s.rect; W.copy(vec(R.normal || [0, 0, 1], 0, 0, 1)).normalize();
        Bv.set(0, 1, 0); if (Math.abs(W.y) > .9) Bv.set(0, 0, -1);
        V.crossVectors(Bv, W).normalize(); Bv.crossVectors(W, V).normalize();
        put(i, px, py, pz, reach, r, g, b, s.decay ?? 1.6, KIND.rect, V.x, V.y, V.z, Bv.x, Bv.y, Bv.z, (R.w ?? 1) / 2, (R.h ?? 1) / 2, 0, 0, share);
      } else if (s.dir) {
        vec(s.dir, 0, -1, 0).normalize(); const a = Math.min(1.45, s.angle ?? .6), soft = s.soft ?? .45;
        put(i, px, py, pz, reach, r, g, b, s.decay ?? 1.6, KIND.cone, V.x, V.y, V.z, 0, 0, 0, 0, 0, Math.cos(a), Math.cos(a * (1 - soft)), share);
      } else put(i, px, py, pz, reach, r, g, b, s.decay ?? 1.6, KIND.point, 0, -1, 0, 0, 0, 0, 0, 0, -1, 1, share);
      shown++;
    }
    // the scene's other lamps (a game's own point and spot lights, not the pool's): lit by three without shadows
    for (const o of m.extra || []) {
      const i = this.slot(o); if (i < 0) { cut++; continue; }
      o.getWorldPosition(V); const k = o.intensity, c = o.color;
      if (o.isSpotLight) {
        o.target.getWorldPosition(W).sub(V).normalize(); const p = o.penumbra || 0;
        put(i, V.x, V.y, V.z, o.distance || 0, c.r * k, c.g * k, c.b * k, o.decay ?? 2, KIND.cone, W.x, W.y, W.z, 0, 0, 0, 0, 0, Math.cos(o.angle), Math.cos(o.angle * (1 - p)), 1);
      } else put(i, V.x, V.y, V.z, o.distance || 0, c.r * k, c.g * k, c.b * k, o.decay ?? 2, KIND.point, 0, -1, 0, 0, 0, 0, 0, 0, -1, 1, 1);
      shown++;
    }
    // what left the list: its place freed, its light out (a pixel that still holds it finds no light there)
    for (const [k, i] of this.slots) if (!this.seen.has(k)) { this.slots.delete(k); this.free.push(i); F[(LIT0 + i * REC) * 4 + 4] = F[(LIT0 + i * REC) * 4 + 5] = F[(LIT0 + i * REC) * 4 + 6] = 0; F[(LIT0 + i * REC) * 4 + 19] = 0; }
    this.grid(cam);
    Object.assign(this.info, { lamps: shown, listed: this.listed, cut, pool, shadowed: shad });
    this.n = shown;
    this.U.n.value = shown;
  }
  // which lamps reach each cell: counted, then laid out cell by cell (each cell's start and count, two cells a row)
  grid(cam) {
    const F = this.F, cnt = this.cnt, at = this.at, U = this.U.grid.value;
    const x0 = (Math.floor(cam.x / CELL) - GN / 2) * CELL, z0 = (Math.floor(cam.z / CELL) - GN / 2) * CELL;
    U.set(x0, z0, 1 / CELL, GN);
    cnt.fill(0);
    const span = (i, fn) => {
      const o = (LIT0 + i * REC) * 4; if (F[o + 4] + F[o + 5] + F[o + 6] <= 0) return;
      const kind = F[o + 11], reach = (F[o + 3] > 0 ? F[o + 3] : FAR_REACH) + (kind === KIND.tube ? F[o + 15] : kind === KIND.rect ? Math.hypot(F[o + 15], F[o + 16]) : 0);
      const cx = (F[o] - x0) / CELL, cz = (F[o + 2] - z0) / CELL, rc = reach / CELL, r2 = rc * rc;
      const a0 = Math.max(0, Math.floor(cx - rc)), a1 = Math.min(GN - 1, Math.floor(cx + rc)), b0 = Math.max(0, Math.floor(cz - rc)), b1 = Math.min(GN - 1, Math.floor(cz + rc));
      for (let b = b0; b <= b1; b++) {
        const dz = cz < b ? b - cz : cz > b + 1 ? cz - b - 1 : 0;
        for (let a = a0; a <= a1; a++) { const dx = cx < a ? a - cx : cx > a + 1 ? cx - a - 1 : 0; if (dx * dx + dz * dz <= r2) fn(b * GN + a); }
      }
    };
    const used = [...this.slots.values()];
    for (const i of used) span(i, c => { cnt[c]++; });
    let sum = 0;
    for (let c = 0; c < GN * GN; c++) { const n = Math.min(cnt[c], IDX - sum); at[c] = sum; F[(c >> 1) * 4 + (c & 1) * 2] = sum; F[(c >> 1) * 4 + (c & 1) * 2 + 1] = n; sum += n; cnt[c] = 0; }
    for (const i of used) span(i, c => { const k = cnt[c]; if (k < F[(c >> 1) * 4 + (c & 1) * 2 + 1]) { F[(IDX0 * 4) + at[c] + k] = i; cnt[c] = k + 1; } });
    this.listed = sum;
    // (only what is used goes to the chip: the cells, the numbers listed, the lamps)
    const A = this.attr; A.clearUpdateRanges(); A.addUpdateRange(0, IDX0 * 4 + Math.ceil(sum / 4) * 4); A.addUpdateRange(LIT0 * 4, this.top * REC * 4); A.needsUpdate = true;
  }
  /**
   * The shader functions (made once for a traced level's walk S: its clear(ro, rd, far)). hit(P, n, q): the lamps'
   * light at a spot a ray hit (P where the drawing has it, n its facing, q this pixel and frame for the noise),
   * shadowed: the light reaching it, before its colour (irradiance, as hitShader adds it up).
   */
  shaders(S) {
    if (this.fns?.S === S) return this.fns;
    const LB = this.node;
    const hash = wgslTagFn/* wgsl */`
      fn gsLampHash( x: u32 ) -> u32 {
        let s = x * 747796405u + 2891336453u;
        let w = ( ( s >> ( ( s >> 28u ) + 4u ) ) ^ s ) * 277803737u;
        return ( w >> 22u ) ^ w;
      }
    `;
    // a cell's start and count in the list of lamp numbers (0, 0 off the grid)
    const cell = wgslTagFn/* wgsl */`
      fn gsLampCell( p: vec3f, g: vec4f ) -> vec2f {
        let c = floor( ( p.xz - g.xy ) * g.z );
        if ( c.x < 0.0 || c.y < 0.0 || c.x >= g.w || c.y >= g.w ) { return vec2f( 0.0 ); }
        let k = u32( c.y * g.w + c.x );
        let v = ${ LB }[ k >> 1u ];
        if ( ( k & 1u ) == 1u ) { return v.zw; }
        return v.xy;
      }
    `;
    const of = wgslTagFn/* wgsl */`
      fn gsLampOf( j: u32 ) -> u32 {
        let v = ${ LB }[ ${ IDX0 }u + ( j >> 2u ) ];
        let r = j & 3u;
        var x = v.x;
        if ( r == 1u ) { x = v.y; } else if ( r == 2u ) { x = v.z; } else if ( r == 3u ) { x = v.w; }
        return u32( x );
      }
    `;
    // a lamp's light reaching a point (its facing n), unshadowed, as the pool's lights give it (three's falloff,
    // fading to nothing at the lamp's reach; a spot's cone; a tube or sign from its nearest point, a sign from its
    // front only, never nearer than 20 cm)
    const at = wgslTagFn/* wgsl */`
      fn gsLampE( li: u32, p: vec3f, n: vec3f ) -> vec3f {
        let b = ${ LIT0 }u + li * ${ REC }u;
        let A = ${ LB }[ b ]; let C = ${ LB }[ b + 1u ]; let D = ${ LB }[ b + 2u ]; let B = ${ LB }[ b + 3u ]; let K = ${ LB }[ b + 4u ];
        var d = A.xyz - p;
        var col = C.xyz;
        var far = 0.0;
        if ( D.w > 1.5 ) {
          let a = D.xyz;
          if ( D.w < 2.5 ) {
            d = d + a * clamp( -dot( d, a ), -B.w, B.w );
          } else {
            let nb = cross( a, B.xyz );
            col = col * smoothstep( 0.0, 0.06, dot( -d, nb ) );
            d = d + a * clamp( -dot( d, a ), -B.w, B.w ) + B.xyz * clamp( -dot( d, B.xyz ), -K.x, K.x );
          }
          far = 0.04;
        }
        let dd = dot( d, d );
        let l = d * inverseSqrt( max( dd, 1e-8 ) );
        let ndl = dot( n, l );
        if ( ndl <= 0.0 ) { return vec3f( 0.0 ); }
        let dist = sqrt( dd + far );
        var att = 1.0 / max( pow( dist, C.w ), 0.01 );
        if ( A.w > 0.0 ) { let q = clamp( 1.0 - pow( dist / A.w, 4.0 ), 0.0, 1.0 ); att = att * q * q; }
        if ( D.w > 0.5 && D.w < 1.5 ) { att = att * smoothstep( K.y, K.z, dot( -l, D.xyz ) ); }
        return col * ( att * ndl );
      }
    `;
    // a point of the lamp for its shadow ray (u: two numbers 0..1): along a tube, over a sign's face, or a few
    // centimetres round a bulb (the shadows' edges a little soft, as a real lamp's are)
    const spot = wgslTagFn/* wgsl */`
      fn gsLampAt( li: u32, u: vec2f ) -> vec3f {
        let b = ${ LIT0 }u + li * ${ REC }u;
        let A = ${ LB }[ b ]; let D = ${ LB }[ b + 2u ]; let B = ${ LB }[ b + 3u ]; let K = ${ LB }[ b + 4u ];
        let s = u * 2.0 - 1.0;
        if ( D.w > 2.5 ) { return A.xyz + D.xyz * ( s.x * B.w ) + B.xyz * ( s.y * K.x ); }
        if ( D.w > 1.5 ) { return A.xyz + D.xyz * ( s.x * B.w ); }
        let ph = u.x * 6.2831853; let z = s.y;
        let r = sqrt( max( 1.0 - z * z, 0.0 ) );
        return A.xyz + vec3f( r * cos( ph ), z, r * sin( ph ) ) * 0.06;
      }
    `;
    // the weight a pixel's pick is made by (its light's brightness, less the share the pool's light with a shadow of
    // its own gives already: lampStage)
    const want = wgslTagFn/* wgsl */`
      fn gsLampWant( li: u32, p: vec3f, n: vec3f ) -> f32 {
        let e = ${ at }( li, p, n );
        let s = ${ LB }[ ${ LIT0 }u + li * ${ REC }u + 4u ].w;
        var k = 1.0;
        if ( s >= 1.5 ) { k = 3.0 - s; }
        return dot( e, vec3f( 0.2126, 0.7152, 0.0722 ) ) * k;
      }
    `;
    // is the way from p (lifted off its surface along n) to the lamp's point clear? (1: yes)
    const vis = wgslTagFn/* wgsl */`
      fn gsLampSees( li: u32, p: vec3f, n: vec3f, org: vec3f, lift: f32, u: vec2f ) -> f32 {
        let q = ${ spot }( li, u );
        let o = p + n * lift;
        let d = q - o;
        let len = length( d );
        if ( len < ${ SHORT * 1.5 } ) { return 1.0; }
        let rd = d / len;
        return ${ S.clear }( o + rd * 0.02 + org, rd, len - ${ SHORT } );
      }
    `;
    // a traced hit: one lamp picked from those that reach it (all of them, weighed, where its cell lists no more
    // than MC), its shadow ray, and its light weighed by how likely it was to be picked
    const hit = wgslTagFn/* wgsl */`
      fn gsLampsHit( p: vec3f, n: vec3f, org: vec3f, g: vec4f, q: vec3f ) -> vec3f {
        let c = ${ cell }( p, g );
        let count = u32( c.y );
        if ( count == 0u ) { return vec3f( 0.0 ); }
        let start = u32( c.x );
        var s = ${ hash }( u32( q.x ) * 1973u + u32( q.y ) * 9277u + u32( q.z ) * 26699u + 7u );
        let m = min( count, ${ MC }u );
        var wSum = 0.0; var pick = 0u; var pe = vec3f( 0.0 ); var pw = 0.0;
        for ( var k = 0u; k < m; k++ ) {
          var j = k;
          if ( count > ${ MC }u ) { s = ${ hash }( s ); j = s % count; }
          let li = ${ of }( start + j );
          let e = ${ at }( li, p, n );
          let w = dot( e, vec3f( 0.2126, 0.7152, 0.0722 ) );
          if ( w > 0.0 ) {
            wSum = wSum + w;
            s = ${ hash }( s );
            if ( f32( s ) * 2.3283064e-10 * wSum < w ) { pick = li; pe = e; pw = w; }
          }
        }
        if ( pw <= 0.0 ) { return vec3f( 0.0 ); }
        s = ${ hash }( s ); let u1 = f32( s ) * 2.3283064e-10;
        s = ${ hash }( s ); let u2 = f32( s ) * 2.3283064e-10;
        let v = ${ vis }( pick, p, n, org, 0.05, vec2f( u1, u2 ) );
        // (W = wSum / (M p(pick)) with every candidate's weight taken over its odds, 1 / count: count / m)
        return pe * ( v * wSum / pw * f32( count ) / f32( m ) );
      }
    `;
    // lampStage's first pass: this pixel's own pick (MC of the lamps reaching it, as above, by gsLampWant) with the
    // one it had last frame (prev: its lamp + 1, its weight W, how many picks it stands for M; nothing where x is 0)
    // taken into the draw. Out: the lamp + 1, W, M
    const start = wgslTagFn/* wgsl */`
      fn gsLampsStart( p: vec3f, n: vec3f, g: vec4f, q: vec3f, prev: vec4f ) -> vec4f {
        let c = ${ cell }( p, g );
        let count = u32( c.y );
        let start = u32( c.x );
        var s = ${ hash }( u32( q.x ) * 1973u + u32( q.y ) * 9277u + u32( q.z ) * 26699u + 13u );
        let m = min( count, ${ MC }u );
        var wSum = 0.0; var pick = -1.0; var pw = 0.0;
        for ( var k = 0u; k < m; k++ ) {
          var j = k;
          if ( count > ${ MC }u ) { s = ${ hash }( s ); j = s % count; }
          let li = ${ of }( start + j );
          let w = ${ want }( li, p, n ) * f32( count );
          if ( w > 0.0 ) {
            wSum = wSum + w;
            s = ${ hash }( s );
            if ( f32( s ) * 2.3283064e-10 * wSum < w ) { pick = f32( li ); pw = w / f32( count ); }
          }
        }
        var M = f32( m );
        if ( prev.x > 0.5 ) {
          let li = u32( prev.x - 0.5 );
          let ph = ${ want }( li, p, n );
          let mp = min( prev.z, ${ KEEP_M }.0 * max( M, 1.0 ) );
          let w = ph * prev.y * mp;
          M = M + mp;
          if ( w > 0.0 ) {
            wSum = wSum + w;
            s = ${ hash }( s );
            if ( f32( s ) * 2.3283064e-10 * wSum < w ) { pick = f32( li ); pw = ph; }
          }
        }
        if ( pw <= 0.0 || M <= 0.0 ) { return vec4f( 0.0, 0.0, M, 0.0 ); }
        return vec4f( pick + 1.0, wSum / ( M * pw ), M, 0.0 );
      }
    `;
    // the second pass: up to four neighbours' picks (each nothing where z is 0: not on this pixel's surface) taken in with
    // this pixel's own (r0, at p0 facing n0), each weighed by the generalized balance heuristic (each pick counts by how
    // likely its own pixel was to pick it against how likely all five were): a neighbour's pick of a lamp that hardly
    // reaches it (a small chance, so a big W) then counts for as little as it is likely, where weighed by its W alone it
    // came out as a bright speck that the frames after kept
    const join = wgslTagFn/* wgsl */`
      fn gsLampsJoin( q: vec3f, p0: vec3f, n0: vec3f, r0: vec4f, p1: vec3f, n1: vec3f, r1: vec4f, p2: vec3f, n2: vec3f, r2: vec4f, p3: vec3f, n3: vec3f, r3: vec4f, p4: vec3f, n4: vec3f, r4: vec4f ) -> vec4f {
        var s = ${ hash }( u32( q.x ) * 1973u + u32( q.y ) * 9277u + u32( q.z ) * 26699u + 29u );
        var wSum = 0.0; var M = 0.0; var pick = -1.0; var pw = 0.0;
        for ( var k = 0u; k < 5u; k++ ) {
          var r = r0;
          if ( k == 1u ) { r = r1; } else if ( k == 2u ) { r = r2; } else if ( k == 3u ) { r = r3; } else if ( k == 4u ) { r = r4; }
          M = M + r.z;
          if ( r.z > 0.0 && r.x > 0.5 && r.y > 0.0 ) {
            let li = u32( r.x - 0.5 );
            let a0 = ${ want }( li, p0, n0 ) * r0.z;
            let a1 = select( 0.0, ${ want }( li, p1, n1 ) * r1.z, r1.z > 0.0 );
            let a2 = select( 0.0, ${ want }( li, p2, n2 ) * r2.z, r2.z > 0.0 );
            let a3 = select( 0.0, ${ want }( li, p3, n3 ) * r3.z, r3.z > 0.0 );
            let a4 = select( 0.0, ${ want }( li, p4, n4 ) * r4.z, r4.z > 0.0 );
            var ak = a0;
            if ( k == 1u ) { ak = a1; } else if ( k == 2u ) { ak = a2; } else if ( k == 3u ) { ak = a3; } else if ( k == 4u ) { ak = a4; }
            let den = a0 + a1 + a2 + a3 + a4;
            let ph = a0 / max( r0.z, 1e-6 );
            // (mis * p(here) * W: the pick's own odds over all five, its light here, its weight)
            let w = select( 0.0, ak / den * ph * r.y, den > 0.0 );
            if ( w > 0.0 ) {
              wSum = wSum + w;
              s = ${ hash }( s );
              if ( f32( s ) * 2.3283064e-10 * wSum < w ) { pick = f32( li ); pw = ph; }
            }
          }
        }
        if ( pw <= 0.0 || M <= 0.0 ) { return vec4f( 0.0, 0.0, M, 0.0 ); }
        return vec4f( pick + 1.0, wSum / pw, M, 0.0 );
      }
    `;
    // the light the pick adds to what the pool's lights gave: a lamp they don't light, all of its light where the way
    // is clear; one they light without a shadow, less its light where the way is blocked; one with a shadow of its own,
    // the share they don't give yet (fading in), where the way is clear. Weighed by the pick's W
    const shade = wgslTagFn/* wgsl */`
      fn gsLampsShade( p: vec3f, n: vec3f, org: vec3f, lift: f32, q: vec3f, r: vec4f ) -> vec3f {
        if ( r.x < 0.5 || r.y <= 0.0 ) { return vec3f( 0.0 ); }
        let li = u32( r.x - 0.5 );
        let e = ${ at }( li, p, n );
        if ( dot( e, e ) <= 0.0 ) { return vec3f( 0.0 ); }
        var s = ${ hash }( u32( q.x ) * 1973u + u32( q.y ) * 9277u + u32( q.z ) * 26699u + 41u );
        let u1 = f32( s ) * 2.3283064e-10; s = ${ hash }( s ); let u2 = f32( s ) * 2.3283064e-10;
        let v = ${ vis }( li, p, n, org, lift, vec2f( u1, u2 ) );
        let sh = ${ LB }[ ${ LIT0 }u + li * ${ REC }u + 4u ].w;
        var k = v - sh;
        if ( sh >= 1.5 ) { k = ( 3.0 - sh ) * v; }
        return e * ( k * r.y );
      }
    `;
    return (this.fns = { S, hit, start, join, shade });
  }
  dispose() { this.fns = null; }
}
// a spot's colour as three reads it (the pool's light is set from the same: l.color.set(s.col || '#ffd8a0'))
const CC = new Map(), TC = new Color();
function col(s) {
  const k = s.col || '#ffd8a0';
  if (typeof k === 'object') return k.isColor ? k : TC.set(k);
  let c = CC.get(k); if (!c) { c = new Color(k); CC.set(k, c); }
  return c;
}

/* ---------- the lit pixels: ReSTIR ---------- */
const PQ = new QuadMesh();
let PRS;
/**
 * The second pass and what it keeps, in two sets taking turns (as Ray Regeneration's): [0] each pixel's pick (its
 * lamp + 1, W, M), [1] its surface (facing xyz, how far from the camera), [2] the light it adds, averaged over the
 * frames (rgb) and how many frames that is (a).
 */
class Picks extends Node {
  static get type() { return 'GsLampPicks'; }
  constructor(deps, make) {
    super('vec4');
    this.updateBeforeType = NodeUpdateType.FRAME; this.deps = deps; this.make = make;
    const mk = () => { const t = new RenderTarget(1, 1, { type: FloatType, depthBuffer: false, count: 3 }); t.textures[0].name = 'Lamps picks'; t.textures[1].name = 'Lamps surface'; t.textures[2].name = 'Lamps light'; t.gsPart = 'lamps'; return t; };
    this.rt = [mk(), mk()]; this.cur = 0;
    // last frame's (read by both passes: set before either draws, see after())
    this.pickN = texture(this.rt[1].textures[0]); this.surfN = texture(this.rt[1].textures[1]); this.lightN = texture(this.rt[1].textures[2]);
    // (and for what reads it after: the passes that make it are drawn first)
    this.out = passTexture(this, this.rt[0].textures[2]); this.surf = passTexture(this, this.rt[0].textures[1]);
    this.mat = new NodeMaterial(); this.mat.name = 'Lamps reuse';
    this.fresh = true; this.lastVP = new Matrix4(); this.lastCam = new Vector3();
  }
  get renderTarget() { return this.rt[0]; }
  setSize(w, h) { if (this.rt[0].width !== w || this.rt[0].height !== h) { for (const t of this.rt) t.setSize(w, h); this.fresh = true; } }
  after() { const from = this.rt[1 - this.cur]; this.pickN.value = from.textures[0]; this.surfN.value = from.textures[1]; this.lightN.value = from.textures[2]; }
  updateBefore(frame) {
    const r = frame.renderer, into = this.rt[this.cur];
    PRS = RendererUtils.resetRendererState(r, PRS);
    try { r.setRenderTarget(into); PQ.material = this.mat; PQ.name = 'Lamps reuse'; PQ.render(r); } finally { RendererUtils.restoreRendererState(r, PRS); }
    // (what was just drawn is last frame's for the next one)
    this.cur = 1 - this.cur; const from = this.rt[1 - this.cur]; this.pickN.value = from.textures[0]; this.surfN.value = from.textures[1]; this.lightN.value = from.textures[2];
    this.out.value = from.textures[2]; this.surf.value = from.textures[1];
  }
  setup(builder) {
    for (const d of this.deps) d?.build(builder);
    this.mat.contextNode = context(builder.getSharedContext());
    const o0 = property('vec4'), o1 = property('vec4'), o2 = property('vec4');
    this.mat.colorNode = this.make(this, o0, o1, o2); this.mat.outputNode = outputStruct(o0, o1, o2); this.mat.needsUpdate = true;
    return this.out;
  }
  dispose() { super.dispose(); for (const t of this.rt) t.dispose(); this.mat.dispose(); }
}
// the neighbours a pixel takes picks from (in the half-size picture's pixels, turned by the pixel's noise)
const NEAR = Array.from({ length: 4 }, (_, i) => { const r = 3 + 9 * Math.sqrt((i + .5) / 4), a = i * 2.399963; return [r * Math.cos(a), r * Math.sin(a)]; });
// KEEP: the most frames a pixel's light is averaged over; KEEP_M: the most frames' picks a pixel's kept pick stands
// for (the paper's 20 holds one lamp on a pixel so long that its frames, averaged, stay one lamp's noise)
const KEEP = 10, KEEP_M = 8;
// SOFT: the taps round a pixel its light is smoothed over at full size (in half-size pixels, turned by the pixel's noise)
const SOFT = Array.from({ length: 6 }, (_, i) => { const r = 1.2 + 1.6 * Math.sqrt((i + .5) / 6), a = i * 2.399963; return [r * Math.cos(a), r * Math.sin(a)]; });
/**
 * The scene's colour with every lamp's light (a picture node). tr: the view's Tracer (its walk and lamp list); dif:
 * the scene pass's surface colour picture. ch.lmU holds the camera's numbers (lampFrame).
 */
export function lampStage(ch, sp, colT, tr, dif) {
  const LL = tr.lamps, F = LL.shaders(tr.S), dT = sp.getTextureNode('depth'), nT = ch.nrmN, C = colT;
  const U = ch.lmU = {
    invProj: uniform(new Matrix4()), camWorld: uniform(new Matrix4()), camPos: uniform(new Vector3()), prevVP: uniform(new Matrix4()), prevCam: uniform(new Vector3()),
    half: uniform(new Vector2(1, 1)), cut: uniform(1), org: uniform(new Vector3()), turn: uniform(new Vector2()),
    // (tests, HD.lampShow: the light added alone, red where it takes light off, times this)
    show: uniform(0),
  };
  // where a pixel's point is and which way it faces, in the drawing's numbers (nothing drawn: w 0)
  const surf = q => {
    const d = dT.sample(q).r, vp = getViewPosition(q, d, U.invProj), nv = nT.sample(q), ok = noDepth(d).not().and(dot(nv, nv).greaterThan(.5));
    return { vp, wp: U.camWorld.mul(vec4(vp, 1)).xyz, nw: normalize(U.camWorld.mul(vec4(normalize(nv), 0)).xyz), ok };
  };
  const seed = k => vec3(screenCoordinate.xy, LL.U.frame.mul(4).add(k));
  // last frame's, for this point: where it was on the picture then, and whether that pixel saw the same surface
  const back = (G, wp, nw, vp) => {
    const ps = U.prevVP.mul(vec4(wp, 1)), sq = ps.xy.div(max(abs(ps.w), 1e-6)).mul(vec2(.5, -.5)).add(.5);
    const px = ivec2(floor(sq.mul(U.half))), top = ivec2(U.half).sub(1), g = G.surfN.load(clamp(px, ivec2(0), top));
    const ok = sq.x.greaterThanEqual(0).and(sq.x.lessThan(1)).and(sq.y.greaterThanEqual(0)).and(sq.y.lessThan(1)).and(ps.w.greaterThan(0)).and(U.cut.lessThan(.5))
      .and(dot(g.xyz, nw).greaterThan(.9)).and(abs(g.w.sub(length(wp.sub(U.prevCam)))).lessThan(length(vp).mul(.04).add(.05)));
    return { px: clamp(px, ivec2(0), top), ok };
  };
  let G = null;
  // the first pass, at half size: this pixel's pick with last frame's taken in
  const first = rtt(Fn(() => {
    const q = uv(), s = surf(q), out = vec4(0).toVar();
    If(s.ok, () => {
      const b = back(G, s.wp, s.nw, s.vp), prev = select(b.ok, G.pickN.load(b.px), vec4(0));
      out.assign(F.start(s.wp, s.nw, LL.U.grid, seed(0), prev));
    });
    return out;
  })(), 1, 1, { type: FloatType, depthBuffer: false });
  first.renderTarget.gsPart = 'lamps';
  // the second: four neighbours' picks on the same surface taken in, one shadow ray for the pick kept, and the light
  // it adds averaged with what this point had over the frames before
  G = ch.lmG = new Picks([dT, nT, first], (G, o0, o1, o2) => Fn(() => {
    const q = uv(), s = surf(q), r = vec4(0).toVar(), light = vec4(0).toVar(), geo = vec4(0).toVar();
    If(s.ok, () => {
      const dist = length(s.vp), top = ivec2(U.half).sub(1), hp = ivec2(floor(q.mul(U.half))).toVar();
      const ang = fract(interleavedGradientNoise(screenCoordinate.xy).add(U.turn.x)).mul(6.2831853), cs = cos(ang), sn = sin(ang);
      const own = first.load(hp);
      const nb = NEAR.map(([x, y]) => {
        const p = clamp(hp.add(ivec2(floor(vec2(cs.mul(x).sub(sn.mul(y)), sn.mul(x).add(cs.mul(y)))))), ivec2(0), top).toVar();
        const nq = vec2(p).add(.5).div(U.half), o = surf(nq);
        // (the same surface: facing the same way, and in this pixel's plane)
        const same = o.ok.and(dot(o.nw, s.nw).greaterThan(.9)).and(abs(dot(o.wp.sub(s.wp), s.nw)).lessThan(dist.mul(.02).add(.05)));
        return [o.wp, o.nw, select(same, first.load(p), vec4(0))];
      });
      r.assign(F.join(seed(1), s.wp, s.nw, own, ...nb.flat()));
      const add = F.shade(s.wp, s.nw, U.org, float(LIFT).add(dist.mul(LIFT_FAR)), seed(2), r).toVar();
      // over the frames before (found where this point was last frame), fewer while it is new
      const b = back(G, s.wp, s.nw, s.vp), was = G.lightN.load(b.px), n = select(b.ok, min(was.a.add(1), KEEP), float(1));
      light.assign(vec4(select(b.ok, was.rgb.add(add.sub(was.rgb).div(n)), add), n));
      geo.assign(vec4(s.nw, length(s.wp.sub(U.camPos))));
      // (the pick kept for next frame stands for no more than KEEP_M frames' worth: a lamp that moved off is let go)
      r.assign(vec4(r.xy, min(r.z, MC * KEEP_M), r.w));
    });
    o0.assign(r); o1.assign(geo); o2.assign(light);
    return float(0);
  })());
  // full size: the light laid on the picture by each pixel's own colour, from the four nearest half-size pixels on the
  // same surface
  const lit = rtt(Fn(() => {
    const q = uv(), c = C.sample(q), out = vec3(c.rgb).toVar(), s = surf(q);
    If(s.ok, () => {
      const hp = q.mul(U.half).sub(.5), b = floor(hp), fr = hp.sub(b), bi = ivec2(b), top = ivec2(U.half).sub(1), dist = length(s.vp);
      const acc = vec3(0).toVar(), ws = float(0).toVar();
      const tap = (o, w0) => {
        const p = clamp(bi.add(o), ivec2(0), top), g = G.surf.load(p), l = G.out.load(p);
        const w = w0.mul(select(dot(g.xyz, s.nw).greaterThan(.8).and(abs(g.w.sub(length(s.wp.sub(U.camPos)))).lessThan(dist.mul(.04).add(.05))), float(1), float(.002))).mul(select(l.a.greaterThan(0), float(1), float(0)));
        acc.addAssign(l.rgb.mul(w)); ws.addAssign(w);
      };
      tap(ivec2(0, 0), fr.x.oneMinus().mul(fr.y.oneMinus())); tap(ivec2(1, 0), fr.x.mul(fr.y.oneMinus())); tap(ivec2(0, 1), fr.x.oneMinus().mul(fr.y)); tap(ivec2(1, 1), fr.x.mul(fr.y));
      // (and a few round it, on the same surface: one pick a pixel is still a pick's noise)
      const ang = interleavedGradientNoise(screenCoordinate.xy).mul(6.2831853), cs = cos(ang), sn = sin(ang), hc = hp.add(.5);
      for (const [x, y] of SOFT) tap(ivec2(floor(hc.add(vec2(cs.mul(x).sub(sn.mul(y)), sn.mul(x).add(cs.mul(y)))))).sub(bi), float(.35));
      const add = acc.div(max(ws, 1e-4)).toVar();
      out.addAssign(dif.sample(q).rgb.mul(add).mul(1 / Math.PI));
      If(U.show.greaterThan(0), () => { out.assign(vec3(max(add.r, 0).add(max(add.g.add(add.b).mul(-.5), 0)), max(add.g, 0), max(add.b, 0)).mul(U.show)); });
    });
    If(U.show.greaterThan(0).and(s.ok.not()), () => { out.assign(vec3(0, 0, .05)); });
    return vec4(max(out, 0), c.a);
  })(), 1, 1, { type: FloatType, depthBuffer: false });
  lit.renderTarget.gsPart = 'lamps';
  ch.lmFirst = first; ch.lmT = lit; ch.lmL = LL;
  return lit;
}
const VPN = new Matrix4();
/** This frame's sizes and camera for lampStage (w x h: the scene's picture; its picks are at half that). cut: nothing from earlier frames belongs to this one. */
export function lampFrame(ch, w, h, { cut = false, f = null, show = 0 } = {}) {
  const G = ch.lmG; if (!G) return;
  const U = ch.lmU, cam = ch.cam, hw = Math.max(4, Math.round(w / 2)), hh = Math.max(4, Math.round(h / 2));
  ch.lmFirst.setSize(hw, hh); G.setSize(hw, hh); ch.lmT.setSize(w, h); U.half.value.set(hw, hh);
  U.show.value = show || 0;
  U.invProj.value.copy(cam.projectionMatrixInverse); U.camWorld.value.copy(cam.matrixWorld); cam.getWorldPosition(U.camPos.value); U.org.value.copy(ORIGIN);
  VPN.multiplyMatrices(f ? f.saved : cam.projectionMatrix, cam.matrixWorldInverse);
  const fresh = cut || G.fresh; G.fresh = false;
  U.prevVP.value.copy(fresh ? VPN : G.lastVP); U.prevCam.value.copy(fresh ? U.camPos.value : G.lastCam); U.cut.value = fresh ? 1 : 0;
  G.lastVP.copy(VPN); G.lastCam.copy(U.camPos.value);
  const n = ch.lmL?.f ?? 0; U.turn.value.set(n * .6180339887 % 1, n * .7548776662 % 1);
  G.after();
}
export function lampDispose(ch) { ch.lmFirst?.renderTarget?.dispose(); ch.lmT?.renderTarget?.dispose(); ch.lmG?.dispose(); ch.lmFirst = ch.lmT = ch.lmG = ch.lmU = ch.lmL = null; }
