// Kit test part "acting": node scripts/kit-test.mjs acting   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// faces that act (models/human-act.js): a line read for how it is meant on the device (line-read.js), the voice's pitch (voice-fx.js
// pitchTrack, worked out in the built-in voice's worker), a person's brows, eyes, head and shoulders playing a line as it is said and
// listening while another speaks, and two-person scenes in gs.cutscene (talk())
const { readLine } = await import('../../src/kit/line-read.js');
const { pitchTrack } = await import('../../src/kit/voice-fx.js');

// ---- reading a line: its feeling on lines of the kit's own (a check that it works, not a measure against people)
{
  const LINES = [
    ['No! I told you never to come back here!', 'angry'], ["I'm so happy you made it.", 'happy'], ['I miss her every day.', 'sad'],
    ["Run! They're right behind us!", 'scared'], ["Wait, what? You're the captain?!", 'surprise'], ['The shop opens at nine.', null],
    ["I'm not happy about this.", 'sad'], ["Maybe. I don't know.", null], ['Well... I suppose we could try.', null],
    ['Thank you, really. That means a lot.', 'happy'], ['Get out of my house, you liar!', 'angry'], ['Help! Somebody help me!', 'scared'],
    ['Who told you that?', null], ["I can't believe it, we won!", 'happy'], ['You ruined everything. Everything!', 'angry'],
    ['He never came home.', 'sad'], ["Don't go in there. Something's moving.", 'scared'], ['What a lovely morning.', 'happy'],
    ['Take the left road, then the bridge.', null], ['Whoa! Did you see that?', 'surprise'], ['I hate this town.', 'angry'],
    ["I'm sorry. I'm so sorry.", 'sad'], ['Hide! Quick, before they see us!', 'scared'], ['That was brilliant, well done!', 'happy'],
    ['Put the crate by the door.', null], ['How dare you speak to me like that!', 'angry'], ["We lost. It's over.", 'sad'],
    ['Is that a ghost?', 'scared'], ['No way. Seriously?', 'surprise'], ['Lovely to see you again, old friend.', 'happy'],
    ['The train leaves at six.', null], ['You stupid fool, look what you did!', 'angry'], ['I wish you were here.', 'sad'],
    ["Careful, it's dangerous up there.", 'scared'], ['Really? You did all this?', 'surprise'], ['Congratulations on the new job!', 'happy'],
    ["I'm not afraid of you.", null], ["It's not bad, I suppose.", null], ['Stop lying to me!', 'angry'], ['Goodbye, my dear.', 'sad'],
  ];
  let right = 0; const wrong = [];
  for (const [t, want] of LINES) { const r = readLine(t); if (r.mood === want) right++; else wrong.push(`"${t}" read ${r.mood}, meant ${want}`); }
  const share = right / LINES.length;
  assert.ok(share >= .9, `a line's feeling read right on ${(share * 100).toFixed(0)}% of ${LINES.length} lines (wanted 90%): ${wrong.join('; ')}`);
  const r = readLine('Well... maybe. But did you really see him?');
  assert.ok(r.think && r.doubt && r.ask && !r.agree, 'a hesitation, a doubt and a question found: ' + JSON.stringify({ think: r.think, doubt: r.doubt, ask: r.ask }));
  const s = readLine('I said NO, and I meant it.'), words = s.stress.map(x => s.text.slice(x.at, x.end));
  assert.ok(words.includes('NO') && s.deny, 'a word in capitals is stressed, and a no is a no: ' + words);
  assert.ok(readLine('Yes, of course.').agree && !readLine('Yes, of course.').deny, 'a yes agrees');
  assert.ok(readLine('Not happy. Not at all.').mood === 'sad' && readLine('I am happy.').mood === 'happy', '"not" turns a feeling round');
  // warmed first, then the best of five batches: a cold run times the compiler and a busy machine times the other
  // jobs, not the reading (0.23 ms cold or beside the browser tests, 0.04 warm and alone)
  for (let i = 0; i < 300; i++) readLine('Warm ' + i + ', did you not?');
  let ms = Infinity;
  for (let b = 0; b < 5; b++) {
    const t0 = performance.now(); for (let i = 0; i < 400; i++) readLine('Line ' + i + ': you told me never to come back, did you not?');
    ms = Math.min(ms, (performance.now() - t0) / 400);
  }
  assert.ok(ms < .2, `reading a line takes ${ms.toFixed(3)} ms`);
  console.log(`acting: feelings read right on ${right} of ${LINES.length} lines, a line read in ${ms.toFixed(3)} ms`);
}

