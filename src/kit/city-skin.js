// gs.city close up: the skin of a facade. The facade picture (city.js facadeTex) says where the windows are and which are lit,
// 8 x 8 bays to a picture at 6 cm a pixel; from the pavement a wall drawn from it is a flat colour with dark windows. This is
// what the wall is made of, at about a centimetre a pixel, one picture for every bay of a wall (4 x 4 bays, repeated):
//   brick   courses of real bricks (whole numbers of courses a storey and bricks a bay, so it runs on from bay to bay),
//           each its own shade, recessed mortar, a soldier course over each window and a stone sill under it
//   stone   ashlar courses of blocks of different lengths, sunk joints, a moulded band at each floor, raised surrounds
//   plaster render: mottled, stippled, patched and cracked from the window corners; a band at each floor, raised surrounds
//   concrete precast panels: joints, tie holes, board marks, each panel its own tone, rust run from a few ties
//   curtain mullion caps and spandrel panels; house: lapped boards; deco: smooth render, raised eyebrows and grooves
// and over all of them the weather: dirt run down from the ends of every sill, soot under what sticks out, a mottle.
// A colour, height (turned into a normal map) and roughness picture (gs.hd surface()), on the facade material in place
// of the painted picture's colour and roughness: three's own maps, the same on WebGPU and WebGL, one more texture read.
// Not on low phones (they keep the painted picture). From the facade's name, with numbers of its own.
// Kit use only: city.js calls facadeSkin().
import { Color } from 'three';
import { rng } from './math.js';
import { surface } from './hd3d.js';
import { phoneClass } from './speed.js';

const SKINS = new Map();
// how worn each kind of wall is, 0..1
const WEAR = { brick: .65, stone: .8, plaster: .75, concrete: .9, curtain: .25, house: .4, deco: .35, shed: .9 };

/**
 * The skin of facade `name` (F: its FACADES entry; win: its window in a bay, [x0, y0, x1, y1] up from the bay's foot;
 * cells: the facade picture's bays across and up). Returns { set (a surface set: map, normal, rough), cells (bays it
 * holds across and up), size } or null where there is none (low phones).
 */
export function facadeSkin(name, F, win, cells = 8) {
  if (SKINS.has(name)) return SKINS.get(name);
  if (phoneClass() === 'low') { SKINS.set(name, null); return null; }
  // (a house's and a shed's windows skip bays by a pattern of 8: their skin holds all 8 x 8, at half the detail)
  const n = F.kind === 'house' || F.kind === 'shed' ? cells : 4, size = 1024;
  const set = surface(size, g => paintFacade(g, name, F, win, n, size), { strength: 3.2, pixelsOnly: true });
  const out = { set, cells: n, size };
  SKINS.set(name, out);
  return out;
}

const col = c => '#' + c.getHexString();
const tone = (hex, k, warm = 0) => { const c = new Color(hex); c.r *= k * (1 + warm); c.g *= k; c.b *= k * (1 - warm); return col(c); };
const greys = [];
const grey = v => {
  const b = Math.max(0, Math.min(255, Math.round(v * 255)));
  return greys[b] ??= '#' + b.toString(16).padStart(2, '0').repeat(3);
};

export function paintFacade(g, name, F, win, n, S) {
  const c = S / n, R = rng(name.length * 7919 + name.charCodeAt(0) * 31 + 5);
  const W = F.win, H = F.floor, kind = F.bricks && F.kind !== 'shed' ? 'brick' : F.kind === 'shed' ? 'shed' : F.kind === 'curtain' ? 'curtain' : F.kind === 'house' ? 'house' : F.deco ? 'deco' : name === 'stone' ? 'stone' : name === 'concrete' ? 'concrete' : 'plaster';
  const wear = WEAR[kind] ?? .6, wallCol = F.kind === 'curtain' ? F.trim : F.wall;
  const all = [g.col, g.h, g.r];
  // per-course numbers shared by every bay (bricks and blocks that cross a bay's edge are one brick: the same on both sides)
  const rowR = (r, k = 0) => { const q = rng(r * 131 + k * 17 + 3); return q(); };
  for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
    const x0 = cx * c, top = (n - 1 - cy) * c;
    // each bay drawn in metres, y up from its foot, clipped to the bay
    for (const x of all) { x.setTransform(c / W, 0, 0, -c / H, x0, top + c); x.save(); x.beginPath(); x.rect(0, 0, W, H); x.clip(); }
    // (a house's and a shed's bays without a window: as the facade picture and the rooms skip them)
    const none = (F.kind === 'house' && (cx * 7 + cy * 3) % 5 > 2) || (F.kind === 'shed' && (cx + cy) % 3 === 1);
    const w = none ? null : { x0: win[0] * W, y0: win[1] * H, x1: win[2] * W, y1: win[3] * H };
    bay(g, { kind, F, W, H, w, R, rowR, wear, wallCol, cx, cy, pixel: Math.max(W, H) / c });
    for (const x of all) { x.restore(); x.setTransform(1, 0, 0, 1, 0, 0); }
  }
}

