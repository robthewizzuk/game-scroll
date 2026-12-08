// Props that move like they're alive (gs.models.Springy): a springy squash and stretch as they pop into being, are set
// down and picked up, a wobble when tapped or bumped, a swell and a twist as they vanish, and their own small movements
// from bring() (an animal breathes, a fan's blades turn, a flag flies, a ghost bobs, a candle burns, a lamp glows).
// Each prop's shape sits in a "flex" group at its base (flexFor), so it squashes onto what it stands on, not about its
// middle. The springs are gs.camera's Spring, the same at any frame rate, and a prop at rest costs nothing a frame.
//
//   const pop = new gs.models.Springy({ view: v, fx });       // in make() or reset()
//   const pivot = new THREE.Group(); flexFor(pivot, thing, size); scene.add(pivot);   // size: the thing's box size
//   pop.appear(pivot);  pop.land(pivot);  pop.wobble(pivot);  pop.vanish(pivot, () => scene.remove(pivot));
//   pop.life(pivot, { still: true });                         // its own movements once it is put down
//   update(dt) { pop.update(dt, placed); }                    // placed: the ones with lives to run
//
// A prop is its pivot (an Object3D), or an object of the game's own with the pivot on it as `pivot`; the kit keeps its
// springs on it as `flexing` and what bring() gave as `life` (life.open('lid', 1) etc.).
import * as THREE from 'three';
import { Spring } from '../gunrig.js';
import { fits, bring } from './gen-kits.js';

// how each move feels: freq (Hz) and damp (1 no overshoot, lower bouncier) of the three springs, and the kicks
/** How each move feels (Springy({ feel }) changes any of it). */
export const FEEL = Object.freeze({
  size: { freq: 2.6, damp: .52 },   // its overall size: pops in past full size and back
  squash: { freq: 3.4, damp: .32 }, // up-and-down stretch (+) and squash (-), the width keeping its volume
  tilt: { freq: 2.2, damp: .2 },    // a rock about its base, for a wobble
  pop: .32,        // how tall it stretches as it appears
  land: -.26,      // how flat it squashes as it is set down
  lift: .16,       // the stretch as it is picked up
  poke: .22,       // how far a tap rocks it (radians)
  bump: .09,       // how far brushing past it rocks it
  vanish: { freq: 3, swell: .7 },   // shrinking away: how quick (Hz, about .35 s in all) and how much it swells first
  lights: 2,       // props that may light the scene at once (a lamp, a candle): each is a light
  // how strong a prop's own light is ({ i, reach }), or null for bring()'s own (6, reaching a couple of metres: a
  // lantern outdoors; indoors against a pale wall that is far too much: a small room wants about { i: .35, reach: .85 })
  glow: null,
});
const BASE = FEEL;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Wraps a prop's shape (already centred on its pivot) in a flex group whose origin is the middle of its base. */
export function flexFor(pivot, thing, size) {
  const flex = new THREE.Group();
  flex.name = 'flex'; flex.position.y = -size.y / 2; thing.position.y += size.y / 2;
  flex.add(thing); pivot.add(flex); pivot.userData.flex = flex; pivot.userData.thing = thing;
  return flex;
}

/** The scale a squash value gives: taller and thinner above 0, flatter and wider below, about the same volume. */
export function squashScale(q, k = 1) {
  const y = clamp(1 + q, .45, 1.8);
  return { y: y * k, xz: k / Math.sqrt(y) };
}

/**
 * opts: view (the HD view, for bring()'s lights and fire), fx (gs.fx3d effects, for fire), feel (any of FEEL to change:
 * { pop: .5, glow: { i: .35, reach: .85 } }), sound (a function the game may hang on it).
 */
