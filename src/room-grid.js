// The first Echo Loop room is a tutorial. Keep its original one-echo puzzle.
// Shared by the local editor, CLI and dev server. No game code is imported or evaluated.
export const COLS = 11, ROWS = 9, TILE = 16, RATE = 60;
export const ID = 'echo-loop', ROOM = 'intro';
const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export const inside = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x > 0 && x < COLS - 1 && y > 0 && y < ROWS - 1;
export function shape(rows) {
  if (!Array.isArray(rows) || rows.length !== ROWS) return 'Keep all nine rows.';
  for (let i = 0; i < ROWS; i++) {
    const row = rows[i];
    if (typeof row !== 'string' || row.length !== COLS || /[^.#PEaA]/.test(row)) return `Row ${i + 1} needs 11 tiles from the palette.`;
    if ([...row].some((c, x) => !inside(x, i) && c !== '#')) return 'Keep the outside walls closed.';
  }
  return '';
}

// Use the game's four-way traversal and tie order. A route includes the start and goal.
function route(rows, start, goal, open) {
  const prev = new Map([[start, -1]]), queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const here = queue[i];
    if (here === goal) {
      const steps = [];
      for (let p = goal; p !== -1; p = prev.get(p)) steps.push({ x: p % COLS, y: Math.floor(p / COLS) });
      return steps.reverse();
    }
    for (const [dx, dy] of directions) {
      const x = here % COLS + dx, y = Math.floor(here / COLS) + dy, next = x + y * COLS;
      if (!inside(x, y) || prev.has(next) || rows[y][x] === '#' || (!open && rows[y][x] === 'A')) continue;
      prev.set(next, here); queue.push(next);
    }
  }
  return [];
}

export function previewRoom(rows, { speed, loopSecs }) {
  const out = { errors: [], plate: [], exit: [], wait: 0, time: 0 };
  const invalid = shape(rows);
  if (invalid) { out.errors.push(invalid); return out; }
  if (!Number.isFinite(speed) || speed <= 0 || !Number.isFinite(loopSecs) || loopSecs <= 0) {
    out.errors.push('Read valid walking speed and loop duration from the game first.');
    return out;
  }
  const tiles = rows.join('');
  for (const [mark, name] of [['P', 'spawn'], ['E', 'exit'], ['a', 'gold plate']]) {
    if (tiles.split(mark).length !== 2) out.errors.push(`Place exactly one ${name}.`);
  }
  const doors = tiles.split('A').length - 1;
  if (!doors || doors > 31) out.errors.push('Place 1 to 31 doors linked to the gold plate.');
  if (out.errors.length) return out;
  const start = tiles.indexOf('P'), plate = tiles.indexOf('a'), exit = tiles.indexOf('E');
  out.plate = route(rows, start, plate, false);
  out.exit = route(rows, start, exit, true);
  if (!out.plate.length) out.errors.push('The echo needs a path to the plate with all doors closed.');
  if (!out.exit.length) out.errors.push('The player needs a path to the exit when the doors open.');
  else if (route(rows, start, exit, false).length) out.errors.push('The exit bypasses the door. Keep the tutorial dependent on the plate.');
  if (out.plate.length && out.exit.length) {
    // Conservative preview of a second loop. The player waits until the echo has arrived
    // before taking the open path. Round each tile up to a full simulation tick.
    const step = Math.ceil(TILE * RATE / speed) / RATE;
    out.wait = (out.plate.length - 1) * step;
    out.time = out.wait + (out.exit.length - 1) * step;
    if (out.time > loopSecs) out.errors.push(`Allow at least ${out.time.toFixed(2)} s to wait for the echo and walk to the exit.`);
  }
  return out;
}

// A path stroke carves corridors in the source tiles. Preserve named marks along a stroke.
export function paint(rows, tool, x, y, from = null) {
  if (!inside(x, y)) return rows;
  const grid = rows.map(s => [...s]);
  if (tool === 'path') {
    let [cx, cy] = from && inside(from.x, from.y) ? [from.x, from.y] : [x, y];
    for (;;) {
      if (grid[cy][cx] === '#') grid[cy][cx] = '.';
      if (cx !== x) cx += Math.sign(x - cx);
      else if (cy !== y) cy += Math.sign(y - cy);
      else break;
    }
  } else {
    if (!['P', 'E', 'a', 'A', '.', '#'].includes(tool)) throw new Error('Unknown room tool');
    if (['P', 'E', 'a'].includes(tool)) {
      const old = rows.join('').indexOf(tool);
      if (old >= 0) grid[Math.floor(old / COLS)][old % COLS] = ['P', 'E', 'a'].includes(grid[y][x]) ? grid[y][x] : '.';
    }
    grid[y][x] = tool;
  }
  return grid.map(r => r.join(''));
}
