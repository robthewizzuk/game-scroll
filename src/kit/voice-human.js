// How the built-in voice is made more like a person once it is spoken (voice-pitch.js humanize(), in talk-worker.js).
// Phonon's 102 voices are what its speaker encoder heard of each speaker (Gradium's own latents, no recordings to tune
// against), so all take the same settings, measured on Phonon (11-23, UTMOS, a speech-quality model, and words heard
// right by a recogniser over 64 takes of 4 voices, one part changed at a time). Phonon's own tune already moves as far
// as a person's (a pitch range of about 15 semitones, the 7M's 12), so what the 7M needed costs it: the widened pitch
// (1.3) .06, the unsteadiness, the endings (falling, rough, drawn out, a question rising) and the air about .01 each;
// with all of them left out it scores 4.38, a touch over the model alone (4.37: the shimmer on s and sh softened and the
// model's own noises in pauses turned down). So only those stay, with the quiet room under it, the breaths between
// sentences, stressed words and a mood's own fall. The 7M's hum filter (dehum) found nothing in Phonon's sound to take out.
// Each: wide, drift, jitter, fall, shimmer, endJitter, breathy, lengthen, tone, tempo, pause
// (tempo: its pace against the model's: a touch slower, 0.95, scored as well and is easier to follow over a game;
// pause: the share of commas given to it as a pause. Phonon pauses at commas by itself, so none.)
const KEYS = ['wide', 'drift', 'jitter', 'fall', 'shimmer', 'endJitter', 'breathy', 'lengthen', 'tone', 'tempo', 'pause'];
const MIDDLE = [1, 0, 0, 0, 0, 0, 0, 1, 0.002, 0.95, 0];
const of = () => { const o = { rise: 0 }; KEYS.forEach((k, i) => { o[k] = MIDDLE[i]; }); return o; };
// How a mood moves them: measured in CREMA-D, each of its ten clearest actors acting a mood against the same actor's calm
// reading (median over 110 pairs), at the share the moods are acted at (0.6). Anger and joy are clearer (less jitter at
// the ends, less air in the voice); sadness is less steady; fear, joy and sadness fall further at the end.
// Each: [times, plus].
const MOOD = {
  angry: { jitter: [.93, 0], shimmer: [.94, 0], endJitter: [.75, 0], breathy: [.8, 0] },
  happy: { endJitter: [.8, 0], breathy: [.75, 0], fall: [1, 1.1] },
  scared: { jitter: [1.04, 0], endJitter: [.9, 0], breathy: [.7, 0], fall: [1, .5] },
  sad: { jitter: [1.1, 0], shimmer: [1.04, 0], fall: [1, .9] },
};
/** A voice's settings: 'anna', 'anna~sad' (in a mood), 'anna+vera' (a voice between two: halfway between theirs). */
export function humanOf(name) {
  const [base, mood] = String(name || '').split('~'), [a, b] = base.split('+');
  const x = of(a), y = b ? of(b) : x, o = {};
  for (const k in x) o[k] = (x[k] + y[k]) / 2;
  for (const [k, [t, p]] of Object.entries(MOOD[mood] || {})) o[k] = o[k] * t + p;
  return o;
}
/**
 * A mood said (a voice 'anna~sad'): Phonon has no acted reading of its voices to start from (the 7M was given each
 * voice's own recording acted that way), so it is made from the calm one, moved as the same CREMA-D actors move theirs
 * at 0.6: [semitones higher, pitch range x, pace x, dB louder]. The pace goes to the model (pocket-tts.js delta). The
 * actors' pitch is not all taken: measured on Phonon (32 takes each, UTMOS), angry at their 4.8 semitones fell from
 * 4.28 to 3.57, at 2.4 to 4.02, at 1.2 4.17; and a narrower range costs too (angry's .83: 4.28 to 4.18). So at most 1.5
 * semitones and never narrower, the rest of the mood carried by its pace and loudness.
 */
export const MOOD_SAID = { angry: [1.5, 1, 1.156, 4.2], happy: [1.5, 1, 1.162, 2.4], scared: [1.5, 1, 1.108, 2.1], sad: [.15, 1.084, .994, -1.5] };
/** [semitones, range x, pace x, dB] for a voice in a mood, or null. */
export const moodOf = name => MOOD_SAID[String(name || '').split('~')[1]] || null;