// ---- the voice's pitch, every 20 ms: a voice gliding from 120 to 200 Hz, with pauses
{
  const rate = 24000, n = rate * 3, x = new Float32Array(n); let ph = 0;
  for (let i = 0; i < n; i++) { const t = i / rate, hz = 120 + 80 * t / 3; ph += hz / rate; const on = (t % .5) < .35; x[i] = on ? .3 * Math.sin(2 * Math.PI * ph) + .2 * Math.sin(4 * Math.PI * ph) + .1 * Math.sin(6 * Math.PI * ph) : 1e-4 * Math.sin(i * 1.7); }
  pitchTrack(x, rate);   // (once to warm up: the time is of the second)
  const t0 = performance.now(), { pitch, phop } = pitchTrack(x, rate), ms = performance.now() - t0;
  let worst = 0, voiced = 0, quiet = 0, qn = 0;
  for (let f = 0; f < pitch.length; f++) {
    const t = f * phop + .015, on = (t % .5) > .03 && (t % .5) < .32;
    if (on) { const want = 120 + 80 * t / 3; if (pitch[f]) { voiced++; worst = Math.max(worst, Math.abs(pitch[f] / want - 1)); } }
    else if ((t % .5) > .38 && (t % .5) < .47) { qn++; if (!pitch[f]) quiet++; }
  }
  assert.ok(worst < .04 && voiced >= 80 && quiet === qn, `the pitch within ${(worst * 100).toFixed(1)}% on ${voiced} voiced frames, none in the ${qn} quiet ones (${quiet})`);
  assert.ok(ms < 30, `3 s of voice in ${ms.toFixed(1)} ms`);
}

