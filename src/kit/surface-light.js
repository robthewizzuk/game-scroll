// Indirect diffuse light for small procedural sets. The connections between
// patches of wall and floor are independent of the camera, the sun's colour
// and the lights' brightness. Solve those connections once. Recolour them
// when the light changes and write a tiny light map on each receiver.
// Only the receiver pays for a filtered read. No G-buffer or frame history.
import {
  Box3, BufferAttribute, Color, DataTexture, LinearFilter, Vector3,
} from 'three';
import { FluidLight } from './fluid-light.js';
import { lightLinks, MAX_PATCHES, WEIGHT_SCALE } from './light-links.js';

const FACES = ['+x', '-x', '+y', '-y', '+z', '-z'];
const MAX_PANELS = 12, RANGE = 8;
const positive = (x, fallback) => Number.isFinite(x) && x > 0 ? x : fallback;
const energy = (x, fallback) => Number.isFinite(x) ? Math.max(0, x) : fallback;
const clip = x => Math.max(0, Math.min(1, x));
const time = () => performance.now();

function layout(mesh, face) {
  const geo = mesh?.geometry, p = geo?.parameters, mat = mesh?.material;
  if (!mat?.isMeshStandardMaterial || mat.lightMap || !geo?.index || !geo.attributes.uv) {
    throw Error('Use a dedicated standard material with an unused light map');
  }
  if (geo.type === 'PlaneGeometry') return { sx: Math.floor(p.widthSegments), sy: Math.floor(p.heightSegments), start: 0, face: false };
  const side = FACES.indexOf(face);
  if (geo.type !== 'BoxGeometry' || side < 0 || geo.attributes.uv1) {
    throw Error('Use a PlaneGeometry or one local face of a BoxGeometry with unused uv1');
  }
  const sx = side < 2 ? p.depthSegments : p.widthSegments, sy = side === 2 || side === 3 ? p.depthSegments : p.heightSegments;
  return { sx: Math.floor(sx), sy: Math.floor(sy), start: geo.index.getX(geo.groups[side].start), face: true };
}

// Read the same vertices, including displaced heights, as the drawn surface.
// Plane and Box rows run top to bottom. A DataTexture starts at v=0.
function surface(mesh, face, spacing) {
  const { sx, sy, start, face: box } = layout(mesh, face), { position } = mesh.geometry.attributes;
  mesh.updateWorldMatrix(true, false);
  const point = (i, j) => new Vector3().fromBufferAttribute(position, start + i + (sy - j) * (sx + 1)).applyMatrix4(mesh.matrixWorld);
  const at = (u, v) => {
    const i = Math.min(sx - 1, Math.floor(u * sx)), j = Math.min(sy - 1, Math.floor(v * sy));
    const a = u * sx - i, b = v * sy - j;
    return point(i, j).lerp(point(i + 1, j), a).lerp(point(i, j + 1).lerp(point(i + 1, j + 1), a), b);
  };
  const origin = at(0, 0), across = at(1, 0).sub(origin), up = at(0, 1).sub(origin);
  const length = vec => Math.min(24, Math.max(2, Math.round(vec.length() / spacing)));
  const nx = length(across), ny = length(up);
  if (!(sx > 0 && sy > 0 && nx * ny > 0) || !across.lengthSq() || !up.lengthSq()
      || !Number.isFinite(across.lengthSq() + up.lengthSq())) throw Error('Empty surface');
  return { mesh, at, origin, across, up, nx, ny, box, start, vertices: (sx + 1) * (sy + 1) };
}

function attach(panel, range) {
  const { mesh, nx, ny, box, start, vertices } = panel;
  const { geometry: geo, material: mat } = mesh;
  const width = nx + Number(box);
  const map = new DataTexture(new Uint8Array(width * ny * 4), width, ny);
  map.minFilter = map.magFilter = LinearFilter;
  // The other five sides sample a black guard column. Keep the original
  // material's UVs, including repeated detail textures, completely intact.
  if (box) {
    const uv = geo.attributes.uv, coords = new BufferAttribute(new Float32Array(uv.count * 2), 2);
    for (let i = start; i < start + vertices; i++) coords.setXY(i, (1.5 + uv.getX(i) * (nx - 1)) / width, uv.getY(i));
    geo.setAttribute('uv1', coords); panel.coords = coords;
    map.channel = 1;
  }
  panel.mat = mat; panel.geo = geo; panel.map = map; panel.intensity = mat.lightMapIntensity;
  map.name = 'gs-surface-bounce';
  map.needsUpdate = true;
  panel.range = range;
  mat.lightMap = map; mat.lightMapIntensity = range; mat.needsUpdate = true;
}

