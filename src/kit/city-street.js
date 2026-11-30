// gs.city street detail: what hangs over a busy street and off its buildings, by the city's style (Rob's 11-30 pick, fix 4 of
// the look comparison: "streets packed with signs, lanterns and cables").
//
// Signs: tall blade signs standing out from the walls over the shopfronts (letters one under the other, a light box or neon
// letters), box signs sticking out from the floors above, boards flat on the fronts over the shops, and billboards on the
// flat roofs on their own iron legs, all cut from one picture made in code (made-up words and brands, no real place or
// business), lit at night; the neon and the billboards light the street (lamp spots, as the shop signs do). Over the
// street: bundles of cables strung from wall to wall, and strings of bulbs and paper lanterns across the narrow streets,
// lit at night.
//
// How much of each a street gets comes from its style (STREET: a hillside packs every shopfront with signs and every
// narrow street with cables and lanterns; a downtown has fewer; a suburb none) and the machine (busy: fewer on a slow
// phone). From the city's seed, with random numbers of their own, so a city's layout is the same with this or without it
// (City option street: false for none). Kit use only: city.js calls these.
import { BoxGeometry, BufferAttribute, CanvasTexture, Color, CylinderGeometry, LinearMipmapLinearFilter, SphereGeometry, SRGBColorSpace } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from './math.js';
import { font } from './fontlib.js';
import { phoneClass } from './speed.js';
import { pause, built } from './slices.js';

const C = hex => new Color(hex);
const NORMAL = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/**
 * How much of each layer a style gets, 0..1 (scaled by the machine: busy): blades (blade signs over a shopfront), boxes (box
 * signs on the floors above), boards (flat boards over the shops), roofs (billboards on flat roofs), cables (bundles across
 * a street, wall to wall), strings (bulbs and lanterns across a narrow street).
 */
export const STREET = {
  hillside: { blades: .85, stack: .55, boxes: .5, boards: .4, roofs: .3, cables: 1, strings: .9 },
  downtown: { blades: .4, stack: .2, boxes: .2, boards: .2, roofs: .3, cables: .3, strings: .1 },
  oldtown: { blades: .45, stack: .2, boxes: .3, boards: .15, roofs: .1, cables: .8, strings: .55 },
  harbour: { blades: .4, stack: .15, boxes: .25, boards: .15, roofs: .15, cables: .7, strings: .4 },
  beach: { blades: .35, stack: .1, boxes: .15, boards: .1, roofs: .15, cables: .1, strings: .3 },
  marina: { blades: .25, stack: .1, boxes: .1, boards: .1, roofs: .2, cables: .05, strings: .2 },
  suburb: { blades: 0, stack: 0, boxes: 0, boards: 0, roofs: .05, cables: 0, strings: 0 },
  glades: { blades: .1, stack: 0, boxes: .05, boards: 0, roofs: 0, cables: .1, strings: .1 },
};
const styleOf = s => STREET[s] || STREET.downtown;

/* ---------- the picture every sign over the street is cut from ---------- */

// the top half: 16 blade signs, 64 x 512 each; the bottom half: 16 boards, 256 x 128 each (4 x 4)
const INSET = .002;
/** Where blade sign i (0..15) is in the picture: [u0, v0, u1, v1]. */
export function bladeUV(i) { const x = (i % 16) / 16; return [x + INSET, .5 + INSET, x + 1 / 16 - INSET, 1 - INSET]; }
/** Where board i (0..15) is in the picture: [u0, v0, u1, v1]. */
export function boardUV(i) { i %= 16; const x = (i % 4) * .25, y = .5 + (i >> 2) * .125; return [x + INSET, 1 - y - .125 + INSET, x + .25 - INSET, 1 - y - INSET]; }

// made-up shop words, read top to bottom; [background, letters, neon: only the letters glow]
const BLADES = [['HOTEL', '#7a1418', '#ffe08a', 0], ['NOODLE', '#f2e8d0', '#b8202a', 0], ['KARAOKE', '#140a28', '#ff4ad8', 1], ['TAILOR', '#1a3a5a', '#f4f0e0', 0],
  ['GOLD', '#8a1010', '#ffd24a', 0], ['TEA', '#204a2c', '#f2e6b0', 0], ['CLINIC', '#f4f4f0', '#1a6aa8', 0], ['ROXY', '#0a0a14', '#4af0ff', 1],
  ['BAR', '#0c0c10', '#ff7a2a', 1], ['DENTAL', '#e8f0f4', '#204a8a', 0], ['LUCKY', '#c8102a', '#fff2c0', 0], ['VELA', '#101820', '#8aff6a', 1],
  ['PAWN', '#2a2010', '#f2c040', 0], ['MAHJONG', '#0a2418', '#ff5a4a', 1], ['ORIN', '#3a1a4a', '#ffe0ff', 0], ['CAFE', '#f0dcb0', '#5a2a14', 0]];
