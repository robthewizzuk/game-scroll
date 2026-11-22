// Kit test part "radio": node scripts/kit-test.mjs radio   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  // the car radio: stations that carry on, DJs, news, the car body, the phone AI's lines
  const { Radio } = await import('../../src/kit/radio.js');
  const a = new Radio(), b = new Radio();
  assert.deepEqual(a.stations.map(s => s.seg.song.title), b.stations.map(s => s.seg.song.title), 'the same seed, the same songs');
  assert.notDeepEqual(new Radio({ seed: 'other' }).stations.map(s => s.seg.song.title), a.stations.map(s => s.seg.song.title), 'another seed, other songs');
  const lines = [];
  a.on(); let last = null;
  for (let i = 0; i < 60 * 400; i++) { a.update(1 / 60); const n = a.now.line; if (n && n !== last) lines.push(last = n); }
  assert.ok(lines.length >= 3 && lines.every(l => !/[{}]|undefined/.test(l)), 'the DJ talks between songs, every slot filled: ' + lines.slice(0, 3).join(' | '));
  const s1 = a.stations[1], at = s1.seg.t + s1.n; a.tune(1); assert.ok(s1.seg.t + s1.n >= at && a.now.station === 'Owl Hours', 'a station carried on while it was off air');
  a.tune('Redline 104'); assert.equal(a.index, 2); a.next().next().next(); assert.equal(a.index, 0, 'the dial goes round');
  a.news('a police chase is heading over the harbour bridge', { urgent: true }); for (let i = 0; i < 60; i++) a.update(1 / 60);
  assert.ok(/police chase/.test(a.now.line || ''), 'urgent news breaks in: ' + a.now.line);
  a.news('the ferry is running late'); assert.ok(a.stations.every(st => [st.seg, st.after].some(x => x?.kind === 'talk' && x.parts.some(p => /ferry/.test(p.line))) || st.news?.some(p => /ferry/.test(p.news))), 'news goes on every station\'s next break');
  const inside = a.level, hz = a.muffle; a.listen({ inside: false, distance: 4 }); assert.ok(a.level < inside * .5 && a.muffle < hz / 5, 'outside the car: quieter and muffled');
  a.listen({ distance: 40 }); assert.equal(a.level, 0, 'out of earshot'); a.listen(); a.hold(true); for (let i = 0; i < 60; i++) a.update(1 / 60); assert.ok(a.level < inside * .3, 'held down for the phone');
  const asked = []; const ai = { ask: (p, o) => { asked.push(p); return Promise.resolve('Fresh line from the booth!'); } };
  const c = new Radio({ ai }); c.on(); await new Promise(r => setTimeout(r, 0));
  assert.ok(asked.length && asked.every(p => p.includes('made-up radio station') && !/\{/.test(p)), 'the phone AI is asked for the station on air only');
  assert.ok(c.station.after.parts.some(p => p.line === 'Fresh line from the booth!'), 'and its answer is used');
  const none = new Radio({ ai: { ask: () => Promise.reject(new Error('no model')) } }); none.on(); await new Promise(r => setTimeout(r, 0));
  assert.ok(none.station.after.parts.every(p => p.line && p.line.length > 5), 'no AI answer: the written lines stay');
  a.off(); c.off(); none.off(); (await import('../../src/kit/sound.js')).stopTalking();
  console.log(`radio: ${a.stations.length} stations, DJs, news, outside the car, phone AI lines ok (${lines[0]})`);
}
