// Kit test part "models-groom": node scripts/kit-test.mjs models-groom   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// The two corners of each ribbon must keep the same colours and bones
// as when shaded separately, including a grey hair and facial hair.
{
  const { strandsOn } = await import('../../src/kit/models/human-strands.js');
  const person = { off: 0, hair: [.3, .2, .1], beard: [.5, .4, .3], grey: .1,
    SI: [2, 4, 6, 8, 3, 5, 7, 9], SW: [.4, .3, .2, .1, .7, .3, 0, 0] };
  const st = { at: [1, 1, 0, 0, 0], pig: [54, 54, 5, 5, 222], dim: [180, 180, 200, 200, 120],
    face: [0, 0, 0, 0, 1], U: [0, .7, 0, .7, 0, .4, 0, .4, 0, 1] };
  const joined = strandsOn(st, person);
  for (let i = 0; i < st.at.length; i++) {
    const one = strandsOn(Object.fromEntries(Object.entries(st).map(([k, a]) => [k, k === 'U' ? a.slice(i * 2, i * 2 + 2) : [a[i]]])), person);
    for (const [k, a] of Object.entries(one)) assert.deepEqual(joined[k].slice(i * a.length, (i + 1) * a.length), a);
  }
}

// a real face's grown hair (human-groom.js): guide hairs from roots in the scalp inside the hairline, each walked the way its style is
// combed, falling as hair falls and resting on the head and the shoulders; the hair's body is their locks melted together
{
  const F = await import('../../src/kit/models/field.js'); await F.thinReady;
  const HH = await import('../../src/kit/models/human-head.js'), GR = await import('../../src/kit/models/human-groom.js'), { HC } = HH;
  // a plain head to grow it on: a round skull and a neck (the real one is a face's own shape, as slow to make as a face)
  const ball = (x, y, z) => { const qx = x / .078, qy = (y - HC[1] - .02) / .11, qz = (z - HC[2] + .01) / .098; return (Math.hypot(qx, qy, qz) - 1) * .078; };
  const neck = (x, y, z) => Math.hypot(x, z - HC[2] + .02) - .055 + Math.max(0, y - HC[1] + .06) * 2, d = (x, y, z) => Math.min(ball(x, y, z), neck(x, y, z));
  const grow = (style, fem, seed = 5) => GR.groomOf({ d, line: HH.outside(fem ? HH.LINE_F : HH.LINE_M), HC, style, fem, seed });
  const body = g => g.guides.filter(q => !q.fine), fine = g => g.guides.filter(q => q.fine), tip = q => q.p[q.p.length - 1];
  const mean = l => l.reduce((a, v) => a + v, 0) / (l.length || 1);

  // ---- long hair: hundreds of guides and the hairline's fine hairs; none inside the head; it hangs to about the shoulders, straight down at its ends
  { const g = grow('long', true), B = body(g), Fn = fine(g);
    assert.ok(B.length > 350 && B.length < 1200 && Fn.length > 200, `long hair: ${B.length} guide hairs and ${Fn.length} fine ones at the hairline`);
    let deep = 0, pts = 0; for (const q of g.guides) for (const p of q.p) { pts++; if (d(p[0], p[1], p[2]) < -.0015) deep++; }
    assert.ok(deep === 0, `no hair runs through the head: ${deep} of ${pts} points more than 1.5 mm inside it`);
    const roots = B.map(q => HH.outside(HH.LINE_F)(q.root[0], q.root[1], q.root[2]));
    assert.ok(roots.every(e => e < 0), `every root is inside the hairline (the furthest out ${Math.max(...roots).toFixed(4)})`);
    const ends = B.filter(q => q.root[1] > HC[1] + .05).map(q => tip(q)[1] - HC[1]), down = B.filter(q => q.len > .15).map(q => { const a = q.p[q.p.length - 3], b = tip(q), l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); return (a[1] - b[1]) / l; });
    assert.ok(mean(ends) < -.14 && mean(ends) > -.27 && Math.min(...ends) > -.34, `the hair from the top of the head ends about the shoulders: ${mean(ends).toFixed(3)} m from the middle of the head on average, the lowest ${Math.min(...ends).toFixed(3)}`);
    assert.ok(mean(down) > .8, `it hangs: its ends point ${mean(down).toFixed(2)} of the way straight down`);
    // (the face is kept clear: no hair across the eyes, the nose or the mouth)
    let across = 0; for (const q of B) for (const p of q.p) if (Math.abs(p[0]) < .04 && p[2] > HC[2] + .07 && p[1] < HC[1] + .03 && p[1] > HC[1] - .1) across++;
    assert.ok(across === 0, `no hair across the face: ${across} points`);
    // (a parting: the hair on each side of it lies to its own side)
    const wrong = B.filter(q => q.root[1] > HC[1] + .07 && q.root[2] > HC[2] - .04 && Math.abs(q.root[0] - g.partX) > .01 && Math.sign(tip(q)[0] - q.root[0]) !== Math.sign(q.root[0] - g.partX)).length;
    assert.ok(wrong === 0, `away from the parting on both sides: ${wrong} locks cross it`);
    // (each lock has a radius along it: none at the root, full along it, thinner for the locks rooted by the hairline; the fine hairs are short)
    assert.ok(B.every(q => q.r.length === q.p.length && q.r[0] < .001 && Math.max(...q.r) < .012 && (q.edge > .05 || Math.max(...q.r) > .003)) && mean(Fn.map(q => q.len)) < .05, `locks ${(mean(B.map(q => Math.max(...q.r))) * 1000).toFixed(1)} mm in radius, the fine hairs ${(mean(Fn.map(q => q.len)) * 1000).toFixed(0)} mm long`);
    // the same hair for the same head, another for another seed
    const again = grow('long', true), other = grow('long', true, 9);
    assert.ok(again.guides.length === g.guides.length && again.guides.every((q, i) => q.p.length === g.guides[i].p.length && q.p[q.p.length - 1][1] === tip(g.guides[i])[1]), 'the same hair grows on the same head every time');
    assert.ok(other.guides.length !== g.guides.length || other.guides.some((q, i) => tip(q)[1] !== tip(g.guides[i])[1]), 'another seed, another head of hair');

    // ---- its body: inside it along a lock, nothing far from the hair, cut off at the line where the body ends (below it strands alone)
    const b = GR.groomBody(g), q = B.find(q => q.len > .2 && q.body > .15), k = q.s.findIndex(v => v > .1);
    assert.ok(b.field(q.p[k][0], q.p[k][1], q.p[k][2]) < 0 && b.field(0, HC[1] + .3, 0) > 0 && b.field(.3, HC[1], 0) > 0, 'the body: a point on a lock is inside it, points off the head are not');
    const low = B.map(q => tip(q)).filter(p => p[1] < HC[1] - .19), under = low.filter(p => b.field(p[0], p[1], p[2]) < 0).length;
    assert.ok(low.length > 20 && under === 0, `the body ends above the hairs' ends: ${under} of the ${low.length} lowest tips are inside it`);
    // (and its body reaches near the ends, dissolving over its last few centimetres (g.hem, human.js): ended well above them, long hair's last
    // hand's width had been strands alone, a lighter band under a hard line)
    const longEnds = B.filter(q => q.len > .2).map(q => tip(q)[1]), gap = g.hem ? g.hem[0] - mean(longEnds) : 1;
    assert.ok(g.hem && gap < .025 && g.hem[2] <= .06, `the body ends ${(gap * 100).toFixed(1)} cm above the long locks' ends on average and dissolves over its last ${g.hem ? (g.hem[2] * 100).toFixed(0) : '?'} cm`);
    assert.ok(b.lo.every((v, a) => v < b.hi[a]) && b.hi[1] - b.lo[1] > .25 && typeof g.field === 'function', 'its box holds the hair, and the groom keeps the body for its strands');
  }
  // ---- a bob ends at the jaw; a man's short hair is short, shorter down the sides, and lies along the head
  { const g = grow('short', true), ends = body(g).filter(q => q.root[1] > HC[1] + .05).map(q => tip(q)[1] - HC[1]);
    assert.ok(g.style === 'bob' && mean(ends) < -.04 && mean(ends) > -.13, `a bob to the jaw: its ends ${mean(ends).toFixed(3)} m from the middle of the head`); }
  { const g = grow('short', false), B = body(g), top = B.filter(q => q.root[1] > HC[1] + .09), side = B.filter(q => q.root[1] < HC[1] + .04);
    assert.ok(g.style === 'short' && B.every(q => q.len < .075) && mean(top.map(q => q.len)) > mean(side.map(q => q.len)) * 1.7, `a man's short hair: ${(mean(top.map(q => q.len)) * 100).toFixed(1)} cm on top, ${(mean(side.map(q => q.len)) * 100).toFixed(1)} cm at the sides`);
    const off = []; for (const q of B) off.push(d(...tip(q))); assert.ok(mean(off) < .012, `it lies along the head: its tips ${(mean(off) * 1000).toFixed(1)} mm off it on average`); }
  // ---- a bun: drawn back to it from all round
  { const g = grow('bun', true), B = body(g), BUN = [0, HC[1] + .03, HC[2] - .1], far = B.filter(q => q.len > .03 && Math.hypot(tip(q)[0] - BUN[0], tip(q)[1] - BUN[1], tip(q)[2] - BUN[2]) > .06).length;
    assert.ok(far < B.length * .12, `a bun: ${far} of ${B.length} locks end away from it`); }
  // ---- a ponytail: every lock goes to the tie at the back of the head, through it, and hangs on as the tail below it
  { const g = GR.groomOf({ d, line: HH.outside(HH.LINE_F), HC, style: 'ponytail', fem: true, seed: 5 }), B = body(g), TIE = g.tie;
    const through = B.filter(q => q.p.some(p => Math.hypot(p[0] - TIE[0], p[1] - TIE[1], p[2] - TIE[2]) < .016)).length, hang = B.filter(q => tip(q)[1] < TIE[1] - .08 && tip(q)[2] < HC[2] - .08).length;
    assert.ok(B.length > 200 && through === B.length && hang > B.length * .6, `a ponytail: ${through} of ${B.length} locks through the tie, ${hang} hanging well below it`); }
  // ---- curls: each lock a ringlet (it goes round its own line: its path is longer than the way from its root to its end)
  { const g = GR.groomOf({ d, line: HH.outside(HH.LINE_F), HC, style: 'curly', fem: true, seed: 5, curl: .7 }), B = body(g).filter(q => q.len > .1);
    const along = q => q.p.reduce((a, p, i) => i ? a + Math.hypot(p[0] - q.p[i - 1][0], p[1] - q.p[i - 1][1], p[2] - q.p[i - 1][2]) : 0, 0);
    const straight = GR.groomOf({ d, line: HH.outside(HH.LINE_F), HC, style: 'curly', fem: true, seed: 5, curl: 0 }), ratio = l => mean(body(l).filter(q => q.len > .1).map(q => along(q) / q.len));
    const wind = ratio(g) / ratio(straight);
    assert.ok(B.length > 150 && wind > 1.3, `curls: ${B.length} long locks, each ${wind.toFixed(2)}x as long along it as the same lock uncurled`); }
  // ---- an Afro: straight out from the scalp in every way to a round, the body's outside that round (not the locks' rounded ends)
  { const g = grow('afro', false), B = body(g), AF = g.S.afro, out = p => Math.hypot((p[0] - HC[0] - AF[0]) / AF[3], (p[1] - HC[1] - AF[1]) / AF[4], (p[2] - HC[2] - AF[2]) / AF[5]);
    const ends = B.filter(q => q.root[1] > HC[1] + .04).map(q => out(tip(q))), b = GR.groomBody(g);
    assert.ok(B.length > 200 && mean(ends) > .9 && mean(ends) < 1.08, `an Afro: ${B.length} locks, those from the top ending ${mean(ends).toFixed(2)} of the way to its round`);
    let bumps = 0, n = 0; for (let i = 0; i < 200; i++) { const a = i * 2.399, t = .25 + .5 * ((i * .618) % 1), dx = Math.cos(a) * Math.sin(t * Math.PI), dy = Math.cos(t * Math.PI), dz = Math.sin(a) * Math.sin(t * Math.PI);
      if (dy < .2) continue; n++; const at = r => b.field(HC[0] + AF[0] + dx * AF[3] * r, HC[1] + AF[1] + dy * AF[4] * r, HC[2] + AF[2] + dz * AF[5] * r); if (at(1.02) < 0) bumps++; }
    assert.ok(n > 40 && bumps === 0, `its body is inside its round: ${bumps} of ${n} points just outside it are in it`); }
  // ---- the styles a groom knows; another style has none
  assert.ok(['long', 'short', 'bun', 'ponytail', 'curly', 'afro'].every(k => GR.GROOMS.has(k)) && !GR.GROOMS.has('bald'), 'long, short, bun, ponytail, curly and afro are grown; no other');
  console.log('  gs.models: grown hair (guide hairs from roots inside the hairline, fallen to the shoulders and resting on the head; a parting, a clear face; a bob, a man\'s short hair, a bun, a ponytail, curls, an Afro; the body of its locks) ok');
}