// made-up brands for the boards and billboards: [brand, line, background, ink, accent, what it shows]
const BOARDS = [['ZEPHYRA', 'cola for the night', '#c8102a', '#ffffff', '#ffd24a', 'bottle'], ['KORU', 'the phone that listens', '#101820', '#f4f4f4', '#4af0ff', 'phone'],
  ['AXLEWOOD', 'drive the city', '#e8e4dc', '#1a1a1a', '#c84a1a', 'car'], ['PIXIE NOODLES', 'hot in 3 minutes', '#ffd24a', '#7a1010', '#c8102a', 'bowl'],
  ['LUMA FILMS', 'now showing', '#1a0a30', '#ffe08a', '#ff4ad8', 'stars'], ['ORBITA', 'time well kept', '#0a2a4a', '#f2f2f2', '#ffd24a', 'watch'],
  ['SOLA', 'sun all year', '#ff8a2a', '#ffffff', '#ffe060', 'sun'], ['NIMBUS AIR', 'fly further', '#2a6ad8', '#ffffff', '#ffffff', 'plane'],
  ['BRAVA', 'sports drink', '#16a04a', '#ffffff', '#f4ff4a', 'bottle'], ['MERIDIAN BANK', 'your money, nearer', '#14243a', '#e8e0c8', '#c8a040', 'tower'],
  ['TOFU KING', 'fresh every day', '#f4f0e0', '#1a3a1a', '#3a8a3a', 'bowl'], ['VOLTA', 'charge on', '#0c0c0c', '#a8ff2a', '#a8ff2a', 'bolt'],
  ['HARBOUR FISH', 'market every morning', '#1a4a6a', '#f4f4f4', '#ff8a5a', 'fish'], ['QUILL', 'news you can read', '#f2f2ee', '#101010', '#b8202a', 'stars'],
  ['MOTO RAPIDO', 'scooters to go', '#e8202a', '#ffffff', '#101010', 'car'], ['JADE PALACE', 'dim sum till late', '#0a3a2a', '#ffd24a', '#ff4a4a', 'bowl']];
/** The colour the sign's light throws at night (its glow): a neon blade's letters, a light box's own colour, a board's accent. */
export function bladeGlow(i) { const [, bg, fg, neon] = BLADES[i % 16]; return neon || lum(bg) < .2 ? fg : bg; }
export function boardGlow(i) { const [, , bg, , acc] = BOARDS[i % 16]; return lum(bg) < .2 ? acc : bg; }
const lum = h => { const n = parseInt(h.slice(1), 16); return ((n >> 16) * .3 + ((n >> 8) & 255) * .59 + (n & 255) * .11) / 255; };

