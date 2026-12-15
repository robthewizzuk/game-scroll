// A shallow luminous fluid already knows where the source of the light is.
// Project its existing position snapshot onto the floor it flows over. Each
// occupied cell has fixed neighbours that it can light, even out of view.
// No readback requests, no walk through the screen and no light per drop.
import { Color } from 'three';
import { lightLinks, WEIGHT_SCALE } from './light-links.js';

export class FluidLight {
  constructor(panel, fluid, { colour, intensity = 6, height = .28, reach = 1.6, depth = .12 } = {}) {
    const { across: u, up: v } = panel;
    const det = u.x * v.z - u.z * v.x;
    if (Math.abs(det) < 1e-6 || !(height > 0 && reach > 0 && depth > 0)
        || !Number.isFinite(height + reach + depth) || !fluid?.sim?.P) {
      throw Error('A glowing fluid needs an XZ floor and positive height, reach and depth');
    }
    if (!Number.isFinite(intensity) || intensity < 0) throw Error('Use a finite, non-negative glow intensity');
    this.panel = panel; this.fluid = fluid;
    this.ux = v.z / det; this.uz = -v.x / det; this.vx = -u.z / det; this.vz = u.x / det;
    this.colour = new Color(colour ?? fluid.look.colour); this.intensity = intensity;
    this.height = height; this.reach = reach; this.depth = depth;
  }
  build(patches, boxes, blocked) {
    const { first, nx, ny } = this.panel;
    this.density = new Float32Array(nx * ny);
    const rows = []; this.seen = null;
    const reach2 = this.reach ** 2;
    for (let j = 0; j < nx * ny; j++) {
      const { p, area } = patches[first + j], row = [];
      for (let k = 0; k < patches.length; k++) {
        const { p: q, n } = patches[k];
        const dx = p.x - q.x, dz = p.z - q.z, dy = p.y - q.y + this.height;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= reach2) continue;
        const facing = n.x * dx + n.y * dy + n.z * dz;
        if (facing <= 0 || blocked(boxes, q, dx, dy, dz)) continue;
        // A patch of lava is an extended source. Soften its near field by
        // the area it covers and fade continuously at the finite cutoff.
        const w = facing / Math.sqrt(d2) * area / (Math.PI * d2 + area) * (1 - d2 / reach2) ** 2;
        if (w > .0005) row.push(k * 3, w);
      }
      rows.push(row);
    }
    this.rows = lightLinks(rows);
  }
  get dirty() {
    const s = this.fluid.sim;
    return this.seen !== s || this.stamp !== s.stamp || this.alive !== s.alive;
  }
  // Deposit volume bilinearly. Moving a drop through a cell edge transfers
  // its influence smoothly. A deeper column eventually stops getting brighter.
  add(out) {
    const s = this.seen = this.fluid.sim;
    this.stamp = s.stamp; this.alive = s.alive;
    if (!s.alive) return;
    const { origin, nx, ny, across: u, up: v } = this.panel;
    const perCell = Math.abs(u.x * v.z - u.z * v.x) / (nx * ny);
    const a = this.density, { P, h } = s;
    a.fill(0);
    for (let i = 0; i < s.N * 4; i += 4) {
      if (!(P[i + 3] > 0)) continue;
      const x = s.ox + h * P[i] - origin.x, z = s.oz + h * P[i + 2] - origin.z;
      const fx = (x * this.ux + z * this.uz) * nx - .5, fz = (x * this.vx + z * this.vz) * ny - .5;
      if (fx < -.5 || fx > nx - .5 || fz < -.5 || fz > ny - .5) continue;
      const left = Math.min(nx - 2, Math.max(0, Math.floor(fx))), top = Math.min(ny - 2, Math.max(0, Math.floor(fz)));
      const t = Math.max(0, Math.min(1, fx - left)), f = Math.max(0, Math.min(1, fz - top));
      const j = left + top * nx;
      a[j] += (1 - t) * (1 - f); a[j + 1] += t * (1 - f);
      a[j + nx] += (1 - t) * f; a[j + nx + 1] += t * f;
    }
    const { r, g, b } = this.colour, volume = s.drop / (this.depth * perCell);
    const { ends, links } = this.rows;
    for (let j = 0; j < a.length; j++) {
      if (!a[j]) continue;
      const energy = (1 - Math.exp(-a[j] * volume)) * this.intensity / WEIGHT_SCALE;
      const end = ends[j];
      for (let i = j ? ends[j - 1] : 0; i < end; i++) {
        const k = links[i] & 1023, w = (links[i] >>> 10) * energy;
        out[k] += r * w; out[k + 1] += g * w; out[k + 2] += b * w;
      }
    }
  }
}
