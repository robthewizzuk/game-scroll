// Sculpts gs.models.human's pieces off the main thread (see human-shapes.js), and paints its looks' pictures (human-paint.js
// paintLook): a job in, plain arrays out.
import { sculpt, thinReady } from './human-shapes.js';
import { gnmReady } from './human-gnm.js';
import { paintLook, paintShared, sharedBuffers } from './human-paint.js';

self.onmessageerror = () => self.postMessage({ error: 'worker could not read sculpt request' });
self.postMessage({ ready: true });
self.onmessage = async e => {
  const { id, job } = e.data;
  try {
    // a look's pictures (its face's paint and lines): nothing of the sculptor's is needed
    if (job.kind === 'shared') { const p = paintShared(); self.postMessage({ id, p }, sharedBuffers(p)); return; }   // (everyone's pictures)
    if (job.kind === 'paint') { const p = paintLook(job.a); self.postMessage({ id, p }, [p.face.buffer, ...(p.lines ? [p.lines.buffer] : [])]); return; }
    await thinReady;
    if (job.a?.face?.gnm) await gnmReady();   // (a GNM face: the whole skin's numbers, the first time one is sculpted)
    const p = sculpt(job);
    self.postMessage({ id, p }, [p.P.buffer, p.N.buffer, p.slot.buffer, p.ao.buffer, p.SI.buffer, p.SW.buffer, ...p.I.map(i => i.buffer), ...(p.thin ? [p.thin.buffer] : []), ...(p.strips ? [p.strips.P, p.strips.N, p.strips.U, p.strips.at, p.strips.dim, p.strips.I, p.strips.edge.at, p.strips.edge.to, p.strips.edge.k].map(a => a.buffer) : []), ...(p.strands ? [p.strands.P, p.strands.N, p.strands.T, p.strands.U, p.strands.at, p.strands.dim, p.strands.pig, p.strands.I].map(a => a.buffer) : [])]);
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