let ATLAS = null;
/** The street signs' picture (colour) and its glow at night (light): made once. */
export function streetSigns() { const it = streetSignsSteps(false); let r; while (!(r = it.next()).done); return r.value; }
/** The same a few signs at a time (steps: a generator that yields after every four; returns the pictures). */
export function* streetSignsSteps(steps = true) {
  if (ATLAS) return ATLAS;
  if (!steps) pause('Textures');
  const S = phoneClass() === 'low' ? 512 : 1024, k = S / 1024, L = S / 2;
  const col = document.createElement('canvas'), em = document.createElement('canvas'); col.width = col.height = S; em.width = em.height = L;
  const g = col.getContext('2d', { willReadFrequently: true }), e = em.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#26282a'; g.fillRect(0, 0, S, S); e.fillStyle = '#000'; e.fillRect(0, 0, L, L);
  e.scale(.5, .5);
  const R = rng(4471);
  // blades: a frame, the word a letter at a time down it, a small mark at the top
  for (let i = 0; i < BLADES.length; i++) {
    const [word, bg, fg, neon] = BLADES[i];
    const x = i * 64 * k, w = 64 * k, h = 512 * k;
    g.fillStyle = bg; g.fillRect(x, 0, w, h);
    g.strokeStyle = fg; g.lineWidth = 3 * k; g.globalAlpha = .7; g.strokeRect(x + 5 * k, 5 * k, w - 10 * k, h - 10 * k); g.globalAlpha = 1;
    if (!neon) { e.fillStyle = bg; e.globalAlpha = .6; e.fillRect(x, 0, w, h); e.globalAlpha = 1; }
    else { e.strokeStyle = fg; e.lineWidth = 3 * k; e.globalAlpha = .8; e.strokeRect(x + 5 * k, 5 * k, w - 10 * k, h - 10 * k); e.globalAlpha = 1; }
    const n = word.length, top = 52 * k, step = Math.min(66 * k, (h - top - 18 * k) / n), size = Math.min(46 * k, step * .82);
    for (const c of [g, e]) { c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = font('Rubik', size, 800); }
    for (let j = 0; j < n; j++) { const y = top + step * (j + .5); g.fillText(word[j], x + w / 2, y); e.fillText(word[j], x + w / 2, y); }
    // the mark at the top: a diamond or two bars
    // (never a ring: read down the sign it would be a letter O)
    const m = i % 2, cx = x + w / 2, cy = 28 * k;
    for (const c of [g, e]) { c.beginPath(); if (m === 0) { c.moveTo(cx, cy - 12 * k); c.lineTo(cx + 9 * k, cy); c.lineTo(cx, cy + 12 * k); c.lineTo(cx - 9 * k, cy); c.fill(); } else { c.fillRect(cx - 14 * k, cy - 2 * k, 28 * k, 4 * k); c.fillRect(cx - 9 * k, cy + 5 * k, 18 * k, 3 * k); } }
    if (steps && i % 4 === 3) yield;
  }
  // boards: a ground with a sweep of light, the thing it sells drawn big, the brand and a line under it
  for (let i = 0; i < BOARDS.length; i++) {
    const [brand, line, bg, ink, acc, what] = BOARDS[i];
    const x = (i % 4) * 256 * k, y = 512 * k + (i >> 2) * 128 * k, w = 256 * k, h = 128 * k;
    const grd = g.createLinearGradient(x, y, x + w, y + h); grd.addColorStop(0, bg); grd.addColorStop(1, new Color(bg).multiplyScalar(.62).getStyle()); g.fillStyle = grd; g.fillRect(x, y, w, h);
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = acc; g.globalAlpha = .22; g.beginPath(); g.moveTo(x + w * .45, y); g.lineTo(x + w * .75, y); g.lineTo(x + w * .55, y + h); g.lineTo(x + w * .25, y + h); g.fill(); g.globalAlpha = 1;
    picture(g, what, x + w * .8, y + h * .52, h * .4, acc, ink, R);
    g.restore();
    g.fillStyle = ink; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    let size = 30 * k; g.font = font('Rubik', size, 800); const m = g.measureText(brand).width; if (m > w * .6) size *= w * .6 / m; g.font = font('Rubik', size, 800); g.fillText(brand, x + 12 * k, y + h * .52);
    g.font = font('Rubik', 14 * k, 500); g.globalAlpha = .85; g.fillText(line, x + 12 * k, y + h * .52 + 22 * k); g.globalAlpha = 1;
    g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 4 * k; g.strokeRect(x + 2 * k, y + 2 * k, w - 4 * k, h - 4 * k);
    // lit from inside at night: all of it, a little, and its brand bright
    e.globalAlpha = .55; e.drawImage(col, x, y, w, h, x, y, w, h); e.globalAlpha = 1;
    e.fillStyle = ink; e.font = font('Rubik', size, 800); e.textAlign = 'left'; e.fillText(brand, x + 12 * k, y + h * .52);
    if (steps && i % 4 === 3) yield;
  }
  const tex = (cv, srgb) => { const t = new CanvasTexture(cv); if (srgb) t.colorSpace = SRGBColorSpace; t.anisotropy = 8; t.minFilter = LinearMipmapLinearFilter; return t; };
  ATLAS = { map: tex(col, true), light: tex(em, true) };
  if (!steps) built();
  return ATLAS;
}
// what a board shows, drawn in a few shapes round (x, y), r across
function picture(g, what, x, y, r, acc, ink, R) {
  g.save(); g.translate(x, y); g.fillStyle = acc; g.strokeStyle = ink; g.lineWidth = r * .06;
  const rr = (x0, y0, w, h, c) => { g.beginPath(); g.roundRect(x0, y0, w, h, c); };
  if (what === 'bottle') { rr(-r * .22, -r * .45, r * .44, r * 1.25, r * .12); g.fill(); rr(-r * .09, -r * .95, r * .18, r * .55, r * .05); g.fill(); g.fillStyle = ink; g.fillRect(-r * .22, -r * .05, r * .44, r * .28); }
  else if (what === 'phone') { rr(-r * .38, -r * .8, r * .76, r * 1.6, r * .14); g.fill(); g.fillStyle = ink; g.globalAlpha = .8; rr(-r * .3, -r * .66, r * .6, r * 1.3, r * .06); g.fill(); }
  else if (what === 'car') { rr(-r * .95, -r * .05, r * 1.9, r * .45, r * .15); g.fill(); rr(-r * .5, -r * .42, r, r * .45, r * .2); g.fill(); g.fillStyle = ink; for (const s of [-1, 1]) { g.beginPath(); g.arc(s * r * .55, r * .42, r * .18, 0, 7); g.fill(); } }
  else if (what === 'bowl') { g.beginPath(); g.arc(0, 0, r * .8, 0, Math.PI); g.closePath(); g.fill(); g.strokeStyle = acc; g.lineWidth = r * .05; for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(-r * .3 + i * r * .3, -r * .15); g.bezierCurveTo(-r * .5 + i * r * .3, -r * .5, -r * .1 + i * r * .3, -r * .6, -r * .3 + i * r * .3, -r * .95); g.stroke(); } }
  else if (what === 'stars') for (let i = 0; i < 5; i++) { const a = (R() - .5) * r * 1.6, b = (R() - .5) * r * 1.4, s = r * (.12 + R() * .2); g.beginPath(); for (let j = 0; j < 10; j++) { const t = j * Math.PI / 5, q = j % 2 ? s * .45 : s; g.lineTo(a + Math.sin(t) * q, b - Math.cos(t) * q); } g.fill(); }
  else if (what === 'watch') { g.beginPath(); g.arc(0, 0, r * .6, 0, 7); g.fill(); g.fillStyle = ink; g.beginPath(); g.arc(0, 0, r * .48, 0, 7); g.fill(); g.strokeStyle = acc; g.lineWidth = r * .07; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -r * .38); g.moveTo(0, 0); g.lineTo(r * .26, r * .1); g.stroke(); }
  else if (what === 'sun') { g.beginPath(); g.arc(0, 0, r * .45, 0, 7); g.fill(); for (let i = 0; i < 12; i++) { const t = i * Math.PI / 6; g.beginPath(); g.moveTo(Math.sin(t) * r * .58, Math.cos(t) * r * .58); g.lineTo(Math.sin(t) * r * .9, Math.cos(t) * r * .9); g.lineWidth = r * .08; g.strokeStyle = g.fillStyle; g.stroke(); } }
  else if (what === 'plane') { g.beginPath(); g.moveTo(-r, r * .1); g.lineTo(r * .9, -r * .1); g.lineTo(r, r * .02); g.lineTo(-r * .9, r * .25); g.fill(); g.beginPath(); g.moveTo(-r * .1, 0); g.lineTo(r * .3, -r * .7); g.lineTo(r * .45, -r * .7); g.lineTo(r * .2, 0); g.fill(); }
  else if (what === 'tower') { g.fillRect(-r * .25, -r * .9, r * .5, r * 1.8); g.fillRect(-r * .6, -r * .3, r * .3, r * 1.2); g.fillRect(r * .3, -r * .5, r * .3, r * 1.4); }
  else if (what === 'bolt') { g.beginPath(); g.moveTo(r * .15, -r); g.lineTo(-r * .45, r * .1); g.lineTo(-r * .02, r * .1); g.lineTo(-r * .2, r); g.lineTo(r * .45, -r * .15); g.lineTo(r * .02, -r * .15); g.closePath(); g.fill(); }
  else if (what === 'fish') { g.beginPath(); g.ellipse(-r * .1, 0, r * .7, r * .35, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(r * .5, 0); g.lineTo(r * .95, -r * .35); g.lineTo(r * .95, r * .35); g.fill(); }
  g.restore();
}

