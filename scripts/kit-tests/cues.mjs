// node scripts/kit-test.mjs cues
import assert from 'node:assert/strict';
import { Cues } from '../../src/kit/cues.js';
import { setPrefs } from '../../src/kit/prefs.js';
import { ownedBy, release } from '../../src/kit/cleanup.js';

const notes = [];
const hear = (cue, phase, clock) => notes.push(cue.id + '-' + phase + '/' + clock.cycle);
const cue = new Cues([
  { id: 'second', at: .5, until: 1, caption: 'Door shuts' },
  { id: 'first', at: 0, until: .5, caption: 'Bell' },
  { id: 'end', at: 1 }, { id: 'knock', at: .5 },
], { loop: true }).on('*', hear);
cue.update(0);
assert.deepEqual(notes, []);
cue.update(.25);
assert.equal(cue.caption, 'Bell'); assert.ok(cue.active('first'));
cue.pause().update(4); assert.equal(cue.time, .25);
cue.resume().update(.25);
assert.deepEqual(notes, ['first-start/0', 'first-end/0', 'second-start/0', 'knock-start/0']);
assert.equal(cue.caption, 'Door shuts');
cue.update(1.5);
assert.deepEqual(notes.slice(4), [
  'second-end/0', 'end-start/0', 'first-start/1', 'first-end/1', 'second-start/1',
  'knock-start/1', 'second-end/1', 'end-start/1', 'first-start/2',
]);
assert.equal(cue.time, 0);
cue.update(0).stop().stop();
assert.equal(notes.at(-1), 'first-cancel/2');
assert.equal(cue.caption, '');
notes.length = 0;
cue.reset().seek(2.6).update(.1);
assert.deepEqual(notes, []); assert.equal(cue.caption, 'Door shuts');
cue.update(.3);
assert.deepEqual(notes, ['end-start/2', 'first-start/3'], 'seek never starts or ends a skipped range');
cue.seek(.1); assert.equal(notes.at(-1), 'first-cancel/3');
cue.off('*', hear); notes.length = 0; cue.update(3);
assert.deepEqual(notes, []);

const skip = new Cues([
  { id: 'intro', at: 0, until: .8 },
  { id: 'sound', at: .3 },
  { id: 'finish', at: 1, skip: true },
]).on('*', hear);
skip.update(.2).pause().skip().skip().resume().update(4);
assert.deepEqual(notes, ['intro-start/0', 'intro-cancel/0', 'finish-skip/0']);
notes.length = 0;
skip.reset().update(3).skip();
assert.deepEqual(notes, ['intro-start/0', 'sound-start/0', 'intro-end/0', 'finish-start/0']);
assert.equal(skip.done, true);

notes.length = 0;
setPrefs({ reduceMotion: true });
const reduced = new Cues([{ id: 'shake', at: 0, motion: true }, { id: 'bell', at: 0, until: 1, caption: 'Bell' }]).on('*', hear);
reduced.update(.5);
assert.deepEqual(notes, ['bell-start/0']); assert.equal(reduced.caption, 'Bell');
setPrefs({ reduceMotion: false });
reduced.update(.6);
assert.deepEqual(notes, ['bell-start/0', 'bell-end/0']);

notes.length = 0;
const interrupted = new Cues([{ id: 'switch', at: .1 }, { id: 'late', at: .2 }]);
interrupted.on('switch', () => interrupted.stop()).on('late', hear);
interrupted.update(.5);
assert.deepEqual(notes, [], 'a callback can interrupt a long update');
const card = {};
const owned = ownedBy(card, () => new Cues([{ id: 'door', at: 0, until: 3 }]).on('*', hear));
owned.update(1); release(card); owned.update(2);
assert.deepEqual(notes, ['door-start/0', 'door-cancel/0']);
assert.throws(() => new Cues([{ id: 'missing', at: NaN }]), /finite/);
assert.throws(() => new Cues([{ id: 'short', at: 1, until: 0 }]), /end after/);
assert.throws(() => new Cues([], { loop: true }), /positive length/);
console.log('cues: shared boundaries, skipped frames, loops, pause, seek, interruption, skip, captions and motion preference ok');

