// Anonymous performance and crash reports, so stutters and crashes on real phones show up
// without anyone having to notice and describe them.
//
// - Frame timing: while a round is playing, every frame's length is timed. Per game the phone
//   adds up frames, time, "slow" frames (25 ms or more, under 40 fps) and "freezes" (70 ms or
//   more, a stutter you can feel), plus how much of that time the game's own code took.
// - Script errors: anything a game throws (the app ends that round), and any other uncaught error.
// - Crashes: while the app is on screen it keeps a small "open" marker. Going to the background
//   clears it. If the app starts and the marker is still there, it was killed or reloaded while
//   on screen, so that's sent as a crash for the game that was open. On Android 11 and later the
//   phone's own record of why the app ended is used instead (src/exits.js): it gives the reason
//   (crashed, out of memory, not responding) and the time, and leaves out the app being closed by
//   the player. The marker also says how short of memory the phone was (src/kit/memory.js), and a
//   close reported from it says "(memory was low)" when it was.
// - Lost graphics chips: a WebGPU device that went away (its driver restarted, the browser's GPU process
//   crashed; src/kit/gpu.js makes a new one), told once it is known whether it came back, with the chip's name
//   and the browser engine's version (where a driver's or Chromium's bug shows). Kind 'gpu'.
// - Heat: how much of the timed play was with the phone warm or hot (src/kit/power.js), since a
//   hot phone slows itself down and that isn't the game's doing.
//
// Sent about once a minute to api.game-scroll.com/perf with the phone model (e.g. SM-F966B), OS
// version, app build, screen size class, the version of each game's file (games are streamed, so
// a game can change without the app changing) and whether a test robot is driving the phone, and
// nothing else. Uses the same off switch as play stats (Settings). This phone's own numbers are
// also kept for the QA panel, even in test builds, which send nothing (REAL in hearts.js).
import { Capacitor } from '@capacitor/core';
import { store } from './util.js';
import { HEARTS_URL, REAL } from './hearts.js';
import { playstats, onSharingChange, confirmSharing } from './playstats.js';
import { reportBatch, trimCounters, cleanCounters, dictionary, MAX_COUNTERS } from './report-batch.js';
import { power } from './kit/power.js';
import { heat as heatPlan } from './kit/heat.js';
import { hintFrame } from './kit/perfhint.js';
import { memory, onMemory } from './kit/memory.js';
import { appHealth, sessionExits, memoryNote } from './exits.js';
import { desktop, handheld } from './desktop.js';
import { gpuName, chipLabel, onGpuLoss } from './kit/gpu.js';
import { TRACE } from './kit/trace-guard.js';

const PENDING_KEY = 'gs_perf_pending', LOCAL_KEY = 'gs_perf_local', OPEN_KEY = 'gs_perf_open';
const EXIT_KEY = 'gs_perf_exit', BUILD_KEY = 'gs_perf_build';   // the newest exit record already looked at; the build that ran last
// GAP_MS: a gap between frames longer than this is the app having been away, not a frame. The app going to the background
// says so (visibilitychange starts the count again, below) and a pause says so (gap()), so a longer gap with the app on screen
// all along is the page stuck: counted, as a freeze. Up to 1 s had been taken as "away" and left out, and a 5 s stall (Android's
// "isn't responding") never reached the report (Rob's Fold, Solis Bay, 2026-11-23)
const SLOW_MS = 25, FREEZE_MS = 70, GAP_MS = 60_000, FLUSH_MS = 60_000, MAX_ERRORS = 10, MAX_LOCAL = 2000;
export const BUILD = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : 'dev';

