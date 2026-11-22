// Kit test part "party": node scripts/kit-test.mjs party   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { Turns, Split } = await import('../../src/kit/party.js');
  const t = new Turns({ players: 3 }); t.ready(); t.add(5).next(); assert.ok(t.waiting); t.ready().out().next();
  assert.equal(t.player.index, 2); t.ready().next(); assert.equal(t.player.index, 0); assert.equal(t.round, 2);
  t.ready().next(); assert.equal(t.player.index, 2, 'a knocked-out player is skipped'); assert.equal(t.leader.index, 0);
  const s = new Split(360, 640, { players: 2 }); assert.equal(s.who(10, 600), 0); assert.equal(s.who(10, 10), 1);
  const l = s.local(1, 10, 10); assert.equal(l.x, 350); assert.equal(l.y, 310);
  console.log('party: turns, knock-outs, rounds, split screen ok');
}
