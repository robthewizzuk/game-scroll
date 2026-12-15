// QA tools: rate games while scrolling, hide the ones you don't like, and see/copy a report.
//
// - Every slide gets a thumbs-down ("Meh") next to the heart. Meh hides that game from your
//   feed on this device and skips to the next one (with Undo).
// - Every finished round is logged (plays, total seconds, best), so the report shows which
//   games people actually stick with.
// - Tap the GAME SCROLL logo to open the QA panel: every game with your rating and play stats,
//   unhide buttons, "Copy report" to paste into chat, "Frame lab" (src/framelab.js) for frame
//   timing, hitch causes and picture checks over the game, and "Phone test tour" (src/tour.js): a bot
//   plays every 3D game on this phone and every native plugin is asked whether it answers, and "HDR check"
//   (src/hdrcheck.js): whether a WebGPU picture brighter than white reaches this screen.
//   The panel and the report it copies hold this player's own numbers only (their ratings, plays and bests, this
//   phone's frame times): never other players' views, skips, stutters or crashes. Those are on the report page
//   (docs/crash-reports.md), and the feed's ranking reads everyone's plays without showing them (src/feedsignals.js).
// - BENCHED games are hidden for everyone (still in the code, waiting for a fix or a delete).
import { progress, entryKey, saveMap, localSection, editTime, rebaseTime } from './kit/progress.js';
import { perf } from './perf.js';
import { STEER } from './kit/steering.js';
import { steerState } from './steer.js';
import { starts, startLine } from './starts.js';
import { hitches, hitchLine } from './hitches.js';

/** Hidden from the feed for everyone. Add an id here to pull a game without deleting its file. */
// ar-lab is the native AR test scene: opened from Settings > AR test, never in the feed.
export const BENCHED = new Set(['ar-lab']);

const K = 'gs_qa';
// Early installs kept exactly r, plays and secs. They can still turn up in a
// cloud copy. A missing rating time means "before any dated rating".
const ratings = localSection(K, {}, rows => Object.values(rows).every(row => saveMap(row)
  && Object.keys(row).length === (Object.hasOwn(row, 't') ? 4 : 3)
  && [-1, 0, 1].includes(row.r) && [row.t === undefined ? 0 : row.t, row.plays, row.secs].every(n => Number.isSafeInteger(n) && n >= 0)),
  foldRatings, () => revision);
const db = ratings.value, edits = new Map();
let revision = 0;
const save = () => ratings.save(db);
const blank = () => ({ r: 0, t: 0, plays: 0, secs: 0 });
for (const [id, x] of Object.entries(db)) if (x.t === undefined) db[id] = { ...blank(), ...x };
const row = id => (db[id] ||= blank());

export const rating = id => entryKey(id) && db[id]?.r || 0;
export const stats = id => entryKey(id) && db[id] || blank();
export function setRating(id, r) {
  if (!entryKey(id) || ![-1, 0, 1].includes(r)) return;
  if (ratings.refresh() === false) return;
  const x = row(id), t = editTime(x.t);
  if (t === null) return;
  x.r = r; x.t = t;
  edits.set(id, ++revision); save(); progress.dirty();
}

/* ---------- sync without a server ----------
   ratingsSnapshot() is a small JSON-able object to put inside the player's cloud save
   (Game Center / Play Games saved games). mergeRatings() folds in a snapshot from another
   device: the newer rating per game wins, play counts take the max. Safe to call repeatedly. */
export const ratingsSnapshot = () => JSON.parse(JSON.stringify(db));
export const mergeRatings = ratings.merge;
function foldRatings(other, mark) {
  if (!other || typeof other !== 'object') return db;
  for (const [id, o] of Object.entries(other)) {
    if (!entryKey(id) || !o || typeof o !== 'object') continue;
    const x = row(id);
    if ((o.t || 0) > x.t || (!x.t && !x.r && o.r)) {
      if (edits.get(id) > mark) x.t = rebaseTime(o.t);
      else { x.r = o.r || 0; x.t = o.t || 0; }
    }
    x.plays = Math.max(x.plays, o.plays || 0); x.secs = Math.max(x.secs, o.secs || 0);
  }
  return db;
}
// (a game the phone and driver steering list hides on this device, src/steer.js: it misbehaves here)
export const isHidden = id => BENCHED.has(id) || rating(id) === -1 || STEER.games.get(id)?.hide === true;
export function logRound(id, ms) {
  if (!entryKey(id) || !Number.isFinite(ms)) return;
  if (ratings.refresh() === false) return;
  const x = row(id);
  x.plays = Math.min(Number.MAX_SAFE_INTEGER, x.plays + 1);
  x.secs = Math.min(Number.MAX_SAFE_INTEGER, Math.round(x.secs + Math.max(0, ms) / 1000));
  save(); progress.dirty();
}

/* ---------- toast with undo ---------- */
let toastEl, toastT;
export function toast(msg, undo) {
  if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'qa-toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
  toastEl.innerHTML = `<span>${msg}</span>${undo ? '<button>Undo</button>' : ''}`;
  if (undo) toastEl.querySelector('button').onclick = () => { undo(); toastEl.classList.remove('on'); };
  toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 3500);
}

