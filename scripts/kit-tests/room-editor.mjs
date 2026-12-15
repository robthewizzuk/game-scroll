import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, statSync, mkdirSync, realpathSync, mkdtempSync, rmSync, symlinkSync, linkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { editRoom, readRoom, revision } from '../lib/room-source.mjs';
import { saveRoom } from '../lib/room-server.mjs';
import { paint, previewRoom } from '../../src/room-grid.js';

const source = readFileSync(new URL('../../src/games/echo-loop.js', import.meta.url), 'utf8');
const room = readRoom(source);
const body = ({ id, room, revision, rows }) => ({ id, room, revision, rows });
assert.deepEqual(previewRoom(room.rows, room).errors, []);
assert.deepEqual(editRoom(source, body(room)), { src: source, data: room, changed: [] });
const cli = execFileSync(process.execPath, [join(import.meta.dirname, '../room-preview.mjs')], { encoding: 'utf8' });
assert.ok(cli.includes(room.rows.join('\n')) && cli.includes('Door opens'));

// Build test edits independently of whichever tutorial layout is currently checked in.
const rows = [
  '###########', '#.........#', '#.P.....a.#', '#.........#', '#####A#####',
  '#.........#', '#....E....#', '#.........#', '###########',
];
const original = editRoom(source, { ...body(room), rows }).src;
const route = previewRoom(rows, { speed: 52, loopSecs: 8 });
assert.equal(route.plate.length, 7); assert.equal(route.exit.length, 8);
assert.deepEqual(route.plate.at(-1), { x: 8, y: 2 });
assert.ok(route.exit.some(({ x, y }) => rows[y][x] === 'A'));
assert.ok(route.time > route.wait && route.time < 8);
assert.deepEqual(paint(rows, 'P', 8, 2)[2], '#.a.....P.#');
assert.equal(paint(rows, '#', 0, 0), rows);
const corridor = paint(rows, 'path', 7, 4, { x: 3, y: 4 });
assert.equal(corridor[4], '###..A..###');
assert.match(previewRoom(corridor, room).errors.join(), /bypasses/);
assert.match(previewRoom(rows, { speed: 20, loopSecs: 3 }).errors.join(), /at least/);
const changed = paint(rows, 'P', 1, 2);
// Shape checks must reject an oversized paste before traversing it. The
// game's door state fits a bit mask, so an excessive number of gates fails.
for (const invalid of [Array(100000), ['#'.repeat(1000000), ...rows.slice(1)],
  rows.map(s => s.replaceAll('.', 'A'))]) {
  const result = previewRoom(invalid, room);
  assert.ok(result.errors.length && !result.plate.length && !result.exit.length);
  assert.throws(() => editRoom(original, { ...body(readRoom(original)), rows: invalid }), { status: 400 });
}

// CRLF, emoji and quotes give offsets a chance to go wrong. Comments within rows survive.
const src = ('// 🌙\n' + original.replace("'#.P.....a.#'", '/* 🍇 */ "#.P.....a.#" /* keep */')).replaceAll('\n', '\r\n');
const request = { ...body(readRoom(src)), rows: changed }, next = editRoom(src, request);
assert.deepEqual(next.changed, [3]);
assert.equal(next.src, src.replace('"#.P.....a.#"', '"#P......a.#"'));
assert.equal(editRoom(next.src, body(next.data)).src, next.src);
assert.throws(() => editRoom(src + '\n', request), { status: 409 });
assert.throws(() => editRoom(next.src, request), { status: 409 });

for (const bad of [
  src.replace('/* @gs-room echo-loop/intro */', ''),
  src + '\n/* @gs-room echo-loop/intro */',
  src.replace('echo-loop/intro', 'echo-loop/other'),
  src.replace('/* @gs-room echo-loop/intro */', '/* @gs-room echo-loop/intro */ [],'),
  src.replace('/* @gs-room echo-loop/intro */', '/* @gs-room echo-loop/intro */ /* unrelated */'),
  src.replace('"#.P.....a.#"', 'getRow()'), src.replace('"#.P.....a.#"', '`#.P.....a.#`'),
  src.replace("id: 'echo-loop'", "id: 'other'"), src.replace('COLS = 11', 'COLS = 10'),
  src.replace("id: 'echo-loop'", "id: 'echo-loop', ...meta"), src + '\nthrow (',
]) assert.throws(() => readRoom(bad), { status: 400 });
for (const mutation of [
  { id: '../../other' }, { room: 'other' }, { name: 'intro' }, { file: 'other.js' }, { revision: 3 }, { rows: {} },
  { rows: [...rows, rows[0]] }, { rows: rows.map(r => r.replace('P', 'Q')) },
  { rows: rows.map(r => r.replace('a', '"')) }, { rows: rows.map(r => r.replace('E', 'P')) },
  { rows: paint(rows, '.', 8, 2) }, { rows: paint(rows, '.', 5, 4) }, { rows: corridor },
  { rows: rows.map((r, i) => i === 3 || i === 5 ? rows[0] : r) }, { rows: rows.map(r => r.slice(1)) },
  { rows: rows.map(r => r.slice(0, 10) + '.') },
]) assert.throws(() => editRoom(src, { ...request, ...mutation }), { status: 400 });

// Only disposable fixture copies are ever written. A second editor with an older hash loses.
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'gs-room-')));
try {
  const games = join(temp, 'games'), file = join(games, 'echo-loop.js'), outside = join(temp, 'other.js');
  mkdirSync(games); writeFileSync(file, src);
  const saved = saveRoom(games, request), stat = statSync(file);
  assert.equal(readFileSync(file, 'utf8'), next.src);
  assert.equal(saved.revision, revision(next.src));
  assert.deepEqual(saveRoom(games, body(saved)).changed, []);
  assert.equal(statSync(file).ino, stat.ino);
  assert.equal(statSync(file).mtimeMs, stat.mtimeMs);
  assert.throws(() => saveRoom(games, request), { status: 409 });
  assert.equal(readFileSync(file, 'utf8'), next.src);
  writeFileSync(outside, src); rmSync(file); symlinkSync(outside, file);
  assert.throws(() => saveRoom(games, request));
  rmSync(file); linkSync(outside, file);
  assert.throws(() => saveRoom(games, request), { status: 403 });
  assert.equal(readFileSync(outside, 'utf8'), src);
} finally { rmSync(temp, { recursive: true, force: true }); }
console.log('Echo Loop routes, marked rows, conflict handling, no-op saves and CLI preview passed');
