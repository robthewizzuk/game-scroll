// Mounted through hud-host.js only while this card is playing. Match the canvas's containing
// block, including a folded or full-screen layout. Ordinary touches still go to the canvas.
import { accepted } from '../first-play.js';

const attr = (el, name, value) => {
  if (value == null) { if (el.hasAttribute(name)) el.removeAttribute(name); }
  else if (el.getAttribute(name) !== String(value)) el.setAttribute(name, value);
};
function place(item, prop, fraction) {
  const n = Math.round(fraction * 10000);
  if (item[prop] === n) return;
  item[prop] = n;
  item.button.style[prop] = n / 100 + '%';
}
const navKey = event => {
  if (event.key === 'Enter' || event.key === ' ' || event.key === 'Tab') {
    event.stopPropagation();
    if (event.repeat && event.key !== 'Tab') event.preventDefault();
  }
};

export function mountHud(card, hud) {
  const root = document.createElement('div'), status = document.createElement('div');
  root.className = 'game-hud';
  root.tabIndex = -1;
  root.style.cssText = 'position:absolute;inset:0;pointer-events:none';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', hud.name || card.def.title);
  root.dir = hud.dir;
  root.lang = hud.locale;
  root.addEventListener('keydown', navKey);
  root.addEventListener('keyup', navKey);
  status.style.cssText = 'position:absolute;inset:0 auto auto 0;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');
  root.appendChild(status);
  card.screen.appendChild(root);
  const buttons = new Map();
  let frame = 0, revision, width, height, caption;
  function detach(item) {
    item.button.onclick = item.button.onfocus = item.button.onblur = null;
    item.button.remove();
  }
  function make(id) {
    const button = document.createElement('button');
    button.type = 'button';
    button.style.cssText = 'position:absolute;pointer-events:none;appearance:none;border:0;background:transparent;margin:0;padding:0;outline:none;border-radius:6px';
    button.onfocus = () => {
      button.style.outline = '3px solid white';
      button.style.boxShadow = '0 0 0 5px #112229,inset 0 0 0 2px #112229';
    };
    button.onblur = () => { button.style.outline = 'none'; button.style.boxShadow = ''; };
    button.onclick = event => {
      event.stopPropagation();
      if (!button.isConnected || !root.contains(button) || !card.input.live() || card.game?.hud !== hud) return;
      if (hud.activate(id)) accepted(card, 'hud');
    };
    const item = { button };
    buttons.set(id, item);
    return item;
  }
  return {
    refresh() {
      const w = card.w, h = card.h;
      if (hud._caption && !caption) {
        caption = status.cloneNode(false);
        caption.className = 'game-caption';
        root.appendChild(caption);
      }
      if (caption && caption.textContent !== hud._caption) caption.textContent = hud._caption;
      hud._caption = '';
      if (revision === hud._revision && width === w && height === h) return;
      revision = hud._revision; width = w; height = h;
      frame++;
      if (status.textContent !== hud._status) status.textContent = hud._status;
      const focused = document.activeElement;
      const wasInside = root.contains(focused);
      let previous = status, first;
      for (const r of hud._regions.values()) {
        const x = Math.max(0, r.x), y = Math.max(0, r.y);
        const right = Math.min(w, r.x + r.w), bottom = Math.min(h, r.y + r.h);
        if (!(x < right && y < bottom)) continue;
        const item = buttons.get(r.id) || make(r.id), b = item.button;
        if (!first && !r.disabled) first = b;
        item.frame = frame;
        // Preserve native focus across draws, including a camera orbit. Only reorder if
        // the game changed the reading order. Position updates need no layout reads.
        if (previous.nextSibling !== b) previous.after(b);
        previous = b;
        place(item, 'left', x / w);
        place(item, 'top', y / h);
        place(item, 'width', (right - x) / w);
        place(item, 'height', (bottom - y) / h);
        const check = r.role === 'checkbox' || r.role === 'switch';
        attr(b, 'role', check ? r.role : null);
        const value = typeof r.value === 'number' ? hud.number(r.value) : r.value;
        attr(b, 'aria-label', value == null || value === '' ? r.name : r.name + ', ' + value);
        attr(b, 'aria-checked', check ? !!r.pressed : null);
        attr(b, 'aria-pressed', check ? null : r.pressed);
        attr(b, 'aria-disabled', r.disabled ? true : null);
        attr(b, 'tabindex', r.disabled ? -1 : null);
      }
      for (const [id, item] of buttons) if (item.frame !== frame) {
        detach(item);
        buttons.delete(id);
      }
      // A between-round banner can replace all controls briefly. Hold focus
      // in this group only if the player was using it. Never take it from a menu.
      if (wasInside) {
        const target = focused !== root && root.contains(focused) ? focused : first || root;
        if (target !== document.activeElement) target.focus({ preventScroll: true });
      }
    },
    close() {
      hud._caption = '';
      root.removeEventListener('keydown', navKey);
      root.removeEventListener('keyup', navKey);
      root.remove();
      for (const item of buttons.values()) detach(item);
      buttons.clear();
    },
  };
}