/* ---------- props hung over the street (vertex-coloured; lit by their own material at night) ---------- */

function coloured(geo, hex) { const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, c = new Float32Array(n * 3), col = C(hex); for (let i = 0; i < n; i++) col.toArray(c, i * 3); g.setAttribute('color', new BufferAttribute(c, 3)); g.deleteAttribute('uv'); return g; }
const at = (g, x, y, z) => { g.translate(x, y, z); return g; };
/** The street's hung things: make() and the distances its simpler copies take over (as city-dress.js DRESS_SHAPES). Each copy's colour is its own. */
export const STREET_SHAPES = {
  // a bulb on a string (white: each copy takes its own warm colour)
  bulb: [() => mergeGeometries([coloured(new SphereGeometry(.065, 6, 4), '#ffffff'), coloured(at(new CylinderGeometry(.025, .025, .06, 5), 0, .075, 0), '#3a3a3a')]), [45]],
  // a paper lantern: a round body with dark rings top and bottom, and a tassel
  lantern: [() => mergeGeometries([coloured(new SphereGeometry(.24, 10, 7).scale(1, .82, 1), '#ffffff'), coloured(at(new CylinderGeometry(.13, .13, .05, 10), 0, .2, 0), '#2a1a10'),
    coloured(at(new CylinderGeometry(.13, .13, .05, 10), 0, -.2, 0), '#2a1a10'), coloured(at(new CylinderGeometry(.015, .03, .22, 4), 0, -.34, 0), '#ffd24a')]), [55]],
  // a billboard's lamp on its arm, looking up at the board
  flood: [() => mergeGeometries([coloured(at(new BoxGeometry(.05, .05, .9), 0, 0, .45), '#2a2c2e'), coloured(at(new BoxGeometry(.32, .14, .2), 0, .02, .95), '#3a3c3e')]), [60]],
};

