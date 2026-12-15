// F4 or ?inspect in a maker build. The real card is read-only apart from the
// existing debug controls and live knobs. Recording uses a second, blank player.
import './inspector.css';
import { inspectCard, failingCase } from './inspect-state.js';
import { knobs, setKnobs } from './kit/tweak.js';
import { gameVersion } from './game-version.js';
import { replayText } from './replay-tape.js';

function difference(a, b, path = '') {
  if (a === b) return '';
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const change = difference(a[key], b[key], path ? path + '.' + key : key);
      if (change) return change;
    }
    return '';
  }
  const value = x => Number.isFinite(x) ? +x.toFixed(6) : JSON.stringify(x);
  return `${path}: ${value(a)} → ${value(b)}`;
}

function knobEditor(control, row, change) {
  const { key, folder, choices, value, says } = row;
  const label = document.createElement('label');
  label.textContent = folder + '.' + key;
  if (says) label.title = says;
  const field = document.createElement(choices ? 'select' : 'input');
  if (choices) for (const item of choices) field.add(new Option(item, item));
  else if (typeof value === 'number') {
    field.type = 'number';
    for (const k of ['min','max']) if (row[k] != null) field[k] = row[k];
    field.step = row.step || 'any';
    field.required = true;
  } else if (typeof value === 'boolean') field.type = 'checkbox';
  else if (/^#[\da-f]{6}$/i.test(value)) field.type = 'color';
  else field.maxLength = 80;
  field.onchange = () => {
    if (!field.reportValidity()) return;
    const v = field.type === 'checkbox' ? field.checked : field.type === 'number' ? field.valueAsNumber : field.value;
    change({ [folder + '.' + key]: v });
  };
  label.append(field); control.append(label);
  return v => {
    if (document.activeElement === field) return;
    if (field.type === 'checkbox') field.checked = v;
    else if (field.value !== String(v)) field.value = v;
  };
}

function describe(section, value) {
  if (section === 'contacts') return value.reduce((n, w) => n + (w.pairs?.length || 0), 0) + ' pairs';
  if (section === 'actors') return (value.length || 0) + ' groups';
  if (section === 'jobs') return Object.values(value).reduce((n, p) => n + p.running.length + p.queued, 0) + ' active';
  if (section === 'input') return value.pointers.length + ' pointers · ' + Object.keys(value.keys).length + ' keys';
  return '';
}

function download(tape, failure = false) {
  const link = document.createElement('a');
  link.download = `${tape.game}-${tape.seed}-${tape.ticks}${failure ? '-failure' : ''}.json`;
  link.href = URL.createObjectURL(new Blob([replayText(tape)], { type: 'application/json' }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

export function openInspector({ active, debug, lab, closed }) {
  const opener = document.activeElement;
  const element = document.createElement('aside');
  element.className = 'gs-inspector';
  element.setAttribute('aria-label', 'Maker inspector');
  element.innerHTML = `
    <div class="inspect-stage"></div>
    <header>
      <div><div class="brand">GAME SCROLL / STUDIO</div><h2>Inspector</h2></div>
      <div class="row"><button data-op="fold">Fold</button><button data-op="close" title="Close inspector (F4)">Close</button></div>
    </header>
    <div class="tools">
      <div class="meter"><span class="state"></span><span class="clock"></span></div>
      <div class="row">
        <button data-op="pause" title="P">Pause</button>
        <button data-op="step" title="Advance one simulation tick (.)">Step</button>
        <button data-op="slow" aria-label="Slower">−</button><span class="speed"></span><button data-op="fast" aria-label="Faster">+</button>
        <button data-op="boxes">Hitboxes</button>
      </div>
      <div class="row live">
        <label class="seed">Seed<input inputmode="numeric" type="number" min="0" max="4294967295" step="1" value="1" required></label>
        <button data-op="record" class="primary" title="Start a fresh, isolated game">Record run</button>
      </div>
      <div class="row capture" hidden>
        <button data-op="check" class="primary" title="Replay with recorded knob changes">Replay</button>
        <button data-op="compare" title="Replay from tick 0 with your edits held fixed">Try edits</button>
        <button data-op="export" title="Save a replay JSON file">Export</button>
        <button data-op="end">Exit run</button>
      </div>
    </div>
    <div class="inspect-rail">
      <output role="status"></output>
      <button data-op="failure" hidden>Export failure</button>
      <details open><summary>Knobs <span></span></summary><div class="knobs"></div></details>
      <div class="readouts"></div>
      <footer><button data-op="lab">Frame Lab</button><button data-op="hud">Debug overlay</button><button data-op="room">Room editor</button></footer>
    </div>`;
  document.body.append(element);
  const get = q => element.querySelector(q), button = name => get(`[data-op="${name}"]`);
  const output = get('output'), stage = get('.inspect-stage'), seed = get('.seed input');
  let recording = null, run = null, disposed = false, folded = false, pending = false;
  let tracked, edits = {}, signature = '', editors = [], failed = null;
  const note = (message, error = false) => {
    failed = null; button('failure').hidden = true;
    output.toggleAttribute('data-error', error); output.textContent = message;
  };
  const sections = Object.entries({
    scene:'Scene', input:'Input owners', contacts:'Body contacts', actors:'Actor decisions', jobs:'Worker jobs · app',
  }).map(([key, name]) => {
    const details = document.createElement('details'), title = document.createElement('summary');
    const meta = document.createElement('span'), pre = document.createElement('pre');
    title.textContent = name; title.append(meta); details.append(title, pre);
    details.open = key === 'scene';
    get('.readouts').append(details);
    return { key, details, meta, pre };
  });
  function change(values) {
    if (run) { run.setKnobs(values); Object.assign(edits, values); }
    else if (tracked && !recording) setKnobs(tracked.def.id, values);
    refresh();
  }
  function showKnobs(rows) {
    const current = JSON.stringify(rows.map(k => [k.folder, k.key, k.min, k.max, k.step, k.choices]));
    if (current !== signature) {
      signature = current; get('.knobs').replaceChildren();
      editors = rows.map(row => knobEditor(get('.knobs'), row, change));
    }
    rows.forEach((row, i) => editors[i](row.value));
    get('details summary span').textContent = String(rows.length);
  }
  const snapshot = () => inspectCard(run?.owner || active(), run?.sample);
  // Hot reload keeps the card and often mutates the definition in place.
  const current = card => tracked === card && (!recording ||
    recording.def === card?.def && recording.make === card.def.make && recording.hash === gameVersion(card.def));
  function refresh() {
    if (disposed) return;
    const card = active();
    if (!current(card)) {
      if (recording) stop();
      tracked = card; signature = '';
      note('Record a fresh game with a blank save. P pauses and . steps one tick.');
    }
    const owner = run?.owner || card;
    get('h2').textContent = owner?.def.title || 'Inspector';
    if (folded || !card) return;
    const state = snapshot();
    const canStep = run ? state.state === 'recording' : !recording && state.state === 'playing' && !card.paused;
    get('.state').textContent = (debug.paused && canStep ? 'paused' : state.state) + ' · ' + state.score + ' pts';
    get('.clock').textContent = `#${state.tick} · ${state.rate || (run ? 60 : 'variable')}${state.rate || run ? ' Hz' : ''}`;
    get('.speed').textContent = debug.speedOf() + '×';
    button('pause').textContent = debug.paused ? 'Resume' : 'Pause';
    button('pause').disabled = button('step').disabled = !canStep || pending;
    const needsDevice = !!(card.def.uses?.length || card.def.location);
    button('record').disabled = !!(card.loading || card.starting || card.failed || card.daily || needsDevice || !gameVersion(card.def));
    button('record').title = needsDevice ? 'Device inputs cannot be recorded in a replay.' : 'Start a fresh, isolated game';
    button('boxes').disabled = !owner.game?.debug;
    button('boxes').setAttribute('aria-pressed', String(debug.on && debug.boxes));
    button('room').hidden = !import.meta.env.DEV || card.def.id !== 'echo-loop';
    for (const op of ['check','compare','export']) button(op).disabled = !run || !state.tick || pending || (op === 'compare' && !Object.keys(edits).length);
    showKnobs(run ? run.knobs() : recording ? [] : knobs(card.def.id));
    for (const { key, details, meta, pre } of sections) {
      const value = state[key];
      meta.textContent = describe(key, value);
      if (!details.open) continue;
      const text = Object.keys(value).length ? JSON.stringify(value, null, 2) : key === 'scene' ? 'Add inspect() to the game to expose state.' : 'None';
      if (pre.textContent !== text) pre.textContent = text;
    }
  }
  function layout() {
    element.classList.toggle('folded', folded);
    element.classList.toggle('recording', !!recording);
    button('fold').hidden = !!recording; button('fold').textContent = folded ? 'Expand' : 'Fold';
    get('.tools').hidden = get('.inspect-rail').hidden = folded;
    get('.capture').hidden = !recording;
    get('.live').hidden = get('footer').hidden = !!recording;
  }
  function stop() {
    if (!recording) return;
    const { modal } = recording;
    recording.controller.abort();
    debug.pause(recording.paused); debug.speed = recording.speed;
    recording = run = null; pending = false; edits = {}; signature = '';
    stage.replaceChildren();
    modal.close();
    modal.replaceWith(element);
    layout();
    if (!disposed) button('record').focus({ preventScroll: true });
    note('Back on the original card. Recording saves were discarded.');
  }
  async function start() {
    const card = active();
    if (!card || recording || !seed.reportValidity()) return;
    refresh();
    if (button('record').disabled) return;
    const canvas = document.createElement('canvas'), controller = new AbortController();
    // The live card can still have focusable controls over its canvas. A native
    // modal also shields newly mounted controls, without changing any inert flags.
    const modal = document.createElement('dialog');
    modal.setAttribute('aria-label', 'Record a game');
    const session = recording = { controller, modal, def: card.def, make: card.def.make, hash: gameVersion(card.def),
      paused: debug.paused, speed: debug.speed };
    const { signal } = controller;
    modal.addEventListener('cancel', e => { e.preventDefault(); stop(); }, { signal });
    element.replaceWith(modal);
    modal.append(element);
    if (card.input.pointers.size || card.input.keys.size) card.input.cancel();
    canvas.style.setProperty('--ratio', card.def.w / card.def.h);
    canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'Recording game');
    stage.classList.toggle('pixel', !!card.def.retro);
    stage.replaceChildren(canvas);
    debug.pause(true);
    layout(); refresh(); note('Preparing a blank player…');
    try {
      modal.showModal();
      const { recordCase } = await import('./inspect-run.js');
      if (signal.aborted) return;
      if (!current(active())) { refresh(); return; }
      const initial = Object.fromEntries(knobs(card.def.id).filter(k => k.value !== k.from).map(k => [k.folder + '.' + k.key, k.value]));
      await recordCase({ card, canvas, debug, signal, seed: seed.valueAsNumber, initial,
        ready(player) {
          run = player; canvas.focus({ preventScroll: true }); refresh();
          note('Tap and step, or resume to play. Replay checks the recording. Try edits applies your changes from the start.');
        } });
    } catch (e) {
      if (recording === session) { stop(); note(e.message, true); }
    }
  }
  async function check(override) {
    const session = run;
    if (!session || pending) return;
    pending = true; refresh(); note('Checking…');
    try {
      const r = await session.replay(override);
      if (run !== session) return;
      if (r.ok) note(`Matched all ${r.tape.ticks} ticks at 60 Hz.`);
      else {
        note(`First difference at tick ${r.tick}.\n${difference(r.expected, r.actual)}`, true);
        failed = failingCase(r.tape, r.tick, override);
        button('failure').hidden = false;
      }
      return r;
    } finally { if (run === session) { pending = false; refresh(); } }
  }
  const actions = {
    pause: () => debug.pause(), step: () => debug.step(), slow: () => debug.speed = Math.max(0, debug.speed - 1),
    fast: () => debug.speed = Math.min(4, debug.speed + 1), hud: () => debug.toggle(),
    boxes() { debug.boxes = !debug.on || !debug.boxes; debug.toggle(true); },
    lab: () => lab(), room: () => import('./room-editor.js').then(m => m.openRoomEditor()),
    record: start, end: stop, check: () => check(), compare: () => check({ ...edits }),
    failure() { if (failed) download(failed, true); },
    export() { const t = run.tape(); download(t); note(`Exported ${t.ticks} ticks. Check the file with node scripts/replay.mjs --in <file>.`); },
    fold() { folded = !folded; layout(); }, close,
  };
  element.addEventListener('click', e => {
    const op = e.target.closest('button')?.dataset.op;
    if (!op) return;
    if (e.detail) e.target.blur();
    Promise.resolve().then(actions[op]).catch(e => note(e.message, true)).finally(refresh);
  });
  for (const k of ['keydown','keyup']) element.addEventListener(k, e => e.stopPropagation());
  const timer = setInterval(refresh, 180);
  function close() {
    if (disposed) return;
    const restore = recording || element.contains(document.activeElement) || document.activeElement === document.body;
    disposed = true; stop(); clearInterval(timer); element.remove(); closed();
    if (restore && opener?.isConnected) opener.focus({ preventScroll: true });
  }
  layout(); refresh();
  return { close, snapshot, get recording() { return !!recording; }, tape: () => run?.tape(), replay: check };
}
