// A replay and the active game share kit modules but never audio state or output.
import assert from 'node:assert/strict';
globalThis.window = globalThis;
globalThis.addEventListener ||= () => {};
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null } });
const { runReplay } = await import('../../src/replay-session.js');
const { mixer, music, say, stopTalking, voiceCap } = await import('../../src/kit/sound.js');
const { score } = await import('../../src/kit/score.js');
const { stopHaptics } = await import('../../src/kit/device.js');
const { audio } = await import('../../src/sfx.js');

const hash = 'd'.repeat(64), ctx = {};
const theme = music({ tempo: 120, lead: 'C4 . G4 .' }).speed(.5).intensity(.2);
mixer.volume('music', .6).voices(48);
const restore = mixer.push({ volume: { sfx: .4 }, room: 'hall' });
const before = mixer.settings();
let starts = 0, cancelled = 0, devices = 0, vibrations = 0;
const { setTimeout, setInterval } = globalThis;
const navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { vibrate() { vibrations++; } } });
globalThis.setTimeout = () => { starts++; throw Error('unexpected audio task'); };
globalThis.setInterval = () => { starts++; throw Error('unexpected music timer'); };
globalThis.AudioContext = class { constructor() { devices++; throw Error('unexpected audio context'); } };
globalThis.speechSynthesis = { cancel() { cancelled++; } };
const game = {
  id: 'song', tick: 60, w: 120, h: 240,
  make() {
    let i = 0;
    const film = score({ mood: 'dark', seed: 524 });
    return {
      reset() {
        assert.equal(audio(), null);
        assert.equal(restore(), false, 'a replay cannot remove the live preset');
        assert.equal(mixer.settings().room, 'none');
        assert.equal(mixer.settings().volume.music, 1);
        mixer.channel('sfx').volume(.2);
        mixer.voices(7).duck('music', .1);
        theme.start(2).intensity(.9);
        film.start();
        say('Quiet rehearsal');
      },
      update() {
        if (!i) mixer.push({ room: 'pipe', volume: { music: .12 } });
        if (i === 15) theme.pause();
        if (i === 30) theme.resume();
        if (i === 45) theme.speed(2);
        assert.equal(theme.playing, i < 15 || i >= 30);
        assert.equal(theme.level, .9);
        assert.equal(mixer.settings().volume.sfx, .2);
        assert.equal(mixer.settings().volume.music, .12);
        assert.equal(mixer.settings().room, 'pipe');
        i++;
      },
      draw() { void theme.pos; },
      replayFields: ['step'],
      inspect() { return { step: theme.pos }; },
      dispose() { stopHaptics(); stopTalking(); theme.stop(); mixer.reset(); },
    };
  },
};
try {
  const record = await runReplay(game, { hash, ctx, ticks: 90, hz: 30 });
  assert.ok(Math.abs(record.final.simulation.step - 10) < 1e-11, 'pause, resume and tempo changes follow the isolated clock');
  assert.ok((await runReplay(game, { hash, ctx, tape: record.tape, hz: 120 })).ok);
  assert.ok((await runReplay(game, { hash, tape: record.tape, hz: 0 })).ok);
  const broken = { ...game, make() { return {
    reset() {}, update() { mixer.volume('sfx', .1).push({ room: 'cave' }); theme.start(); throw Error('failed replay'); },
  }; } };
  await assert.rejects(runReplay(broken, { hash, ticks: 1, hz: 0 }), /failed replay/);
  let ready = false;
  await runReplay({ ...game, make() {
    if (ready) return game.make();
    ready = true;
    mixer.room('cave').volume('music', .18);
    throw { kitLoading: Promise.resolve() };
  } }, { hash, hz: 0, ticks: 1 });
  assert.deepEqual([starts, cancelled, devices, vibrations], [0, 0, 0, 0]);
  assert.deepEqual(mixer.settings(), before);
  assert.deepEqual([theme.playing, theme.level, theme.stepTime], [false, .2, .5]);
} finally {
  globalThis.setTimeout = setTimeout;
  globalThis.setInterval = setInterval;
  if (navigator) Object.defineProperty(globalThis, 'navigator', navigator);
  else delete globalThis.navigator;
  delete globalThis.speechSynthesis;
  delete globalThis.AudioContext;
}
assert.equal(voiceCap().max, 48);
assert.ok(restore());
assert.equal(mixer.settings().volume.music, .6);
console.log('Replay audio stays isolated through controls, playback, teardown and failure');
