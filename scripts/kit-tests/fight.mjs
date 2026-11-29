// Kit test part "fight": node scripts/kit-test.mjs fight   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { Reader, Fighter, clash } = await import('../../src/kit/fight.js');
  const F = 1 / 60, r = new Reader(), step = (x, y, b = {}, n = 2, facing = 1) => { for (let i = 0; i < n; i++) r.feed(x, y, b, F, facing); };
  step(0, -1); step(1, -1); step(1, 0); step(1, 0, { P: true }); assert.ok(r.did('236P'), 'quarter circle forward');
  step(0, 0, { P: false }, 2); assert.equal(r.did('236P'), false, 'the press was taken');
  step(0, 0, {}, 40); step(0, -1); step(-1, -1); step(-1, 0, {}, 2, 1); step(-1, 0, { P: true }, 1, 1); assert.equal(r.did('236P'), false, 'the wrong way round');
  step(0, 0, { P: false }, 40); step(1, 0); step(0, 0); step(1, 0); assert.ok(r.did('66'), 'dash'); step(0, 0, {}, 60); step(1, 0); assert.equal(r.did('66'), false, 'too slow is not a dash');
  step(0, -1, {}, 2, -1); step(-1, -1, {}, 2, -1); step(-1, 0, { K: true }, 2, -1); assert.ok(r.did('236K'), 'forward follows facing');
  step(0, 0, { P: true }, 1); step(0, 0, { P: false }, 5); assert.ok(r.take('P'), 'a press is kept in the buffer'); step(0, 0, { P: true }, 1); step(0, 0, { P: false }, 20); assert.equal(r.take('P'), false, 'and lets go after it');
  const M = { jab: { start: 3, active: 2, recover: 6, hit: [[10, -50, 30, 14]], damage: 4, stun: 12, cancel: ['fb'] }, fb: { start: 10, active: 1, recover: 20, input: '236P' }, low: { start: 2, active: 2, recover: 4, hit: [[10, -10, 30, 10]], low: true } };
  step(0, 0, {}, 30); step(0, -1); step(1, -1); step(1, 0, { P: true }); assert.equal(r.special(M), 'fb');
  const a = new Fighter(M, { x: 0 }), b = new Fighter(M, { x: 40, facing: -1 }); let hits = 0; a.on('hit', () => hits++);
  assert.ok(a.start('jab')); assert.equal(a.start('jab'), false, 'busy'); a.update(F * 2); assert.equal(a.phase, 'start'); assert.equal(clash(a, b), null);
  a.update(F * 1.5); assert.equal(a.phase, 'active'); const h = clash(a, b); assert.ok(h && !h.blocked && b.stun === 12 && hits === 1); assert.equal(clash(a, b), null, 'one hit per move');
  assert.ok(a.stop > 0); a.update(.2); assert.ok(a.canCancel('fb') && a.start('fb'), 'cancel after a hit');
  const e = new Fighter(M, { x: 0 }), g = new Fighter(M, { x: 40, facing: -1 }); g.blocking = true; e.start('jab'); e.update(F * 3.5); assert.ok(clash(e, g).blocked, 'blocked high'); assert.equal(g.stun, 6, 'block stun is half');
  const i = new Fighter(M, { x: 0 }), j = new Fighter(M, { x: 40, facing: -1 }); j.blocking = true; i.start('low'); i.update(F * 2.5); assert.equal(clash(i, j).blocked, false, 'a low hits a standing block');
  for (let k = 0; k < 60; k++) i.update(F); assert.equal(i.phase, 'idle', 'the move ends');
  console.log('fight: motions, dash, facing, buffer, specials, frames, boxes, one hit, hit stop, cancels, block, low ok');
}

