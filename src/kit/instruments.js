// Instruments for music(): sets of voices that sound like a band, a synth group or an orchestra, and
// drum kits to go with them, all made in code with Tone.js synths (no sound files). The 'chip' set is
// music()'s own square and triangle waves and needs none of this.
//
//   music({ set: 'band', tempo: 120, lead: 'C5 . E5 . G5 . E5 .', bass: 'C3 . . . G2 . . .', drums: 'k . h . s . h .' })
//   music({ ...compose({ mood: 'heroic', seed: 'my-game' }), set: 'orchestra' })
//   music({ set: 'synth', voices: { lead: 'bell', drums: 'kit' }, ... })      // swap single parts
//   const piano = gs.sound.instrument('epiano');  piano.play('C4', { len: .4 });   // one voice to play yourself
//
// Tone.js loads the first time a tune asks for a set (the tune plays in the chip sound until it's in).
// Kit use only: games reach this through gs.sound.

/** Which voice plays each part in a set. */
export const SETS = {
  chip: null,
  synth: { lead: 'saw', bass: 'sub', pad: 'warm', arp: 'pulse', drums: '808' },
  band: { lead: 'epiano', bass: 'bassguitar', pad: 'organ', arp: 'pick', drums: 'kit' },
  orchestra: { lead: 'flute', bass: 'cello', pad: 'strings', arp: 'harp', drums: 'concert' },
};