/* ---------- what hangs off a building ---------- */

// a wall of a building's first part: from a to b round it, its outward normal (nx, nz) and length (as city-dress.js side())
function side(p, s) {
  const ends = [[p.x1, p.z0, p.x0, p.z0], [p.x1, p.z1, p.x1, p.z0], [p.x0, p.z1, p.x1, p.z1], [p.x0, p.z0, p.x0, p.z1]][s], [nx, nz] = NORMAL[s];
  const [ax, az, bx, bz] = ends, L = Math.hypot(bx - ax, bz - az);
  return { ax, az, dx: (bx - ax) / L, dz: (bz - az) / L, nx, nz, L };
}
// a flat face w x h centred on (x, y, z) facing (nx, nz), its picture the right way round seen from in front
function face(q, x, y, z, nx, nz, w, h, uv, col = null) {
  const rx = nz * w / 2, rz = -nx * w / 2, y0 = y - h / 2, y1 = y + h / 2;
  q.q12(x - rx, y0, z - rz, x + rx, y0, z + rz, x + rx, y1, z + rz, x - rx, y1, z - rz, uv ? [uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]] : undefined, col);
}
// a thin board: its two faces (the same picture on both, or plain on the back) and its edges, standing at (x, y, z), its faces
// facing (nx, nz) and back, w x h, t thick: sq the picture's buffer, pq the plain one
function board(sq, pq, x, y, z, nx, nz, w, h, t, uv, back = uv, edge = C('#1c1e20')) {
  const ox = nx * t / 2, oz = nz * t / 2;
  face(sq, x + ox, y, z + oz, nx, nz, w, h, uv);
  if (back) face(sq, x - ox, y, z - oz, -nx, -nz, w, h, back); else face(pq, x - ox, y, z - oz, -nx, -nz, w, h, null, edge);
  const rx = nz, rz = -nx;   // its sides and top: a box's walls round it
  const x0 = Math.min(x - rx * w / 2 - ox, x + rx * w / 2 + ox), x1 = Math.max(x - rx * w / 2 - ox, x + rx * w / 2 + ox), z0 = Math.min(z - rz * w / 2 - oz, z + rz * w / 2 + oz), z1 = Math.max(z - rz * w / 2 - oz, z + rz * w / 2 + oz);
  pq.top(x0, z0, x1, z1, y + h / 2, 0, edge); pq.under(x0, z0, x1, z1, y - h / 2, edge);
  // (the two narrow ends)
  const ex = rx * w / 2, ez = rz * w / 2;
  for (const s of [-1, 1]) { const cx = x + ex * s, cz = z + ez * s; face(pq, cx, y, cz, rx * s, rz * s, t, h, null, edge); }
}
const box = (q, x0, y0, z0, x1, y1, z1, col) => q.slab(Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1), col, true);

/**
 * The signs a building hangs over the street, into its chunk's near-only buffers (D: 'streetsigns' the picture, 'plain',
 * 'metal'), and the light they throw at night into lit (lamp spots, as city.js buildBuilding's own). shops: its shopLayout()
 * fronts (the shops' middles, so a blade sign stands between two shops' fascias, not over a sign); base: where its storeys
 * start; F: its facade; style: the city's; busy: 0..1 by the machine.
 */
