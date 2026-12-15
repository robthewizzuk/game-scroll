// A fixed frame count can leave a cliff hidden until its shader, or a face wearing stand-in
// hair. Let deferred jobs and cluster detail arrive, then give the next passes time to pick them up.
// Never compare two unfinished frames just because a job timed out.
export async function settled(v, draw, where, timeoutMs = 90000) {
  const until = performance.now() + timeoutMs;
  let quiet = 0, n = 0;
  while (quiet < 8) {
    const r = v._drawR;
    const pending = v.shadersLeft || r?.gsNoWait?.pending || r?.gsBuilding || r?.gsPacking || v.detailPending();
    if (performance.now() >= until) throw new Error(`${where} did not settle (shaders ${v.shadersLeft}, queued ${r?.gsNoWait?.pending || 0}, building ${r?.gsBuilding || 0}, packing ${r?.gsPacking || 0}, detail ${v.detailPending()})`);
    quiet = pending ? 0 : quiet + 1;
    if (quiet < 8) {
      // Give background pipeline compilation a turn without filling the GPU queue with readbacks.
      if (r?.gsBuilding) await new Promise(resolve => setTimeout(resolve, 32));
      await draw(); n++;
    }
  }
  return n;
}

// The largest mean needn't have the most bad pixels. Keep a failed pose ahead of every
// passing pose so both limits apply at every sample, including pixel-perfect controls.
export function worstPose(worst, t, base, d, a, b) {
  const ok = d.mean <= base.mean * 1.5 + .6 && d.big <= .1;
  if (!worst || (worst.ok && !ok) || (ok === worst.ok && d.mean - base.mean > worst.mean - worst.base))
    return { ok, mean: d.mean, big: d.big, base: base.mean, t, a, b };
  return worst;
}