// r rounds, f frames, ms their time, w work time, sl slow, h freezes, x the longest; hk time with the phone's heat known, hw of it warm, hh hot
const blank = () => ({ r: 0, f: 0, ms: 0, w: 0, sl: 0, h: 0, x: 0, hk: 0, hw: 0, hh: 0 });
const saved = store.get(PENDING_KEY, null);
const pending = {
  games: dictionary(saved?.games) ? saved.games : {},
  errors: Array.isArray(saved?.errors) ? saved.errors.filter(e => typeof e?.msg === 'string'
    && Number.isSafeInteger(e.n) && e.n > 0).slice(0, MAX_ERRORS) : [],
  $retry: saved?.$retry,
};
const reports = reportBatch('/perf', PENDING_KEY, pending, confirmSharing);
const phone = store.get(LOCAL_KEY, {});
const local = dictionary(phone) ? phone : {};    // this phone, all time: id -> counts
for (const rows of [pending.games, local]) cleanCounters(rows, ['r', 'f', 'ms', 'w', 'sl', 'h', 'x']);
trimCounters(pending.games); trimCounters(local, MAX_LOCAL);
// (Everyone's totals are not fetched by the app: its QA panel holds this phone's numbers only, and everyone's are on
// the report page, docs/crash-reports.md. The copy a build from before that kept on the phone is dropped.)
try { localStorage.removeItem('gs_perf_global'); } catch (_) { /* storage unavailable */ }
// Keep the desktop app separate from a browser on the same computer.
let info = { platform: ['mac', 'windows', 'linux'].includes(desktop?.os) ? desktop.os : Capacitor.getPlatform(), model: 'unknown', os: '', app: BUILD };
let current = '', curVer = '', playing = false, lastFrame = 0, saveT = 0, consent = 0;

const sending = () => (REAL || !!perf.outbox) && !!HEARTS_URL && playstats.enabled;
/** The version of a game's file (the short hash from the catalogue), '' for a game built into the app. */
const verOf = id => { try { return String((id && perf.versionOf && perf.versionOf(id)) || '').slice(0, 16); } catch (_) { return ''; } };
// (the key of the frame being counted is kept, so a frame makes no new string)
let kId = null, kVer = null, kForm = null, kStr = '';
const key = (id, v) => { const f = form(); if (id !== kId || v !== kVer || f !== kForm) { kId = id; kVer = v; kForm = f; kStr = id + '|' + f + '|' + v; } return kStr; };
// Read when the window changes size (folding, unfolding, turning), not on every frame: on a phone, where
// the page has a viewport, innerWidth first lays the page out again if anything in it changed (a new
// score), so asking it each frame forced that layout in the middle of the frame's own work.
let formNow = '';
const form = () => formNow || (formNow = Math.min(innerWidth, innerHeight) >= 600 ? 'wide' : 'phone');
if (typeof addEventListener === 'function') addEventListener('resize', () => { formNow = ''; });
// Frames come in at 60-120 a second: save to storage at most every few seconds.
const save = () => { if (!saveT) saveT = setTimeout(() => { saveT = 0; reports.save(); store.set(LOCAL_KEY, local); }, 3000); };

function counters(rows, id) {
  if (!Object.hasOwn(rows, id)) {
    trimCounters(rows, (rows === local ? MAX_LOCAL : MAX_COUNTERS) - 1);
    rows[id] = blank();
  }
  return rows[id];
}

/** Phone model and OS from the Device plugin (falls back to the browser's guess on the web). */
(async () => {
  try {
    const { Device } = await import('@capacitor/device');
    const d = await Device.getInfo();
    info = { ...info, model: String(d.model || 'unknown').slice(0, 40), os: `${d.operatingSystem || ''} ${d.osVersion || ''}`.trim().slice(0, 40) };
    // a computer: its graphics chip stands for the phone model ("Apple M2 Pro", "NVIDIA GeForce RTX 4070"), not "Macintosh"
    // (a handheld: its own name, "ROG Ally X", as a phone's model; its chip is only "AMD Radeon Graphics")
    if (desktop) info.model = handheld?.name || chipLabel(gpuName()) || info.model;
  } catch (_) { /* keep 'unknown' */ }
})();

/** Short, file-name-only location from a stack ("games/neon-drift.js:42"), no full URLs. */
function place(e) {
  const stack = String(e?.stack || '');
  for (const line of stack.split('\n').slice(0, 6)) {
    const m = line.match(/([\w.-]+\/)?([\w.-]+\.js)(?:\?[^:)\s]*)?:(\d+)(?::\d+)?/);
    if (m) return `${m[1] || ''}${m[2]}:${m[3]}`.slice(0, 80);
  }
  return '';
}
const message = e => (e instanceof Error ? `${e.name}: ${e.message}` : typeof e === 'string' ? e : (() => { try { return JSON.stringify(e); } catch (_) { return String(e); } })())
  .replace(/https?:\/\/[^\s)]+/g, u => u.split('/').pop()).slice(0, 160);

