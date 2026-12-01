// Kit test part "models-wardrobe": node scripts/kit-test.mjs models-wardrobe   (every part: npm run kit-test)
// gs.models.human.street (human-wardrobe.js): people dressed as a town's pavements have them, and the jackets, hoodies and jeans they wear.
import assert from 'node:assert/strict';

const { streetFolk } = await import('../../src/kit/models/human-wardrobe.js'), { sculpt, JACKETS } = await import('../../src/kit/models/human-shapes.js');
// the same seed is the same person; a game's own options win
assert.deepEqual(streetFolk(7), streetFolk(7), 'a seed is one person');
assert.equal(streetFolk(7, { sex: 'f' }).sex, 'f'); assert.equal(streetFolk(7, { look: 'clean' }).look, 'clean');
assert.ok(!streetFolk(7, { jacket: 0, smart: 0 }).outfit.jacket, 'jacket: 0, no jacket');
// a street's worth of them is varied: tees and hoodies, jeans mostly, every kind of jacket, trainers mostly
const n = {}, count = k => { n[k] = (n[k] || 0) + 1; };
for (let i = 0; i < 400; i++) { const o = streetFolk(i), f = o.outfit; count(f.top.kind); count(f.legs.kind); count(f.feet.kind); count('jacket:' + (f.jacket?.kind ?? 'none')); count(o.sex);
  assert.ok(o.age >= 18 && o.age <= 70, 'an adult: ' + o.age); assert.ok(/^#[0-9a-f]{6}$/.test(f.top.colour) && /^#[0-9a-f]{6}$/.test(f.legs.colour), 'colours'); if (f.jacket) assert.ok(JACKETS[f.jacket.kind], f.jacket.kind); }
assert.ok(n.tee > 120 && n.hoodie > 60 && n.jeans > 180 && n.trainers > 200, 'tees, hoodies, jeans, trainers: ' + JSON.stringify(n));
for (const k of Object.keys(JACKETS)) assert.ok(n['jacket:' + k] > 4, 'some wear a ' + k + ' jacket: ' + JSON.stringify(n));
assert.ok(n.m > 150 && n.f > 150, 'men and women');

// a jacket's sculpt: nothing of its collar round the front of the throat between its two open fronts (a stand collar was once kept there and
// cut away at the sides: a ring round the throat), and its trunk is in budget
const build = { shoulders: 1, chest: 1, waist: 1, hips: 1, limbs: 1, bust: 0, neck: .92 };
for (const kind of Object.keys(JACKETS)) {
  const a = { build, top: { kind: 'tee', sleeves: 'short', collar: false }, legs: { kind: 'jeans' }, feet: { kind: 'trainers' }, jacket: { kind }, belt: 0, web: 0, extras: {}, scarf: 0 };
  const c = sculpt({ kind: 'collar', a }), P = c.P; let front = 0;
  for (let i = 0; i < P.length; i += 3) if (P[i + 2] > .05 && Math.abs(P[i]) < .025 && P[i + 1] < 1.52) front++;
  assert.equal(front, 0, `${kind}: its collar is open at the throat (${front} points across it)`);
  assert.ok(c.I[0].length > 300, kind + ': it has a collar');
  const t = sculpt({ kind: 'trunk', a }); assert.ok(t.I[0].length / 3 < 260000, `${kind}: trunk ${t.I[0].length / 3} triangles`);
}
// a hoodie's collar: the hood lies on the back (behind the neck, below its foot), the drawstrings hang down the chest
{
  const a = { build, top: { kind: 'hoodie', sleeves: 'long', collar: false }, legs: { kind: 'jeans' }, feet: { kind: 'trainers' }, belt: 0, web: 0, extras: {}, scarf: 0 };
  const c = sculpt({ kind: 'collar', a }), P = c.P; let back = 0, chest = 0;
  for (let i = 0; i < P.length; i += 3) { if (P[i + 2] < -.1 && P[i + 1] < 1.45) back++; if (P[i + 2] > .1 && P[i + 1] < 1.4) chest++; }
  assert.ok(back > 100 && chest > 20, `the hood on the back (${back}) and the strings on the chest (${chest})`);
}
// layers kept apart, measured on the shapes themselves (seconds, no meshing): a T-shirt's or a hoodie's skirt over the jeans at the seat (the
// jeans once came through it at the back in dark patches), and a jacket over whatever top is under it, round the back and sides from its hem
// to the chest (a blouse once showed in a ragged strip above a leather jacket's band, a hoodie through a bomber's rib hem)
{ const F = await import('../../src/kit/models/field.js'); await F.thinReady;
  const { trunkShapes, jobsFor } = await import('../../src/kit/models/human-shapes.js'), { human, specOf } = await import('../../src/kit/models/human.js');
  const { LOOSE } = await import('../../src/kit/models/human-body.js'), seen = new Set();
  for (const seed of [0, 1, 4, 8, 11, 13, 33, 35, 36, 37, 43, 50]) {
    const sp = specOf(human.street(seed)), job = jobsFor(sp).find(j => j.kind === 'trunk'), S = trunkShapes(job.a), parts = F.ready(S);
    const of = f => parts.filter((p, i) => !p.cut && !p.ghost && f(p, S[i])), hit = (l, x, y, z) => l.some(p => p.d(x, y, z) <= 0), who = `street ${seed} (${sp.top.kind}, ${sp.legs.kind}, ${sp.jacket?.kind ?? 'no jacket'})`;
    seen.add(sp.top.kind + '/' + (sp.jacket?.kind ?? '-'));
    if (LOOSE[sp.top.kind]) { const cover = of((p, s) => (p.slot === 'top' || p.slot === 'jacket') && !s.band && !s.patch), legs = of((p, s) => p.slot === 'legs' && !s.paint);
      const back = (l, x, y) => { let z0 = null; for (let z = -.06; z >= -.3; z -= .0005) if (hit(l, x, y, z)) z0 = z; return z0; };
      let least = 9; for (let y = .915; y <= 1.0; y += .01) for (let x = 0; x <= .14; x += .02) { const t = back(cover, x, y), l = back(legs, x, y); if (t != null && l != null) least = Math.min(least, l - t); }
      assert.ok(least > .005, `${who}: the top over the jeans at the seat by ${(least * 1000).toFixed(1)} mm`); }
    if (sp.jacket) { const J = of(p => p.slot === 'jacket'), T = of(p => p.slot === 'top');
      const out = (l, y, a) => { let r = null; for (let t = .03; t <= .3; t += .0005) if (hit(l, t * Math.sin(a), y, -t * Math.cos(a))) r = t; return r; };
      let least = 9, at = ''; for (let y = .96; y <= 1.2; y += .02) for (let a = 0; a <= 2.1; a += Math.PI / 12) { const j = out(J, y, a), t = out(T, y, a); if (j != null && t != null && j - t < least) { least = j - t; at = `${(a * 57.3).toFixed(0)}° round from the back, ${y.toFixed(2)} m up`; } }
      assert.ok(least > .0025, `${who}: the jacket over the top by ${(least * 1000).toFixed(1)} mm at its closest (${at})`); }
  }
  for (const k of ['tee/-', 'hoodie/-', 'tee/leather', 'hoodie/leather', 'hoodie/bomber', 'blouse/bomber', 'tee/denim', 'shirt/blazer']) assert.ok(seen.has(k), 'measured ' + k + ': ' + [...seen]);
}
console.log('models-wardrobe: ok');
