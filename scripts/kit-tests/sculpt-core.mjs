// Kit test part "sculpt-core": node scripts/kit-test.mjs sculpt-core   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// The sculptor's measuring in WebAssembly (src/kit/models/sculpt-core.c): it must give the meshes field.js's JavaScript gives, to the last
// bit, for every kind of shape and every way of wrapping one, and people sculpted one after another (memory is reused between them, so a
// sum that leaves something unwritten shows only then). And its bytes must be built from the C as it is now.
{
  // (named here so `npm run kit-test -- --changed` runs this part when only the C changed)
  const fs = await import('node:fs'); assert.ok(fs.existsSync(new URL('../../src/kit/models/sculpt-core.c', import.meta.url)), 'the C is there');
  const { MODULES, sourceHash, builtHash } = await import('../build-wasm.mjs');
  for (const m of MODULES) assert.equal(builtHash(m.out), sourceHash(m.src), `${m.out} is built from ${m.src} as it is now (node scripts/build-wasm.mjs)`);

  const C = await import('../../src/kit/models/sculpt-core.js'), F = await import('../../src/kit/models/field.js');
  assert.equal(await C.coreReady, true, 'the WebAssembly measure starts in Node'); await F.thinReady;
  const X = C.core();

  // ---- compare against the exact JavaScript used when Wasm isn't available. Some hosts
  // contract the multiply and add in atan2, so track the native result independently.
  const { sculptAtan2, sculptHypot2, sculptHypot3, SCULPT_MATH } = await import('../../src/kit/models/sculpt-math.js');
  assert.ok(F.stamp().includes(SCULPT_MATH), 'a different reference invalidates saved meshes');
  assert.equal(sculptAtan2(10609.509128104968, 49510.01265651526), .21109759523282262, 'separate rounding of the final multiply and add');
  {
    let s = 12345; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const v = () => { const k = rnd(); return k < .04 ? 0 : k < .06 ? -0 : (rnd() - .5) * 10 ** (rnd() * 36 - 18); };
    let bad = 0, nativeAngles = 0, nativeLengths = 0;
    const compare = (a, b, c) => {
      const angle = X.atan2_(a, b), h2 = X.hypot2_(a, b), h3 = X.hypot3_(a, b, c);
      if (!Object.is(angle, sculptAtan2(a, b))) bad++;
      if (!Object.is(h2, sculptHypot2(a, b)) || !Object.is(h3, sculptHypot3(a, b, c))) bad++;
      if (!Object.is(angle, Math.atan2(a, b))) nativeAngles++;
      if (!Object.is(h2, Math.hypot(a, b)) || !Object.is(h3, Math.hypot(a, b, c))) nativeLengths++;
    };
    for (let i = 0; i < 300000; i++) {
      const a = v(), b = v(), c = v();
      compare(a, b, c);
      const q = 10 ** (rnd() * 24 - 2), x = (rnd() - .5) * q, y = (rnd() - .5) * q, z = (rnd() - .5) * q;
      if (!Object.is(X.lumps(x, y, z), F.lumps(x, y, z))) bad++;
    }
    for (const [a, b, c] of [[NaN, 1, 2], [Infinity, NaN, 0], [-Infinity, 2, 3], [1e308, 1e308, 1e308], [5e-324, 0, -0], [2 ** 62, 2 ** 63, -(2 ** 64)]]) {
      compare(a, b, c);
      if (!Object.is(X.lumps(a, b, c), F.lumps(a, b, c))) bad++;
    }
    console.log('host math differences over seeded inputs: atan2', nativeAngles, 'hypot', nativeLengths);
    const edges = [NaN, Infinity, -Infinity, 0, -0, 5e-324, -5e-324, .4375, .6875, 1, 1.1875, 2.4375, 2 ** -27, 2 ** -60, 2 ** 60, 2 ** 61, 2 ** 66, Number.MAX_VALUE];
    for (const a of edges) for (const b of edges) for (const c of edges) { compare(a, b, c); compare(-a, -b, -c); }
    assert.equal(bad, 0, 'atan2, hypot and lumps agree between the JavaScript and Wasm sculptors to the last bit');
  }

  const same = (a, b, path = '') => {
    if (a === b) return null;
    if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
      if (a.length !== b.length) return `${path}: ${a.length} numbers, ${b.length} in JavaScript`;
      for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return `${path}[${i}]: ${a[i]}, ${b[i]} in JavaScript`;
      return null;
    }
    if (typeof a === 'function' || typeof b === 'function') return null;
    if (a && b && typeof a === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const r = same(a[k], b[k], path + '.' + k); if (r) return r; } return null; }
    return Object.is(a, b) ? null : `${path}: ${a}, ${b} in JavaScript`;
  };
  const both = (make, what) => {
    C.useCore(true); const w = make(); C.useCore(false); const j = make(); C.useCore(true);
    const d = same(w, j); assert.equal(d, null, `${what}: the same in WebAssembly as in JavaScript (${d})`);
    return w;
  };

  // ---- every kind of shape and every way of wrapping one, melted, carved, painted and lined, in one mesh
  {
    const body = new F.Loft([[0, .12, .1, 0, 0, 2, .06, 3], [.15, .16, .12, .01, 0, 2.5, .08, 3], [.3, .18, .13, .02, 0, 3, .09, 2.5], [.45, .15, .11, .01, 0, 2.2, .07, 2], [.6, .08, .07, 0, 0, 2, .05, 2]]);
    const shapes = [
      { loft: body, lumpy: [.03, .002], slot: 'cloth' },
      { band: body, y: [.2, .26], out: .006, stitch: true, slot: 'belt' },
      { band: body, y: [.4, .44], th: [-1, 1.2], slot: 'trim', stitch: 'seam' },
      { patch: body, at: [.4, .32], size: [.07, .09], turn: .2, round: .01, out: .004, stitch: true, slot: 'pocket' },
      { ball: .06, at: [0, .68, 0], folds: (x, y, z) => .002 * Math.sin(x * 90) * Math.cos(y * 70), foldMax: .002 },
      { ball: [.03, .05, .04], at: [.12, .5, .02], rot: [.3, .2, .1], mirror: true, blend: .02 },
      { box: [.05, .08, .04], round: .01, at: [0, .1, .11], rot: [.1, .4, 0], space: { at: [0, .1, .1], rot: [.2, 0, .1] }, slot: 'buckle' },
      { taper: [[.15, .45, 0], [.3, .2, .02]], r: [.03, .022], flip: true },
      { rod: [[-.1, .05, -.08], [.1, .05, -.08]], r: .015, round: .004 },
      { torus: [.05, .012], at: [0, .58, 0], rot: [.2, 0, 0], blend: .004 },
      { ball: .05, at: [0, .3, -.12], shell: .01, clip: [[0, 0, -1], .1, .006] },
      { box: [.04, .04, .04], at: [-.17, .3, 0], grow: (x, y, z) => .004 * Math.sin(y * 40), growMax: .005 },
      { ball: .02, at: [.05, .35, .13], cut: true, slot: 'hole' },
      { ball: .03, at: [-.05, .15, .12], paint: true, slot: 'badge', over: 'cloth' },
      { ball: .05, at: [0, .7, .05], ghost: true },
      { field: (x, y, z) => Math.hypot(x - .2, y - .1, z) - .03, m: (x, y, z) => y - .1, lo: [.15, .05, -.05], hi: [.25, .15, .05], slot: 'blob' },
    ];
    const lines = [{ m: (x, y, z) => x - .02 * Math.sin(y * 20), along: (x, y, z) => y, lo: [-.2, 0, -.2], hi: [.2, .6, .2], kind: 1 }];
    const pick = ({ P, N, I, own, ride, ao, n, line }) => ({ P, N, I, own, ride, ao, n, line });   // (not its shapes made ready, nor how long it took)
    const m = both(() => pick(F.mesh(shapes, { cell: .006, lines, keep: .5 })), 'a mesh of every kind of shape');
    assert.ok(m.n > 2000 && m.I.length > 6000, `the mesh has a surface (${m.n} points)`);
  }

  // ---- people: pieces sculpted one after another, as a game's workers do (a woman with a bob, a real face, a cap and jacket, an Afro and a beard)
  {
    const HS = await import('../../src/kit/models/human-shapes.js'), { gnmReady } = await import('../../src/kit/models/human-gnm.js'); await gnmReady();
    const build = { shoulders: 1, chest: 1, waist: 1, hips: 1, limbs: 1, bust: 0, neck: .92 }, face = { jaw: 1, chin: 1, brow: .82, nose: 1, lips: 1, cheeks: 1, eyes: 1, soft: 0 };
    const base = { build, top: { kind: 'shirt', colour: '#3a6ea5', sleeves: 'long', pockets: 0, buttons: null, collar: false }, legs: { kind: 'trousers', colour: '#2b2b38' }, feet: { kind: 'shoes', colour: '#1a1a1a' }, face, hat: null, belt: null, web: null, extras: {}, pack: null, gear: [], armour: null, hands: 'open', gloves: null, hair: '#3b2a1a', hairStyle: 'short', curl: 0, moustache: false, beard: 0, fem: false, tall: 1 };
    const real = { ...base, fem: true, hairStyle: 'bun', build: { shoulders: .878, chest: .934, waist: .949, hips: 1.091, limbs: .901, bust: 1.094, neck: .888, belly: .059, muscle: .219 },
      face: { jaw: .9471, chin: .895, brow: .6875, nose: .9392, lips: .9971, cheeks: 1.0338, eyes: 1, soft: 1, real: 1, es: 1, age: 64, fat: .6465, noseW: 1.0348, bridge: .934, tip: .0774, tilt: 0, lidFold: .4956, faceW: .9812, ears: 1.0341, asym: .8872, aseed: 8.39, freckles: 0, kin: { 'middle-eastern': 1 },
        gnm: { c: [.445, -.881, .367, .482, -1.05, -.127, .786, 1.007, -.952, -.563, -.643, -.847, -.511, .65, .29, -1.007, -2.204, 1.158, -.383, 1.141, 1.168, .267, .716, .382, .503, .202, .383, .096, -1.45, -.401, -1.145, 2.268],
          eye: [.03122, 0, .0733], rim: { cx: .03245, cy: -.00257, w: .01375, ang: .0202, hu: .00602, hl: .00373 }, lip: { half: .02341, line: [-.07194, -.07193, -.0721, -.07265, -.07358, -.07434, -.07468], up: [-.06489, -.06407, -.06424, -.06638, -.06964, -.0716, -.07307], dn: [-.08154, -.08153, -.08126, -.08032, -.07879, -.07751, -.07643] }, nose: [.02151, -.04144, .09271] } } };
    const people = [{ ...base, fem: true, hairStyle: 'bob', face: { ...face, soft: 1 } }, real, { ...base, top: { ...base.top, kind: 'jacket', collar: null }, hat: { kind: 'cap' } }, { ...base, hairStyle: 'afro', beard: .6 }];
    const jobs = []; for (const sp of people) for (const j of HS.jobsFor(sp)) if (['head', 'trunk', 'hat'].includes(j.kind) && !jobs.some(k => k.key === j.key)) jobs.push(j);
    const run = () => jobs.map(j => HS.sculpt(j));
    C.useCore(true); const w = run(); C.useCore(false); const js = run(); C.useCore(true);
    jobs.forEach((j, i) => { const d = same(w[i], js[i]); assert.equal(d, null, `a person's ${j.kind} (${i + 1} of ${jobs.length}): the same in WebAssembly as in JavaScript (${d})`); });
    assert.ok(jobs.length >= 8, `${jobs.length} pieces of people compared`);
  }

  // ---- a creature sculpted with its grid measured in parts (on several workers at once: creature.js) is the same piece, to the bit
  {
    const CS = await import('../../src/kit/models/creature-shapes.js');
    for (const like of ['horse', 'dragon', 'mouse']) {
      const pl = CS.planOf({ like }), job = { gen: pl.gen, p: pl.p, detail: pl.detail }, whole = CS.sculpt(job);
      for (const of of [2, 3, 7]) {
        const parts = Array.from({ length: of }, (_, k) => CS.gridPartOfPlan(job, k, of)), L = parts.map(q => q.nearB), nearB = new Int32Array(L.reduce((a, q) => a + q.length, 0));
        let o = 0; for (const q of L) { nearB.set(q, o); o += q.length; }
        const d = same(CS.sculpt(job, { parts, nearB }), whole); assert.equal(d, null, `a ${like} with its grid in ${of} parts: the same as in one (${d})`);
      }
    }
  }
}
