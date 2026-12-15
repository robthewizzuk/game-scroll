// One held set per card. Ending an interaction and interrupting it are
// separate operations. In particular, losing capture cannot fire an up().
import { cancelControls } from './kit/control-owner.js';
import { accepted } from './first-play.js';

export function playInput(card) {
  const pointers = new Set(), keys = new Map();
  let labels;
  const live = () => card.state === 'playing' && !card.paused && !card.dropped;
  const release = id => {
    card.ahead.delete(id);
    if (!pointers.delete(id)) return false;
    try { card.canvas.releasePointerCapture(id); } catch { /* browser already released it */ }
    return true;
  };
  const cancel = id => {
    if (id != null) { if (!release(id)) return; }
    else {
      for (const p of pointers) release(p);
      // A legacy game may hold its own keys. A cancel-aware game receives
      // only the interruption, as key-up itself may be a committing action.
      const legacy = !card.game?.cancel && card.game?.key ? [...keys.keys()] : [];
      keys.clear(); labels?.clear();
      for (const k of legacy) {
        card.replay?.event('key', k, false);
        try { card.game.key(k, false); } catch (e) { console.warn('[input]', e); }
      }
    }
    if (id == null) card.replay?.event('cancel');
    else card.replay?.event('cancel', id);
    try { card.game?.cancel?.(id); } catch (e) { console.warn('[input]', e); }
    finally { cancelControls(card, id); }
  };
  return {
    pointers, keys, cancel, live,
    // A modifier can go up before its letter. Pair the physical key here.
    // Only the original label reaches the game and the recorder's filter.
    keyboardLabel({ key, code, isTrusted, type, repeat }) {
      if (!isTrusted || !code || code === 'Unidentified') return key;
      if (type === 'keydown' && !repeat) {
        if (live() && card.game.key) (labels ??= new Map()).set(code, key);
        return key;
      }
      const name = labels?.get(code) ?? key;
      if (type === 'keyup' && labels?.delete(code)) {
        // Either Shift key can still be held, or both Enter keys.
        for (const held of labels.values()) if (held === name) return null;
      }
      return name;
    },
    down(x, y, id) {
      if (!live() || pointers.has(id)) return;
      pointers.add(id);
      card.replay?.event('down', x, y, id);
      if (card.game.down && card.game.down(x, y, id) !== false) accepted(card, 'pointer');
    },
    move(x, y, pressed, id) {
      if (!live() || (pressed && !pointers.has(id))) return;
      card.replay?.event('move', x, y, pressed, id);
      card.game.move?.(x, y, pressed, id);
    },
    up(x, y, id) {
      if (!release(id) || !live()) return;
      card.replay?.event('up', x, y, id);
      card.game.up?.(x, y, id);
    },
    key(k, down, from = 'key') {
      if (!live() || !card.game.key) return;
      const sources = keys.get(k);
      if (down) {
        if (sources) { if (!sources.has(from)) { sources.add(from); return; } }
        else keys.set(k, new Set([from]));
      } else {
        if (!sources?.delete(from) || sources.size) return;
        keys.delete(k);
      }
      card.replay?.event('key', k, down, from);
      if (card.game.key(k, down) !== false && down) accepted(card, from);
    },
  };
}