function detach({ mat, geo, coords, map, intensity }) {
  if (!map) return;
  if (mat.lightMap === map) {
    mat.lightMap = null; mat.lightMapIntensity = intensity; mat.needsUpdate = true;
  }
  if (coords && geo.attributes.uv1 === coords) geo.deleteAttribute('uv1');
  map.dispose();
}

// Analytic slab overlap. The parameter is in [0,1] between patches or
// unbounded towards the sun. Sources on a wall may leave that wall.
function blocked(boxes, p, x, y, z, end = 1) {
  for (const b of boxes) {
    let lo = .0005, hi = end - .0005;
    const { min, max } = b;
    if (Math.abs(x) < 1e-8) { if (p.x <= min.x || p.x >= max.x) continue; }
    else {
      const a = (min.x - p.x) / x, c = (max.x - p.x) / x;
      lo = Math.max(lo, Math.min(a, c)); hi = Math.min(hi, Math.max(a, c));
      if (hi <= lo) continue;
    }
    if (Math.abs(y) < 1e-8) { if (p.y <= min.y || p.y >= max.y) continue; }
    else {
      const a = (min.y - p.y) / y, c = (max.y - p.y) / y;
      lo = Math.max(lo, Math.min(a, c)); hi = Math.min(hi, Math.max(a, c));
      if (hi <= lo) continue;
    }
    if (Math.abs(z) < 1e-8) { if (p.z <= min.z || p.z >= max.z) continue; }
    else {
      const a = (min.z - p.z) / z, c = (max.z - p.z) / z;
      lo = Math.max(lo, Math.min(a, c)); hi = Math.min(hi, Math.max(a, c));
    }
    if (hi > lo) return true;
  }
  return false;
}

function sample(panel, patches) {
  const { at, nx, ny } = panel;
  panel.first = patches.length;
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const u = (x + .5) / nx, v = (y + .5) / ny;
    const du = at((x + 1) / nx, v).sub(at(x / nx, v));
    const dv = at(u, (y + 1) / ny).sub(at(u, y / ny));
    const n = du.cross(dv), area = n.length();
    n.normalize();
    const p = at(u, v).addScaledVector(n, .001);
    patches.push({ panel, p, n, area });
  }
}

// One reciprocal exchange per visible pair, softened by both footprints.
// Store by receiver. A bounded row sum keeps repeated bounces energy-losing
// even around concave corners and overlapping approximations.
function transport(patches, boxes) {
  const rows = patches.map(() => []), delta = new Vector3();
  for (let i = 0; i < patches.length; i++) {
    const a = patches[i];
    for (let j = i + 1; j < patches.length; j++) {
      const b = patches[j];
      delta.subVectors(b.p, a.p);
      const front = delta.dot(a.n), back = -delta.dot(b.n);
      if (front <= 0 || back <= 0) continue;
      const d = delta.lengthSq();
      const w = front * back / (d * (Math.PI * d + .5 * (a.area + b.area)));
      if (w * Math.max(a.area, b.area) < .0001 || blocked(boxes, a.p, delta.x, delta.y, delta.z)) continue;
      rows[i].push(j * 3, w * b.area);
      rows[j].push(i * 3, w * a.area);
    }
  }
  return lightLinks(rows, true);
}

function exchange({ ends, links }, send, received, reflect, next) {
  for (let i = 0, j = 0; i < ends.length; i++) {
    const end = ends[i], k = i * 3;
    let r = 0, g = 0, b = 0;
    for (; j < end; j++) {
      const v = links[j], f = v & 1023, w = v >>> 10;
      r += send[f] * w; g += send[f + 1] * w; b += send[f + 2] * w;
    }
    r /= WEIGHT_SCALE; g /= WEIGHT_SCALE; b /= WEIGHT_SCALE;
    received[k] += r; received[k + 1] += g; received[k + 2] += b;
    next[k] = r * reflect[k]; next[k + 1] = g * reflect[k + 1]; next[k + 2] = b * reflect[k + 2];
  }
}

