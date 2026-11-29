// Geometry sent between threads: what a worker built (a creature's levels and its coat of fur, a vehicle's parts) as
// plain arrays and back into three.js geometry on the main thread, exactly as it was made there: every list's array
// (the same numbers, the same kind of array), its item size, its 'normalized', its name; a list two geometries
// shared (a creature's levels share their points) shared again, and two lists read out of one (slim.js's bone numbers
// and weights) read out of one again; the triangles, the groups, the morph targets, the bounds, the userData. The
// arrays are handed over, not copied (wireOf().buffers). Kit use only.
import { BufferAttribute, BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, Sphere, Box3, Vector3 } from 'three';

/** Geometries (a list; null entries stay null) into { lists, attrs, geos, buffers }: send it with `buffers` as the transfer list. */
export function wireOf(geos) {
  const lists = [], listId = new Map(), attrs = [], attrId = new Map(), buffers = new Set();
  const list = (src, stride) => {
    let i = listId.get(src);
    if (i === undefined) { i = lists.length; listId.set(src, i); const a = stride ? src.array : src; lists.push(stride ? { a, stride } : { a }); buffers.add(a.buffer); }
    return i;
  };
  const attr = a => {
    let i = attrId.get(a);
    if (i === undefined) {
      i = attrs.length; attrId.set(a, i);
      attrs.push(a.isInterleavedBufferAttribute ? { l: list(a.data, a.data.stride), size: a.itemSize, off: a.offset, norm: a.normalized, name: a.name } : { l: list(a.array), size: a.itemSize, norm: a.normalized, name: a.name, usage: a.usage });
    }
    return i;
  };
  const out = geos.map(g => {
    if (!g) return null;
    const bs = g.boundingSphere, bb = g.boundingBox;
    return {
      name: g.name, attrs: Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, attr(a)])), index: g.index ? attr(g.index) : -1,
      groups: g.groups.map(x => [x.start, x.count, x.materialIndex]), draw: [g.drawRange.start, g.drawRange.count],
      morph: Object.fromEntries(Object.entries(g.morphAttributes).map(([k, l]) => [k, l.map(attr)])), rel: g.morphTargetsRelative,
      bs: bs ? [bs.center.x, bs.center.y, bs.center.z, bs.radius] : null, bb: bb ? [bb.min.x, bb.min.y, bb.min.z, bb.max.x, bb.max.y, bb.max.z] : null,
      ud: g.userData,
    };
  });
  return { lists, attrs, geos: out, buffers: [...buffers] };
}

// (the lists a geometry can be morphed by: only these are read back, whatever else a message holds)
const MORPHS = ['position', 'normal', 'color'];

/** wireOf()'s answer (sent across) back into geometries, in the same order. */
export function geosOf(w) {
  const lists = w.lists.map(l => (l.stride ? new InterleavedBuffer(l.a, l.stride) : l.a));
  const attrs = w.attrs.map(x => {
    let a;
    if (x.off !== undefined) a = new InterleavedBufferAttribute(lists[x.l], x.size, x.off, x.norm);
    else { a = new BufferAttribute(lists[x.l], x.size, x.norm); if (x.usage !== undefined) a.usage = x.usage; }
    a.name = x.name; return a;
  });
  return w.geos.map(x => {
    if (!x) return null;
    const g = new BufferGeometry(); g.name = x.name;
    for (const k in x.attrs) g.setAttribute(k, attrs[x.attrs[k]]);
    if (x.index >= 0) g.setIndex(attrs[x.index]);
    for (const [s, c, m] of x.groups) g.addGroup(s, c, m);
    g.setDrawRange(x.draw[0], x.draw[1]);
    for (const k of MORPHS) if (x.morph[k]) g.morphAttributes[k] = x.morph[k].map(i => attrs[i]);
    g.morphTargetsRelative = x.rel;
    if (x.bs) g.boundingSphere = new Sphere(new Vector3(x.bs[0], x.bs[1], x.bs[2]), x.bs[3]);
    if (x.bb) g.boundingBox = new Box3(new Vector3(x.bb[0], x.bb[1], x.bb[2]), new Vector3(x.bb[3], x.bb[4], x.bb[5]));
    g.userData = x.ud;
    return g;
  });
}

/** A copy of what wireOf() gave, every array its own (what was kept stays as it was however the copy is used). */
export function wireCopy(w) {
  return { lists: w.lists.map(l => (l.stride ? { a: l.a.slice(), stride: l.stride } : { a: l.a.slice() })), attrs: w.attrs, geos: w.geos.map(g => g && { ...g, ud: structuredClone(g.ud) }) };
}

/** A short name for a typed array's contents, to the last bit (two 32-bit FNV-1a hashes and its length): for keys of work
 * handed to a worker (slices.js need()), which must say everything the answer depends on. */
export function digestOf(a) {
  const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let h = 2166136261, k = 5381;
  for (let i = 0; i < u.length; i++) { h = Math.imul(h ^ u[i], 16777619); k = Math.imul(k, 33) ^ u[i]; }
  return (h >>> 0).toString(36) + '.' + (k >>> 0).toString(36) + '.' + u.length;
}
