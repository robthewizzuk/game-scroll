import { unpackPiece, readLayer } from './cast-cache.js';

// A large head can take longer than one timeout even on a healthy stream.
// Bound idle time and total transfer time separately. Once all bytes have
// arrived, let gzip finish without triggering a second sculpt.
export async function readCast(url, idleMs = 1200, limitMs = 5000, abort = new AbortController()) {
  const start = performance.now();
  let last = start, timer;
  function check() {
    const left = Math.min(last + idleMs, start + limitMs) - performance.now();
    if (left > 0) timer = setTimeout(check, left);
    else abort.abort();
  }
  check();
  try {
    const res = await fetch(url, { signal: abort.signal });
    if (!res.ok || !res.body) throw new Error('Missing cast data');
    last = performance.now();
    const progress = new TransformStream({
      transform(chunk, controller) {
        last = performance.now();
        controller.enqueue(chunk);
      },
      flush() { clearTimeout(timer); },
    });
    return await new Response(res.body.pipeThrough(progress).pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  } finally { clearTimeout(timer); }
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
