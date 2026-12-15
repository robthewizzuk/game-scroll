// Private to the host. Existing games can wire a built-in stick or button directly without a
// cancel handler. Only clear inputs made by this card's current make pass (including reset).
import { passLifetime } from './cleanup.js';
import { store } from '../util.js';

let left;
export const leftHanded = () => left ??= store.get('gs_left_handed', false) === true;
export function setLeftHanded(on) {
  left = !!on;
  store.set('gs_left_handed', left);
}

const controls = new WeakMap();
export function trackControl(input) {
  const pass = passLifetime();
  if (!pass?.card || !pass.alive) return;
  const card = pass.card;
  let set = controls.get(card);
  if (!set) {
    set = new Set();
    controls.set(card, set);
    pass.onRelease(() => controls.delete(card));
  }
  set.add(typeof WeakRef === 'function' ? new WeakRef(input) : { deref: () => input });
}

export function cancelControls(card, id) {
  const set = controls.get(card);
  if (!set) return;
  for (const ref of set) {
    const input = ref.deref();
    if (!input) { set.delete(ref); continue; }
    try { input.cancel(id); } catch (e) { console.warn('[controls] cancel', e); }
  }
}
