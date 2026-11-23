// The screen's refresh rate, asked for while a game plays (plugins/screen-rate). Phones with adaptive
// screens (LTPO, like the Fold's) pick their own rate and a web page can't ask for one, so a card could
// drop to 60 Hz under a game drawing 120 frames a second, or keep refreshing 120 times a
// second to show a 60 fps game's repeats. src/kit/speed.js works out the wish (screenWant) and the feed
// sends it each refresh (screenWish); this sends it on to the phone once it has held a moment, and
// only on Android (iPhones follow what the page draws by themselves; there the plugin lifts the web
// view's 60 Hz cap instead). Out of a round the wish is 0: the phone decides (it speeds up for a swipe).
//
//   screen.rates   the rates the screen offers at its current size (Hz, lowest first; [] where unknown)
//   screen.top     the fastest of them (0 where unknown: then nothing is asked)
//   screen.want    the rate last asked for (0: none)
//   screen.lifted  iPhone: the web view's 60 Hz cap came off
//
// HDR (Android 14+): a page's picture brighter than white shows only once the app's window asks for HDR,
// so while a Next Gen view draws an HDR picture (hd3d.js hdrShown) the window asks (askHdr, called with
// the rate each refresh), and drops the ask a moment after the last such frame. The screen's HDR/SDR ratio
// (how far past white it can show right now) caps how far past white the view takes its highlights
// (hdrRoom), so a highlight never asks for more than the screen can show and clips to a different colour.
//   screen.hdr        Android: the screen can show HDR
//   screen.ratio      its HDR/SDR ratio now (1: nothing past white; 0 where the phone doesn't say)
//   screen.hdrOn      the window was asked for HDR
//   screen.asks       how many times the window was asked (on, off or another headroom)
//   screen.held       Android: what can hold the headroom down (read: colour mode, ask, brightness, saver, heat)
import { Capacitor, registerPlugin } from '@capacitor/core';

export const screen = { rates: [], top: 0, hz: 0, arr: false, want: 0, lifted: false, hdr: false, ratio: 0, hdrOn: false, asks: 0, held: null };

const native = Capacitor.isNativePlatform(), android = Capacitor.getPlatform() === 'android';
const plugin = native && Capacitor.isPluginAvailable('ScreenRate') ? registerPlugin('ScreenRate') : null;
// a wish has to hold this long before it's sent (a pause, a menu, a game over and Play again)
const HOLD = 250;

/**
 * The rate to ask for (exported for tests). rates: what the screen offers; real: the game's frames a second.
 * The slowest rate the frames fit evenly (a game at 60 or 30 asks for 60), else the fastest. Never below 60
 * (touches answer more slowly on a slower screen). 0: nothing to ask.
 */
export function pickRate(rates, real) {
  const ok = (rates || []).filter(r => r >= 59).sort((a, b) => a - b);
  if (!ok.length || !(real > 0)) return 0;
  const top = ok[ok.length - 1], n = r => r / real, whole = r => Math.abs(n(r) - Math.round(n(r))) < .04;
  const c = ok.filter(r => r >= real - 1 && whole(r));
  return c.length ? c[0] : top;
}

let sent = 0, pending = 0, since = 0;
/** Ask the screen for this rate (0: no wish). Called every refresh; sends a change once it has held a moment. */
export function askRate(hz, now = typeof performance !== 'undefined' ? performance.now() : 0) {
  if (!plugin || !android) return;
  askHdr(now);
  if (hz !== pending) { pending = hz; since = now; }
  if (pending !== sent && now - since >= HOLD) {
    sent = pending; screen.want = sent;
    plugin.set({ hz: sent }).catch(() => { /* an older app without the plugin's set */ });
  }
}

