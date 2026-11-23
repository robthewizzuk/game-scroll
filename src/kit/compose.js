// Music composer: writes an original song from a mood, a style and a seed, ready for music().
// The same seed always gives the same song, so each game keeps its own soundtrack without anyone
// typing out notes. Music theory (scales, modes, intervals) comes from Tonal (MIT); the writing
// (sections, chord progressions and voicings, bass lines, a melody with a hook that repeats and
// answers itself, counter lines, grooves and drum fills) is ours.
//
//   const tune = music(compose({ mood: 'happy', seed: 'my-game' }));            // chip sound
//   const tune = music({ ...compose({ mood: 'calm', style: 'bossa', seed: 'x' }), set: 'style' });   // the style's own band
//   tune.intensity(.8)   // brings in the arpeggio, busier drums and a harmony line (they are layers)
//
// A song (the default) runs intro, verse, chorus, verse, chorus, bridge, last chorus (some styles: A A B A),
// about a minute and a half, then goes round again from the first verse (loopFrom). bars: 4 or 8 writes a
// short loop instead. Each section has its own chords, melody, groove and arrangement; drum fills lead
// into the next one.
//
// Returns the parts music() takes (tempo, swing, layers, accent, loopFrom, lead, bass, pad, pad2, pad3,
// arp, drums, drums2, lead2), `sound` (the style's instruments, reverb and echo: music() uses them with
// set: 'style'), and `info` (mood, style, key, mode, bpm, sections, chords, and win / lose jingles for notes()).
import { Scale, Interval, Midi } from 'tonal';
import { rng } from './math.js';

// Each mood: modes to choose from, tempo range (beats a minute), chord progressions for verses, choruses
// and bridges (scale degrees, 1-based), the styles that suit it, how busy its melodies are, and its swing.
export const MOODS = {
  happy: { modes: ['major'], tempo: [112, 136], swing: 0, busy: .6, lift: true,
    prog: [[1, 5, 6, 4], [1, 4, 5, 1], [1, 6, 4, 5], [4, 5, 1, 1], [1, 4, 6, 5]], chorus: [[4, 5, 1, 6], [1, 5, 6, 4], [6, 4, 1, 5], [4, 1, 5, 5]], bridge: [[6, 4, 6, 5], [2, 5, 1, 6], [4, 4, 5, 5]],
    styles: ['pop', 'disco', 'bossa', 'reggae', 'jig', 'pop'] },
  calm: { modes: ['major', 'lydian'], tempo: [74, 98], swing: 0, busy: .35,
    prog: [[1, 4, 1, 5], [1, 3, 4, 4], [1, 6, 2, 5], [4, 1, 4, 1]], chorus: [[4, 5, 3, 6], [2, 5, 1, 1], [4, 1, 2, 5]], bridge: [[6, 2, 4, 5], [4, 4, 1, 1]],
    styles: ['lofi', 'bossa', 'ambient', 'waltz', 'jazz'] },
  tense: { modes: ['minor', 'harmonic minor'], tempo: [124, 152], swing: 0, busy: .55,
    prog: [[1, 1, 6, 7], [1, 6, 3, 7], [1, 4, 5, 1], [1, 7, 6, 5]], chorus: [[6, 7, 1, 1], [4, 5, 1, 1], [6, 4, 5, 5]], bridge: [[4, 4, 6, 6], [2, 2, 5, 5]],
    styles: ['electro', 'cinematic', 'rock', 'funk'] },
  spooky: { modes: ['phrygian', 'harmonic minor'], tempo: [72, 96], swing: 0, busy: .3,
    prog: [[1, 2, 1, 7], [1, 6, 2, 1], [1, 1, 2, 2]], chorus: [[6, 5, 1, 1], [4, 2, 5, 5], [1, 6, 7, 1]], bridge: [[2, 2, 1, 1], [6, 6, 5, 5]],
    styles: ['waltz', 'cinematic', 'ambient', 'jazz'] },
  heroic: { modes: ['mixolydian', 'major'], tempo: [104, 128], swing: 0, busy: .55, lift: true,
    prog: [[1, 7, 4, 1], [1, 4, 7, 4], [6, 7, 1, 1], [1, 5, 4, 5]], chorus: [[4, 5, 1, 1], [6, 7, 1, 1], [4, 1, 5, 1]], bridge: [[6, 4, 5, 5], [2, 4, 5, 5]],
    styles: ['cinematic', 'march', 'rock', 'cinematic'] },
  sad: { modes: ['minor', 'dorian'], tempo: [66, 88], swing: 0, busy: .35,
    prog: [[1, 6, 3, 7], [1, 4, 6, 5], [6, 4, 1, 5]], chorus: [[6, 7, 3, 3], [4, 5, 1, 1], [6, 3, 4, 5]], bridge: [[4, 4, 1, 1], [6, 6, 7, 7]],
    styles: ['waltz', 'lofi', 'ambient', 'cinematic'] },
  silly: { modes: ['major', 'mixolydian'], tempo: [128, 160], swing: .22, busy: .65,
    prog: [[1, 4, 1, 5], [1, 2, 5, 1], [1, 6, 2, 5]], chorus: [[4, 4, 1, 1], [2, 5, 1, 1], [4, 5, 1, 6]], bridge: [[6, 2, 5, 5], [4, 4, 5, 5]],
    styles: ['shuffle', 'arcade', 'jig', 'march', 'reggae'] },
  chase: { modes: ['dorian', 'minor'], tempo: [140, 168], swing: 0, busy: .6,
    prog: [[1, 7, 1, 7], [1, 4, 1, 4], [1, 6, 7, 1]], chorus: [[6, 7, 1, 1], [4, 5, 6, 7], [6, 4, 7, 1]], bridge: [[4, 4, 5, 5], [6, 6, 7, 7]],
    styles: ['rock', 'electro', 'funk', 'arcade'] },
  puzzle: { modes: ['dorian', 'lydian'], tempo: [90, 112], swing: .12, busy: .45,
    prog: [[1, 4, 1, 4], [1, 3, 4, 5], [2, 5, 1, 1]], chorus: [[4, 5, 1, 6], [2, 5, 1, 4], [6, 2, 5, 1]], bridge: [[4, 3, 2, 5], [6, 6, 2, 5]],
    styles: ['lofi', 'jazz', 'bossa', 'funk', 'ambient'] },
  dreamy: { modes: ['lydian', 'major'], tempo: [66, 90], swing: 0, busy: .3,
    prog: [[1, 2, 1, 2], [1, 3, 4, 1], [4, 1, 4, 5]], chorus: [[4, 5, 6, 6], [6, 4, 1, 5], [2, 4, 1, 1]], bridge: [[6, 6, 4, 4], [3, 3, 2, 2]],
    styles: ['ambient', 'lofi', 'waltz'] },
  groovy: { modes: ['dorian', 'mixolydian'], tempo: [98, 120], swing: .08, busy: .6,
    prog: [[1, 4, 1, 4], [1, 1, 4, 5], [1, 7, 4, 1]], chorus: [[4, 4, 1, 1], [2, 5, 1, 1], [4, 5, 1, 7]], bridge: [[6, 2, 6, 5], [4, 4, 5, 5]],
    styles: ['funk', 'disco', 'shuffle', 'reggae'] },
  epic: { modes: ['minor', 'harmonic minor'], tempo: [92, 124], swing: 0, busy: .5, lift: true,
    prog: [[1, 6, 3, 7], [1, 7, 6, 7], [6, 4, 1, 5]], chorus: [[6, 7, 1, 1], [4, 5, 3, 6], [6, 3, 7, 1]], bridge: [[4, 4, 5, 5], [2, 2, 5, 5]],
    styles: ['cinematic', 'rock', 'march'] },
  mystery: { modes: ['dorian', 'harmonic minor'], tempo: [84, 108], swing: .1, busy: .4,
    prog: [[1, 2, 1, 2], [1, 6, 2, 5], [1, 4, 1, 5]], chorus: [[6, 2, 5, 1], [4, 7, 3, 6], [2, 5, 1, 1]], bridge: [[6, 6, 5, 5], [4, 4, 2, 5]],
    styles: ['jazz', 'cinematic', 'lofi', 'ambient'] },
};

