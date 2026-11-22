// Builds the website at game-scroll.com (landing page, maker guide, privacy, support) into dist-site/.
//
//   node scripts/build-site.mjs        (or: npm run site)
//
// site/ holds the hand-written pages. This script copies them, fills in the {{...}} placeholders
// (game count read from src/games, store buttons, year), and copies the app icons and fonts.
// Deployed by .github/workflows/site.yml (a Cloudflare Worker serving static files, workers/site).
//
// Store links: fill these in once the app is live; while empty the buttons say "Coming soon".
const APP_STORE_URL = '';   // e.g. https://apps.apple.com/app/id0000000000
const PLAY_STORE_URL = '';  // e.g. https://play.google.com/store/apps/details?id=com.game_scroll.app
// The web version's feed: the hero's main button, since it plays at once with nothing to install. The address
// on its own goes straight to the feed (workers/hearts, share() in src/index.js).
const PLAY_URL = 'https://play.game-scroll.com/';
//
// With --og <dir> the folder of link-preview pictures, one a game (scripts/og-images.cjs makes them from the
// games), is copied to dist-site/og/, where shared links' pages point (OG_URL in workers/hearts/wrangler.toml).

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGames } from './build-games.mjs';
import { GET_APP, BETA_NOTE } from '../src/web.js';   // the beta builds: the same list the web version's "get the app" box offers

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT, 'site'), OUT = join(ROOT, 'dist-site');

const styleOf = m => !m.retro ? 'casual' : (m.era || 'pocket');
const games = (await buildGames({ withMeta: true }))
  .map(({ meta: m }) => ({ id: m.id, title: m.title, tag: m.tag, hint: m.hint, style: styleOf(m), ...(m.by ? { by: m.by } : {}) }))
  .filter(g => g.title)
  .sort((a, b) => a.title.localeCompare(b.title));

rmSync(OUT, { recursive: true, force: true });
cpSync(SITE, OUT, { recursive: true });
cpSync(join(ROOT, 'public/icons'), join(OUT, 'icons'), { recursive: true });
cpSync(join(ROOT, 'docs/contributing'), join(OUT, 'img/make'), { recursive: true });   // pictures in the maker guide
mkdirSync(join(OUT, 'assets/fonts'), { recursive: true });
const font = (pkg, file, name) => cpSync(join(ROOT, 'node_modules/@fontsource', pkg, 'files', file), join(OUT, 'assets/fonts', name));
for (const w of [400, 500, 700, 800]) font('rubik', `rubik-latin-${w}-normal.woff2`, `rubik-${w}.woff2`);
font('press-start-2p', 'press-start-2p-latin-400-normal.woff2', 'press-start-2p-400.woff2');

const apple = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.5 2-3.7 2.1-3.8-1.2-1.7-3-1.9-3.6-2-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.1 2.5-1.8 3.1-.5 7.6 1.3 10.1.8 1.2 1.8 2.6 3.1 2.5 1.3 0 1.7-.8 3.3-.8 1.5 0 1.9.8 3.3.8 1.4 0 2.2-1.2 3-2.4 1-1.4 1.4-2.7 1.4-2.8-.1 0-2.7-1-2.7-4.1zM14 5.1c.7-.8 1.1-1.9 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4z"/></svg>';
const play = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4.2 2.4c-.3.3-.4.7-.4 1.2v16.8c0 .5.1.9.4 1.2l9.4-9.6-9.4-9.6zm10.6 10.8 2.6 2.6-11 6.3 8.4-8.9zm0-2.4L6.4 1.9l11 6.3-2.6 2.6zm3.9-1.8 3 1.7c.9.5.9 1.4 0 1.9l-3 1.7-2.8-2.7 2.8-2.6z"/></svg>';
const button = (url, icon, store, ghost) => url
  ? `<a class="btn${ghost ? ' ghost' : ''}" href="${url}">${icon}<span class="two"><small>Download on</small>${store}</span></a>`
  : `<span class="btn${ghost ? ' ghost' : ''}" aria-disabled="true">${icon}<span class="two"><small>Coming soon to</small>${store}</span></span>`;
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const tri = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z"/></svg>';
// one card a build: what it is, what the device asks before installing it, the download and the steps
const build = b => `<div class="card build" id="get-${b.id}"><h3>${esc(b.label)}</h3><span class="chip">${esc(b.kind)}</span><p>${esc(b.ask)}</p>` +
  `<div class="go"><a class="btn ghost sm" href="${esc(b.url)}" rel="noopener">${esc(b.go || 'Download')}</a>${b.steps ? `<a href="${esc(b.steps)}" rel="noopener">Install steps</a>` : ''}</div></div>`;
const fill = {
  GAMES: String(games.length),
  YEAR: String(new Date().getFullYear()),
  PLAY_URL,
  // the browser version first: it is the one button that plays today. A store's button is a ghost until that store has the app.
  PLAY_BUTTON: `<a class="btn" href="${PLAY_URL}">${tri}<span class="two"><small>No install</small>Play in your browser</span></a>`,
  STORE_BUTTONS: button(APP_STORE_URL, apple, 'App Store', !APP_STORE_URL) + button(PLAY_STORE_URL, play, 'Google Play', true),
  BUILDS: GET_APP.map(build).join(''),
  BETA_NOTE: esc(BETA_NOTE),
  REEL: [1, 2, 3, 4, 5, 6, 1].map((n, i) => `<img src="/img/feed-${n}.jpg" alt="" width="390" height="844"${i ? ' loading="lazy"' : ''}>`).join(''),
};

(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (f.endsWith('.html')) writeFileSync(p, readFileSync(p, 'utf8').replace(/\{\{(\w+)\}\}/g, (m, k) => fill[k] ?? m));
  }
})(OUT);

// The games' link-preview pictures (made beforehand by scripts/og-images.cjs): dist-site/og/<id>.jpg
const ogAt = process.argv.indexOf('--og'), OG = ogAt >= 0 ? resolve(process.argv[ogAt + 1] || '') : '';
let pics = 0;
if (OG && existsSync(OG)) {
  mkdirSync(join(OUT, 'og'), { recursive: true });
  const ids = new Set(games.map(g => g.id));
  for (const f of readdirSync(OG)) if (f.endsWith('.jpg') && ids.has(f.slice(0, -4))) { cpSync(join(OG, f), join(OUT, 'og', f)); pics++; }
  if (pics < games.length) console.log(`note: ${games.length - pics} games have no link-preview picture (their shared links show the website's own)`);
}

console.log(`site built: ${games.length} games${OG ? `, ${pics} link-preview pictures` : ''} -> dist-site/`);
