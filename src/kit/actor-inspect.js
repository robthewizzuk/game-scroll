// Studio reads a card's actor groups here. Keep the registry out of the maker API.
// A reset, a failed make pass or a released region drops its entries synchronously.
import { currentLifetime } from './cleanup.js';

// The local Studio build is optimized too. Keep its snapshots when serving
// that bundle, and leave registration and route copies out of the phone app.
export const INSPECT_ACTORS = !import.meta.env?.PROD || import.meta.env?.MODE === 'bundled';
// Replay installs a synthetic clock during game callbacks. Measure only the
// inspector's timings against the host clock, without affecting that timeline.
export const actorNow = INSPECT_ACTORS ? performance.now.bind(performance) : null;
const cards = new WeakMap(), steering = new WeakMap();
const weak = group => typeof WeakRef === 'function' ? new WeakRef(group) : { deref: () => group };

export function watchActors(group, read) {
  const scope = currentLifetime(), card = scope?.card;
  if (!card) return false;
  let groups = cards.get(card);
  if (!groups) cards.set(card, groups = new Set());
  const entry = { ref: weak(group), read };
  groups.add(entry);
  scope.onRelease(() => groups.delete(entry));
  return true;
}

// Sample the live behaviour only on inspection. A budget's last completed
// query may still be useful after its agent has stopped or switched goals.
export function watchSteering(budget, crowd, read) {
  steering.set(budget, { ref: weak(crowd), read });
}

// Only grid or ground coordinates, never the actor, a game callback, its labels or a learned model.
export function routePoints(points) {
  const out = [];
  if (Array.isArray(points)) for (let i = 0; i < Math.min(12, points.length); i++) {
    const p = points[i], x = p?.x ?? p?.[0], z = p?.z, y = p?.y ?? p?.[1];
    if (Number.isFinite(x) && Number.isFinite(z ?? y)) out.push(z != null ? { x, z } : { x, y });
  }
  return out;
}

export function actorSnapshots(card) {
  const out = [], groups = cards.get(card);
  if (groups) for (const entry of groups) {
    const group = entry.ref.deref();
    if (!group) groups.delete(entry);
    else {
      const active = steering.get(group), crowd = active?.ref.deref();
      const live = crowd ? active.read(crowd) : active ? [] : undefined;
      out.push(entry.read(group, live));
    }
    if (out.length === 8) break;
  }
  return out;
}