// Each voice: the Tone synth it is, its settings, how loud (dB; set so a whole tune comes out at about the
// level it has in the chip sound: scripts/sound-test.cjs measures it), and extras: lp (a low-pass filter
// after it, Hz), vibrato [Hz, cents], drive (0..1: through a valve-like overdrive, then dulled: a guitar amp),
// trem [Hz, depth 0..1] (the level wavers: a vibraphone's fan). role: the part it is made for (the level check
// compares it with the chip voice for that part; voices in a set take the set's part).
const env = (attack, decay, sustain, release) => ({ attack, decay, sustain, release });
export const VOICES = {
  // synth group
  saw: { synth: 'MonoSynth', db: -33, o: { oscillator: { type: 'fatsawtooth', count: 3, spread: 22 }, filter: { Q: 1.5, type: 'lowpass', rolloff: -24 }, envelope: env(.01, .12, .55, .2), filterEnvelope: { ...env(.01, .2, .45, .3), baseFrequency: 500, octaves: 3 } } },
  sub: { synth: 'MonoSynth', db: -38, o: { oscillator: { type: 'square' }, filter: { Q: 2, type: 'lowpass', rolloff: -24 }, envelope: env(.005, .2, .6, .12), filterEnvelope: { ...env(.005, .15, .3, .2), baseFrequency: 80, octaves: 3 } } },
  warm: { synth: 'Synth', db: -35, lp: 1400, o: { oscillator: { type: 'fatsawtooth', count: 3, spread: 28 }, envelope: env(.22, .3, .7, .5) } },
  pulse: { synth: 'Synth', db: -34, o: { oscillator: { type: 'pulse', width: .3 }, envelope: env(.003, .12, .15, .1) } },
  // band
  epiano: { synth: 'FMSynth', db: -23, o: { harmonicity: 2, modulationIndex: 3.5, oscillator: { type: 'sine' }, envelope: env(.004, 1.1, .08, .4), modulation: { type: 'sine' }, modulationEnvelope: env(.002, .35, .15, .3) } },
  bassguitar: { synth: 'MonoSynth', db: -32, o: { oscillator: { type: 'fmsquare5', modulationType: 'triangle', modulationIndex: 2, harmonicity: .501 }, filter: { Q: 1, type: 'lowpass', rolloff: -24 }, envelope: env(.01, .1, .4, .3), filterEnvelope: { ...env(.01, .1, .8, .4), baseFrequency: 50, octaves: 4.4 } } },
  organ: { synth: 'Synth', db: -42, o: { oscillator: { type: 'custom', partials: [1, .7, .45, 0, .3, 0, 0, .2] }, envelope: env(.02, .05, .9, .12) } },
  pick: { synth: 'MonoSynth', db: -35.5, o: { oscillator: { type: 'sawtooth' }, filter: { Q: 1, type: 'lowpass', rolloff: -12 }, envelope: env(.002, .5, 0, .3), filterEnvelope: { ...env(.001, .18, .1, .2), baseFrequency: 300, octaves: 3.5 } } },
  // orchestra
  flute: { synth: 'Synth', db: -40.5, vibrato: [5.2, 14], o: { oscillator: { type: 'custom', partials: [1, .35, .08] }, envelope: env(.06, .1, .85, .16) } },
  cello: { synth: 'MonoSynth', db: -33, o: { oscillator: { type: 'sawtooth' }, filter: { Q: .8, type: 'lowpass', rolloff: -24 }, envelope: env(.05, .2, .7, .25), filterEnvelope: { ...env(.05, .3, .5, .4), baseFrequency: 180, octaves: 2.2 } } },
  strings: { synth: 'Synth', db: -36, lp: 2200, o: { oscillator: { type: 'fatsawtooth', count: 3, spread: 18 }, envelope: env(.18, .2, .8, .45) } },
  harp: { synth: 'Synth', db: -35, o: { oscillator: { type: 'custom', partials: [1, .4, .15, .05] }, envelope: env(.002, .9, 0, .9) } },
  // more, for voices: { lead: '...' } and instrument()
  brass: { synth: 'MonoSynth', db: -40, o: { oscillator: { type: 'sawtooth' }, filter: { Q: 2, type: 'lowpass', rolloff: -24 }, envelope: env(.04, .1, .8, .15), filterEnvelope: { ...env(.07, .2, .6, .2), baseFrequency: 300, octaves: 2.8 } } },
  bell: { synth: 'FMSynth', db: -25, o: { harmonicity: 5.07, modulationIndex: 6, oscillator: { type: 'sine' }, envelope: env(.001, 1.4, 0, 1.4), modulation: { type: 'sine' }, modulationEnvelope: env(.001, .4, 0, .4) } },
  kalimba: { synth: 'FMSynth', db: -24.5, o: { harmonicity: 8, modulationIndex: 2, oscillator: { type: 'sine' }, envelope: env(.001, 2, .1, 2), modulation: { type: 'square' }, modulationEnvelope: env(.002, .2, 0, .2) } },
  marimba: { synth: 'Synth', db: -32, o: { oscillator: { type: 'custom', partials: [1, 0, .5, 0, .33] }, envelope: env(.001, 1.2, 0, 1.2) } },
  steelpan: { synth: 'Synth', db: -25.5, o: { oscillator: { type: 'fatcustom', partials: [.2, 1, 0, .5, .1], spread: 40, count: 3 }, envelope: env(.001, 1.6, 0, 1.6) } },
  // for the styles of compose() (and anyone's voices: { ... })
  pluck: { role: 'lead', synth: 'MonoSynth', db: -27, o: { oscillator: { type: 'fatsawtooth', count: 2, spread: 14 }, filter: { Q: 2, type: 'lowpass', rolloff: -24 }, envelope: env(.002, .3, .25, .3), filterEnvelope: { ...env(.002, .25, .2, .3), baseFrequency: 420, octaves: 3.4 } } },
  guitar: { role: 'lead', synth: 'MonoSynth', db: -44, drive: .7, lp: 3200, vibrato: [5.5, 9], o: { oscillator: { type: 'fatsawtooth', count: 2, spread: 14 }, filter: { Q: 1, type: 'lowpass', rolloff: -24 }, envelope: env(.005, .3, .7, .3), filterEnvelope: { ...env(.005, .2, .7, .3), baseFrequency: 900, octaves: 2 } } },
  chug: { role: 'pad', synth: 'MonoSynth', db: -48, drive: .8, lp: 2400, o: { oscillator: { type: 'sawtooth' }, filter: { Q: 1, type: 'lowpass', rolloff: -24 }, envelope: env(.003, .16, .35, .1), filterEnvelope: { ...env(.003, .12, .3, .1), baseFrequency: 500, octaves: 2.5 } } },
  clav: { role: 'pad', synth: 'MonoSynth', db: -33, o: { oscillator: { type: 'pulse', width: .25 }, filter: { Q: 3, type: 'lowpass', rolloff: -24 }, envelope: env(.001, .2, .15, .08), filterEnvelope: { ...env(.001, .12, .2, .1), baseFrequency: 700, octaves: 3 } } },
  upright: { role: 'bass', synth: 'Synth', db: -27, lp: 900, o: { oscillator: { type: 'custom', partials: [1, .5, .25, .12] }, envelope: env(.008, .5, .25, .25) } },
  vibes: { role: 'lead', synth: 'FMSynth', db: -22, trem: [5, .3], o: { harmonicity: 4, modulationIndex: 1.2, oscillator: { type: 'sine' }, envelope: env(.001, 1.6, 0, 1.6), modulation: { type: 'sine' }, modulationEnvelope: env(.001, .3, 0, .3) } },
  nylon: { role: 'pad', synth: 'Synth', db: -33, lp: 2400, o: { oscillator: { type: 'custom', partials: [1, .6, .3, .2, .1, .05] }, envelope: env(.002, .9, 0, .5) } },
  reed: { role: 'lead', synth: 'Synth', db: -33, lp: 3000, vibrato: [5.5, 8], o: { oscillator: { type: 'fatcustom', partials: [1, .5, .6, .3, .3, .15], count: 2, spread: 12 }, envelope: env(.03, .1, .85, .12) } },
  supersaw: { role: 'lead', synth: 'Synth', db: -34, lp: 4200, o: { oscillator: { type: 'fatsawtooth', count: 5, spread: 36 }, envelope: env(.01, .2, .75, .25) } },
  acid: { role: 'arp', synth: 'MonoSynth', db: -44, o: { oscillator: { type: 'sawtooth' }, filter: { Q: 9, type: 'lowpass', rolloff: -24 }, envelope: env(.002, .2, .5, .1), filterEnvelope: { ...env(.002, .16, .1, .1), baseFrequency: 220, octaves: 4 } } },
  glass: { role: 'pad', synth: 'FMSynth', db: -25, vibrato: [4.5, 6], o: { harmonicity: 3, modulationIndex: 2, oscillator: { type: 'sine' }, envelope: env(.6, .5, .8, 1.4), modulation: { type: 'sine' }, modulationEnvelope: env(.8, .5, .5, 1.4) } },
  pizz: { role: 'arp', synth: 'Synth', db: -33, lp: 1500, o: { oscillator: { type: 'sawtooth' }, envelope: env(.002, .22, 0, .18) } },
  whistle: { role: 'lead', synth: 'Synth', db: -38, vibrato: [6, 12], o: { oscillator: { type: 'custom', partials: [1, .12, .05] }, envelope: env(.03, .05, .9, .08) } },
  horn: { role: 'lead', synth: 'MonoSynth', db: -33, vibrato: [5, 6], o: { oscillator: { type: 'sawtooth' }, filter: { Q: 1, type: 'lowpass', rolloff: -24 }, envelope: env(.08, .2, .8, .3), filterEnvelope: { ...env(.1, .3, .5, .4), baseFrequency: 220, octaves: 2.2 } } },
  tuba: { role: 'bass', synth: 'MonoSynth', db: -31, o: { oscillator: { type: 'sawtooth' }, filter: { Q: 1, type: 'lowpass', rolloff: -24 }, envelope: env(.03, .1, .7, .1), filterEnvelope: { ...env(.04, .2, .5, .2), baseFrequency: 120, octaves: 2 } } },
  square: { role: 'lead', synth: 'Synth', db: -34, vibrato: [6, 8], o: { oscillator: { type: 'square' }, envelope: env(.005, .1, .7, .1) } },
};

