// A wet night in a gs.city City (Next Gen views): water running in the gutters while the street is wet, and steam out of the
// drains on a cold wet night. Both read the weather the game made (links.js: gs.sky Weather), and both are cheap:
//
//   gutters: one mesh for the whole city, a thin strip along each kerb on both sides of every road, made once from the plan
//     (a quarter-size city: a few hundred quads). A smooth dark film whose ripples (a normal picture made in code, no file)
//     run along it, so the street's reflections (screen-space, or traced on WebGPU) streak and move in it. Shown only once
//     the street is wet through (weather.wet over a third); its ripples run faster while it rains.
//   steam: soft puffs from the drains within 30 m of the player, a few a second each, lit by the lamps near them (gs.hd
//     Particles); at night, and more when it is wet. The budget governor may turn it off ('steam').
//
// Kit use only (city.js: City makes one when it is on a Next Gen view; wet: false keeps it out).
import { BufferAttribute, BufferGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, RepeatWrapping, RGBAFormat, Vector2 } from 'three';
import { Particles } from './hd3d.js';
import { groundAt } from './city.js';

const GUTTER_W = .34, GUTTER_IN = .07, GUTTER_Y = .014, STEAM_R = 30;

// the gutters' ripples: long ridges along the flow (u), broken and wobbling across it, as a tangent-space normal picture
let RIPPLES = null;
function ripples() {
  if (RIPPLES) return RIPPLES;
  const N = 64, d = new Uint8Array(N * N * 4), h = (x, y) => {
    const u = x / N * Math.PI * 2, v = y / N * Math.PI * 2;
    return Math.sin(u * 3 + Math.sin(v * 2) * 1.6) * .55 + Math.sin(u * 7 + v * 3 + Math.sin(u * 2) * 2) * .3 + Math.sin(u * 13 - v * 5) * .15;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1), l = Math.hypot(dx, dy, 1.4), i = (y * N + x) * 4;
    d[i] = (-dx / l * .5 + .5) * 255; d[i + 1] = (-dy / l * .5 + .5) * 255; d[i + 2] = (1.4 / l * .5 + .5) * 255; d[i + 3] = 255;
  }
  const t = RIPPLES = new DataTexture(d, N, N, RGBAFormat); t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

/** The gutters of a plan: a strip along each kerb of each road ({ position, normal, uv }), u along it in metres / 1.5 (on a hillside, on the slope). */
export function gutterGeometry(plan) {
  const P = [], U = [], H = plan.hill, Y = z => GUTTER_Y + (H ? groundAt(plan, 0, z) : 0);
  const quad = (x0, z0, x1, z1, alongX, L) => {   // (an axis-lined strip: u along its length, v across it)
    if (H && !alongX) {   // (up a hill: cut where the climb bends, so the film lies on the road)
      const zc = [z0, z1]; for (let j = 0; j < H.zs.length; j++) for (const o of [-1, 1]) { const z = H.zs[j] + o * H.wz[j] / 2; if (z > z0 && z < z1) zc.push(z); }
      zc.sort((a, b) => a - b); if (zc.length > 2) { for (let i = 1; i < zc.length; i++) piece(x0, zc[i - 1], x1, zc[i], (zc[i - 1] - z0) / 1.5, (zc[i] - z0) / 1.5); return; }
    }
    piece(x0, z0, x1, z1, 0, L / 1.5, alongX);
  };
  const piece = (x0, z0, x1, z1, u0, u, alongX = false) => {
    const a = [x0, Y(z0), z0], b = alongX ? [x1, Y(z0), z0] : [x0, Y(z1), z1], c = [x1, Y(z1), z1], d = alongX ? [x0, Y(z1), z1] : [x1, Y(z0), z0];
    // (two triangles facing up whichever way round the corners come)
    for (const [p, q, r, uv] of [[a, b, c, [[u0, 0], [u, 0], [u, 1]]], [a, c, d, [[u0, 0], [u, 1], [u0, 1]]]]) {
      const ny = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]);
      const tri = ny >= 0 ? [[p, uv[0]], [q, uv[1]], [r, uv[2]]] : [[p, uv[0]], [r, uv[2]], [q, uv[1]]];
      for (const [v, t] of tri) { P.push(...v); U.push(...t); }
    }
  };
  for (const e of plan.edges) {
    const A = plan.nodes[e.a], B = plan.nodes[e.b]; if (e.dx < 0 || e.dz < 0) continue;   // each road once
    const alongX = e.axis === 'x', c = alongX ? A.z : A.x, a = (alongX ? A.x + A.hx : A.z + A.hz) + .5, b = (alongX ? B.x - B.hx : B.z - B.hz) - .5, half = e.width / 2;
    if (b - a < 3) continue;
    for (const sgn of [-1, 1]) {
      const o0 = c + sgn * (half - GUTTER_IN), o1 = c + sgn * (half - GUTTER_IN - GUTTER_W), lo = Math.min(o0, o1), hi = Math.max(o0, o1);
      if (alongX) quad(a, lo, b, hi, true, b - a); else quad(lo, a, hi, b, false, b - a);
    }
  }
  const g = new BufferGeometry(), n = P.length / 3, N = new Float32Array(n * 3); for (let i = 0; i < n; i++) N[i * 3 + 1] = 1;
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(N, 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2));
  g.computeBoundingSphere();
  return g;
}

