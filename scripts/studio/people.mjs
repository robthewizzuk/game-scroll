// People sheets (studio tool "people"): the same people, poses and cameras every time, so a change to how people look is judged
// on the places nobody happens to render (the seat, the back hem, the pockets, the hand that carries, the hair's ends) as well as
// the face, and two runs can be laid side by side. Draws on the studio's stage (scripts/studio/stage/index.html).
//
//   node scripts/studio.mjs people                      the torture sheet: the cast (8 street people), a row each, 13 cameras (WebGPU)
//   node scripts/studio.mjs people --quick           3 people (a hoodie, a leather jacket over a blouse, a T-shirt): about 4 minutes here
//   node scripts/studio.mjs people street=31,40 cams=seat,hem,carryR      some people, some cameras
//   node scripts/studio.mjs people --flaws           runs the fit checks first and draws each flaw they find, ringed, from its side
//   node scripts/studio.mjs people --webgl           on WebGL (faster here; the games' fallback look)
//   --out <dir> (default scripts/studio/out/people)   --look clean (plain faces: quicker)   --light sun|overcast|lamp|indoor|back
//   --refs <dir>   a row of reference photos over the sheet: <dir>/<cam>.jpg|png for any of the cameras (kept out of the repo)
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stage, OUT } from './lib/stage.mjs';
import { board } from './lib/board.mjs';

export const QUICK = [31, 33, 38];
// each column: a camera, and what the person is doing for it
export const TORTURE = [
  { cam: 'body', label: 'front' }, { cam: 'back', label: 'back' }, { cam: 'profile', label: 'side' },
  { cam: 'seat', label: 'seat' }, { cam: 'hem', label: 'back hem from below' }, { cam: 'hemside', label: 'waist from the side' },
  { cam: 'seat', pose: 'sit', label: 'seat, sitting' }, { cam: 'pocketL', gesture: ['pocket', 'L'], label: 'hand in left pocket' },
  { cam: 'carryR', carry: { R: 'tote' }, label: 'tote in right hand' }, { cam: 'handR', carry: { R: 'cup' }, gesture: ['cup', 'R'], label: 'cup in hand' },
  { cam: 'hairends', label: "hair's ends" }, { cam: 'face', label: 'face' }, { cam: 'bust', light: 'sun', label: 'bust in sun' },
];

/** A plan for the torture sheet: a row for each person, a column for each camera. */
export function torturePlan({ street, cams, look = 'real', light = 'overcast', cell = [240, 320] } = {}) {
  const cols = cams ? TORTURE.filter(c => cams.includes(c.cam) || cams.includes(c.label)) : TORTURE;
  const people = Object.fromEntries(street.map(s => ['s' + s, { street: s, look }]));
  return { cell, wrap: cols.length, light, title: `People: ${street.length} street people x ${cols.length} views (studio people, ${new Date().toISOString().slice(0, 10)})`,
    people, shots: street.flatMap(s => cols.map(c => ({ who: 's' + s, ...c, label: `${s} · ${c.label}` }))) };
}

/** A plan that draws each flaw the fit checks found, ringed, from the side it is on. */
export async function flawPlan({ street, look = 'real', most = 24 } = {}) {
  const { fit, flaws, SCENES } = await import('./fit.mjs'), runs = await fit({ street, log: s => console.log('fit: ' + s) }), shots = [];
  for (const r of runs) for (const [sc, R] of Object.entries(r.scenes)) {
    const S = SCENES[sc], add = (at, what) => {
      const side = Math.abs(at[0]) > .08 ? Math.sign(at[0]) : 0, back = at[2] < -.02 ? -1 : 1;
      shots.push({ who: 's' + r.who.seed, pose: S.pose, gesture: S.gesture, carry: S.carry, mark: at, label: `${r.who.seed} ${sc}: ${what}`,
        cam: { at, from: [side * .8, .15, back], dist: .55 }, frames: S.speed ? undefined : undefined });
    };
    for (const e of R.islands || []) if (sc === 'stand' && e.cm > .5) add(e.at, e.what);
    for (const e of R.pokes) if (e.mm > 3 && e.pts > 30) add(e.at, `${e.what} ${e.mm} mm`);
  }
  // (the worst first, and each place once: a flaw seen standing is seen in every scene)
  const seen = new Set(), uniq = shots.filter(s => { const k = s.who + s.mark.map(v => Math.round(v * 20)).join(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, most);
  const { lines } = flaws(runs); console.log(lines.length ? `fit found ${lines.length} flaws; the first:\n  ` + lines.slice(0, 12).join('\n  ') : 'fit found nothing past its limits');
  return { cell: [300, 300], wrap: 4, light: 'overcast', title: `What the fit checks found (${uniq.length} places, ringed)`, people: Object.fromEntries([...new Set(uniq.map(s => s.who))].map(w => [w, { street: +w.slice(1), look }])), shots: uniq };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), kv = Object.fromEntries(argv.filter(a => a.includes('=') && !a.startsWith('--')).map(a => a.split('='))), opt = k => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : null; };
  const street = kv.street ? kv.street.split(',').map(Number) : argv.includes('--quick') ? QUICK : (await import('./fit.mjs')).CAST;
  const look = opt('look') || 'real', light = opt('light') || 'overcast', out = resolve(opt('out') || join(OUT, 'people')), gpu = !argv.includes('--webgl');
  const plan = argv.includes('--flaws') ? await flawPlan({ street, look }) : torturePlan({ street, cams: kv.cams?.split(','), look, light });
  if (!plan.shots.length) { console.log('nothing to draw'); process.exit(0); }
  const name = opt('name') || (argv.includes('--flaws') ? 'flaws' : 'people');
  const r = await stage(plan, { out, gpu, name });
  for (const l of r.info) console.log(l);
  console.log(`saved ${r.sheet} (${r.backend}, ${(r.ms / 1000).toFixed(0)} s)`);
  // (reference photos over the sheet: any file in the folder named for one of the sheet's columns, by camera or label)
  if (opt('refs')) { const dir = resolve(opt('refs')), cols = plan.shots.slice(0, plan.wrap), files = readdirSync(dir);
    const refs = cols.map(c => files.find(f => [c.cam, c.label.replace(/^\S+ · /, '')].includes(f.replace(/\.\w+$/, '')))).filter(Boolean).map(f => ({ path: join(dir, f), label: 'real: ' + f.replace(/\.\w+$/, '') }));
    if (refs.length) { const b = join(out, name + '-with-refs.png'); await board([refs, [{ path: r.sheet, label: 'ours' }]], b, { width: 2400 }); console.log('with the reference photos:', b); } else console.log('no reference photo in', dir, 'is named for a column (' + cols.map(c => c.cam).join(', ') + ')'); }
  process.exit(0);
}