export function Springy({ view, fx, feel = {}, sound = () => {} } = {}) {
  const FEEL = { ...BASE, ...feel };
  const moving = new Set();   // entries whose springs are still going
  let lit = 0;
  // a bare pivot: its entry is kept on it
  const E = x => x?.isObject3D ? (x.userData.springy ||= { pivot: x }) : x;

  // an entry's springs, made the first time it moves (recreated if a plain-JSON flexing object was loaded from storage)
  function springs(e) {
    if (e.flexing && typeof e.flexing.size?.update === 'function') return e.flexing;
    return e.flexing = { size: new Spring({ ...FEEL.size, x: 1, target: 1 }), squash: new Spring({ ...FEEL.squash }), tilt: new Spring({ ...FEEL.tilt }), dir: Math.random() * Math.PI * 2, spin: 0, gone: null, t: 0 };
  }
  function go(e) { moving.add(e); return springs(e); }

  // ---- their own small movements (gs.models.bring with no body: the stage's physics has its own box for each)
  function life(e, o = {}) {
    stop(e);
    const thing = e.pivot.userData.thing; if (!thing) return null;
    let f; try { f = fits(thing); } catch { return null; }
    const flag = f.idle?.how === 'wave';
    const light = !!f.light && lit < FEEL.lights && o.still;
    if (!f.parts?.length && !(f.idle && (!flag || o.still)) && !f.fire && !light) return null;
    try {
      e.life = bring(thing, view, false, { body: false, breaks: false, explodes: false, pickup: false, drive: false, light, fx, idle: flag && !o.still ? false : true });
    } catch { e.life = null; return null; }
    if (e.life.light) { lit++; e.life.lit = true; roomLight(e.life.light, f.light); }
    return e.life;
  }
  // a prop's light toned to FEEL.glow (a fire or a torch a little more), and a short reach
  function roomLight(l, L) {
    if (!FEEL.glow || l.i0 == null || !l.s) return;   // (a plain point light, on a view with no lamps: left as it is)
    l.i0 = FEEL.glow.i * clamp(L?.intensity ?? 1, .5, 1.6);
    l.s.reach = Math.min(l.s.reach, FEEL.glow.reach);
  }
  // stops them, keeping the thing itself (bring's remove() would take the thing away too)
  function stop(e) {
    const L = e.life; if (!L) return; e.life = null;
    L.fire?.remove?.(); L.light?.stop?.(); if (L.light?.isLight) L.light.removeFromParent();
    L.cloth?.dispose?.(); L.idleStop?.(); L.gone = true;
    if (L.lit) lit--;
    // a flag's sheet was hidden while its cloth flew
    if (L.fits?.idle?.how === 'wave') e.pivot.traverse(m => { if (m.isMesh && m.visible === false && !m.userData.flames) m.visible = true; });
  }

  const api = {
    FEEL,
    /** It pops into being: from nothing, past full size and back, stretching up as it comes. delay: seconds before it does. */
    appear(e, delay = 0) {
      e = E(e);
      const s = go(e); s.size.set(0); s.size.target = 1; s.squash.set(0); s.squash.shove(FEEL.pop); s.wait = delay; s.gone = null;
      api.apply(e);
    },
    /** It is set down: it squashes onto the surface and springs back up. */
    land(e, amount = 1) { e = E(e); const s = go(e); s.squash.shove(FEEL.land * amount); },
    /** It is picked up: a little stretch. */
    lift(e) { e = E(e); const s = go(e); s.squash.shove(FEEL.lift); },
    /** It rocks on its base (a tap, or something brushing past), with a little squash. */
    wobble(e, amount = FEEL.poke) { e = E(e); const s = go(e); s.dir = Math.random() * Math.PI * 2; s.tilt.shove(amount); s.squash.shove(-amount * .5); },
    /** It swells a touch, then shrinks away to nothing with a twist; then(e) runs when it has gone. delay: seconds before. */
    vanish(e, then = () => {}, delay = 0) {
      e = E(e);
      const s = go(e); if (s.gone) return;
      stop(e); s.gone = then; s.t = 0; s.wait = delay; s.size.damp = 1; s.size.freq = FEEL.vanish.freq; s.size.target = 0;
      s.size.push(FEEL.vanish.swell * FEEL.vanish.freq * Math.PI * 2); s.squash.shove(.18); s.spin = 9;   // (a critical spring pushed out first: it swells about 12%, then goes)
    },
    /** Starts its own small movements; still: it stands where it was put (a flag flies, a lamp may light the scene). */
    life: (e, o) => life(E(e), o),
    /** Stops them (before it is carried off, changed or removed). */
    stop: e => stop(E(e)),
    /** Is it shrinking away? */
    going: e => !!E(e)?.flexing?.gone,
    /** Puts the springs on its flex group. */
    apply(e) {
      e = E(e); const s = e.flexing, flex = e.pivot.userData.flex; if (!s || !flex) return;
      const k = Math.max(0, s.size.x), q = squashScale(s.squash.x, k);
      flex.scale.set(q.xz, Math.max(1e-3, q.y), q.xz);
      flex.rotation.set(Math.sin(s.dir) * s.tilt.x, flex.rotation.y, Math.cos(s.dir) * s.tilt.x);
    },
    /** Each frame: the springs of whatever is moving, and the small movements of those that have them. */
    update(dt, all = []) {
      for (const e of moving) {
        const s = e.flexing;
        if (s.wait > 0) { s.wait -= dt; api.apply(e); continue; }
        s.size.update(dt); s.squash.update(dt); s.tilt.update(dt);
        if (s.gone) {
          s.t += dt; s.spin *= Math.exp(-dt * 2); const flex = e.pivot.userData.flex; if (flex) flex.rotation.y += s.spin * dt;
          if (s.size.x < .02 || s.t > 1) { moving.delete(e); const then = s.gone; e.flexing = null; stop(e); then(e); continue; }
        }
        api.apply(e);
        if (!s.gone && s.size.x === s.size.target && !s.squash.x && !s.squash.v && !s.tilt.x && !s.tilt.v) moving.delete(e);
      }
      for (const x of all) { const e = E(x); if (e.life && !e.life.gone) { try { e.life.update(dt); } catch { stop(e); } } }
    },
    /** How many props are springing now (0 once all are at rest). */
    get busy() { return moving.size; },
    /** For a sound with it. */
    sound,
  };
  return api;
}
