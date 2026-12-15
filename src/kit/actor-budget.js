// Per-tick work limits for optional, repeatable jobs. Wall time is diagnostic only.
// Nearby queries get a three-tick lead. Once a distant request is older, it goes first.
// Stable ids break ties even if the game iterates its actors in a different order.
import { INSPECT_ACTORS, actorNow, routePoints, watchActors } from './actor-inspect.js';
import { timed } from './prof.js';

function limit(value, min = 0) {
  if (!Number.isSafeInteger(value) || value < min) throw new RangeError('ActorBudget needs whole, non-negative limits and every >= 1');
  return value;
}
function first(a, b) {
  if (a.rank !== b.rank) return a.rank - b.rank;
  if (typeof a.id !== typeof b.id) return typeof a.id === 'number' ? -1 : 1;
  return a.id < b.id ? -1 : a.id === b.id ? 0 : 1;
}
const label = x => typeof x === 'string' ? x.slice(0, 80) : '';
function snapshot(group, steering) {
  const agents = [];
  for (const item of steering || group.rows.values()) {
    // A crowd may have spawned an agent since the last tick. Never run
    // the game's proximity callback just to fill its unsampled fields.
    const row = steering ? group.rows.get(item.id) || { near: null, ms: 0 } : item;
    const { id, near, ms, decision, route, blocked, fallback } = row;
    const pending = ['path', 'perception', 'distant'].filter(key => row[key]);
    if (steering) {
      const lastJob = row.kind ? { kind: row.kind, tick: row.reported, decision, blocked, fallback } : null;
      agents.push({ ...item, near, ms, pending, lastJob });
    } else agents.push({ id, near, ms, decision, route: routePoints(route), blocked, fallback, pending });
    if (agents.length === 48) break;
  }
  return { name: group.name, tick: group.tick, ms: group.ms, counts: { ...group.counts }, agents };
}

function run(group, row, key, fn, dt) {
  const trace = INSPECT_ACTORS && group.trace, t = trace ? actorNow() : 0;
  const result = fn(row.actor, dt);
  row[key] = 0;
  if (!trace) return;
  row.ms += actorNow() - t;
  const route = key === 'path' || Array.isArray(result) || result?.route !== undefined;
  const decision = typeof result === 'string' ? result : result?.decision;
  if (!route && decision === undefined && result?.blocked === undefined && result?.fallback === undefined) return;
  row.kind = key; row.reported = group.tick;
  row.decision = label(decision);
  if (route) row.route = routePoints(Array.isArray(result) ? result : result?.route);
  row.blocked = result?.blocked !== undefined ? label(result.blocked) : key === 'path' && !row.route.length ? 'no route' : '';
  row.fallback = label(result?.fallback);
}

function queries(group, key, wants, fn, max, dt) {
  const queue = group.queue;
  for (const row of group.rows.values()) {
    if (!fn || (wants && !wants(row.actor))) { row[key] = 0; continue; }
    row[key] ||= group.tick;
    row.rank = row[key] - (row.near ? 3 : 0);
    queue.push(row);
  }
  const n = Math.min(max, queue.length);
  if (n) queue.sort(first);
  for (let i = 0; i < n; i++) run(group, queue[i], key, fn, dt);
  const waiting = queue.length - n;
  queue.length = 0;
  if (key === 'path') { group.counts.paths = n; group.counts.pathQueue = waiting; }
  else { group.counts.perception = n; group.counts.perceptionQueue = waiting; }
}

/** One per independent group. update() consumes one simulation tick. Queued work is ordered by age and id.
 * Requests are offered again each tick. A changed goal is read fresh, a vanished actor is forgotten.
 * Visual detail changes only the distant show() calls. Position, rules and decisions belong to the game. */
export class ActorBudget {
  constructor({ name = 'Actors', paths = 2, perception = 8, distant = 16, every = 4 } = {}) {
    this.name = label(name);
    this.paths = limit(paths); this.perception = limit(perception); this.detail(distant, every);
    this.rows = new Map(); this.queue = [];
    this.clear();
    this.trace = INSPECT_ACTORS && watchActors(this, snapshot);
  }
  detail(distant, every = this.every) {
    const n = limit(distant); this.every = limit(every, 1); this.distant = n;
    return this;
  }
  clear() {
    if (this.running) throw new Error('Cannot clear an ActorBudget during update');
    this.tick = this.ms = 0; this.rows.clear();
    this.counts = { near: 0, far: 0, paths: 0, pathQueue: 0, perception: 0, perceptionQueue: 0, distant: 0, distantQueue: 0 };
    return this;
  }
  update(dt, actors, { near, wantsPath, path, wantsPerception, perceive, show } = {}) {
    if (!(dt > 0) || !Number.isFinite(dt)) return this;
    if (this.running) throw new Error('An ActorBudget cannot update recursively');
    const trace = INSPECT_ACTORS && this.trace, t = trace ? actorNow() : 0;
    const { counts, rows, queue } = this, tick = ++this.tick;
    this.running = true;
    try {
      counts.near = counts.far = 0;
      for (const actor of actors) {
        const id = actor.id;
        if (!(Number.isSafeInteger(id) || (typeof id === 'string' && id.length > 0 && id.length <= 80))) throw new TypeError('An actor needs a stable integer or short string id');
        let row = rows.get(id);
        if (!row) {
          row = { id, path: 0, perception: 0, distant: 0, elapsed: 0, shown: 0 };
          if (trace) row.decision = row.blocked = row.fallback = '';
          rows.set(id, row);
        }
        if (row.tick === tick) throw new Error('Duplicate actor id ' + id);
        row.tick = tick; row.actor = actor;
        if (trace) row.ms = 0;
        row.near = near ? !!near(actor) : true;
        if (row.near) counts.near++; else counts.far++;
      }
      for (const [id, row] of rows) if (row.tick !== tick) rows.delete(id);
      queries(this, 'perception', wantsPerception, perceive, this.perception, dt);
      queries(this, 'path', wantsPath, path, this.paths, dt);
      for (const row of rows.values()) {
        if (!show) { row.distant = row.elapsed = 0; continue; }
        row.elapsed += dt;
        if (row.near) {
          run(this, row, 'distant', show, row.elapsed);
          row.elapsed = 0; row.shown = tick;
        } else if (!row.shown || tick - row.shown >= this.every) {
          row.distant ||= tick; row.rank = row.distant; queue.push(row);
        } else row.distant = 0;
      }
      const n = Math.min(this.distant, queue.length);
      counts.distant = n; counts.distantQueue = queue.length - n;
      if (n) queue.sort(first);
      for (let i = 0; i < n; i++) {
        const row = queue[i];
        run(this, row, 'distant', show, row.elapsed);
        row.elapsed = 0; row.shown = tick;
      }
    } finally {
      // Never hold a live agent, target or its callback between ticks.
      for (const row of rows.values()) row.actor = null;
      queue.length = 0; this.running = false;
      if (trace) this.ms = actorNow() - t;
    }
    return this;
  }
}
timed(ActorBudget.prototype, 'update', 'AI jobs');
