// Sculpts gs.models.creature's meshes off the main thread (see creature-shapes.js): a plan in, plain arrays out; and dresses
// a sculpt for drawing (creature-dress.js: its colours, bones, levels and coat), handed back as geometry's arrays (geo-wire.js).
// It answers the way jobs.js's workers do ({ id, r } or { id, error }).
import { sculpt, build, thinReady } from './creature-shapes.js';
import { dress } from './creature-dress.js';
import { wireOf } from '../geo-wire.js';
import { SLIM } from '../slim.js';

self.onmessageerror = () => self.postMessage({ error: 'worker could not read job' });
self.onmessage = async e => {
  const { id, kind, data } = e.data;
  try {
    if (kind === 'dress') {
      SLIM.on = data.slim;
      const b = build(data.job), d = dress(data.p, b.meta, b.bones.map(q => q.name), data.plan, data.o, data.layers), w = wireOf([...d.geos, d.shell]);
      self.postMessage({ id, r: { w: { lists: w.lists, attrs: w.attrs, geos: w.geos }, lo: d.lo, hi: d.hi } }, w.buffers);
      return;
    }
    await thinReady;
    let p;
    if (data.grid) {   // (its grid measured in parts: their near blocks one after another)
      const L = data.grid.nearB, nearB = new Int32Array(L.reduce((a, q) => a + q.length, 0)); let o = 0; for (const q of L) { nearB.set(q, o); o += q.length; }
      p = sculpt(data.job, { parts: data.grid.parts, nearB });
    } else p = sculpt(data);
    self.postMessage({ id, r: p }, [p.P.buffer, p.N.buffer, p.slot.buffer, p.ao.buffer, p.SI.buffer, p.SW.buffer, ...p.I.map(i => i.buffer)]);
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
