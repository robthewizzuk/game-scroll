import { gunzipSync, ZipPassThrough } from 'fflate';
import { unpackPiece, readLayer } from './cast-cache.js';

// Older WebViews can read the installed files but have no stream decoder.
// The largest packaged layer is 22 MiB. Bound the gzip footer's allocation
// and check its CRC as DecompressionStream would. gunzipSync alone does not.
function inflatePiece(buffer) {
  const footer = new DataView(buffer, buffer.byteLength - 8);
  const size = footer.getUint32(4, true);
  if (!size || size > 32 * 1024 * 1024) throw new Error('Invalid cast size');
  const bytes = gunzipSync(new Uint8Array(buffer));
  const check = new ZipPassThrough('cast');
  check.ondata = () => {};
  check.push(bytes, true);
  if (bytes.length !== size || (check.crc >>> 0) !== footer.getUint32(0, true)) throw new Error('Damaged cast data');
  return bytes.buffer;
}

// A large head can take longer than one timeout even on a healthy stream.
// Bound idle time and total transfer time separately. Once all bytes have
// arrived, gzip has its own budget. Aborting fetch alone cannot release a
// stuck decoder after it has received the entire file.
export async function readCast(url, idleMs = 1200, limitMs = 5000, abort = new AbortController()) {
  const start = performance.now();
  let last = start, timer, cancel;
  const { signal } = abort;
  const reason = () => signal.reason ?? new DOMException('Cast read cancelled', 'AbortError');
  if (signal.aborted) throw reason();
  const stopped = new Promise((_, reject) => { cancel = () => reject(reason()); });
  signal.addEventListener('abort', cancel, { once: true });
  function check() {
    const left = Math.min(last + idleMs, start + limitMs) - performance.now();
    if (left > 0) timer = setTimeout(check, left);
    else abort.abort();
  }
  check();
  try {
    const res = await Promise.race([fetch(url, { signal }), stopped]);
    if (!res.ok) throw new Error('Missing cast data');
    last = performance.now();
    if (!res.body?.pipeThrough || typeof TransformStream !== 'function' || typeof DecompressionStream !== 'function') {
      const buffer = await Promise.race([res.arrayBuffer(), stopped]);
      return inflatePiece(buffer);
    }
    const progress = new TransformStream({
      transform(chunk, controller) {
        last = performance.now();
        controller.enqueue(chunk);
      },
      flush() {
        clearTimeout(timer);
        if (!signal.aborted) timer = setTimeout(() => abort.abort(), Math.min(limitMs, 2000));
      },
    });
    const body = res.body.pipeThrough(progress).pipeThrough(new DecompressionStream('gzip'), { signal });
    return await Promise.race([new Response(body).arrayBuffer(), stopped]);
  } finally { clearTimeout(timer); signal.removeEventListener('abort', cancel); }
}

// The optional street table is useful only if ready before the crowd.
// The caller cancels it on a miss or swipe. Never accept bytes from a
// different app build, even if they came from a local HTTP cache.
export async function readStreet(file, abort = new AbortController()) {
  const match = /^cast-(street-[0-9a-f]{16})-([0-9a-f]{64})\.bin$/.exec(file);
  if (!match || !globalThis.crypto?.subtle || typeof DecompressionStream !== 'function') return null;
  const bytes = await readCast(new URL(file, import.meta.url).href, undefined, undefined, abort);
  if (abort.signal.aborted) return null;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  if (abort.signal.aborted || Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('') !== match[2]) return null;
  return unpackPiece(match[1], bytes);
}

// One read for the ordinary, complete sculpt. Layered heads keep the
// same full cache key once their locally packaged strands are attached.
export async function readPiece({ key, url, layered, layer, points, count }) {
  if (points) return readLayer(key, await readCast(url), points, count);
  if (!layered) return unpackPiece(key, await readCast(url));
  const [body, detail] = await Promise.all([readCast(url), layer && readCast(layer)]);
  const piece = unpackPiece(key + ':body', body);
  if (!piece.strands?.layered || !Number.isSafeInteger(piece.strands.count) || piece.strands.count <= 0 || piece.strands.count % 2) throw new Error('Missing strand manifest');
  if (detail) piece.strands = readLayer(key, detail, piece.n, piece.strands.count);
  return piece;
}
