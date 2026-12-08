// gs.models material recipes: each one says, at a point p of a tile P units across, what the surface
// is: col (colour, sRGB 0..1), rough, metal (0..1) and h (height, 0..1: raised parts high). They are
// written only with O (ops.js), so the same recipe paints the textures on the CPU and runs on the
// graphics chip. k holds the maker's options, colours already turned into O.rgb.
// Kit use only.

// defaults: P is the tile's size in noise units, look the colours a maker can change; v, when a recipe is painted
// differently, one more than before (the saved pictures of the old one are then not used: materials.js)
// (metal: true on the recipes with any metal in them: the others get no metal picture, materials.js)
// The look's colours as the recipe reads them (O.rgb of each), and its plain numbers (a recipe's `nums`: wear...) as they are.
export function lookK(R, look, O) {
  const K = {}; for (const k in look) K[k] = R.nums && k in R.nums ? +look[k] : O.rgb(look[k]);
  return K;
}
// a whole-number period's min of four (seams and edges)
const min4 = (O, a, b, c, d) => O.min(O.min(a, b), O.min(c, d));

// Paint worn by use and weather, shared by the painted recipes (as a big game's painted metal is): flakes knocked off to what
// is under the paint (chip, 0 paint .. 1 bare), small and large, ragged at their edges and gathered in patches so most of a panel
// is clean; long scrapes; a thin brown halo round old damage (stain); and rust that has run down the surface below the damage
// (run: the recipe's y grows downwards). amt 0..1 is a plain number (how worn). p: a point of a tile 4 across.
function paintDmg(O, p, amt, s = 40) {
  if (!(amt > 0)) { const none = O.num(0); return { chip: none, stain: none, run: none }; }   // wear 0: new, no chips at all
  const zone = O.smooth(.5, .8, O.fbm(p, 4, 3, s));
  const dn = O.mul(O.add(.03, O.mul(zone, .32)), .35 + amt);
  const edge = O.sub(O.fbm(O.scale(p, 16), 64, 2, s + 1), .5);
  const c1 = O.cells(O.scale(p, 3), 12, s + 2, .9), c2 = O.cells(O.scale(p, 9), 36, s + 3, .9);
  const f1 = O.mul(O.step(c1.id, dn), O.sub(1, O.smooth(.14, .32, O.add(c1.d, O.mul(edge, .35)))));
  const f2 = O.mul(O.step(c2.id, O.mul(dn, 1.4)), O.sub(1, O.smooth(.1, .26, O.add(c2.d, O.mul(edge, .3)))));
  const th = .86 - .1 * amt, worn = O.add(O.fbm(O.scale(p, 2), 8, 4, s + 4), O.mul(edge, .12)), patch = O.smooth(th, th + .03, worn);
  const scr = O.mul(O.sub(1, O.smooth(.004, .02, O.abs(O.sub(O.noise(O.scale(p, 1, 6), 4, s + 5), .5)))), O.smooth(.6, .7, O.fbm(O.scale(p, 2), 8, 2, s + 6)));
  const chip = O.clamp(O.max(O.max(f1, f2), O.max(patch, O.mul(scr, .35 + .5 * amt))));
  const halo = O.mul(O.step(c1.id, dn), O.sub(1, O.smooth(.3, .52, O.add(c1.d, O.mul(edge, .3)))));
  const stain = O.clamp(O.sub(O.max(halo, O.smooth(th - .05, th, worn)), chip));
  // the run: damage above this point (a few steps up, fainter the further), along streaks
  let run = O.num(0);
  for (let i = 1; i <= 4; i++) {
    const q = O.shift(p, 0, -.09 * i), up = O.smooth(th - .03, th + .02, O.fbm(O.scale(q, 2), 8, 4, s + 4));
    run = O.max(run, O.mul(up, 1 - i / 5.5));
  }
  run = O.mul(O.mul(run, O.smooth(.42, .68, O.fbm(O.scale(p, 16, 1), 4, 3, s + 7))), O.sub(1, chip));
  return { chip, stain, run: O.mul(run, .4 + .6 * amt) };
}

// Wood's grain at p (a tile 4 across) for a ring number the caller sets (it grows by one a growth ring, across the grain):
// light wood that darkens through a ring to the hard latewood and starts again sharply; long pores in short dashes and
// fine fibres along the grain (along: 'x' or 'y'); broad slow bands of colour. t: how light (0 dark .. 1 the light
// colour); late: the latewood; pore.
function grain(O, p, ring, along, s = 0) {
  const X = along === 'x', r = O.fract(ring), late = O.mul(O.smooth(.7, .93, r), O.sub(1, O.smooth(.96, 1, r)));
  const pore = O.smooth(.6, .78, O.fbm(X ? O.scale(p, 1, 16) : O.scale(p, 16, 1), 4, 2, s + 5));
  const fib = O.fbm(X ? O.scale(p, 2, 32) : O.scale(p, 32, 2), 8, 2, s + 6), band = O.fbm(O.scale(p, .5, .25), 1, 3, s + 7);
  const t = O.clamp(O.add(O.sub(O.add(.74, O.mul(O.sub(band, .5), .5)), O.add(O.mul(late, .42), O.mul(pore, .26))), O.mul(O.sub(fib, .5), .24)));
  return { t, late, pore, band };
}
// planks' long floorboards (long: 1): eight rows a tile, a board the tile's length with its end at a different place each
// row; each board cut from its own log at its own depth, so the rings run along it and close into arches where the cut
// nears the heart (the depth d wanders slowly along the board)
function floorboards(O, p, k) {
  const yy = O.mul(O.y(p), 2), row = O.mod(O.floor(yy), 8), gy = O.fract(yy), sh = O.rand(row, 1, 17), tone = O.rand(row, 2, 19);
  const u = O.add(O.x(p), O.mul(O.rand(row, 0, 13), 4)), gx = O.fract(O.div(u, 4)), q = O.xy(u, O.y(p));
  const across = O.mul(O.sub(gy, O.add(.2, O.mul(O.rand(row, 3, 23), .6))), 2.2), d = O.add(.2, O.mul(O.fbm(O.scale(q, .5, 0), 2, 3, 21), 1.8));
  const ring = O.add(O.add(O.mul(O.sqrt(O.add(O.mul(across, across), O.mul(d, d))), 2.6), O.mul(sh, 6)), O.mul(O.fbm(O.scale(q, 1, 4), 4, 3, 22), .35));
  const g = grain(O, q, ring, 'x', 20);
  const edge = O.min(O.min(O.smooth(0, .03, gy), O.smooth(1, .97, gy)), O.min(O.smooth(0, .004, gx), O.smooth(1, .996, gx)));
  const t = O.clamp(O.add(O.mul(g.t, .85), O.mul(O.sub(tone, .5), .4)));
  const wood = O.mulc(O.mixc(k.dark, k.colour, t), O.add(.9, O.mul(sh, .2)));
  return { col: O.mixc(k.gap, wood, edge), rough: O.mix(.85, O.add(.3, O.add(O.mul(g.pore, .14), O.mul(O.sub(1, tone), .06))), edge), metal: 0, h: O.mul(edge, O.sub(.85, O.mul(g.pore, .12))) };
}

