// Lossless bundled cast reader. A piece can have many views of the same
// backing buffer, plus separate arrays for the expanded hair ribbons.
import { readPiece } from './cast-read.js';
import { CLOSE_LIMIT, reducedIndices, strandRanges } from './strand-index.js';

self.onmessageerror = () => self.postMessage({ error: 'worker could not read job' });
self.postMessage({ ready: true });
self.onmessage = async ({ data: { id, data } }) => {
  if (typeof fetch !== 'function') {
    self.postMessage({ id, error: 'Cast loading unavailable in workers' });
    return;
  }
  try {
    const r = await readPiece(data);
    // Build the shorter drawing list beside the expanded WebGPU ribbons.
    // A renderer switch may ask for the layer on its own. Neither the
    // WebGL body nor the packaged file carries this extra array.
    const strands = data.points ? r : data.layer ? r.strands : null;
    if (strands) {
      const short = reducedIndices(strands.I, strands.U);
      if (short !== strands.I) {
        strands.reducedI = short;
        strands.closeRuns = strandRanges(strands.I, strands.U, CLOSE_LIMIT);
      }
    }
    const transfer = new Set();
    function collect(value) {
      if (ArrayBuffer.isView(value)) transfer.add(value.buffer);
      else if (value && typeof value === 'object') for (const child of Object.values(value)) collect(child);
    }
    collect(r);
    self.postMessage({ id, r }, [...transfer]);
  } catch {
    // A missing or stale piece follows the ordinary sculpt path. Retrying
    // that download on the main thread would hold up the card twice.
    self.postMessage({ id, r: null });
  }
};
