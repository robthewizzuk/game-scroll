// Kit test part "brains": node scripts/kit-test.mjs brains   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// Tiny Brains: copies its teacher, guard rails hold, waves and plans learn
{
  const { Brain, Net, Wave, Imagine, Predict } = await import('../../src/kit/brains.js');
  const n = new Net([3, 5, 2], 7), s = n.pack(), m = Net.unpack(s);
  assert.equal(m.shape, '3x5x2'); assert.ok(Math.max(...n.w.map((v, i) => Math.abs(v - m.w[i]))) < .01, 'pack round trip');
  assert.equal(Net.unpack('tb1:3x5x2:1:AAAA'), null, 'wrong length refused');
  // a 1D chaser: the teacher moves towards the player
  const slots = new Map(), api = { brains: { load: k => slots.get(k) ?? null, save: (k, v) => slots.set(k, v) } };
  const b = new Brain(api, { name: 'chaser', inputs: 2, actions: ['left', 'right'], hidden: [6], teacher: see => see[0] < 0 ? 'left' : 'right', limits: { react: 0, perSecond: 1000, minNoise: 0 }, share: false });
  let r = 1; const rand = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4000; i++) { const dx = rand() * 2 - 1; b.act([dx, rand() * 2 - 1], 1 / 60); if (i % 10 === 0) b.feel(.5); }
  let right = 0; for (let i = 0; i < 200; i++) { const dx = rand() * 2 - 1, p = b.net.run([dx, 0]); if ((p[0] > p[1]) === (dx < 0)) right++; }
  assert.ok(right > 170, 'copied the teacher: ' + right + '/200');
  assert.ok(b.agree > .8 && b.anchor, 'agreement ' + b.agree.toFixed(2) + ' and a starting brain kept');
  assert.ok(b.trust > 0, 'earns some trust: ' + b.trust.toFixed(3));
  // drift: no number further than `drift` from the starting brain, whatever the signals
  for (let i = 0; i < 3000; i++) { b.act([rand() * 2 - 1, 1], 1 / 60); b.feel(2); }
  let far = 0; for (let i = 0; i < b.net.w.length; i++) far = Math.max(far, Math.abs(b.net.w[i] - b.anchor.w[i]));
  assert.ok(far <= 1 + 1e-6, 'stays within drift of its starting brain: ' + far.toFixed(3));
  // win rate: the player keeps losing -> the skill dial drops, and three in a row eases off at once
  const k0 = b.skill; b.result(false); b.result(false); const k2 = b.skill; b.result(false);
  assert.ok(k2 < k0 && b.skill < k2 - .2, `skill eases off (${k0.toFixed(2)} -> ${k2.toFixed(2)} -> ${b.skill.toFixed(2)})`);
  for (let i = 0; i < 30; i++) b.result(true);
  assert.ok(b.skill > .6, 'player winning everything -> sharper: ' + b.skill.toFixed(2));
  // remembered: a new Brain with the same slot picks up where it was
  const b2 = new Brain(api, { name: 'chaser', inputs: 2, actions: ['left', 'right'], hidden: [6], teacher: see => see[0] < 0 ? 'left' : 'right', share: false });
  assert.ok(b2.steps === b.steps && Math.abs(b2.skill - b.skill) < .01, 'restored from its slot');
  b2.reset(); assert.equal(b2.steps, 0, 'reset forgets');
  // rules always win; perSecond limits changes of mind; reaction time holds a choice
  const c = new Brain({ name: 'r', inputs: 1, actions: ['a', 'b', 'c'], limits: { react: 0, perSecond: 1000, minNoise: 0 }, rules: (s, a) => (a === 'c' ? 'a' : a), share: false });
  for (let i = 0; i < 500; i++) { c.act([Math.random()], 1 / 60); assert.notEqual(c.action, 'c', 'rule: never c'); }
  const d = new Brain({ name: 'p', inputs: 1, actions: 4, limits: { react: 0, perSecond: 2, minNoise: 1 }, share: false });
  let changes = 0, last = d.act([0], 1 / 60); for (let i = 0; i < 600; i++) { const a = d.act([0], 1 / 60); if (a !== last) changes++; last = a; }
  assert.ok(changes <= 21, 'at most 2 changes of mind a second over 10 s: ' + changes);
  const e = new Brain({ name: 'q', inputs: 1, actions: 4, limits: { react: .5, minNoise: 1 }, share: false });
  const first = e.act([0], 1 / 60); let same = true; for (let i = 0; i < 20; i++) if (e.act([0], 1 / 60) !== first) same = false;
  assert.ok(same, 'reaction time holds the choice');
  // Wave: a pair of minds moves the brain
  const wb = new Brain({ name: 'w', inputs: 2, actions: 2, share: false }), w0 = wb.net.w.slice(), wave = new Wave(wb);
  const m1 = wave.mind(), m2 = wave.mind();
  for (let i = 0; i < 60; i++) { m1.act([1, 0], 1 / 60); m1.feel(1); m2.act([1, 0], 1 / 60); }
  m1.done(); m2.done();
  assert.ok(wb.net.w.some((v, i) => v !== w0[i]), 'a finished pair changes the brain');
  // minds that act in the same frame each make their own choice, on their own reaction timer
  const sb = new Brain({ name: 'squad', inputs: 1, actions: ['left', 'right'], teacher: see => see[0] < 0 ? 'left' : 'right', limits: { react: .5, perSecond: 100, minNoise: 0 }, share: false }), sw = new Wave(sb, { change: 0 });
  const lefty = sw.mind(), righty = sw.mind();
  for (let i = 0; i < 30; i++) { lefty.act([-1], 1 / 60); righty.act([1], 1 / 60); }
  assert.ok(lefty.action === 'left' && righty.action === 'right', 'each mind decides for itself: ' + lefty.action + ' ' + righty.action);
  assert.equal(sb.last, -1, "minds don't change the brain's own choice");
  // Imagine: picks the move that gets to the goal
  const plan = new Imagine({ actions: ['left', 'stay', 'right'], step: (s, a, dt) => ({ x: s.x + (a - 1) * dt * 5 }), score: s => -Math.abs(s.x - 3) });
  assert.equal(plan.pick({ x: 0 }), 2); assert.equal(plan.action, 'right'); assert.equal(plan.pick({ x: 6 }), 0);
  // Imagine fixed: always every try, whatever the clock says
  const slow = new Imagine({ actions: 3, tries: 4, budget: 0, fixed: true, step: (s, a, dt) => { const t = performance.now(); while (performance.now() - t < .05); return { x: s.x + (a - 1) * dt }; }, score: s => s.x });
  slow.pick({ x: 0 }); assert.equal(slow.tried, 4, 'fixed plans try everything');
  const quick = new Imagine({ actions: 3, tries: 4, budget: 0, step: slow.step, score: slow.score });
  quick.pick({ x: 0 }); assert.ok(quick.tried < 4, 'budgeted plans stop early: ' + quick.tried);
  // Imagine auto: a phone too slow for plans switches them off and uses the fallback
  const heavy = new Imagine({ actions: ['a', 'b'], tries: 1, depth: 4, auto: true, maxMs: .01, fallback: () => 'b', step: (s) => { const t = performance.now(); while (performance.now() - t < .05); return s; }, score: () => 0 });
  heavy.on = true; heavy.why = '';   // (Node counts as a low phone: no graphics chip)
  for (let i = 0; i < 12; i++) heavy.pick({});
  assert.ok(!heavy.on && heavy.why === 'too slow', 'auto switches off: ' + heavy.why);
  assert.equal(heavy.pick({}), 1); assert.equal(heavy.action, 'b');
  // Node exposes the host's core count. Pin the device this case exercises.
  const { speed } = await import('../../src/kit/speed.js');
  const savedClass = speed.klass;
  speed.klass = 'low';
  const light = new Imagine({ actions: 2, auto: true, step: s => s, score: () => 0 });
  speed.klass = savedClass;
  assert.equal(light.why, 'low phone', 'a low phone never plans'); light.on = true;
  for (let i = 0; i < 12; i++) light.pick({});
  assert.ok(light.on, 'cheap plans stay on');
  // Wave.unsure: copies of one brain agree; very different minds don't
  const ub = new Brain({ name: 'u', inputs: 2, actions: 3, share: false }), uw = new Wave(ub, { change: .001 });
  const u1 = uw.mind(), u2 = uw.mind();
  assert.ok(uw.unsure([.5, -.5]) < .01, 'near copies agree: ' + uw.unsure([.5, -.5]).toFixed(4));
  const uw2 = new Wave(ub, { change: 3 }); for (let i = 0; i < 6; i++) uw2.mind();
  assert.ok(uw2.unsure([1, -1]) > uw.unsure([1, -1]) + .05, 'far-apart minds disagree: ' + uw2.unsure([1, -1]).toFixed(3));
  u1.done(); u2.done(); assert.equal(uw.unsure([0, 0]), 0, 'no live minds: sure');
  // even steps: learns to copy a teacher whose inputs are tiny (fixed steps barely move)
  const teach = see => (see[0] > 0 ? 1 : 0);
  const fit = even => {
    const eb = new Brain({ name: 'e' + even, inputs: 1, actions: 2, hidden: [4], teacher: teach, even, limits: { react: 0, perSecond: 1e3, minNoise: 0 }, share: false });
    let q = 3; const rr = () => (q = (q * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 1500; i++) eb.act([(rr() * 2 - 1) * .02], 1 / 60);
    let ok = 0; for (let i = 0; i < 200; i++) { const x = (rr() * 2 - 1) * .02, p = eb.net.run([x]); if ((p[1] > p[0]) === (x > 0)) ok++; }
    assert.ok(eb.net.w.every(Number.isFinite), 'even steps stay finite');
    return ok;
  };
  const plainFit = fit(false), evenFit = fit(true);
  assert.ok(evenFit > 170 && evenFit > plainFit, `even steps learn small inputs: ${evenFit}/200 vs ${plainFit}/200`);
  // odds: a player who wins 90% at low skill and 20% at high; the skill settles where they win ~60%
  const ob = new Brain({ name: 'odds', inputs: 1, actions: 2, odds: true, share: false });
  let q2 = 9; const r2 = () => (q2 = (q2 * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 300; i++) ob.result(r2() < .95 - ob.skill * .8);   // true chance .6 at skill ~.44
  assert.ok(Math.abs(ob.winChance(.44) - .6) < .15 && ob.skill > .25 && ob.skill < .65, `odds: skill ${ob.skill.toFixed(2)}, chance at .44 ${ob.winChance(.44).toFixed(2)}`);
  assert.ok(ob.winChance(.1) >= ob.winChance(.9), 'more skill never helps the player');
  // Predict: spots a cycle, then a habit change; saves and restores
  const pslots = new Map(), papi = { brains: { load: k => pslots.get(k) ?? null, save: (k, v) => pslots.set(k, v) } };
  const pr = new Predict(papi, { moves: ['rock', 'paper', 'scissors'] });
  assert.equal(pr.guess(), null); assert.equal(pr.sure, 0);
  const cyc = ['rock', 'rock', 'paper', 'scissors'];
  for (let i = 0; i < 60; i++) pr.see(cyc[i % 4]);
  let hits = 0; for (let i = 60; i < 100; i++) { if (pr.guess() === cyc[i % 4]) hits++; pr.see(cyc[i % 4]); }
  assert.ok(hits >= 36, 'learns a 4-move cycle: ' + hits + '/40');
  assert.ok(pr.right > .8 && pr.sure > .4, `right ${pr.right.toFixed(2)}, sure ${pr.sure.toFixed(2)}`);
  const ch = pr.chances(); assert.ok(Math.abs(ch[0] + ch[1] + ch[2] - 1) < 1e-9, 'chances add up to 1');
  for (let i = 0; i < 40; i++) pr.see('paper');
  assert.equal(pr.guess(), 'paper', 'follows a new habit');
  pr.persist(); const pr2 = new Predict(papi, { moves: ['rock', 'paper', 'scissors'] });
  assert.ok(pr2.seen === pr.seen && pr2.guess() === 'paper', 'habits restored from the slot');
  assert.ok(pslots.get('habits').length < 400, 'small save: ' + pslots.get('habits').length);
  pr2.forget(); assert.equal(pr2.guess(), null, 'forget clears');
  let rnd = 0, pr3 = new Predict({ moves: 4, name: 'noise' }); let q3 = 5;
  for (let i = 0; i < 400; i++) { const m = (q3 = (q3 * 16807) % 2147483647) % 4; if (i > 100 && pr3.guess() === m) rnd++; pr3.see(m); }
  assert.ok(pr3.sure < .35 && rnd < 110, `random player: not fooled (sure ${pr3.sure.toFixed(2)}, ${rnd}/299 right)`);
  console.log('brains: copy, trust, drift, win rate, rules, limits, waves, plans, fixed plans, unsure, even steps, odds, predict ok');
}

// Tiny Brains round 2: player profile, fun lean, styles, tells, start, watch, Nemesis, Shadow, tune
{
  const { Brain, Wave, Player, Nemesis, Shadow, tune, liveBrains } = await import('../../src/kit/brains.js');
  // a profile shared by every game's brains: a fresh brain starts at the player's level
  const prof = {}, papi = id => ({ brains: { load: () => null, save: () => true, player: { read: () => JSON.parse(JSON.stringify(prof)), write: (k, v, n) => { prof[k] = { v, n }; return true; } } } });
  const me = new Player(papi('a'));
  assert.equal(me.skill, .5, 'skill before any notes');
  for (let i = 0; i < 40; i++) me.note('skill', .3);
  assert.ok(Math.abs(me.skill - .3) < .01, 'notes move it: ' + me.skill);
  me.note('reaction', .25); assert.equal(me.reaction, .25, 'first note is the value');
  const fresh = new Brain(papi('b'), { name: 'new', inputs: 1, actions: 2, share: false });
  assert.ok(Math.abs(fresh.skill - .3) < .01, 'a brand new brain starts at the player\'s level: ' + fresh.skill);
  for (let i = 0; i < 6; i++) fresh.result(true);
  assert.ok(prof.skill.n > 40, 'brains add to the profile after a few rounds');
  // fun: rounds tenser than usual that the player enjoyed lean towards more pressure
  let fn = null;
  const fapi = { brains: { load: () => null, save: () => true, onFun: (n, f) => { fn = f; return () => {}; } } };
  const fb = new Brain(fapi, { name: 'fun', inputs: 1, actions: 2, share: false, profile: false });
  assert.ok(fn, 'brains listen for fun signals');
  for (let r = 0; r < 30; r++) { const tense = r % 2; for (let i = 0; i < 10; i++) fb.feel(tense ? 1 : 0); fb.result(true); fn(tense ? 1 : -.5); }
  assert.ok(fb.lean > .05, 'leans to what the player enjoys: ' + fb.lean.toFixed(3));
  assert.ok(fb.lean <= .3, 'and no further than .3');
  // styles: the teacher and rules hear the personality, and it's an input
  const seen = [];
  const sb = new Brain({ name: 'styled', inputs: 2, actions: ['a', 'b'], styles: ['calm', 'bold'], teacher: (see, st) => { seen.push(st); return st === 'bold' ? 'b' : 'a'; }, limits: { react: 0, perSecond: 1e3, minNoise: 0 }, share: false, profile: false });
  assert.equal(sb.net.sizes[0], 4, 'one input per personality');
  for (let i = 0; i < 3000; i++) { sb.style = i % 2 ? 'bold' : 'calm'; sb.act([0, 0], 1 / 60); }
  assert.ok(seen.includes('bold') && seen.includes('calm'), 'the teacher hears the style');
  sb.style = 'bold'; const pb = sb.net.run(sb.input([0, 0]))[1]; sb.style = 'calm'; const pc = sb.net.run(sb.input([0, 0]))[1];
  assert.ok(pb > .7 && pc < .3, `each personality learns its own way (bold ${pb.toFixed(2)}, calm ${pc.toFixed(2)})`);
  sb.style = { bold: .7, calm: .3 }; assert.equal(sb.style, 'bold', 'mixes take the strongest name');
  const sw = new Wave(sb), m1 = sw.mind({ style: 'calm' }), m2 = sw.mind({ style: 'bold' });
  assert.ok(m1.style === 'calm' && m2.style === 'bold' && sb.style === 'bold', 'each wave mind has its own personality');
  // tells: a wind-up before a change, then the change
  const tb = new Brain({ name: 'tells', inputs: 1, actions: ['a', 'b'], teacher: s => (s[0] > 0 ? 'b' : 'a'), tells: { windup: .3 }, limits: { react: 0, perSecond: 1e3, minNoise: 0 }, share: false, profile: false });
  for (let i = 0; i < 400; i++) tb.act([i % 2 ? 1 : -1], 1 / 60);
  while (tb.telling) tb.act([-1], 1 / 60);
  for (let i = 0; i < 5 && tb.action !== 'a'; i++) tb.act([-1], 1 / 60);
  tb.act([1], 1 / 60);
  if (tb.action === 'a') { assert.ok(tb.telling && tb.telling.action === 'b', 'shows the tell first'); let n = 0; while (tb.telling) { tb.act([1], 1 / 60); n++; } assert.ok(n >= 5, 'the tell lasts: ' + n + ' frames'); assert.equal(tb.action, 'b', 'then does it'); }
  // start + watch: a starting brain from the maker's play
  const sh = new Shadow({ name: 'maker', inputs: 1, actions: ['l', 'r'], hidden: [6] });
  for (let i = 0; i < 3000; i++) { const x = Math.sin(i * 1.7); sh.watch([x], x < 0 ? 'l' : 'r'); }
  const st = new Brain({ name: 'started', inputs: 1, actions: ['l', 'r'], hidden: [6], start: sh.pack(), limits: { react: 0, minNoise: 0 }, share: false, profile: false });
  assert.ok(st.anchor && st.net.run([-.8])[0] > .8 && st.net.run([.8])[1] > .8, 'start: plays like the maker from the first frame');
  st.watch([-.5], 'l'); assert.ok(st.net.w.every(Number.isFinite), 'watch learns');
  assert.ok(liveBrains().includes(st), 'live brains are listed for the debug overlay');
  // Nemesis remembers between sessions
  const ns = new Map(), napi = { brains: { load: k => ns.get(k) ?? null, save: (k, v) => ns.set(k, v) } };
  const lines = { first: ['Hi {name}'], back: ['Back?'], long: ['{days} days!'], won: ['Lucky'], lost: ['Good try'], streak: ['{streak} wins!'] };
  const n1 = new Nemesis(napi, { name: 'grub', moves: ['l', 'r'], lines });
  assert.equal(n1.met(1e12), 'Hi grub', 'first meeting');
  n1.result(true); n1.result(true); assert.equal(n1.result(true), '3 wins!', 'streak line');
  const n2 = new Nemesis(napi, { name: 'grub', moves: ['l', 'r'], lines });
  assert.equal(n2.record.wins, 3, 'remembers the record');
  assert.equal(n2.met(1e12 + 5 * 864e5), '5 days!', 'notices time away');
  assert.ok(n2.grudge > 0, 'wants a rematch after losing');
  // tune: finds numbers that hit a target
  const t = tune({ params: { jump: [100, 900], g: [500, 2500] }, trial: p => (p.jump * p.jump) / (2 * p.g), want: 100, tries: 120, repeats: 1 });
  assert.ok(Math.abs(t.result - 100) < 5, 'tune hits the target: ' + t.result.toFixed(1));
  assert.equal(t.log.length, 120, 'logs each try');
  console.log('brains 2: profile, fun lean, styles, tells, start + watch, Nemesis, Shadow, tune ok');
}

// Tiny Brains corrections: a few examples that stick (the method of TinyDecide's corrections, on a brain's inputs)
{
  const { Brain, Wave } = await import('../../src/kit/brains.js');
  let sd = 5; const rand = () => (sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const spot = () => [rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1];
  const teacher = s => (s[0] < 0 ? 'left' : 'right');
  const opts = name => ({ name, inputs: 4, actions: ['left', 'right', 'jump', 'flee'], teacher, limits: { react: 0, perSecond: 1e4, minNoise: 0 }, share: false, profile: false });
  // the game's own AI chases; the exception it doesn't know: hurt (input 2 low) with the player near (input 3 high), flee
  const hurt = s => s[2] < -.4 && s[3] > 0, hurtSpot = () => [rand() * 2 - 1, rand() * 2 - 1, -.4 - rand() * .6, rand()];
  const made = name => { const b = new Brain(opts(name)); for (let i = 0; i < 2500; i++) b.act(spot(), 1 / 60); b.skill = 1; return b; };
  const rates = b => {
    let fixed = 0, n = 0, same = 0, m = 0; const trust = b.trust;
    for (let i = 0; i < 1200; i++) { const x = i % 3 ? spot() : hurtSpot(); b.act(x, 1 / 60); b.trust = trust; if (hurt(x)) { n++; fixed += b.action === 'flee'; } else { m++; same += b.action === teacher(x); } }
    return [fixed / n, same / m];
  };
  for (const lead of ['teacher', 'brain']) {
    const b = made('fix-' + lead); b.trust = lead === 'teacher' ? 0 : 1;
    assert.ok(b.heed === 0 && b.corrections.length === 0, 'no corrections to start with');
    const [f0, s0] = rates(b); assert.ok(f0 < .05 && s0 > .95, `${lead} leads, before: flees ${f0.toFixed(2)}, plays as taught ${s0.toFixed(2)}`);
    for (let k = 0; k < 8; k++) b.correct(hurtSpot(), 'flee');
    const [f1, s1] = rates(b);
    assert.ok(f1 > .6, `${lead} leads: eight examples fix most of the spots like them: ${f1.toFixed(2)}`);
    assert.ok(s1 > .9, `${lead} leads: and leave the rest alone: ${s1.toFixed(2)}`);
    assert.equal(b.heed, 2, 'examples that agree are trusted in full');
    b.uncorrect(); const [f2, s2] = rates(b); assert.ok(f2 < .05 && s2 > .95 && b.corrections.length === 0, 'uncorrect() forgets them');
  }
  // one example is a lean, two that agree are a fix, at that spot and at once
  const one = made('fix-one'); one.trust = 0;
  const here = [.3, -.2, .5, .1];
  one.act(here, 1 / 60); assert.equal(one.action, 'right');
  one.correct('jump');                                   // "what you just saw: the right move was jump"
  assert.deepEqual(one.corrections, [[[.3, -.2, .5, .1], 'jump']], 'correct(action) is about the spot it last decided on');
  one.correct([.34, -.16, .46, .14], 'jump');
  one.act(here, 1 / 60); assert.equal(one.action, 'jump', 'two examples that agree: it does the move there');
  one.act([-.6, .7, -.5, -.6], 1 / 60); assert.equal(one.action, 'left', 'and not somewhere else');
  // the newest word on a spot wins; examples close together that name different moves are trusted less
  one.correct(here, 'flee');
  assert.ok(!one.corrections.some(c => c[1] === 'jump' && c[0][0] === .3), 'a new word on the same spot replaces the old one');
  const torn = made('fix-torn'); torn.trust = 0;
  for (let k = 0; k < 6; k++) { const x = [.5 + rand() * .1, .5 + rand() * .1, rand() * 2 - 1, rand() * 2 - 1]; torn.correct(x, k % 2 ? 'jump' : 'flee'); }
  assert.ok(torn.heed < 2, 'examples that contradict each other are trusted less: ' + torn.heed);
  // unknown actions and spots are ignored; the newest twelve per action are kept
  torn.correct(here, 'fly'); torn.correct(null, 'jump'); assert.equal(torn.corrections.length, 6, 'ignores a move it does not have');
  const many = made('fix-many'); for (let k = 0; k < 30; k++) many.correct(hurtSpot(), 'flee');
  assert.equal(many.corrections.length, 12, 'keeps the newest twelve per action');
  // the guard rails still apply: the game's rules, and the limit on changes of mind
  const ruled = new Brain({ ...opts('fix-ruled'), rules: (see, a) => (a === 'flee' ? 'left' : a) });
  for (let k = 0; k < 8; k++) ruled.correct(hurtSpot(), 'flee');
  ruled.trust = 0; ruled.skill = 1;
  for (let i = 0; i < 300; i++) { ruled.act(hurtSpot(), 1 / 60); assert.notEqual(ruled.action, 'flee', 'the game\'s rules still win'); }
  const slow = new Brain({ ...opts('fix-slow'), limits: { react: 0, perSecond: 2, minNoise: 0 } });
  for (let k = 0; k < 8; k++) slow.correct(hurtSpot(), 'flee');
  slow.trust = 0; let changes = 0, lastA = null;
  for (let i = 0; i < 600; i++) { slow.act(i % 2 ? hurtSpot() : [.5, 0, .8, -.8], 1 / 60); if (slow.action !== lastA) { changes++; lastA = slow.action; } }
  assert.ok(changes <= 22, 'no more changes of mind a second than the limit: ' + changes + ' in 10 s');
  // the maker's own corrections come with the game and stay through reset(); the rest are saved with the brain
  const slots = new Map(), api = { brains: { load: k => slots.get(k) ?? null, save: (k, v) => { slots.set(k, v); return true; } } };
  const mine = [[[0, 0, -.8, .6], 'flee'], [[.4, -.3, -.7, .5], 'flee'], [[-.5, .5, -.9, .7], 'flee']];
  const s1 = new Brain(api, { ...opts('fix-saved'), corrections: mine });
  for (let i = 0; i < 400; i++) s1.act(spot(), 1 / 60);
  s1.correct([.8, .8, .8, .8], 'jump').correct([.75, .82, .78, .84], 'jump'); s1.persist();
  assert.ok(slots.get('fix-saved').length < 1200 && JSON.parse(slots.get('fix-saved')).c, 'corrections given while running are saved with the brain');
  const s2 = new Brain(api, { ...opts('fix-saved'), corrections: mine });
  assert.equal(s2.corrections.length, 5, 'and come back, beside the maker\'s own (not twice)');
  s2.trust = 0; s2.skill = 1;
  s2.act([.79, .8, .8, .81], 1 / 60); assert.equal(s2.action, 'jump', 'a saved correction still counts');
  s2.act([.1, .1, -.8, .6], 1 / 60); assert.equal(s2.action, 'flee', 'the maker\'s corrections count');
  s2.reset(); assert.equal(s2.corrections.length, 3, 'reset() forgets what it was shown while running, not the maker\'s own');
  // a slot with no room keeps the brain and drops the corrections
  const tight = new Map(), tapi = { brains: { load: k => tight.get(k) ?? null, save: (k, v) => (v.includes('"c":') ? false : (tight.set(k, v), true)) } };
  const tb = new Brain(tapi, opts('fix-tight')); tb.correct(here, 'jump'); tb.persist();
  assert.ok(tight.get('fix-tight') && !JSON.parse(tight.get('fix-tight')).c, 'a full slot keeps the brain without its corrections');
  // a brain with numbered actions, a personality, and a wave of minds
  const num = new Brain({ name: 'fix-num', inputs: 2, actions: 3, styles: ['calm', 'bold'], limits: { react: 0, perSecond: 1e4, minNoise: 0 }, share: false, profile: false });
  num.correct([.5, .5], 2).correct([.52, .48], 2); num.skill = 1;
  let twos = 0; for (let i = 0; i < 50; i++) twos += num.act([.5, .5], 1 / 60) === 2;
  assert.ok(twos > 40, 'numbered actions and personalities: ' + twos + '/50');
  const wave = new Wave(num), mind = wave.mind({ style: 'bold' }); let m2 = 0; for (let i = 0; i < 50; i++) m2 += mind.act([.5, .5], 1 / 60) === 2;
  assert.ok(m2 > 40, 'every mind in a wave holds to them too: ' + m2 + '/50');
  assert.ok(num.net.w.every(Number.isFinite) && one.net.w.every(Number.isFinite), 'numbers stay finite');
  console.log('brains 3: corrections fix the spots like their examples and leave the rest, lean then fix, newest word wins, trust, rules + limits, saved, reset ok');

  // two kinds of spot for one move: flee when hurt with the player near, and flee when cornered (far right and high up)
  const cornered = s => s[0] > .5 && s[1] > .5, eitherSpot = () => (rand() < .5 ? hurtSpot() : [.5 + rand() * .5, .5 + rand() * .5, rand() * 2 - 1, rand() * 2 - 1]);
  const kinds = made('fix-kinds'); kinds.trust = 0;
  for (let k = 0; k < 12; k++) kinds.correct(k % 2 ? hurtSpot() : [.5 + rand() * .5, .5 + rand() * .5, rand() * 2 - 1, rand() * 2 - 1], 'flee');
  { let fixed = 0, n = 0, same = 0, m = 0;
    for (let i = 0; i < 1500; i++) { const x = i % 3 ? spot() : eitherSpot(); kinds.act(x, 1 / 60); kinds.trust = 0; if (hurt(x) || cornered(x)) { n++; fixed += kinds.action === 'flee'; } else { m++; same += kinds.action === teacher(x); } }
    assert.ok(kinds.fix.fits[3].length === 2, 'it finds the two kinds by itself');
    assert.ok(fixed / n > .65 && same / m > .85, `two kinds of spot for one move: fixed ${(fixed / n).toFixed(2)}, the rest as taught ${(same / m).toFixed(2)}`); }
  // "not this": on the ledge (far right) going right is wrong, and the right move isn't known
  const ledge = s => s[0] > .6 && s[3] < 0, ledgeSpot = () => [.6 + rand() * .4, rand() * 2 - 1, rand() * 2 - 1, -rand()];
  for (const lead of ['teacher', 'brain']) {
    const nb = made('fix-not-' + lead); nb.trust = lead === 'teacher' ? 0 : 1;
    for (let k = 0; k < 8; k++) nb.avoid(ledgeSpot(), 'right');
    let off = 0, n = 0, same = 0, m = 0; const keep = nb.trust;
    for (let i = 0; i < 1500; i++) { const x = i % 3 ? spot() : ledgeSpot(); nb.act(x, 1 / 60); nb.trust = keep; if (ledge(x)) { n++; off += nb.action === 'right'; } else { m++; same += nb.action === teacher(x); } }
    assert.ok(off / n < .3 && same / m > .9, `${lead} leads, "not this": still goes right on the ledge ${(off / n).toFixed(2)}, the rest as taught ${(same / m).toFixed(2)}`);
  }
  // avoid() alone is about what it just did; a "do" on the same spot takes the "not" back; recalled says what shaped a move
  const pet = made('fix-pet'); pet.trust = 0;
  pet.act([.8, 0, 0, -.5], 1 / 60); assert.equal(pet.action, 'right'); assert.equal(pet.recalled, null, 'nothing recalled before any correction');
  pet.avoid(); assert.deepEqual(pet.corrections, [[[.8, 0, 0, -.5], 'right', false]], 'avoid() is about the move it just made');
  pet.avoid([.82, .04, -.03, -.46], 'right');
  pet.act([.8, 0, 0, -.5], 1 / 60); assert.notEqual(pet.action, 'right', 'two "not this" examples: it makes another move there');
  assert.ok(pet.recalled && pet.recalled.action === 'right' && pet.recalled.not && pet.recalled.like > .3, 'recalled: told not to go right here');
  pet.act([-.7, -.6, .5, .6], 1 / 60); assert.equal(pet.recalled, null, 'and nothing recalled somewhere else');
  pet.correct([.8, 0, 0, -.5], 'right'); assert.ok(!pet.corrections.some(c => c[2] === false && c[0][0] === .8), 'a "do" on the same spot takes the "not" back');
  // saved, and given by the maker as [see, action, false]
  const ns2 = new Map(), napi2 = { brains: { load: k => ns2.get(k) ?? null, save: (k, v) => { ns2.set(k, v); return true; } } };
  const g1 = new Brain(napi2, { ...opts('fix-nots'), corrections: [[[.9, .9, .9, .9], 'jump', false]] });
  g1.avoid([.1, .2, .3, .4], 'left').correct([-.5, -.5, -.5, -.5], 'flee'); g1.persist();
  const g2 = new Brain(napi2, { ...opts('fix-nots'), corrections: [[[.9, .9, .9, .9], 'jump', false]] });
  assert.deepEqual(g2.corrections.map(c => c[1] + (c[2] === false ? '!' : '')).sort(), ['flee', 'jump!', 'left!'], 'both kinds are saved and come back');
  // each mind in a wave corrects the spot it last decided on itself
  const pack = new Brain(opts('fix-pack')), wv = new Wave(pack), ma = wv.mind(), mb = wv.mind();
  ma.act([.5, .5, .5, .5], 1 / 60); mb.act([-.5, -.5, -.5, -.5], 1 / 60);
  ma.correct('jump'); mb.avoid('left');
  assert.deepEqual(pack.corrections, [[[.5, .5, .5, .5], 'jump'], [[-.5, -.5, -.5, -.5], 'left', false]], 'a mind\'s correction is about its own last spot');
  console.log('brains 4: two kinds of spot for one move, "not this", recalled, saved, minds ok');
}

// Tiny Brains memory (opts.memory): which move made things exciting in which kind of spot, learned at once from feel()
// (the positive "density bank" of Rob's compression research in real numbers, its block erase, and trust per kind of
// disagreement with the teacher). Made-up game: the exciting move differs from the teacher's in 30% of spots.
{
  const { Brain, Wave } = await import('../../src/kit/brains.js');
  const rngOf = seed => { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };
  const gauss = r => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(6.283185 * r());
  const teacher = s => (s[0] > 0 ? 1 : 0) + (s[1] > 0 ? 2 : 0);
  const exciting = (s, shift = 1) => (s[2] > .4 ? (teacher(s) + shift) % 4 : teacher(s));
  const quiet = { profile: false, share: false, fun: false };
  let uid = 0;
  // a delta rule on the same pairs (the control the bank is measured against)
  const delta = mem => {
    mem.write = function (c, x, r, wt = 1) { let f = 0, xx = 0; for (let i = 0; i < this.N; i++) { f += c.w[i] * x[i]; xx += x[i] * x[i]; } const e = r - f; for (let i = 0; i < this.N; i++) c.w[i] += wt * .05 * e * x[i] / (1 + xx) * 4; if (wt >= 1) { c.n++; c.slow += (Math.abs(e) - c.slow) * .02; } };
    mem.read = function (c, x) { let f = 0; for (let i = 0; i < this.N; i++) f += c.w[i] * x[i]; this.f = f; this.unseen = c.n < 8 ? 1 : 0; this.sd = Math.max(c.slow, this.size * .3) / Math.sqrt(Math.max(1, c.n)); return this; };
    mem.eraseOn = false;
  };
  const play = (b, seed, steps, { change = 0, from = 0, feel = true } = {}) => {
    const r = rngOf(seed * 9973 + 1), part = []; let right = 0;
    for (let i = 0; i < steps; i++) {
      const s = [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1, r() * 2 - 1], good = exciting(s, change && i >= change ? 3 : 1), ok = b.act(s, 1) === good;
      if (i >= from) right += ok;
      if (feel) b.feel(Math.max(-2, Math.min(2, (ok ? 1 : -.3) + gauss(r) * .5)));
      if ((i + 1) % 500 === 0) { part.push(right / 500); right = 0; }
    }
    return part;
  };
  const make = (memory, extra = {}) => new Brain(null, { name: 'mem' + uid++, inputs: 4, actions: 4, teacher, ...quiet, memory, ...extra });
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  const plain = make(false); play(plain, 1, 400); assert.ok(plain.mem === null && plain.remembered === null, 'memory: false never switches on');
  // memory unset: it switches itself on where feel() follows most decisions, and stays off where it's rare
  const often = make(undefined); assert.ok(often.mem === null, 'memory unset starts off');
  play(often, 1, 140); assert.ok(often.mem === null, 'and waits to see how often feel() comes');
  play(often, 1, 200); assert.ok(often.mem !== null, 'then switches itself on where feel() follows most decisions');
  const rare = make(undefined), rr = rngOf(21);
  for (let i = 0; i < 3000; i++) { rare.act([rr() * 2 - 1, rr() * 2 - 1, rr() * 2 - 1, rr() * 2 - 1], 1); if (i % 5 === 0) rare.feel(1); }
  assert.ok(rare.mem === null, 'and stays off where feel() is rare (one decision in five)');
  often.reset(); assert.ok(often.mem === null, 'reset() switches a self-started memory off again');
  const runs = { today: [], memory: [], delta: [] };
  for (let seed = 1; seed <= 6; seed++) for (const k in runs) { const b = make(k !== 'today'); if (k === 'delta') delta(b.mem); runs[k].push(avg(play(b, seed, 2000).slice(2))); }
  const [t, m, d] = [avg(runs.today), avg(runs.memory), avg(runs.delta)];
  assert.ok(m > t + .08, `memory: right moves ${m.toFixed(3)} by 1,000 to 2,000 decisions, the teacher alone ${t.toFixed(3)}`);
  assert.ok(m > d + .03, `memory beats a delta rule of the same size: ${m.toFixed(3)} against ${d.toFixed(3)}`);
  // it says when it changed a move, and keeps to the brain's rules
  const shown = make(true); play(shown, 7, 1500); let said = 0, kept = true;
  shown.rules = (s, a) => (a === 3 ? 0 : a);
  const r7 = rngOf(77); for (let i = 0; i < 300; i++) { const s = [r7() * 2 - 1, r7() * 2 - 1, .8, r7() * 2 - 1]; const a = shown.act(s, 1); if (shown.remembered) said++; if (a === 3) kept = false; }
  assert.ok(said > 100 && kept, `brain.remembered says when memory changed the move (${said} of 300), and the game's rules still win`);
  assert.ok(typeof make(true).remembered === 'object', 'remembered is null before any decision');
  // the block erase: the exciting move changes, and it follows the player again
  const back = []; for (let seed = 1; seed <= 4; seed++) { const b = make(true); const p = play(b, seed, 6000, { change: 3000 }); back.push([avg(p.slice(3, 6)), avg(p.slice(10, 12)), b.mem.erased]); }
  const [before, after, wiped] = [avg(back.map(x => x[0])), avg(back.map(x => x[1])), avg(back.map(x => x[2]))];
  assert.ok(wiped >= 1 && after > before - .05, `it follows a player who changes: ${before.toFixed(3)} before, ${after.toFixed(3)} 2,000 decisions after (${wiped} wipes)`);
  // saved with the brain, and what it remembers is used at once by the next one of that name
  const slots = new Map(), api = { brains: { load: k => slots.get(k) ?? null, save: (k, v) => { slots.set(k, v); return true; } } };
  const first = new Brain(api, { name: 'kept', inputs: 4, actions: 4, teacher, ...quiet, memory: true }); play(first, 3, 1500); first.persist();
  assert.ok(/"m":/.test(slots.get('kept')) && slots.get('kept').length < 4096, 'the memory is saved with the brain, inside its slot: ' + slots.get('kept').length);
  const again = new Brain(api, { name: 'kept', inputs: 4, actions: 4, teacher, ...quiet, memory: true });
  assert.ok(again.mem.cells.size > 0, 'and comes back');
  const fresh = new Brain(null, { name: 'kept-fresh', inputs: 4, actions: 4, teacher, ...quiet, memory: true });
  const [ra, rf] = [avg(play(again, 9, 500, { feel: false })), avg(play(fresh, 9, 500, { feel: false }))];
  assert.ok(ra > rf + .08, `a brain that comes back plays what it remembered, before any feel(): ${ra.toFixed(3)} against ${rf.toFixed(3)}`);
  const full = new Map(), fapi = { brains: { load: k => full.get(k) ?? null, save: (k, v) => (v.includes('"m":') ? false : (full.set(k, v), true)) } };
  const tight = new Brain(fapi, { name: 'tight', inputs: 4, actions: 4, teacher, ...quiet, memory: true }); play(tight, 4, 300); tight.persist();
  assert.ok(full.get('tight') && !full.get('tight').includes('"m":'), 'a full slot keeps the brain and drops the memory');
  // reset() forgets it
  first.reset(); assert.equal(first.mem.cells.size, 0, 'reset() forgets what it remembered');
  // every enemy of a wave remembers its own moments in the one memory
  const wb = make(true), wave = new Wave(wb), rw = rngOf(5);
  for (let k = 0; k < 20; k++) { const minds = [wave.mind(), wave.mind()]; for (let i = 0; i < 60; i++) for (const mind of minds) { const s = [rw() * 2 - 1, rw() * 2 - 1, rw() * 2 - 1, rw() * 2 - 1]; const a = mind.act(s, 1); mind.feel(a === exciting(s) ? 1 : -.3); } for (const mind of minds) mind.done(); }
  assert.ok(wb.mem.cells.size > 4 && wb.net.w.every(Number.isFinite), 'wave minds write to the brain\'s memory');
  // trust per kind of disagreement: a starting brain better than the teacher in one kind of spot and worse in another
  const mixed = s => (s[2] > .4 ? (teacher(s) + 1) % 4 : s[3] > .4 ? (teacher(s) + 2) % 4 : teacher(s));
  const maker = new Brain(null, { name: 'mem-maker', inputs: 4, actions: 4, hidden: [16], ...quiet }), rm = rngOf(11);
  for (let i = 0; i < 30000; i++) { const s = [rm() * 2 - 1, rm() * 2 - 1, rm() * 2 - 1, rm() * 2 - 1]; maker.watch(s, mixed(s), .05); }
  const start = maker.pack(), mix = {};
  for (const k of ['today', 'trust']) {
    mix[k] = [];
    for (let seed = 1; seed <= 3; seed++) {
      const b = new Brain(null, { name: 'mem-mix' + uid++, inputs: 4, actions: 4, hidden: [16], teacher, start, learn: 0, ...quiet, memory: k === 'trust' ? { margin: 99 } : false });
      b.steps = 2001; b.trust = .5; b.agree = .9;
      mix[k].push(avg(play(b, seed, 3000).slice(2)));
    }
  }
  assert.ok(avg(mix.trust) > avg(mix.today) + .08, `trust kept per kind of disagreement: ${avg(mix.trust).toFixed(3)} against ${avg(mix.today).toFixed(3)}`);
  // what a decision costs
  const cost = make(true); play(cost, 2, 600); const t0 = performance.now(), rc = rngOf(3); for (let i = 0; i < 4000; i++) { cost.act([rc() * 2 - 1, rc() * 2 - 1, rc() * 2 - 1, rc() * 2 - 1], 1); cost.feel(rc()); }
  const us = (performance.now() - t0) / 4000 * 1000; assert.ok(us < 200, 'a decision and a feel() with memory: ' + us.toFixed(1) + ' microseconds');
  console.log(`brains 8: switches itself on, memory ${m.toFixed(2)} vs teacher ${t.toFixed(2)} vs delta ${d.toFixed(2)}, follows a change, remembered, saved, wave minds, trust per kind ${avg(mix.trust).toFixed(2)} vs ${avg(mix.today).toFixed(2)}, ${us.toFixed(0)} µs ok`);
}

// ---- Tiny Brains: a dial for opponents that aren't brains
{
  const { Dial, Player } = await import('../../src/kit/brains.js');
  const { Director } = await import('../../src/kit/pacing.js');
  const { Search } = await import('../../src/kit/solve.js');
  const { Pitch, Team } = await import('../../src/kit/sports.js');
  let sd = 11; const rand = () => (sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0) / 2 ** 32, sig = x => 1 / (1 + Math.exp(-x));
  // a made-up player of strength ps against an opponent as strong as the dial says
  const season = (ps, o = {}) => {
    const d = new Dial(null, { name: 'dial-' + ps + (o.tag || ''), profile: false, ...o });
    let wins = 0, run = 0, worst = 0, sum = 0;
    for (let r = 0; r < 300; r++) {
      const won = rand() < sig((ps - d.skill) * 7 + .4); d.result(won);
      run = won ? 0 : run + 1; worst = Math.max(worst, run);
      if (r >= 200) { wins += won; sum += d.skill; }
      assert.ok(d.skill >= d.lo && d.skill <= d.hi && isFinite(d.winRate), 'the dial stays in its range');
    }
    return { rate: wins / 100, skill: sum / 100, worst, d };
  };
  const weak = season(.15), mid = season(.5), strong = season(.95);
  assert.ok(weak.rate >= .45, 'a weak player still wins often: ' + weak.rate);
  assert.ok(Math.abs(mid.rate - .6) <= .15, 'a middling player wins about the target: ' + mid.rate);
  assert.ok(strong.skill > mid.skill + .1 && mid.skill > weak.skill + .1, `the dial follows the player: ${weak.skill.toFixed(2)} ${mid.skill.toFixed(2)} ${strong.skill.toFixed(2)}`);
  assert.ok(weak.worst <= 8, 'a losing run always ends: ' + weak.worst);
  const half = season(.5, { target: .4, tag: 't' });
  assert.ok(Math.abs(half.rate - .4) <= .15 && half.skill > mid.skill, 'a lower target is a harder opponent: ' + half.rate);
  const ranged = season(.95, { range: [.3, .7], tag: 'r' });
  assert.ok(ranged.skill <= .7 + 1e-9 && ranged.d.level(5) === 5 && new Dial({ name: 'lv', range: [.3, .7], start: .3, profile: false }).level(5) === 1, 'it keeps to its range, and level() spreads the range over the levels');
  // three losses in a row: a big step down; a draw is half a win
  const d3 = new Dial({ name: 'three', start: .6, profile: false }); const before = d3.skill;
  d3.result(false); d3.result(false); d3.result(false);
  assert.ok(d3.skill <= before - .25, 'three losses in a row bring relief: ' + d3.skill.toFixed(2));
  const dd = new Dial({ name: 'draws', profile: false, odds: false }); for (let i = 0; i < 40; i++) dd.result('draw');
  assert.ok(Math.abs(dd.winRate - .5) < .01 && dd.skill < .5, 'a run of draws is below a 60% target, so it eases off');
  // it stands in for a number
  const dn = new Dial({ name: 'num', start: .7, profile: false });
  assert.ok(Math.abs((1 - dn) - .3) < 1e-9 && dn > .4 && +dn === .7 && Math.max(0, dn) === .7, 'it stands in for its number in sums');
  // saved and brought back; a new dial starts at the player's usual level
  const saved = new Map(), prof = {};
  const api = { brains: { load: n => saved.get(n) ?? null, save: (n, t) => { saved.set(n, t); return true; }, player: { read: () => JSON.parse(JSON.stringify(prof)), write: (k, v, n) => { prof[k] = { v, n }; return true; } } } };
  const s1 = new Dial(api, { name: 'kept' }); for (let i = 0; i < 12; i++) s1.result(true);
  const s2 = new Dial(api, { name: 'kept' });
  assert.ok(s1.skill > .6 && Math.abs(s2.skill - s1.skill) < .002 && s2.rounds === 12 && saved.get('kept').length < 200, 'saved in a few bytes and brought back: ' + saved.get('kept').length);
  assert.ok(new Player(api).count('skill') > 0 && new Dial(api, { name: 'next-game' }).skill > .55, 'a new game starts at the player\'s usual level');
  assert.equal(new Dial(api, { name: 'own', start: .2 }).skill, .2, 'start wins over the profile');
  s2.forget(); assert.ok(new Dial(api, { name: 'kept', profile: false }).skill === .5, 'forget() starts it again');
  // the kits take it: a director, a search, a team
  const at = (dial, t) => { const dr = new Director({ over: 60, dial }); dr.update(t); return dr.level; };
  assert.ok(Math.abs(at(null, 30) - at(.5, 30)) < 1e-9 && Math.abs(at(null, 90) - 1) < 1e-9, 'a director with no dial, or one at the middle, is the game as made');
  const lo = new Dial({ name: 'dlo', start: .1, profile: false }), hi = new Dial({ name: 'dhi', start: .9, profile: false });
  assert.ok(at(hi, 30) > at(null, 30) + .1 && at(lo, 30) < at(null, 30) - .1 && at(lo, 500) < .75 && at(hi, 500) === 1, `a director climbs sooner for a winner, later and lower for a loser: ${at(lo, 30).toFixed(2)} ${at(null, 30).toFixed(2)} ${at(hi, 30).toFixed(2)}`);
  // a counting game: take 1 to 3, the one who takes the last wins; from 21 the best move is to take 1
  const game = { moves: s => [1, 2, 3].filter(m => m <= s.n), play: (s, m) => ({ n: s.n - m, turn: 1 - s.turn }), over: s => s.n === 0, score: (s, me) => (s.n === 0 ? (s.turn === me ? -1000 : 1000) : 0), turn: s => s.turn };
  const dsearch = new Search(game);
  const picks = dial => { let best = 0; for (let i = 0; i < 60; i++) if (dsearch.best({ n: 21, turn: 0 }, { skill: dial, depth: 12, time: 200, rng: () => rand() }) === 1) best++; return best; };
  const top = picks(new Dial({ name: 'smax', start: 1, profile: false })), low = picks(new Dial({ name: 'smin', start: .05, profile: false }));
  assert.ok(top === 60 && low < 55, `a search plays its best at a full dial and slips at a low one: ${top} ${low}`);
  const pitch = new Pitch({ w: 200, h: 300 }), td = new Dial({ name: 'team', start: .2, profile: false }), team = new Team(pitch, 1, { skill: td });
  const world = { ball: { x: 100, y: 150, vx: 0, vy: 0 }, foes: [] };
  team.think(world, 1); const slow = team.thinkT; td.skill = .9; team.think(world, 1); const quick = team.thinkT;
  assert.ok(slow > quick + .1, `a team reads the dial each time it thinks: ${slow.toFixed(2)} ${quick.toFixed(2)}`);
  console.log(`brains 5: a dial follows the player (weak ${(weak.rate * 100).toFixed(0)}% at ${weak.skill.toFixed(2)}, middling ${(mid.rate * 100).toFixed(0)}% at ${mid.skill.toFixed(2)}, strong ${(strong.rate * 100).toFixed(0)}% at ${strong.skill.toFixed(2)}), saved, kits take it ok`);
}

// ---- brains 7: a coach for things that decide by rules (gs.brains.Coach; Team, Squad, Choose and Tree take one)
{
  const { Coach } = await import('../../src/kit/brains.js');
  const { Team, Pitch } = await import('../../src/kit/sports.js');
  const { Squad, CoverMap } = await import('../../src/kit/tactics.js');
  const { Tree, Choose } = await import('../../src/kit/bt.js');
  let sd = 7; const R = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; }, rnd = (a, b) => a + (b - a) * R();
  // a keeper's rules: dive when the ball is near and fast, else stay. The lesson: near, slow and alone -> rush
  const rules = s => (s[0] > .7 && s[1] > .5 ? 'dive' : 'stay'), spot = () => [R(), R(), R() < .5 ? 1 : 0];
  const lesson = s => s[0] > .72 && s[1] < .28 && s[2] === 1, nearIt = s => s[0] > .55 && s[1] < .45 && s[2] === 1;
  const taught = n => {
    let inOk = 0, IN = 0, same = 0, OUT = 0;
    for (let t = 0; t < 6; t++) {
      const c = new Coach({ name: `k${n}-${t}`, inputs: 3, actions: ['stay', 'dive', 'rush'], save: false });
      for (let i = 0; i < 200; i++) { const s = spot(); assert.equal(c.pick(s, rules(s)), rules(s), 'with nothing taught it is the rules'); }
      for (let i = 0; i < n; i++) c.correct([rnd(.74, 1), rnd(0, .26), 1], 'rush');
      for (let i = 0; i < 500; i++) { const s = spot(), a = c.pick(s, rules(s)); if (lesson(s)) { IN++; if (a === 'rush') inOk++; } else if (!nearIt(s)) { OUT++; if (a === rules(s)) same++; } }
    }
    return { inside: inOk / IN, outside: same / OUT };
  };
  const one = taught(1), four = taught(4);
  assert.ok(one.inside > .9 && one.outside > .9 && four.inside > .97 && four.outside > .93, `a coach changes the lesson's spots and leaves the rest: ${JSON.stringify([one, four])}`);
  const c = new Coach({ name: 'not', inputs: 3, actions: ['stay', 'dive', 'rush'], save: false });
  assert.equal(new Coach({ name: 'bare', save: false }).pick([1, 2], 'x'), 'x', 'a coach no kit has shaped yet passes the rules through');
  for (let i = 0; i < 200; i++) { const s = spot(); c.pick(s, rules(s)); }
  for (let i = 0; i < 4; i++) c.avoid([rnd(.75, 1), rnd(.6, 1), 1], 'dive');
  let n = 0, rush = 0; for (let i = 0; i < 1500; i++) { const s = spot(); if (!(s[0] > .78 && s[1] > .63 && s[2] === 1)) continue; n++; if (c.pick(s, ['dive', 'rush', 'stay']) === 'rush') rush++; }
  assert.ok(rush / n > .95 && c.recalled && c.recalled.not && c.recalled.action === 'dive', `"not this" goes to the rules' next best: ${rush}/${n} ${JSON.stringify(c.recalled)}`);
  assert.equal(c.pick([.9, .9, 1], ['dive', 'stay']), 'stay', 'and never to a move that is not in the list');
  assert.ok(c.lean([.9, .9, 1])[1] < -3 && c.lean([.1, .1, 0]) === null && c.heed === 2 && c.corrections.length === 4, 'lean, heed and corrections say what it holds');
  const mem = new Map(), api = { brains: { load: k => mem.get(k) ?? null, save: (k, t) => (mem.set(k, t), true) } };
  const a = new Coach(api, { name: 'kept', inputs: 3, actions: ['stay', 'dive', 'rush'] }); a.pick([.9, .1, 1], 'stay'); a.correct('rush'); a.correct([.8, .2, 1], 'rush');
  const b = new Coach(api, { name: 'kept' }); assert.equal(b.pick([.85, .15, 1], 'stay'), 'stay', 'unshaped: the rules'); b.shape(3, ['stay', 'dive', 'rush']);
  assert.ok(b.corrections.length === 2 && b.pick([.85, .15, 1], 'stay') === 'rush' && mem.get('kept').length < 120, 'saved with the game\'s brains and read back once a kit shapes it');
  b.uncorrect('nonsense'); assert.equal(b.corrections.length, 2); b.uncorrect(); assert.equal(new Coach(api, { name: 'kept', inputs: 3, actions: ['stay', 'dive', 'rush'] }).corrections.length, 0, 'uncorrect() forgets');

  // a team: out wide near the goal its rules shoot; told "pass" there three times, it passes from out wide and still shoots from the middle
  const P = new Pitch({ w: 300, h: 500 }), mk = coach => { const t = new Team(P, 0, { formation: '2-2', rnd: () => .5, coach }); t.players[1].x = 150; t.players[1].y = 95; t.players[2].x = 60; t.players[2].y = 300; t.players[3].x = 240; t.players[3].y = 300; return t; };
  const foes = [{ x: 150, y: 6 }, { x: 150, y: 260 }], doAt = (t, x, y) => { const p = t.players[0]; p.x = x; p.y = y; return t.think({ ball: { x, y, vx: 0, vy: 0, owner: p }, foes }, 1).get(p); };
  const plain = mk(null), team = mk(true);
  for (let i = 0; i < 150; i++) { const x = rnd(20, 280), y = rnd(30, 470), u = doAt(plain, x, y), v = doAt(team, x, y); assert.ok(u.do === v.do && u.x === v.x && u.y === v.y, `a coached team with nothing taught plays as before: ${u.do} ${v.do}`); }
  for (const [x, y] of [[40, 70], [55, 95], [45, 85]]) { assert.equal(doAt(plain, x, y).do, 'shoot', 'its rules shoot from out wide'); doAt(team, x, y); team.coach.correct('pass'); }
  let wide = 0, mid = 0, far = 0; for (let i = 0; i < 40; i++) { if (doAt(team, rnd(30, 60), rnd(65, 110)).do === 'pass') wide++; if (doAt(team, rnd(130, 170), rnd(100, 125)).do === 'shoot') mid++; const x = rnd(20, 280), y = rnd(250, 470); if (doAt(team, x, y).do === doAt(plain, x, y).do) far++; }
  assert.ok(wide >= 36 && mid >= 36 && far >= 36 && team.coach.recalled === null, `a team told "pass" out wide passes there, and plays its own game elsewhere: ${wide} ${mid} ${far}`);
  team.coach.uncorrect(); for (const [x, y] of [[150, 110], [140, 120], [160, 105]]) { doAt(team, x, y); team.coach.avoid('shoot'); }
  assert.ok(doAt(team, 150, 112).do !== 'shoot' && doAt(team, 150, 30).do === 'shoot', '"not a shot from there" and he passes or runs on; close in he still shoots');

  // a squad: the man at the back who can't see the target is told to go round; then he does, in spots like it
  const sees = (m, t) => Math.abs(m.x - t.x) < 6, men = () => [{ x: 2, y: 8 }, { x: 4, y: 9 }, { x: 14, y: 16 }], tgt = { x: 3, y: 0 };
  const run = (sq, ms, far) => { ms[2].x = far.x; ms[2].y = far.y; sq.nextThink = 0; sq.lastFlank = sq.t; sq.update(.01, tgt); return ms[2].order.role; };
  const m0 = men(), m1 = men(), s0 = new Squad(m0, { sees, think: .1, rng: () => .5, cover: false }), s1 = new Squad(m1, { sees, think: .1, rng: () => .5, cover: false, coach: true });
  for (let i = 0; i < 60; i++) { const f = { x: rnd(0, 20), y: rnd(4, 20) }; run(s0, m0, f); run(s1, m1, f); assert.deepEqual(m1.map(m => m.order.role), m0.map(m => m.order.role), 'a coached squad with nothing taught gives the orders it always did'); }
  for (const f of [{ x: 14, y: 16 }, { x: 15, y: 15 }, { x: 13, y: 17 }]) { assert.equal(run(s0, m0, f), 'advance', 'its rules send him forward'); run(s1, m1, f); s1.correct(m1[2], 'flank'); }
  assert.ok(run(s1, m1, { x: 14.5, y: 16.5 }) === 'flank' && s1.recalled(m1[2]).action === 'flank' && m1[0].order.role !== 'flank', `told to go round, he does (${m1[2].order.role}), and the others are as they were`);
  s1.coach.uncorrect(); for (const f of [{ x: 14, y: 16 }, { x: 15, y: 15 }, { x: 13, y: 17 }]) { run(s1, m1, f); s1.avoid(m1[2], 'advance'); }
  assert.ok(run(s1, m1, { x: 14.2, y: 16.2 }) !== 'advance' && s1.recalled(m1[2]).not && run(s1, m1, { x: 3, y: 9 }) === run(s0, m0, { x: 3, y: 9 }), `"not what he was told, there" and he is given the next role (${m1[2].order.role})`);
  // "not that cover"
  const lv = ['..........', '..#....#..', '..........', '..........', '..........'], cm = new CoverMap(10, 5, (cc, r) => lv[r]?.[cc] === '#');
  const from = { x: 2.5, y: 3.5 }, threat = { x: 2.5, y: -6 }, first = cm.find(from, threat, { band: [0, 99] });
  cm.avoid(first); const second = cm.find(from, threat, { band: [0, 99] }); cm.forgive();
  assert.ok(first && second && second !== first && cm.find(from, threat, { band: [0, 99] }) === first, 'cover.avoid(spot): the next man takes other cover; forgive() takes it back');

  // a pet's wants: it sleeps when tired; told to eat when it is tired AND starving, it does, and still sleeps when only tired
  const s = { food: .5, tired: .5, near: 0 }, want = new Choose({ eat: [() => 1 - s.food, Choose.quad], sleep: () => s.tired, play: () => s.near * .5 }, { stick: 0, coach: true });
  const wants = (food, tired) => { s.food = food; s.tired = tired; return want.pick(); };
  for (let i = 0; i < 100; i++) wants(R(), R());
  for (const [f, t] of [[.1, .9], [.15, .85], [.05, .95]]) { wants(f, t); assert.ok(want.scores.sleep > want.scores.eat, 'its own scores say sleep'); want.coach.correct('eat'); }
  let eats = 0, sleeps = 0; for (let i = 0; i < 30; i++) { if (wants(rnd(.05, .15), rnd(.85, .95)) === 'eat') eats++; if (wants(rnd(.6, .9), rnd(.7, .95)) === 'sleep') sleeps++; }
  assert.ok(eats >= 28 && sleeps >= 28, `a coached Choose: ${eats} ${sleeps}`);

  // a tree: "not Chase when weak" and it walks instead; told "Flee when cornered", the Told branch takes it
  const me = { hp: 10, sees: true, cornered: 0, log: [] };
  const tree = new Tree(`root { selector {
      sequence { condition [Told, "Flee"] action [Flee] }
      sequence { condition [Sees] action [Chase] }
      action [Walk]
  } }`, { Sees: () => me.sees, Flee: () => { me.log.push('flee'); return Tree.ok; }, Chase: () => { me.log.push('chase'); return Tree.ok; }, Walk: () => { me.log.push('walk'); return Tree.ok; } },
  { coach: true, see: () => [me.hp / 10, me.cornered] });
  const does = (hp, cornered) => { me.hp = hp; me.cornered = cornered; me.log.length = 0; tree.update(.1); return me.log[me.log.length - 1]; };
  for (let i = 0; i < 100; i++) assert.equal(does(rnd(0, 10), R() < .3 ? 1 : 0), 'chase', 'a coached tree with nothing taught runs as written');
  for (const hp of [1, 2, 1.5]) { does(hp, 0); tree.avoid('Chase'); }
  assert.ok(does(1.2, 0) === 'walk' && tree.told.not && does(8, 0) === 'chase', 'an action told "not here" fails there, and the tree goes on to its next branch');
  for (const hp of [6, 7, 8]) { me.hp = hp; me.cornered = 1; tree.correct('Flee'); }
  assert.ok(does(7.5, 1) === 'flee' && does(7.5, 0) === 'chase', `Told is true in moments like the ones it was told about: ${me.log}`);
  console.log(`brains 7: a coach for rules: one example ${(one.inside * 100).toFixed(0)}% in the lesson's spots and ${(one.outside * 100).toFixed(0)}% unchanged elsewhere, four ${(four.inside * 100).toFixed(0)}% and ${(four.outside * 100).toFixed(0)}%; "not this", saved; a team, a squad, cover, a Choose and a tree take it ok`);
}

// ---- Tiny Brains: teach by example (a learner for hand signs, poses, phone moves and sounds)
{
  // (last in the file: the motion kit needs the browser stand-ins the device tests above put in place)
  globalThis.window ??= globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {};
  const { Examples } = await import('../../src/kit/brains.js');
  const { Hands, Body } = await import('../../src/kit/vision.js');
  const { Moves } = await import('../../src/kit/motion.js');
  const { Sounds } = await import('../../src/kit/hear.js');
  let sd = 5; const rand = () => (sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += rand(); return (u - 3) / Math.sqrt(.5); };
  // a made-up hand as the tracker gives it (21 points in the camera picture) from five finger curls,
  // with the wobble of a real take: each curl, each finger's spread, a turn of the whole hand, each point
  const BASE = [-50, -18, -4, 10, 26].map(a => a * Math.PI / 180), LEN = [[.3, .3, .28, .24], [.95, .42, .26, .22], [1, .46, .3, .24], [.94, .42, .28, .22], [.84, .32, .2, .18]];
  const hands = Object.create(Hands.prototype);
  const hand = (curls, { at = [.5, .5], size = .12, turn = 0, left = false, aspect = 1 } = {}) => {
    const t = turn + gauss() * 8 * Math.PI / 180, pts = [{ x: 0, y: 0 }];
    for (let f = 0; f < 5; f++) {
      let a = BASE[f] + gauss() * 4 * Math.PI / 180 + t, x = 0, y = 0; const c = Math.max(0, Math.min(1, curls[f] + gauss() * .08));
      LEN[f].forEach((l, j) => { if (j) a += c * (f ? 1.5 : .9) * (f ? 1 : -1) * (j === 1 ? .9 : 1); x += Math.sin(a) * l; y -= Math.cos(a) * l; pts.push({ x: x + gauss() * .02, y: y + gauss() * .02 }); });
    }
    // the camera picture is not mirrored; a "right" hand on screen is what the tracker calls Left
    const lm = pts.map(q => ({ x: 1 - (at[0] + (left ? -q.x : q.x) * size / aspect), y: at[1] + q.y * size }));
    hands.read({ landmarks: [lm], handednesses: [[{ categoryName: left ? 'Right' : 'Left' }]], aspect });
    return hands.list[0];
  };
  const SIGNS = { open: [0, 0, 0, 0, 0], fist: [1, 1, 1, 1, 1], point: [1, 0, 1, 1, 1], two: [1, 0, 0, 1, 1], three: [1, 0, 0, 0, 1], horns: [1, 0, 1, 1, 0], thumb: [0, 1, 1, 1, 1], call: [0, 1, 1, 1, 0], four: [1, 0, 0, 0, 0], gun: [0, 0, 1, 1, 1] };
  const first = hand(SIGNS.two);
  assert.ok(first.shape.length === 40 && first.side === 'right' && first.shape.every(v => Math.abs(v) < 2), 'a hand\'s shape is 40 numbers about -1..1');
  const six = ['point', 'two', 'three', 'four', 'horns', 'gun'];
  const score = (K, opts = {}, how = {}) => {
    let right = 0, wrong = 0, n = 0, unseen = 0, yes = 0;
    for (let rep = 0; rep < 4; rep++) {
      const ex = new Examples({ name: 'signs' + K + rep, save: false, of: 'hand', ...opts });
      for (const k of six) for (let i = 0; i < K; i++) ex.add(k, hand(SIGNS[k]).shape);
      for (const k of six) for (let t = 0; t < 40; t++) { const g = ex.guess(hand(SIGNS[k], how).shape); n++; if (g && g.name === k) right++; else if (g) wrong++; }
      for (const k of ['open', 'fist', 'thumb', 'call']) for (let t = 0; t < 20; t++) { unseen++; if (ex.guess(hand(SIGNS[k]).shape)) yes++; }
    }
    return { right: right / n, wrong: wrong / n, unseen: yes / unseen };
  };
  const one = score(1), three = score(3), five = score(5);
  assert.ok(one.right > .7 && three.right > .88 && five.right > .9, `hand signs are known again: ${one.right.toFixed(2)} ${three.right.toFixed(2)} ${five.right.toFixed(2)}`);
  assert.ok(three.wrong < .03 && five.wrong < .03, `and seldom taken for another: ${three.wrong.toFixed(3)} ${five.wrong.toFixed(3)}`);
  assert.ok(three.unseen < .1 && five.unseen < .1, `signs it was never shown are mostly none of them: ${three.unseen.toFixed(2)} ${five.unseen.toFixed(2)}`);
  // wherever the hand is, however near, on a wide picture, and with the other hand
  const moved = score(3, {}, { at: [.2, .7], size: .05, aspect: 16 / 9 }), other = score(3, {}, { left: true });
  assert.ok(moved.right > .88 && other.right > .88, `a sign is the same far away in a corner, and made with the other hand: ${moved.right.toFixed(2)} ${other.right.toFixed(2)}`);
  // which way it points is part of the sign: thumbs up and thumbs down
  const ud = new Examples({ name: 'updown', save: false, of: 'hand' });
  for (let i = 0; i < 3; i++) { ud.add('up', hand(SIGNS.thumb, { turn: Math.PI / 2 }).shape); ud.add('down', hand(SIGNS.thumb, { turn: -Math.PI / 2 }).shape); }
  let udOk = 0, udWrong = 0; for (let i = 0; i < 40; i++) { const up = i % 2 === 0, g = ud.guess(hand(SIGNS.thumb, { turn: up ? Math.PI / 2 : -Math.PI / 2 }).shape); if (g && g.name === (up ? 'up' : 'down')) udOk++; else if (g) udWrong++; }
  assert.ok(udOk >= 32 && udWrong === 0, `thumbs up and thumbs down are told apart: ${udOk}/40, ${udWrong} mixed up`);
  // one name, two kinds of thing
  const tk = new Examples({ name: 'either', save: false, of: 'hand' });
  for (let i = 0; i < 5; i++) { tk.add('go', hand(SIGNS.open).shape); tk.add('go', hand(SIGNS.point).shape); tk.add('stop', hand(SIGNS.fist).shape); }
  let tkOk = 0, tkMid = 0;
  for (let i = 0; i < 40; i++) { const g = tk.guess(hand(i % 2 ? SIGNS.open : SIGNS.point).shape); if (g && g.name === 'go') tkOk++; if (tk.guess(hand([.5, 0, .5, .5, .5]).shape)) tkMid++; }
  assert.ok(tkOk >= 34 && tkMid <= 12, `a name can be two kinds of thing, and what lies between them is neither: ${tkOk}/40 ${tkMid}/40`);
  // the rest of what it does
  const ex = new Examples({ name: 'rest', save: false, of: 'hand' });
  assert.equal(ex.guess(first.shape), null, 'nothing taught, nothing guessed');
  ex.add('two', first.shape);
  const g1 = ex.guess(hand(SIGNS.two).shape);
  assert.ok(g1 && g1.name === 'two' && g1.sure > .5 && g1.like > 0 && g1.like <= 1, 'one example is enough to start');
  assert.ok(!ex.add('two', [1, 2, 3]) && ex.guess([1, 2, 3]) === null && ex.count('two') === 1, 'numbers of another length are turned away');
  for (let i = 0; i < 3; i++) { ex.add('fist', hand(SIGNS.fist).shape); ex.add('two', hand(SIGNS.two).shape); }
  assert.deepEqual(ex.names, ['two', 'fist']); assert.ok(ex.count('two') === 4 && ex.count() === 7);
  assert.equal(ex.guess(hand(SIGNS.two).shape, { among: ['fist'] }), null, 'among: only those names');
  ex.add('fist', hand(SIGNS.two).shape); let muddled = 0; for (let i = 0; i < 20; i++) { const g = ex.guess(hand(SIGNS.two).shape); if (!g || g.sure < .6) muddled++; }
  ex.undo(); let clear = 0; for (let i = 0; i < 20; i++) { const g = ex.guess(hand(SIGNS.two).shape); if (g && g.name === 'two' && g.sure > .6) clear++; }
  assert.ok(ex.count('fist') === 3 && clear >= 16, `undo() takes back a bad take: ${clear}/20 clear again (${muddled}/20 were muddled)`);
  for (let i = 0; i < 20; i++) ex.add('two', hand(SIGNS.two).shape);
  assert.equal(ex.count('two'), 12, 'the newest 12 of a name are kept');
  ex.forget('fist'); assert.deepEqual(ex.names, ['two']); ex.forget(); assert.equal(ex.count(), 0);
  // the maker's own examples come with the game; the player's are saved with its brains
  const made = new Examples({ name: 'made', save: false, of: 'hand' }); for (const k of ['two', 'fist']) for (let i = 0; i < 3; i++) made.add(k, hand(SIGNS[k]).shape);
  const saved = new Map(), api = { brains: { load: n => saved.get(n) ?? null, save: (n, t) => { saved.set(n, t); return true; } } };
  const game = new Examples(api, { name: 'kept', of: 'hand', start: made.pack() });
  let fromStart = 0; for (let i = 0; i < 20; i++) if (game.guess(hand(SIGNS.fist).shape)?.name === 'fist') fromStart++;
  assert.ok(game.count() === 6 && fromStart >= 15 && !saved.has('kept'), `start: the maker's examples, not saved again: ${fromStart}/20`);
  for (let i = 0; i < 3; i++) game.add('horns', hand(SIGNS.horns).shape);
  game.forget(); assert.equal(game.count(), 6, 'forget() keeps the maker\'s own');
  for (let i = 0; i < 3; i++) game.add('horns', hand(SIGNS.horns).shape);
  const again = new Examples(api, { name: 'kept', of: 'hand', start: made.pack() });
  let back = 0; for (let i = 0; i < 20; i++) if (again.guess(hand(SIGNS.horns).shape)?.name === 'horns') back++;
  assert.ok(again.count('horns') === 3 && back >= 15, `the player's examples are brought back: ${again.count('horns')} ${back}/20`);
  for (let i = 0; i < 40; i++) again.add(six[i % 6], hand(SIGNS[six[i % 6]]).shape);
  assert.ok(saved.get('kept').length <= 1500 && new Examples(api, { name: 'kept' }).count() >= 20, 'the save keeps to its size, the newest first: ' + saved.get('kept').length);
  assert.equal(new Examples({ name: 'obj', save: false, start: { a: [[0, 0, 1]], b: [[1, 0, 0]] } }).guess([0, .05, .95]).name, 'a', 'start as plain lists');

  // poses: each joint from the hips
  const body = Object.create(Body.prototype); body.found = true;
  const pose = (arms, { at = [.5, .6], size = .2 } = {}) => {
    const j = {}, put = (n, x, y) => { j[n] = { x: at[0] + (x + gauss() * .03) * size, y: at[1] + (y + gauss() * .03) * size, seen: 1 }; };
    put('nose', 0, -1.35); put('leftShoulder', -.35, -1); put('rightShoulder', .35, -1); put('leftHip', -.2, 0); put('rightHip', .2, 0);
    put('leftKnee', -.22, .8); put('rightKnee', .22, .8); put('leftFoot', -.24, 1.6); put('rightFoot', .24, 1.6);
    const arm = (side, a) => { const s = side === 'left' ? -1 : 1, r = a * Math.PI / 180; put(side + 'Elbow', s * (.35 + Math.sin(r) * .45), -1 - Math.cos(r) * .45); put(side + 'Hand', s * (.35 + Math.sin(r) * .9), -1 - Math.cos(r) * .9); };
    arm('left', arms[0] + gauss() * 8); arm('right', arms[1] + gauss() * 8);
    body.joints = j; body.shape_ = null; return body.shape;
  };
  const POSES = { up: [10, 10], tee: [90, 90], down: [170, 170], leftUp: [10, 170], rightUp: [170, 10] };
  const poses = new Examples({ name: 'poses', save: false, of: 'pose' });
  for (const k of Object.keys(POSES)) for (let i = 0; i < 3; i++) poses.add(k, pose(POSES[k]));
  let pOk = 0, pNone = 0;
  for (let i = 0; i < 100; i++) { const k = Object.keys(POSES)[i % 5], g = poses.guess(pose(POSES[k], { at: [.3 + rand() * .4, .5], size: .1 + rand() * .2 })); if (g && g.name === k) pOk++; if (!poses.guess(pose([50, 130]))) pNone++; }
  assert.ok(pose(POSES.up).length === 26 && pOk >= 90 && pNone >= 85, `poses are known again wherever the player stands, and an odd one is none of them: ${pOk}/100 ${pNone}/100`);

  // phone moves: a burst of movement, taught by making it
  const stirs = new Examples({ name: 'moves', save: false, of: 'move' }), moves = new Moves({ learn: stirs });
  const fired = []; for (const k of ['stir', 'saw', 'taught', 'motion']) moves.on(k, m => fired.push(m));
  const play = kind => {   // half a second of movement at 60 readings a second, then stillness
    const jit = () => 1 + gauss() * .12, ph = gauss() * .15, f = (kind === 'stir' ? 2 : 4) * jit(), amp = 9 * jit();
    for (let i = 0; i < 60; i++) {
      const t = i / 60, on = t < .5 * jit();
      const ax = on ? (kind === 'stir' ? Math.cos(t * f * 6.283 + ph) : Math.sign(Math.sin(t * f * 6.283 + ph))) * amp : 0, ay = on && kind === 'stir' ? Math.sin(t * f * 6.283 + ph) * amp : 0;
      moves.read({ dt: 1 / 60, ax: ax + gauss() * .4, ay: ay + gauss() * .4, az: gauss() * .4, ra: gauss() * 8, rb: gauss() * 8, rg: on && kind === 'saw' ? 160 * Math.sin(t * 25) : gauss() * 8 });
    }
    fired.length = 0; moves.update(); return fired.slice();
  };
  for (let i = 0; i < 3; i++) for (const k of ['stir', 'saw']) { moves.teach(k); const got = play(k); assert.ok(got.some(m => m.type === 'taught' && m.name === k && m.count === i + 1) && moves.teaching === null, 'teach(): the next move made is an example'); }
  let mOk = 0, mShape = 0;
  for (let i = 0; i < 40; i++) { const k = i % 2 ? 'stir' : 'saw', got = play(k); if (got.some(m => m.type === k) && !got.some(m => m.type === (i % 2 ? 'saw' : 'stir'))) mOk++; const mo = got.find(m => m.type === 'motion'); if (mo && mo.shape.length === 49 && mo.time > .2 && mo.time < .9) mShape++; }
  assert.ok(mOk >= 34 && mShape === 40, `phone moves taught by making them fire under their names: ${mOk}/40, a shape each time ${mShape}/40`);
  moves.stop();

  // sounds: the mix of everyday sounds one is made of
  const ears = Object.create(Sounds.prototype); Object.assign(ears, { now: new Map(), fresh: new Map(), sure: .3, want: null });
  const MIX = { glass: { Glass: .5, 'Chink, clink': .6, Ding: .3 }, door: { Door: .6, Knock: .7, Thump: .2 }, kettle: { Steam: .6, Hiss: .5, Whistle: .25 } };
  const hear = mix => { ears.heardCats(Object.entries(mix).map(([categoryName, v]) => ({ categoryName, score: Math.max(.03, Math.min(1, v + gauss() * .08)) }))); return ears.shape; };
  const mine = new Examples({ name: 'sounds', save: false, of: 'sound' });
  for (const k of Object.keys(MIX)) for (let i = 0; i < 3; i++) mine.add(k, hear(MIX[k]));
  let sOk = 0, sNone = 0;
  for (let i = 0; i < 60; i++) { const k = Object.keys(MIX)[i % 3], g = mine.guess(hear(MIX[k])); if (g && g.name === k) sOk++; if (!mine.guess(hear({ Speech: .7, Laughter: .4 }))) sNone++; }
  ears.heardCats([]);
  assert.ok(hear(MIX.glass).length === 32 && sOk >= 54 && sNone >= 54 && (ears.heardCats([]), ears.shape) === null, `sounds under names of your own: ${sOk}/60, another sound is none of them ${sNone}/60`);
  console.log(`brains 6: teach by example: hand signs ${(one.right * 100).toFixed(0)}% from one example, ${(three.right * 100).toFixed(0)}% from three, ${(five.right * 100).toFixed(0)}% from five (${(five.wrong * 100).toFixed(1)}% taken for another), poses ${pOk}%, phone moves ${mOk}/40, sounds ${sOk}/60, saved ok`);
}
