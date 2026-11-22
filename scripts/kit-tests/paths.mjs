// Kit test part "paths": node scripts/kit-test.mjs paths   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  // round 9: paths, bones, nodes, auto-tiling, two fingers, timelines, haptic patterns, mixer
  const { Path, Follower } = await import('../../src/kit/paths.js');
  const line = new Path([[0, 0], [100, 0]], { kind: 'line' });
  assert.equal(line.length, 100); assert.equal(line.at(25).x, 25); assert.equal(line.offset(50, 10).y, 10, 'right of the line');
  assert.equal(Math.round(line.nearest(40, 30).d), 40);
  const sq = new Path([[0, 0], [100, 0], [100, 100], [0, 100]], { loop: true, kind: 'line' });
  const f = new Follower(sq, { speed: 100 }); for (let i = 0; i < 50; i++) f.update(.1);
  assert.equal(f.lap, 1); assert.ok(Math.abs(f.d - 100) < 1e-6, 'steady speed round a loop');
  const smooth = new Path([[0, 0], [50, 40], [100, 0]]); assert.ok(Math.abs(smooth.at(0).x) < 1e-9 && Math.abs(smooth.at(smooth.length).x - 100) < 1e-6, 'passes through the ends');
  const pp = new Follower(line, { speed: 80, end: 'pingpong' }); for (let i = 0; i < 20; i++) pp.update(.1); assert.ok(pp.d >= 0 && pp.d <= 100, 'pingpong stays on');
  console.log('paths: lengths, offsets, nearest, loops, pingpong ok');

  const { Rig } = await import('../../src/kit/bones.js');
  const r = new Rig().bone('up', { len: 10 }).bone('lo', { parent: 'up', len: 10 }).bone('tail', { parent: 'up', len: 5, wobble: {} });
  r.update(0); assert.ok(Math.abs(r.world('lo').ex - 20) < 1e-9, 'chain end');
  assert.ok(r.reach('up', 'lo', 12, 5)); assert.ok(Math.hypot(r.world('lo').ex - 12, r.world('lo').ey - 5) < 1e-6, 'two-bone reach lands');
  r.flip = true; r.reach('up', 'lo', -12, 5); assert.ok(Math.hypot(r.world('lo').ex + 12, r.world('lo').ey - 5) < 1e-6, 'reach when flipped');
  r.flip = false; r.clip('c', { len: 1, loop: false, keys: { up: [[0, 0], [1, 1]] }, events: [[.5, 'mid']] }); let mid = 0, ended = 0; r.on('mid', () => mid++).on('end', () => ended++);
  r.play('c', { fade: 0 }); r.update(.6); assert.equal(mid, 1); assert.ok(Math.abs(r.get('up').angle - .6) < 1e-9, 'clip keys'); r.update(1); assert.equal(ended, 1, 'end once');
  r.blend({ up: 3 }, { up: -3 }, .5); assert.ok(Math.abs(Math.abs(r.get('up').angle) - Math.PI) < .01, 'blends the short way round');
  console.log('bones: chains, reach, flip, clips, events, blend ok');

  const { Node } = await import('../../src/kit/things.js');
  const tank = new Node({ x: 100, y: 100, angle: Math.PI / 2 }), gun = tank.add(new Node({ x: 10, r: 3 }));
  tank.update(); assert.ok(Math.abs(gun.wx - 100) < 1e-9 && Math.abs(gun.wy - 110) < 1e-9, 'child turns with parent');
  assert.ok(gun.hit(100, 110) && tank.pick(100, 110) === gun, 'hit and pick');
  gun.attach(null); assert.ok(Math.abs(gun.x - 100) < 1e-9 && Math.abs(gun.y - 110) < 1e-9, 'attach keeps the place');
  console.log('things: nodes, world places, hits, attach ok');

  const { TileMap, BLOB_MASKS } = await import('../../src/kit/tiles.js');
  assert.equal(BLOB_MASKS.length, 47, '47 blob pieces');
  const tm = TileMap.fromText('###\n###\n#..'); assert.equal(tm.edges(1, 1).mask, 11); assert.equal(tm.edges(1, 1).blob, BLOB_MASKS.indexOf(tm.edges(1, 1).blob8));
  assert.equal(tm.edges(2, 2, '.', { edge: false }).mask, 8, 'joins only what you say');
  console.log('tiles: auto-tiling masks and blob pieces ok');

  const { TwoFingers, Gestures } = await import('../../src/kit/controls.js');
  let taps = 0, pinched = 1, turned = 0, panned = 0;
  const two = new TwoFingers({ one: new Gestures({ tap: () => taps++ }), pinch: k => { pinched *= k; }, twist: a => { turned += a; }, pan: (dx) => { panned += dx; } });
  two.down(100, 100, 1); two.up(100, 100, 1); assert.equal(taps, 1, 'one finger still taps');
  two.down(100, 100, 1); two.down(200, 100, 2); two.move(250, 100, true, 2); assert.ok(Math.abs(pinched - 1.5) < 1e-9 && Math.abs(two.scale - 1.5) < 1e-9, 'pinch');
  two.move(150, 150, true, 2); assert.ok(turned > 0, 'twist'); two.up(150, 150, 2); two.up(100, 100, 1); assert.equal(taps, 1, 'no stray tap after a pinch'); assert.ok(panned !== 0);
  console.log('controls: two fingers pinch, twist, pan, one-finger hand-off ok');

  const { Timeline, stagger } = await import('../../src/kit/juice.js');
  let early = null; try { new Timeline(); } catch (e) { early = e; }
  if (early) { assert.ok(early.kitLoading, 'Timeline loads lazily'); await early.kitLoading; }
  const o = { x: 0 }, list = [{ s: 0 }, { s: 0 }, { s: 0 }]; let calls = 0;
  const tl = new Timeline({ ease: 'linear' }).to(o, { x: 100, duration: 1 }).to(list, { s: 1, duration: .2, delay: stagger(.1) }, '+=.1').call(() => calls++, .5);
  tl.update(.5); assert.ok(Math.abs(o.x - 50) < 1e-6 && calls === 1, 'seconds, game dt');
  tl.pause().update(1); assert.ok(Math.abs(o.x - 50) < 1e-6, 'paused holds'); tl.play().update(1.5);
  assert.ok(tl.done && list.every(t => t.s === 1) && o.x === 100, 'staggered steps finish'); assert.ok(Math.abs(tl.duration - 1.5) < 1e-6, 'duration ' + tl.duration);
  console.log('juice: timelines in seconds, stagger, pause, call ok');

  globalThis.window ??= globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {};
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const dev = await import('../../src/kit/device.js');
  assert.ok(dev.hapticPattern('heartbeat') > .1 && dev.hapticPattern([{ at: .2, len: .3, to: 0 }]) === .5 && dev.hapticPattern('nothing') === 0, 'haptic patterns');
  dev.stopHaptics();
  const snd = await import('../../src/kit/sound.js');
  snd.mixer.volume('music', .5).duck('music').room('cave').muffle(.5).reset();
  assert.equal(await snd.say(''), false, 'nothing to say'); assert.equal(snd.talking(), false);
  assert.equal(await snd.say(['', .2, '  ']), false, 'no words in the parts either');
  // a cast: each character gets a voice from the phone's list (src/kit/voices.js)
  {
    const { cast, wantOf, describe } = await import('../../src/kit/voices.js');
    const G = n => ({ name: 'English', lang: n.slice(0, 2) + '-' + n.slice(3, 5).toUpperCase(), voiceURI: n, localService: !n.endsWith('network') });
    const android = ['en-GB-language', 'en-au-x-aub-local', 'en-gb-x-fis-local', 'en-gb-x-gba-local', 'en-gb-x-gbb-network', 'en-gb-x-gbd-local', 'en-gb-x-rjs-local', 'en-us-x-sfg-local', 'de-de-x-deb-local'].map(G);
    const pick = (list, w, o = { native: true }) => { const r = cast(list, wantOf(w), o); return (r.at < 0 ? 'default' : list[r.at].voiceURI) + '@' + r.pitch.toFixed(2); };
    assert.equal(pick(android, 'woman'), 'en-gb-x-fis-local@1.00', 'a woman with the accent asked for');
    assert.equal(pick(android, 'man'), 'en-gb-x-gbd-local@1.00', 'a man, and not the one that needs the network');
    assert.equal(pick(android, { kind: 'man', take: 1 }), 'en-gb-x-rjs-local@1.00', 'take 1 is a different man');
    assert.equal(pick(android, { kind: 'man', take: 2 }), 'en-gb-x-gbd-local@0.90', 'more takes than voices: the first again, a little lower');
    assert.equal(pick(android, { kind: 'man', lang: ['en-AU', 'en-GB'] }), 'en-au-x-aub-local@1.00', 'accents in the order asked');
    assert.equal(pick(android, { kind: 'woman', lang: 'en-IE' }), 'en-gb-x-fis-local@1.00', 'no such accent: the same language');
    assert.equal(pick(android, { kind: 'man', lang: 'fr-FR' }), 'default@0.86', "no voice in that language: the phone's own, leaning lower for a man");
    assert.equal(pick(android, { kind: 'man', like: ['Daniel', 'rjs'] }), 'en-gb-x-rjs-local@1.00', 'asked for by name');
    assert.equal(pick(android, 'man', { native: true, bad: new Set(['en-gb-x-gbd-local']) }), 'en-gb-x-rjs-local@1.00', 'a voice that failed is not cast again');
    const A = (name, q = 'compact', lang = 'en-GB') => ({ name, lang, voiceURI: `com.apple.voice.${q}.${lang}.${name}`, localService: true });
    const ios = [A('Daniel'), A('Daniel', 'enhanced'), A('Kate'), A('Serena', 'premium'), { name: 'Grandpa', lang: 'en-GB', voiceURI: 'com.apple.eloquence.en-GB.Grandpa', localService: true }];
    assert.equal(pick(ios, 'man'), 'com.apple.voice.enhanced.en-GB.Daniel@1.00', 'the better recording of a voice');
    assert.equal(pick(ios, 'woman'), 'com.apple.voice.premium.en-GB.Serena@1.00', 'the best voice first');
    assert.equal(pick(ios, { kind: 'man', take: 1 }), 'com.apple.voice.enhanced.en-GB.Daniel@0.90', 'joke voices are never cast, and one voice is not counted twice');
    assert.equal(pick(ios, { kind: 'man', like: 'grandpa' }), 'com.apple.eloquence.en-GB.Grandpa@1.00', 'unless asked for by name');
    const web = [{ name: 'Google UK English Female', lang: 'en-GB', voiceURI: 'Google UK English Female', localService: false }, { name: 'Google UK English Male', lang: 'en_GB', voiceURI: 'Google UK English Male', localService: false }];
    assert.equal(pick(web, 'man', { native: false }), 'Google UK English Male@1.00', "a browser's voices, with either spelling of the language");
    const odd = [{ name: 'English', lang: 'en-GB', voiceURI: 'en-GB-voice-a', localService: true }, { name: 'English', lang: 'en-GB', voiceURI: 'en-GB-voice-b', localService: true }];
    assert.equal(pick(odd, 'woman'), 'en-GB-voice-a@1.00', 'voices nobody knows the kind of still make a cast');
    assert.equal(pick(odd, { kind: 'man', take: 1 }), 'en-GB-voice-b@0.86', 'a man leans lower when the phone does not say');
    assert.equal(pick([], 'woman'), 'default@1.00'); assert.equal(pick(null, { kind: 'man', take: 1 }), 'default@0.77');
    assert.deepEqual(describe(G('en-us-x-sfg#male_2-local')), { sex: 'm', tier: 1, joke: false, lang: 'en-us' }, 'the name can say the kind itself');
    assert.deepEqual(wantOf({ kind: 'MAN', lang: ['en_AU', 'nonsense!'], take: 1.7 }), { kind: 'man', langs: ['en-au'], take: 1, like: [] });
  }
  // say() with a cast and parts, against a made-up browser: the right voice, in order, with the pauses
  {
    const spoken = [], list = [{ name: 'Google UK English Female', lang: 'en-GB', voiceURI: 'f' }, { name: 'Google UK English Male', lang: 'en-GB', voiceURI: 'm' }];
    globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
    globalThis.speechSynthesis = { getVoices: () => list, cancel() {}, speak(u) { spoken.push([u.text, u.voice?.voiceURI, +u.pitch.toFixed(2), +u.rate.toFixed(2), Date.now()]); setTimeout(() => u.onend(), 5); } };
    const p = snd.say(['Bold.', .12, { text: 'Rectangular.', rate: .8, voice: 'man' }], { voice: 'woman', pitch: .95 });
    assert.equal(snd.talking(), true, 'talking while the parts play');
    assert.equal(await p, true); assert.equal(snd.talking(), false);
    assert.deepEqual(spoken.map(x => x.slice(0, 4)), [['Bold.', 'f', .95, 1], ['Rectangular.', 'm', .95, .8]], 'parts, each in its voice');
    assert.ok(spoken[1][4] - spoken[0][4] >= 110, 'the pause between them: ' + (spoken[1][4] - spoken[0][4]) + ' ms');
    const cut = snd.say(['One.', 2, 'Two.'], { voice: 'woman' }); await new Promise(r => setTimeout(r, 30)); snd.stopTalking();
    assert.equal(await cut, false, 'stopped mid-line'); assert.equal(spoken.length, 3, 'and the rest is never said');
    assert.equal(await snd.say('Plain.'), true, 'a plain line still works'); assert.equal(spoken.at(-1)[1], 'f', "in the language's first voice, as before");
    assert.deepEqual((await snd.voices()).map(v => v.kind), ['woman', 'man'], 'voices() says what the phone has');
    // a shaped voice where nothing can shape it (a browser): the line is still said, size as a lean of its pitch
    assert.equal(snd.shaped(), false, 'a browser cannot shape a voice, and says so');
    assert.equal(await snd.say(['Deep.', .01, { text: 'Small.', size: .8 }], { voice: 'man', size: 1.25, fx: 'radio', pitch: 1.1 }), true);
    assert.deepEqual(spoken.slice(-2).map(x => x.slice(0, 4)), [['Deep.', 'm', .88, 1], ['Small.', 'm', 1.38, 1]], 'size leans the pitch: ' + JSON.stringify(spoken.slice(-2)));
    delete globalThis.speechSynthesis; delete globalThis.SpeechSynthesisUtterance;
  }
  // shaping a voice (src/kit/voice-fx.js): the parts that are plain sums (the sound itself is measured in scripts/sound-test.cjs speech)
  {
    const fx = await import('../../src/kit/voice-fx.js');
    assert.deepEqual(fx.fxOf('phone'), { low: 320, high: 3300, peaks: [[2200, 3, 1]], drive: .12 }, 'a treatment by name');
    assert.deepEqual(fx.fxOf({ like: 'phone', drive: 0, high: 99999, mix: .4, echo: [.1, .5], nonsense: 3 }), { low: 320, high: 16000, peaks: [[2200, 3, 1]], echo: [[.1, .5]], mix: .4 }, 'a recipe starts from a named one, and is kept inside what can be played');
    assert.equal(fx.fxOf('kazoo'), null); assert.equal(fx.fxOf(null), null); assert.equal(fx.fxOf(false), null); assert.deepEqual(fx.fxOf('clean'), {}, 'clean is a treatment with nothing in it');
    assert.deepEqual(Object.keys(fx.FX).sort(), ['box', 'bright', 'clean', 'megaphone', 'phone', 'radio', 'robot', 'tannoy', 'tiny', 'warm'], 'the treatments by name');
    for (const n of Object.keys(fx.FX)) assert.deepEqual(fx.fxOf(n), fx.FX[n], n + ' is inside what can be played as it stands');
    // sound from the phone: 16-bit numbers, low byte first
    const b64 = Buffer.from(new Uint8Array([0, 0, 255, 127, 0, 128, 0, 64])).toString('base64');
    assert.deepEqual([...fx.pcm16(b64)].map(v => +v.toFixed(4)), [0, 1, -1, .5], 'samples from the phone, as numbers from -1 to 1'); assert.equal(fx.pcm16('').length, 0);
    // a line with silence round it: half a second of a tone in the middle of two seconds
    const R = 8000, x = new Float32Array(R * 2); for (let i = R * .5; i < R; i++) x[i] = .4 * Math.sin(i * .5);
    const [a, b] = fx.trim(x, R); assert.ok(Math.abs(a / R - .49) < .005 && Math.abs(b / R - 1.03) < .005, `the silence before and after a line is cut off (kept ${a / R} to ${b / R} s)`);
    assert.deepEqual(fx.trim(new Float32Array(100), R), [0, 0], 'a line of silence has nothing in it');
    const l = fx.loudness(x, R); assert.ok(Math.abs(l.rms - .4 / Math.SQRT2) < .01 && Math.abs(l.peak - .4) < .001, `loudness is of the speech, not the silence round it (${l.rms.toFixed(3)})`);
    // where the words start
    const w = fx.wordTimes('Ah. A door, at last.', 2);
    assert.deepEqual(w.filter((_, i) => i % 2 === 0), [0, 4, 6, 12, 15], 'every word has its place in the text');
    assert.ok(w[1] === 0 && w.every((v, i) => i % 2 === 0 || i < 2 || v > w[i - 2]) && w.at(-1) < 2, 'and a time, in order, inside the line');
    assert.ok(w[3] - w[1] > (w[9] - w[7]) * 1.5, 'a full stop is a longer wait than a space');
    assert.deepEqual(fx.goodMarks([0, 0, 4, .5, 6, .7], 'Ah. A door.', 1.2), [0, 0, 4, .5, 6, .7], "an engine's own word marks are used when they make sense");
    assert.equal(fx.goodMarks([0, 0, 4, .5, 6, 3], 'Ah. A door.', 1.2), null, 'not when one is after the end');
    assert.equal(fx.goodMarks([0, 0, 6, .7, 4, .5], 'Ah. A door.', 1.2), null, 'nor out of order');
    assert.equal(fx.goodMarks([0, 0], 'Ah. A door.', 1.2), null, 'nor when most words are missing');
    assert.equal(fx.goodMarks([0, 0, 4, 0, 6, 0], 'Ah. A door.', 1.2), null, 'nor when every word is at nought');
    assert.equal(fx.goodMarks([], 'Ah.', 1), null); assert.equal(fx.goodMarks(null, 'Ah.', 1), null);
    console.log('shaped voices: treatments by name and by recipe, samples from the phone, silence cut off, loudness, word times ok');
  }
  // living music: tension builds with close calls and settles, the tempo leans to the player's pace
  const mcalls = { i: [], s: [] }, fake = { intensity: x => mcalls.i.push(x), speed: x => mcalls.s.push(x) };
  const live = snd.follow(fake, { pace: 2 });
  live.update(.1); const calm = live.tension;
  live.feel(1).feel(1); live.update(.1); assert.ok(live.tension > calm + .5, 'close calls build tension');
  for (let i = 0; i < 100; i++) live.update(.1);
  assert.ok(Math.abs(live.tension - calm) < .01, 'and it settles');
  for (let i = 0; i < 60; i++) { live.tap(); live.update(.8); }
  assert.ok(live.speed < 1, 'slow taps slow the tempo a little: ' + live.speed.toFixed(3));
  for (let i = 0; i < 300; i++) { live.tap(); live.update(.1); }
  assert.ok(live.speed > 1 && live.speed <= 1.12, 'quick taps speed it up, within the range: ' + live.speed.toFixed(3));
  live.feel(1); live.lost(); assert.ok(live.tension < calm, 'a loss settles it at once');
  assert.ok(mcalls.i.length && mcalls.s.length, 'drives the tune');
  console.log('device + sound: haptic patterns, mixer, speech calls and living music ok without audio');
}
