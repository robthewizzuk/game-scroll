// Shared by Things, Node and Scenes. Keep owner handles out of the public object graph.
// A recipe is just a function. Objects created on a later tap still belong to the
// collection's round, even when no reset() call is currently on the stack.
import { currentLifetime, lifetime } from './cleanup.js';

const hosts = new WeakMap(), instances = new WeakMap(), nodeOwners = new WeakMap();
export function rememberOwner(collection) {
  const owner = currentLifetime();
  if (owner) hosts.set(collection, owner);
}

// A child can move to a different parent. Keep its association with the enclosing
// round or scene, and let explicit removal end only the subtree still attached.
export function rememberNode(node) {
  const owner = currentLifetime();
  if (owner) hosts.set(node, nodeOwners.has(owner) ? nodeOwners.get(owner).parent : owner);
}

export function recipeValue(value) {
  if (value && typeof value.then === 'function') {
    // No async continuation can own listeners on this synchronous scope.
    Promise.resolve(value).catch(() => {});
    throw TypeError('A recipe must return a fresh object synchronously');
  }
  if (!value || typeof value !== 'object') throw TypeError('A recipe must return a fresh object');
  return value;
}

export function createInstance(host, make, data, prepare) {
  const parent = hosts.has(host) ? hosts.get(host) : currentLifetime();
  // A standalone scene can switch from inside its own callback. The next
  // scene is a sibling of the one just released, even without a card.
  if (!parent) hosts.set(host, null);
  if (parent && !parent.alive) throw Error('Cannot spawn after the owner was released');
  const scope = parent ? parent.child() : lifetime();
  // Nested nodes remain independently movable. Until the outer recipe finishes,
  // also keep track of them for cleanup if that recipe throws.
  const pending = prepare ? nodeOwners.get(currentLifetime())?.pending || [] : null;
  const start = pending?.length;
  if (pending) nodeOwners.set(scope, { parent, pending });
  try {
    const item = scope.run(() => {
      const value = recipeValue(make(data, fn => scope.onRelease(fn)));
      return prepare ? prepare(value) : value;
    });
    if (!scope.alive) throw Error('The owner was released during creation');
    if (instances.get(item)?.alive) throw Error('A recipe returned an instance already in use');
    instances.set(item, scope);
    pending?.push(item);
    return item;
  } catch (e) {
    if (pending) for (const item of pending.splice(start).reverse()) dropInstance(item);
    scope.release(); throw e;
  } finally { if (pending) nodeOwners.get(scope).pending = null; }
}
export function duringInstance(item, fn) {
  const scope = instances.get(item);
  return scope ? scope.run(fn) : fn();
}
export function dropInstance(item) {
  const scope = instances.get(item);
  if (!scope) return;
  instances.delete(item);
  scope.release();
}

/** An event channel for one game. Listeners registered during a recipe live as long as its instance. */
export class Signals {
  #events = new Map();
  #owner = currentLifetime();
  constructor() { this.#owner?.onRelease(() => this.clear()); }
  on(name, fn) {
    const scope = currentLifetime() || this.#owner;
    if (scope?.alive === false || this.#owner?.alive === false) return () => {};
    const bucket = this.#events.get(name) || new Set();
    this.#events.set(name, bucket);
    const entry = { call: scope ? scope.guard(fn) : fn, off: () => {
      if (!bucket.delete(entry)) return;
      unlink?.();
      if (!bucket.size) this.#events.delete(name);
    } };
    bucket.add(entry);
    const unlink = scope?.onRelease(entry.off);
    return entry.off;
  }
  emit(name, ...args) {
    const bucket = this.#events.get(name);
    if (bucket) for (const entry of [...bucket]) if (bucket.has(entry)) entry.call(...args);
  }
  clear(name) {
    if (name == null) { for (const key of this.#events.keys()) this.clear(key); return; }
    const bucket = this.#events.get(name);
    if (bucket) for (const entry of bucket) entry.off();
  }
}