export const RECIPES = {
  wood: {
    v: 2, P: 4, look: { colour: '#9a6b3f', dark: '#5e3b1e' },
    f(O, p, k) {
      // (every scaled noise keeps a period that divides the tile on both axes, so it still tiles)
      const g = grain(O, p, O.add(O.add(O.mul(O.x(p), 5), O.mul(O.fbm(O.scale(p, 1, .5), 2, 3, 1), 2.2)), O.mul(O.fbm(O.scale(p, 1, 0), 4, 3, 2), 2.8)), 'y', 1);
      return { col: O.mixc(k.dark, k.colour, g.t), rough: O.add(.5, O.add(O.mul(g.pore, .16), O.mul(g.late, .06))), metal: 0, h: O.sub(.6, O.add(O.mul(g.pore, .12), O.mul(g.late, .05))) };   // (planed flat: only the pores sink)
    },
  },
  // planks: short boards (doors, crates, walls); long: 1 is a floor of long boards, eight to a tile, each its own tone, the
  // ends staggered, with a varnish (a tile 4 boards long: give the floor a repeat that makes a board 10 to 20 cm wide);
  // logs: 1 a log wall (a log cabin): each row a round log, lit in its middle and dark where it turns away, the gap colour
  // the chinking between them, and no joints along a row
  planks: {
    P: 4, look: { colour: '#a87a4c', dark: '#5a3a1f', gap: '#2a1a0e', long: 0, logs: 0 }, nums: { long: 1, logs: 1 },
    f(O, p, k) {
      if (k.long > 0) return floorboards(O, p, k);
      if (k.logs > 0) {
        const row = O.mod(O.floor(O.y(p)), 4), gy = O.fract(O.y(p)), u = O.add(O.x(p), O.mul(O.rand(row, 0, 3), 4));
        const tone = O.rand(row, 0, 5), w = O.fbm(O.scale(O.xy(u, O.y(p)), 2, 8), 8, 3, 1);
        const r = O.sqrt(O.mul(O.mul(gy, O.sub(1, gy)), 4)), log = O.mul(O.smooth(.04, .11, gy), O.smooth(.96, .89, gy));
        const wood = O.mulc(O.mixc(k.dark, k.colour, O.clamp(O.add(O.mul(w, .75), O.mul(tone, .4)))), O.add(.5, O.mul(r, .5)));
        return { col: O.mixc(k.gap, wood, log), rough: O.mix(.95, .7, log), metal: 0, h: O.mul(log, O.add(O.mul(r, .8), O.mul(w, .2))) };
      }
      const row = O.mod(O.floor(O.y(p)), 4), off = O.rand(row, 0, 3), u = O.add(O.x(p), O.mul(off, 4)), plank = O.mod(O.floor(O.div(u, 2)), 2);
      const tone = O.rand(plank, row, 5), w = O.fbm(O.scale(O.xy(u, O.y(p)), 2, 8), 8, 3, 1);
      const gy = O.fract(O.y(p)), gx = O.fract(O.div(u, 2)), edge = O.min(O.smooth(0, .05, gy), O.min(O.smooth(1, .95, gy), O.min(O.smooth(0, .02, gx), O.smooth(1, .98, gx))));
      const wood = O.mixc(k.dark, k.colour, O.clamp(O.add(O.mul(w, .8), O.mul(tone, .5))));
      return { col: O.mixc(k.gap, wood, edge), rough: O.mix(.9, O.mix(.7, .5, tone), edge), metal: 0, h: O.mul(edge, O.add(.7, O.mul(w, .3))) };
    },
  },
  bark: {
    P: 4, look: { colour: '#5b4630', dark: '#2b2016' },
    f(O, p, k) {
      const c = O.cells(O.scale(p, 2, 1), 4, 4, .8), n = O.fbm(O.scale(p, 4, 1), 4, 4, 2);
      const ridge = O.smooth(0, .25, c.e), t = O.clamp(O.add(O.mul(ridge, .7), O.mul(n, .5)));
      return { col: O.mixc(k.dark, k.colour, t), rough: .9, metal: 0, h: t };
    },
  },
  // a palm's trunk: rings where old leaves fell, a little wavy, fibres running up between them
  palm: {
    P: 4, look: { colour: '#8c7c64', dark: '#4e4234', scar: '#362c22' },
    f(O, p, k) {
      const w = O.fbm(O.scale(p, 2), 8, 3, 3), y = O.add(O.y(p), O.mul(O.sub(w, .5), .16)), g = O.fract(O.mul(y, 2));
      const ring = O.mul(O.smooth(0, .07, g), O.sub(1, O.smooth(.12, .32, g))), scar = O.sub(1, O.smooth(.01, .05, O.abs(O.sub(g, .04))));
      const fib = O.fbm(O.scale(p, 4, 1), 4, 3, 5), t = O.clamp(O.add(O.mul(fib, .65), O.mul(ring, .45)));
      return { col: O.mixc(O.mixc(k.dark, k.colour, t), k.scar, O.mul(scar, .65)), rough: .88, metal: 0, h: O.clamp(O.add(O.mul(ring, .6), O.mul(fib, .4))) };
    },
  },
  brick: {
    P: 4, look: { colour: '#9c4a32', dark: '#6e2e1e', mortar: '#b8b0a2' },
    f(O, p, k) {
      const row = O.mod(O.floor(O.mul(O.y(p), 2)), 8), u = O.add(O.x(p), O.mul(O.fract(O.mul(row, .5)), 1)), b = O.mod(O.floor(u), 4);
      const gx = O.fract(u), gy = O.fract(O.mul(O.y(p), 2)), m = O.min(O.min(O.smooth(0, .06, gx), O.smooth(1, .94, gx)), O.min(O.smooth(0, .1, gy), O.smooth(1, .9, gy)));
      const tone = O.rand(b, row, 9), n = O.fbm(O.scale(p, 8), 32, 3, 3);
      const brick = O.mixc(k.dark, k.colour, O.clamp(O.add(O.mul(tone, .6), O.mul(n, .6))));
      const mortar = O.mulc(k.mortar, O.add(.8, O.mul(n, .3)));
      return { col: O.mixc(mortar, brick, m), rough: O.mix(.95, .8, m), metal: 0, h: O.mul(m, O.add(.75, O.mul(n, .25))) };
    },
  },
  stone: {
    P: 4, look: { colour: '#8d8a82', dark: '#5d5a54' },
    f(O, p, k) {
      const n = O.fbm(p, 4, 5, 1), c = O.cells(O.scale(p, 1.5), 6, 2), crack = O.smooth(.0, .06, c.e);
      const t = O.clamp(O.add(O.mul(n, 1.1), O.mul(c.id, .2)));
      return { col: O.mulc(O.mixc(k.dark, k.colour, t), O.mix(.6, 1, crack)), rough: O.mix(.95, .8, n), metal: 0, h: O.mul(crack, O.add(.5, O.mul(n, .5))) };
    },
  },
  cobbles: {
    P: 4, look: { colour: '#8a8378', dark: '#4e4a44', gap: '#3a352e' },
    f(O, p, k) {
      const c = O.cells(O.scale(p, 1.5), 6, 6, .7), dome = O.smooth(.0, .22, c.e), n = O.fbm(O.scale(p, 6), 24, 3, 2);
      const stone = O.mixc(k.dark, k.colour, O.clamp(O.add(O.mul(c.id, .6), O.mul(n, .5))));
      return { col: O.mixc(k.gap, stone, dome), rough: O.mix(.95, .75, dome), metal: 0, h: O.mul(dome, O.sub(1, O.mul(c.d, .4))) };
    },
  },
  tiles: {
    P: 4, look: { colour: '#e8e2d6', grout: '#9a948a' },
    f(O, p, k) {
      const gx = O.fract(O.x(p)), gy = O.fract(O.y(p)), m = O.min(O.min(O.smooth(0, .04, gx), O.smooth(1, .96, gx)), O.min(O.smooth(0, .04, gy), O.smooth(1, .96, gy)));
      const tone = O.rand(O.mod(O.x(p), 4), O.mod(O.y(p), 4), 2), n = O.fbm(O.scale(p, 6), 24, 2, 1);
      return { col: O.mixc(k.grout, O.mulc(k.colour, O.add(.92, O.mul(tone, .08))), m), rough: O.mix(.9, O.add(.15, O.mul(n, .1)), m), metal: 0, h: O.mul(m, .8) };
    },
  },
  concrete: {
    P: 4, look: { colour: '#a3a19b' },
    f(O, p, k) {
      const n = O.fbm(O.scale(p, 2), 8, 5, 1), pits = O.smooth(.72, .8, O.noise(O.scale(p, 24), 96, 4));
      return { col: O.mulc(k.colour, O.sub(O.add(.82, O.mul(n, .3)), O.mul(pits, .25))), rough: O.add(.8, O.mul(n, .15)), metal: 0, h: O.sub(O.add(.5, O.mul(n, .2)), O.mul(pits, .4)) };
    },
  },
  metal: {
    metal: true, P: 4, look: { colour: '#b4b8bc' },
    f(O, p, k) {
      const streak = O.fbm(O.scale(p, 32, 1), 4, 3, 1), smudge = O.fbm(p, 4, 4, 2);
      return { col: O.mulc(k.colour, O.add(.88, O.mul(streak, .15))), rough: O.add(.25, O.add(O.mul(streak, .1), O.mul(smudge, .2))), metal: 1, h: O.mul(streak, .15) };
    },
  },
  rust: {
    metal: true, P: 4, look: { colour: '#7a6a5a', rust: '#7b3418', deep: '#3d1a0c' },
    f(O, p, k) {
      const n = O.fbm(O.scale(p, 1.5), 6, 5, 1), fine = O.fbm(O.scale(p, 12), 48, 3, 2), r = O.smooth(.42, .62, O.add(n, O.mul(fine, .15)));
      const rustCol = O.mixc(k.deep, k.rust, fine);
      return { col: O.mixc(k.colour, rustCol, r), rough: O.mix(.45, .95, r), metal: O.mix(.9, .1, r), h: O.add(O.mul(r, O.mul(fine, .6)), .2) };
    },
  },
  // painted steel: worn by use (wear 0 fresh .. 1 old), chipped through to what is under it, rust running down below the damage
  paint: {
    metal: true, P: 4, look: { colour: '#3b6ea5', under: '#8a8f94', rust: '#6b3216', wear: .35 }, nums: { wear: 1 },
    f(O, p, k) {
      const d = paintDmg(O, p, k.wear), fine = O.fbm(O.scale(p, 16), 64, 2, 4), tone = O.fbm(O.scale(p, 2), 8, 3, 3);
      let col = O.mulc(k.colour, O.add(.88, O.add(O.mul(fine, .1), O.mul(tone, .1))));
      col = O.mixc(O.mixc(col, O.mulc(k.rust, .9), O.mul(d.stain, .35)), k.rust, O.mul(d.run, .6));
      return { col: O.mixc(col, k.under, d.chip), rough: O.add(O.mix(.42, .5, d.chip), O.mul(d.run, .3)), metal: O.mul(d.chip, .85), h: O.sub(.7, O.mul(d.chip, .35)) };
    },
  },
  // a ship's hull or a tank's side: painted steel plates welded together, hard used: paint lost to the primer and the steel,
  // and rust running down from the damage and the weld seams
  hull: {
    metal: true, P: 4, look: { colour: '#2c3b48', under: '#6a4232', rust: '#62290f', wear: .75 }, nums: { wear: 1 },
    f(O, p, k) {
      const seamAt = q => { const gx = O.fract(O.div(O.x(q), 2)), gy = O.fract(O.y(q)); return O.sub(1, min4(O, O.smooth(0, .012, gx), O.smooth(1, .988, gx), O.smooth(0, .024, gy), O.smooth(1, .976, gy))); };
      const seam = seamAt(p), bead = O.mul(seam, O.add(.6, O.mul(O.abs(O.sin(O.mul(O.add(O.x(p), O.y(p)), 60 * Math.PI))), .4)));
      const d = paintDmg(O, p, k.wear, 50), tone = O.fbm(O.scale(p, 2), 8, 4, 9), fine = O.fbm(O.scale(p, 16), 64, 2, 8);
      let srun = O.num(0);
      for (let i = 1; i <= 3; i++) srun = O.max(srun, O.mul(seamAt(O.shift(p, 0, -.07 * i)), 1 - i / 4));
      const run = O.clamp(O.add(d.run, O.mul(O.mul(srun, O.smooth(.5, .72, O.fbm(O.scale(p, 16, 1), 4, 3, 11))), .6 * k.wear)));
      let col = O.mulc(k.colour, O.add(.8, O.add(O.mul(tone, .25), O.mul(fine, .08))));
      col = O.mixc(O.mixc(col, k.rust, O.mul(d.stain, .4)), k.rust, O.mul(run, .7));
      col = O.mixc(col, O.mixc(k.under, O.mulc(k.rust, 1.1), O.smooth(.4, .7, fine)), d.chip);
      return { col, rough: O.add(O.mix(.55, .75, d.chip), O.mul(run, .2)), metal: O.mul(d.chip, .5), h: O.clamp(O.add(O.sub(.6, O.mul(d.chip, .25)), O.mul(bead, .35))) };
    },
  },
  // corrugated sheet (a shed's wall and roof, a container's side): ribs across x, painted and worn, rust down the valleys
  corrugated: {
    metal: true, P: 4, look: { colour: '#7d8b8f', under: '#a2a7aa', rust: '#6b3216', wear: .45 }, nums: { wear: 1 },
    f(O, p, k) {
      const w = O.fract(O.mul(O.x(p), 2)), rib = O.smooth(.08, .3, O.sub(.5, O.abs(O.sub(w, .5))));   // flat crowns, sloped sides
      const d = paintDmg(O, p, k.wear, 60), streak = O.fbm(O.scale(p, 16, 1), 4, 3, 12);
      const valley = O.mul(O.sub(1, rib), O.smooth(.45, .75, streak)), grime = O.mul(valley, .5 + .5 * k.wear);
      let col = O.mulc(k.colour, O.add(O.mix(.62, .86, rib), O.mul(O.fbm(O.scale(p, 2), 8, 3, 13), .2)));   // the valleys in their own shade
      col = O.mixc(O.mixc(col, k.rust, O.max(O.mul(d.run, .6), O.mul(grime, .35))), k.under, d.chip);
      return { col, rough: O.add(O.mix(.48, .38, d.chip), O.mul(grime, .2)), metal: O.mul(d.chip, .9), h: O.add(O.mul(rib, .8), .1) };
    },
  },
  // road asphalt: dark binder with stones pressed into it (a few pale ones), worn smooth where wheels go
  asphalt: {
    P: 4, look: { colour: '#303032', stone: '#7e796f' },
    f(O, p, k) {
      const a = O.cells(O.scale(p, 24), 96, 1, .9), st = O.sub(1, O.smooth(.2, .36, a.d)), pale = O.mul(O.step(.84, a.id), st);
      const tone = O.fbm(O.scale(p, 2), 8, 4, 2), fine = O.noise(O.scale(p, 64), 256, 3);
      const base = O.mulc(k.colour, O.add(.75, O.add(O.mul(tone, .35), O.mul(fine, .25))));
      return { col: O.mixc(O.mixc(base, O.mulc(k.colour, 1.35), O.mul(st, .3)), k.stone, O.mul(pale, .8)), rough: O.add(O.sub(.86, O.mul(st, .12)), O.mul(fine, .08)), metal: 0, h: O.add(.25, O.add(O.mul(st, O.add(.35, O.mul(a.id, .2))), O.mul(fine, .15))) };
    },
  },
  // a painted floor (workshop, hangar, car park deck): a smooth coat with a faint orange peel, scuffs and tyre marks, worn to the concrete in patches
  epoxy: {
    P: 4, look: { colour: '#5f6d61', under: '#9a978f', scuff: '#24252a' },
    f(O, p, k) {
      const peel = O.noise(O.scale(p, 32), 128, 1), sc = O.max(O.smooth(.6, .82, O.fbm(O.scale(p, 6), 24, 4, 2)), O.mul(O.sub(1, O.smooth(.01, .035, O.abs(O.sub(O.noise(O.scale(p, 2), 8, 7), .5)))), O.smooth(.45, .65, O.fbm(O.scale(p, 2), 8, 2, 8)))), worn = O.smooth(.74, .8, O.fbm(O.scale(p, 2), 8, 5, 3));
      const col = O.mixc(O.mixc(O.mulc(k.colour, O.add(.92, O.mul(peel, .08))), k.scuff, O.mul(sc, .3)), O.mulc(k.under, O.add(.85, O.mul(peel, .2))), worn);
      return { col, rough: O.add(O.mix(.22, .8, worn), O.mul(sc, .2)), metal: 0, h: O.add(O.sub(.6, O.mul(worn, .2)), O.mul(peel, .06)) };
    },
  },
  // hot-dip galvanised steel (rails, posts, ducts, walkways): zinc crystals in patches, dulled with age, white rust here and there
  galvanised: {
    metal: true, P: 4, look: { colour: '#a8adb1', white: '#c9c8c0' },
    f(O, p, k) {
      const c = O.cells(O.scale(p, 4), 16, 1, .95), dull = O.fbm(O.scale(p, 2), 8, 4, 2), wr = O.smooth(.7, .82, O.add(dull, O.mul(O.fbm(O.scale(p, 16), 64, 2, 3), .2)));
      const col = O.mixc(O.mulc(k.colour, O.add(.82, O.add(O.mul(c.id, .18), O.mul(dull, .1)))), k.white, O.mul(wr, .8));
      return { col, rough: O.add(O.add(.3, O.mul(c.id, .22)), O.mul(wr, .4)), metal: O.sub(1, O.mul(wr, .9)), h: O.add(.5, O.mul(O.smooth(0, .05, c.e), .1)) };
    },
  },
  // steel tread plate: raised lugs in two directions, polished on top by boots, grime between
  diamond: {
    metal: true, P: 4, look: { colour: '#9da1a5', grime: '#3a3732' },
    f(O, p, k) {
      const q = O.scale(p, 3), fx = O.sub(O.fract(O.x(q)), .5), fy = O.sub(O.fract(O.y(q)), .5), par = O.mod(O.add(O.floor(O.x(q)), O.floor(O.y(q))), 2);
      const u = O.mul(O.add(fx, fy), .7071), v = O.mul(O.sub(fx, fy), .7071);
      const a = O.mix(u, v, par), b = O.mix(v, u, par), lug = O.sub(1, O.smooth(.7, 1, O.add(O.mul(O.mul(a, a), 70), O.mul(O.mul(b, b), 9))));
      const dirt = O.mul(O.sub(1, lug), O.smooth(.4, .7, O.fbm(O.scale(p, 4), 16, 3, 5)));
      return { col: O.mixc(O.mulc(k.colour, O.add(.72, O.mul(lug, .4))), k.grime, O.mul(dirt, .45)), rough: O.add(O.mix(.5, .28, lug), O.mul(dirt, .35)), metal: O.sub(1, O.mul(dirt, .7)), h: O.add(.3, O.mul(lug, .6)) };
    },
  },
  // brushed steel or aluminium: fine straight lines along x, a soft sheen across them, and on WebGPU the faint rainbow
  // fans a lamp throws across the lines (hd3d.js pbr grating; grating: false on the material leaves them off)
  brushed: {
    metal: true, P: 4, look: { colour: '#c3c7cb' }, grating: { pattern: 'brushed', strength: .5 },
    f(O, p, k) {
      const l = O.noise(O.scale(p, 1, 128), 4, 1), l2 = O.noise(O.scale(p, 2, 64), 8, 2), sm = O.fbm(p, 4, 3, 3);
      return { col: O.mulc(k.colour, O.add(.86, O.add(O.mul(l, .1), O.mul(sm, .06)))), rough: O.add(.22, O.add(O.mul(l2, .12), O.mul(sm, .1))), metal: 1, h: O.add(.5, O.mul(l, .08)) };
    },
  },
  // a gun's or a tool's dark finish (parkerised, anodised): a fine matte stipple, satin where hands rub it
  gunmetal: {
    metal: true, P: 4, look: { colour: '#2b2e33' },
    f(O, p, k) {
      const st = O.noise(O.scale(p, 64), 256, 1), rub = O.smooth(.55, .8, O.fbm(O.scale(p, 2), 8, 4, 2));
      return { col: O.mulc(k.colour, O.add(.9, O.add(O.mul(st, .12), O.mul(rub, .25)))), rough: O.sub(O.add(.55, O.mul(st, .1)), O.mul(rub, .25)), metal: O.add(.7, O.mul(rub, .25)), h: O.add(.5, O.mul(st, .1)) };
    },
  },
  // moulded plastic with a grained (stippled) finish: grips, cases, dashboards
  polymer: {
    P: 4, look: { colour: '#26272b' },
    f(O, p, k) {
      const c = O.cells(O.scale(p, 32), 128, 1, .9), pit = O.smooth(0, .3, c.d), rub = O.smooth(.6, .85, O.fbm(O.scale(p, 2), 8, 3, 2));
      return { col: O.mulc(k.colour, O.add(.92, O.add(O.mul(c.id, .08), O.mul(rub, .12)))), rough: O.sub(O.add(.62, O.mul(pit, .12)), O.mul(rub, .25)), metal: 0, h: O.add(.4, O.mul(pit, .3)) };
    },
  },
  // smooth moulded plastic (crates, barriers, bins, toys): faint flow lines, scuffs
  // gloss 1: glass-smooth (a screen, a lens), no scuffs and no flow in its shine; scuffs 0: none (a new thing)
  plastic: {
    P: 4, look: { colour: '#2f5f9a', scuff: '#d8d8d4', gloss: 0, scuffs: 1 }, nums: { gloss: 1, scuffs: 1 },
    f(O, p, k) {
      const g = Math.max(0, Math.min(1, Number.isFinite(k.gloss) ? k.gloss : 0)), worn = Math.max(0, Math.min(1, Number.isFinite(k.scuffs) ? k.scuffs : 1));
      const flow = O.fbm(O.scale(p, 2, 8), 8, 3, 1), sc = O.mul(O.mul(O.sub(1, O.smooth(.004, .02, O.abs(O.sub(O.fbm(O.scale(p, 3), 12, 3, 2), .5)))), O.smooth(.6, .7, O.fbm(O.scale(p, 2), 8, 2, 3))), (1 - g) * worn);
      return { col: O.mixc(O.mulc(k.colour, O.add(.93 + .05 * g, O.mul(flow, .1 * (1 - g)))), k.scuff, O.mul(sc, .35)), rough: O.add(O.add(.3 - .24 * g, O.mul(flow, .08 * (1 - g))), O.mul(sc, .3)), metal: 0, h: O.sub(.6, O.mul(sc, .15)) };
    },
  },
  // a plastic tarpaulin: coarse woven strands under a coat, creased where it has been folded
  tarp: {
    P: 8, look: { colour: '#3b4c5e' },
    f(O, p, k) {
      const a = O.abs(O.sin(O.mul(O.x(p), 16 * Math.PI))), b = O.abs(O.sin(O.mul(O.y(p), 16 * Math.PI))), weave = O.mul(O.add(a, b), .5);
      const c = O.cells(O.scale(p, .5), 4, 3, .9), crease = O.sub(1, O.smooth(0, .06, c.e)), tone = O.fbm(p, 8, 3, 4);
      return { col: O.mulc(k.colour, O.add(.8, O.add(O.mul(tone, .2), O.sub(O.mul(weave, .06), O.mul(crease, .15))))), rough: O.add(.62, O.mul(crease, .1)), metal: 0, h: O.add(O.mul(weave, .25), O.add(.4, O.mul(crease, .3))) };
    },
  },
  // cardboard: brown fibres, the flutes inside showing as faint lines, softened and stained in places
  cardboard: {
    P: 4, look: { colour: '#aa8258' },
    f(O, p, k) {
      const fib = O.fbm(O.scale(p, 16, 4), 16, 3, 1), flute = O.mul(O.add(O.sin(O.mul(O.y(p), 24 * Math.PI)), 1), .5), stain = O.smooth(.65, .8, O.fbm(p, 4, 4, 2));
      return { col: O.mulc(k.colour, O.sub(O.add(.86, O.add(O.mul(fib, .14), O.mul(flute, .03))), O.mul(stain, .2))), rough: .92, metal: 0, h: O.add(.45, O.add(O.mul(flute, .12), O.mul(fib, .1))) };
    },
  },
  // rubber (tyres, mats, seals, hoses): near black, finely pitted, a little dusty
  rubber: {
    P: 4, look: { colour: '#1c1c1e', dust: '#6b665c' },
    f(O, p, k) {
      const pits = O.smooth(.7, .8, O.noise(O.scale(p, 48), 192, 1)), dust = O.smooth(.6, .85, O.fbm(O.scale(p, 2), 8, 4, 2));
      return { col: O.mixc(O.mulc(k.colour, O.sub(1, O.mul(pits, .3))), k.dust, O.mul(dust, .3)), rough: O.add(.82, O.mul(dust, .12)), metal: 0, h: O.sub(.6, O.mul(pits, .3)) };
    },
  },
  // carbon fibre: a two-by-two twill weave under a glossy resin
  carbon: {
    P: 4, look: { colour: '#26292d' },
    f(O, p, k) {
      const q = O.scale(p, 8), dir = O.step(.5, O.fract(O.mul(O.add(O.floor(O.x(q)), O.floor(O.mul(O.y(q), .5))), .5)));
      const t = O.abs(O.sin(O.mul(O.mix(O.fract(O.x(q)), O.fract(O.y(q)), dir), Math.PI))), tow = O.mix(O.abs(O.sin(O.mul(O.y(q), 8 * Math.PI))), O.abs(O.sin(O.mul(O.x(q), 8 * Math.PI))), dir);
      return { col: O.mulc(k.colour, O.add(.7, O.add(O.mul(t, .35), O.mul(tow, .08)))), rough: O.add(.16, O.mul(tow, .06)), metal: 0, h: O.add(.4, O.mul(t, .3)) };
    },
  },
  fabric: {
    P: 8, look: { colour: '#4a5f8a' },
    f(O, p, k) {
      const a = O.abs(O.sin(O.mul(O.x(p), 8 * Math.PI))), b = O.abs(O.sin(O.mul(O.y(p), 8 * Math.PI))), over = O.step(.5, O.fract(O.mul(O.add(O.floor(O.mul(O.x(p), 4)), O.floor(O.mul(O.y(p), 4))), .5)));
      const weave = O.mix(a, b, over), fuzz = O.fbm(O.scale(p, 4), 32, 3, 1);
      return { col: O.mulc(k.colour, O.add(.75, O.add(O.mul(weave, .2), O.mul(fuzz, .15)))), rough: .95, metal: 0, h: O.mul(weave, .8) };
    },
  },
  leather: {
    P: 4, look: { colour: '#6b3e22' },
    f(O, p, k) {
      const c = O.cells(O.scale(p, 6), 24, 3, .9), crease = O.smooth(0, .12, c.e), n = O.fbm(p, 4, 4, 2);
      return { col: O.mulc(k.colour, O.add(.7, O.add(O.mul(crease, .2), O.mul(n, .25)))), rough: O.mix(.75, .5, crease), metal: 0, h: O.mul(crease, .7) };
    },
  },
  marble: {
    P: 4, look: { colour: '#ece8e2', vein: '#6d6a66' },
    f(O, p, k) {
      const w = O.fbm(O.scale(p, 1.5), 6, 5, 1), v = O.abs(O.sin(O.mul(O.add(O.add(O.x(p), O.y(p)), O.mul(w, 4)), Math.PI))), vein = O.pow(O.sub(1, v), 8);
      return { col: O.mixc(k.colour, k.vein, O.mul(vein, .8)), rough: O.add(.08, O.mul(vein, .1)), metal: 0, h: .5 };
    },
  },
  dirt: {
    P: 4, look: { colour: '#6b5236', dark: '#3e2e1e' },
    f(O, p, k) {
      const n = O.fbm(O.scale(p, 2), 8, 5, 1), peb = O.cells(O.scale(p, 6), 24, 5, .9), stones = O.smooth(.32, .2, peb.d);
      return { col: O.mixc(O.mixc(k.dark, k.colour, n), O.mulc(k.colour, 1.35), O.mul(stones, O.step(.6, peb.id))), rough: .95, metal: 0, h: O.add(O.mul(n, .5), O.mul(stones, O.mul(O.step(.6, peb.id), .5))) };
    },
  },
  sand: {
    P: 4, look: { colour: '#d8c08c' },
    f(O, p, k) {
      const dune = O.sin(O.add(O.mul(O.y(p), 2 * Math.PI), O.mul(O.fbm(p, 4, 3, 1), 4))), grain = O.noise(O.scale(p, 48), 192, 2);
      return { col: O.mulc(k.colour, O.add(.88, O.add(O.mul(dune, .04), O.mul(grain, .12)))), rough: .9, metal: 0, h: O.add(O.mul(dune, .25), O.add(.5, O.mul(grain, .1))) };
    },
  },
  snow: {
    P: 4, look: { colour: '#f2f5f8' },
    f(O, p, k) {
      const n = O.fbm(O.scale(p, 2), 8, 4, 1), sparkle = O.smooth(.92, .97, O.noise(O.scale(p, 64), 256, 3));
      return { col: O.mulc(k.colour, O.add(.92, O.mul(n, .08))), rough: O.sub(.6, O.mul(sparkle, .5)), metal: 0, h: O.add(.4, O.mul(n, .3)) };
    },
  },
  // straw thatch: courses of bundles laid in rows, each row's straw ends showing at its lower edge, the stalks
  // running down the slope (along y), darker in the hollow under the course above
  thatch: {
    P: 4, look: { colour: '#b89a5c', dark: '#5e4a2a', old: '#7a7458' },
    f(O, p, k) {
      const row = O.mod(O.floor(O.mul(O.y(p), 2)), 8), v = O.fract(O.mul(O.y(p), 2)), u = O.add(O.x(p), O.mul(O.rand(row, 0, 7), 4));
      const bundle = O.rand(O.mod(O.floor(O.mul(u, 2)), 8), row, 3), stalk = O.fbm(O.xy(O.mul(u, 16), O.mul(O.y(p), 1)), 4, 3, 4);
      const fine = O.fbm(O.xy(O.mul(u, 32), O.mul(O.y(p), 2)), 8, 2, 6), age = O.fbm(O.scale(p, 1), 4, 3, 8);
      const lip = O.smooth(.55, 1, v), hollow = O.sub(1, O.mul(O.smooth(.0, .25, v), O.sub(1, O.mul(lip, .6))));
      const t = O.clamp(O.add(O.add(O.mul(stalk, .55), O.mul(fine, .35)), O.sub(O.mul(bundle, .3), O.mul(hollow, .45))));
      const straw = O.mixc(k.dark, k.colour, t), col = O.mixc(straw, k.old, O.mul(O.smooth(.45, .75, age), .55));
      return { col, rough: .97, metal: 0, h: O.clamp(O.add(O.mul(O.sub(1, hollow), .6), O.mul(stalk, .4))) };
    },
  },
  // skin seen close (a tile is 16 mm on a person): the net of fine furrows that cuts it into little plots half a millimetre
  // across, a wider net over that, pores in some of the plots, and a slow unevenness under it all
  skin: {
    P: 4, look: { colour: '#d9ab86' },
    f(O, p, k) {
      const c = O.cells(O.scale(p, 7), 28, 3, .95), line = O.sub(1, O.smooth(0, .12, c.e)), big = O.cells(O.scale(p, 2.5), 10, 5, .9), fold = O.sub(1, O.smooth(0, .07, big.e));
      const pore = O.mul(O.smooth(.26, .1, c.d), O.step(.66, c.id)), n = O.fbm(O.scale(p, 1), 4, 3, 1), dip = O.clamp(O.add(O.add(O.mul(line, .45), O.mul(fold, .35)), O.mul(pore, .6)));
      return { col: O.mulc(k.colour, O.sub(O.add(.97, O.mul(n, .04)), O.mul(dip, .07))), rough: O.add(.48, O.add(O.mul(dip, .16), O.mul(n, .06))), metal: 0, h: O.clamp(O.sub(O.add(.7, O.mul(n, .1)), O.mul(dip, .55))) };
    },
  },
  // painted stripes / hazard bands / banners: crisp directional bands with optional wear (count across tile, angle in 45° steps, ratio of stripe width)
  stripes: {
    metal: true, P: 4, look: { colour: '#d8382e', stripe: '#f2e8cf', under: '#64686e', wear: .2, count: 4, angle: 1, ratio: .42 },
    nums: { wear: 1, count: 1, angle: 1, ratio: 1 },
    f(O, p, k) {
      const cnt = Math.max(1, Math.min(16, Math.round(Number.isFinite(k.count) ? k.count : 4)));
      const th = (Number.isFinite(k.angle) ? k.angle : 1) * Math.PI / 4;
      const ca = Math.cos(th), sa = Math.sin(th), sc = Math.max(Math.abs(ca), Math.abs(sa), 1e-4);
      let ix = Math.round((ca / sc) * cnt), iy = Math.round((sa / sc) * cnt);
      if (!ix && !iy) ix = cnt;
      const t = O.fract(O.mul(O.add(O.mul(O.x(p), ix), O.mul(O.y(p), iy)), .25));
      const hw = Math.max(.04, Math.min(.45, Number.isFinite(k.ratio) ? k.ratio : .42)) * .5;
      const mask = O.sub(1, O.smooth(hw - .03, hw + .03, O.abs(O.sub(t, .5))));
      const d = paintDmg(O, p, Math.max(0, Math.min(1, Number.isFinite(k.wear) ? k.wear : .2)), 42), fine = O.fbm(O.scale(p, 16), 64, 2, 11);
      let col = O.mulc(O.mixc(k.colour, k.stripe, mask), O.add(.92, O.mul(fine, .1)));
      col = O.mixc(col, k.under, O.mul(d.stain, .25));
      col = O.mixc(col, k.under, d.chip);
      return { col, rough: O.add(O.mix(.34, .44, mask), O.mul(d.chip, .2)), metal: O.mul(d.chip, .65), h: O.clamp(O.add(.55, O.sub(O.mul(mask, .12), O.mul(d.chip, .3)))) };
    },
  },
  // repeating geometric emblems & metallic crests (style 0 diamond, 1 star, 2 chevron, 3 solar ring; count per tile, polish 0..1)
  emblem: {
    metal: true, P: 4, look: { colour: '#25334a', emblem: '#e2b84b', trim: '#9aa4b2', count: 2, style: 0, polish: .75 },
    nums: { count: 1, style: 1, polish: 1 },
    f(O, p, k) {
      const n = Math.max(1, Math.min(8, Math.round(Number.isFinite(k.count) ? k.count : 2)));
      const st = ((Math.round(Number.isFinite(k.style) ? k.style : 0) % 4) + 4) % 4;
      const pol = Math.max(0, Math.min(1, Number.isFinite(k.polish) ? k.polish : .75));
      const q = O.scale(p, n / 4), fx = O.sub(O.fract(O.x(q)), .5), fy = O.sub(O.fract(O.y(q)), .5);
      const ax = O.abs(fx), ay = O.abs(fy), r = O.sqrt(O.add(O.mul(fx, fx), O.mul(fy, fy)));
      let shape;
      if (st === 0) shape = O.sub(1, O.smooth(.24, .28, O.add(ax, ay)));
      else if (st === 1) shape = O.sub(1, O.smooth(.115, .14, O.min(O.add(O.mul(ax, .35), ay), O.add(ax, O.mul(ay, .35)))));
      else if (st === 2) {
        const c1 = O.abs(O.sub(O.add(fy, O.mul(ax, .65)), .14)), c2 = O.abs(O.sub(O.add(fy, O.mul(ax, .65)), -.06));
        shape = O.mul(O.sub(1, O.smooth(.04, .062, O.min(c1, c2))), O.sub(1, O.smooth(.3, .34, ax)));
      } else shape = O.max(O.sub(1, O.smooth(.032, .052, O.abs(O.sub(r, .24)))), O.sub(1, O.smooth(.075, .1, r)));
      const frame = O.sub(1, O.smooth(.014, .032, O.abs(O.sub(O.max(ax, ay), .42)))), bg = O.fbm(O.scale(p, 8), 32, 3, 21);
      let col = O.mixc(O.mulc(k.colour, O.add(.86, O.mul(bg, .2))), k.trim, frame);
      col = O.mixc(col, k.emblem, shape);
      const foil = O.max(shape, O.mul(frame, .8));
      return { col, rough: O.mix(.66, .14 + (1 - pol) * .3, foil), metal: O.max(O.mul(shape, .95), O.mul(frame, .75)), h: O.clamp(O.add(.42, O.add(O.mul(shape, .42), O.add(O.mul(frame, .22), O.mul(bg, .06))))) };
    },
  },
  // overlapping dragon/fish/armor scales: seamless even-row stagger, central keel ridge and pale rim tips
  scales: {
    P: 4, look: { colour: '#2f6e54', dark: '#17382b', tip: '#64b88a', density: 4, sheen: .45 },
    nums: { density: 1, sheen: 1 },
    f(O, p, k) {
      const cols = Math.max(2, Math.min(12, Math.round(Number.isFinite(k.density) ? k.density : 4))), rows = cols * 2;
      const sh = Math.max(0, Math.min(1, Number.isFinite(k.sheen) ? k.sheen : .45));
      const ux = O.mul(O.x(p), cols / 4), vy = O.mul(O.y(p), rows / 4), iy = O.floor(vy), fy = O.fract(vy);
      const row = dr => {
        const r = O.mod(O.add(iy, dr), rows), par = O.mod(r, 2);
        const cu = O.sub(ux, O.mul(par, .5)), colIdx = O.mod(O.floor(cu), cols);
        const dx = O.sub(O.fract(cu), .5), dy = O.sub(O.sub(fy, dr), .5);
        const d = O.sqrt(O.add(O.mul(O.mul(dx, dx), 2.97), O.mul(O.mul(dy, dy), 1.29)));
        return {
          m: O.sub(1, O.smooth(.86, .98, d)), id: O.rand(colIdx, r, 71),
          rim: O.smooth(.45, .92, d), ridge: O.sub(1, O.smooth(0, .18, O.abs(dx))),
          h: O.clamp(O.add(.25, O.sub(O.mul(O.sub(1, d), .55), O.mul(O.smooth(.45, .92, d), .25)))),
        };
      };
      const r1 = row(1), r0 = row(0), rm1 = row(-1);
      let id = O.mix(r1.id, r0.id, r0.m), rim = O.mix(r1.rim, r0.rim, r0.m), ridge = O.mix(r1.ridge, r0.ridge, r0.m), hh = O.mix(r1.h, r0.h, r0.m);
      id = O.mix(id, rm1.id, rm1.m); rim = O.mix(rim, rm1.rim, rm1.m); ridge = O.mix(ridge, rm1.ridge, rm1.m); hh = O.mix(hh, rm1.h, rm1.m);
      const micro = O.fbm(O.scale(p, 8), 32, 2, 73);
      let col = O.mixc(k.dark, k.colour, O.clamp(O.add(.35, O.add(O.mul(id, .4), O.mul(O.sub(1, rim), .3)))));
      col = O.mixc(col, k.tip, O.clamp(O.add(O.mul(rim, .55), O.mul(ridge, .35 * sh))));
      col = O.mulc(col, O.add(.92, O.mul(micro, .12)));
      return { col, rough: O.clamp(O.sub(.56 - sh * .28, O.mul(ridge, .12)), .08, .92), metal: 0, h: hh };
    },
  },
  // crystalline / ice / quartz facets: dual Voronoi fractures, bright facet ridges and frost veils
  crystal: {
    P: 4, look: { colour: '#6ac4f0', deep: '#1b4b7a', edge: '#d8f4ff', density: 3, polish: .85, frost: .4 },
    nums: { density: 1, polish: 1, frost: 1 },
    f(O, p, k) {
      const m = Math.max(1, Math.min(6, Math.round(Number.isFinite(k.density) ? k.density : 3)));
      const pol = Math.max(0, Math.min(1, Number.isFinite(k.polish) ? k.polish : .85));
      const frAmt = Math.max(0, Math.min(1, Number.isFinite(k.frost) ? k.frost : .4));
      const c1 = O.cells(O.scale(p, m), 4 * m, 81, .92), c2 = O.cells(O.scale(p, m * 2), 8 * m, 83, .85);
      const frN = O.fbm(O.scale(p, 4), 16, 4, 85), facet = O.mix(c1.id, c2.id, .35);
      const ridge = O.sub(1, O.smooth(0, .09, c1.e)), crack = O.mul(O.sub(1, O.smooth(0, .05, c2.e)), .55);
      const glints = O.max(ridge, crack), fr = O.mul(O.smooth(.44, .78, O.add(frN, O.mul(ridge, .3))), frAmt);
      let col = O.mixc(k.deep, k.colour, O.clamp(O.add(.15, O.mul(facet, .85))));
      col = O.mixc(col, k.edge, O.clamp(O.max(O.mul(glints, .85), O.mul(fr, .7))));
      return { col, rough: O.clamp(O.add(O.mix(.05 + (1 - pol) * .35, .58, O.max(glints, fr)), O.mul(frN, .06)), .04, .95), metal: 0, h: O.clamp(O.add(.42, O.sub(O.mul(c1.d, .45), O.mul(ridge, .32)))) };
    },
  },
  // carved dark stone slabs inlaid with glowing magical runes (sets emissive map & emissiveNode close up)
  runes: {
    emissive: true, P: 4, look: { colour: '#2a2d36', dark: '#15171e', rune: '#38e8ff', density: 2, glowAmt: 1.6 },
    nums: { density: 1, glowAmt: 1 },
    f(O, p, k) {
      const cols = Math.max(1, Math.min(6, Math.round(Number.isFinite(k.density) ? k.density : 2)));
      const glowOn = (Number.isFinite(k.glowAmt) ? k.glowAmt : 1.6) > 0 ? 1 : 0;
      const q = O.scale(p, cols / 4), cx = O.mod(O.floor(O.x(q)), cols), cy = O.mod(O.floor(O.y(q)), cols);
      const fx = O.sub(O.fract(O.x(q)), .5), fy = O.sub(O.fract(O.y(q)), .5), ax = O.abs(fx), ay = O.abs(fy);
      const gate = (d, s, th) => O.mix(.5, d, O.step(th, O.rand(cx, cy, s)));
      const dSpine = gate(O.max(ax, O.sub(ay, .24)), 91, .18);
      const dTop = gate(O.max(O.sub(ax, .14), O.abs(O.add(fy, .2))), 92, .45);
      const dBot = gate(O.max(O.sub(ax, .14), O.abs(O.sub(fy, .2))), 93, .45);
      const u1 = O.mul(O.add(fx, fy), .7071), v1 = O.mul(O.sub(fx, fy), .7071);
      const dD1 = gate(O.max(O.sub(O.abs(u1), .16), O.abs(v1)), 94, .42);
      const dD2 = gate(O.max(O.sub(O.abs(v1), .16), O.abs(u1)), 95, .42);
      const dFrame = gate(O.abs(O.sub(O.max(O.mul(O.add(ax, ay), .72), O.max(ax, ay)), .36)), 96, .55);
      const d = O.min(O.min(O.min(dSpine, dTop), O.min(dBot, dD1)), O.min(dD2, dFrame));
      const carve = O.sub(1, O.smooth(.018, .05, d)), core = O.sub(1, O.smooth(.006, .034, d));
      const pulse = O.add(.65, O.mul(O.rand(cx, cy, 97), .35)), n = O.fbm(O.scale(p, 2), 8, 4, 99);
      const stone = O.mixc(k.dark, k.colour, O.clamp(O.add(.35, O.mul(n, .65))));
      return {
        col: O.mixc(stone, k.rune, O.mul(carve, .85)),
        rough: O.clamp(O.mix(.88, .28, core), .15, .96),
        metal: 0,
        h: O.clamp(O.sub(O.add(.55, O.mul(n, .25)), O.mul(carve, .45))),
        emit: O.mulc(k.rune, O.mul(O.mul(core, pulse), glowOn)),
      };
    },
  },
  // (new recipes go last: the network picks materials by their place in this list)
  // fruit and vegetable skin: the colour mottled, a second colour in streaks and blushes (an apple's), fine specks (a pear's,
  // a banana's), pores (citrus peel: little dimples all over), and a waxy shine (gloss)
  peel: {
    P: 4, look: { colour: '#c3262d', second: '#e8b040', speck: '#f2e2a8', streaks: .5, pores: 0, specks: .3, gloss: .5 }, nums: { streaks: 1, pores: 1, specks: 1, gloss: 1 },
    f(O, p, k) {
      const num = (v, d) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : d)), st = num(k.streaks, .5), po = num(k.pores, 0), sp = num(k.specks, .3), g = num(k.gloss, .5);
      const n = O.fbm(p, 4, 4, 1), blush = O.smooth(.4, .75, O.fbm(O.scale(p, .5), 2, 3, 2)), streak = O.smooth(.4, .85, O.fbm(O.scale(p, 1, 3), 4, 3, 3));
      const c = O.cells(O.scale(p, 6), 24, 4, .9), pore = O.mul(O.smooth(.32, .12, c.d), po);
      const e = O.cells(O.scale(p, 3), 12, 5, .85), speck = O.mul(O.mul(O.smooth(.13, .05, e.d), O.step(.5, e.id)), sp);
      let col = O.mulc(k.colour, O.add(.88, O.mul(n, .22)));
      col = O.mixc(col, k.second, O.mul(O.clamp(O.add(O.mul(blush, .55), O.mul(streak, .5))), st));
      col = O.mixc(col, k.speck, O.mul(speck, .8));
      col = O.mulc(col, O.sub(1, O.mul(pore, .12)));
      return { col, rough: O.add(O.add(.42 - .3 * g, O.mul(pore, .18)), O.mul(n, .06)), metal: 0, h: O.clamp(O.add(O.sub(.62, O.mul(pore, .5)), O.mul(n, .06))) };
    },
  },
  // a seeded skin (a strawberry): little seeds sat in dimples, set close all over, and a shine
  seeded: {
    P: 4, look: { colour: '#d8232f', seed: '#f0cf5a', gloss: .6 }, nums: { gloss: 1 },
    f(O, p, k) {
      const g = Math.max(0, Math.min(1, Number.isFinite(k.gloss) ? k.gloss : .6)), c = O.cells(O.scale(p, 2), 8, 6, .45), n = O.fbm(p, 4, 3, 2);
      const seed = O.smooth(.1, .065, c.d), dimple = O.sub(O.smooth(.24, .1, c.d), seed);
      let col = O.mulc(k.colour, O.add(O.sub(.9, O.mul(dimple, .22)), O.mul(n, .18)));
      col = O.mixc(col, k.seed, seed);
      return { col, rough: O.add(.4 - .28 * g, O.mul(seed, .3)), metal: 0, h: O.clamp(O.add(O.sub(.65, O.mul(dimple, .45)), O.mul(seed, .25))) };
    },
  },
  // baked crust (bread, pastry, a cookie, a waffle): golden, browner in patches where the heat was, little holes and
  // cracks, a dusting of flour (flour 0..1)
  crust: {
    P: 4, look: { colour: '#c88a42', dark: '#7a4418', flour: 0 }, nums: { flour: 1 },
    f(O, p, k) {
      const fl = Math.max(0, Math.min(1, Number.isFinite(k.flour) ? k.flour : 0)), n = O.fbm(O.scale(p, .5), 2, 4, 1), fine = O.fbm(O.scale(p, 8), 32, 2, 2);
      const brown = O.smooth(.3, .9, n), c = O.cells(O.scale(p, 5), 20, 3, .95), hole = O.mul(O.smooth(.12, .05, c.d), O.step(.82, c.id));
      const crack = O.sub(1, O.smooth(0, .05, O.cells(O.scale(p, 1.5), 6, 4, .9).e)), dust = O.mul(O.smooth(.55, .75, O.fbm(O.scale(p, 3), 12, 3, 5)), fl);
      let col = O.mixc(O.mulc(k.colour, O.add(.94, O.mul(fine, .1))), k.dark, O.clamp(O.add(O.mul(brown, .5), O.mul(crack, .15))));
      col = O.mulc(col, O.sub(1, O.mul(hole, .25)));
      col = O.mixc(col, O.rgb('#f4eee2'), O.mul(dust, .8));
      return { col, rough: O.sub(O.add(.62, O.mul(fine, .12)), O.mul(brown, .12)), metal: 0, h: O.clamp(O.sub(O.add(.6, O.mul(fine, .15)), O.add(O.mul(hole, .4), O.mul(crack, .2)))) };
    },
  },
  // printed and woven patterns a prompt names (gen-patterns.js: 'a camo car', 'a polka dot mug', 'a checkered vase', 'a
  // tartan scarf', 'a leopard print hat', 'a zebra striped sofa', 'a rainbow umbrella', 'a glittery crown'): kind 0 camo
  // (three layers of blotches), 1 dots, 2 checks, 3 tartan (wide bands both ways, a thin line over them), 4 leopard
  // (rosettes: a broken dark ring round a darker middle), 5 zebra (wavy stripes), 6 tiger (thinner broken stripes), 7
  // rainbow (bands of colour), 8 glitter (flakes that catch the light), 9 gingham (a woven check: half where one band crosses);
  // colour the ground, a b c the pattern's own, count how many across a tile, gloss 0 (cloth) .. 1 (glazed). Only words pick
  // it (words: true): the network's list of recipes (NET_NAMES) is as it was taught, so what it makes is unchanged
  pattern: {
    words: true, metal: true, P: 4, look: { colour: '#5d6b3a', a: '#3a4428', b: '#8a7a52', c: '#1f2218', kind: 0, count: 4, gloss: .3 },
    nums: { kind: 1, count: 1, gloss: 1 },
    f(O, p, k) {
      const kind = Math.round(Number.isFinite(k.kind) ? k.kind : 0), n0 = Math.max(1, Math.min(16, Math.round(Number.isFinite(k.count) ? k.count : 4)));
      const n = kind === 1 || kind === 2 ? 2 * Math.ceil(n0 / 2) : n0;   // (dots and checks repeat every two: an even count, so a tile meets the next)
      const gloss = Math.max(0, Math.min(1, Number.isFinite(k.gloss) ? k.gloss : .3)), fine = O.fbm(O.scale(p, 16), 64, 2, 31);
      const q = O.scale(p, n / 4), fx = O.sub(O.fract(O.x(q)), .5), fy = O.sub(O.fract(O.y(q)), .5);
      let col = k.colour, metal = O.num(0), rough = O.num(.85 - gloss * .6), h = O.num(.5);
      if (kind === 0) {   // camo: blotches of three colours over the ground, edges a little ragged
        const lay = (s, t) => O.smooth(t - .015, t + .015, O.add(O.fbm(O.scale(p, 1), 4, 4, s), O.mul(O.sub(fine, .5), .04)));
        col = O.mixc(O.mixc(O.mixc(col, k.a, lay(5, .5)), k.b, lay(6, .56)), k.c, lay(7, .6));
      } else if (kind === 1) {   // dots in rows, every other row set half across
        const gx = O.sub(O.fract(O.add(O.x(q), O.mul(O.step(.5, O.fract(O.mul(O.y(q), .5))), .5))), .5);
        const dot = O.sub(1, O.smooth(.2, .23, O.sqrt(O.add(O.mul(gx, gx), O.mul(fy, fy)))));
        col = O.mixc(col, k.a, dot); h = O.add(.5, O.mul(dot, .04));
      } else if (kind === 2) {   // checks
        const ck = O.abs(O.sub(O.step(.5, O.fract(O.mul(O.x(q), .5))), O.step(.5, O.fract(O.mul(O.y(q), .5)))));
        col = O.mixc(col, k.a, ck);
      } else if (kind === 3 || kind === 9) {   // tartan and gingham: bands both ways, crossing darker; tartan a thin line too
        const band = v => O.sub(1, O.smooth(kind === 9 ? .22 : .16, kind === 9 ? .25 : .19, O.abs(v))), bx = band(fx), by = band(fy);
        if (kind === 9) col = O.mixc(O.mixc(col, k.a, O.mul(O.add(bx, by), .5)), k.a, O.mul(O.mul(bx, by), 1));
        else {
          const thin = O.max(O.sub(1, O.smooth(.02, .035, O.abs(O.sub(O.abs(fx), .38)))), O.sub(1, O.smooth(.02, .035, O.abs(O.sub(O.abs(fy), .38)))));
          col = O.mixc(O.mixc(O.mixc(col, k.a, O.mul(O.add(bx, by), .55)), k.b, O.mul(O.mul(bx, by), .7)), k.c, thin);
        }
        col = O.mulc(col, O.add(.9, O.mul(O.fract(O.mul(O.add(O.x(p), O.y(p)), 48)), .14)));   // (the twill's fine diagonal)
      } else if (kind === 4) {   // leopard: rosettes over a tan ground
        const c1 = O.cells(O.scale(p, n / 2), n * 2, 41, .85), wob = O.mul(O.sub(O.fbm(O.scale(p, 8), 32, 2, 43), .5), .16);
        const r = O.add(c1.d, wob), ring = O.mul(O.sub(1, O.smooth(.3, .36, r)), O.smooth(.17, .23, r)), mid = O.sub(1, O.smooth(.15, .2, r));
        const broken = O.step(.32, O.fbm(O.scale(p, 6), 24, 2, 44));
        col = O.mixc(O.mixc(col, k.b, mid), k.a, O.mul(ring, broken));
      } else if (kind === 5 || kind === 6) {   // zebra and tiger: stripes across, bent by noise; tiger's thinner, broken
        const warp = O.add(O.mul(O.fbm(O.scale(p, .5), 2, 2, 51), 1.3), O.mul(O.fbm(O.scale(p, 2), 8, 2, 53), .22)), t = O.fract(O.add(O.mul(O.y(p), n / 4), warp));
        let m = O.sub(1, O.smooth(kind === 5 ? .26 : .14, kind === 5 ? .3 : .18, O.abs(O.sub(t, .5))));
        if (kind === 6) m = O.mul(m, O.step(.38, O.fbm(O.scale(p, 3), 12, 2, 52)));
        col = O.mixc(col, k.a, m);
      } else if (kind === 7) {   // rainbow: bands of red, orange, yellow, green, blue, violet down it
        const t = O.fract(O.mul(O.y(p), n / 4)), hue = ['#d8302e', '#ec8a24', '#f0d23a', '#3aa852', '#2a6ad8', '#7a3ab8'].map(c => O.rgb(c));
        col = hue[0]; for (let i = 1; i < 6; i++) col = O.mixc(col, hue[i], O.step(i / 6, t));
      } else if (kind === 8) {   // glitter: flakes that catch the light, metal and smooth, over the ground
        const f = O.cells(O.scale(p, 24), 96, 61, .95), flake = O.mul(O.step(.55, f.id), O.sub(1, O.smooth(.18, .3, f.d)));
        col = O.mixc(O.mulc(col, .8), O.mulc(k.colour, 1.6), O.mul(flake, O.add(.4, O.mul(f.id, .6))));
        metal = O.mul(flake, .9); rough = O.sub(.5, O.mul(flake, .35));
      }
      return { col: O.mulc(col, O.add(.95, O.mul(fine, .08))), rough, metal, h };
    },
  },
};
export const NAMES = Object.keys(RECIPES);
/** The recipes the network knows, in the order it was taught (a recipe only words pick is not one of them). */
export const NET_NAMES = NAMES.filter(n => !RECIPES[n].words);