// a ready-made opponent for fighting games: it reads its moves' frames, reacts no faster than a person, and learns the player
{
  const { Fighter, Opponent, clash } = await import('../../src/kit/fight.js');
  const { Dial } = await import('../../src/kit/brains.js');
  let seed = 5; const R = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const F = 1 / 60, MOVES = {
    jab: { start: 3, active: 2, recover: 6, hit: [[10, -60, 34, 14]], damage: 4, stun: 12, cancel: ['strong', 'sweep'] },
    strong: { start: 8, active: 3, recover: 16, hit: [[10, -55, 52, 16]], damage: 10, stun: 20, blockStun: 8 },
    sweep: { start: 7, active: 3, recover: 15, hit: [[10, -12, 48, 12]], damage: 7, stun: 18, low: true },
    overhead: { start: 17, active: 2, recover: 14, hit: [[8, -90, 40, 40]], damage: 9, stun: 20, high: true },
  };
  // one frame of thought in a set-up spot: its own fighter on the right, the player on the left, `apart` between them
  const spot = (apart, rnd, set = () => {}, opts = {}) => {
    const p = new Fighter(MOVES, { x: 100, facing: 1 }), c = new Fighter(MOVES, { x: 100 + apart, facing: -1 }), cpu = new Opponent({ skill: 1, rng: () => rnd, name: 'spot', ...opts }).join(c, p);
    set(p, c, cpu); return cpu.think(F);
  };
  const run = (f, n) => { for (let i = 0; i < n; i++) f.update(F); };
  assert.deepEqual(spot(200, .99), { walk: 1, block: false, move: null }, 'far apart: it walks in');
  assert.equal(spot(50, .01).move, 'jab', 'in reach of a player who is not guarding: the jab that leads on to its strong');
  assert.deepEqual(spot(60, .6), { walk: 1, block: false, move: null }, 'a step short of that: it steps in');
  assert.equal(spot(60, .01, p => { p.blocking = true; }).move, 'sweep', 'they guard high: it goes low');
  assert.notEqual(spot(60, .01, p => { p.blocking = true; p.blockLow = true; }).move, 'sweep', 'they guard low: not a sweep');
  assert.equal(spot(50, .01, p => { p.blocking = true; p.blockLow = true; }).move, 'overhead', 'close to a low guard: over the top');
  // it sees a move a reaction time after it began (7 frames at skill 1, 20 at skill 0), and then guards at the right height
  assert.equal(spot(55, .99, p => { p.start('overhead'); run(p, 5); }).block, false, 'a move 5 frames old: not seen yet');
  assert.equal(spot(55, .99, p => { p.start('overhead'); run(p, 9); }).block, 'high', 'seen: it guards high against an overhead');
  assert.equal(spot(55, .99, p => { p.start('sweep'); run(p, 8); }).block, 'low', 'and low against a sweep');
  assert.equal(spot(55, .99, p => { p.start('overhead'); run(p, 9); }, { skill: 0 }).block, false, 'at skill 0 it has not seen it by then');
  assert.equal(spot(50, .2, p => { p.start('overhead'); run(p, 9); }).move, 'jab', 'or it stops a slow move with a faster one of its own');
  assert.equal(spot(120, .99, p => { p.start('overhead'); run(p, 9); }).block, false, 'a move that will not reach is not guarded');
  // the player is open: the hardest move that lands in time, a step in when nothing reaches, a follow-up when its own move connects
  assert.equal(spot(60, .5, p => { p.start('strong'); run(p, 14); }).move, 'strong', 'their strong missed with 13 frames left: its own strong lands first');
  assert.equal(spot(60, .5, p => { p.start('strong'); run(p, 21); }).move, 'sweep', 'with 6 frames left nothing that reaches is certain to land: it takes its turn, with a move that is out before theirs could be');
  assert.equal(spot(52, .5, p => { p.start('strong'); run(p, 21); }).move, 'jab', 'closer, the jab');
  assert.deepEqual(spot(80, .5, p => { p.start('overhead'); run(p, 20); }), { walk: 1, block: false, move: null }, 'out of reach of an open player: a step in');
  assert.equal(spot(50, .5, (p, c) => { c.start('jab'); run(c, 4); assert.ok(clash(c, p)); c.stop = 0; }).move, 'strong', 'its jab connected: on into the strong');
  assert.equal(spot(50, .5, (p, c) => { c.start('jab'); run(c, 4); }).move, null, 'a jab that has not connected is not cancelled');
  assert.deepEqual(new Opponent({ name: 'none' }).think(F), { walk: 0, block: false, move: null }, 'no fighters joined: nothing');
  // a small fighting game: 30 second rounds, the same moves each side
  const WALK = 100, REACH = { jab: 56, strong: 74, sweep: 70 };
  const sweeper = (me, foe) => (Math.abs(foe.x - me.x) <= REACH.sweep - 2 ? { walk: 0, block: false, move: 'sweep' } : { walk: 1, block: false, move: null });   // walks in and sweeps, always
  const basic = (me, foe) => (me.move === 'jab' && me.hitThis.size ? { walk: 0, block: false, move: 'strong' } : Math.abs(foe.x - me.x) <= REACH.jab - 2 ? { walk: 0, block: false, move: R() < 3 * F ? 'jab' : null } : { walk: 1, block: false, move: null });
  const play = (player, cpu, n) => {
    let won = 0;
    for (let g = 0; g < n; g++) {
      const a = new Fighter(MOVES, { x: 150, facing: 1 }), b = new Fighter(MOVES, { x: 250, facing: -1 }); cpu.join(b, a);
      for (let f = 0; f < 1800 && a.hp > 0 && b.hp > 0; f++) {
        a.facing = a.x <= b.x ? 1 : -1; b.facing = -a.facing;
        const wa = player(a, b), wb = cpu.think(F);
        assert.ok([-1, 0, 1].includes(wb.walk) && [false, 'high', 'low'].includes(wb.block) && (wb.move === null || MOVES[wb.move]), 'a want your game can carry out');
        for (const [me, w] of [[a, wa], [b, wb]]) { me.blocking = !!w.block; me.blockLow = w.block === 'low'; if (!me.busy && me.stop <= 0 && w.walk && !(w.block && w.walk > 0)) me.x = Math.max(20, Math.min(380, me.x + w.walk * me.facing * WALK * F)); if (w.move) me.start(w.move); }
        if (Math.abs(a.x - b.x) < 24) { const mid = (a.x + b.x) / 2, s = a.x <= b.x ? -1 : 1; a.x = mid + s * 12; b.x = mid - s * 12; }
        a.update(F); b.update(F);
        for (const [x, y] of (f + g) % 2 ? [[a, b], [b, a]] : [[b, a], [a, b]]) { const h = clash(x, y); if (h && !h.blocked) y.hp -= h.move.damage; }
      }
      won += a.hp === b.hp ? .5 : a.hp > b.hp ? 1 : 0; cpu.result(a.hp > b.hp);
    }
    return won / n;
  };
  const kept = new Map(), api = { brains: { load: n => kept.get(n) ?? null, save: (n, t) => { kept.set(n, t); } } };
  const cpu = new Opponent(api, { skill: 1, rng: R, name: 'bruiser' });
  assert.ok(cpu.expect(60).low < .3, 'a player it has never met: it expects middling attacks');
  const blind = play(sweeper, new Opponent({ skill: 1, learn: false, rng: R, name: 'b0' }), 40), first = play(sweeper, cpu, 40);
  assert.ok(cpu.expect(60).low > .8, 'this player goes low: ' + cpu.expect(60).low.toFixed(2)); assert.ok(cpu.expect(60).eager > 1, 'and attacks at once when in reach: ' + cpu.expect(60).eager.toFixed(1) + ' a second');
  assert.ok(blind > .8 && first < .3, 'so it guards low and takes its turn: the sweeper wins ' + Math.round(blind * 100) + ' in 100 rounds against one that never learns, ' + Math.round(first * 100) + ' against one that does');
  assert.ok(kept.has('bruiser') && kept.has('bruiser-guard') && kept.has('bruiser-punish'), 'kept with the game\'s brains');
  const pair = () => [new Fighter(MOVES, { x: 250, facing: -1 }), new Fighter(MOVES, { x: 150 })];
  assert.ok(new Opponent(api, { skill: 1, name: 'bruiser' }).join(...pair()).expect(60).low > .8, 'a new session still knows them'); assert.ok(new Opponent(api, { name: 'other' }).join(...pair()).expect(60).low < .3, 'another name knows nothing');
  const hard = play(basic, new Opponent({ skill: 1, rng: R, name: 'b1' }), 40), easy = play(basic, new Opponent({ skill: .25, rng: R, name: 'b2' }), 40);
  assert.ok(hard < .2 && easy > .7, 'skill: a plain player wins ' + Math.round(hard * 100) + ' in 100 at skill 1, ' + Math.round(easy * 100) + ' at .25');
  const dial = new Dial({ name: 'b3', save: false }), k0 = dial.skill, dialled = new Opponent({ skill: dial, rng: R, name: 'b4' });
  for (let i = 0; i < 6; i++) dialled.result(true);
  assert.ok(dial.skill > k0, 'the player keeps winning: the dial goes up');
  assert.ok(cpu.forget().expect(60).low < .3, 'forgotten');
  console.log('fight opponent: walks in, the hardest move that reaches, round a guard, a reaction time before it guards, punishes, follows up; it learns a sweeper (they win ' + Math.round(blind * 100) + ' in 100 against one that never learns, ' + Math.round(first * 100) + ' against one that does), skill (' + Math.round(easy * 100) + ' at .25, ' + Math.round(hard * 100) + ' at 1), saved, a dial ok');
}

