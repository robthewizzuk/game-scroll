// Motion clips (studio tool "clip"): a person moving as a game moves them, filmed as an animated GIF and an MP4, so motion (a hem's
// swing, hair settling after a stop, a stiff walk, darting eyes) is judged moving, not from stills. Draws on the studio's stage.
//
//   node scripts/studio.mjs clip                         every preset for street person 31 (WebGPU), GIF + MP4 each
//   node scripts/studio.mjs clip walkaway,stop street=37  some presets, someone else
//   node scripts/studio.mjs clip --list               the presets
//   --webgl   --fps 24   --secs 3 (each clip's length)   --cell 360x480   --look clean   --out <dir> (default scripts/studio/out/clips)
//   Before and after a change: node scripts/studio.mjs compare clip stop street=37   (the same clip on main and here, side by side)
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stage, OUT } from './lib/stage.mjs';

// each preset: the shot (a camera, a pose, what the hands hold) and how the body is moved: speeds and turns from a time (s)
export const CLIPS = {
  walkaway: { what: 'walking away, followed from behind: the back hem, the seat, long hair swinging', cam: { bone: 'hips', up: .1, from: [-.25, .12, -1], dist: 2.6 }, speeds: [[0, 1.3]] },
  walkby: { what: 'walking past, from the side: the stride, arms, a jacket front', cam: { bone: 'hips', up: 0, from: [1, .1, .1], dist: 3.2 }, speeds: [[0, 1.3]] },
  stop: { what: 'walking, then stopping: hems, hood, cords and hair settle', cam: { bone: 'hips', up: .1, from: [.7, .15, .7], dist: 3 }, speeds: [[0, 1.4], [1.1, 0]] },
  turn: { what: 'a walk with a sharp turn: the head leads, the coat swings out', cam: { bone: 'hips', up: .1, from: [.3, .3, 1], dist: 3.4 }, speeds: [[0, 1.3]], turns: [[.8, 2.2], [1.5, 0]] },
  tote: { what: 'carrying a tote: the bag in the hand, by the thigh', cam: 'carryR', carry: { R: 'tote' }, speeds: [[0, 1.2]] },
  pocket: { what: 'standing, a hand into the left pocket and out again', cam: 'pocketL', gestures: [[.4, 'pocket', 'L'], [2.2, null]] },
  sitdown: { what: 'sitting: the seat and the back hem in the sitting pose', cam: { bone: 'hips', up: 0, from: [-.6, .2, -1], dist: 1.6 }, pose: 'sit' },
  alive: { what: 'standing about: breath, fidgets, blinks and glances', cam: 'bust', alive: true },
  eyes: { what: 'the eyes close up: saccades, blinks, the lids following the gaze', cam: 'eyes', alive: true },
};

export function clipPlan({ names, street = 31, look = 'real', fps = 24, secs = 3, cell = [360, 480] }) {
  return { cell, people: { a: { street, look } }, shots: names.map(n => { const c = CLIPS[n]; if (!c) throw new Error(`no clip '${n}' (${Object.keys(CLIPS).join(', ')})`);
    return { who: 'a', label: `${street} · ${n}`, cam: c.cam, pose: c.pose || 'idle', carry: c.carry, frames: { n: Math.round(secs * fps), fps, speeds: c.speeds, turns: c.turns, gestures: c.gestures, alive: c.alive } }; }) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), kv = Object.fromEntries(argv.filter(a => a.includes('=') && !a.startsWith('--')).map(a => a.split('='))), opt = k => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : null; };
  if (argv.includes('--list')) { for (const [k, c] of Object.entries(CLIPS)) console.log(k.padEnd(10), c.what); process.exit(0); }
  const VALUED = new Set(['--fps', '--secs', '--cell', '--look', '--out', '--name']), names = (argv.find((a, i) => !a.startsWith('--') && !a.includes('=') && !VALUED.has(argv[i - 1])) || Object.keys(CLIPS).join(',')).split(',');
  const street = +(kv.street || 31), fps = +(opt('fps') || 24), secs = +(opt('secs') || 3), cell = (opt('cell') || '360x480').split('x').map(Number);
  const r = await stage(clipPlan({ names, street, look: opt('look') || 'real', fps, secs, cell }), { out: resolve(opt('out') || join(OUT, 'clips')), gpu: !argv.includes('--webgl'), name: opt('name') || `street${street}` });
  for (const c of r.clips) console.log(`${c.label}: ${c.gif || c.frames}${c.mp4 ? ' + ' + c.mp4 : ''}`);
  console.log(`(${r.backend}, ${(r.ms / 1000).toFixed(0)} s)`);
  process.exit(0);
}