export function hangSigns(b, D, { base, F, fronts = null, style = 'downtown', busy = 1, lit = null, bits = null }) {
  const St = styleOf(style), R = rng(b.id * 5023 + 77), sq = D('streetsigns'), pq = D('plain'), mq = D('metal'), p0 = b.parts[0], top = b.parts.at(-1), dark = C('#1c1e20');
  const floors = Math.max(1, Math.round((p0.y1 - base) / F.floor));   // (the metal buffer takes no colours: its material is plain dark iron)
  const sides = b.streets?.length ? b.streets : [b.face];
  for (const s of sides) {
    const w = side(p0, s), P = (t, o) => [w.ax + w.dx * t + w.nx * o, w.az + w.dz * t + w.nz * o];
    if (b.shops && fronts) {
      const front = fronts.find(f => f.w.nx === w.nx && f.w.nz === w.nz);
      const shops = front?.shops || [];
      // blade signs: at a shop's edge, out from the wall over the pavement, the word down it, both faces the same
      for (let i = 0; i < shops.length; i++) {
        if (R() > St.blades * busy) continue;
        const sh = shops[i], t = Math.min(w.L - .6, Math.max(.6, sh.t0 + .45 + R() * .3)), k = R() * 16 | 0;
        if (b.fire && s === b.face && Math.abs(t - w.L / 2) < Math.min(4, w.L / 2 - 1) + .9) continue;   // (not through a fire escape's landings)
        const tall = 2.6 + R() * Math.min(5.5, floors * F.floor * .55), wd = .62 + R() * .3, gap = .25 + R() * .25;
        const y0 = base + .35, [cx, cz] = P(t, gap + wd / 2), yc = y0 + tall / 2;
        board(sq, pq, cx, yc, cz, w.dx, w.dz, wd, tall, .14, bladeUV(k), bladeUV(k), dark);
        // its two arms back to the wall
        for (const yy of [y0 + .3, y0 + tall - .3]) { const [ax, az] = P(t - .02, 0), [bx, bz] = P(t + .02, gap); box(mq, ax, yy - .03, az, bx, yy + .03, bz, null); }
        if (lit && (BLADES[k][3] || R() < .5)) { const [lx, lz] = P(t, gap + wd / 2); lit.push({ x: lx, y: y0 + .2, z: lz, tube: [lx, y0 + tall - .2, lz], col: bladeGlow(k), i: 0, k: .7, reach: 6, kind: 'neon' }); }
        // and another higher up the same front, now and then (a street packed with them)
        if (floors > 3 && R() < St.stack * busy) {
          const t2 = Math.min(w.L - .6, Math.max(.6, sh.t1 - .45 - R() * .3)), k2 = (k + 3 + (R() * 10 | 0)) % 16, tall2 = 3 + R() * 4, y2 = base + F.floor * (1.6 + R() * Math.max(0, floors - 4)), [c2x, c2z] = P(t2, gap + wd / 2);
          if (y2 + tall2 < p0.y1 - .5) {
            board(sq, pq, c2x, y2 + tall2 / 2, c2z, w.dx, w.dz, wd, tall2, .14, bladeUV(k2), bladeUV(k2), dark);
            for (const yy of [y2 + .3, y2 + tall2 - .3]) { const [ax, az] = P(t2 - .02, 0), [bx, bz] = P(t2 + .02, gap); box(mq, ax, yy - .03, az, bx, yy + .03, bz, null); }
            if (lit && BLADES[k2][3]) lit.push({ x: c2x, y: y2 + .2, z: c2z, tube: [c2x, y2 + tall2 - .2, c2z], col: bladeGlow(k2), i: 0, k: .6, reach: 6, kind: 'neon' });
          }
        }
      }
      // a board flat on the front over the shops (over the first floor's windows: the shop's own name, big)
      if (floors > 2 && R() < St.boards * busy) {
        const k = R() * 16 | 0, bw = Math.min(w.L - 1, 4.5 + R() * 3), bh = bw / 2 > F.floor * 1.2 ? F.floor * 1.2 : bw / 2, bwid = bh * 2, t = .5 + bwid / 2 + R() * Math.max(0, w.L - bwid - 1), y = base + F.floor * .5 + bh / 2 + .2;
        const [x, z] = P(t, .09), [ax, az] = P(t - bwid / 2 - .05, 0), [bx, bz] = P(t + bwid / 2 + .05, .12); face(sq, x, y, z, w.nx, w.nz, bwid, bh, boardUV(k));
        box(pq, ax, y - bh / 2 - .07, az, bx, y - bh / 2, bz, dark);   // (the ledge it stands on)
        if (lit) lit.push({ x, y, z, rect: { w: bwid, h: bh, normal: [w.nx, 0, w.nz] }, col: boardGlow(k), i: 0, k: .6, reach: 7, kind: 'sign' });
      }
      // box signs sticking out from the floors above, one or two a front
      // (low on the building, where a passer-by reads them: never high up a tower)
      for (let n = floors > 2 ? (R() < St.boxes * busy ? 1 + (R() < .4 ? 1 : 0) : 0) : 0; n-- > 0;) {
        const k = R() * 16 | 0, bw = 1.5 + R() * .6, bh = bw / 2, t = .8 + R() * (w.L - 1.6), y = base + F.floor * (1 + R() * Math.min(2.2, floors - 2)) + bh / 2, gap = .3;
        const [x, z] = P(t, gap + bw / 2); board(sq, pq, x, y, z, w.dx, w.dz, bw, bh, .22, boardUV(k), boardUV(k), dark);
        const [ax, az] = P(t - .03, 0), [bx, bz] = P(t + .03, gap); box(mq, ax, y + bh / 2 - .08, az, bx, y + bh / 2 - .02, bz, null);
        if (lit && R() < .5) lit.push({ x, y, z, rect: { w: bw, h: bh, normal: [w.dx, 0, w.dz] }, col: boardGlow(k), i: 0, k: .5, reach: 5, kind: 'sign' });
      }
    }
  }
  // a billboard on a flat roof, on iron legs, facing the street (its back plain, a lamp on an arm over each end)
  // (its own random numbers: signBits makes the same board's lamps before the shops are known)
  const R2 = rng(b.id * 6151 + 3);
  if (b.roof !== 'gable' && F.kind !== 'house' && b.floors >= 3 && R2() < St.roofs * busy) {
    const R = R2, s = sides[R() * sides.length | 0], w = side(top, s), bw = Math.min(12, Math.max(5, w.L * (.55 + R() * .25))), bh = bw / 2, t = w.L / 2 + (R() - .5) * Math.max(0, w.L - bw - 2), back = 1.2, y0 = top.y1 + 1.3 + R() * 1.5;
    const P = (tt, o) => [w.ax + w.dx * tt - w.nx * o, w.az + w.dz * tt - w.nz * o], k = R() * 16 | 0;
    const [x, z] = P(t, back); board(sq, pq, x, y0 + bh / 2, z, w.nx, w.nz, bw, bh, .2, boardUV(k), null, C('#3a3c3e'));
    // the legs and the cross bars behind it, and a walkway along its foot
    for (let i = 0; i <= 2; i++) { const tt = t - bw / 2 + .4 + i * (bw - .8) / 2; for (const o of [back + .15, back + 1.6]) { const [lx, lz] = P(tt, o); box(mq, lx - .07, top.y1, lz - .07, lx + .07, y0 + (o > back + 1 ? bh * .7 : bh), lz + .07, null); } const [ax, az] = P(tt, back + .15), [bx, bz] = P(tt, back + 1.6); box(mq, ax - .04, y0 + bh * .45, az - .04, bx + .04, y0 + bh * .45 + .08, bz + .04, null); }
    { const [ax, az] = P(t - bw / 2, back - .05), [bx, bz] = P(t + bw / 2, back - .9); box(mq, ax, y0 - .08, az, bx, y0, bz, null); }
    // (two lamps on arms out from its foot, looking back up at it: the arm runs out along the prop's +z)
    bits?.push(...[-1, 1].map(sg => { const [fx, fz] = P(t + sg * bw * .3, back - .12); return { kind: 'flood', x: fx, y: y0 - .1, z: fz, s: 1, rot: Math.atan2(w.nx, w.nz) }; }));
    if (lit) lit.push({ x, y: y0 + bh / 2, z, rect: { w: bw, h: bh, normal: [w.nx, 0, w.nz] }, col: boardGlow(k), i: 0, k: 1, reach: 16, kind: 'sign' });
  }
}