/** The browser engine drawing the app: "Chrome 142" (Android's WebView, the Mac and Windows app), "Safari 26" (iPhone), "" if it doesn't say. */
export function engine(ua = typeof navigator !== 'undefined' ? navigator.userAgent : '') {
  if (desktop?.chrome) return 'Chrome ' + String(desktop.chrome).split('.')[0];
  const c = /\b(?:Chrome|CriOS)\/(\d+)/.exec(ua); if (c) return 'Chrome ' + c[1];
  const v = /\bVersion\/(\d+)/.exec(ua) || /\bOS (\d+)[_.]\d+.* like Mac OS X/.exec(ua); return v && /AppleWebKit/.test(ua) ? 'Safari ' + v[1] : '';
}

/** v: the game file's version; at: when it happened (seconds since 1970) where that is known and isn't now. */
function addError(kind, game, msg, where, v = game && game === current ? curVer : verOf(game), at = 0) {
  if (!msg || !playstats.enabled) return;
  const list = pending.errors, e = at ? null : list.find(x => x.kind === kind && x.game === game && x.msg === msg && x.place === where && (x.v || '') === v && !x.at);
  if (e) e.n++;
  else if (list.length < MAX_ERRORS) list.push({ kind, game, msg, place: where, n: 1, ...(v ? { v } : {}), ...(at ? { at } : {}) });
  save();
}

// A lost graphics chip, once it is known how it ended: on the game that was up when it went
let lossAt = null;
onGpuLoss(e => {
  if (e.kind === 'lost') { if (playstats.enabled) lossAt = { game: current, reason: e.reason, message: e.message }; return; }
  const l = lossAt; lossAt = null; if (!l) return;
  const end = e.backend === 'webgpu' ? 'back on WebGPU' : e.backend === 'webgl' ? 'WebGL from then on' : 'no 3D until the app restarted';
  // (lost while reflections were ray traced: the 3D kit has switched the tracing off, src/kit/trace-guard.js)
  const rt = TRACE.told ? ' · ray tracing was on' : ''; TRACE.told = false;
  addError('gpu', l.game, `WebGPU device lost (${l.reason})${l.message ? ': ' + l.message.slice(0, 90) : ''} · ${end}${rt}`, [chipLabel(gpuName()), engine()].filter(Boolean).join(' · ').slice(0, 80));
});

function openMarker() {
  if (confirmSharing()) store.set(OPEN_KEY, { game: current, ver: curVer, playing, app: BUILD, at: Date.now(), mem: memory.level });
}

function clearReports() {
  pending.games = {}; pending.errors = [];
  reports.clear();
}
onSharingChange(enabled => {
  consent++; lastFrame = 0; lossAt = null;
  // Exclude Android history from a period with sharing off. The local
  // frame counters and this phone's QA panel keep working throughout.
  store.set(EXIT_KEY, Date.now());
  if (!enabled) { clearReports(); store.set(OPEN_KEY, null); }
  else if (typeof document !== 'undefined' && document.visibilityState !== 'hidden') openMarker();
});
if (!playstats.enabled) { clearReports(); store.set(OPEN_KEY, null); }

/**
 * How the last session ended. was: the open marker it left (null if it had gone to the background).
 * health: for tests, in place of asking the phone.
 */
