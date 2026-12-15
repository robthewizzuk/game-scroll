// Read once, only when Settings or a HUD needs the player's choice.
import { store } from '../util.js';

let scale, captions;
const normal = n => Number.isFinite(n) ? Math.max(1, Math.min(2, n)) : 1;
export const hudTextScale = () => scale ??= normal(store.get('gs_game_text', 1));
export function setHudTextScale(value) {
  scale = normal(value);
  store.set('gs_game_text', scale);
}
export const hudCaptions = () => captions ??= store.get('gs_game_captions', false) === true;
export function setHudCaptions(value) {
  captions = value === true;
  store.set('gs_game_captions', captions);
}
