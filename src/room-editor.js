// Loaded from the dev tools only. Drafts stay here until Save to file succeeds.
// A test mounts the same panel against a disposable game file with its own request function.
import { COLS, ROWS, inside, paint, previewRoom } from './room-grid.js';
import './room-editor.css';

const tools = [
  ['#', 'Wall', '▦'], ['.', 'Floor', '·'], ['path', 'Carve path', '⌁'],
  ['P', 'Spawn', 'P'], ['E', 'Exit', 'E'], ['a', 'Plate', 'a'], ['A', 'Door', 'A'],
];
const labels = Object.fromEntries(tools.map(([tool, name]) => [tool, name]));
const line = points => points.map(p => (p.x + .5) + ',' + (p.y + .5)).join(' ');
const equal = (a, b) => a?.length === b?.length && a.every((row, i) => row === b[i]);
// Close the modal to try a saved room, then open it to undo. Keep just
// that revision's bounded history in this page, never an unsaved draft.
let savedHistory;

async function request(body) {
  // As with the tweak panel, random taps from a browser test cannot change a real game.
  if (body && navigator.webdriver) throw Error('Automated browsers cannot save to the game file.');
  const res = await fetch('/__gs/room', {
    method: body ? 'POST' : 'GET', mode: 'same-origin',
    headers: { 'x-gs-editor': 'room', 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || 'Could not load the room.');
  return data;
}

// The second loop. The player waits for the echo to hold the plate, then walks to the exit.
function position(dot, path, progress) {
  if (!path.length) { dot.style.display = 'none'; return; }
  const n = Math.min(1, Math.max(0, progress)) * (path.length - 1);
  const a = path[Math.floor(n)], b = path[Math.ceil(n)], f = n % 1;
  dot.style.display = '';
  dot.setAttribute('cx', a.x + (b.x - a.x) * f + .5);
  dot.setAttribute('cy', a.y + (b.y - a.y) * f + .5);
}

export function openRoomEditor() { return mountRoomEditor(request); }

export function mountRoomEditor(send) {
  const previous = document.querySelector('dialog.gs-room');
  if (previous?.open) { previous.focus(); return previous; }
  const el = document.createElement('dialog');
  el.className = 'gs-room';
  el.setAttribute('aria-labelledby', 'room-title');
  el.innerHTML = `
    <header>
      <div><small>Echo Loop <span> / </span> Level editor</small><h2 id="room-title">Room 01</h2></div>
      <button data-action="close">Close</button>
    </header>
    <section>
      <div class="room-main">
        <div class="room-board">
          <div class="room-grid" role="group" aria-label="Room tiles"></div>
          <svg viewBox="0 0 11 9" aria-hidden="true">
            <mask id="room-cut" maskUnits="userSpaceOnUse"><rect width="11" height="9" fill="white" /><g></g></mask>
            <g mask="url(#room-cut)">
              <polyline class="room-plate" />
              <polyline class="room-exit" />
            </g>
            <circle class="room-echo" r=".23" />
            <circle class="room-player" r=".21" />
          </svg>
        </div>
        <div class="room-line">
          <button data-action="play">Preview</button>
          <input type="range" min="0" max="1" step=".001" value="0" aria-label="Loop time">
          <output>0.00 s</output>
        </div>
        <div class="room-legend">
          <span data-route="plate">Echo</span>
          <span data-route="exit">Player</span>
          <span data-route="gate">Door closed</span>
        </div>
      </div>
      <div class="room-tools">
        <h3>Paint tiles</h3>
        <div class="room-palette" role="group" aria-label="Tile tools"></div>
        <div class="room-history">
          <button data-action="undo">Undo</button>
          <button data-action="redo">Redo</button>
          <button data-action="reload">Reload file</button>
        </div>
        <p class="room-help">Drag to paint. Carve path cuts through walls and keeps marked tiles in place.</p>
        <h3>Route check</h3>
        <div class="room-check" role="status"></div>
      </div>
    </section>
    <footer><div><b>src/games/echo-loop.js</b><div role="status" class="room-state">Reading room…</div></div>
      <button data-action="save">Save to file</button>
    </footer>`;
  const find = selector => el.querySelector(selector), action = k => find('[data-action="' + k + '"]');
  const grid = find('.room-grid'), svg = find('svg'), slider = find('input'), clock = find('output');
  const state = find('.room-state'), check = find('.room-check');
  const buttons = [], cells = [], undo = [], redo = [];
  let file, rows, route, busy = false, tool = '#', stroke, focus = COLS + 1;
  let frame = 0, begin = 0;

  const dirty = () => file && !equal(rows, file.rows);
  function notice(text, error = false) {
    state.textContent = text; state.classList.toggle('invalid', error);
  }
  function controls() {
    action('undo').disabled = busy || !undo.length;
    action('redo').disabled = busy || !redo.length;
    action('reload').disabled = busy;
    action('reload').textContent = dirty() ? 'Discard & reload' : 'Reload file';
    action('close').disabled = busy;
    action('close').textContent = dirty() ? 'Discard & close' : 'Close';
    action('save').disabled = busy || !dirty() || !!route?.errors.length || !!stroke;
    action('play').disabled = slider.disabled = busy || !route?.time || !!route.errors.length;
    grid.inert = busy || !file;
  }
  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0; action('play').textContent = 'Preview';
  }
  function seek(t) {
    const duration = route.time || 0, open = duration > 0 && t >= route.wait;
    slider.value = duration ? t / duration : 0;
    clock.textContent = t.toFixed(2) + ' s';
    find('[data-route=gate]').textContent = open ? 'Door open' : 'Door closed';
    grid.classList.toggle('open', open);
    svg.classList.toggle('playing', t > 0);
    position(find('.room-echo'), route.plate, t / (route.wait || 1));
    position(find('.room-player'), route.exit, (t - route.wait) / (duration - route.wait || 1));
  }
  function play(now) {
    const t = Math.min(route.time, (now - begin) / 1000);
    seek(t);
    if (t < route.time) frame = requestAnimationFrame(play);
    else stop();
  }
  action('play').onclick = () => {
    if (frame) return stop();
    begin = performance.now() - (slider.valueAsNumber >= 1 ? 0 : slider.valueAsNumber * route.time * 1000);
    action('play').textContent = 'Pause';
    frame = requestAnimationFrame(play);
  };
  slider.oninput = () => { stop(); seek(slider.valueAsNumber * route.time); };

  function render() {
    stop();
    route = previewRoom(rows, file);
    for (let i = 0; i < cells.length; i++) {
      const x = i % COLS, y = Math.floor(i / COLS), mark = rows[y][x], cell = cells[i];
      if (cell.dataset.mark === mark) continue;
      cell.dataset.mark = mark; cell.textContent = '#.'.includes(mark) ? '' : mark;
      cell.setAttribute('aria-label', `Row ${y + 1}, column ${x + 1}, ${labels[mark]}`);
    }
    find('.room-plate').setAttribute('points', line(route.plate));
    find('.room-exit').setAttribute('points', line(route.exit));
    const gaps = find('mask g');
    gaps.replaceChildren();
    for (const [i, mark] of [...rows.join('')].entries()) if ('PEaA'.includes(mark)) {
      const gap = document.createElementNS(svg.namespaceURI, 'circle');
      gap.setAttribute('cx', i % COLS + .5); gap.setAttribute('cy', Math.floor(i / COLS) + .5);
      gap.setAttribute('r', '.29'); gaps.append(gap);
    }
    const failed = !!route.errors.length;
    check.classList.toggle('invalid', failed);
    check.textContent = failed ? route.errors.join(' ') :
      `The echo reaches the plate in ${route.wait.toFixed(2)} s. Wait at spawn, then walk to the exit in ${route.time.toFixed(2)} s total. The loop lasts ${file.loopSecs} s.`;
    const count = rows.filter((s, i) => file.rows[i] !== s).length;
    notice(count ? `${count} changed ${count === 1 ? "row" : "rows"}` : 'Up to date');
    seek(0); controls();
  }

  function use(next) {
    tool = next;
    for (const btn of buttons) btn.setAttribute('aria-pressed', String(btn.dataset.tool === tool));
  }
  for (const [key, name, icon] of tools) {
    const btn = document.createElement('button'), swatch = document.createElement('i');
    btn.dataset.tool = key; swatch.textContent = icon; swatch.setAttribute('aria-hidden', 'true');
    btn.append(swatch, name); btn.onclick = () => use(key);
    find('.room-palette').append(btn); buttons.push(btn);
  }
  use(tool);

  function push(before) {
    if (!equal(rows, before)) {
      undo.push(before); if (undo.length > 80) undo.shift();
      redo.length = 0;
    }
    controls();
  }
  function restore(from, to) {
    if (busy || stroke || !from.length) return;
    to.push(rows); rows = from.pop(); render();
  }
  action('undo').onclick = () => restore(undo, redo);
  action('redo').onclick = () => restore(redo, undo);
  const setFocus = i => {
    cells[focus].tabIndex = -1; focus = i; cells[i].tabIndex = 0;
    cells[i].focus({ preventScroll: true });
  };
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const cell = document.createElement('button'), index = cells.length;
    cell.tabIndex = index === focus ? 0 : -1; cell.disabled = !inside(x, y);
    cell.onclick = e => {
      if (e.detail || stroke || busy || !file) return;  // keyboard or assistive click
      const before = rows;
      rows = paint(rows, tool, x, y); push(before); render();
    };
    cells.push(cell); grid.append(cell);
  }

  function point(e) {
    const r = grid.getBoundingClientRect();
    return { x: Math.floor((e.clientX - r.left) * COLS / r.width), y: Math.floor((e.clientY - r.top) * ROWS / r.height) };
  }
  function apply(p) {
    const { x, y } = p;
    if (!inside(x, y) || (stroke.last?.x === x && stroke.last?.y === y)) return;
    const next = paint(rows, tool, x, y, stroke.last);
    stroke.last = p;
    if (!equal(rows, next)) { rows = next; render(); }
  }
  grid.onpointerdown = e => {
    if (e.button !== 0 || stroke || busy || !file) return;
    const p = point(e);
    if (!inside(p.x, p.y)) return;
    e.preventDefault(); setFocus(p.y * COLS + p.x);
    grid.setPointerCapture(e.pointerId); stroke = { pointer: e.pointerId, before: rows };
    apply(p);
  };
  grid.onpointermove = e => { if (stroke?.pointer === e.pointerId && ['#', '.', 'path', 'A'].includes(tool)) apply(point(e)); };
  grid.onpointerup = grid.onpointercancel = grid.onlostpointercapture = e => {
    if (stroke?.pointer !== e.pointerId) return;
    const before = stroke.before; stroke = null;
    if (e.type === 'pointercancel') { rows = before; render(); }
    else push(before);
  };
  el.onkeydown = e => {
    e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault(); action(e.shiftKey ? 'redo' : 'undo').click(); return;
    }
    const delta = { ArrowUp: -COLS, ArrowDown: COLS, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (grid.contains(e.target) && delta) {
      e.preventDefault(); const next = focus + delta;
      if (!cells[next].disabled) setFocus(next);
    }
  };
  el.onkeyup = e => e.stopPropagation();
  el.oncancel = e => {
    if (busy || dirty()) { e.preventDefault(); if (!busy) notice('Save or choose Discard & close.'); }
  };
  el.onclose = () => { stop(); el.remove(); };
  action('close').onclick = () => el.close();

  async function sync(save) {
    if (busy || stroke) return;
    stop(); busy = true; controls();
    notice(save ? 'Saving…' : 'Reading room…');
    try {
      const data = await send(save ? { id: file.id, room: file.room, revision: file.revision, rows } : undefined);
      if (!el.open) return;
      if (save) savedHistory = { revision: data.revision, undo: undo.slice(), redo: redo.slice() };
      else {
        undo.length = redo.length = 0;
        if (!file && savedHistory?.revision === data.revision) {
          undo.push(...savedHistory.undo);
          redo.push(...savedHistory.redo);
        } else savedHistory = null;   // explicit reload or another maker changed the file
      }
      file = data; rows = data.rows;
      render();
      if (save) notice(data.changed.length ? 'Saved to file' : 'No changes');
    } catch (e) { notice(e.message, true); }
    finally { busy = false; controls(); }
  }
  action('reload').onclick = () => sync(false);
  action('save').onclick = () => sync(true);
  document.body.append(el); el.showModal();
  sync(false);
  return el;
}
