// How big the triangles of a frame are on the screen (the frame lab's "Small triangles" line; scripts/tri-size.cjs).
// A chip shades pixels four at a time (two by two), so a triangle that covers a pixel or two still costs a whole
// quad, and the vertices of a triangle smaller than a pixel are worked out for nothing. Phone chips that sort
// triangles into tiles (Adreno, Mali) pay again for each one. So a thing drawn with more triangles than its
// size on the screen needs is the place to draw a simpler level sooner.
//
// For each thing the camera draws (each copy of a set), its size on the screen is its box seen from the camera:
// the box of its shape, turned and scaled as it stands, gives the area it covers exactly as a box would (the sum
// of its three faces each times how square on it is seen), times the picture's pixels a metre at that distance.
// Its triangles facing the camera are half of them (all of a flat card, which is seen from both sides). The area
// over those is the pixels a triangle. A box is bigger than most shapes in it, so this never calls a triangle
// smaller than it is: it is a floor on how small they are.
//
// Cluster detail (detail.js) picks its own triangles by their size on the screen and is left out (counted).
// Kit use only.
import { Vector3, Matrix4, Frustum, Sphere } from 'three';
import { eachShown } from './scene-list.js';

const M = new Matrix4(), W = new Matrix4(), F = new Frustum(), S = new Sphere(), C = new Vector3(), U = new Vector3(), V = new Vector3(), X = new Vector3(), D = new Vector3(), Y = new Vector3();
// the area of the parallelogram a, b seen along D
const face = (a, b) => Math.abs(Y.crossVectors(a, b).dot(D));
/** Below this many pixels a triangle is small (a quad of four pixels is the least a triangle costs to shade). */
export const SMALL_PX = 4;