// a rect in all three layers: colour, height (0..1, .5 the wall's face), roughness (0..1)
const box = (g, x, y, w, h, colour, ht, ro) => {
  if (colour != null) { g.col.fillStyle = colour; g.col.fillRect(x, y, w, h); }
  if (ht != null) { g.h.fillStyle = grey(ht); g.h.fillRect(x, y, w, h); }
  if (ro != null) { g.r.fillStyle = grey(ro); g.r.fillRect(x, y, w, h); }
};
// a soft spot of colour (a = its strength) for mottles and stains
const blob = (x, px, py, r, rgb, a) => { const gr = x.createRadialGradient(px, py, 0, px, py, r); gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`); x.fillStyle = gr; x.fillRect(px - r, py - r, r * 2, r * 2); };
// a run of dirt down the wall from (px, py): len metres, wide, strength a
const run = (x, px, py, len, wide, a, rgb = '38,32,26') => { const gr = x.createLinearGradient(0, py, 0, py - len); gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(.25, `rgba(${rgb},${a * .7})`); gr.addColorStop(1, `rgba(${rgb},0)`); x.fillStyle = gr; x.fillRect(px - wide / 2, py - len, wide, len); };
// a course of pieces (lengths that add up to the bay's width), shifted along by `shift` and wrapped round the bay's edge
function course(W, lens, shift, fn) {
  let a = 0;
  lens.forEach((L, i) => { const s = ((a + shift) % W + W) % W, cross = s + L > W; fn(s, L, i, cross); if (cross) fn(s - W, L, i, true); a += L; });
}
const fitLens = (W, R, lo, hi) => { const out = []; let t = 0; while (t < W - lo * .5) { const L = lo + R() * (hi - lo); out.push(L); t += L; } const k = W / t; return out.map(L => L * k); };

function bay(g, o) {
  const { kind, F, W, H, w, R, rowR, wear, wallCol, pixel } = o, X = g.col;
  // The window overwrites all three wall layers. Leave a full pixel round its edges for antialiasing.
  const behind = (x, y, dx, dy = dx) => w && x > w.x0 + pixel && y > w.y0 + pixel && x + dx < w.x1 - pixel && y + dy < w.y1 - pixel;
  // 1. the wall itself
  if (kind === 'brick' || kind === 'shed') {
    const ch = H / Math.round(H / .075), nb = Math.max(1, Math.round(W / .225)), bw = W / nb, j = .011, mortar = F.mortar || '#b5aa98';
    box(g, 0, 0, W, H, tone(mortar, .92 + R() * .08), .38, .97);
    const base = new Color(wallCol), c2 = new Color(), charred = new Color('#3a2a26'), lengths = Array(nb).fill(bw);
    for (let r = 0, y = 0; y < H - 1e-4; r++, y += ch) {
      const shift = (r % 2) * bw / 2;
      course(W, lengths, shift, (s, L, i, cross) => {
        const t = cross ? rowR(r, 1) : R(), dark = (cross ? rowR(r, 2) : R()) < .09, burnt = (cross ? rowR(r, 3) : R()) < .05;
        const chipped = R() < .25;
        if (behind(s, y, L, ch)) {
          if (chipped) { R(); R(); R(); }   // still consume the chip's position and size for the same seeded wall
          return;
        }
        c2.copy(base).multiplyScalar((dark ? .66 : .82) + t * .32); if (burnt) c2.lerp(charred, .45); c2.offsetHSL((t - .5) * .02, (t - .5) * .08, 0);
        box(g, s + j / 2, y + j / 2, L - j, ch - j, col(c2), .54 + t * .08, .84 + t * .08);
        // a chip or two off the face, and the face's own grain
        if (chipped) box(g, s + j + R() * (L - .05), y + j + R() * (ch - .03), .015 + R() * .02, .01, tone(col(c2), .8), .46, null);
      });
    }
    // efflorescence: pale salt on a few patches low down
    for (let i = 0; i < 2; i++) blob(X, R() * W, R() * H * .4, .2 + R() * .3, '235,230,220', .08 * wear);
  } else if (kind === 'stone') {
    const courses = Math.max(3, Math.round(H / .46)), ch = H / courses, j = .009, base = new Color(wallCol);
    box(g, 0, 0, W, H, tone(wallCol, .72), .4, .95);
    for (let r = 0; r < courses; r++) {
      const y = r * ch, Rr = rng(r * 97 + 11), lens = fitLens(W, Rr, .55, 1.25);
      course(W, lens, Rr() * W, (s, L, i, cross) => {
        const t = cross ? rowR(r, i + 5) : R(), c2 = base.clone().multiplyScalar(.8 + t * .28); c2.offsetHSL((t - .5) * .015, (t - .5) * .06, 0);
        box(g, s + j / 2, y + j / 2, L - j, ch - j, col(c2), .55 + t * .05, .82 + t * .1);
        // tooled face: a few faint pits and the edge a little worn
        g.h.fillStyle = grey(.5); g.h.fillRect(s + j / 2, y + j / 2, L - j, .006);
      });
    }
    // a moulded band at each floor: a projecting course with a shadow line under it
    box(g, 0, 0, W, .2, tone(wallCol, 1.03), .78, .82); box(g, 0, .2, W, .03, tone(wallCol, .93), .62, null); box(g, 0, 0, W, .012, tone(wallCol, .6), .3, null);
  } else if (kind === 'plaster' || kind === 'deco') {
    box(g, 0, 0, W, H, wallCol, .5, kind === 'deco' ? .7 : .9);
    // the render's stipple: tiny lumps and pits
    for (let i = 0; i < (kind === 'deco' ? 500 : 1400); i++) {
      const px = R() * W, py = R() * H, r = .002 + R() * .006, k = .5 + (R() - .45) * .18;
      if (behind(px, py, r)) continue;
      g.h.fillStyle = grey(k); g.h.fillRect(px, py, r, r);
    }
    // patches made good over the years: a slightly different render, its edge a faint ridge
    for (let i = 0; i < (kind === 'deco' ? 1 : 2); i++) if (R() < .6) {
      const pw = .3 + R() * .8, ph = .25 + R() * .6, px = R() * (W - pw), py = R() * (H - ph), k = .95 + R() * .1;
      g.col.fillStyle = tone(wallCol, k); g.col.globalAlpha = .7; g.col.fillRect(px, py, pw, ph); g.col.globalAlpha = 1;
      g.h.strokeStyle = grey(.56); g.h.lineWidth = .008; g.h.strokeRect(px, py, pw, ph);
    }
    if (kind === 'plaster') box(g, 0, 0, W, .16, F.trim, .74, .8), box(g, 0, 0, W, .012, tone(F.trim, .6), .32, null);   // a band at each floor
    else for (let k = 0; k < 3; k++) box(g, 0, H - .14 - k * .085, W, .018, tone(wallCol, .82), .36, null);              // deco's speed lines, grooved
  } else if (kind === 'concrete') {
    box(g, 0, 0, W, H, wallCol, .5, .9);
    // board marks: faint horizontal bands from the shuttering, a tone each
    for (let y = 0; y < H; y += .15) { g.col.fillStyle = tone(wallCol, .94 + R() * .1); g.col.globalAlpha = .45; g.col.fillRect(0, y, W, .15); g.h.fillStyle = grey(.49 + R() * .03); g.h.fillRect(0, y, W, .15); }
    g.col.globalAlpha = 1;
    // pits (blowholes) in the face
    const pit = tone(wallCol, .7);
    for (let i = 0; i < 260; i++) { const px = R() * W, py = R() * H, r = .003 + R() * .007; if (!behind(px, py, r)) box(g, px, py, r, r, pit, .36, null); }
    // panel joints at the bay's edges and its foot, and tie holes in a grid
    box(g, 0, 0, W, .025, tone(wallCol, .45), .2, 1); box(g, 0, 0, .02, H, tone(wallCol, .45), .2, 1);
    for (let ty = .35; ty < H - .1; ty += .9) for (let tx = .3; tx < W - .1; tx += .6) {
      if (w && tx > w.x0 - .05 && tx < w.x1 + .05 && ty > w.y0 - .2 && ty < w.y1 + .1) continue;
      g.col.fillStyle = tone(wallCol, .55); g.col.beginPath(); g.col.arc(tx, ty, .016, 0, 7); g.col.fill();
      g.h.fillStyle = grey(.3); g.h.beginPath(); g.h.arc(tx, ty, .016, 0, 7); g.h.fill();
      if (R() < .12) run(X, tx, ty - .02, .3 + R() * .7, .03, .22 * wear, '120,64,30');   // a rust run from a tie
    }
  } else if (kind === 'curtain') {
    box(g, 0, 0, W, H, tone(F.trim, .85), .5, .45);
  } else if (kind === 'house') {
    box(g, 0, 0, W, H, wallCol, .5, .8);
    // lapped boards: each one's foot stands out over the next, so it shades down its length
    for (let y = 0; y < H; y += .18) {
      const gr = g.h.createLinearGradient(0, y, 0, y + .18); gr.addColorStop(0, grey(.62)); gr.addColorStop(.92, grey(.42)); gr.addColorStop(1, grey(.4)); g.h.fillStyle = gr; g.h.fillRect(0, y, W, .18);
      box(g, 0, y, W, .012, tone(wallCol, .7), null, null); g.col.fillStyle = tone(wallCol, .96 + R() * .06); g.col.globalAlpha = .5; g.col.fillRect(0, y + .012, W, .168); g.col.globalAlpha = 1;
    }
  }
  // 2. the window: its glass as the far picture shows it (rooms take over close up), a surround, a lintel and a sill
  if (w) {
    const ww = w.x1 - w.x0, wh = w.y1 - w.y0;
    if (kind === 'curtain') {
      // mullion caps up the bay's edges, a transom cap at the window's foot and head, the spandrel panel under it
      box(g, 0, 0, W, w.y0, tone(F.trim, .7), .5, .4);
      for (const x of [0, W - .07]) box(g, x, 0, .07, H, tone(F.trim, 1.12), .74, .3);
      box(g, 0, w.y0 - .05, W, .05, tone(F.trim, 1.1), .7, .3); box(g, 0, w.y1, W, .04, tone(F.trim, 1.1), .7, .3);
    }
    const gr = g.col.createLinearGradient(0, w.y1, 0, w.y0); gr.addColorStop(0, tone(F.glass, 1.9)); gr.addColorStop(1, F.glass);
    g.col.fillStyle = gr; g.col.fillRect(w.x0, w.y0, ww, wh); box(g, w.x0, w.y0, ww, wh, null, .5, .08);
    if (kind === 'brick' || kind === 'shed') {
      // a soldier course over the window (bricks stood on end), and a stone sill
      const sw = .075, n = Math.round((ww + .2) / sw), k = (ww + .2) / n;
      for (let i = 0; i < n; i++) { const t = R(); box(g, w.x0 - .1 + i * k + .005, w.y1 + .005, k - .01, .215, tone(wallCol, .74 + t * .25), .56, .86); }
      sill(g, w, F, .065, .06, R);
    } else if (kind === 'stone' || kind === 'plaster') {
      // a raised surround (architrave) round the window and a sill under it; stone gets a keystone
      const b = kind === 'stone' ? .13 : .11, tc = kind === 'stone' ? tone(wallCol, 1.06) : F.trim;
      box(g, w.x0 - b, w.y0, b, wh + b, tc, .7, .8); box(g, w.x1, w.y0, b, wh + b, tc, .7, .8); box(g, w.x0 - b, w.y1, ww + 2 * b, b, tc, .7, .8);
      box(g, w.x0 - b, w.y0, .012, wh + b, null, .58, null); box(g, w.x0 - b, w.y1 + b - .012, ww + 2 * b, .012, null, .78, null);   // (a moulding's edge)
      if (kind === 'stone') box(g, w.x0 + ww / 2 - .11, w.y1 - .02, .22, b + .07, tone(wallCol, 1.1), .78, .78);
      sill(g, w, F, .08, b + .04, R);
    } else if (kind === 'concrete') {
      sill(g, w, { ...F, trim: tone(F.wall, 1.05) }, .06, .05, R);
    } else if (kind === 'house') {
      const b = .09; box(g, w.x0 - b, w.y0 - b, ww + 2 * b, wh + 2 * b, F.trim, .64, .6); g.col.fillStyle = (() => { const q = g.col.createLinearGradient(0, w.y1, 0, w.y0); q.addColorStop(0, tone(F.glass, 1.9)); q.addColorStop(1, F.glass); return q; })(); g.col.fillRect(w.x0, w.y0, ww, wh); box(g, w.x0, w.y0, ww, wh, null, .5, .08);
      sill(g, w, F, .05, b, R);
    } else if (kind === 'deco') {
      box(g, w.x0 - .16, w.y1 + .08, ww + .32, .07, '#ffffff', .9, .6); box(g, w.x0 - .16, w.y1 + .05, ww + .32, .03, null, .3, null);   // the eyebrow sunshade
      g.col.fillStyle = 'rgba(70,60,60,.28)'; g.col.fillRect(w.x0 - .12, w.y1 - .04, ww + .24, .1);
    }
  }
  // 3. the weather
  // grain: specks a little darker or paler over everything (no surface is one flat colour close up)
  if (kind !== 'curtain') {
    // Up to 115,200 specks per facade. Use two colours and the same 8-bit alpha as CSS instead of
    // parsing a different rgba() string for every speck. Let CSS handle rounding near half a byte.
    for (let i = 0; i < 1800; i++) {
      const r = .003 + R() * .008, dark = R() < .55, a = dark ? .05 + R() * .08 : .04 + R() * .06;
      const alpha = a * 255, byte = Math.round(alpha);
      if (Math.abs(alpha - byte) > .495) {
        X.globalAlpha = 1;
        X.fillStyle = dark ? 'rgba(30,26,22,' + a + ')' : 'rgba(255,250,240,' + a + ')';
      } else {
        X.fillStyle = dark ? '#1e1a16' : '#fffaf0'; X.globalAlpha = byte / 255;
      }
      X.fillRect(R() * W, R() * H, r, r);
    }
    X.globalAlpha = 1;
  }
  if (wear > 0) {
    // a mottle: big soft patches a little darker or paler
    for (let i = 0; i < 6; i++) blob(X, R() * W, R() * H, .4 + R() * .9, R() < .6 ? '40,36,30' : '250,246,236', (.03 + R() * .04) * wear);
    // a dirtier foot to each storey's wall under the band (where rain splashes off it)
    if (kind !== 'curtain') { const q = X.createLinearGradient(0, 0, 0, .7); q.addColorStop(0, `rgba(40,36,30,${.1 * wear})`); q.addColorStop(1, 'rgba(40,36,30,0)'); X.fillStyle = q; X.fillRect(0, 0, W, .7); }
    if (w && kind !== 'curtain') {
      // dirt washed off the sill runs down the wall, mostly from its two ends; a few cracks from the window's lower corners
      const ends = [w.x0 - .03, w.x1 + .03];
      for (const ex of ends) for (let i = 0; i < 5; i++) run(X, ex + (R() - .5) * .12, w.y0 - .07, .3 + R() * 1.2 * wear, .02 + R() * .05, (.06 + R() * .1) * wear);
      for (let i = 0; i < 8; i++) run(X, w.x0 + R() * (w.x1 - w.x0), w.y0 - .07, .15 + R() * .6 * wear, .02 + R() * .04, (.03 + R() * .06) * wear);
      // soot under the lintel or surround (the window's head keeps the rain off below it, the dirt sits there)
      run(X, (w.x0 + w.x1) / 2, w.y1, -.12, w.x1 - w.x0 + .2, .05 * wear);
      if ((kind === 'plaster' || kind === 'deco') && R() < .7 * wear) for (const [ex, dir] of [[w.x0 - .11, -1], [w.x1 + .11, 1]]) if (R() < .6) crack(g, ex, w.y0 - .08, dir, R);
    } else if (kind === 'curtain') {
      for (const ex of [.035, W - .035]) run(X, ex, H, .5 + R() * .8, .05, .05 * wear);
    }
  }
}

// a sill under the window: proud of the wall, lit on top and its shadow under it; the stone's own colour
function sill(g, w, F, h, over, R) {
  const sc = tone(F.trim, 1.02 + R() * .04);
  box(g, w.x0 - over, w.y0 - h, w.x1 - w.x0 + 2 * over, h, sc, .86, .78);
  box(g, w.x0 - over, w.y0 - .012, w.x1 - w.x0 + 2 * over, .012, tone(sc, 1.12), .92, null);   // its top, lit
  box(g, w.x0 - over, w.y0 - h - .014, w.x1 - w.x0 + 2 * over, .014, 'rgba(20,18,16,.5)', .3, null);   // its shadow
}
// a hairline crack from (x, y), wandering down and outwards
function crack(g, x, y, dir, R) {
  g.col.strokeStyle = 'rgba(40,34,28,.55)'; g.col.lineWidth = .004; g.h.strokeStyle = grey(.36); g.h.lineWidth = .005;
  for (const c of [g.col, g.h]) c.beginPath();
  let px = x, py = y; g.col.moveTo(px, py); g.h.moveTo(px, py);
  const n = 6 + (R() * 6 | 0);
  for (let i = 0; i < n; i++) { px += dir * (.01 + R() * .05); py -= .02 + R() * .06; g.col.lineTo(px, py); g.h.lineTo(px, py); }
  for (const c of [g.col, g.h]) c.stroke();
}
