// a do-nothing canvas so materials can be made in node (pictures are not looked at here)
const noop = () => ctx, ctx = new Proxy(function(){}, { get: (t, k) => k === 'getImageData' || k === 'createImageData' ? (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray((w|0||1) * (h|0||1) * 4), width: w, height: h }) : k === 'canvas' ? {} : k === 'measureText' ? () => ({ width: 1 }) : noop, set: () => true, apply: () => ctx });
const canvas = () => ({ width: 1, height: 1, getContext: () => ctx, toDataURL: () => '', style: {} });
globalThis.document ??= { createElement: canvas };
globalThis.OffscreenCanvas ??= class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return ctx; } };
globalThis.ImageData ??= class { constructor(d, w, h) { this.data = d; this.width = w; this.height = h; } };
globalThis.Image ??= class { set src(v) {} };