/* ---------- HDR ---------- */
// How far past paper white a Next Gen view's highlights go at most: a game shown with the app's own white
// text and buttons looks best at about 2x (Android's guidance for a picture mixed with a UI); the window asks
// the screen for no more, which also keeps the power the screen's HDR boost costs down
export const HDR_CAP = 2;
// a Next Gen game played in full screen has no app UI beside it: there its highlights may use what the screen offers,
// up to 4x (Rob 11-23, the Fold showing 3.9x). main.js says when full screen starts and ends (hdrFull)
export const HDR_FULL = 4;
let cap = HDR_CAP;
/** Full screen on or off (main.js): how far past white HDR may go, 4x or 2x. */
export function hdrFull(on) { cap = on ? HDR_FULL : HDR_CAP; }
// the window asks for HDR once HDR frames have drawn this long (a card scrolled past doesn't flip it), and lets go
// this long after the last one (a menu, a game over, the next card)
const HDR_ON = 150, HDR_OFF = 1500;
let hdrAt = -1e9, hdrFirst = -1e9, hdrSent = '', held = 0;
/** A Next Gen view drew an HDR frame to the screen (hd3d.js). */
export function hdrShown(now = typeof performance !== 'undefined' ? performance.now() : 0) {
  if (now - hdrAt > HDR_OFF) hdrFirst = now;
  hdrAt = now;
}
/** The QA panel's HDR check: the window in HDR mode with this headroom while it shows (0: as the views want). */
export function holdHdr(headroom) { held = headroom > 1 ? headroom : 0; }
/** Asks the window for HDR while HDR frames are drawn (exported for tests; askRate calls it each refresh). */
export function askHdr(now = typeof performance !== 'undefined' ? performance.now() : 0, send = plugin && android ? o => plugin.hdr(o) : null) {
  const want = held > 0 || (now - hdrAt < HDR_OFF && now - hdrFirst >= HDR_ON), room = held || cap, key = want ? 'on ' + room : 'off';
  if (key === hdrSent || !send) return want;
  if (!want && !hdrSent) return want;   // (never asked: nothing to undo)
  hdrSent = want ? key : ''; screen.hdrOn = want; screen.asks++;
  try { Promise.resolve(send({ on: want, headroom: room })).catch(() => { /* an older app without the plugin's hdr */ }); } catch (_) { /* (no plugin) */ }
  return want;
}
/**
 * How many times paper white a Next Gen view's brightest highlight may be now (1: none past white).
 * Android: what the screen can show (its HDR/SDR ratio, which grows as the window's HDR ask takes hold and
 * shrinks in bright light), up to the cap (2x, 4x in full screen); 1 where the phone doesn't say (Android 13 and older show nothing
 * past white from an app). Elsewhere (iPhone, computers, the web) the browser and the system fit the picture
 * to the screen themselves: the cap (2x, 4x in full screen).
 */
export function hdrRoom(ratio = screen.ratio, droid = native && android) {
  if (!droid) return cap;
  return ratio > 1 ? Math.min(cap, ratio) : 1;
}

/**
 * Android: whether the screen can show HDR now that the app asks (HDR capable and its HDR/SDR ratio said, Android 14+),
 * once the plugin has answered (at most `wait` ms). Android's web view answers "(dynamic-range: high)" no even on an HDR
 * screen (the Fold 8, 11-23, with 3.9x headroom once the window asked), so gpu.js asks this too. false off Android.
 */
export async function nativeHdr(wait = 400) {
  if (!plugin || !android) return false;
  await Promise.race([firstRead, new Promise(r => setTimeout(r, wait))]);
  return screen.hdr && screen.ratio > 0;
}

async function read() {
  try {
    const o = await plugin.get();
    screen.rates = Array.isArray(o.rates) ? o.rates.map(Number).filter(r => r > 0).sort((a, b) => a - b) : [];
    screen.top = screen.rates.length ? screen.rates[screen.rates.length - 1] : 0;
    screen.hz = +o.hz || 0; screen.arr = !!o.arr; screen.lifted = !!o.lifted;
    screen.hdr = !!o.hdr; screen.ratio = o.ratioKnown ? +o.ratio || 1 : 0;
    // what can hold the headroom down (the HDR check shows it): the window's real colour mode and ask, the most the
    // screen reaches, its brightness, battery saver and heat (an older app says none of these: null)
    screen.held = 'colorMode' in o ? { colorMode: o.colorMode, desired: +o.desiredHeadroom, highest: +o.highest, brightness: +o.brightness,
      auto: !!o.autoBrightness, powerSave: !!o.powerSave, thermal: +o.thermal } : null;
  } catch (_) { /* an older app without the plugin: nothing is asked */ }
}
/** Reads the screen again (the HDR check, while it shows). */
export const readScreen = () => plugin ? read() : Promise.resolve();

let firstRead = Promise.resolve();
if (plugin && typeof document !== 'undefined') {
  firstRead = read();
  try { plugin.addListener('hdrRatio', e => { if (e && +e.ratio > 0) screen.ratio = +e.ratio; }); } catch (_) { /* an older app */ }
  // a fold or unfold is another screen with other rates
  let t = null;
  addEventListener('resize', () => { clearTimeout(t); t = setTimeout(read, 600); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') read(); });
}