// Each style (a genre): steps to a bar and to a beat, tempo range, swing, chords (triad, seventh, ninth, sus,
// add, power), the song's form, and its patterns: comp (when the three chord voices pad, pad2, pad3 play:
// 'x' a chord, '-' hold, '.' rest), bass (R root, F fifth, O octave, T third, X sixth, S seventh, W a walking
// note, A a note leading into the next chord), arp (digits: the chord's tones, 4 and up an octave higher) and
// drums (k kick, s snare, g ghost snare, h hi-hat, o open hat, r ride, p clap, t tom, b rim or clave, c crash),
// each per section: intro, verse, chorus, bridge (drums2 is the busier layer that comes in with intensity).
// fx.level evens out how loud the styles come out (a sparse reggae or lofi tune is quieter than rock).
// A pattern can be one bar or several (it goes round bar by bar). voices: which instrument plays each part
// with set: 'style'; fx and mix: the room, the echo and where each part sits (music()'s fx and mix).
export const STYLES = {
  pop: { bar: 8, beat: 2, tempo: [104, 128], chords: 'add', form: 'song', density: .55,
    comp: { intro: 'x - - - - - - -', verse: 'x - - - - - x -', chorus: 'x - - x - - x -', bridge: 'x - - - - - - -' },
    bass: { intro: 'R - - - - - - -', verse: 'R . R . R . F .', chorus: 'R R R R R R F O', bridge: 'R - - - F - - -' },
    arp: '0 1 2 4 2 1 0 1',
    drums: { intro: '. . h . . . h .', verse: 'k . h . s . h k', chorus: 'k h h h s h k h', bridge: 'k . . . . . . .' },
    drums2: { verse: '. h . h . h . h', chorus: '. . . . . . . o', bridge: '. . h . . . h .' },
    voices: { lead: 'pluck', bass: 'bassguitar', pad: 'warm', arp: 'pulse', drums: 'kit' }, fx: { level: 1.35, space: 1, echo: 1, steps: 3 } },
  rock: { bar: 8, beat: 2, tempo: [116, 150], chords: 'power', form: 'song', density: .55,
    comp: { intro: 'x - - - - - - -', verse: 'x x x x x x x x', chorus: 'x - x - x - x x', bridge: 'x - - - x - - -' },
    bass: { intro: 'R - - - - - - -', verse: 'R R R R R R R R', chorus: 'R R R R R R O F', bridge: 'R - - - R - - -' },
    arp: '0 4 2 4 0 4 2 4',
    drums: { intro: 'k . . . k . . .', verse: 'k h s h k k s h', chorus: 'k o s o k k s o', bridge: 'k . . . s . . .' },
    drums2: { verse: '. . . . . . . h', chorus: 'h h h h h h h h', bridge: 'h h h h h h h h' },
    voices: { lead: 'guitar', bass: 'bassguitar', pad: 'chug', arp: 'pick', drums: 'rock' }, fx: { level: 1.1, space: .6, echo: .6, steps: 3 } },
  funk: { bar: 16, beat: 4, tempo: [94, 112], swing: .08, chords: 'ninth', form: 'song', density: .6,
    comp: { intro: '. . x . . . . . . . x . . . . .', verse: '. . x . . x . . . x . . x . . .', chorus: 'x . . x . . x . . x . x . . x .', bridge: 'x - - - - - - - x - - - - - - -' },
    bass: { intro: 'R - - - . . . . R - - - . . . .', verse: 'R . . R . . O . R . F . . R O .', chorus: 'R . R O . R . F R . . R O . S A', bridge: 'R - - - . . . . F - - - . . . .' },
    arp: '0 . 2 . 3 . 2 . 4 . 2 . 3 . 1 .',
    drums: { intro: '. . h . . . h . . . h . . . h .', verse: 'k . h . s . h k . k h . s . h g', chorus: 'k . h k s . h g . k h . s . h k', bridge: 'k . . . . . . . k . . . . . . .' },
    drums2: { verse: 'h h h h h h h h h h h h h h h h', chorus: 'h h o h h h o h h h o h h h o h', bridge: '. . h . . . h . . . h . . . h .' },
    voices: { lead: 'brass', bass: 'bassguitar', pad: 'clav', arp: 'epiano', drums: 'kit' }, fx: { level: 1.3, space: .7, echo: .5, steps: 3 } },
  disco: { bar: 8, beat: 2, tempo: [112, 124], chords: 'seventh', form: 'song', density: .55,
    comp: { intro: 'x - - - - - - -', verse: 'x - - - - - - -', chorus: 'x - - x - - x -', bridge: 'x - - - - - - -' },
    bass: { intro: 'R - - - - - - -', verse: 'R O R O R O R O', chorus: 'R O R O F O R O', bridge: 'R - O - R - O -' },
    arp: '0 2 4 2 1 2 4 2',
    drums: { intro: 'k . k . k . k .', verse: 'k o ks o k o ks o', chorus: 'k o kp o k o kp o', bridge: 'k . k . k . k .' },
    drums2: { verse: 'h h h h h h h h', chorus: 'h h h h h h h h', bridge: '. o . o . o . o' },
    voices: { lead: 'pluck', bass: 'bassguitar', pad: 'strings', arp: 'pick', drums: 'kit' }, fx: { level: 1.2, space: 1, echo: .8, steps: 3 } },
  jazz: { bar: 8, beat: 2, tempo: [112, 168], swing: .3, chords: 'seventh', form: 'aaba', density: .5, chromatic: true,
    comp: { intro: 'x - - - - - - -', verse: 'x - - x - - - -', chorus: '. . x - . . x -', bridge: 'x - - - - x - -' },
    bass: { intro: 'R - - - F - - -', verse: 'W - W - W - A -', chorus: 'W - W - W - A -', bridge: 'R - - - F - A -' },
    arp: '0 1 2 3 4 3 2 1',
    drums: { intro: 'r . r r r . r r', verse: 'r . rh r r . rh r', chorus: 'r . rh r r . rh r', bridge: 'r . rh . r . rh .' },
    drums2: { verse: '. . . . . . . g', chorus: 'k . . g . . . s', bridge: '. . . . . . . .' },
    voices: { lead: 'vibes', bass: 'upright', pad: 'epiano', arp: 'vibes', drums: 'brush' }, fx: { level: 1.4, space: 1.1, echo: .3, steps: 3 } },
  bossa: { bar: 8, beat: 2, tempo: [118, 140], chords: 'ninth', form: 'aaba', density: .45,
    comp: { intro: 'x . . x . . x . . . x . . x . .', verse: 'x . . x . . x . . . x . . x . .', chorus: 'x . x . . x . x . x . . x . x .', bridge: 'x - - - - - - -' },
    bass: { intro: 'R - - F R - - F', verse: 'R - - F R - - F', chorus: 'R - - F O - - F', bridge: 'R - - - F - - -' },
    arp: '0 2 1 3 2 4 3 2',
    drums: { intro: '. h h h . h h h', verse: 'k h h k k h h k', chorus: 'k h h k k h h k', bridge: '. h h h . h h h' },
    drums2: { verse: 'b . . b . . b . . . b . b . . .', chorus: 'b . . b . . b . . . b . b . . .', bridge: '. . . . . . . .' },
    voices: { lead: 'flute', bass: 'upright', pad: 'nylon', arp: 'nylon', drums: 'hand' }, fx: { level: 1.25, space: .9, echo: .4, steps: 3 } },
  reggae: { bar: 16, beat: 4, tempo: [72, 86], chords: 'triad', form: 'song', density: .45,
    comp: { intro: '. . . . x . . . . . . . x . . .', verse: '. . . . x . . . . . . . x . . .', chorus: '. . x . . . x . . . x . . . x .', bridge: '. . . . x . . . . . . . x . . .' },
    bass: { intro: '. . . . . . . . R - . . . . . .', verse: '. . R - . . F . R - . . T . O .', chorus: 'R - . . F - . . R - . T F - . A', bridge: 'R - - - . . . . . . . . . . . .' },
    arp: '. . . . 4 . . . . . . . 2 . . .',
    drums: { intro: '. . h . . . h . . . h . . . h .', verse: '. . h . . . h . kb . h . . . h .', chorus: '. . h . . . h . kb . h . . . h b', bridge: '. . . . . . . . kb . . . . . . .' },
    drums2: { verse: 'h . h . h . h . h . h . h . h .', chorus: 'h h h h h h h h h h h h h h h h', bridge: '. . h . . . h . . . h . . . h .' },
    voices: { lead: 'reed', bass: 'sub', pad: 'organ', arp: 'pick', drums: 'kit' }, fx: { level: 1.7, space: .8, echo: 1.6, steps: 6, feedback: .45 } },
  waltz: { bar: 6, beat: 2, tempo: [96, 140], chords: 'triad', form: 'aaba', density: .45,
    comp: { intro: '. . x - x -', verse: '. . x - x -', chorus: '. . x - x -', bridge: 'x - - - - -' },
    bass: { intro: 'R - . . . .', verse: 'R - . . . .', chorus: 'R - . . F -', bridge: 'R - - - - -' },
    arp: '0 1 2 4 2 1',
    drums: { intro: '. . . . . .', verse: 'k . . . . .', chorus: 'k . h . h .', bridge: '. . . . . .' },
    drums2: { verse: '. . h . h .', chorus: '. . h . h .', bridge: 'k . . . . .' },
    voices: { lead: 'reed', bass: 'cello', pad: 'strings', arp: 'harp', drums: 'concert' }, fx: { level: 1.45, space: 1.1, echo: .3, steps: 2 } },
  electro: { bar: 16, beat: 4, tempo: [118, 128], chords: 'sus', form: 'build', density: .5, pump: .55,
    comp: { intro: 'x - - - - - - - - - - - - - - -', verse: 'x - - - - - - - x - - - - - - -', chorus: 'x - - - - - - - x - - - - - - -', bridge: 'x - - - - - - - - - - - - - - -' },
    bass: { intro: '. . . . . . . . . . . . . . . .', verse: '. . R . . . R . . . R . . . R .', chorus: 'R . R . R . R . R . R . R . O .', bridge: '. . . . . . . . . . . . . . . .' },
    arp: '0 1 2 4 2 1 4 2 0 1 2 4 5 4 2 1',
    drums: { intro: '. . h . . . h . . . h . . . h .', verse: 'k . o . k . o . k . o . k . o .', chorus: 'k . o . kp . o . k . o . kp . o .', bridge: '. . . . . . . . . . . . . . . .' },
    drums2: { verse: 'h h . h h h . h h h . h h h . h', chorus: 'h h h h h h h h h h h h h h h h', bridge: 'p . . . p . . . p . p . p p p p' },
    voices: { lead: 'supersaw', bass: 'sub', pad: 'warm', arp: 'acid', drums: 'electro' }, fx: { level: 1.1, space: 1, echo: .9, steps: 3 } },
  lofi: { bar: 8, beat: 2, tempo: [70, 88], swing: .22, chords: 'ninth', form: 'song', density: .4, tone: 3600,
    comp: { intro: 'x - - - - - - -', verse: 'x - - - - - x -', chorus: 'x - - x - - - -', bridge: 'x - - - - - - -' },
    bass: { intro: '. . . . . . . .', verse: 'R - - . . F R -', chorus: 'R - - F . . O -', bridge: 'R - - - - - - -' },
    arp: '0 . 2 . 4 . 3 .',
    drums: { intro: '. . h . . . h .', verse: 'k . h k s . h . . . k . s . h k', chorus: 'k . h k s . h . . . k . s . h k', bridge: 'k . . . s . . .' },
    drums2: { verse: 'h h h h h h h h', chorus: 'h h h h h h h h', bridge: '. h . h . h . h' },
    voices: { lead: 'vibes', bass: 'upright', pad: 'epiano', arp: 'kalimba', drums: 'lofi' }, fx: { level: 1.5, space: .8, echo: .7, steps: 3 } },
  arcade: { bar: 8, beat: 2, tempo: [130, 160], chords: 'triad', form: 'song', density: .65,
    comp: { intro: 'x . x . x . x .', verse: 'x . x . x . x .', chorus: 'x . x x . x x .', bridge: 'x - - - x - - -' },
    bass: { intro: 'R . O . R . O .', verse: 'R . O . R . O .', chorus: 'R O R O F O R O', bridge: 'R - - - F - - -' },
    arp: '0 1 2 4 0 1 2 4',
    drums: { intro: 'k . . . k . . .', verse: 'k . h . s . h .', chorus: 'k h s h k h s h', bridge: 'k . . . s . . .' },
    drums2: { verse: '. h . h . h . h', chorus: 'h h h h h h h h', bridge: 'h h h h h h h h' },
    voices: { lead: 'square', bass: 'sub', pad: 'pulse', arp: 'pulse', drums: '808' }, fx: { level: 1.15, space: .5, echo: .6, steps: 3 } },
  cinematic: { bar: 8, beat: 2, tempo: [84, 120], chords: 'triad', form: 'song', density: .45,
    comp: { intro: 'x - - - - - - -', verse: 'x - - - - - - -', chorus: 'x - - - x - - -', bridge: 'x - - - - - - -' },
    bass: { intro: 'R - - - - - - -', verse: 'R - - - R - - -', chorus: 'R - - - R - F -', bridge: 'R - - - - - - -' },
    arp: '0 0 2 0 4 0 2 0',
    drums: { intro: '. . . . . . . .', verse: 'k . . . . . . .', chorus: 'kc . . k k . s .', bridge: '. . . . . . . .' },
    drums2: { verse: '. . . . k . k k', chorus: 't . t t k . t t', bridge: 'k . k . k . k k' },
    voices: { lead: 'horn', bass: 'cello', pad: 'strings', arp: 'pizz', drums: 'concert' }, fx: { level: 1.2, space: 1.3, echo: .2, steps: 3 } },
  ambient: { bar: 8, beat: 2, tempo: [64, 84], chords: 'ninth', form: 'song', density: .25,
    comp: { intro: 'x - - - - - - - - - - - - - - -', verse: 'x - - - - - - -', chorus: 'x - - - - - - -', bridge: 'x - - - - - - - - - - - - - - -' },
    bass: { intro: 'R - - - - - - -', verse: 'R - - - - - - -', chorus: 'R - - - F - - -', bridge: 'R - - - - - - -' },
    arp: '0 . . 2 . . 4 . . 3 . . 6 . . .',
    drums: { intro: '. . . . . . . .', verse: '. . . . . . . .', chorus: 'k . . . . . . .', bridge: '. . . . . . . .' },
    drums2: { verse: '. . . . . . h .', chorus: '. . h . . . h .', bridge: '. . . . . . . .' },
    voices: { lead: 'bell', bass: 'sub', pad: 'glass', arp: 'kalimba', drums: 'concert' }, fx: { level: 1.15, space: 1.6, echo: 1.2, steps: 4, feedback: .45 } },
  jig: { bar: 6, beat: 3, tempo: [100, 118], chords: 'triad', form: 'song', density: .75,
    comp: { intro: 'x . . x . .', verse: '. . x . . x', chorus: 'x . x x . x', bridge: 'x - - - - -' },
    bass: { intro: 'R . . F . .', verse: 'R . . F . .', chorus: 'R . . O . .', bridge: 'R - - - - -' },
    arp: '0 1 2 4 2 1',
    drums: { intro: 'k . . k . .', verse: 'k . h k . h', chorus: 'k . h k . s', bridge: 'k . . . . .' },
    drums2: { verse: 'h h h h h h', chorus: 'h h h h h h', bridge: '. . . . . .' },
    voices: { lead: 'whistle', bass: 'upright', pad: 'reed', arp: 'pick', drums: 'hand' }, fx: { level: 1.1, space: .9, echo: .3, steps: 3 } },
  march: { bar: 8, beat: 2, tempo: [104, 124], chords: 'triad', form: 'song', density: .55,
    comp: { intro: '. x . x . x . x', verse: '. x . x . x . x', chorus: 'x - . x x - . x', bridge: 'x - - - x - - -' },
    bass: { intro: 'R . F . R . F .', verse: 'R . F . R . F .', chorus: 'R . F . R . O .', bridge: 'R - - - F - - -' },
    arp: '0 2 4 2 0 2 4 2',
    drums: { intro: 's . . . s . . .', verse: 'k . s . k k s .', chorus: 'kc . s . k s s s', bridge: 'k . . . k . . .' },
    drums2: { verse: '. . . . . . s s', chorus: 's s s s s s s s', bridge: 's s s s s s s s' },
    voices: { lead: 'flute', bass: 'tuba', pad: 'brass', arp: 'pick', drums: 'concert' }, fx: { level: 1.2, space: 1, echo: .2, steps: 3 } },
  shuffle: { bar: 8, beat: 2, tempo: [100, 132], swing: .3, chords: 'seventh', form: 'song', density: .55,
    comp: { intro: 'x - . x x - . x', verse: 'x - . x x - . x', chorus: 'x . x . x . x .', bridge: 'x - - - - - - -' },
    bass: { intro: 'R - T - F - X -', verse: 'R T F X S X F T', chorus: 'R T F X S X F T', bridge: 'R - - - F - - -' },
    arp: '0 1 2 3 4 3 2 1',
    drums: { intro: 'h h h h h h h h', verse: 'k h s h k h s h', chorus: 'k h s h kh k s h', bridge: 'k . . . s . . .' },
    drums2: { verse: '. . . . . . . g', chorus: '. o . o . o . o', bridge: 'h h h h h h h h' },
    voices: { lead: 'organ', bass: 'bassguitar', pad: 'epiano', arp: 'pick', drums: 'kit' }, fx: { level: 1.2, space: .8, echo: .4, steps: 3 } },
};

