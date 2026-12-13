// gs.city to the horizon: what lies past the city's own streets. A made-up city goes on round it as stand-ins, blocks of plain
// boxes in the city's own colours with windows from one small picture (lit at night from a second one), finer near the city and
// coarser further out: blocks of 90 m out to 1.5 km, 180 m to 3.5 km, 360 m to 6 km, thinning out into the country. Under each
// block a pad of street the colour of the city's roads. At night its street lights are one batch of dots. Round it all, land in a
// ring out to 10 km: flat at first, then hills. None of it is solid or walked in; it is only seen, past the air's haze. The boxes
// are a few meshes (each a slice of the ring, so what is behind the camera is left out) of plain standard materials, so it draws
// the same on WebGL and WebGPU. From the city's seed, with random numbers of its own.
// Over it a skyline to know the city by (Rob's 11-30 pick: streets and skyline like Sleeping Dogs'): a business district on one
// side, away from the water, where the blocks climb two to three times as high round a few landmark towers (stepped, spired,
// crowned with light, or twins with a bridge between), boards lit on the taller roofs facing the city, and red lights on the
// tallest tops for the aircraft, the masts' blinking. Each has random numbers of its own, so the blocks are where they were.
// Kit use only: city.js makes it (City option far).
import { BufferGeometry, CanvasTexture, Color, DataTexture, Float32BufferAttribute, Group, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, NearestFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import { rng, makeNoise } from './math.js';
import { Particles } from './hd3d.js';

const SLICES = 8, BIG = 360;
// the rings of stand-ins: [out to (metres from the city's middle), a block's size, how full (0..1), how tall (1: the city's own storeys)]
export const FAR_RINGS = [[1500, 90, 1, 1], [3500, 180, .8, .55], [Infinity, 360, .5, .25]];
// the landmark towers' kinds: stepped back as they rise, a spire and its needle, a crown of light, twins with a bridge
export const LANDMARKS = ['setback', 'spire', 'crown', 'twin'];
// the boards on the roofs and the towers' crowns at night (a hue each, lit like neon)
const NEON = ['#ff3b6b', '#3bd1ff', '#ffb13b', '#7cff6b', '#c86bff', '#ff6b3b', '#f4f0ff', '#3b7bff'];
// the boards' and bands' colours: one small picture, a column a hue, the board's face over its brighter letters (the boards
// then take the light and the haze as the stand-ins do, and glow by night through the same picture)
const WHITE = new Color('#ffffff'), tone = (k, row) => { const u = (k + .5) / NEON.length, v = row ? .25 : .75; return [[u, v], [u, v], [u, v], [u, v]]; };
let TONES = null;
function tones() {
  if (TONES || typeof document === 'undefined') return TONES;
  // Two rows of exact sRGB texels. DataTexture starts at the bottom, so
  // the brighter letters occupy row zero and the sign faces row one.
  const data = new Uint8Array(NEON.length * 8), c = new Color();
  const write = (index, hex) => data.set([hex >> 16, (hex >> 8) & 255, hex & 255, 255], index * 4);
  NEON.forEach((h, k) => {
    write(k, c.set(h).lerp(WHITE, .55).getHex());
    write(k + NEON.length, c.set(h).multiplyScalar(.55).getHex());
  });
  const t = new DataTexture(data, NEON.length, 2); t.needsUpdate = true; t.magFilter = t.minFilter = NearestFilter; t.generateMipmaps = false; t.colorSpace = SRGBColorSpace;
  return TONES = t;
}
const WALLS = (x0, z0, x1, z1) => [[x0, z1, x1, z1, 0, 1], [x1, z1, x1, z0, 1, 0], [x1, z0, x0, z0, 0, -1], [x0, z0, x0, z1, -1, 0]];   // (outward, counter-clockwise)

let PIC = null;
// the windows' picture: 8 x 8 windows in a wall (white: the mesh's colour gives the wall's), and which are lit at night (about a
// third, in runs along a floor, as people are home or not)
function pictures() {
  if (PIC) return PIC;
  if (typeof document === 'undefined') return { map: null, lit: null };   // (tests in node)
  const S = 256, c = S / 8, cv = document.createElement('canvas'), lit = document.createElement('canvas'); cv.width = cv.height = lit.width = lit.height = S;
  const g = cv.getContext('2d', { willReadFrequently: true }), e = lit.getContext('2d', { willReadFrequently: true }), R = rng(77);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S); e.fillStyle = '#000000'; e.fillRect(0, 0, S, S);
  for (let y = 0; y < 8; y++) { let on = R() < .35;
    for (let x = 0; x < 8; x++) {
      const wx = x * c + c * .2, wy = y * c + c * .22, ww = c * .6, wh = c * .56;
      // A shaded reveal, reflected sky and a narrow sill, all in the same
      // atlas. Vary blinds independently of the seeded night lighting.
      const blind = ((x * 17 + y * 29 + x * y) % 7) * .065 * wh;
      g.fillStyle = '#c5c6c7'; g.fillRect(wx - 1, wy - 1, ww + 2, wh + 3);
      g.fillStyle = '#323c49'; g.fillRect(wx, wy, ww, wh);
      g.fillStyle = '#526475'; g.fillRect(wx + 1, wy + 1, ww - 2, wh * .46);
      g.fillStyle = '#838990'; g.fillRect(wx, wy, ww, blind);
      g.fillStyle = '#262d34'; g.fillRect(wx + ww * .5, wy, 1, wh);
      if (R() < .3) on = !on;
      if (on) {
        const w = R(); e.fillStyle = w < .7 ? '#ffd9a0' : w < .9 ? '#fff1d8' : '#bfd8ff'; e.globalAlpha = .3 + R() * .7; e.fillRect(wx, wy + blind, ww, wh - blind); e.globalAlpha = 1;
        e.fillStyle = '#000000'; e.fillRect(wx + ww * .5, wy, 1, wh);
      }
    }
  }
  const tex = (cv, srgb) => { const t = new CanvasTexture(cv); t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = LinearMipmapLinearFilter; t.anisotropy = 4; if (srgb) t.colorSpace = SRGBColorSpace; return t; };
  PIC = { map: tex(cv, true), lit: tex(lit, true) };
  return PIC;
}

