// Kit test part "replay": node scripts/kit-test.mjs replay   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// replays and ghosts
{
  const { Ghost, Recorder, Replayer } = await import('../../src/kit/replay.js');
  const g = new Ghost(); for (let i = 0; i < 600; i++) g.record(1 / 60, i * 2, Math.sin(i / 30) * 50);
  const p = g.pack(); assert.ok(p.length <= 1200, 'packs small: ' + p.length);
  const back = Ghost.unpack(p), at = back.at(5);
  assert.ok(Math.abs(at.x - 600) < 3 && Math.abs(at.y - Math.sin(10) * 50) < 2, 'ghost plays back ' + JSON.stringify(at));
  const long = new Ghost({ every: 0 });
  for (let i = 0; i < 12000; i++) long.record(1 / 60, i * 3, -i);
  const packed = long.pack(80), short = Ghost.unpack(packed);
  assert.ok(packed.length > 0 && packed.length <= 80);
  assert.equal(short.at(0).x, 0);
  assert.equal(short.at(200).y, -11999);
  assert.equal(short.length, 200);
  assert.equal(g.pack(2), '');
  for (const malformed of ['', 'g1;10;', 'g1;0;1,3', 'g1;10;1,3;-1,7', 'g1;10;1,!'])
    assert.equal(Ghost.unpack(malformed).at(0), null);
  assert.equal(Ghost.unpack('g1;10;0,a,-a;2s,a,1').at(1).x, 2, 'old g1 records remain readable');
  const rec = new Recorder({ seed: 42 }); const game = { s: 0, down(x) { this.s += x; }, update(dt) { this.s += dt; } };
  rec.event('down', 5); rec.frame(.5); game.down(5); game.update(.5);
  const n1 = rec.rng(), copy = { s: 0, down: game.down, update: game.update }, play = new Replayer(rec.data);
  while (!play.done) play.step(copy);
  assert.equal(copy.s, game.s, 'replay feeds the same inputs'); assert.equal(play.rng(), n1, 'same random numbers');
  const events = new Recorder({ seed: 5 });
  events.event('down', 2, 4, 1).frame(1 / 60).frame(1 / 60).event('cancel', 1).frame(1 / 60);
  const compact = events.compact();
  assert.deepEqual(compact, { seed: 5, ticks: 3, inputs: [[0, 'down', 2, 4, 1], [2, 'cancel', 1]], rate: 60 });
  const read = data => {
    const tape = new Replayer(data), seen = [], receiver = {
      down: (...args) => seen.push(args), cancel: id => seen.push(id), update: dt => seen.push(dt),
      reset() { assert.fail('Compact data cannot invoke lifecycle callbacks'); },
    };
    while (!tape.done) tape.step(receiver);
    assert.equal(tape.step(receiver), 0);
    return seen;
  };
  assert.deepEqual(read(compact), read(events.data));
  events.frame(.025);
  const variable = events.compact();
  assert.equal(variable.rate, 0);
  variable.inputs.push([3, 'reset']);
  assert.deepEqual(read(variable), read(events.data));
  assert.deepEqual(read(new Recorder().compact()), []);
  console.log('replay ok');
}
