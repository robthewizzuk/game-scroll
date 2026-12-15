import assert from 'node:assert/strict';
import { sprite, anim, tiles } from '../../src/kit/pixel.js';

globalThis.OffscreenCanvas = class {
  constructor(width, height) { this.width = width; this.height = height; }
  getContext() { return { fillRect() {} }; }
};
const art = ['x..', '.x.', '..x'], colors = { x: '#123' };
const joined = sprite(art.join('\n'), colors), rows = sprite(art, colors);
assert.deepEqual(rows.rows, joined.rows, 'the typed array form must keep its rows');
assert.deepEqual([rows.img.width, rows.img.height], [3, 3]);
assert(rows.solid(1, 1) && !rows.solid(1, 2));
assert.deepEqual(anim([art, art.slice().reverse()], colors).frame(1).rows, art.slice().reverse());
assert.deepEqual(tiles(art, colors, 1, 1).map(line => line.length), [3, 3, 3]);
console.log('Pixel art rows, animation frames and tiles OK');
