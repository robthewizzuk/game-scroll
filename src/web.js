// The web version: the app built for a plain browser (npm run build:web, published to GitHub Pages by
// .github/workflows/web-pages.yml at https://robthewizzuk.github.io/game-scroll/). It is for trying
// Game Scroll out, so the heavy parts stay in the apps:
//   - Next Gen and AR games are left out of the feed and never downloaded (appOnly); they stay in the
//     feed menu, marked as in the app, and picking one (or a link to one) says where to get the app;
//   - board games play on their table in 3D, without the AR chip (src/kit/tabletop.js reads WEB);
//   - Settings has no AR test;
//   - the QA panel (src/qa.js: testers' tools and everyone's play numbers) only opens with ?qa in the address.
// Everything else (Phone, Pocket, Color, Advance, Classic Console games) plays as it does in the apps.
// The phone apps, the Mac and Windows app, local dev and the test builds are not the web version.
export const WEB = import.meta.env?.VITE_WEB === '1';

/** True for a game (or a feed menu choice, { era }) the web version doesn't play: Next Gen and AR need the app. */
export const appOnly = d => WEB && !!d && (d.era === 'nextgen' || d.era === 'ar');

/**
 * Does the QA panel open here? It is for testers (the frame lab, the phone test tour, the report to paste into
 * chat, everyone's views and skips), so the web version, which anyone can open from the website, keeps it off the
 * logo and out of My games unless its address has ?qa. The apps and dev builds are test builds: there it stays.
 */
export const qaOn = (search = typeof location !== 'undefined' ? location.search : '') => !WEB || /[?&]qa\b/.test(search);

// Where the apps are (the same builds the README links to). They are beta builds from GitHub, not store apps:
// none is signed with a store or developer certificate yet, so each device warns before it installs one. `kind`
// is the file a link gives and `ask` what the device says and what to do about it (the website's list of builds,
// scripts/build-site.mjs, prints both; `steps` is the page that walks through it, `go` the button where it is
// not a plain download).
const REL = 'https://github.com/robthewizzuk/game-scroll/releases', DOCS = 'https://github.com/robthewizzuk/game-scroll/blob/main/docs';
const MAC_ASK = 'macOS says it can’t check the app: open System Settings › Privacy & Security and click Open Anyway.';
export const GET_APP = [
  { id: 'android', label: 'Android phone', url: `${REL}/tag/android-latest`, kind: 'APK file', go: 'Get the APK',
    ask: 'Tap game-scroll.apk. Android asks you to allow installs from your browser, then installs it.' },
  { id: 'iphone', label: 'iPhone', url: `${DOCS}/ios-sideload.md`, kind: 'Sideload guide', go: 'Read the guide',
    ask: 'Not on TestFlight yet: you install it from a computer with a free Apple ID, and again every 7 days.' },
  { id: 'mac', label: 'Mac (Apple silicon)', url: `${REL}/download/desktop-latest/Game-Scroll-mac-arm64.dmg`, kind: '.dmg', ask: MAC_ASK, steps: `${DOCS}/desktop.md#opening-a-build-that-isnt-signed` },
  { id: 'mac-intel', label: 'Mac (Intel)', url: `${REL}/download/desktop-latest/Game-Scroll-mac-x64.dmg`, kind: '.dmg', ask: MAC_ASK, steps: `${DOCS}/desktop.md#opening-a-build-that-isnt-signed` },
  { id: 'windows', label: 'Windows', url: `${REL}/download/desktop-latest/Game-Scroll-windows-x64.exe`, kind: '.exe installer',
    ask: 'Windows shows “Windows protected your PC”: click More info, then Run anyway.', steps: `${DOCS}/desktop.md#opening-a-build-that-isnt-signed` },
  { id: 'linux', label: 'Linux and SteamOS', url: `${REL}/download/desktop-latest/Game-Scroll-linux-x64.AppImage`, kind: 'AppImage',
    ask: 'Mark the file as a program you can run, then open it. On a Steam Deck or ROG Ally, add it to Steam as a non-Steam game.', steps: `${DOCS}/desktop.md#steamos-rog-ally-steam-deck-and-steam` },
];
/** Said wherever the builds are offered: what they are, and that the device will ask. */
export const BETA_NOTE = 'These are beta builds from GitHub. They aren’t in the App Store or Google Play yet and aren’t signed, so your phone or computer warns you and asks before it installs one.';
/** The website's list of the builds, with what each device asks. */
export const GET_APP_PAGE = 'https://game-scroll.com/#get';

/** The download that suits this device best, first: an Android phone gets the Android app, and so on. */
export function appLinks(ua = typeof navigator !== 'undefined' ? navigator.userAgent : '') {
  const first = /android/i.test(ua) ? 'android' : /iphone|ipad|ipod/i.test(ua) ? 'iphone' : /mac os x|macintosh/i.test(ua) ? 'mac' : /windows/i.test(ua) ? 'windows' : /linux|x11/i.test(ua) ? 'linux' : '';
  return [...GET_APP].sort((a, b) => (b.id === first) - (a.id === first));
}

/** What the web version says when Next Gen or AR games (or one of them, by title) are picked: get the app, and where. */
export function getAppHTML(era, title = '') {
  const [best, ...rest] = appLinks();
  const what = era === 'ar' ? 'AR games' : 'Next Gen games', esc = t => String(t).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const why = era === 'ar' ? 'They put 3D games in your real room through the camera, so they need the Game Scroll app.' : 'Their big HD 3D worlds need the Game Scroll app.';
  const a = (l, cls) => `<a class="${cls}" href="${l.url}" target="_blank" rel="noopener noreferrer">${l.label}</a>`;
  return `<span class="tag">${era === 'ar' ? 'AR · 3D' : 'Next Gen · Console'}</span><h2>${title ? esc(title) : what + ' are in the app'}</h2>` +
    `<p>${title ? `${esc(title)} is one of the ${what}. ` : ''}${why} Install it to play them; everything else plays here in the browser.</p>` +
    `<div class="get-app">${a({ ...best, label: 'Get the beta app for ' + best.label }, 'play get-best')}<div class="get-more">${rest.map(l => a(l, 'get-other')).join('')}</div></div>` +
    `<p class="get-note">${BETA_NOTE} <a href="${GET_APP_PAGE}" target="_blank" rel="noopener noreferrer">What each one asks</a></p>`;
}

/** A board game's hint without "tap AR to play on your floor" (the web version has no AR); other hints as they are. */
export function webHint(d) {
  const h = String(d?.hint ?? '');
  if (!WEB || d?.era !== 'board') return h;
  return h.replace(/\s*Tap AR\b[^.]*\./g, '').replace(/(,\s*or|;)\s*tap AR\b[^.]*\./g, '.');
}
