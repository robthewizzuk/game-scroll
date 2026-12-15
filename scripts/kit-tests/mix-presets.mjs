// node scripts/kit-test.mjs mix-presets
import assert from 'node:assert/strict';
import { withPresets } from '../../src/kit/mix-presets.js';
import { ownedBy, ownedRound, release, stopAll } from '../../src/kit/cleanup.js';

const calls = [];
const raw = Object.fromEntries(['volume', 'muffle', 'room', 'place', 'voices', 'reset'].map(name => [
  name, (...args) => calls.push([name, ...args]),
]));
const mix = withPresets(raw, 32);
const defaults = { volume: { music: 1, sfx: 1, voice: 1 }, room: 'none', place: null, muffle: 0, voices: 32 };
assert.deepEqual(mix.settings(), defaults);
mix.volume('music', .8).room('room').muffle(.2).voices(18);
const hall = { wet: .35, tail: 1 };
const a = mix.push({ volume: { music: .5, voice: .9 }, place: hall, room: 'hall', muffle: .4 });
hall.tail = 9;
assert.equal(mix.settings().place.tail, 1, 'preset input copied');
const b = mix.push({ volume: { music: .25, alarm: .75 }, muffle: .7, voices: 52 });
assert.equal(mix.settings().volume.music, .25);
const copy = mix.settings();
copy.place.tail = .3;
copy.volume.music = 1;
assert.ok(mix.settings().volume.music === .25 && mix.settings().place.tail === 1);
calls.length = 0;
mix.volume('music', .65).muffle(.3).place({ tail: .55 }).voices(24);
assert.deepEqual(calls, [], 'masked changes update the base silently');
assert.equal(a(.4), true); assert.equal(a(), false);
assert.deepEqual(calls, [['volume', 'voice', 1, .4], ['room', 'room', .4], ['place', { tail: .55 }, .4]]);
assert.deepEqual(mix.settings().volume, { sfx: 1, music: .25, voice: 1, alarm: .75 });
b(.25);
assert.deepEqual(mix.settings(), { volume: { music: .65, sfx: 1, voice: 1 }, room: 'room', place: { tail: .55 }, muffle: .3, voices: 24 });
assert.ok(calls.some(c => c[0] === 'volume' && c[1] === 'alarm' && c[2] === 1));
const card = {};
ownedBy(card, () => mix.push({ volume: { music: .1 } }));
ownedRound(card, () => mix.push({ volume: { music: 0 } }));
assert.equal(mix.settings().volume.music, 0);
ownedRound(card, () => {});
assert.equal(mix.settings().volume.music, .1);
release(card);
assert.equal(mix.settings().volume.music, .65);
const stale = mix.push({ volume: { music: .12 } });
mix.reset().volume('music', .84);
assert.equal(stale(), false);
assert.equal(mix.settings().volume.music, .84, 'a release from an older session cannot affect the next game');
mix.reset();
assert.deepEqual(mix.settings(), defaults);

const { mixer } = await import('../../src/kit/sound.js');
mixer.channel('music').volume(.62);
const end = mixer.push({ volume: { music: .25 }, voices: 38 });
assert.equal(mixer.settings().volume.music, .25);
end();
assert.equal(mixer.settings().volume.music, .62);
mixer.push({ muffle: .7, room: 'cave' });
stopAll();
assert.deepEqual(mixer.settings(), defaults);
console.log('mixer: stacked overrides, out-of-order restores, base changes, settings copies, lifetime and global cleanup ok');