function fillMap(panel, incoming, strength) {
  const { map, nx, ny, first, box } = panel;
  const data = map.image.data, gain = strength * 255 / panel.range;
  let changed = false, k = first * 3, j = 0;
  for (let y = 0; y < ny; y++) {
    if (box) j += 4;
    for (let x = 0; x < nx; x++) {
      for (let c = 0; c < 3; c++) {
        const value = Math.min(255, Math.max(0, Math.round(incoming[k++] * gain)));
        if (data[j] !== value) { data[j] = value; changed = true; }
        j++;
      }
      data[j++] = 255;
    }
  }
  if (changed) map.needsUpdate = true;
  return changed;
}

export class SurfaceLight {
  constructor({ sun = null, spacing = .6, strength = 1, bounces = 2, ambient = .12 } = {}) {
    this.sun = sun; this.spacing = Math.max(.05, positive(spacing, .6));
    this.strength = energy(strength, 1); this.bounces = Math.min(3, Math.round(energy(bounces, 2)));
    this.ambient = energy(ambient, .12); this.panels = []; this.blockers = []; this.dirty = true;
    this.direction = new Vector3(); this.xyz = new Vector3(); this.target = new Vector3();
    this.info = { patches: 0, links: 0, bytes: 0, linkBytes: 0, builds: 0, updates: 0, uploads: 0, buildMs: 0, updateMs: 0 };
  }
  add(mesh, { face, albedo } = {}) {
    if (this.ready || this.panels.length >= MAX_PANELS || this.panels.some(p => p.mesh.material === mesh?.material)) {
      throw Error('Register up to twelve separate materials before drawing');
    }
    const panel = surface(mesh, face, this.spacing);
    if (panel.box && this.panels.some(p => p.mesh.geometry === mesh.geometry)) throw Error('Each box needs its own geometry');
    panel.colour = albedo == null ? null : new Color(albedo);
    this.panels.push(panel);
    if (panel.box) this.block(mesh);
    return this;
  }
  fromFluid(mesh, fluid, options) {
    const p = this.panels.find(panel => panel.mesh === mesh);
    if (!p || this.ready || this.flow) throw Error('Add the floor before its fluid, once before drawing');
    this.flow = new FluidLight(p, fluid, options);
    return this;
  }
  block(box) {
    if (!box?.isObject3D && !box?.isBox3) throw Error('Use a Box3 or a static mesh for a light blocker');
    if (this.blockers.length >= 32) throw Error('Too many surface light blockers');
    this.blockers.push(box);
    return this.invalidate();
  }
  invalidate() { this.dirty = true; return this; }
  build() {
    const t = time(), patches = [];
    // Bound work before allocating the exchange table, even for a very large set.
    if (!this.ready) {
      const count = () => this.panels.reduce((n, p) => n + p.nx * p.ny, 0);
      while (count() > MAX_PATCHES) {
        for (const p of this.panels) {
          p.nx = Math.max(2, Math.floor(p.nx * .9)); p.ny = Math.max(2, Math.floor(p.ny * .9));
        }
      }
      for (const panel of this.panels) attach(panel, Math.max(RANGE, this.flow?.intensity || 0));
    }
    for (const p of this.panels) sample(p, patches);
    this.patches = patches;
    this.boxes = this.blockers.map(o => o.isBox3 ? o.clone() : new Box3().setFromObject(o));
    this.rows = this.bounces ? transport(patches, this.boxes) : null;
    this.flow?.build(patches, this.boxes, blocked);
    const buffer = () => new Float32Array(patches.length * 3);
    this.received = buffer();
    if (this.bounces) {
      this.reflect = buffer(); this.send = buffer(); this.next = buffer();
      this.sunWeight = new Float32Array(patches.length);
      this.previous = new Float64Array(6 + this.panels.length * 8);
      this.current = new Float64Array(this.previous.length);
    }
    this.ready = true; this.dirty = false;
    const info = this.info;
    info.patches = patches.length;
    info.links = (this.rows?.links.length || 0) + (this.flow?.rows.links.length || 0);
    info.linkBytes = (this.rows?.bytes || 0) + (this.flow?.rows.bytes || 0);
    info.bytes = this.panels.reduce((sum, p) => sum + p.map.image.data.byteLength, 0);
    info.builds++; info.buildMs = time() - t;
    this.shadow = false;
    return this;
  }
  // Comparing numbers in place keeps a quiet room allocation-free. A fluid
  // lighting its floor directly doesn't need any of the material tracking.
  materialsChanged(intensity, sc) {
    const a = this.current;
    a[0] = this.strength; a[1] = this.ambient; a[2] = intensity;
    a[3] = sc?.r ?? 0; a[4] = sc?.g ?? 0; a[5] = sc?.b ?? 0;
    let i = 6;
    for (const panel of this.panels) {
      const m = panel.mat, c = panel.colour || m.color, e = m.emissive;
      a[i++] = c.r; a[i++] = c.g; a[i++] = c.b; a[i++] = m.metalness;
      a[i++] = e.r; a[i++] = e.g; a[i++] = e.b; a[i++] = m.emissiveIntensity;
    }
    for (let k = 0; k < i; k++) if (a[k] !== this.previous[k]) {
      this.current = this.previous; this.previous = a;
      return true;
    }
    return false;
  }
  update() {
    if (!this.panels.length) return;
    if (this.dirty) this.build();
    const sun = this.sun, dir = this.xyz;
    if (sun && this.bounces) {
      sun.getWorldPosition(dir); sun.target.getWorldPosition(this.target);
      dir.sub(this.target).normalize();
    }
    else dir.set(0, 1, 0);
    const intensity = sun?.visible ? sun.intensity : 0, sc = sun?.color;
    const changed = !this.shadow || dir.distanceToSquared(this.direction) > .000001;
    const relight = this.bounces ? this.materialsChanged(intensity, sc) : this.lastStrength !== this.strength;
    if (!changed && !relight && !this.flow?.dirty) return;
    const t = time();
    this.lastStrength = this.strength;
    if (changed) {
      this.direction.copy(dir); this.shadow = true;
      if (this.bounces) for (let i = 0; i < this.patches.length; i++) {
        const { p, n } = this.patches[i], k = n.dot(dir);
        this.sunWeight[i] = k > 0 && !blocked(this.boxes, p, dir.x, dir.y, dir.z, Infinity) ? k : 0;
      }
    }
    const { send, reflect, received } = this;
    received.fill(0);
    this.flow?.add(received);
    if (this.bounces) for (let i = 0; i < this.patches.length; i++) {
      const k = i * 3, a = this.patches[i], m = a.panel.mat, c = a.panel.colour || m.color, e = m.emissive;
      const light = intensity * this.sunWeight[i], diffuse = 1 - clip(m.metalness), glow = m.emissiveIntensity * Math.PI;
      reflect[k] = clip(c.r * diffuse); reflect[k + 1] = clip(c.g * diffuse); reflect[k + 2] = clip(c.b * diffuse);
      send[k] = (received[k] + this.ambient + light * (sc?.r ?? 0)) * reflect[k] + e.r * glow;
      send[k + 1] = (received[k + 1] + this.ambient + light * (sc?.g ?? 0)) * reflect[k + 1] + e.g * glow;
      send[k + 2] = (received[k + 2] + this.ambient + light * (sc?.b ?? 0)) * reflect[k + 2] + e.b * glow;
    }
    for (let i = 0; i < this.bounces; i++) {
      exchange(this.rows, this.send, received, reflect, this.next);
      const swap = this.next; this.next = this.send; this.send = swap;
    }
    for (const p of this.panels) if (fillMap(p, received, this.strength)) this.info.uploads++;
    this.info.updateMs = time() - t; this.info.updates++;
  }
  remove() {
    for (const p of this.panels) detach(p);
    this.panels.length = this.blockers.length = 0;
    this.flow = null;
    this.patches = this.rows = this.boxes = this.received = this.reflect = this.send = this.next = null;
    this.current = this.previous = this.sunWeight = this.sun = null;
    this.ready = false; this.dirty = true; this.info.patches = this.info.links = this.info.bytes = this.info.linkBytes = 0;
  }
}