const trisOf = g => (g.index ? g.index.count : g.attributes.position?.count || 0) / 3;
// its name, or the first one above it; with none, its shape's kind (a game's own meshes are often nameless: "a sphere")
const named = o => {
  let k = ''; for (let q = o; q && !k && !q.isScene; q = q.parent) k = q.name || '';
  const kind = (o.geometry?.type || '').replace(/(Buffer)?Geometry$/, '').toLowerCase();
  return ((k ? k.replace(/[#:]?\d+(,\d+)*$/, '') : '') || (kind && kind !== 'buffer' ? 'a ' + kind : o.type)).slice(0, 40);
};

/**
 * The triangles a view's camera draws, by their size on the screen. scene, cam: the view's; h: the picture's
 * height in pixels (the 3D resolution, before any upscaling). Returns { tris, small, tiny, things, skipped, ms }:
 * tris drawn (an estimate: copies and levels as the lists hold them now), small: those under SMALL_PX pixels,
 * tiny: under one pixel, things: the ones with most small triangles, biggest first ({ name, copies, tris, small,
 * px: their pixels a triangle (the middle copy), near: the nearest copy's distance, from: the distance beyond which
 * its triangles are under SMALL_PX pixels }), front: the triangles facing the camera, skipped: cluster-detail meshes not counted.
 */
export function triSizes(scene, cam, h, { top = 8 } = {}) {
  const t0 = performance.now();
  cam.updateMatrixWorld();
  F.setFromProjectionMatrix(M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), cam.coordinateSystem);
  const persp = !!cam.isPerspectiveCamera, cp = cam.getWorldPosition(new Vector3());
  // pixels a metre at one metre (a perspective camera; divided by the distance) or anywhere (an orthographic one)
  const f = persp ? (h / 2) * (cam.zoom || 1) / Math.tan(cam.fov * Math.PI / 360) : h * (cam.zoom || 1) / Math.max(1e-6, cam.top - cam.bottom);
  const all = { tris: 0, front: 0, small: 0, tiny: 0, skipped: 0 }, by = new Map();
  const one = (o, g, T, two, wm, rec) => {
    // the copy's ball, for the camera's frustum
    S.copy(g.boundingSphere).applyMatrix4(wm); if (!F.intersectsSphere(S)) return;
    const bb = g.boundingBox; C.copy(S.center);
    const dc = C.distanceTo(cp), d = persp ? dc - S.radius * .5 : 1;   // (to its near half: a big thing close by is mostly nearer than its middle)
    if (persp && dc < S.radius) { all.tris += T; all.front += T / 2; rec.tris += T; rec.copies++; return; }   // (the camera inside it, a sky or a room: as big as the screen)
    if (persp) D.copy(C).sub(cp).divideScalar(dc); else cam.getWorldDirection(D);
    const e = wm.elements;
    U.set(e[0], e[1], e[2]).multiplyScalar(bb.max.x - bb.min.x); V.set(e[4], e[5], e[6]).multiplyScalar(bb.max.y - bb.min.y); X.set(e[8], e[9], e[10]).multiplyScalar(bb.max.z - bb.min.z);
    // the box's outline seen along D: each face's area times how square on it is to the camera
    const area = face(U, V) + face(V, X) + face(X, U);
    const px = Math.min(area * (f / d) ** 2, h * h * 4), front = two ? T : T / 2, per = px / Math.max(1, front);
    all.tris += T; all.front += front; rec.tris += T; rec.copies++;
    if (per < SMALL_PX) { all.small += front; rec.small += front; }
    if (per < 1) all.tiny += front;
    rec.pers.push(per); if (d < rec.near) { rec.near = d; rec.nearPer = per; }
  };
  eachShown(scene, o => {
    if (!o.isMesh || !(o.layers.mask & cam.layers.mask) || !o.geometry?.attributes?.position) return;
    if (o.isBatchedMesh || o.isDetailMesh) { all.skipped++; return; }
    const g = o.geometry, T = trisOf(g); if (!T) return;
    if (!g.boundingSphere) g.computeBoundingSphere(); if (!g.boundingBox) g.computeBoundingBox();
    const m = Array.isArray(o.material) ? o.material[0] : o.material, two = m?.side === 2;
    const key = named(o) + ' (' + T + ' tris)'; let rec = by.get(key);   // (a set's detail levels are told apart by their triangles)
    if (!rec) by.set(key, rec = { name: key, copies: 0, tris: 0, small: 0, near: Infinity, nearPer: 0, pers: [], T, r: g.boundingSphere.radius, two });
    if (o.isInstancedMesh) {
      const A = o.instanceMatrix.array, n = o.count;
      for (let i = 0; i < n; i++) {
        if (A[i * 16] === 0 && A[i * 16 + 5] === 0 && A[i * 16 + 10] === 0) continue;   // (a free slot, drawn as nothing)
        W.fromArray(A, i * 16).premultiply(o.matrixWorld); one(o, g, T, two, W, rec);
      }
    } else one(o, g, T, two, o.matrixWorld, rec);
  });
  const things = [...by.values()].filter(r => r.small > 0).sort((a, b) => b.small - a.small).slice(0, top).map(r => {
    const p = r.pers.sort((a, b) => a - b)[r.pers.length >> 1];
    // the distance at which its triangles are SMALL_PX pixels: a copy's pixels go as one over the distance squared
    const from = r.near < Infinity && r.nearPer > 0 ? r.near * Math.sqrt(r.nearPer / SMALL_PX) : 0;
    return { name: r.name, copies: r.copies, tris: r.tris, small: Math.round(r.small), px: +p.toFixed(2), near: +r.near.toFixed(1), from: +from.toFixed(1) };
  });
  return { tris: Math.round(all.tris), front: Math.round(all.front), small: Math.round(all.small), tiny: Math.round(all.tiny), things, skipped: all.skipped, ms: +(performance.now() - t0).toFixed(2) };
}

/** triSizes as words: one line for the frame lab. */
export function triSizesText(r) {
  if (!r || !r.tris) return '';
  const k = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n);
  const pc = n => Math.round(100 * n / Math.max(1, r.front)) + '%';
  return `Small triangles (under ${SMALL_PX} px; of those facing the camera): ${pc(r.small)} (${k(r.small)}), under 1 px ${pc(r.tiny)}`
    + (r.things.length ? ' · most: ' + r.things.slice(0, 6).map(t => `${t.name} ${t.copies > 1 ? `×${t.copies} ` : ''}${k(t.small)} at ${t.px} px (nearest ${t.near} m, small from ${t.from} m)`).join('; ') : '')
    + (r.skipped ? ` · ${r.skipped} cluster-detail meshes pick their own` : '') + ` · measured in ${r.ms} ms`;
}