export class WetStreet {
  constructor(city, { gutters = true, steam = true } = {}) {
    this.city = city; this.view = city.view; this.steamOn = !!steam; this.steamK = 1; this.flow = 0; this.puffs = 0;
    if (gutters) {
      const map = ripples().clone(); map.needsUpdate = true; map.repeat.set(1, 1);
      // (a film of water: smooth and dark, reflecting what is round it; its ripples tilt the reflections and run along the kerb)
      this.mat = new MeshStandardMaterial({ color: '#0d1114', roughness: .035, metalness: 0, normalMap: map, normalScale: new Vector2(.45, .45), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      this.mat.name = 'city gutter water';
      this.mesh = new Mesh(gutterGeometry(city.plan), this.mat); this.mesh.name = 'city gutters'; this.mesh.receiveShadow = true; this.mesh.visible = false;
      this.mesh.userData.noRelief = true; city.group.add(this.mesh);
    }
    this.drains = city.dressing?.drains || [];
    this.smoke = steam && this.drains.length ? new Particles(this.view, { max: 260, additive: false, reactive: true }) : null;
    this.owed = new Float32Array(this.drains.length).map(() => Math.random());
  }
  /** Once a frame from City.update: f where the player is. */
  update(dt, f) {
    const wx = this.city.weather(), wet = wx ? (wx.world ? wx.wet : wx.rain) : 0, rain = wx?.rain ?? 0, night = this.city.night || 0;
    if (this.mesh) {
      const on = wet > .33; this.mesh.visible = on;
      if (on) { this.flow = (this.flow + dt * (.35 + rain * .9)) % 64; this.mat.normalMap.offset.x = -this.flow; this.mat.normalScale.setScalar(.25 + rain * .35); }
    }
    if (!this.smoke) return;
    const want = this.steamOn && this.steamK > 0 ? Math.max(0, night - .3) * (.5 + wet) : 0;
    this.puffs = 0;
    if (want > 0) {
      const D = this.drains, R = STEAM_R, col = this.col ||= [.8, .82, .86];
      for (let i = 0; i < D.length; i++) {
        const d = D[i]; if (Math.abs(d.x - f.x) > R || Math.abs(d.z - f.z) > R) continue;
        this.owed[i] += dt * want * 2.2;
        while (this.owed[i] >= 1) { this.owed[i]--; this.puffs++;
          this.smoke.emit({ x: d.x + (Math.random() - .5) * .35, y: (d.y || 0) + .06, z: d.z + (Math.random() - .5) * .35, vx: (Math.random() - .5) * .15, vy: .3 + Math.random() * .25, vz: (Math.random() - .5) * .15, life: 3 + Math.random() * 1.8, size: .45, grow: 3.2, col, a: .11 + wet * .05, drag: .25, fadeIn: true, ease: 1.4, blow: .6 }); }
      }
    }
    this.smoke.update(dt);
  }
  dispose() {
    this.mesh?.removeFromParent(); this.mesh?.geometry.dispose(); this.mat?.normalMap?.dispose(); this.mat?.dispose(); this.mesh = null;
    this.smoke?.dispose(); this.smoke = null;
  }
}