// Drum kits: k kick, s snare, h hi-hat, c crash, and some kits more: o open hi-hat, r ride, t tom, p clap, b rim
// or clave. Each drum: a drum skin (hz it rings at, how far the pitch drops, how long), filtered noise (filter
// type and Hz, how long; body: a short note under it; bursts: struck a few times close together, a clap) or a
// ping (a short note: a clave, a woodblock), and how loud (dB). A drum a kit hasn't got is played by its nearest
// (an open hat by the hat, a tom by the kick drum tuned up, a clap by the snare); g is a ghost snare, soft.
export const KITS = {
  kit: {
    k: { skin: 52, octaves: 5, drop: .03, decay: .24, db: -20 },
    s: { noise: 'white', filter: ['bandpass', 1900, .6], decay: .16, db: -22, body: [190, .07, -28] },
    h: { noise: 'white', filter: ['highpass', 7000, .7], decay: .04, db: -27 },
    c: { noise: 'white', filter: ['highpass', 5000, .7], decay: .9, db: -27 },
  },
  808: {
    k: { skin: 46, octaves: 6, drop: .08, decay: .38, db: -20.5 },
    s: { noise: 'pink', filter: ['bandpass', 1300, .5], decay: .2, db: -19, body: [170, .1, -26] },
    h: { noise: 'white', filter: ['highpass', 9000, .7], decay: .03, db: -28 },
    c: { noise: 'white', filter: ['highpass', 6500, .7], decay: .6, db: -28 },
  },
  concert: {
    k: { skin: 82, octaves: 1.5, drop: .012, decay: .5, db: -21 },                       // a timpani
    s: { noise: 'white', filter: ['bandpass', 2600, .8], decay: .12, db: -19 },         // a snare drum
    h: { noise: 'white', filter: ['bandpass', 6000, 1.2], decay: .03, db: -24 },        // a shaker
    c: { noise: 'white', filter: ['highpass', 4000, .7], decay: 1.4, db: -28.5 },         // a cymbal
  },
  rock: {
    k: { skin: 55, octaves: 5, drop: .025, decay: .28, db: -19.5 },
    s: { noise: 'white', filter: ['bandpass', 2100, .5], decay: .2, db: -21, body: [200, .08, -26] },
    h: { noise: 'white', filter: ['highpass', 7500, .7], decay: .045, db: -27 },
    o: { noise: 'white', filter: ['highpass', 7000, .7], decay: .3, db: -29 },
    c: { noise: 'white', filter: ['highpass', 4500, .7], decay: 1.3, db: -27 },
  },
  brush: {   // a jazz kit played with brushes
    k: { skin: 60, octaves: 2.5, drop: .02, decay: .25, db: -24 },
    s: { noise: 'pink', filter: ['bandpass', 2800, .4], decay: .26, db: -15 },
    h: { noise: 'white', filter: ['highpass', 8000, .7], decay: .03, db: -28 },
    r: { noise: 'white', filter: ['bandpass', 7000, 1.5], decay: .45, db: -27, body: [3300, .4, -42] },
    c: { noise: 'white', filter: ['highpass', 5000, .7], decay: 1.1, db: -29 },
  },
  electro: {
    k: { skin: 48, octaves: 7, drop: .05, decay: .45, db: -20 },
    s: { noise: 'white', filter: ['bandpass', 1800, .6], decay: .16, db: -21, body: [220, .06, -27] },
    h: { noise: 'white', filter: ['highpass', 9500, .7], decay: .03, db: -28 },
    o: { noise: 'white', filter: ['highpass', 8000, .7], decay: .22, db: -29 },
    p: { noise: 'white', filter: ['bandpass', 1300, 1], decay: .13, db: -20, bursts: 3 },
    c: { noise: 'white', filter: ['highpass', 6000, .7], decay: .8, db: -28 },
  },
  lofi: {   // soft and dusty
    k: { skin: 50, octaves: 3.5, drop: .03, decay: .3, db: -20.5 },
    s: { noise: 'pink', filter: ['bandpass', 1500, .4], decay: .18, db: -14.5 },
    h: { noise: 'white', filter: ['bandpass', 6000, 1], decay: .03, db: -26 },
    c: { noise: 'white', filter: ['highpass', 4000, .7], decay: .7, db: -30 },
  },
  hand: {   // hand drums: a low and a high drum, a shaker, a tambourine and claves
    k: { skin: 120, octaves: 1.2, drop: .02, decay: .3, db: -21 },
    s: { skin: 230, octaves: 1, drop: .01, decay: .14, db: -21 },
    h: { noise: 'white', filter: ['bandpass', 7500, 1.5], decay: .045, db: -25 },
    c: { noise: 'white', filter: ['highpass', 7000, .7], decay: .25, db: -28 },
    b: { ping: 2400, decay: .04, db: -24 },
  },
};
// a drum a kit hasn't got: [the one that plays it, how loud]
const STAND_IN = { o: ['h', 1], r: ['h', .9], t: ['k', 1], p: ['s', 1], b: ['h', 1.2], g: ['s', .3] };

