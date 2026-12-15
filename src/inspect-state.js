// Studio samples the card on demand. Never retain the worlds, owners or the raw
// user data returned by game.inspect() in the panel or in a replay.
import { ownedResources } from './kit/cleanup.js';
import { jobSnapshots } from './kit/jobs.js';
import { actorSnapshots } from './kit/actor-inspect.js';
import { tickRate } from './kit/tick.js';

const round = n => Math.round(1000 * n) / 1000;
const vector = p => p && [p.x, p.y, p.z].filter(Number.isFinite).map(round);
const label = (b, bodies) => {
  const tag = typeof b.tag === 'string' ? b.tag : typeof b.kind === 'string' ? b.kind : 'body';
  return `${tag.slice(0, 32)} #${bodies.indexOf(b)}`;
};

export function contacts(world) {
  const three = Array.isArray(world.bodies), bodies = three ? world.bodies : world.things;
  const pairs = [], inspected = new Set();
  let read = 0;
  for (const body of bodies) {
    if (body.dead || !body.collider || body.fixed) continue;
    if (read >= 96 || pairs.length >= 32) break;
    read++;
    for (const item of three ? body.touching() : world.contacts(body)) {
      const other = three ? item : item.thing;
      if (other?.dead || !other?.collider || inspected.has(other)) continue;
      const hit = three && world.contact(body.collider, other.collider);
      if (three && !hit) continue;
      pairs.push({
        a: label(body, bodies), b: label(other, bodies),
        ...(three ? { at: vector(hit.at), normal: vector(hit.normal) }
          : { at: [round(item.x), round(item.y)], normal: [round(item.nx), round(item.ny)], force: round(item.force) }),
      });
      if (pairs.length >= 32) break;
    }
    inspected.add(body);
  }
  return { dimensions: three ? 3 : 2, bodies: bodies.length, sampled: read, pairs };
}

// Small, plain snapshots only. Keep cycles, getters and huge scene graphs out.
export function summary(value, depth = 0, limit = { left: 200 }) {
  if (limit.left-- <= 0) return '…';
  if (typeof value === 'string') return value.slice(0, 160);
  if (typeof value === 'number') return round(value);
  if (value == null || typeof value === 'boolean') return value;
  if (typeof value !== 'object' || depth >= 5) return '…';
  if (Array.isArray(value)) {
    const out = [];
    for (let i = 0; i < Math.min(value.length, 24) && limit.left > 0; i++) {
      const item = Object.getOwnPropertyDescriptor(value, i);
      out.push(item && 'value' in item ? summary(item.value, depth + 1, limit) : '…');
    }
    return out;
  }
  const out = Object.create(null);
  for (const key in value) {
    if (limit.left <= 0) break;
    const item = Object.getOwnPropertyDescriptor(value, key);
    if (item && 'value' in item) out[key.slice(0, 64)] = summary(item.value, depth + 1, limit);
  }
  return out;
}

function inspect(read, sample) {
  try { return sample ? sample(read) : read(); }
  catch (e) { return { error: String(e.message || e).slice(0, 160) }; }
}

// Only the game's callbacks use the replay clock. Worker ages belong to the app.
export function inspectCard(card, sample) {
  if (!card) return null;
  const { def, input, game } = card;
  return {
    game: def.id, state: card.state, tick: card.makerTicks || 0, rate: tickRate(def),
    score: card.score, size: [card.w, card.h],
    scene: inspect(() => summary(game?.inspect?.() ?? {}), sample),
    input: {
      pointers: [...(input?.pointers || [])],
      keys: Object.fromEntries([...(input?.keys || [])].map(([key, sources]) => [key, [...sources]])),
      actions: inspect(() => summary(game?.actions?.snapshot?.() || {}), sample),
    },
    contacts: ownedResources(card).filter(w => w.world).slice(0, 8).map(w => inspect(() => contacts(w))),
    actors: inspect(() => actorSnapshots(card)), jobs: jobSnapshots(),
  };
}

// Keep the expectation that failed. Trim everything after the first divergent
// tick and pin the same edits the inspector tested, so the normal CLI and MCP
// runner reproduce the failure with the downloaded file alone.
export function failingCase(tape, tick, pins = {}) {
  const through = ([at]) => at <= tick;
  const changes = (tape.knobChanges || []).filter(through).flatMap(([at, after, values]) => {
    const kept = Object.entries(values).filter(([name]) => !Object.hasOwn(pins, name));
    return kept.length ? [[at, after, Object.fromEntries(kept)]] : [];
  });
  return {
    ...tape, ticks: tick + 1, inputs: tape.inputs.filter(through), checks: tape.checks.filter(through),
    ...(tape.dts && { dts: tape.dts.slice(0, tick + 1) }),
    knobs: { ...tape.knobs, ...pins }, knobChanges: changes,
  };
}