{
  const { Melee, Brawler, SWINGS } = await import('../../src/kit/fight.js');
  const A = { x: 0, y: 0, z: 0, yaw: 0 }, B = { x: 0, y: 0, z: 1.6, yaw: Math.PI };   // face to face, 1.6 m apart
  const a = new Melee(A), b = new Melee(B); let hits = [];
  const run = (n, fa = () => {}, fb = () => {}) => { for (let i = 0; i < n; i++) { fa(i); fb(i); for (const h of [...a.update(1 / 60, [b]), ...b.update(1 / 60, [a])]) hits.push(h); for (const [m, P] of [[a, A], [b, B]]) { P.x += m.walk.x / 60; P.z += m.walk.z / 60; if (m.facing != null) P.yaw = m.facing; } } };
  run(40, i => { if (i === 0) a.attack('light'); });
  assert.ok(hits.length === 1 && hits[0].who === b && !hits[0].blocked && b.hp < 100 && hits[0].push.z > 0, 'a jab steps in and lands, pushing away: ' + JSON.stringify(hits.map(h => h.name)));
  assert.ok(A.z > .05, 'steps in to bring it into reach');
  hits = []; b.hp = 100; a.reset(); b.reset();
  run(120, i => { if (i % 9 === 0) a.attack('light'); });
  assert.deepEqual(hits.slice(0, 4).map(h => h.name), ['jab', 'cross', 'hook', 'uppercut'], 'pressing again chains the combo');
  assert.ok(hits[3].knock, 'the combo ends in a knock-down blow');
  hits = []; a.reset(); b.reset(); b.block(true); A.z = 0; B.z = 1.3;
  run(40, i => { if (i === 0) a.attack('light'); });
  assert.ok(hits[0]?.blocked && hits[0].damage < 2, 'the guard blocks from in front');
  hits = []; a.reset(); b.reset(); b.block(false); B.z = 1.3;
  run(40, i => { if (i === 0) a.attack('light'); if (i === 2) b.dodge({ x: 1, z: 0 }); });
  assert.ok(!hits.length && B.x > .5, 'a dodge steps out of it: ' + hits.map(h => h.name) + ' ' + B.x.toFixed(2));
  hits = []; a.reset(); b.reset(); A.x = 0; A.z = 0; B.x = 0; B.z = 1.3; B.yaw = 0;   // b turned away: hit from behind, guard or not
  b.block(true); run(40, i => { if (i === 0) a.attack('light'); });
  assert.ok(hits[0] && !hits[0].blocked, 'no guard against a blow from behind');
  const c = new Melee({ x: 0, y: 0, z: 0, yaw: 0 }, { moves: SWINGS, weapon: { reach: .3, damage: 1.5 } });
  assert.ok(c.stats(SWINGS.swing).reach > 1.8 && c.stats(SWINGS.swing).damage === 24, 'a weapon adds to its moves');
  // a ready-made foe closes in and fights
  const P1 = { x: 0, y: 0, z: 0, yaw: 0 }, P2 = { x: 0, y: 0, z: 5, yaw: Math.PI }, me = new Melee(P1), them = new Melee(P2), ai = new Brawler({ skill: .7, rng: (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(7) });
  let landed = 0, tried = 0;
  for (let i = 0; i < 600; i++) {
    const t = ai.think(1 / 60, them, me); them.attack(t.attack); them.block(t.block); if (t.dodge) them.dodge(t.dodge); if (t.attack) tried++;
    P2.x += (t.walk.x + them.walk.x) / 60; P2.z += (t.walk.z + them.walk.z) / 60; if (them.facing != null) P2.yaw = them.facing; else if (t.face != null) P2.yaw = t.face;
    landed += them.update(1 / 60, [me]).filter(h => !h.blocked).length; me.update(1 / 60, [them]);
  }
  assert.ok(Math.hypot(P2.x, P2.z) < 1.8 && tried > 2 && landed > 0, 'a Brawler closes in and lands blows: ' + tried + ' ' + landed);
  const { figure } = await import('../../src/kit/poses.js'), { Reactions } = await import('../../src/kit/reactions.js');
  const fa = figure(), fb = figure(); fb.position.z = 1.3; fb.rotation.y = Math.PI;
  const rb = new Reactions(fb, {}), ma = new Melee(fa), mb = new Melee(fb, { react: rb }), seen = new Set();
  for (let i = 0; i < 200; i++) { if (i % 9 === 0 && i < 60) ma.attack('light'); ma.update(1 / 60, [mb]); mb.update(1 / 60, [ma]); fa.position.z += ma.walk.z / 60; fb.rig.update(1 / 60, {}); rb.update(1 / 60); seen.add(rb.state); }
  assert.ok(seen.has('stagger') && seen.has('down'), 'a body with Reactions staggers and goes down under blows: ' + [...seen]);
  console.log('fight 3D: blows that step in and land, combos, guard, dodge, from behind, weapons, a ready-made brawler ok');
}

// counters: a blow still coming is caught and struck back through; mashing doesn't work; a gang takes turns and learns
{
  const { Melee, Gang, COUNTER_LOCK } = await import('../../src/kit/fight.js');
  const A = { x: 0, y: 0, z: 0, yaw: 0 }, B = { x: 0, y: 0, z: 1.4, yaw: Math.PI }, a = new Melee(A), b = new Melee(B); let hits = [], ev = [];
  b.on('counter', c => ev.push('counter ' + c.name)); a.on('countered', c => ev.push('countered ' + c.name));
  const run = (n, fa = () => {}, fb = () => {}) => { for (let i = 0; i < n; i++) { fa(i); fb(i); for (const h of [...a.update(1 / 60, [b]), ...b.update(1 / 60, [a])]) hits.push(h); for (const [m, P] of [[a, A], [b, B]]) { P.x += m.walk.x / 60; P.z += m.walk.z / 60; if (m.facing != null) P.yaw = m.facing; } } };
  let tells = [];
  run(4, i => { if (i === 0) a.attack('heavy'); tells.push(a.tell); });
  assert.ok(tells[1] > 0 && tells[3] > tells[1] && tells[3] < 1, 'a blow coming says how close it is to landing: ' + tells.map(t => t.toFixed(2)));
  run(40, i => { if (i === 0) b.counter(); });
  assert.deepEqual(ev, ['counter kick', 'countered kick'], 'a counter catches the kick still coming');
  assert.ok(hits.length === 1 && hits[0].by === b && hits[0].name === 'counter' && !hits[0].blocked, 'and strikes back at once: ' + hits.map(h => h.by === b ? 'b ' + h.name : 'a ' + h.name));
  assert.ok(b.hp === 100 && a.hp < 100, 'the kick never landed, the counter did');
  // a counter with nothing coming: it locks a moment, so a blow that follows straight after lands
  hits = []; ev = []; a.reset(); b.reset(); a.hp = b.hp = 100; A.z = 0; B.z = 1.4; A.yaw = 0; B.yaw = Math.PI;
  run(16, i => { if (i === 0) b.counter(); if (i === 14) a.attack('light'); if (i === 15) b.counter(); });
  run(30);
  assert.ok(!ev.length && hits.some(h => h.by === a && !h.blocked), 'a counter pressed at nothing locks for ' + COUNTER_LOCK + ' s: the jab after it lands');
  // a gang of five against one who guards (turned to whoever comes at them): never more than its tokens attack at once,
  // they keep apart round the ring, and one at a time they learn that the shove and the low blow get past the guard
  const fightGang = (tokens, seed, secs) => {
    const R = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(seed), H = { x: 0, y: 0, z: 0, yaw: 0 }, hero = new Melee(H);
    const gang = new Gang({ tokens, rng: R, skill: .7 }), bodies = [];
    for (let i = 0; i < 5; i++) { const t = i / 5 * Math.PI * 2, P = { x: Math.sin(t) * 4, y: 0, z: Math.cos(t) * 4, yaw: t + Math.PI }; bodies.push(P); gang.add(new Melee(P, { hp: 1e9 })); }
    const mel = gang.members.map(g => g.melee); let near = 0, frames = 0, most = 0;
    for (let i = 0; i < 60 * secs; i++) {
      hero.block(true); hero.hp = 100;
      { let nb = null, nd = 9; for (const m of mel) { const d = Math.hypot(m.body.x - H.x, m.body.z - H.z) - (m.move ? 1 : 0); if (d < nd) { nd = d; nb = m.body; } } if (nb) H.yaw = Math.atan2(nb.x - H.x, nb.z - H.z); }
      for (const [m, o] of gang.think(1 / 60, hero)) { m.attack(o.attack); m.block(o.block); if (o.dodge) m.dodge(o.dodge); const P = m.body; P.x += (o.walk.x + m.walk.x) / 60; P.z += (o.walk.z + m.walk.z) / 60; P.yaw = m.facing ?? o.face ?? P.yaw; }
      for (const m of mel) m.update(1 / 60, [hero]); hero.update(1 / 60, mel);
      most = Math.max(most, mel.filter(m => m.move).length);
      for (let j = 0; j < 5; j++) for (let k = j + 1; k < 5; k++) { frames++; if (Math.hypot(bodies[j].x - bodies[k].x, bodies[j].z - bodies[k].z) < .5) near++; }
    }
    return { gang, most, near: near / frames, mel };
  };
  const two = fightGang(2, 5, 40);
  assert.ok(two.most <= 2 && two.gang.stats.most <= 2 && two.gang.stats.turns > 10, 'they take turns: at most ' + two.most + ' attacking at once, ' + two.gang.stats.turns + ' turns');
  assert.ok(two.near < .02, 'kept apart round the ring (' + (two.near * 100).toFixed(1) + '% of pairs within half a metre)');
  const one = fightGang(1, 9, 60), W = one.gang.works, show = JSON.stringify(Object.fromEntries(Object.entries(W).map(([k, v]) => [k, +v.toFixed(2)])));
  assert.ok(one.most <= 1, 'one token: one at a time');
  assert.ok(Math.min(W.push, W.low) > W.light + .3 && W.push > W.heavy, 'against a guard they learn what gets past it (and throw less of the jabs it stops): ' + show);
  two.gang.remove(two.mel[0]); assert.equal(two.gang.members.length, 4, 'one taken out');
  // grace: while the player has just taken hold of one, the rest hold off their next blow
  { const R = (q => () => (q = (q * 16807) % 2147483647) / 2147483647)(4), g = new Gang({ tokens: 2, rng: R, skill: 1, mean: 1, rest: 0 }), H = { x: 0, y: 0, z: 0, yaw: 0 }, hero = new Melee(H);
    const foes = [0, 1].map(i => new Melee({ x: i ? 1 : -1, y: 0, z: 1, yaw: Math.PI })); for (const f of foes) g.add(f);
    let held = 0, after = 0; hero.holding = foes[0]; hero.holdT = 0;
    for (let i = 0; i < 180; i++) { hero.holdT = i / 60; for (const [m, o] of g.think(1 / 60, hero)) if (m !== foes[0] && o.attack) { if (hero.holdT < g.grace) held++; else after++; } }
    hero.holding = null; assert.ok(held === 0 && after > 0, 'the rest wait out the grace of a fresh hold (' + held + ' blows in it, ' + after + ' after)'); }
  console.log('fight 3D: counters that catch a blow coming and strike back, no mashing, a gang that takes turns, keeps apart and learns ok');
}

// grabs: no guard stops one, the two are paired (the one held in front, facing the holder), knees, a throw, struggling free,
// a blow from someone else breaking the hold; each paired move has a pose for both
{
  const { Melee, HOLD } = await import('../../src/kit/fight.js'), { POSES } = await import('../../src/kit/poses.js');
  const A = { x: 0, y: 0, z: 0, yaw: 0 }, B = { x: 0, y: 0, z: 1.2, yaw: Math.PI }, C = { x: 1.5, y: 0, z: 1.2, yaw: -Math.PI / 2 }, a = new Melee(A), b = new Melee(B), c = new Melee(C); let hits = [], ev = [];
  for (const [m, n] of [[a, 'a'], [b, 'b']]) for (const e of ['grab', 'grabbed', 'throw', 'thrown', 'broke free', 'let go']) m.on(e, () => ev.push(n + ' ' + e));
  const all = [a, b, c], step = (fa = () => {}) => { fa(); for (const m of all) for (const h of m.update(1 / 60, all.filter(o => o !== m))) hits.push(h); for (const m of all) { const P = m.body; P.x += m.walk.x / 60; P.z += m.walk.z / 60; if (m.facing != null) P.yaw = m.facing; } };
  const run = (n, f) => { for (let i = 0; i < n; i++) step(() => f?.(i)); };
  run(30, i => { b.block(true); if (i === 0) a.attack('grab'); });
  assert.ok(a.holding === b && b.heldBy === a && ev.includes('a grab') && ev.includes('b grabbed'), 'a grab through a raised guard takes hold: ' + ev);
  const gap = Math.hypot(B.x - A.x, B.z - A.z), facing = Math.abs(Math.atan2(Math.sin(B.yaw - A.yaw - Math.PI), Math.cos(B.yaw - A.yaw - Math.PI)));
  assert.ok(Math.abs(gap - HOLD.gap) < .08 && facing < .15, 'paired: the one held kept ' + gap.toFixed(2) + ' m in front, facing the holder');
  assert.ok(a.pose === 'clinch' && b.pose === 'held' && POSES.clinch && POSES.held && POSES.grab, 'a pose for each: ' + a.pose + ' / ' + b.pose);
  const hp = b.hp; let kneed = false;
  run(40, i => { if (i === 0) a.attack('light'); if (a.pose === 'clinchKnee' && b.pose === 'heldHit') kneed = true; });
  assert.ok(b.hp === hp - HOLD.knee && kneed && a.holding === b, 'a knee while holding, both in the paired move, and still held');
  A.yaw = 0; run(60, i => { if (i === 0) { a.throwDir = { x: 1, z: 0 }; a.attack('heavy'); } });
  assert.ok(!a.holding && !b.heldBy && ev.includes('a throw') && ev.includes('b thrown') && B.x > .8, 'a throw sends them off the way given: ' + B.x.toFixed(2));
  assert.ok(hits.some(h => h.thrown && h.push.x > 4), 'and says so, with the push');
  // struggling free: pressing takes the grip
  a.reset(); b.reset(); Object.assign(A, { x: 0, z: 0, yaw: 0 }); Object.assign(B, { x: 0, z: 1.2, yaw: Math.PI }); Object.assign(C, { x: 9, z: 9 }); ev = [];
  run(30, i => { if (i === 0) a.attack('grab'); }); assert.ok(a.holding === b, 'held again');
  run(90, i => { if (i % 4 === 0) b.attack('light'); }); assert.ok(!b.heldBy && ev.includes('b broke free') && a.stun > 0, 'pressing, the one held breaks free and the holder staggers: ' + ev);
  // someone else's blow on the holder breaks the hold
  a.reset(); b.reset(); c.reset(); Object.assign(A, { x: 0, z: 0, yaw: 0 }); Object.assign(B, { x: 0, z: 1.2, yaw: Math.PI }); Object.assign(C, { x: -1.1, z: 0, yaw: Math.PI / 2 });
  run(30, i => { if (i === 0) a.attack('grab'); }); assert.ok(a.holding === b, 'held a third time');
  run(30, i => { if (i === 0) c.attack('light'); }); assert.ok(!a.holding && !b.heldBy, 'a blow on the one holding breaks the hold');
  console.log('fight 3D: grabs past a guard, paired holds with knees and a throw, struggling free, a blow breaking it ok');
}

// finishes on things in the world: near a wall, a bin, a post, the heavy press while holding is a finish, not a throw;
// both are walked to it, it lands at its moment, the one held is out; a wall only from its open side; nothing near, a throw
{
  const { Melee, Finishes, FINISHES } = await import('../../src/kit/fight.js'), { POSES } = await import('../../src/kit/poses.js');
  const wall = { x: 0, z: 2.4, kind: 'wall', face: Math.PI }, bin = { x: 1.9, z: 1.6, kind: 'bin' }, spots = new Finishes([wall, bin]);
  const setup = () => { const A = { x: 0, y: 0, z: 0, yaw: 0 }, B = { x: 0, y: 0, z: 1.2, yaw: Math.PI }; return { A, B, a: new Melee(A, { finishes: spots }), b: new Melee(B) }; };
  const go = (a, b, n, f) => { const hits = []; for (let i = 0; i < n; i++) { f?.(i); for (const [m, o] of [[a, b], [b, a]]) for (const h of m.update(1 / 60, [o])) hits.push(h); for (const m of [a, b]) { const P = m.body; P.x += m.walk.x / 60; P.z += m.walk.z / 60; if (m.facing != null) P.yaw = m.facing; } } return hits; };
  let { A, B, a, b } = setup(), ev = [];
  a.on('finish', h => ev.push(h.finish)); go(a, b, 30, i => { if (i === 0) a.attack('grab'); });
  assert.ok(a.holding === b && a.finishNear === wall, 'held by a wall, the wall is the finish to hand: ' + a.finishNear?.kind);
  let hits = go(a, b, 90, i => { if (i === 0) a.attack('heavy'); });
  const h = hits.find(h => h.finish);
  assert.ok(h && h.finish === 'wall' && ev[0] === 'wall' && b.out && b.hp <= 100 - FINISHES.wall.damage, 'a finish on the wall: ' + (h && h.finish) + ', out: ' + b.out);
  assert.ok(Math.abs(B.z - (wall.z - FINISHES.wall.off)) < .25, 'the one held ended up against it: ' + B.z.toFixed(2));
  assert.ok(!a.holding && !b.heldBy && !wall.taken, 'let go after, and the wall is free again');
  assert.ok(POSES.slam && POSES.heldFinish, 'the poses for both');
  // the wall's back side doesn't count; with nothing in reach, heavy throws
  const back = new Finishes([{ x: 0, z: 3.2, kind: 'wall', face: 0 }]);
  ({ A, B, a, b } = setup()); a.finishes = back; go(a, b, 30, i => { if (i === 0) a.attack('grab'); });
  assert.equal(a.finishNear, null, 'a wall from its back: no finish');
  hits = go(a, b, 60, i => { if (i === 0) a.attack('heavy'); });
  assert.ok(hits.some(h => h.thrown) && !hits.some(h => h.finish), 'nothing to finish on: a throw');
  // a bin keeps the one put in it
  ({ A, B, a, b } = setup()); a.finishes = new Finishes([bin]); go(a, b, 30, i => { if (i === 0) a.attack('grab'); });
  hits = go(a, b, 90, i => { if (i === 0) a.attack('heavy'); });
  assert.ok(hits.some(h => h.finish === 'bin') && bin.holds === b && bin.taken, 'into the bin, and it holds them');
  console.log('fight 3D: finishes on a wall, a bin, from the open side only, a throw with nothing near ok');
}

// street weapons: picked up off the ground, they wear and break; a counter on an armed blow takes it off them (and keeps
// it with takes); dropped ones keep their blows left
{
  const { Melee, Weapons, ARMS, SWINGS, FISTS } = await import('../../src/kit/fight.js');
  const A = { x: 0, y: 0, z: 0, yaw: 0 }, B = { x: 0, y: 0, z: 1.5, yaw: Math.PI }, a = new Melee(A), b = new Melee(B, { hp: 1e9 }), ground = new Weapons(), ev = [];
  for (const [m, n] of [[a, 'a'], [b, 'b']]) for (const e of ['armed', 'unarmed', 'broke', 'disarm']) m.on(e, w => ev.push(n + ' ' + e + ' ' + (w.kind || w.weapon?.kind)));
  const go = (n, f) => { const hits = []; for (let i = 0; i < n; i++) { f?.(i); for (const [m, o] of [[a, b], [b, a]]) for (const h of m.update(1 / 60, [o])) hits.push(h); for (const m of [a, b]) { const P = m.body; P.x += m.walk.x / 60; P.z += m.walk.z / 60; if (m.facing != null) P.yaw = m.facing; } } return hits; };
  ground.add('plank', .3, .2); assert.equal(ground.near(a)?.kind, 'plank', 'a plank by their feet');
  ground.take(a); assert.ok(a.weapon?.kind === 'plank' && a.moves === SWINGS && !ground.items.length && a.weapon.left === ARMS.plank.wear, 'picked up: swung, ' + a.weapon.left + ' blows in it');
  let n = 0; while (a.weapon && n < 40) { go(60, i => { if (i === 0) a.attack('light'); }); A.x = 0; A.z = 0; B.x = 0; B.z = 1.5; n++; }
  assert.ok(!a.weapon && a.moves === FISTS && ev.includes('a broke plank'), 'it breaks after its blows, and it is fists again: ' + n + ' swings');
  // a counter on a swing with a pipe: taken off them; with takes, kept
  a.reset(); b.reset(); b.arm('pipe'); a.takes = true; Object.assign(A, { x: 0, z: 0, yaw: 0 }); Object.assign(B, { x: 0, z: 1.5, yaw: Math.PI });
  go(3, i => { if (i === 0) b.attack('light'); }); go(30, i => { if (i === 0) a.counter(); });
  assert.ok(!b.weapon && a.weapon?.kind === 'pipe' && ev.includes('a disarm pipe'), 'a counter takes the pipe off them, and keeps it: ' + a.weapon?.kind);
  const w = a.disarm(); ground.drop(w, 0, 0); assert.ok(ground.items[0].weapon.left === w.left && ground.items[0].kind === 'pipe', 'dropped, it keeps its blows left');
  console.log('fight 3D: street weapons picked up, worn and broken, taken off someone by a counter, dropped ok');
}

{
  // the old world's weapons: swords, axes, spears and shields in gs.fight's Melee (parries, guards broken, armour that soaks), bows, the models
  const { Melee, Brawler, BLADES, SPEARS, ARMS } = await import('../../src/kit/fight.js');
  const { Bow, Pouch, Loadout, ARSENAL } = await import('../../src/kit/combat.js');
  const { weapon } = await import('../../src/kit/models/weapons.js'), { figure } = await import('../../src/kit/poses.js'), { Carry } = await import('../../src/kit/carry.js');
  const duel = (oa = {}, ob = {}) => {
    const A = { x: 0, y: 0, z: 0, yaw: 0 }, B = { x: 0, y: 0, z: 1.5, yaw: Math.PI }, a = new Melee(A, oa), b = new Melee(B, ob), hits = [];
    const run = (n, fa = () => {}, fb = () => {}) => { for (let i = 0; i < n; i++) { fa(i, a, b); fb(i, a, b); for (const h of [...a.update(1 / 60, [b]), ...b.update(1 / 60, [a])]) hits.push(h); for (const [m, P] of [[a, A], [b, B]]) { P.x += m.walk.x / 60; P.z += m.walk.z / 60; } } return hits; };
    return { A, B, a, b, hits, run };
  };
  let d = duel({ weapon: 'sword' });
  assert.ok(d.a.moves === BLADES && d.a.guardPose === 'armed', 'a sword fights with BLADES');
  d.run(60, i => { if (i === 0) d.a.attack('light'); });
  assert.ok(d.hits[0]?.name === 'slash' && !d.hits[0].blocked && d.hits[0].damage === 14, 'a slash lands: ' + JSON.stringify(d.hits.map(h => [h.name, h.damage])));
  d = duel({ weapon: 'sword' }, { shield: true }); d.b.block(true); d.b.update(.5, []);   // (the guard up a while: a block, not a parry)
  d.run(60, i => { if (i === 0) d.a.attack('low'); });
  assert.ok(d.hits[0]?.blocked && !d.hits[0].parried && d.hits[0].shield && d.hits[0].damage === 0, 'a shield takes even a cut at the legs, nothing through it');
  d = duel({ weapon: 'sword' }, { weapon: 'sword' }); let left = null; d.a.on('parried', () => { left = [d.a.stun, d.a.open, d.a.move]; });
  d.run(60, i => { if (i === 0) d.a.attack('light'); }, (i, a, b) => { if (i === 5) b.block(true); });   // (raised just before the blow lands)
  assert.ok(d.hits[0]?.parried && d.hits[0].damage === 0 && left[0] > 20 && left[1] > 0 && !left[2], 'a guard raised in time parries, the one who swung left open');
  d = duel({ weapon: 'axe', shield: true }, { shield: true }); d.b.block(true); d.b.update(.5, []);
  d.run(60, i => { if (i === 0) d.a.attack('push'); });
  assert.ok(d.hits[0]?.name === 'bash' && !d.hits[0].blocked && d.hits[0].guardBroken, 'a shield bash knocks the guard aside');
  d = duel({ weapon: 'axe' }, { shield: true }); d.b.block(true); d.b.update(.5, []);
  d.run(60, i => { if (i === 0) d.a.attack('low'); });
  assert.ok(d.hits[0]?.name === 'hook' && d.hits[0].guardBroken && !d.b.guard, "an axe's hook pulls the shield down");
  // armour: what a gs.models.human body wears (its armour.worn), and plate takes more of a cut than of a blow from a mace
  const plated = { x: 0, y: 0, z: 1.5, yaw: Math.PI, armour: { worn: { chest: 'plate', shoulders: 'plate', arms: 'plate', head: 'sallet' } } };
  const m = new Melee(plated, { armour: 'auto' });
  assert.ok(m.protect('high', 'cut') > .5 && m.protect('high', 'blunt') < m.protect('high', 'cut') * .5 && m.protect('low', 'cut') === 0, 'armour by where it lands and what lands: ' + [m.protect('high', 'cut'), m.protect('high', 'blunt'), m.protect('low', 'cut')].map(n => n.toFixed(2)));
  d = duel({ weapon: 'sword' }); d.b.armour = 'auto'; d.B.armour = plated.armour;
  d.run(60, i => { if (i === 0) d.a.attack('light'); });
  assert.ok(d.hits[0] && d.hits[0].damage < 8 && d.hits[0].soaked > 6, 'a cut on plate does little: ' + d.hits[0]?.damage);
  const dag = new Melee({ x: 0, z: 0 }, { weapon: 'dagger' }); assert.ok(dag.stats(BLADES.slash).start < BLADES.slash.start && dag.stats(BLADES.slash).reach < 1, 'a dagger is quicker and shorter');
  const sp = new Melee({ x: 0, z: 0 }, { weapon: 'spear' }); assert.ok(sp.moves === SPEARS && sp.stats(SPEARS.thrust).reach > 2 && sp.guardPose === 'spearGuard', 'a spear keeps them out');
  assert.ok(ARSENAL.sword.melee === ARMS.sword && ARSENAL.shield.slot === 'off', 'the arsenal has the same numbers');
  // a skilled foe with a shield parries some of what comes, over a long fight
  {
    const P1 = { x: 0, y: 0, z: 0, yaw: 0 }, P2 = { x: 0, y: 0, z: 1.6, yaw: Math.PI }, me = new Melee(P1, { weapon: 'sword' }), them = new Melee(P2, { weapon: 'sword', shield: true });
    const ai = new Brawler({ skill: .95, rng: (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(11) }); let parried = 0, blocked = 0;
    for (let i = 0; i < 1800; i++) {
      if (i % 50 === 0) me.attack(['light', 'heavy', 'light'][(i / 50) % 3]);
      const t = ai.think(1 / 60, them, me); them.block(t.block); if (t.attack && i % 3 === 0) them.attack(t.attack);
      for (const h of me.update(1 / 60, [them])) { if (h.parried) parried++; else if (h.blocked) blocked++; } them.update(1 / 60, [me]);
      P2.x = 0; P2.z = 1.6; P1.x = 0; P1.z = 0;
    }
    assert.ok(parried > 0 && blocked + parried > 3, 'a Brawler with a shield blocks and parries: ' + blocked + ' blocked, ' + parried + ' parried');
  }
  // a bow: drawn over time, loosed on letting go, the arrow drops as it flies and stops in who it hits (and goes along with them)
  const pouch = new Pouch({ arrows: 3 }), bow = new Bow({ pouch, sounds: false, rng: () => .5 }), foe = { position: { x: 0, y: 0, z: -30 }, radius: .35, height: 1.8, hp: 100, rotation: { y: 0 } };
  const eye = { x: 0, y: 1.5, z: 0 }, dir = { x: 0, y: .04, z: -1 };
  bow.update(.5, {}); assert.ok(bow.loaded && pouch.count('arrows') === 2, 'an arrow onto the string');
  for (let i = 0; i < 30; i++) bow.update(1 / 60, { pull: true, from: eye, dir }); assert.ok(bow.k > .6 && bow.k < .7, 'drawn over time: ' + bow.k.toFixed(2));
  for (let i = 0; i < 30; i++) bow.update(1 / 60, { pull: true, from: eye, dir }); assert.equal(bow.k, 1, 'to full draw');
  let got = []; bow.update(1 / 60, { pull: false, from: eye, dir, targets: [foe] }); assert.ok(bow.flying.length === 1 && !bow.loaded && bow.k === 0, 'loosed');
  let low = 9; for (let i = 0; i < 120 && !got.length; i++) { got = bow.update(1 / 60, { targets: [foe] }); if (bow.flying[0]) low = Math.min(low, bow.flying[0].v.y); }
  assert.ok(got.length === 1 && got[0].who === foe && got[0].damage >= 40 && low < 0, 'it drops as it flies and hits who is there: ' + JSON.stringify(got.map(h => [h.damage, h.at.y.toFixed(2)])));
  assert.ok(bow.stuck.length === 1 && bow.stuck[0].on === foe, 'and stays in them');
  foe.position.x = 2; bow.update(1 / 60, {}); assert.ok(Math.abs(bow.stuck[0].x - 2) < .2, 'going along with them');
  bow.update(.6, {}); for (let i = 0; i < 20; i++) bow.update(1 / 60, { pull: i < 5, from: eye, dir }); assert.ok(bow.loaded && bow.k === 0 && !bow.flying.length, 'barely drawn: let down, not loosed');
  const wild = new Bow({ sounds: false, tire: 1 }); wild.loaded = true; wild.k = 1; const steady = wild.wobble; wild.full = 4; assert.ok(wild.wobble > steady * 5, 'held at full draw too long, it shakes');
  // the loadout: a shield worn beside what is out, a bow with its own arrows
  const kit = new Loadout({ sounds: false }); kit.give('sword'); kit.give('shield'); kit.give('bow');
  assert.ok(kit.kind === 'sword' && kit.off === 'shield' && kit.has('bow') && kit.pouch.count('arrows') === 12, 'a shield worn as well as a sword: ' + kit.kind + ' ' + kit.off);
  kit.next(); assert.ok(kit.kind === 'bow' && kit.bow instanceof Bow && kit.bow.pouch === kit.pouch, 'the bow out, its arrows from the pouch');
  const back = new Loadout({ sounds: false }).load(JSON.parse(JSON.stringify(kit.save()))); assert.ok(back.off === 'shield' && back.kind === 'bow' && back.bow, 'saves and loads');
  // the models: each made in code, with points; a bow that draws, an arrow that rides it; Carry knows a weapon's hand and hold
  for (const k of ['sword', 'longsword', 'dagger', 'axe', 'mace', 'spear', 'staff', 'shield', 'bow', 'arrow', 'quiver']) { const w = weapon(k); assert.ok(w.points.grip && w.points.muzzle && w.userData.weapon.length > .3, k + ': a model'); }
  assert.ok(weapon('shield', { style: 'round' }).children[0].geometry !== weapon('shield', { style: 'kite' }).children[0].geometry, 'shields in styles');
  const bw = weapon('bow'), arrow = weapon('arrow'); bw.load(arrow); bw.pull(0); const z0 = bw.points.nock.position.z; bw.pull(1);
  assert.ok(bw.points.nock.position.z - z0 > .5 && Math.abs(arrow.position.z - bw.points.nock.position.z) < 1e-6, 'a bow draws, the arrow on its string');
  const man = figure(), carry = new Carry(man);
  carry.add('shield', weapon('shield'), 'shield'); carry.add('spear', weapon('spear'), 'back');
  assert.ok(carry.things.shield.hand === 'L' && carry.things.spear.hand === 'R' && carry.things.spear.both, 'a shield goes to the left hand, a spear in both');
  carry.set('spear', 'hand'); for (let i = 0; i < 30; i++) { man.rig.play('spearGuard'); man.rig.update(1 / 60, {}); carry.update(1 / 60); }
  man.updateMatrixWorld(true); const fore = carry.things.spear.fore.clone(); carry.things.spear.thing.localToWorld(fore);
  const handL = man.rig.parts.foreL.localToWorld(fore.clone().set(0, -.26, 0));
  assert.ok(handL.distanceTo(fore) < .12, 'the other hand on the spear: ' + handL.distanceTo(fore).toFixed(3));
  console.log('fight 3D, the old world: swords, axes, spears, shields that block and bash, parries, armour that soaks, bows, the models ok');
}