// ---- a person acting a line, and one listening
const F = await import('../../src/kit/models/field.js'); await F.thinReady;
const { skeleton } = await import('../../src/kit/models/human.js');
const { LIVE_SHAPES } = await import('../../src/kit/models/human-face.js');
const dt = 1 / 60, SH = Object.fromEntries(LIVE_SHAPES.map((s, i) => [s, i]));
const pair = (on = true) => {
  const a = skeleton({}), b = skeleton({}); b.position.set(0, 0, 1.2); b.rotation.y = Math.PI;
  for (const p of [a, b]) { p.act.on = on; p.face.blinkEvery = 0; p.updateMatrixWorld(true); }
  a.face.look(b.bones.head); b.face.look(a.bones.head);
  const step = () => { for (const p of [a, b]) { p.rig.update(dt); p.updateMatrixWorld(true); } };
  for (let i = 0; i < 30; i++) step();
  return { a, b, step };
};
// a line said as the device's voice says it (timed by its letters): the head beats, the brows lift on the stressed words
{
  const line = 'No! I told you never to come back here. Maybe you forgot? Did you hear me?';
  const play = on => {
    const { a, b, step } = pair(on); a.face.say(line);
    const o = { hx: [], hy: [], hz: [], brow: [], bx: [], collar: [], away: 0, n: 0 };
    let t = 0; while (a.face.talking && t < 10) { step(); t += dt; o.n++; o.hx.push(a.bones.head.rotation.x); o.hy.push(a.bones.head.rotation.y); o.hz.push(a.bones.head.rotation.z); o.bx.push(b.bones.head.rotation.x); o.collar.push(a.bones.collarL?.rotation.z ?? 0); o.brow.push(a.face.inf[SH.browInnerUp]); if (Math.abs(a.act.awayY) + Math.abs(a.act.awayP) > .1) o.away++; }
    for (let i = 0; i < 90; i++) { step(); o.hz.push(a.bones.head.rotation.z); }
    return { ...o, a, b };
  };
  const span = v => Math.max(...v) - Math.min(...v);
  const off = play(false), on = play(true);
  assert.ok(span(on.hx) > 3 * span(off.hx) && span(on.hx) > .03, `the head beats on the stressed words: it moves ${span(on.hx).toFixed(3)} rad up and down (${span(off.hx).toFixed(3)} without acting)`);
  assert.ok(Math.max(...on.brow) > .3 && Math.max(...off.brow) < .02, `the brows lift as it is said (${Math.max(...on.brow).toFixed(2)}; ${Math.max(...off.brow).toFixed(2)} without)`);
  assert.ok(span(on.hz) > .05, `the head tilts at the question (${span(on.hz).toFixed(3)} rad)`);
  assert.ok(span(on.hy) > span(off.hy) + .03, `"no" and "never" shake the head a little (${span(on.hy).toFixed(3)} rad round, ${span(off.hy).toFixed(3)} without)`);
  assert.ok(span(on.collar) > .03, `"maybe" shrugs the shoulders (${span(on.collar).toFixed(3)})`);
  assert.ok(on.b.act.nods >= 2 && span(on.bx) > 2 * span(off.bx) && span(on.bx) > .025, `the one listening nods (${on.b.act.nods} nods, the head ${span(on.bx).toFixed(3)} rad; ${span(off.bx).toFixed(3)} without)`);
  const share = on.away / on.n;
  assert.ok(share > .05 && share < .5, `the eyes leave the listener now and then as phrases start, and come back (${(share * 100).toFixed(0)}% of the line away)`);
  assert.ok(on.a.act.beats >= 4 && on.a.act.ends >= 3, `stressed words and phrase ends reached as it is said: ${on.a.act.beats} and ${on.a.act.ends}`);
  // the same line again plays the same way (its own random numbers)
  const again = play(true); assert.ok(Math.abs(span(again.hx) - span(on.hx)) < 1e-6, 'a line plays the same way each time');
  // acting off: the bones as a rig with no acting at all
  const { a, b, step } = pair(false), q = skeleton({}); q.face.blinkEvery = 0; q.act = q.rig.act = null; q.face.extra = null; q.face.look(b.bones.head); for (let i = 0; i < 30; i++) { q.rig.update(dt); q.updateMatrixWorld(true); }
  a.face.say('Hello there.'); q.face.say('Hello there.'); for (let i = 0; i < 60; i++) { step(); q.rig.update(dt); q.updateMatrixWorld(true); }
  assert.ok(Math.abs(a.bones.head.rotation.x - q.bones.head.rotation.x) < 1e-9 && Math.abs(a.bones.jaw.rotation.x - q.bones.jaw.rotation.x) < 1e-9, 'act.on = false: the face and head as with no acting');
}
// a line the kit plays the sound of (the built-in voice): the mouth waits for it and opens as loud as it is, the brows go up with its pitch
{
  const { a, step } = pair(true), line = 'So you came back after all, did you?';
  const p = a.face.say(line); let clock = -.3;
  const L = a.face.line; L.p = Object.assign(Promise.resolve(true), { heard: () => clock < 0 ? { level: 0, hiss: 0, at: 0, heard: false, pitch: 0 } : { level: .5 + .5 * Math.sin(clock * 20) ** 2, hiss: 0, at: Math.min(line.length - 1, clock * 14), heard: true, pitch: clock < 1 ? 140 : 140 * 2 ** (6 * (clock - 1) / 12) } });
  let before = 0, open = 0, browLo = 0, browHi = 0;
  for (let i = 0; i < 160; i++) { clock += dt; step(); const j = a.bones.jaw.rotation.x; if (clock < -.05) before = Math.max(before, j); else if (clock > 0) open = Math.max(open, j); if (clock > .5 && clock < .9) browLo = Math.max(browLo, a.act.pitchUp); if (clock > 1.8 && clock < 2.2) browHi = Math.max(browHi, a.act.pitchUp); }
  assert.ok(before < .004 && open > .03, `the mouth shut until the line is heard (${before.toFixed(4)}), then open with it (${open.toFixed(3)})`);
  assert.ok(browHi > browLo + .25, `the brows go up as the voice rises (${browLo.toFixed(2)} to ${browHi.toFixed(2)})`);
  void p;
}
// what it costs: a person acting and one listening, a frame
{
  const { a, b } = pair(true); a.face.say('No! I told you never to come back here. Maybe you forgot? Did you hear me?');
  const t0 = performance.now(), out = {}; for (let i = 0; i < 6000; i++) { a.act.pose(dt, out); b.act.pose(dt, out); if (i % 50 === 0) for (const k in out) out[k].fill(0); }
  const ms = (performance.now() - t0) / 6000 / 2;
  assert.ok(ms < .02, `acting takes ${(ms * 1000).toFixed(1)} microseconds a person a frame`);
  console.log(`acting: ${(ms * 1000).toFixed(1)} microseconds a person a frame`);
}