const { Animator } = await import('../../src/kit/anim.js');
const { Rig: Bones } = await import('../../src/kit/bones.js');
const { Rig: Pose, keys } = await import('../../src/kit/poses.js');
const { Cutscene } = await import('../../src/kit/cutscene.js');
const loopMarkers = () => new Cues([{ id: 'left', at: .25 }, { id: 'right', at: .75 }]).on('*', hear);
const expected = ['left-start/0', 'right-start/0', 'left-start/1', 'right-start/1', 'left-start/2'];
const old = [];
notes.length = 0;
const sprite = new Animator({
  run: { frames: 4, fps: 4, cues: loopMarkers(), events: { 1: 'foot', 3: 'foot' } },
  land: { frames: 4, fps: 4, cues: loopMarkers(), events: { 3: 'foot' }, loop: false, then: 'run' },
});
sprite.on('foot', () => old.push(sprite.frame));
sprite.update(2.25);
assert.deepEqual(notes, expected); assert.deepEqual(old, [1, 3, 1, 3, 1]);
sprite.play('land'); sprite.update(1.2);
assert.equal(sprite.state, 'run'); assert.equal(old.at(-1), 3, 'last event fires before then');
assert.deepEqual(notes.slice(5), ['left-start/0', 'right-start/0']);
const stopped = [];
const chain = new Animator({
  a: { frames: 4, fps: 4, events: { 1: 'go', 2: 'stale' } },
  b: { frames: 1, fps: 4 },
});
chain.on('go', () => chain.play('b')).on('stale', () => stopped.push(1)).update(1);
assert.deepEqual(stopped, []);
notes.length = old.length = 0;
const bones = new Bones().bone('leg').clip('run', { len: 1, keys: {}, cues: loopMarkers(), events: [[.25, 'foot'], [.75, 'foot']] });
bones.on('foot', () => old.push(1)).play('run').update(2.25);
assert.deepEqual(notes, expected); assert.equal(old.length, 5);
notes.length = 0;
const pose = new Pose({});
pose.add('run', keys([[0, {}], [1, {}]], { loop: true }), { time: 1, cues: loopMarkers() });
pose.play('run', { fade: 0 }).update(2.25);
assert.deepEqual(notes, expected);
pose.play('run', { at: .9 }).update(1);
assert.deepEqual(notes, expected, 'pinning a pose is a silent seek');
pose.play('run', { again: true, fade: 0 }).update(.26);
assert.equal(notes.at(-1), 'left-start/0');
pose.blend({ idle: 0, run: 1 }, 1).update(3);
assert.equal(notes.length, 6, 'fading layers cannot double-fire');
notes.length = 0;
const sceneCues = new Cues([
  { id: 'door', at: 0, until: 1, caption: 'Door opens' },
  { id: 'late', at: 1.5 },
]).on('*', hear);
let state = 0;
const cut = new Cutscene([{ at: .5, do: () => state++ }, { at: 1, do: () => state++ }], { cues: sceneCues });
cut.update(.5).pause().update(2);
assert.equal(cut.t, .5); assert.equal(sceneCues.caption, 'Door opens'); assert.equal(state, 1);
cut.skip().skip().update(1);
assert.deepEqual(notes, ['door-start/0', 'door-cancel/0']);
assert.equal(state, 2); assert.equal(sceneCues.caption, '');
cut.reset().update(.5).pause().resume().update(2);
assert.deepEqual(notes.slice(2), ['door-start/0', 'door-end/0', 'late-start/0']);
assert.equal(state, 4);
console.log('cues: sprite and bone legacy events, pose clip timing, blending and cutscene interruption ok');
