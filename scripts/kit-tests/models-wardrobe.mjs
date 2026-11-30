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
console.log('models-wardrobe: ok');