// ---- two people talking in a cutscene: eye to eye, each line waiting while it's said, shots from one side
{
  const { Cutscene, talk } = await import('../../src/kit/cutscene.js');
  const { a, b, step } = pair(true);
  a.face.look(null); b.face.look(null);
  const steps = talk([{ actor: a, say: 'You came back.', who: 'A' }, { actor: b, say: 'I said I would. Is the boat still here?', who: 'B' }, { actor: a, say: 'Maybe.', shot: 'close' }]);
  assert.equal(steps.length, 3); assert.ok(steps[0].to === b && steps[1].to === a && steps[2].to === b && steps.every(s => s.wait), 'each line said to the other, and waits');
  assert.deepEqual(steps.map(s => s.shot), ['two', 'over', 'close']);
  // a stand-in voice: each line is "said" for a set time (the mouth's own letters), whatever the guess of how long it takes
  for (const p of [a, b]) { const own = p.face.say.bind(p.face); p.face.say = (text, o) => { const r = own(text, o); p.face.line.v.end = 2.5; return r; }; }
  const cut = new Cutscene(steps), shots = [], cuts = []; cut.on('cut', k => cuts.push(k));
  let t = 0, held = 0, eyes = 0;
  while (cut.playing && t < 20) {
    cut.update(dt); step(); t += dt;
    if (cut.shot?.cut) shots.push({ ...cut.shot });
    if (a.face.talking && cut.t >= steps[1].at - steps[1].gap - 1e-6) held++;
    if (a.face.talking && b.face.target === a.bones.head && a.face.target === b.bones.head) eyes++;
  }
  assert.ok(held > 30, `the scene holds while a line is still being said (${held} frames held)`);
  assert.ok(eyes > 60, `speaker and listener eye to eye (${eyes} frames)`);
  assert.deepEqual(cuts, ['two', 'over', 'close'], 'a cut for each line');
  assert.ok(t > 7.4 && t < 9.5 && !cut.playing, `three lines of 2.5 s each and their gaps take ${t.toFixed(2)} s`);
  // the camera keeps to one side of the line between the two (the 180 degree rule)
  const sideOf = s => Math.sign((s.x - a.position.x) * (b.position.z - a.position.z) - (s.z - a.position.z) * (b.position.x - a.position.x));
  assert.ok(shots.length === 3 && shots.every(s => sideOf(s) === sideOf(shots[0])), 'every shot from the same side of them: ' + shots.map(sideOf));
}
