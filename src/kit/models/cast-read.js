// A large head can take longer than one timeout even on a healthy stream.
// Bound idle time and total transfer time separately. Once all bytes have
// arrived, let gzip finish without triggering a second sculpt.
export async function readCast(url, idleMs = 1200, limitMs = 5000) {
  const abort = new AbortController(), start = performance.now();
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