async function lastTime(was, health) {
  const at = Date.now(), ticket = consent, previous = store.get(BUILD_KEY, '');
  store.set(BUILD_KEY, BUILD);
  if (!playstats.enabled) { store.set(EXIT_KEY, at); return; }
  const seen = store.get(EXIT_KEY, 0) || 0;
  const h = health === undefined ? await appHealth(seen) : health;
  if (ticket !== consent || !playstats.enabled) return;
  if (h?.robot) info = { ...info, robot: true };
  // A newer read may have finished while the native plugin was starting.
  const handled = Math.max(seen, store.get(EXIT_KEY, 0) || 0);
  let { newest, told, crashes } = sessionExits(was, h, handled);
  if (previous === BUILD && (!was?.app || was.app === BUILD)) {
    for (const j of crashes) addError('crash', j.game, j.msg, j.place, j.ver, j.at);
  } else if (previous) {
    // An update mustn't move old exit records onto the new build, even if
    // the phone only makes those records available on a later launch.
    newest = Math.max(newest, at);
  }
  // Never file a delayed Android reason on top of a marker already reported.
  if (!told && was && was.app === BUILD) {
    addError('crash', was.game || '', (was.playing ? 'App closed while playing' : 'App closed while open') + memoryNote(was), '', was.ver || '');
    newest = Math.max(newest, at, was.at);
  }
  if (reports.save() && newest > handled) store.set(EXIT_KEY, newest);
}

function count(c, dt, work, budget, heat) {
  c.f++; c.ms += dt; c.w += Math.min(work, dt);
  if (dt >= Math.max(SLOW_MS, budget * 1.5)) c.sl++;
  if (dt >= FREEZE_MS) c.h++;
  if (dt > c.x) c.x = dt;
  if (heat >= 0) { c.hk = (c.hk || 0) + dt; if (heat === 1) c.hw = (c.hw || 0) + dt; else if (heat > 1) c.hh = (c.hh || 0) + dt; }
}

// Rotate before the POST. New frames need their own maximum, and a repeat
// of an error during the POST must increment a fresh counter as well.
function take() {
  const keys = Object.keys(pending.games).filter(k => pending.games[k]?.f > 0 && pending.games[k].ms >= .5);
  if (!keys.length && !pending.errors.length) return;
  const f = keys.length ? keys[0].split('|')[1] : form();
  const games = {}, mine = [], errors = pending.errors.slice(0, MAX_ERRORS).map(e => ({ ...e, n: Math.min(50, e.n) }));
  for (const k of keys) {
    const [id, kf, v] = k.split('|'), c = pending.games[k];
    if (kf !== f || Object.hasOwn(games, id)) continue;
    games[id] = { ...c, ms: Math.round(c.ms), w: Math.round(c.w), x: Math.round(c.x),
      hk: Math.round(c.hk || 0), hw: Math.round(c.hw || 0), hh: Math.round(c.hh || 0), ...(v ? { v } : {}) };
    mine.push(k);
    if (mine.length === 40) break;
  }
  const data = { info: { ...info, form: f }, games, errors };
  // Leave room for device and batch in the Worker's 12,000-byte envelope.
  // A full list of non-ASCII error messages can otherwise overflow it.
  const utf8 = new TextEncoder();
  while (utf8.encode(JSON.stringify(data)).length > 11_800) {
    if (mine.length) delete games[mine.pop().split('|')[0]];
    else if (errors.length) errors.pop();
    else return;
  }
  for (const k of mine) delete pending.games[k];
  for (let i = 0; i < errors.length; i++) pending.errors[i].n -= errors[i].n;
  pending.errors = pending.errors.filter(e => e.n > 0);
  return data;
}

// Studio's view of all unsent work. Keep the packet itself immutable.
function waiting() {
  const batch = reports.retry;
  if (!batch) return pending;
  const games = { ...pending.games };
  for (const [id, c] of Object.entries(batch.games)) {
    const k = id + '|' + batch.info.form + '|' + (c.v || ''), total = { ...blank(), ...games[k] };
    for (const f in total) total[f] = f === 'x' ? Math.max(total[f], c[f]) : total[f] + (c[f] || 0);
    games[k] = total;
  }
  return { games, errors: [...batch.errors.map(e => ({ ...e })), ...pending.errors] };
}

