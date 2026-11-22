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
