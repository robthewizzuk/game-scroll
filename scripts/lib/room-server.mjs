// Mounted by the Vite development server only. No portion of a request becomes a path.
import { constants, openSync, closeSync, fstatSync, readFileSync, writeFileSync, realpathSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { readRoom, editRoom, failure } from './room-source.mjs';

function read(folder) {
  if (realpathSync(folder) !== folder) throw failure(403, 'The games folder must be inside this project.');
  const file = join(folder, 'echo-loop.js');
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1) throw failure(403, 'Echo Loop must be a regular game file.');
    const bytes = readFileSync(fd), src = bytes.toString('utf8');
    if (!bytes.equals(Buffer.from(src))) throw failure(400, 'Use UTF-8 for Echo Loop.');
    return { file, src, stat };
  } finally { closeSync(fd); }
}

export function saveRoom(folder, body) {
  const before = read(folder), edit = editRoom(before.src, body);
  if (edit.changed.length) {
    // Stage the complete file next to the target. Synchronous reads and rename keep
    // two dev clients from interleaving, and the second read catches outside edits.
    const tmp = join(folder, '.echo-loop-' + randomUUID() + '.tmp');
    const fd = openSync(tmp, 'wx', before.stat.mode & 0o777);
    let done = false;
    try {
      try { writeFileSync(fd, edit.src); } finally { closeSync(fd); }
      const current = read(folder);
      if (before.stat.dev !== current.stat.dev || before.stat.ino !== current.stat.ino || current.src !== before.src) {
        throw failure(409, 'Echo Loop changed while saving. Reload the file to see the new version.');
      }
      renameSync(tmp, before.file); done = true;
    } finally { if (!done) unlinkSync(tmp); }
  }
  return { ...edit.data, changed: edit.changed };
}

const local = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
function localRequest(req) {
  if (!local.has(req.socket.remoteAddress) || req.headers['x-gs-editor'] !== 'room') return false;
  const scheme = req.socket.encrypted ? 'https:' : 'http:';
  const origin = scheme + '//' + req.headers.host;
  if (!/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(origin)) return false;
  if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return false;
  return (req.method === 'GET' && !req.headers.origin) || req.headers.origin === origin;
}

export function roomMiddleware(root) {
  const folder = join(realpathSync(root), 'src', 'games');
  return async (req, res) => {
    const reply = (code, data) => {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    if (req.url !== '/') return reply(404, { error: 'No such room.' });
    if (!['GET', 'POST'].includes(req.method)) return reply(405, { error: 'Use GET or POST.' });
    if (!localRequest(req)) return reply(403, { error: 'Open the local dev server on this computer to edit rooms.' });
    try {
      if (req.method === 'GET') return reply(200, readRoom(read(folder).src));
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply(415, { error: 'Expected JSON.' });
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 4096) return reply(413, { error: 'Room data is too large.' });
        chunks.push(chunk);
      }
      let request;
      try { request = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { return reply(400, { error: 'Invalid room data.' }); }
      reply(200, saveRoom(folder, request));
    } catch (e) {
      if (e.status) reply(e.status, { error: e.message });
      else if (e.code === 'ENOENT') reply(404, { error: 'Could not find Echo Loop.' });
      else reply(400, { error: 'Could not open or write the local game file.' });
    }
  };
}
