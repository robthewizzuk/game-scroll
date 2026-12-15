// A fixed room can spend a finite number of updates on indirect light.
// The atlas belongs to the room. The tracer, its history and scratch buffers
// are only needed while those updates are running. Always opt in explicitly.
import { Vector3 } from 'three';

function sunlight(view, direction, rgb, target) {
  const l = view.sun;
  if (l?.isDirectionalLight && l.visible && l.intensity > 0) {
    l.getWorldPosition(direction);
    l.target.getWorldPosition(target);
    direction.sub(target).normalize();
    rgb.set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity);
  } else {
    direction.set(0, 0, 0);
    rgb.set(0, 0, 0);
  }
}

export class FixedBounce {
  constructor(view, rounds, budget) {
    this.rounds = rounds; this.rays = budget.rays; this.batch = budget.batch;
    this.environment = view.scene.environment;
    this.envIntensity = view.scene.environmentIntensity;
    this.direction = new Vector3(); this.rgb = new Vector3();
    this.d = new Vector3(); this.c = new Vector3(); this.target = new Vector3();
    sunlight(view, this.direction, this.rgb, this.target);
    this.frames = 0;
  }
  valid(view, rounds, budget) {
    if (rounds !== this.rounds || budget.rays !== this.rays || budget.batch !== this.batch ||
        view.scene.environment !== this.environment || view.scene.environmentIntensity !== this.envIntensity) return false;
    sunlight(view, this.d, this.c, this.target);
    // Compare to the original state so many small changes add up. A light
    // that follows the camera without turning should leave the atlas alone.
    return this.d.distanceToSquared(this.direction) < .00001 &&
      this.c.distanceToSquared(this.rgb) <= .0001 * Math.max(1, this.rgb.lengthSq());
  }
  advance(info, tracer) {
    if (this.done || !info.on) return;
    // Count complete rounds only once geometry has arrived. A rebuilt
    // scene must have the same chance to settle as the original one.
    if (this.builds !== tracer.builds) { this.frames = 0; this.builds = tracer.builds; }
    if (++this.frames >= info.round * this.rounds && !tracer.busy) {
      this.done = { ...info, held: true, rays: 0, totalRays: info.rays * info.frames };
    }
  }
}

export function fixedRounds(spec) {
  if (spec.kind !== 'traced' || !spec.box || !Number.isFinite(spec.rounds)) return 0;
  return Math.max(0, Math.min(64, Math.round(spec.rounds)));
}
