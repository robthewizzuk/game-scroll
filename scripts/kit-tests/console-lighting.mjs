import assert from 'node:assert/strict';
import { post } from '../../src/kit/gfx.js';

function context() {
  return {
    gradients: 0, depth: 0, fills: [],
    save() { this.depth++; },
    restore() { this.depth--; },
    createRadialGradient() { this.gradients++; return { addColorStop() {} }; },
    fillRect() { this.fills.push(this.globalCompositeOperation); },
  };
}
const a = context(), b = context();
post(a, 320, 240);
post(a, 320, 240);
assert.equal(a.gradients, 2);
assert.deepEqual(a.fills, ['lighter', 'source-over', 'lighter', 'source-over']);
assert.equal(a.depth, 0);
post(b, 320, 240);
assert.equal(b.gradients, 2, 'a second card creates its own gradients');
post(a, 240, 320);
assert.equal(a.gradients, 4, 'resizing moves the light and vignette');