export const perf = {
  /** A game came up in the feed ('' for none). */
  shown(id) { if (id !== current) heatPlan.forget(); current = id || ''; curVer = verOf(current); playing = false; lastFrame = 0; if (document.visibilityState !== 'hidden') openMarker(); },
  /** A round started or ended. */
  started(id) {
    current = id; curVer = verOf(id); playing = true; lastFrame = 0;
    if (playstats.enabled) counters(pending.games, key(id, curVer)).r++;
    counters(local, id).r++; openMarker(); save();
  },
  ended() { playing = false; lastFrame = 0; openMarker(); },

  /**
   * Call once per animation frame while a round is playing (not paused). now: the frame's
   * timestamp; work: milliseconds the game's update + draw took this frame; budget: the frame
   * length the game aims for (33 ms when it runs at 30 fps, so those frames don't count as slow).
   */
  frame(id, now, work, budget = 16.7) {
    const dt = lastFrame ? now - lastFrame : 0; lastFrame = now;
    if (dt <= 0 || dt > GAP_MS) return;   // first frame, or the app was away (or the phone slept with the page on screen)
    // (the tour, the heat model's load and the phone's performance hints go by frames as before: a stall is not a frame's work)
    if (dt <= 1000) {
      if (perf.tap) try { perf.tap.frame(id, dt, work, budget); } catch (_) { /* the listener's own trouble */ }
      // (the heat model's load, and the phone's performance hints: src/kit/heat.js, src/kit/perfhint.js)
      heatPlan.frame(dt, work); hintFrame(work, heatPlan.gpuMs, budget);
    }
    const heat = power.thermal == null ? -1 : power.heat;   // -1: this phone doesn't say (the web)
    if (playstats.enabled) count(counters(pending.games, key(id, id === current ? curVer : verOf(id))), dt, work, budget, heat);
    count(counters(local, id), dt, work, budget, heat);
    save();
  },
  /** Something paused frames on purpose (a dialog): don't count the gap as a freeze. */
  gap() { lastFrame = 0; },

  /** A script error, optionally inside a game. */
  error(e, game = current) {
    const msg = message(e), where = place(e); addError('error', game, msg, where);
    if (perf.tap) try { perf.tap.error(msg, game, where); } catch (_) { /* the listener's own trouble */ }
  },
  /** The phone test tour (src/tour.js) listens in while it runs: { frame(id, dt, work, budget), error(msg, game, place) }, or null. */
  tap: null,
  /** Set by the app: id => the version of that game's file ('' for one built into the app). */
  versionOf: null,
  /** Tests: a list here takes each batch in place of the network (and lets a test build "send"). */
  outbox: null,
  /** Tests: how a session that left this marker and these records from the phone would be reported. */
  lastTime,
  /** What is waiting to be sent. */
  get waiting() { return waiting(); },
  /** The phone's heat as it is read here (tests set it). */
  power,

  /** This phone's numbers for a game: { r, f, ms, w, sl, h, x } or null. */
  local(id) { return local[id]?.f ? local[id] : null; },
  info: () => ({ ...info, form: form() }),

  async flush(keepalive = false) {
    if (!sending()) {
      if (reports.retry || Object.keys(pending.games).length || pending.errors.length) clearReports();
      return;
    }
    return reports.flush(take, keepalive, perf.outbox);
  },
};

if (typeof document !== 'undefined') {
  // Left open last time without going to the background: the app crashed or was killed on screen.
  // (What the phone itself says about it is asked for, so this is told a moment later.)
  const was = store.get(OPEN_KEY, null);
  openMarker();
  lastTime(was);

  addEventListener('error', e => { if (e.error || e.message) perf.error(e.error || e.message); });
  addEventListener('unhandledrejection', e => { if (!e.defaultPrevented) perf.error(e.reason ?? 'unhandled rejection'); });   // (stopped: what a lost graphics chip left in flight, kit/gpu.js)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { lastFrame = 0; store.set(OPEN_KEY, null); clearTimeout(saveT); saveT = 0; reports.save(); store.set(LOCAL_KEY, local); perf.flush(true); }
    else { lastFrame = 0; openMarker(); }
  });
  addEventListener('pagehide', () => store.set(OPEN_KEY, null));
  // the marker says how short of memory the phone was, so a close it leaves behind can say so
  onMemory(() => { if (document.visibilityState !== 'hidden') openMarker(); });
  setInterval(() => { if (document.visibilityState === 'visible') perf.flush(); }, FLUSH_MS);
}