// Where each part sits and how much of the room and the echo it takes (music()'s mix): the chord voices spread
// across, the bass and kick in the middle and dry.
const MIX = {
  lead: { pan: 0, space: .22, echo: .22 }, lead2: { pan: .32, space: .3, echo: .12 },
  bass: { pan: 0, space: .03 }, pad: { pan: -.38, space: .4 }, pad2: { pan: 0, space: .4 }, pad3: { pan: .38, space: .4 },
  arp: { pan: .28, space: .3, echo: .28 }, drums: { pan: 0, space: .1 }, drums2: { pan: -.22, space: .14 },
};
// How strong each step of a bar is (music()'s accent): the downbeat most, then the other beats, the offbeats least.
const ACCENT = {
  8: [1, .72, .86, .72, .94, .72, .86, .76],
  16: [1, .58, .72, .6, .88, .58, .72, .6, .95, .58, .72, .6, .88, .58, .72, .64],
  '6x2': [1, .7, .84, .7, .84, .7],   // 3/4: three beats of two
  '6x3': [1, .66, .78, .92, .66, .78],   // 6/8: two beats of three
};
// Section plans: [kind, bars]. The song goes round again from the first section after the intro.
// (the intro is two bars: a round can be short, and the tune should be under way soon)
const FORMS = {
  song: [['intro', 2], ['verse', 8], ['chorus', 8], ['verse', 8], ['chorus', 8], ['bridge', 8], ['last', 8]],
  aaba: [['intro', 2], ['verse', 8], ['verse', 8], ['bridge', 8], ['chorus', 8], ['verse', 8], ['last', 8]],
  build: [['intro', 2], ['verse', 8], ['chorus', 8], ['bridge', 4], ['last', 8], ['verse', 8], ['chorus', 8]],
};
const RHYTHMS = [   // a bar of eighths: n note, '-' hold, '.' rest
  'n - n . n n n -', 'n . n . n - - .', 'n n n - n . n .', 'n - - - n - n -', 'n . . n . . n .',
  'n - n n n - . .', 'n n . n n . n -', '. n n n n - - -', 'n - - n - - n -', 'n n n n n - - -',
  '. . n n n - n -', 'n - . n n - n .', 'n n n . n n n -', 'n - n - n n n .',
];
const LONG = ['n - - - n - - -', 'n - - - - - n -', 'n - - n - - n -', 'n - n - n - - -', 'n - - - n - n -'];
const RHYTHMS6 = ['n - n n n -', 'n - - n - -', 'n n n n - -', 'n - n - n -', 'n . n n . n', 'n n n n n n', 'n - - n n n'];
const LONG6 = ['n - - - - -', 'n - - n - -', 'n - - - n -'];
const CADENCE = { 8: ['n - - - - - . .', 'n - n - n - - -', 'n n n - - - . .'], 6: ['n - - - - -', 'n - n - - -', 'n n n - - -'] };
const FILLS = {
  8: ['. . . . s . s s', '. . . . s s t t', '. . . . t t t t', '. . . . s s s s', '. . . . k s t s'],
  16: ['. . . . . . . . s . s s s . s s', '. . . . . . . . s s s s t t t t', '. . . . . . . . t . t . t t t t'],
  6: ['. . . s s s', '. . . t t t', '. . . s t t'],
};
const TONICS = ['C', 'D', 'E', 'F', 'G', 'A', 'Bb', 'Eb'];