const geometry = (P, N, U, C, I) => {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(P, 3)); if (N) g.setAttribute('normal', new Float32BufferAttribute(N, 3));
  if (U) g.setAttribute('uv', new Float32BufferAttribute(U, 2)); g.setAttribute('color', new Float32BufferAttribute(C, 3)); g.setIndex(I);
  g.computeBoundingSphere(); g.computeBoundingBox(); return g;
};
const only = m => { m.matrixAutoUpdate = false; m.updateMatrix(); Object.assign(m.userData, { noOcclude: true, noDetail: true, noContact: true }); return m; };

export class Skyline {
  /**
   * view: the city's view; plan: the city's layout; colours: its walls' colours (hex, weighted by repeats); street: its roads'
   * colour. reach: how far the stand-ins go (metres from the middle); land: how far the land goes; floors / tall: the city's
   * storeys; water: no stand-ins on the harbour's water; scale: fewer on slower phones (0..1). It makes the camera see as far as
   * the land if it didn't already (view.cam.far). clear: metres round the plan's bounds kept free of stand-ins (60); ground:
   * metres out from the bounds where its land begins (3040: past the city's own field; a big city's own land ends sooner).
   * landmarks: how many landmark towers in its business district (0: none, and no district); signs: boards lit on the taller
   * roofs; beacons: red lights on the tallest tops for the aircraft.
   */
  constructor(view, plan, { seed = 1, colours = ['#a8a090'], street = '#3b3d40', reach = 6000, land = 10000, floors = [3, 10], tall = 20, water = false, scale = 1, clear = 60, ground = 3040, landmarks = 4, signs = true, beacons = true } = {}) {
    this.view = view; this.group = new Group(); this.group.name = 'city to the horizon'; view.scene.add(this.group);
    this.boxes = [];   // (every box, for the view's distance field: x0, y0, z0, x1, y1, z1 and its colour; city.js fieldBoxesOf)
    const B = plan.bounds, cx = (B.x0 + B.x1) / 2, cz = (B.z0 + B.z1) / 2, R = rng(seed * 61 + 7), noise = makeNoise(seed * 13 + 5), n01 = (x, z) => .5 + .5 * noise(x, z);
    const pal = colours.map(h => new Color(h)), roof = new Color('#55575a'), road = new Color(street);
    // the city's own ground: its blocks and the asphalt round them (plus a gap), and the harbour's water
    const ox0 = B.x0 - clear, ox1 = B.x1 + clear, oz0 = B.z0 - clear, oz1 = B.z1 + clear, wet = !water ? null : water === 'north' ? [B.x0 - 40, B.x1 + 40, B.z0 - 3010, B.z0] : water === 'east' ? [B.x1, B.x1 + 3010, B.z0 - 40, B.z1 + 40] : water === 'west' ? [B.x0 - 3010, B.x0, B.z0 - 40, B.z1 + 40] : [B.x0 - 40, B.x1 + 40, B.z1, B.z1 + 3010];   // (water: true or a side, south by default)
    const slices = Array.from({ length: SLICES }, () => ({ P: [], N: [], U: [], C: [], I: [] })), pads = { P: [], C: [], I: [] }, lamps = [];
    const towers = { P: [], N: [], U: [], C: [], I: [] }, glow = { P: [], N: [], U: [], C: [], I: [] }, lights = [];   // (the landmarks; the lit boards and crowns; the red lights)
    const NO = [[.01, .01], [.01, .01], [.01, .01], [.01, .01]];   // (a corner of the picture with no window)
    const quad = (s, p, n, uv, c) => { const i = s.P.length / 3; for (let k = 0; k < 4; k++) { s.P.push(...p[k]); if (n) s.N.push(...n); if (uv) s.U.push(...uv[k]); s.C.push(c.r, c.g, c.b); } s.I.push(i, i + 1, i + 2, i, i + 2, i + 3); };
    // four walls (24 m and 28 m a picture across and up: eight windows of 3 m, eight storeys of 3.5 m) and a roof; plain: no windows
    const walls = (s, x0, z0, x1, z1, y0, y1, col, du, dv, top = roof, plain = false) => {
      if (s !== glow) this.boxes.push(x0, y0, z0, x1, y1, z1, col.r * .8, col.g * .8, col.b * .8);
      for (const [ax, az, bx, bz, nx, nz] of WALLS(x0, z0, x1, z1)) {
        const L = Math.hypot(bx - ax, bz - az) / 24, H = (y1 - y0) / 28;
        quad(s, [[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], [nx, 0, nz], plain ? NO : [[du, dv], [du + L, dv], [du + L, dv + H], [du, dv + H]], col);
      }
      quad(s, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], NO, top);
    };
    const box = (x0, z0, x1, z1, h, col) => {
      const a = Math.atan2((z0 + z1) / 2 - cz, (x0 + x1) / 2 - cx), s = slices[Math.floor(((a + Math.PI) / (2 * Math.PI)) * SLICES) % SLICES];
      const du = Math.floor(R() * 8) / 8, dv = Math.floor(R() * 8) / 8;
      walls(s, x0, z0, x1, z1, -1, h, col, du, dv);
      this.count++;
    };
    // a band of light round a box (out a little from its walls), from y0 to y1
    const band = (x0, z0, x1, z1, y0, y1, k, out = .3) => { for (const [ax, az, bx, bz, nx, nz] of WALLS(x0, z0, x1, z1)) quad(glow, [[ax + nx * out, y0, az + nz * out], [bx + nx * out, y0, bz + nz * out], [bx + nx * out, y1, bz + nz * out], [ax + nx * out, y1, az + nz * out]], [nx, 0, nz], tone(k, 1), WHITE); };
    // a board on a roof, up from its edge on the side facing the city's middle (from where it is seen), a bar of brighter
    // letters across it
    const RS = rng(seed * 523 + 29);
    const board = (x0, z0, x1, z1, h, d) => {
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, tx = cx - mx, tz = cz - mz;
      let best = null, bd = -Infinity; for (const w of WALLS(x0, z0, x1, z1)) { const k = w[4] * tx + w[5] * tz; if (k > bd) { bd = k; best = w; } }
      const [ax, az, bx, bz, nx, nz] = best, f = .12 + RS() * .14, sx = ax + (bx - ax) * f, sz = az + (bz - az) * f, ex = bx - (bx - ax) * f, ez = bz - (bz - az) * f;
      const sh = (5 + RS() * 6) * (1 + d / 3000), y0 = h + 1.5, y1 = y0 + sh, o = .4, k = Math.floor(RS() * NEON.length);
      quad(glow, [[sx + nx * o, y0, sz + nz * o], [ex + nx * o, y0, ez + nz * o], [ex + nx * o, y1, ez + nz * o], [sx + nx * o, y1, sz + nz * o]], [nx, 0, nz], tone(k, 0), WHITE);
      const l = .1 + RS() * .15, r = .9 - RS() * .15, b0 = y0 + sh * (.3 + RS() * .1), b1 = b0 + sh * (.25 + RS() * .15), p = (t, y) => [sx + (ex - sx) * t + nx * (o + .1), y, sz + (ez - sz) * t + nz * (o + .1)];
      quad(glow, [p(l, b0), p(r, b0), p(r, b1), p(l, b1)], [nx, 0, nz], tone(k, 1), WHITE);
      this.boards++;
    };
    // a red light for the aircraft: on a top over 60 m, the masts' blinking
    const beacon = (x, y, z, blink = 0) => { if (beacons) { lights.push(x, y, z, Math.hypot(x - cx, z - cz), blink); this.beacons++; } };
    this.count = 0; this.boards = 0; this.beacons = 0; this.landmarks = [];
    const pad = (x0, z0, x1, z1, col) => { const i = pads.P.length / 3; pads.P.push(x0, .05, z1, x1, .05, z1, x1, .05, z0, x0, .05, z0); for (let k = 0; k < 4; k++) pads.C.push(col.r, col.g, col.b); pads.I.push(i, i + 1, i + 2, i, i + 2, i + 3); };
    const block = (x0, z0, cell, d, [, , full, tallness]) => {
      const busy = full * (1 - Math.min(1, d / reach) ** 2.2) * Math.min(1, Math.max(0, (n01(x0 * .0011, z0 * .0011) - .2) * 2.2));   // (thinning out into the country, with parks and gaps)
      if (R() > busy * Math.sqrt(scale)) return;
      // the block: a street round it (its pad), one to four buildings on it, the tallest near the city
      const st = cell * .14, bx0 = x0 + st, bz0 = z0 + st, bx1 = x0 + cell - st, bz1 = z0 + cell - st, near = 1 - Math.min(1, Math.max(0, d - 400) / 2500);
      pad(x0 + 1, z0 + 1, x0 + cell - 1, z0 + cell - 1, road.clone().multiplyScalar(.9 + R() * .25));
      const k = 1 + Math.floor(R() * (cell > 200 ? 3 : 4));
      for (let b = 0; b < k; b++) {
        const split = k > 1 ? (b + .1 + R() * .2) / k : 0, w = k > 1 ? (bx1 - bx0) / k * (.8 + R() * .2) : bx1 - bx0;
        const ax0 = k > 1 ? bx0 + split * (bx1 - bx0) : bx0, ax1 = Math.min(bx1, ax0 + w), dz = (bz1 - bz0) * (k > 1 ? .55 + R() * .45 : 1);
        const az0 = R() < .5 ? bz0 : bz1 - dz, az1 = az0 + dz;
        let st = floors[0] + R() * (floors[1] - floors[0]); if (R() < .08 * near) st += R() * Math.max(0, tall - floors[1]);
        const h = Math.max(4, st * tallness * (.6 + .4 * near) * 3.5 + R() * 3) * (1 + 2.2 * hubAt(ax0, az0)), col = pal[Math.floor(R() * pal.length)].clone().multiplyScalar(.8 + R() * .3);
        box(ax0, az0, ax1, az1, h, col);
        if (signs && h > 22 && d < 2800 && RS() < .2 + .25 * hubAt(ax0, az0)) board(ax0, az0, ax1, az1, h, d);
        if (h > 60) beacon((ax0 + ax1) / 2, h + 1, (az0 + az1) / 2);
      }
      // its street lights: at the block's corners
      if (cell < 300) for (const [lx, lz] of [[x0, z0], [x0 + cell / 2, z0], [x0, z0 + cell / 2]]) lamps.push(lx, lz, Math.hypot(lx - cx, lz - cz));
    };
    // the business district: a point 700 to 1300 m out, off the city's own ground and the water, and its landmark towers on
    // cells of the nearest ring round it (each a cell to itself, 150 m or more apart)
    const off = (x0, z0, x1, z1) => !(x1 > ox0 && x0 < ox1 && z1 > oz0 && z0 < oz1) && !(wet && x1 > wet[0] && x0 < wet[1] && z1 > wet[2] && z0 < wet[3]);
    const RL = rng(seed * 977 + 11), cell0 = FAR_RINGS[0][1], marks = new Map(); let hub = null;
    if (landmarks > 0) {
      for (let t = 0; t < 40 && !hub; t++) { const a = RL() * Math.PI * 2, r = 700 + RL() * 600, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; if (off(x - 200, z - 200, x + 200, z + 200)) hub = { x, z }; }
      if (hub) {
        const ring0 = (x, z) => { const X = cx + Math.floor((x - cx) / BIG) * BIG, Z = cz + Math.floor((z - cz) / BIG) * BIG; return Math.hypot(X + BIG / 2 - cx, Z + BIG / 2 - cz) < FAR_RINGS[0][0]; };
        const hi = Math.round((hub.x - cx) / cell0), hj = Math.round((hub.z - cz) / cell0), cand = [];
        for (let i = hi - 5; i <= hi + 5; i++) for (let j = hj - 5; j <= hj + 5; j++) {
          const x0 = cx + i * cell0, z0 = cz + j * cell0, mx = x0 + cell0 / 2, mz = z0 + cell0 / 2;
          if (Math.hypot(mx - hub.x, mz - hub.z) < 420 && off(x0, z0, x0 + cell0, z0 + cell0) && ring0(mx, mz)) cand.push([i, j, mx, mz, RL()]);
        }
        cand.sort((a, b) => a[4] - b[4]);
        const kinds = LANDMARKS.slice().sort(() => RL() - .5);
        for (const [i, j, mx, mz] of cand) {
          if (marks.size >= landmarks) break;
          if ([...marks.values()].some(m => Math.hypot(m.x - mx, m.z - mz) < 150)) continue;
          const n = marks.size, h = (340 - n * 35) * (.8 + RL() * .3), w = 34 + RL() * 14;
          marks.set(i + ',' + j, { kind: kinds[n % kinds.length], x: mx, z: mz, h, w, col: pal[Math.floor(RL() * pal.length)].clone().lerp(new Color('#8fa3b4'), .35 + RL() * .3), neon: Math.floor(RL() * NEON.length), du: Math.floor(RL() * 8) / 8, dv: Math.floor(RL() * 8) / 8 });
        }
      }
    }
    const hubAt = (x, z) => hub ? Math.exp(-((x - hub.x) ** 2 + (z - hub.z) ** 2) / (2 * 380 * 380)) : 0;
    const metal = new Color('#6a6e72');
    // a landmark tower on its cell (its windows the stand-ins' picture, its crown and edges lit at night)
    const tower = T => {
      const { x, z, h, w, col, neon, du, dv } = T, hw = w / 2, s = towers, mast = (y, len, wd = 1.4) => { walls(s, x - wd / 2, z - wd / 2, x + wd / 2, z + wd / 2, y, y + len, metal, 0, 0, metal, true); beacon(x, y + len + .5, z, 1); };
      if (T.kind === 'setback') {   // four tiers, each narrower, a band of light at each step and a mast
        let y = -1; const parts = [.42, .26, .18, .14];
        parts.forEach((f, k) => { const r = hw * (1 - k * .17), y1 = y + h * f; walls(s, x - r, z - r, x + r, z + r, y, y1, col, du, dv); band(x - r, z - r, x + r, z + r, y1 - 2.4, y1 - .6, neon); y = y1; });
        const r = hw * (1 - 3 * .17); board(x - r, z - r, x + r, z + r, y, Math.hypot(x - cx, z - cz)); mast(y, h * .12);
      } else if (T.kind === 'spire') {   // a shaft, a pyramid roof lit along its foot and a needle
        const y1 = h * .8; walls(s, x - hw, z - hw, x + hw, z + hw, -1, y1, col, du, dv, metal);
        const n = new Color(), rise = h - y1;
        for (const [ax, az, bx, bz, nx, nz] of WALLS(x - hw, z - hw, x + hw, z + hw)) { const k = Math.hypot(rise, hw); quad(s, [[ax, y1, az], [bx, y1, bz], [x, h, z], [x, h, z]], [nx * rise / k, hw / k, nz * rise / k], NO, n.copy(col).multiplyScalar(.75)); }
        band(x - hw, z - hw, x + hw, z + hw, y1 - 3, y1 - .5, neon); mast(h, h * .1, 1);
      } else if (T.kind === 'crown') {   // a slab with a crown of light round an open frame over the roof, and its corners lit up its height
        walls(s, x - hw, z - hw, x + hw, z + hw, -1, h, col, du, dv);
        for (const [ax, az, bx, bz, nx, nz] of WALLS(x - hw, z - hw, x + hw, z + hw)) quad(s, [[ax, h, az], [bx, h, bz], [bx, h + 14, bz], [ax, h + 14, az]], [nx, 0, nz], NO, metal);
        band(x - hw, z - hw, x + hw, z + hw, h + 4, h + 12, neon, .2);
        for (const [px, pz] of [[x - hw, z - hw], [x + hw, z - hw], [x + hw, z + hw], [x - hw, z + hw]]) band(px - .9, pz - .9, px + .9, pz + .9, 0, h, neon, .05);
        mast(h + 14, h * .08); for (const [px, pz] of [[x - hw, z - hw], [x + hw, z + hw]]) beacon(px, h + 15, pz);
      } else {   // twins: two slabs and a bridge between them
        const g = w * .16, t = (w - g) / 2;
        walls(s, x - hw, z - hw, x - hw + t, z + hw, -1, h, col, du, dv); walls(s, x + hw - t, z - hw, x + hw, z + hw, -1, h * .93, col, du, dv);
        const b0 = h * .55; walls(s, x - hw + t, z - 4, x + hw - t, z + 4, b0, b0 + 7, col, du, dv, metal);
        band(x - hw, z - hw, x - hw + t, z + hw, h - 3, h - 1, neon); band(x + hw - t, z - hw, x + hw, z + hw, h * .93 - 3, h * .93 - 1, neon);
        mast(h, h * .1); beacon(x + hw - t / 2, h * .93 + 1, z);
      }
      this.landmarks.push({ kind: T.kind, x, z, h, w });
    };
    // a grid of big squares round the middle, each cut up as finely as its ring wants (so the rings meet with no overlaps)
    const n = Math.ceil(reach / BIG);
    for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) {
      const X = cx + i * BIG, Z = cz + j * BIG, D = Math.hypot(X + BIG / 2 - cx, Z + BIG / 2 - cz);
      if (D >= reach) continue;
      const ring = FAR_RINGS.find(r => D < r[0]), cell = ring[1], m = BIG / cell;
      for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) {
        const x0 = X + a * cell, z0 = Z + b * cell, x1 = x0 + cell, z1 = z0 + cell;
        if (x1 > ox0 && x0 < ox1 && z1 > oz0 && z0 < oz1) continue;   // (the city's own blocks)
        if (wet && x1 > wet[0] && x0 < wet[1] && z1 > wet[2] && z0 < wet[3]) continue;   // (the harbour's water)
        const T = cell === cell0 ? marks.get(Math.round((x0 - cx) / cell) + ',' + Math.round((z0 - cz) / cell)) : null;
        if (T) { pad(x0 + 1, z0 + 1, x1 - 1, z1 - 1, road.clone().multiplyScalar(.95)); tower(T); continue; }   // (a landmark: its cell to itself)
        block(x0, z0, cell, Math.hypot(x0 + cell / 2 - cx, z0 + cell / 2 - cz), ring);
      }
    }
    const { map, lit } = pictures();
    this.mat = new MeshStandardMaterial({ map, emissiveMap: lit, emissive: '#ffffff', emissiveIntensity: 0, vertexColors: true, roughness: .85, metalness: .05, name: 'city far' });
    this.meshes = [];
    for (const s of slices) if (s.I.length) { const m = only(new Mesh(geometry(s.P, s.N, s.U, s.C, s.I), this.mat)); m.name = 'city far'; this.group.add(m); this.meshes.push(m); }
    // the landmarks (the stand-ins' material), and the boards and crowns: lit like neon (a plain colour by day, bright at night)
    this.towers = towers.I.length ? only(new Mesh(geometry(towers.P, towers.N, towers.U, towers.C, towers.I), this.mat)) : null;
    if (this.towers) { this.towers.name = 'city far landmarks'; this.group.add(this.towers); }
    const pic = tones(); this.glowMat = new MeshStandardMaterial({ map: pic, emissiveMap: pic, emissive: '#ffffff', emissiveIntensity: .15, roughness: .55, name: 'city far signs' });
    this.glow = glow.I.length ? only(new Mesh(geometry(glow.P, glow.N, glow.U, glow.C, glow.I), this.glowMat)) : null;
    if (this.glow) { this.glow.name = 'city far signs'; this.group.add(this.glow); }
    // the blocks' streets: laid on the ground (pulled towards the camera, so they never fight it for the same pixels)
    this.padMat = new MeshStandardMaterial({ vertexColors: true, roughness: .95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, name: 'city far streets' });
    if (pads.I.length) {
      const N = []; for (let i = 0; i < pads.P.length / 3; i++) N.push(0, 1, 0);
      this.pads = only(new Mesh(geometry(pads.P, N, null, pads.C, pads.I), this.padMat)); this.pads.name = 'city far streets'; this.group.add(this.pads);
    } else this.pads = null;
    // the land round it all: a ring from where the city's own ground ends (a rectangle 3 km out from its blocks, or the far side
    // of the harbour's water), flat at first and then hills, out to `land` metres
    const Rx = (B.x1 - B.x0) / 2 + ground, Rz0 = (B.z1 - B.z0) / 2 + ground, Rz1 = water === true || water === 'south' ? B.z1 + 3010 - cz : Rz0, A = 96, RN = 28, LP = [], LC = [], LI = [];
    const green = new Color('#56704a'), brown = new Color('#6e6a58'), far = new Color('#6f7d86'), hills0 = Math.max(reach, Math.max(Rx, Rz0) + 1500);
    for (let r = 0; r <= RN; r++) {
      const t = r / RN;
      for (let a = 0; a < A; a++) {
        const th = a / A * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th), edge = Math.min(Rx / Math.max(1e-6, Math.abs(c)), (sn > 0 ? Rz1 : Rz0) / Math.max(1e-6, Math.abs(sn)));
        const rad = edge + (Math.max(land, edge + 500) - edge) * t ** 1.6, x = cx + c * rad, z = cz + sn * rad;
        const hill = Math.min(1, Math.max(0, (rad - hills0) / 2500)), y = (t === 0 ? -2 : -.1) + hill * (80 + 520 * n01(x * .00035, z * .00035)) * (.6 + .4 * Math.sin(th * 3 + seed));
        LP.push(x, y, z); const col = green.clone().lerp(brown, n01(x * .002 + 9, z * .002)).lerp(far, Math.min(1, t * 1.2)); LC.push(col.r, col.g, col.b);
      }
    }
    for (let r = 0; r < RN; r++) for (let a = 0; a < A; a++) { const i = r * A + a, j = r * A + (a + 1) % A; LI.push(i, i + A, j, j, i + A, j + A); }
    const lg = geometry(LP, null, null, LC, LI); lg.computeVertexNormals();
    this.landMat = new MeshStandardMaterial({ vertexColors: true, roughness: 1, name: 'city far land' });
    this.land = only(new Mesh(lg, this.landMat)); this.land.name = 'city far land'; this.group.add(this.land);
    this.reach = Math.max(land, Math.max(Rx, Rz0, Rz1) + 500);
    const cam = view.cam; if (cam && cam.far < this.reach + 800) { cam.far = this.reach + 800; cam.updateProjectionMatrix(); }
    // the far street lights: one batch of dots, shown at night, fainter through the haze
    this.lamps = lamps; this.lampCount = lamps.length / 3;
    this.lights = this.lampCount && view.parts ? new Particles(view, { max: this.lampCount, additive: true }) : null;
    // the red lights on the tallest tops: another batch, steady or blinking
    this.red = lights; this.reds = lights.length && view.parts ? new Particles(view, { max: lights.length / 5, additive: true }) : null;
    this.night = -1; this.haze = -1; this.t = 0;
  }
  /** Each frame (it only does something when the night or the air changes, but the red lights blinking): night 0..1. */
  update(night, dt = 0) {
    const v = this.view, haze = (v._air?.haze || 0) * 1e3 + (v.scene.fog?.density || 0);   // (one number for both, to see when either changes)
    this.t += dt; this.blink(night);
    if (Math.abs(night - this.night) < .01 && haze === this.haze) return;
    this.night = night; this.haze = haze; this.mat.emissiveIntensity = night * 1.1; this.glowMat.emissiveIntensity = .15 + night * 2.6;
    const L = this.lights; if (!L) return;
    const a = Math.max(0, night - .15) / .85, air = v._air?.haze || 0, fog = v.scene.fog?.density || 0, S = this.lamps;
    // (each lamp's dot is made once and after that only its brightness is set: the haze drifts a little every frame, and
    // hundreds of new dots each frame were the city's biggest garbage in steady play)
    L.clear(); const D = this.dots ||= [];
    if (a > 0) for (let i = 0; i < S.length; i += 3) {
      const d = S[i + 2], k = a * Math.exp(-d * air) * Math.exp(-((d * fog) ** 2));
      if (!(k > .02)) continue;
      const p = D[i / 3];
      if (p) { p.x = S[i]; p.y = 7; p.z = S[i + 1]; p.t = 0; p.a = k; L.list.push(p); }
      else { L.emit({ x: S[i], y: 7, z: S[i + 1], life: 1e9, size: (2.5 + d * .0018) * (.85 + (i % 7) * .05), col: [1, .78, .48], a: k }); D[i / 3] = L.list[L.list.length - 1]; }
    }
    L.update(0);
  }
  // the red lights: at night only, each fainter through the haze, the masts' on for half a second in each second and a half
  // (the same dots every frame, only their brightness set)
  blink(night) {
    const L = this.reds; if (!L) return;
    const a = Math.max(0, night - .15) / .85, v = this.view, air = v._air?.haze || 0, fog = v.scene.fog?.density || 0, S = this.red, D = this.redDots ||= [];
    if (!(a > 0)) { if (L.n) { L.clear(); L.update(0); } return; }
    L.clear();
    for (let i = 0, k = 0; i < S.length; i += 5, k++) {
      const d = S[i + 3], on = S[i + 4] ? ((this.t + k * .37) % 1.5 < .5 ? 1 : .08) : 1, b = a * on * Math.exp(-d * air * .7) * Math.exp(-((d * fog * .7) ** 2));
      if (!(b > .02)) continue;
      const p = D[k];
      if (p) { p.t = 0; p.a = b; L.list.push(p); }
      else { L.emit({ x: S[i], y: S[i + 1], z: S[i + 2], life: 1e9, size: 3 + d * .0022, col: [1, .12, .08], a: b }); D[k] = L.list[L.list.length - 1]; }
    }
    L.update(0);
  }
  /** Triangles in the stand-ins, their streets, the land, the landmarks and the lit boards (for a test's numbers). */
  get triangles() { return [...this.meshes, this.pads, this.land, this.towers, this.glow].reduce((t, m) => t + (m ? m.geometry.index.count / 3 : 0), 0); }
  /** Draws it takes: the slices, the streets, the land, the landmarks, the boards and the lights. */
  get draws() { return this.meshes.length + (this.pads ? 1 : 0) + 1 + (this.towers ? 1 : 0) + (this.glow ? 1 : 0) + (this.lights?.n ? 1 : 0) + (this.reds?.n ? 1 : 0); }
  dispose() {
    this.group.removeFromParent(); for (const m of this.meshes) m.geometry.dispose(); this.pads?.geometry.dispose(); this.land.geometry.dispose(); this.towers?.geometry.dispose(); this.glow?.geometry.dispose();
    this.mat.dispose(); this.padMat.dispose(); this.landMat.dispose(); this.glowMat.dispose();
    this.lights?.dispose(); this.lights = null; this.reds?.dispose(); this.reds = null;
  }
}

