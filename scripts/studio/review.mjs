// A fresh-eyes review (studio tool "review"): writes the brief for a reviewer who has not seen the work (a new subagent, another
// thread, or a person), so a sheet or a clip is looked at hard before it reaches Rob. The brief carries the pictures' paths, what
// each column shows, and the list of what Rob has caught before (docs/studio.md, "What Rob has caught"), and asks for every flaw by
// cell, worst first, with no credit for what looks fine. The reviewer should be given the pictures and this brief only: not the
// change, not what it was meant to fix (an agent told the hoped-for result tends to find it).
//
//   node scripts/studio.mjs review scripts/studio/out/people/people.png [more pictures or clips...]   prints the brief (and saves it beside the first)
//   node scripts/studio.mjs review --for game|scene <film> [...]   the brief for a game's or a scene's films
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './lib/page.mjs';
import { TORTURE } from './people.mjs';
import { CLIPS } from './clip.mjs';

export function brief(files, kind = 'people') {
  const doc = readFileSync(join(ROOT, 'docs/studio.md'), 'utf8'), caught = (doc.split('## What Rob has caught')[1] || '').split('\n## ')[0].trim();
  if (kind !== 'people') return `You are reviewing ${kind === 'game' ? 'a film of a mini game played on a phone (a feed of quick games; touch only)' : 'films of a 3D scene drawn by a game engine (everything made in code: no scanned models or photo textures)'}.
You have not seen the work and you are not told what was changed: judge only what you see. Be hard to please.

Look at:
${files.map(f => '- ' + resolve(f)).join('\n')}

${kind === 'game' ? 'Judge it as a player would in the first ten seconds: is it clear what to do, does it respond at once, does it feel good (juice, sound cues shown, speed), is anything unreadable, cut off, flickering, janky or stuck?' : 'Judge it against the real world: light and shadow, materials, scale, popping or swimming detail, flicker, seams, things floating or through each other, aliasing, anything that moves wrongly.'}
Answer with a list, worst first: the file and time, what is wrong in one sentence, and how sure you are. Do not list what looks right.`;
  return `You are reviewing pictures of people drawn by a game engine (everything is made in code: no scanned models, no textures from photos).
The goal is people who pass for real at a glance, in street clothes, close up and moving. You have not seen the work and you are not told
what was changed: judge only what you see. Be hard to please. A real person never shows any of the flaws listed below.

Pictures and clips to look at (open each one; for a clip, look at it frame by frame as well as whole):
${files.map(f => '- ' + resolve(f)).join('\n')}

A people sheet has a row for each person and these columns, left to right: ${TORTURE.map((c, i) => `(${i + 1}) ${c.label}`).join(' ')}.
The clips are: ${Object.entries(CLIPS).map(([k, c]) => `${k} (${c.what})`).join('; ')}.

What has been caught before (look for each of these first, in every cell):
${caught}

Then anything else that would not happen on a real person or real clothes: shapes, seams, gaps, things through other things, hands,
what is held, hair, skin, eyes, light, and in clips: sliding feet, popping, jitter, stiffness, things that should swing and don't.

Answer with a list, worst first. For each: the picture, the row (person) and column (view) or the clip and time, what is wrong in one
sentence, and how sure you are. Do not list what looks right. If a cell is too small or dark to judge, say so.`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), fi = argv.indexOf('--for'), kind = fi >= 0 ? argv[fi + 1] : 'people', files = argv.filter((a, i) => !a.startsWith('--') && i !== fi + 1 || fi < 0 && !a.startsWith('--'));
  if (!files.length) { console.log('usage: node scripts/studio.mjs review <picture or clip> [...]'); process.exit(2); }
  const b = brief(files, kind), at = resolve(files[0]).replace(/\.\w+$/, '') + '-review-brief.md'; writeFileSync(at, b + '\n');
  console.log(b + `\n\n(saved: ${at})`); process.exit(0);
}
