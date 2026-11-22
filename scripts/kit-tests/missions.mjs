// Kit test part "missions": node scripts/kit-test.mjs missions   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { Mission, zone } = await import('../../src/kit/missions.js');
  const me = { x: 0, y: 0 }, door = zone({ x: 10, y: 0 }, 2); let said = 0, done = 0;
  const m = new Mission(function* (m) { m.objective('Reach the door'); m.say('Go'); yield m.until(() => door.has(me)); m.checkpoint('door'); m.say('Made it'); yield m.wait(1); m.objective('Wait'); yield m.wait(1); m.complete(); });
  m.on('say', () => said++).on('complete', () => done++);
  m.update(1 / 60); assert.equal(m.current.text, 'Reach the door'); me.x = 10; for (let i = 0; i < 70; i++) m.update(1 / 60); assert.equal(m.current.text, 'Wait');
  m.restart(); me.x = 0; assert.equal(said, 2, 'lines before the checkpoint are not said again on a restart');
  for (let i = 0; i < 70; i++) m.update(1 / 60); assert.equal(m.current.text, 'Wait', 'restart carries on from the checkpoint, past the door');
  for (let i = 0; i < 70; i++) m.update(1 / 60); assert.equal(done, 1, 'mission completes');
  console.log('missions: objectives, zones, checkpoints, restart skips ahead ok');
}

{
  // open-world missions: jobs with markers, a phone that rings with them, retry mid-city, the world in 8 KB
  const { Mission, Jobs, Phone, WorldSave, zone, rows, unrows } = await import('../../src/kit/missions.js');
  const { Radio } = await import('../../src/kit/sound.js').then(() => import('../../src/kit/radio.js'));
  const { ownedBy } = await import('../../src/kit/cleanup.js');
  let store = null; const api = { save: d => { store = JSON.parse(JSON.stringify(d)); return true; }, load: f => store ?? f };
  const me = { x: 0, z: 0 }, docks = { x: 50, z: 0 }, shop = { x: 10, z: 0 }, card = {};
  let jobs, phone, radio, save, cash = 0;
  const make = () => ownedBy(card, () => {
    radio = new Radio(); phone = new Phone();
    jobs = new Jobs([
      { id: 'pies', name: 'Hot Pies', at: shop, pay: 150, call: { from: 'Nonna Ruth', say: ['The pies are ready!', 'Come to the shop.'] },
        script: function* (m, job) { assert.equal(job.id, 'pies'); m.objective('Take the pies to the docks', { at: docks, kind: 'drop' }); m.timer(60); yield m.until(() => zone(docks, 6).has(me)); m.checkpoint('docks', { at: { x: 50, z: 0 } }); m.objective('Back to the shop', { at: shop }); yield m.until(() => zone(shop, 4).has(me)); } },
      { id: 'race', name: 'Night Race', needs: ['pies'], at: { x: -20, z: 5 }, call: { say: ['Fancy a race?'] }, script: function* (m) { m.objective('Win'); yield m.wait(1); } },
    ]);
    save = new WorldSave(api); save.keep('world', () => ({ cash, hour: 13.456789 }), d => { cash = d.cash; });
  });
  make();
  assert.ok(jobs.phone === phone && phone.jobs === jobs && phone.radio === radio, 'jobs, the phone and the radio find each other');
  assert.deepEqual(jobs.markers.map(m => m.job), ['pies'], 'one marker: the open job (the race needs the pies first)');
  radio.on();
  const step = s => { for (let i = 0; i < s * 60; i++) { jobs.update(1 / 60, me); phone.update(1 / 60); radio.update(1 / 60); save.update(1 / 60); } };
  step(7);
  assert.ok(phone.state === 'ringing' && phone.call.from === 'Nonna Ruth' && radio.held, 'the phone rings with the open job, and the radio waits');
  phone.answer(); assert.ok(jobs.pinned === 'pies' && jobs.markers[0].pinned, 'answering pins the job as the waypoint');
  step(30); assert.ok(phone.state === 'idle' && !radio.held, 'the caller hangs up, the radio carries on');
  me.x = 10; step(.2); assert.equal(jobs.offer?.id, 'pies', 'standing on the marker offers the job');
  const m = jobs.start('pies'); assert.ok(m && jobs.markers[0].kind === 'drop' && jobs.markers[0].at.x === 50, 'the mission\'s objective is the marker now');
  me.x = 50; step(.2); assert.ok(m.respawn?.x === 50 && m.current.text === 'Back to the shop', 'a checkpoint with a place');
  m.fail('Pies dropped'); step(.1); assert.equal(jobs.failed, 'Pies dropped');
  me.x = 0; jobs.retry(); assert.ok(m.respawn.x === 50 && m.current.text === 'Back to the shop' && m.clock.left > 50, 'retry: back at the docks checkpoint, mid-city');
  cash = 77; save.now(); const mid = store;
  assert.ok(mid.J.a?.m === 'docks' && mid.J.a.p.x === 50 && mid.world.hour === 13.46, 'the save keeps the running job\'s checkpoint, numbers rounded');
  me.x = 10; step(.2); assert.ok(jobs.money === 150 && jobs.done.has('pies'), 'done: paid');
  step(7); assert.ok(phone.state === 'ringing' && phone.call.job === 'race', 'the next job opens and its call comes');
  save.now(); const after = store;
  cash = 0; make(); assert.ok(save.load() && cash === 77 && jobs.done.has('pies') && jobs.money === 150 && jobs.isOpen('race'), 'a new phone: the world comes back from the save');
  me.x = 0; store = mid; make(); save.load();
  assert.ok(jobs.mission?.respawn?.x === 50 && jobs.mission.current.text === 'Back to the shop', 'loading mid-job: back at its checkpoint');
  assert.ok(JSON.stringify(after).length < 400, 'small: ' + JSON.stringify(after));
  const t = new Mission(function* (m) { m.timer(2); yield m.wait(10); }); for (let i = 0; i < 150; i++) t.update(1 / 60); assert.equal(t.failed, 'Out of time', 'timer()');
  me.x = 200; const l = new Mission(function* (m) { m.leash(() => me.x < 100, 1, 'Lost'); yield m.wait(10); }); l.update(.5); assert.ok(l.away > 0); for (let i = 0; i < 40; i++) l.update(1 / 60); assert.equal(l.failed, 'Lost', 'leash()');
  assert.deepEqual(unrows(rows([{ a: 1, b: 'x' }], ['a', 'b']), ['a', 'b']), [{ a: 1, b: 'x' }], 'rows / unrows');
  const warn = console.warn; console.warn = () => {};
  const s2 = new WorldSave(api, { link: false }); s2.keep('big', () => 'x'.repeat(9000), null, { optional: true }); s2.keep('core', () => ({ a: 1 }));
  assert.ok(s2.now() && s2.dropped[0] === 'big' && store.core.a === 1 && !('big' in store), 'over 8 KB: the optional part is left out');
  const s3 = new WorldSave(api, { link: false }); s3.keep('big', () => 'x'.repeat(9000)); assert.equal(s3.now(), false, 'and a save that can\'t fit isn\'t written');
  console.warn = warn; radio.off(); (await import('../../src/kit/sound.js')).stopTalking();   // (lines still waiting for the voice list must not speak in later tests)
  console.log('missions: open-world jobs, markers, phone calls, retry mid-city, world save in 8 KB ok');
}