/** The voice a part plays in a set: voiceFor('band', 'lead') -> 'epiano' (null: the chip sound). */
export function voiceFor(set, part, voices = null) {
  const own = voices && (voices[part] ?? voices[part.replace(/\d+$/, '')]);
  if (own === 'chip') return null;
  const role = part.replace(/\d+$/, ''), name = own || (SETS[set] && SETS[set][role]) || null;
  if (!name) return null;
  return (role === 'drums' ? KITS : VOICES)[name] ? name : null;
}

/**
 * One voice, playing into `out` (an audio node). play(note, seconds, when, level): when is the audio
 * clock's time, level 0..1. dispose() frees it.
 */
export function makeVoice(T, name, out) {
  const v = VOICES[name]; if (!v) return null;
  // (the volume goes in as it's made: set afterwards, Tone.js changes it a tenth of a second later, and a
  // note played before then comes out at full blast)
  const s = new T[v.synth]({ ...v.o, volume: v.db }), parts = [s];
  let last = s;
  if (v.drive) { const d = new T.Distortion({ distortion: v.drive, oversample: 'none', wet: 1 }); last.connect(d); parts.push(d); last = d; }
  if (v.lp) { const f = new T.Filter(v.lp, 'lowpass'); last.connect(f); parts.push(f); last = f; }
  if (v.trem) { const g = new T.Gain(1), l = new T.LFO(v.trem[0], 1 - v.trem[1], 1); last.connect(g); l.connect(g.gain); l.start(); parts.push(g, l); last = g; }
  if (v.vibrato && s.detune) { const l = new T.LFO(v.vibrato[0], -v.vibrato[1], v.vibrato[1]); l.connect(s.detune); l.start(); parts.push(l); }
  last.connect(out);
  let prev = 0;
  return {
    name,
    play(note, len, when, lv = 1) {
      // (a synth takes its notes in order: one written for an earlier moment than the last is left out)
      if (when <= prev) return; prev = when;
      s.triggerAttackRelease(note, Math.max(.02, len), when, Math.max(0, Math.min(1, lv)));
    },
    /** Plays into another node from now on (a finished tune's instrument taken up by the next). */
    route(o) { try { last.disconnect(); } catch { /* not connected */ } if (o) last.connect(o); prev = 0; },
    /** Lets go of a held note at `when`. */
    hush(when) { try { s.triggerRelease(when); } catch { /* nothing held */ } },
    dispose() { for (const p of parts) try { p.dispose(); } catch { /* gone */ } },
  };
}