/**
 * The billboards' lamps (b.bits: { kind: 'flood' }), worked out when the city is made (bits go in before a chunk is built). Run
 * with the same random numbers as hangSigns, so the lamps are where the boards will be.
 */
const NOQ = { slab() {}, quad() {}, q12() {}, top() {}, under() {}, walls() {}, box() {} };
export function signBits(b, base, F, style, busy) { hangSigns(b, () => NOQ, { base, F, fronts: null, style, busy, lit: null, bits: b.bits }); }

/* ---------- over the street ---------- */

/**
 * What is strung across the streets (plain data, from the plan and the city's seed): cables, wall to wall, in bundles
 * ([x0, y0, z0, x1, y1, z1, sag] each, as city-dress.js wires()), and strings of bulbs and lanterns (cable: its wire, kind,
 * lights: [{ x, y, z, col }] along it, block: the block of the wall it starts from, light: a lamp spot along it).
 * buildingAt(x, z): the city's; hy(x, z): the ground's height; busy 0..1 by the machine.
 */
export function streetHangs(plan, seed, { style = 'downtown', buildingAt, hy = () => 0, busy = 1 }) {
  const St = styleOf(style), R = rng(seed * 8311 + 29), out = { cables: [], strings: [] }, P = plan, sw = P.blocks[0]?.sw ?? 3.2;
  if (!(St.cables + St.strings > 0)) return out;
  const LANTERN = ['#d8201a', '#e8401a', '#f0a020', '#d8201a', '#f4e0b0', '#c81848'], BULB = ['#fff0c8', '#ffe0a0', '#fff6e0', '#ffd890'];
  for (const e of P.edges) {
    const A = P.nodes[e.a], B = P.nodes[e.b]; if (e.dx < 0 || e.dz < 0) continue;   // (each road once)
    const alongX = e.axis === 'x', c = alongX ? A.z : A.x, a = alongX ? A.x + A.hx : A.z + A.hz, b = alongX ? B.x - B.hx : B.z - B.hz, half = e.width / 2;
    if (b - a < 14) continue;
    const at = (s, o) => alongX ? [s, c + o] : [c + o, s], wall = half + sw, narrow = e.lanes === 1;
    // a wall each side to hang from (a building's face there), else nothing across
    const walls = (s, d) => { const [x0, z0] = at(s, -wall - .3), [x1, z1] = at(s + d, wall + .3); const b0 = buildingAt(x0 + (alongX ? 0 : -.5), z0 + (alongX ? -.5 : 0)), b1 = buildingAt(x1 + (alongX ? 0 : .5), z1 + (alongX ? .5 : 0)); return b0 && b1 ? [x0, z0, x1, z1, b0] : null; };
    const g = (x, z) => hy(x, z) + .15;
    // cables: a bundle every so often, each its own height and sag, some across at a slant
    const cablesK = St.cables * busy * (narrow ? 1 : .45);
    if (cablesK > 0) for (let s = a + 4 + R() * 6; s < b - 4; s += (narrow ? 7 : 12) + R() * 10 / Math.max(.3, cablesK)) {
      if (R() > cablesK) continue;
      const d = (R() - .5) * 4, ends = walls(s, d); if (!ends) continue;
      const [x0, z0, x1, z1] = ends, n = 1 + (R() * 4 | 0), y = 5.2 + R() * 4;
      for (let j = 0; j < n; j++) { const dy = j * .14 + (R() - .5) * .1, o = (R() - .5) * .3; out.cables.push([x0 + (alongX ? o : 0), g(x0, z0) + y + dy, z0 + (alongX ? 0 : o), x1 + (alongX ? o : 0), g(x1, z1) + y + dy + (R() - .5) * .6, z1 + (alongX ? 0 : o), .3 + R() * .5]); }
    }
    // strings of bulbs and lanterns across a narrow street, close together down it (a market street gets them on every road)
    const stringsK = St.strings * busy * (narrow ? 1 : (P.markets || []).some(m => m.edges.includes(e.id)) ? 1 : .15);
    if (stringsK > 0) for (let s = a + 3 + R() * 4; s < b - 3; s += 5.5 + R() * 5 / Math.max(.3, stringsK)) {
      if (R() > stringsK) continue;
      const d = (R() - .5) * 2.5, ends = walls(s, d); if (!ends) continue;
      const [x0, z0, x1, z1, b0] = ends, y = 4.6 + R() * 1.6, ya = g(x0, z0) + y, yb = g(x1, z1) + y + (R() - .5) * .4, sag = .45 + R() * .35;
      const lanterns = R() < .45, L = Math.hypot(x1 - x0, z1 - z0), step = lanterns ? 1.1 + R() * .5 : .5 + R() * .2, n = Math.max(2, Math.floor(L / step)), lights = [];
      const pal = lanterns ? LANTERN : BULB, one = R() < .5 ? pal[R() * pal.length | 0] : null;
      for (let i = 1; i < n; i++) { const u = i / n, x = x0 + (x1 - x0) * u, z = z0 + (z1 - z0) * u, yy = ya + (yb - ya) * u - sag * 4 * u * (1 - u); lights.push({ x, y: yy - (lanterns ? .36 : .1), z, col: one || pal[(i + (R() * 2 | 0)) % pal.length] }); }
      const mid = lights[lights.length >> 1];
      out.strings.push({ cable: [x0, ya, z0, x1, yb, z1, sag], kind: lanterns ? 'lantern' : 'bulb', lights, block: b0.block,
        light: { x: x0 + (x1 - x0) * .15, y: mid.y - .1, z: z0 + (z1 - z0) * .15, tube: [x0 + (x1 - x0) * .85, mid.y - .1, z0 + (z1 - z0) * .85], col: lanterns ? '#ff8a40' : '#ffd890', i: 0, k: lanterns ? .5 : .45, reach: 5, kind: 'bulbs' } });
    }
  }
  return out;
}