const name = m => Midi.midiToNoteName(m, { sharps: true });
const toks = p => p.split(' ');

/**
 * compose({ mood, style, seed, tempo, key, bars }): a new song. mood: one of MOODS (happy, calm, tense,
 * spooky, heroic, sad, silly, chase, puzzle, dreamy, groovy, epic, mystery). style: one of STYLES (pop, rock,
 * funk, disco, jazz, bossa, reggae, waltz, electro, lofi, arcade, cinematic, ambient, jig, march, shuffle);
 * left out, the seed picks one that suits the mood. seed: any string or number (the game's id is a good one).
 * tempo (beats a minute) and key override the choice. bars: 4 or 8 writes a short loop instead of a song.
 */
export function compose({ mood = 'happy', style = null, seed = 1, tempo = null, key = null, bars = null } = {}) {
  const M = MOODS[mood] || MOODS.happy, r = rng(typeof seed === 'number' ? seed : String(seed) + '|' + mood);
  const tonic = key || r.pick(TONICS), mode = r.pick(M.modes);
  // (the seed picks the style after the key and mode, as it always has, so a mood's tunes keep their keys)
  const sname = STYLES[style] ? style : r.pick(M.styles), St = STYLES[sname];
  const steps = Scale.get(`${tonic} ${mode}`).intervals.map(Interval.semitones);   // 7 semitone offsets
  const root = Midi.toMidi(tonic + '3');
  // scale degree (0-based, any octave) -> MIDI note
  const deg = (d, base = root) => base + steps[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);
  const B = St.bar, beatSteps = St.beat, bpm = tempo || Math.round(Math.max(St.tempo[0], Math.min(St.tempo[1], r.int(M.tempo[0], M.tempo[1]))));
  const loop = bars === 4 || bars === 8;

  // ---- the plan: sections, each with its chords (a degree a bar)
  const pick4 = list => r.pick(list).map(d => d - 1);
  const verseP = pick4(M.prog), chorusP = pick4(M.chorus), bridgeP = pick4(M.bridge);
  const plan = loop ? (bars === 4 ? [['verse', 4]] : [['verse', 4], ['chorus', 4]]) : FORMS[St.form] || FORMS.song;
  const lift = !loop && M.lift && r.chance(.6) ? 2 : 0;   // the last chorus a whole tone up
  const sections = []; let at = 0;
  for (const [kind, n] of plan) {
    const P = kind === 'chorus' || kind === 'last' ? chorusP : kind === 'bridge' ? bridgeP : verseP, ch = [];
    for (let b = 0; b < n; b++) ch.push(kind === 'intro' ? (n === 4 ? [0, 0, P[2] ?? 0, P[3] ?? 4][b] : [0, 4][b % 2]) : P[b % 4]);
    // phrase ends: a verse leads on (to the chord a fifth up), a chorus comes home
    if (kind === 'verse' && n >= 8 && !loop) { ch[n - 1] = 4; }
    if ((kind === 'chorus' || kind === 'last') && n >= 4) { ch[n - 1] = 0; if (n >= 8 && ch[n - 2] === 0) ch[n - 2] = 4; }
    sections.push({ kind, bar: at, bars: n, chords: ch, shift: kind === 'last' ? lift : 0 });
    at += n;
  }
  if (loop) { const s = sections[sections.length - 1]; s.chords[s.bars - 1] = 0; }   // a loop comes home at its end
  const total = at, chordsAll = sections.flatMap(s => s.chords);

  // ---- chords: three voices led smoothly from chord to chord
  const ext = St.chords;
  function tones(c, b) {
    if (ext === 'seventh') return [c + 2, c + 4, c + 6];
    if (ext === 'ninth') return r2(b) < .5 ? [c + 2, c + 6, c + 8] : [c + 2, c + 4, c + 6];
    if (ext === 'sus') return r2(b) < .4 ? [c, c + 3, c + 4] : [c, c + 2, c + 4];
    if (ext === 'add') return r2(b) < .3 ? [c + 1, c + 2, c + 4] : [c, c + 2, c + 4];
    return [c, c + 2, c + 4];
  }
  const cr = rng(String(seed) + '|chords|' + sname), coin = []; const r2 = b => (coin[b] ??= cr());
  let prevV = null;
  function voicing(c, b) {
    if (ext === 'power') { let R = deg(c, root); if (R > 52) R -= 12; return [R, R + 7, R + 12]; }
    const pcs = tones(c, b).map(d => deg(d, root) % 12), opts = pcs.map(pc => { const o = []; for (let m = 52; m <= 77; m++) if (m % 12 === pc) o.push(m); return o; });
    let best = null, bc = Infinity;
    for (const a of opts[0]) for (const x of opts[1]) for (const y of opts[2]) {
      const v = [a, x, y].sort((p, q) => p - q); if (v[2] - v[0] > 14 || v[0] === v[1] || v[1] === v[2]) continue;
      const cost = prevV ? v.reduce((s, n, i) => s + Math.abs(n - prevV[i]), 0) : Math.abs(v[1] - 64) * 2;
      if (cost < bc) { bc = cost; best = v; }
    }
    return prevV = best || [deg(c, root + 12), deg(c + 2, root + 12), deg(c + 4, root + 12)];
  }
  const voices = chordsAll.map((c, b) => voicing(c, b));

  // ---- the parts, bar by bar
  const out = { lead: [], lead2: [], bass: [], pad: [], pad2: [], pad3: [], arp: [], drums: [], drums2: [] };
  const barOf = (pat, i) => { const t = toks(pat), n = Math.max(1, Math.floor(t.length / B)); const k = i % n; return t.slice(k * B, k * B + B); };
  const patFor = (table, kind) => table[kind === 'last' ? 'chorus' : kind] ?? table.verse ?? table.chorus;
  const fills = FILLS[B] || FILLS[8];
  const rest = () => Array(B).fill('.');
  const melody = writeMelody();
  for (const s of sections) for (let i = 0; i < s.bars; i++) {
    const b = s.bar + i, c = s.chords[i], next = chordsAll[(b + 1) % total], v = voices[b], sh = s.shift;
    const n = m => name(m + sh);
    // the chord voices
    let comp = barOf(patFor(St.comp, s.kind), i);
    if (comp[0] === '-' && (b === s.bar || chordsAll[b - 1] !== c)) comp[0] = 'x';
    out.pad.push(...comp.map(t => t === 'x' ? n(v[0]) : t)); out.pad2.push(...comp.map(t => t === 'x' ? n(v[1]) : t)); out.pad3.push(...comp.map(t => t === 'x' ? n(v[2]) : t));
    // the bass: an octave or two down
    let R = deg(c, root - 12); while (R > 50) R -= 12; while (R < 33) R += 12;
    const third = R + ((deg(c + 2) - deg(c)) % 12 + 12) % 12, fifth = R + ((deg(c + 4) - deg(c)) % 12 + 12) % 12, sixth = R + ((deg(c + 5) - deg(c)) % 12 + 12) % 12, sev = R + ((deg(c + 6) - deg(c)) % 12 + 12) % 12;
    let NR = deg(next, root - 12); while (NR > 50) NR -= 12; while (NR < 33) NR += 12;
    const approach = St.chromatic ? NR + (r.chance(.5) ? -1 : 1) : NR + deg(next - 1) - deg(next);
    let w = 0, lastW = R;
    const bassBar = (s.kind === 'intro' && i < s.bars / 2 ? barOf(patFor(St.bass, 'intro'), i).map(() => '.') : barOf(patFor(St.bass, s.kind), i)).map(t => {
      if (t === 'R') return n(R); if (t === 'F') return n(fifth); if (t === 'O') return n(R + 12); if (t === 'T') return n(third);
      if (t === 'X') return n(sixth); if (t === 'S') return n(sev); if (t === 'A') return n(Math.max(31, approach));
      if (t === 'W') { const opts = w === 0 ? [R] : [third, fifth, sixth, R + 12, sev].filter(x => x !== lastW); w++; lastW = opts[Math.floor(r() * opts.length)]; return n(lastW); }
      return t;
    });
    if (s.kind === 'intro' && s.bars === 2 && i === 0) bassBar.fill('.');
    out.bass.push(...bassBar);
    // the arpeggio: the chord's own tones over an octave and a half
    const at4 = [deg(c, root + 12), deg(c + 2, root + 12), deg(c + 4, root + 12), deg(c + (ext === 'seventh' || ext === 'ninth' ? 6 : 7), root + 12)];
    const ap = barOf(St.arp, i).map(t => /^\d$/.test(t) ? n(at4[+t % 4] + 12 * Math.floor(+t / 4)) : t);
    out.arp.push(...(s.kind === 'intro' && i < s.bars - 2 ? rest() : ap));
    // the drums: the section's groove, a fill in its last bar, a crash where the next one starts
    const lastBar = i === s.bars - 1, firstBar = i === 0;
    let d1 = barOf(patFor(St.drums, s.kind), i).slice(), d2 = barOf(patFor(St.drums2 || {}, s.kind) || rest().join(' '), i).slice();
    if (lastBar && s.kind !== 'intro' && (s.bars >= 4 || loop)) { const f = toks(r.pick(fills)); d1 = d1.map((t, k) => f[k] !== '.' ? f[k] : k < B / 2 ? t : t.replace(/[hor]/g, '') || '.'); }
    else if (lastBar && s.kind === 'intro') { const f = toks(fills[0]); d1 = d1.map((t, k) => f[k] !== '.' ? f[k] : t); }
    if (firstBar && s.kind !== 'intro' && s.kind !== 'bridge') d1[0] = (d1[0] === '.' ? '' : d1[0].replace('c', '')) + 'c';
    if (s.kind === 'chorus' && lastBar && !loop) d2 = d2.map((t, k) => k >= B / 2 ? fills[0].split(' ')[k] : t);
    out.drums.push(...d1); out.drums2.push(...d2);
  }
  for (const s of sections) for (let i = 0; i < s.bars; i++) {
    const b = s.bar + i;
    out.lead.push(...melody.lead[b].map(x => typeof x === 'number' ? name(x + s.shift) : x));
    out.lead2.push(...melody.lead2[b].map(x => typeof x === 'number' ? name(x + s.shift) : x));
  }

  // ---- the melody: for each section a two-bar idea, said again to fit the next chords, answered, then home
  function writeMelody() {
    const lead = [], lead2 = [], lo = 7, hi = 7 + 11;   // degrees across about an octave and a half above middle
    const R8 = B === 6 ? RHYTHMS6 : RHYTHMS, L8 = B === 6 ? LONG6 : LONG, CAD = CADENCE[B === 6 ? 6 : 8];
    // a sixteenth-note style takes an eighth-note rhythm stretched out, a note now and then pushed ahead
    const fit = rh => {
      if (B !== 16) return toks(rh);
      const o = []; for (const t of toks(rh)) o.push(t, t === 'n' ? '-' : t);
      for (let k = 2; k < o.length; k += 4) if (o[k] === 'n' && o[k - 1] !== 'n' && r.chance(.3)) { o[k - 1] = 'n'; o[k] = '-'; }
      return o;
    };
    let pos = 7 + r.int(0, 4), dir = 0;
    const chordTone = (d, c) => [0, 2, 4].some(k => ((d - c - k) % 7 + 7) % 7 === 0);
    const busy = Math.min(.9, (M.busy + St.density) / 2);
    function bar(rhythm, c, { home = false, top = hi, bottom = lo } = {}) {
      const out = [], lastN = rhythm.lastIndexOf('n');
      rhythm.forEach((t, i) => {
        if (t !== 'n') { out.push(t); return; }
        const strong = i % beatSteps === 0;
        let step;
        if (Math.abs(dir) >= 3) step = -Math.sign(dir) * r.pick([1, 1, 2]);   // after a leap, a step back the other way
        else step = r.pick(busy > .5 ? [-2, -1, -1, 0, 1, 1, 2, 3, -3] : [-2, -1, -1, 0, 1, 1, 2, -3, 4]);
        let next = pos + step;
        if (strong) for (let k = 0; k < 4 && !chordTone(next, c); k++) next += next > pos ? -1 : 1;
        if (home && i === lastN) next = Math.round(pos / 7) * 7;   // home on the key note
        next = Math.max(bottom, Math.min(top, next)); dir = next - pos; pos = next;
        out.push(pos);
      });
      return out;
    }
    const moved = (b, shift, top, bottom) => b.map(x => typeof x === 'number' ? Math.max(bottom, Math.min(top, x + (Math.abs(shift) <= 3 ? shift : shift - Math.sign(shift) * 7))) : x);
    const ideas = {};   // each kind of section keeps its own idea, so the second verse and the last chorus are known again
    for (const s of sections) {
      const chorus = s.kind === 'chorus' || s.kind === 'last', reg = chorus ? 2 : s.kind === 'bridge' ? -2 : 0;
      const top = hi + reg, bottom = lo + reg, degs = [];
      let idea = ideas[s.kind === 'last' ? 'chorus' : s.kind];
      if (!idea) {
        const pool = chorus ? (r.chance(.5) ? L8 : R8) : s.kind === 'bridge' ? L8 : R8;
        idea = { rh: [fit(r.pick(pool)), fit(r.pick(pool))], degs: null, ans: fit(r.pick(R8)) };
        if (r() > busy) idea.rh[1] = idea.rh[1].map((t, k, a) => t === 'n' && a[k - 1] === 'n' ? '-' : t);   // calmer moods hold notes longer
        ideas[s.kind === 'last' ? 'chorus' : s.kind] = idea;
      }
      for (let i = 0; i < s.bars; i++) {
        const c = s.chords[i], last = i === s.bars - 1, half = i === s.bars / 2 - 1;
        if (s.kind === 'intro') { degs.push(Array(B).fill('.')); continue; }
        if (last) { degs.push(bar(fit(r.pick(CAD)).slice(0, B), c, { home: s.kind !== 'verse' || loop, top, bottom })); continue; }
        if (i < 2) {   // the idea: kept from the section's first time (with its notes), moved to fit if the chords differ
          if (idea.degs && idea.degs[i]) { const sh = c - idea.chords[i]; degs.push(sh ? moved(idea.degs[i], sh, top, bottom) : idea.degs[i].slice()); const tail = degs[i].filter(x => typeof x === 'number'); if (tail.length) pos = tail[tail.length - 1]; continue; }
          degs.push(bar(idea.rh[i], c, { top, bottom })); continue;
        }
        if (i < 4 || (i >= 4 && i < 6 && chorus)) {   // the idea again, moved to fit these chords (a chorus says its hook three times)
          const src = degs[i % 2], shift = c - s.chords[i % 2];
          if (src) { degs.push(moved(src, shift, top, bottom)); const tail = degs[i].filter(x => typeof x === 'number'); if (tail.length) pos = tail[tail.length - 1]; continue; }
        }
        degs.push(bar(half || i === s.bars - 2 ? idea.ans : idea.rh[i % 2], c, { top, bottom }));   // the answer
      }
      if (!idea.degs && s.kind !== 'intro') { idea.degs = degs.slice(0, 2); idea.chords = s.chords.slice(0, 2); }
      // the second line: a long note on each chord (its third) in verses, a third under the tune in choruses
      degs.forEach((bd, i) => {
        const c = s.chords[i], l2 = [];
        if (s.kind === 'intro' || s.kind === 'bridge') { lead.push(bd.map(x => typeof x === 'number' ? deg(x, root + 12) : x)); lead2.push(s.kind === 'bridge' ? bd.map((x, k) => k === 0 ? deg(c + 4, root + 12) : k < B / 2 ? '-' : '.') : Array(B).fill('.')); return; }
        if (chorus) for (const x of bd) l2.push(typeof x === 'number' ? deg(x - 2, root + 12) : x);
        else { const g = deg(c + 2, root + 12); for (let k = 0; k < B; k++) l2.push(k === 0 ? g : k === B / 2 && r.chance(.5) ? deg(c + 4, root + 12) : '-'); }
        lead.push(bd.map(x => typeof x === 'number' ? deg(x, root + 12) : x)); lead2.push(l2);
      });
    }
    return { lead, lead2 };
  }

  const tempoSteps = Math.round(bpm * beatSteps / 2);   // music() counts eighth notes at its tempo: this makes a step one of the style's
  const jingle = d => d.map(x => name(deg(x, root + 12)) + ':2').join(' ');
  const verse1 = sections.find(s => s.kind !== 'intro');
  const fx = { space: 1, echo: 1, steps: 3, feedback: .32, ...St.fx, pump: St.pump || 0, tone: St.tone || 0 };
  const swing = B === 8 ? Math.max(St.swing || 0, M.swing) : St.swing || 0;
  return {
    tempo: tempoSteps, swing,
    layers: { arp: .35, drums2: .6, lead2: .85 },
    accent: ACCENT[B === 6 ? '6x' + beatSteps : B] || ACCENT[8],
    loopFrom: loop ? 0 : verse1.bar * B,
    lead: out.lead.join(' '), bass: out.bass.join(' '), pad: out.pad.join(' '), pad2: out.pad2.join(' '), pad3: out.pad3.join(' '), arp: out.arp.join(' '),
    drums: out.drums.join(' '), drums2: out.drums2.join(' '), lead2: out.lead2.join(' '),
    sound: Object.freeze({ voices: Object.freeze({ ...St.voices }), fx: Object.freeze(fx), mix: Object.freeze(MIX) }),
    info: Object.freeze({
      mood, style: sname, key: tonic, mode, bars: total, bpm, steps: B, beat: beatSteps, lift,
      sections: Object.freeze(sections.map(s => Object.freeze({ kind: s.kind, bar: s.bar, bars: s.bars }))),
      chords: chordsAll.map(c => c + 1),
      win: jingle([7, 9, 11, 14]), lose: jingle([11, 10, 8, 7]).replace(/:2/g, ':3'),
    }),
  };
}