/* ---------- smoothness on this phone (its own frame times, kept by src/perf.js) ---------- */
const smooth = c => c && c.f >= 120 ? `${Math.round(1000 * c.f / c.ms)} fps, ${(100 * c.sl / c.f).toFixed(1)}% slow, ${c.h} freezes` : '';
const perfLine = id => { const mine = smooth(perf.local(id)); return mine && `this phone: ${mine}`; };
/** Report lines: what the steering list did on this phone, and the games that stutter most on it. */
function perfReport(games) {
  const mine = games.map(g => [g, perf.local(g.id)]).filter(([, c]) => c && c.f >= 120).sort((a, b) => b[1].sl / b[1].f - a[1].sl / a[1].f).slice(0, 10);
  const i = perf.info();
  return [
    steerLine(),
    `\nSTUTTERS ON THIS PHONE (${i.model}, ${i.os || i.platform}, ${i.form} screen, build ${i.app}):`,
    ...(mine.length ? mine.map(([g, c]) => `${g.id} (${g.title}) · ${smooth(c)}, longest ${Math.round(c.x)} ms`) : ['none measured yet']),
    `\n3D STARTS ON THIS PHONE (Play to the round, newest first: src/starts.js):`,
    ...(starts().length ? starts().slice(-12).reverse().map(startLine) : ['none yet']),
    `\nFEED HITCHES ON THIS PHONE (frames of the feed 100 ms or more late while scrolling, newest first: src/hitches.js):`,
    ...(hitches().length ? hitches().slice(-12).reverse().map(hitchLine) : ['none yet']),
  ];
}

// what the phone and driver steering list did on this phone (src/steer.js; docs/crash-reports.md, Chips and phones to steer)
function steerLine() {
  const st = steerState(), games = Object.entries(st.games).map(([id, k]) => `${id} ${JSON.stringify(k)}`);
  return `\nSTEERING LIST (the ${st.from === 'app' ? 'app\'s own' : 'catalogue\'s'}): ${st.rules.length ? `${st.rules.join(', ')} · ${JSON.stringify(st.knobs)}${games.length ? ' · ' + games.join(', ') : ''}` : 'no rules for this phone'}`;
}

/* ---------- report ---------- */
export function report(games, best) {
  const line = g => { const x = db[g.id] || {}; return `${g.id} (${g.title})${x.plays ? ` · ${x.plays} plays, ${x.secs}s, best ${best(g.id)}` : ''}`; };
  const by = r => games.filter(g => rating(g.id) === r);
  const played = games.filter(g => !rating(g.id) && db[g.id]?.plays);
  return [
    `Game Scroll QA report · ${new Date().toISOString().slice(0, 10)} · ${games.length} games`,
    `\nMEH (${by(-1).length}):`, ...by(-1).map(line),
    `\nLIKED (${by(1).length}):`, ...by(1).map(line),
    `\nPLAYED, NOT RATED (${played.length}):`, ...played.sort((a, b) => db[b.id].secs - db[a.id].secs).map(line),
    `\nNOT PLAYED YET: ${games.filter(g => !db[g.id]?.plays && !rating(g.id)).length}`,
    ...perfReport(games),
  ].join('\n');
}

/* ---------- panel ---------- */
export function openPanel(games, best, onChange) {
  const el = document.createElement('dialog'); el.className = 'qa-panel';
  const rated = games.filter(g => rating(g.id)).length, played = games.filter(g => db[g.id]?.plays).length;
  const rows = [...games].sort((a, b) => rating(a.id) - rating(b.id) || a.title.localeCompare(b.title)).map(g => {
    const x = db[g.id] || {}, r = rating(g.id);
    return `<li data-id="${g.id}"><span class="qa-r">${BENCHED.has(g.id) ? '⏸' : r > 0 ? '♥' : r < 0 ? '👎' : '·'}</span>
      <span class="qa-t">${g.title}<small>${x.plays ? `${x.plays} plays · ${x.secs}s · best ${best(g.id)}` : 'not played'}${perfLine(g.id) ? `<br>${perfLine(g.id)}` : ''}</small></span>
      ${r < 0 ? '<button class="qa-un">Unhide</button>' : ''}</li>`;
  }).join('');
  el.innerHTML = `<div class="qa-head"><b>QA</b><span>${played}/${games.length} played · ${rated} rated</span><button class="qa-x" aria-label="Close">✕</button></div>
    <p class="qa-help">👎 Meh on a game hides it from your feed. Copy the report and paste it into chat to flag games for removal.</p>
    <div class="qa-actions"><button class="qa-copy">Copy report</button><button class="qa-lab">Frame lab</button><button class="qa-lab qa-tour">Phone test tour</button><button class="qa-lab qa-hdr">HDR check</button></div>
    <ul>${rows}</ul>`;
  document.body.appendChild(el);
  el.querySelector('.qa-x').onclick = () => el.close();
  // Frame lab (src/framelab.js): frame timing, hitch causes and picture checks over the game, on or off
  el.querySelector('.qa-lab').onclick = () => { el.close(); dispatchEvent(new Event('gs-framelab')); };
  // Phone test tour (src/tour.js): a bot plays each 3D game here and the native plugins are checked; one report to copy
  el.querySelector('.qa-tour').onclick = () => { el.close(); dispatchEvent(new Event('gs-tour')); };
  el.querySelector('.qa-hdr').onclick = () => { el.close(); dispatchEvent(new Event('gs-hdrcheck')); };
  el.addEventListener('close', () => el.remove());
  el.querySelector('.qa-copy').onclick = async e => {
    const txt = report(games, best);
    try { await navigator.clipboard.writeText(txt); e.target.textContent = 'Copied ✓'; }
    catch { const t = document.createElement('textarea'); t.value = txt; t.rows = 10; e.target.replaceWith(t); t.select(); }
  };
  el.querySelectorAll('.qa-un').forEach(b => b.onclick = () => { const id = b.closest('li').dataset.id; setRating(id, 0); b.closest('li').querySelector('.qa-r').textContent = '·'; b.remove(); onChange?.(); });
  el.showModal();
}

// Ride along in the Game Center / Play Games cloud save so hearts and Meh follow you between devices.
progress.section('ratings', ratings);
