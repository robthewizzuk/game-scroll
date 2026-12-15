// One place for "stop what the game started". Each kit registers how to stop, pause and resume its
// own things (music, face tracking, motion moves, Tone.js...), and the app calls stopAll() when a
// round ends or the player leaves a game, and pauseAll() / resumeAll() for the pause screen.
// A new kit that starts something only has to register here; the app needs no change.
// Not for games: they get everything through gamescroll.js.

const kits = new Map();

/** register('music', { stop, pause, resume }): any of the three can be left out. */
export function register(name, hooks) { kits.set(name, hooks); }
const run = (what) => { for (const [name, h] of kits) try { h[what]?.(); } catch (e) { console.warn('[cleanup]', name, what, e); } };
export const stopAll = () => run('stop');
export const pauseAll = () => run('pause');
export const resumeAll = () => run('resume');
export const registered = () => [...kits.keys()];

// A card survives interrupted make() passes. The current pass owns the reusable world and a
// replaceable round. A region or an optional task can own a child of any of these lifetimes.
// Keep the synchronous make/reset marker separate. Entering an async continuation must not
// turn a call during play into a request to restart the whole game.
const cards = new WeakMap();
// Studio can sample the live Rapier worlds without importing either physics engine.
// Use the same weak handles and lifetime as own(), even for a failed make pass.
const observed = import.meta.env && import.meta.env.MODE === 'bundled' ? new WeakMap() : null;
export const ownedResources = card => [...(observed?.get(card) || [])].map(ref => ref.deref()).filter(Boolean);
let owner = null, active = null;
function within(card, scope, fn) {
  const before = owner, previous = active;
  owner = card; active = scope;
  try { return fn(); } finally { owner = before; active = previous; }
}
function dispose(fn) {
  try { fn(); } catch (e) { console.warn('[cleanup] free', e); }
}

class Lifetime {
  constructor(card) {
    this.card = card;
    this.alive = true;
    this.drops = new Set();
  }
  get signal() {
    if (!this.controller) {
      this.controller = new AbortController();
      if (!this.alive) this.controller.abort();
    }
    return this.controller.signal;
  }
  child() {
    const child = new Lifetime(this.card);
    child.detach = this.onRelease(() => child.release());
    return child;
  }
  /** Returns an unsubscribe function. An operation finishing late is cleaned up immediately. */
  onRelease(fn) {
    if (!this.alive) { dispose(fn); return () => {}; }
    this.drops.add(fn);
    return () => this.drops.delete(fn);
  }
  run(fn) { if (this.alive) return within(!this.card || owner === this.card ? owner : null, this, fn); }
  guard(fn) { return (...args) => this.run(() => fn(...args)); }
  release() {
    if (!this.alive) return;
    this.alive = false;
    this.detach?.(); this.detach = null;
    this.controller?.abort();
    // Last made, first freed. A region can still remove bodies before its world is released.
    for (const fn of [...this.drops].reverse()) if (this.drops.delete(fn)) dispose(fn);
    this.card = this.pass = null;
  }
}

/** Capture this handle before starting asynchronous work. Passing no card creates an independent root. */
export function lifetime(card = null) {
  if (!card) return new Lifetime(null);
  if (!cards.has(card)) cards.set(card, new Lifetime(card));
  return cards.get(card);
}
export const currentLifetime = () => active;
export const currentOwner = () => owner;
export const roundLifetime = card => cards.get(card)?.pass?.round ?? null;
// Existing games often create an HD view or physics world only on their first reset, then keep it.
// Such resources follow the make pass. New per-round work can attach to currentLifetime() instead.
export const passLifetime = () => active?.parentPass ?? active;
const passFor = card => lifetime(card).pass ||= lifetime(card).child();

// Some games reuse a view created by an earlier make, or first render a cached
// world after that card has gone. Track each drawing pass just once. Entering
// draw must never enable the make/reset lazy-loader or change its active scope.
const viewOwners = new WeakMap();
const weak = obj => typeof WeakRef === 'function' ? new WeakRef(obj) : { deref: () => obj };
let drawing = null;
export function drawGame(card, ctx, alpha) {
  const previous = drawing;
  drawing = card;
  try { return card.game.draw(ctx, alpha); }
  finally { drawing = previous; }
}
export function ownOnDraw(view) {
  const scope = passLifetime() ?? (drawing && passFor(drawing));
  if (!scope?.alive) return;
  let entry = viewOwners.get(view);
  if (!entry) viewOwners.set(view, entry = { scopes: new WeakSet(), count: 0 });
  if (entry.scopes.has(scope)) return;
  entry.scopes.add(scope);
  entry.count++;
  const ref = weak(view);
  scope.onRelease(() => {
    entry.scopes.delete(scope);
    if (--entry.count === 0) ref.deref()?.free();
  });
}

export function ownedBy(card, fn) {
  return within(card, card ? passFor(card) : null, fn);
}
/** A reset replaces the previous round. A failed reset has no surviving round callbacks. */
export function ownedRound(card, fn) {
  const pass = passFor(card);
  pass.round?.release();
  const round = pass.round = pass.child();
  round.parentPass = pass;
  round.onRelease(() => { round.parentPass = pass.round = null; });
  try { return within(card, round, fn); }
  catch (e) { round.release(); throw e; }
}

/** Existing kits register weakly, so objects dropped before card disposal can be collected. */
export function own(obj) {
  const scope = passLifetime();
  if (!scope) return;
  const ref = weak(obj);
  if (observed && scope.card && obj.world?.contactPairsWith) {
    let set = observed.get(scope.card);
    if (!set) observed.set(scope.card, set = new Set());
    set.add(ref);
    scope.onRelease(() => set.delete(ref));
  }
  scope.onRelease(() => ref.deref()?.free());
}
/** Retain a disposer for the active lifetime. Keep the original callback return convention. */
export function onRelease(fn) {
  if (!active) return null;
  active.onRelease(fn);
  return fn;
}
export function releasePass(card) {
  const root = cards.get(card);
  if (root?.pass) { root.pass.release(); root.pass = null; }
}
export function release(card) {
  const root = cards.get(card);
  if (!root) return;
  cards.delete(card);
  root.release();
}
