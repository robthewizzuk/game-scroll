// Only literal values inside the marked room may change. Do not run the maker's game.
import { createHash } from 'node:crypto';
import { parseSync } from 'rolldown/utils';
import { ID, ROOM, COLS, ROWS, TILE, RATE, previewRoom, shape } from '../../src/room-grid.js';

export const revision = src => createHash('sha256').update(src).digest('hex');
export const failure = (status, message) => Object.assign(new Error(message), { status });
function check(test, message) { if (!test) throw failure(400, message); }
function one(entries, name) {
  check(entries.length === 1, `Expected one ${name} in Echo Loop.`);
  return entries[0];
}
function declaration(body, name) {
  const choices = body.filter(n => n.type === 'VariableDeclaration' && n.kind === 'const')
    .flatMap(n => n.declarations).filter(d => d.id.type === 'Identifier' && d.id.name === name);
  return one(choices, name).init;
}
function field(obj, key) {
  check(obj?.type === 'ObjectExpression' && obj.properties.every(p => p.type === 'Property' && !p.computed), 'Expected a plain object with named properties.');
  return one(obj.properties.filter(p => (p.key.name ?? p.key.value) === key), key).value;
}
function literal(node) { return node?.type === 'Literal' ? node.value : null; }

function parse(src) {
  const { program, comments, errors } = parseSync('echo-loop.js', src, { sourceType: 'module', showSemanticErrors: true });
  check(!errors.length, 'Fix the JavaScript syntax in Echo Loop before editing the room.');
  const { body } = program;
  const def = one(body.filter(n => n.type === 'ExportDefaultDeclaration'), 'game definition').declaration;
  check(literal(field(def, 'id')) === ID && literal(field(def, 'tick')) === RATE && field(def, 'make').name === 'make', 'Expected the Echo Loop game and tick rate.');
  for (const [key, value] of Object.entries({ COLS, ROWS, TS: TILE })) {
    check(literal(declaration(body, key)) === value, 'Room dimensions or tile size have changed.');
  }
  const rooms = declaration(body, 'ROOMS'), room = rooms?.elements?.[0];
  check(rooms?.type === 'ArrayExpression' && room?.type === 'ArrayExpression' && room.elements.length === ROWS, 'Expected a literal first room in ROOMS.');
  const mark = one(comments.filter(c => c.value.includes('@gs-room')), 'room marker');
  check(mark.type === 'Block' && mark.value.trim() === '@gs-room echo-loop/intro' && mark.start > rooms.start &&
    mark.end <= room.start && !src.slice(mark.end, room.start).trim(), 'Put /* @gs-room echo-loop/intro */ immediately before the first room.');
  const rows = room.elements.map(node => {
    const text = literal(node), raw = node && src.slice(node.start, node.end);
    check(typeof text === 'string' && (raw === "'" + text + "'" || raw === '"' + text + '"'), 'Use plain single or double quoted rows.');
    return text;
  });
  check(!shape(rows), shape(rows));
  const make = one(body.filter(n => n.type === 'FunctionDeclaration' && n.id?.name === 'make'), 'make function');
  const knobs = declaration(make.body.body, 'K');
  check(knobs?.type === 'CallExpression' && knobs.callee.object?.name === 'gs' && !knobs.callee.computed &&
    knobs.callee.property?.name === 'tweak' && literal(knobs.arguments[0]) === 'Feel', 'Expected the Feel knobs in make().');
  const value = key => {
    const spec = field(knobs.arguments[1], key), n = literal(spec?.elements?.[0]);
    check(spec?.type === 'ArrayExpression' && Number.isFinite(n) && n > 0, 'Expected a positive number for ' + key);
    return n;
  };
  const data = { id: ID, room: ROOM, revision: revision(src), rows, speed: value('speed'), loopSecs: value('loopSecs') };
  return { data, nodes: room.elements };
}

export function readRoom(src) { return parse(src).data; }
export function editRoom(src, request) {
  check(request && typeof request === 'object' && !Array.isArray(request) && request.id === ID && request.room === ROOM &&
    typeof request.revision === 'string' && /^[0-9a-f]{64}$/.test(request.revision) &&
    Object.keys(request).every(k => ['id', 'room', 'revision', 'rows'].includes(k)), 'Expected Echo Loop intro rows and a file revision.');
  if (request.revision !== revision(src)) throw failure(409, 'Echo Loop changed on disk. Reload the file before applying your edits.');
  const { data, nodes } = parse(src);
  const { errors } = previewRoom(request.rows, data);
  check(!errors.length, errors.join(' '));
  const changed = [];
  let next = src;
  for (let i = ROWS - 1; i >= 0; i--) if (request.rows[i] !== data.rows[i]) {
    const { start, end } = nodes[i];
    next = next.slice(0, start + 1) + request.rows[i] + next.slice(end - 1);
    changed.unshift(i + 1);
  }
  const result = changed.length ? readRoom(next) : data;
  check(result.rows.every((row, i) => row === request.rows[i]), 'Could not verify the edited room.');
  return { src: next, changed, data: result };
}