/**
 * Stand-ins for the city's own chunks (city.js): while a chunk of blocks is not built, near the start or after it was let go
 * behind the player, each of its buildings stands as plain boxes of its own footprint, storeys and wall colour, with the far
 * stand-ins' windows (lit at night), so nothing is missing from the skyline and its memory is a few hundred bytes a building.
 * One mesh a chunk, shown only while the chunk is not built. colourOf(building) gives a wall's colour.
 */
export class Standins {
  constructor(parent, plan, chunks, { colourOf, roof = '#55575a' } = {}) {
    const { map, lit } = pictures(), R = rng((plan.seed || 1) * 89 + 3), top = new Color(roof), col = new Color();
    this.mat = new MeshStandardMaterial({ map, emissiveMap: lit, emissive: '#ffffff', emissiveIntensity: 0, vertexColors: true, roughness: .85, metalness: .05, name: 'city stand-ins' });
    this.group = new Group(); this.group.name = 'city stand-ins'; parent.add(this.group);
    const ids = new Map(); for (const c of chunks.values()) for (const b of c.blocks) ids.set(b.id, c);
    const per = new Map();
    for (const b of plan.buildings) { const c = ids.get(b.block); if (!c) continue; let L = per.get(c); if (!L) per.set(c, L = []); L.push(b); }
    this.count = 0;
    for (const [c, list] of per) {
      const P = [], N = [], U = [], C = [], I = [];
      const quad = (p, n, uv, k) => { const i = P.length / 3; for (let q = 0; q < 4; q++) { P.push(...p[q]); N.push(...n); U.push(...uv[q]); C.push(k.r, k.g, k.b); } I.push(i, i + 1, i + 2, i, i + 2, i + 3); };
      for (const b of list) {
        col.set(colourOf(b)); const du = Math.floor(R() * 8) / 8, dv = Math.floor(R() * 8) / 8;
        for (const p of b.parts) {
          const { x0, x1, z0, z1 } = p, y0 = p.y0 - .2, y1 = p.y1, H = (y1 - y0) / 28;
          for (const [ax, az, bx, bz, nx, nz] of [[x0, z1, x1, z1, 0, 1], [x1, z1, x1, z0, 1, 0], [x1, z0, x0, z0, 0, -1], [x0, z0, x0, z1, -1, 0]]) {
            const L = Math.hypot(bx - ax, bz - az) / 24;
            quad([[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], [nx, 0, nz], [[du, dv], [du + L, dv], [du + L, dv + H], [du, dv + H]], col);
          }
          quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [[.01, .01], [.01, .01], [.01, .01], [.01, .01]], top);
        }
        this.count++;
      }
      const m = new Mesh(geometry(P, N, U, C, I), this.mat); m.name = 'city stand-ins ' + c.key; m.castShadow = true; m.receiveShadow = true;
      m.matrixAutoUpdate = false; m.updateMatrix(); m.userData.noDetail = true;
      this.group.add(m); c.stand = m;
    }
  }
  /** night 0..1: the lit windows. */
  set night(n) { this.mat.emissiveIntensity = n * 1.1; }
  dispose() { this.group.removeFromParent(); for (const m of this.group.children) m.geometry.dispose(); this.mat.dispose(); }
}