/** A drum kit playing into `out`. hit('k' | 's' | 'h' | 'c', when, level). */
export function makeKit(T, name, out) {
  const kit = KITS[name]; if (!kit) return null;
  const parts = [], drums = {}, outs = [], synths = [];
  for (const [k, d] of Object.entries(kit)) {
    if (d.skin) {
      const m = new T.MembraneSynth({ volume: d.db, pitchDecay: d.drop, octaves: d.octaves, oscillator: { type: 'sine' }, envelope: { attack: .001, decay: d.decay, sustain: 0, release: .08 } });
      m.connect(out); parts.push(m); outs.push(m); synths.push(m);
      drums[k] = { prev: 0, hit(when, lv, hz = d.skin, len = d.decay) { m.triggerAttackRelease(hz, len, when, lv); } };
    } else if (d.ping) {
      const p = new T.Synth({ volume: d.db, oscillator: { type: 'sine' }, envelope: { attack: .001, decay: d.decay, sustain: 0, release: .02 } });
      p.connect(out); parts.push(p); outs.push(p); synths.push(p);
      drums[k] = { prev: 0, hit(when, lv) { p.triggerAttackRelease(d.ping, d.decay, when, lv); } };
    } else {
      const n = new T.NoiseSynth({ volume: d.db, noise: { type: d.noise }, envelope: { attack: .001, decay: d.decay, sustain: 0, release: .03 } }), f = new T.Filter({ type: d.filter[0], frequency: d.filter[1], Q: d.filter[2] });
      n.connect(f); f.connect(out); parts.push(n, f); outs.push(f); synths.push(n);
      let body = null;
      if (d.body) { body = new T.Synth({ volume: d.body[2], oscillator: { type: 'sine' }, envelope: { attack: .001, decay: d.body[1], sustain: 0, release: .03 } }); body.connect(out); parts.push(body); outs.push(body); synths.push(body); }
      const bursts = d.bursts || 1;
      drums[k] = { prev: 0, hit(when, lv) { for (let i = 0; i < bursts; i++) n.triggerAttackRelease(i < bursts - 1 ? .012 : d.decay, when + i * .011, lv * (i < bursts - 1 ? .8 : 1)); if (body) body.triggerAttackRelease(d.body[0], d.body[1], when, lv); } };
    }
  }
  // the drums it hasn't got, played by the nearest it has (a tom: the kick drum tuned up, each next one lower: a fill)
  let tomAt = -1, tomHz = 0;
  for (const [k, [by, lv0]] of Object.entries(STAND_IN)) {
    const src = drums[by]; if (drums[k] || !src) continue;
    if (k === 't' && kit.k && kit.k.skin) drums.t = { prev: 0, hit(when, lv) { tomHz = when - tomAt < .6 ? tomHz * .84 : kit.k.skin * 2.8; tomAt = when; src.hit(when, lv, tomHz, .22); } };
    else drums[k] = { prev: 0, hit(when, lv) { src.hit(when, lv * lv0); } };
  }
  return {
    name,
    hit(k, when, lv = 1) { const d = drums[k]; if (!d || when <= d.prev + .01) return; d.prev = when; d.hit(when, Math.max(0, Math.min(1, lv))); },
    /** Whether the kit plays a drum letter (its own, or one standing in). */
    has(k) { return !!drums[k]; },
    route(o) { for (const x of outs) { try { x.disconnect(); } catch { /* not connected */ } if (o) x.connect(o); } for (const d of Object.values(drums)) d.prev = 0; },
    hush(when) { for (const x of synths) try { x.triggerRelease(when); } catch { /* nothing held */ } },
    dispose() { for (const p of parts) try { p.dispose(); } catch { /* gone */ } },
  };
}
