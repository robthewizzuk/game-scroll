// play.game-scroll.com/<game id>: the page a shared link opens.
// "Play in your browser" comes first: the apps are not in the stores yet, so most people a link reaches
// don't have one, and the web version plays the game at once. "Open in the Game Scroll app" jumps straight
// to that game where the app is installed (gamescroll://game/<id>). A Next Gen or AR game plays only in the
// apps, so its page leads with the app and says where to get it. The page also has link-preview tags, with
// the game's own picture (made from the game by scripts/og-images.cjs when the website is built), so chats
// show the game's name and what it looks like.
// play.game-scroll.com on its own is not a game link: it goes to the web version (share() in index.js).

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * What the page shows for a catalogue entry. The catalogue keeps a game's title, hint and tag
 * under meta ({ id, file, hash, meta: { title, hint, tag... } }); the page wants them beside the id.
 */
export const shareGame = entry => entry && entry.id ? { ...(entry.meta || {}), id: entry.id } : null;

/**
 * Build the page. game: { id, title, hint, tag } (see shareGame) or null when unknown.
 * webUrl: where to play in a browser (the web version), or '' to leave that button out. Next Gen and AR
 *     games never get it: they play only in the apps.
 * id: a well-formed game id to keep in the links when the catalogue couldn't be read, so the game
 *     can't be named here. The app then works out whether it exists.
 * ogUrl: the folder of the games' link-preview pictures (<ogUrl><id>.jpg, 1200 x 630), or '' for none.
 * siteUrl: the website, for "Get the app" (its #get lists the beta builds) and the picture of a page that names no game.
 * home: the address with no game after it (only shown when there is no web version to send it to).
 */
export function sharePage(game, { webUrl = '', id = '', ogUrl = '', siteUrl = 'https://game-scroll.com/', home = false } = {}) {
  if (game && !game.title) { id = game.id; game = null; }   // an entry with no details: still that game's links
  const gid = game ? game.id : GAME_RE.test(id) ? id : '';
  const title = game ? `${game.title} · Game Scroll` : 'Game Scroll';
  const desc = game ? `${game.hint || ''}`.slice(0, 200) : 'Scroll a feed of quick mini games.';
  const appUrl = gid ? `gamescroll://game/${gid}` : 'gamescroll://';
  // (Next Gen and AR games play only in the apps: the web version leaves them out, src/web.js)
  const appOnly = !!game && (game.era === 'nextgen' || game.era === 'ar');
  const web = webUrl && !appOnly ? (gid ? `${webUrl}?g=${encodeURIComponent(gid)}` : webUrl) : '';
  const getUrl = siteUrl ? `${siteUrl}#get` : '';
  const pic = game && ogUrl ? `${ogUrl}${game.id}.jpg` : siteUrl ? `${siteUrl}img/og.png` : '';
  const big = !!(game && ogUrl);   // (the games' pictures are 1200 x 630; the website's own is too)
  const note = game ? (appOnly ? `${game.era === 'ar' ? 'AR' : 'Next Gen'} games play in the Game Scroll app.` : 'Someone shared this game with you.')
    : gid ? 'Someone shared a game with you.' : home ? 'Swipe up for the next game, tap to play.' : 'That game link didn’t work, but the rest of the feed is waiting.';
  // the main button is the one that works for somebody without the app: the browser version where the game plays there
  const openApp = cls => `<a class="btn ${cls}" href="${esc(appUrl)}">Open in the Game Scroll app</a>`;
  const buttons = web ? `<a class="btn primary" href="${esc(web)}">Play in your browser</a>\n  ${openApp('secondary')}`
    : `${openApp('primary')}${getUrl ? `\n  <a class="btn secondary" href="${esc(getUrl)}">Get the app</a>` : ''}`;
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:title" content="${esc(game ? game.title : 'Game Scroll')}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:site_name" content="Game Scroll">
<meta property="og:type" content="website">${gid ? `
<meta property="og:url" content="https://play.game-scroll.com/${esc(gid)}">` : ''}${pic ? `
<meta property="og:image" content="${esc(pic)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(game ? `${game.title}, a game in Game Scroll` : 'Game Scroll: scroll games, not videos')}">` : ''}
<meta name="twitter:card" content="${pic ? 'summary_large_image' : 'summary'}">
<meta name="robots" content="noindex">
<style>
  :root { --bg:#0c0e12; --card:#171a21; --text:#f2f3f5; --muted:#9aa1ad; --accent:#ff4d6d; color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:var(--bg); color:var(--text);
         font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; padding:16px; }
  main { width:100%; max-width:420px; background:var(--card); border-radius:20px; padding:28px 24px; text-align:center; }
  .brand { font-weight:800; letter-spacing:.08em; font-size:13px; color:var(--muted); text-transform:uppercase; }
  .tag { display:inline-block; margin-top:18px; font-size:12px; color:var(--muted); }
  h1 { margin:6px 0 8px; font-size:28px; line-height:1.15; }
  p { margin:0 0 22px; color:var(--muted); }
  a.btn { display:block; padding:14px 16px; border-radius:14px; text-decoration:none; font-weight:700; margin-top:10px; }
  a.primary { background:var(--accent); color:#fff; }
  a.secondary { background:#252a35; color:var(--text); }
  small { display:block; margin-top:18px; color:var(--muted); font-size:13px; }
  small a { color:inherit; }
</style></head>
<body><main>
  <div class="brand">Game Scroll</div>
  ${game ? `<span class="tag">${esc(game.tag || '')}</span><h1>${esc(game.title)}</h1><p>${esc(desc)}</p>`
         : `<h1>Game Scroll</h1><p>${esc(desc)}</p>`}
  ${buttons}
  <small>${note}${web && getUrl ? ` <a href="${esc(getUrl)}">Get the app</a>` : ''}</small>
</main></body></html>`;
}

/** The game id from a share URL path like /mini-golf, or null. */
export function idFromPath(pathname) {
  const id = decodeURIComponent(pathname.replace(/^\/+|\/+$/g, '')).toLowerCase();
  return GAME_RE.test(id) ? id : null;
}
