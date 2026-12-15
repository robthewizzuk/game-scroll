// This bridge is the only part of the HUD mirror on the first-card path. The DOM code
// arrives with gs.ui. A game never receives the host card, its elements or their listeners.
const mountedBy = new WeakMap();
let current;

export function bindHud(hud, mount) { mountedBy.set(hud, mount); }

/** Called after the active card draws and when the host stops presenting a game. */
export function syncHud(card) {
  const hud = card?.state === 'playing' && !card.paused && !card.dropped && card.game?.hud;
  if (current && (current.card !== card || current.hud !== hud)) {
    current.view.close();
    current = null;
  }
  if (!hud) return;
  if (!current) {
    const mount = mountedBy.get(hud);
    if (!mount) return;
    current = { card, hud, view: mount(card) };
  }
  current.view.refresh();
}
