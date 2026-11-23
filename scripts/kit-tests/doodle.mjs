// Kit test part "doodle": node scripts/kit-test.mjs doodle   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// the smarts: doodle recognition, voice command matching, the phone AI's guard rails
{
  const { Doodle, loadDoodle, picture } = await import('../../src/kit/doodle.js');
  let threw = null; try { new Doodle(); } catch (e) { threw = e; }
  assert.ok(threw?.kitLoading, 'Doodle before load throws StillLoading');
  await loadDoodle();
  const d = new Doodle();
  assert.equal(Doodle.things.length, 200); assert.deepEqual(d.things, Doodle.things); assert.equal(new Set(d.things).size, 200, 'no thing twice');
  // the names in the kit, the list the model is trained from, and the model file itself all agree, in order
  assert.deepEqual(d.things, JSON.parse((await import('node:fs')).readFileSync(new URL('../doodle-model/classes.json', import.meta.url), 'utf8')), 'THINGS in doodle.js is scripts/doodle-model/classes.json');
  assert.deepEqual((await import('../../src/kit/doodle-model.js')).MODEL.classes, d.things, 'the model was trained on the same things');
  assert.equal(picture([]).reduce((a, b) => a + b, 0), 0, 'nothing drawn, empty picture');
  const ring = [Array.from({ length: 33 }, (_, i) => ({ x: 100 + 80 * Math.cos(i / 32 * Math.PI * 2), y: 100 + 80 * Math.sin(i / 32 * Math.PI * 2) }))];
  const g = d.guess(ring);
  assert.equal(g.length, 200); assert.ok(Math.abs(g.reduce((a, b) => a + b.sure, 0) - 1) < 1e-5, 'sures add up to 1');
  assert.ok(['circle', 'clock', 'smiley face', 'sun', 'moon', 'wheel', 'necklace'].includes(g[0].name), 'a ring looks round: ' + g[0].name);
  assert.equal(d.guess(ring, { among: ['circle', 'square', 'triangle', 'star', 'lightning'] })[0].name, 'circle', 'a ring among five');
  const tri = [[{ x: 0, y: 100 }, { x: 50, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]];
  assert.equal(d.guess(tri, { among: ['triangle', 'circle', 'square'] })[0].name, 'triangle', 'a triangle among three');
  const ladder = [[{ x: 0, y: 0 }, { x: 0, y: 200 }], [{ x: 60, y: 0 }, { x: 60, y: 200 }], ...[30, 80, 130, 180].map(y => [{ x: 0, y }, { x: 60, y }])];
  assert.equal(d.guess(ladder, { among: ['ladder', 'sword', 'door'] })[0].name, 'ladder', 'a ladder among three');
  assert.deepEqual(d.guess(ring, { among: ['spaceship'] }), [], 'unknown names are left out');
  console.log('doodle: 200 things, picture, guesses, among ok (top for a ring: ' + g[0].name + ')');

  // it learns this player's own drawing: a ring taught as the model's fourth guess for it counts as that from then on
  {
    const { features, scores } = await import('../../src/kit/doodle.js');
    const f = features(picture(ring), d.M);
    assert.equal(f.length, 256, 'features: the last hidden layer');
    assert.deepEqual(Array.from(scores(picture(ring), d.M)), Array.from(scores(null, d.M, f)), 'scores from a picture or from its features');
    const again = (rx, ry, wob, ph) => [Array.from({ length: 41 }, (_, i) => { const a = ph + i / 40 * Math.PI * 2, r = 1 + wob * Math.sin(a * 5 + ph); return { x: 300 + rx * r * Math.cos(a), y: 200 + ry * r * Math.sin(a) }; })];
    const fourth = g[3].name, top = g[0].name, triTop = d.guess(tri)[0], ladTop = d.guess(ladder)[0];
    assert.deepEqual(d.learned, {}, 'nothing learned to start with');
    assert.equal(d.learn(ring, 'spaceship'), false, 'a thing the model does not know is not learned');
    assert.equal(d.learn(ring, g[40].name), false, 'a ring is not learned as a thing it looks nothing like (' + g[40].name + ')');
    assert.equal(d.learn(ladder, top), false, 'nor a ladder as a ' + top);
    assert.deepEqual(d.learned, {}); assert.equal(d.guess(ring)[0].name, top, 'refused lessons change nothing');
    assert.ok(!d.guess(ring).some(x => x.yours), 'no guess is marked yours before a lesson');
    assert.equal(d.learn(ring, fourth), true, 'a ring taught as its fourth guess (' + fourth + ')');
    assert.deepEqual(d.learned, { [fourth]: 1 });
    let after = d.guess(ring);
    assert.equal(after[0].name, fourth, 'the same drawing is now that'); assert.equal(after[0].yours, true, 'and marked yours');
    assert.ok(Math.abs(after.reduce((a, b) => a + b.sure, 0) - 1) < 1e-5, 'sures still add up to 1');
    assert.equal(after.filter(x => x.yours).length, 1, 'only the learned thing is marked');
    for (const [rx, ry, w, ph] of [[60, 57, .01, 1], [50, 46, .03, .5], [60, 50, .04, 3]]) { const r = d.guess(again(rx, ry, w, ph))[0]; assert.ok(r.name === fourth && r.yours, 'drawn again a little differently (' + [rx, ry, w] + '), still ' + fourth + ': ' + r.name); }
    assert.deepEqual(d.guess(tri)[0], triTop, 'a triangle is guessed exactly as before'); assert.deepEqual(d.guess(ladder)[0], ladTop, 'and a ladder');
    assert.equal(d.guess(ring, { among: [top, 'square'] })[0].name, top, 'among things it was not taught, nothing changes');
    assert.equal(d.guess(ring, { among: [top, fourth] })[0].name, fourth, 'among the two, the lesson wins');
    for (let i = 0; i < 4; i++) d.learn(again(60, 58 - i, .01, i), fourth);
    assert.deepEqual(d.learned, { [fourth]: 3 }, 'the newest three of a thing are kept');
    assert.equal(d.forget(fourth), d); assert.deepEqual(d.learned, {}); assert.deepEqual(d.guess(ring)[0], g[0], 'forgotten: as it was');
    // kept on the phone with the game's brains, by name; a doodle made with no api keeps nothing
    const kept = new Map(), api = { brains: { load: n => kept.get(n) ?? null, save: (n, t) => { kept.set(n, t); } } };
    const d1 = new Doodle(api); d1.learn(ring, fourth); d1.learn(tri, 'tent');
    assert.ok(kept.has('doodle') && kept.get('doodle').length < 400, 'saved small: ' + (kept.get('doodle') || '').length + ' characters');
    const d2 = new Doodle(api);
    assert.deepEqual(d2.learned, { [fourth]: 1, tent: 1 }, 'a new session remembers'); assert.equal(d2.guess(ring)[0].name, fourth); assert.equal(d2.guess(tri)[0].name, 'tent');
    assert.equal(d2.guess(ladder)[0].name, 'ladder', 'what it was not taught is untouched');
    assert.deepEqual(new Doodle(api, { name: 'other' }).learned, {}, 'another name is another store');
    const d3 = new Doodle(api, { save: false }); d3.learn(ladder, 'ladder'); assert.deepEqual(new Doodle(api).learned, { [fourth]: 1, tent: 1 }, 'save: false keeps a lesson to the session');
    assert.deepEqual(new Doodle().learned, {}, 'no api: nothing carried over'); assert.deepEqual(new Doodle({ name: 'x' }).learned, {}, 'options alone are options');
    console.log('doodle learns: a ring taught as a ' + fourth + ' is one from then on (redrawn too), a triangle and a ladder unchanged, look-nothing-alike refused, newest three kept, forgotten, saved in ' + kept.get('doodle').length + ' characters ok');
  }

  const { Voice } = await import('../../src/kit/hear.js');
  const v = new Voice({ words: ['jump', 'fire', 'turn left'], also: { fire: ['shoot'] } });
  v.hear('jump', false); v.hear('jump jump', false); v.hear('jump jump', true);
  assert.ok(v.said('jump') && v.said('jump') && !v.said('jump'), 'partials count each jump once');
  v.hear('please shoot now', true); assert.ok(v.said('fire') && !v.said('shoot'), 'also: shoot means fire');
  v.hear('turn left', true); assert.ok(v.said('turn left'), 'phrases');
  v.hear('jumb', true); assert.ok(v.said('jump'), 'one letter off still counts');
  v.hear('jumped fir', true); assert.ok(!v.said('jump') && !v.said('fire'), 'but not other words');
  assert.ok(v.heard.length <= 8 && v.heard.at(-1) === 'jump', 'heard keeps the newest');
  const free = new Voice({ free: true });
  free.hear('a red', false); assert.ok(free.text === 'a red' && free.next() === null, 'free: what is being said now, nothing finished yet');
  free.hear('a red dragon with wings', true); assert.ok(free.next() === 'a red dragon with wings' && free.next() === null && free.text === '', 'free: each thing said, once it is finished');
  console.log('voice: command matching ok');

  const { tidy, PhoneAI } = await import('../../src/kit/phoneai.js');
  assert.equal(tidy('  "Ahoy there, traveller!"  '), 'Ahoy there, traveller!');
  assert.equal(tidy('**Mind** the `rocks`.'), 'Mind the rocks.');
  assert.equal(tidy('Visit www.example.com for more'), null, 'links dropped');
  assert.equal(tidy('Call 07700900123 now'), null, 'number strings dropped');
  assert.equal(tidy('You stupid sailor'), null, 'blocked words dropped');
  assert.equal(tidy(null), null);
  assert.ok(tidy('One two three four five six. Seven eight nine ten eleven twelve.', 8) === 'One two three four five six.', 'cut at a sentence end');
  const ai = new PhoneAI({ persona: 'a crab' });
  assert.equal(await ai.ask('Say hi', { fallback: 'Snip snap.' }), 'Snip snap.', 'no model here: the fallback');
  console.log('phone AI: tidy and fallback ok');
}
