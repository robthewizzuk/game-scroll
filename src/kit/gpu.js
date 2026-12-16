// One place that talks to the graphics chip: its name, whether it has WebGPU, the shared WebGPU
// renderer, and frame copies and pixel reads that work on both. Classic Console (toon3d.js), Next Gen and
// AR (hd3d.js) and the speed check (speed.js) all come here, so the move to WebGPU (docs/webgpu-move.md)
// changes this file instead of every kit. On any device that offers WebGPU, prepareGPU() makes the one
// WebGPURenderer that Next Gen and AR views draw with when everything in them has a WebGPU version
// (hd3d.js), and prepareConsoleGPU() the one Classic Console views draw with (toon3d.js); renderer.js
// makes the WebGL ones, used everywhere else.
// No three.js here (the app loads it only with the first 3D game): three's WebGPU build is a dynamic import.
// Not for games: they get 3D through gs.toon, gs.hd and gs.ar.
import { hitchNote } from './hitchnotes.js';
import { installPack } from './pack.js';
import { watchDevice } from './pipes.js';
import { keepTexts, byKey } from './texts.js';
import { noWait } from './nowait.js';
import { STEER } from './steering.js';
import { nativeHdr, screen as scr } from './screenrate.js';
import { holdSubmits, watchSubmits, flushGPU } from './submit.js';

/** 'webgl' or 'webgpu' for a renderer from makeRenderer or webgpu(). */
export const backend = r => r?.gsBackend || 'webgl';
/** WebGL shader programs built so far this session, and the WebGL renderer that last drew (renderer.js keeps both; the frame lab reads them). */
export const glStats = { programs: 0, r: null, frame: null };

let chip = null;
/** The graphics chip's name, read once from a throwaway context ('' if unknown). */
export function gpuName() {
  if (chip != null) return chip;
  chip = '';
  try {
    const cv = document.createElement('canvas'), g = cv.getContext('webgl2') || cv.getContext('webgl');
    if (g) {
      const e = g.getExtension('WEBGL_debug_renderer_info');
      chip = String((e && g.getParameter(e.UNMASKED_RENDERER_WEBGL)) || g.getParameter(g.RENDERER) || '');
      g.getExtension('WEBGL_lose_context')?.loseContext();   // give the context straight back
    }
  } catch (_) { /* no WebGL: stays '' */ }
  return chip;
}

/** A graphics chip's name without the browser's wrapping: "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 ...)" is "NVIDIA GeForce RTX 4070". */
export function chipLabel(name) {
  const s = String(name || ''), m = /^ANGLE \([^,]*, (?:ANGLE Metal Renderer: )?(.+?)(?: \(0x[0-9a-f]+\))?(?: Direct3D1\d.*| OpenGL.*| vs_\d.*)?(?:, [^,]*)?\)$/i.exec(s);
  return (m ? m[1] : s).trim().slice(0, 40);
}

let gpuAsked = null;
// A WebView can expose WebGPU and never answer a device request. A late
// renderer must be disposed, never installed over an active WebGL view.
const deviceTimeout = new Error('WebGPU device request timed out');
async function deviceWait(request, ms, late) {
  let timer;
  try {
    return await Promise.race([request, new Promise((_, reject) => {
      timer = setTimeout(() => reject(deviceTimeout), ms);
    })]);
  } catch (e) {
    if (e === deviceTimeout && late) request.then(late).catch(() => {});
    throw e;
  } finally { clearTimeout(timer); }
}
const startRenderer = r => deviceWait(r.init(), 3000, () => r.dispose());
/** Resolves true if this device offers WebGPU (asked once). */
export function hasWebGPU() {
  return gpuAsked ||= (async () => {
    try { return !!(globalThis.navigator?.gpu && await deviceWait(navigator.gpu.requestAdapter(), 1800)); } catch (_) { return false; }
  })();
}

/**
 * Copies the renderer's last frame into a 2D canvas: drawImage(renderer canvas, sx, sy, sw, sh, dx, dy,
 * dw, dh). Call it straight after rendering, in the same task: neither WebGL (without
 * preserveDrawingBuffer) nor WebGPU keeps the picture after that.
 */
export function copyFrame(r, c, sx, sy, sw, sh, dx, dy, dw, dh) {
  flushGPU();   // (WebGPU: the frame's passes, held to go to the chip together, go now: submit.js)
  c.drawImage(r.domElement, sx, sy, sw, sh, dx, dy, dw, dh);
}

/**
 * Reads pixels from a render target. Always a promise, as it is on WebGPU; on WebGL it uses three's
 * async read where there is one (no stall), else the plain read.
 */
export function readPixels(r, target, x, y, w, h, buf = new Uint8Array(w * h * 4)) {
  if (r.readRenderTargetPixelsAsync) return r.readRenderTargetPixelsAsync(target, x, y, w, h, buf).then(() => buf);
  r.readRenderTargetPixels(target, x, y, w, h, buf);
  return Promise.resolve(buf);
}

/**
 * Marks only the first n items of a buffer attribute (instance matrices, particle positions...) to go up to
 * the graphics chip, not the whole array: a list sized for thousands that holds a few hundred this frame
 * sent all of it every frame (6,000 trees: 100 ms of the frame on WebGPU). Nothing goes up when n is 0.
 */
export function sendUsed(a, n) {
  if (!a || n <= 0) return;
  a.clearUpdateRanges(); a.addUpdateRange(0, Math.min(a.array.length, n * a.itemSize)); a.needsUpdate = true;
}

/* ---------- WebGPU: always, where the device has it ---------- */
// Rob (2026-11-09): no setting; 3D games use WebGPU whenever the device supports it and WebGL otherwise.
// setGpuPick stays for tests and the look-compare / gpu-games scripts (they draw each backend in turn);
// it isn't saved.
let pick = 'webgpu';
/** 'webgpu' (the default: used where the device has it) or 'webgl' (tests only). */
export const gpuPick = () => pick;
/** Tests only: draw with WebGL ('webgl') or WebGPU where there is one ('webgpu'). */
export function setGpuPick(v) { pick = v === 'webgl' ? 'webgl' : 'webgpu'; if (pick === 'webgpu') prepareGPU(); }

let gpu = null, gpuLoad = null, gpuSettled = false;
// Next Gen, AR and Board games make nothing in the feed until Play (src/main.js): the app turns this on at start,
// and the 3D parts then load only three's WebGPU code with them (loadGPUCode), leaving the device and its renderer
// to be made on the first Play (gpuWait). Off (test pages, the kit browser), the 3D parts make it as they load.
export const GPU_AT_PLAY = { on: false };
/** The 3D parts are loading (gamescroll.js): three's WebGPU code is downloaded and read, nothing is made with it. */
export function loadGPUCode() {
  if (pick !== 'webgpu' || !globalThis.navigator?.gpu) return Promise.resolve(null);
  return Promise.all([import('three/webgpu'), import('./hd3d-gpu.js')]).then(() => null, () => null);
}
// ...and what else the 3D parts read in as they load that only a round needs (the textures made in code that were
// kept from earlier launches: gs.models' saved bakes): read on the first Play too, alongside the device (gamescroll.js)
const atPlay = []; let playRead = null, playDone = false;
export function onFirstPlay(fn) { atPlay.push(fn); playDone = false; }
/** A promise to wait for before a 3D game is made: the shared WebGPU renderer, and what onFirstPlay asked for; else null. */
export function gpuWait() {
  const wait = [];
  if (atPlay.length) { const fns = atPlay.splice(0), noted = hitchNote('first Play reads (saved bakes, kept pictures)'), p = playRead = Promise.all([playRead, ...fns.map(f => Promise.resolve().then(f).catch(() => null))]).then(() => { noted(); if (playRead === p) playDone = true; }); }
  if (playRead && !playDone) wait.push(playRead);
  if (!(pick !== 'webgpu' || gpu || (gpuLoad && gpuSettled) || gpuMending() || LOSS.n > LOSS.most)) wait.push(prepareGPU());
  return wait.length ? Promise.all(wait) : null;
}
/** Whether gpuWait() would have anything to start or wait for now (the device not made yet, the first Play's reads not
 * done), without starting it: the app's resting card leaves those to Play, as they hold the graphics chip and the
 * phone's memory in one go and can't be paused for a swipe (src/main.js REST). */
export function gpuPending() {
  return atPlay.length > 0 || (!!playRead && !playDone) || !(pick !== 'webgpu' || gpu || (gpuLoad && gpuSettled) || gpuMending() || LOSS.n > LOSS.most);
}
const BIG_LIST = 268435456;   // the most asked of a chip for one list a shader reads, and for one buffer (256 MB)
// The screen's own picture has no depth picture beside it: every 3D view draws its scene into pictures of its own
// (which have their depth) and only finished pictures, as flat rectangles, onto the screen. three makes one the size
// of the screen by default and clears and keeps it every frame (4 bytes a pixel: 10 MB on a 1080 x 2340 screen, written
// out each frame on a phone's chip for nothing). `on: true` before WebGPU starts brings it back (tests).
export const SCREEN_DEPTH = { on: false };
// The screen's picture is opaque while nothing behind it is meant to show (HD.opaque). three asks for a canvas the
// page blends with what is behind it ('premultiplied'), which AR needs for the camera's picture under the 3D and
// nothing else does: every other view fills its picture, and the browser still blended a full screen of it over
// the card behind, each frame. Told the picture is opaque, the browser's compositor draws it without blending and
// knows nothing behind it needs drawing, and the system may show it on a display plane of its own. WebGPU lets
// a canvas be told again between frames (its next picture is made the new way, the device and everything else
// kept); WebGL's canvas is fixed when it is made and stays as it was.
export const OPAQUE = { on: true };
/**
 * Before a frame is drawn on r's canvas: through says something behind the canvas shows through this frame
 * (AR's camera picture, a CSS backdrop). Returns the canvas's mode, or '' where it can't be told (WebGL, an older browser).
 */
export function canvasShows(r, through) {
  const ctx = r?.backend?.isWebGPUBackend ? r.backend.context : null; if (!ctx?.configure || !ctx.getConfiguration) return '';
  const mode = through || !OPAQUE.on ? 'premultiplied' : 'opaque';
  if (r.gsAlpha === mode) return mode;
  try {
    const now = ctx.getConfiguration(); if (!now) return '';
    if (now.alphaMode !== mode) { flushGPU('canvas'); ctx.configure({ ...now, alphaMode: mode }); }   // (what is held may draw into the picture the canvas has now: sent first)
    r.backend.parameters.alpha = mode === 'premultiplied';   // (three sets the canvas up anew after every change of size, from this; its clearing and its shaders read the renderer's own alpha, which stays)
    r.gsAlpha = mode;
  } catch (e) { console.warn('canvas alpha mode:', e); r.gsAlpha = mode; return ''; }
  return mode;
}
/**
 * Reversed depth on the Next Gen WebGPU renderer (depth-gpu.js): 32-bit float depth that runs from 1 at the near
 * plane to 0 at the far one, so far surfaces close together stay apart. Read when the renderer is made. Tests:
 * `?depth=forward` in the page's address, or `on: false` before prepareGPU(), keeps 24-bit depth running forward,
 * as three does by default; the steering list's `depth: false` does the same for a phone or driver that needs it.
 * HD.info.depth says which.
 */
export const REVERSED = { on: !(typeof location !== 'undefined' && /[?&]depth=forward\b/.test(location.search)) };
/** Tests: `on: false` before the Console WebGPU renderer is made draws its passes in 16-bit float pictures, as three does by default. */
export const CONSOLE_8BIT = { on: true };
// three r187 sends an attribute marked DynamicDrawUsage to the chip again every time a render draws with it, changed or not
// (Attributes.update: sent when "its version is newer, or its usage is dynamic"), and once more for each shadow map it is
// drawn into. The kit marks what it rewrites often that way, as WebGL wants (there it is a hint to the driver, no more):
// copies' places, cloth, particles, a posed mesh's index list. So each of those went up whole every frame whether or not a
// number in it had changed: 900 KB a frame in a scene of eight people. They are sent when they have changed (their
// version, which every write must raise for WebGL to send it at all), as everything else is. `on: false` (HD.sendChanged
// = false) is three's own way, to compare.
// Cut-outs after solid things. three draws a scene's solid things nearest first, and leaves, grass, hair cards and
// fur layers (alphaTest, alphaHash: a shader that throws pixels away) among them. A tiled phone chip (Adreno's LRZ,
// Mali's and Apple's hidden surface removal) tests each draw against a coarse depth picture before shading it, and
// a draw that may throw pixels away can't add to that picture: a tree near the camera left the house behind it
// shaded where its leaves cover it. Drawn after everything solid (Unity's "AlphaTest" queue, Unreal's masked pass),
// cut-outs are tested against all of it, and the solids fill the coarse picture first. Nearest first within each
// half; renderOrder and groups still come first. (CUT_LAST.on false: three's own order, for a before/after.)
export const CUT_LAST = { on: true };
/** Whether a material may throw pixels away (its draw can't fill the chip's coarse depth test). */
export const isCut = m => !!m && (m.alphaTest > 0 || m.alphaHash === true || m.alphaToCoverage === true || m.userData?.gsCut === true);
/** three's opaque order with cut-outs after solid things (renderer.setOpaqueSort). */
export function cutLast(a, b) {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  if (CUT_LAST.on) { const ca = isCut(a.material), cb = isCut(b.material); if (ca !== cb) return ca ? 1 : -1; }
  if (a.z !== b.z) return a.z < b.z ? -1 : 1;
  return a.id - b.id;
}
export const SEND_CHANGED = { on: true };
function sendChanged(r) {
  const A = r._attributes, update = A?.update; if (!update || A.gsChanged) return; A.gsChanged = true;
  A.update = function (attribute, type) {
    if (SEND_CHANGED.on) { const d = this.get(attribute); if (d.version !== undefined && d.version >= attribute.version) return; }
    return update.call(this, attribute, type);
  };
}
// three r187 sends each changed number of a group of uniforms by itself (WebGPUBindingUtils.updateBinding: a writeBuffer for
// every run of changed numbers), so a thing that moved had its matrix and its normal matrix sent in two calls, a posed one
// more. Each call costs far more than the few bytes it carries; the numbers between two changed ones are right in the
// copy three keeps, so one call from the first changed number to the last sends the same. `on: false` (HD.oneWrite =
// false) is three's own way, to compare.
export const ONE_WRITE = { on: true };
function oneWrite(r) {
  const B = r.backend, update = B?.updateBinding; if (!update || B.gsOneWrite) return; B.gsOneWrite = true;
  B.updateBinding = function (binding) {
    const rs = binding.updateRanges, a = binding.buffer;
    if (ONE_WRITE.on && rs && rs.length > 1 && a && a.BYTES_PER_ELEMENT) {
      let lo = Infinity, hi = 0; for (const x of rs) { if (x.start < lo) lo = x.start; if (x.start + x.count > hi) hi = x.start + x.count; }
      const buf = this.get(binding).buffer, by = a.BYTES_PER_ELEMENT;
      if (buf && hi > lo && hi <= a.length && (hi - lo) * by <= 4096) { this.device.queue.writeBuffer(buf, lo * by, a, lo, hi - lo); return; }
    }
    return update.call(this, binding);
  };
}
/**
 * Gets WebGPU ready if the device has it: loads three's WebGPU build and the
 * Next Gen WebGPU effects (hd3d-gpu.js), and makes the shared WebGPURenderer. Never rejects; resolves
 * to the same thing webgpu() returns. The app calls it while loading the 3D parts.
 */
export function prepareGPU() {
  if (pick !== 'webgpu' || LOSS.n > LOSS.most) return Promise.resolve(null);   // (lost too often this session: WebGL)
  if (!gpuLoad) gpuSettled = false;
  return gpuLoad ||= (async () => {
    const noted = hitchNote('graphics device made');
    try {
      // (the phone and driver steering list may keep this device on WebGL: src/steer.js, read at start; waited for at most a second)
      await Promise.race([STEER.ready, new Promise(ok => setTimeout(ok, 1200))]);
      if (pick === 'webgpu' && STEER.webgpu === false) { console.info('WebGPU: off on this device (steering list: ' + STEER.rules.join(', ') + ')'); return null; }
      if (!await hasWebGPU()) { console.warn('WebGPU: no adapter'); return null; }
      const [W, fx] = await Promise.all([import('three/webgpu'), import('./hd3d-gpu.js')]);
      quietThree(W);
      if (STEER.submit !== false) watchSubmits();   // (before the device makes anything: submit.js)
      const canvas = document.createElement('canvas');
      // trackTimestamp: three times each pass on the GPU where the phone allows it (hd3d.js reads it as HD.info.gpuMs)
      // HDR screens: a half-float canvas in extended range, so highlights can go brighter than paper white
      // (hd3d-gpu.js GpuChain); everywhere else the usual 8-bit canvas. Android's web view says every screen is SDR
      // (the Fold 8's HDR check, 11-23: no, though the screen showed 3.9x once the window asked), so there the phone is asked
      const hdr = hdrScreen() || (hdrPick == null && STEER.hdr !== false && await nativeHdr());
      // room for the scene pass's extra pictures (motion, the see-through mask, normals, bounce light,
      // reflections: 8 bytes a pixel each): WebGPU promises 32 bytes a pixel and most chips allow 64 or
      // more, which has to be asked for. Asked of the adapter three will pick (the same options); if the
      // device won't start with it, once more without
      // Pictures one shader may read: WebGPU promises 16, and a close-up person's skin on the high tier reads
      // 17 with its shadows (on the test machine's chip, which allows 16, the pipeline was refused and the skin
      // not drawn); many chips allow more, which has to be asked for: as many as the chip has, up to 32
      // Lists a shader may read: WebGPU promises one of 128 MB in a buffer of 256 MB, and the kit's biggest (the
      // posed points of every person in view, skin-gpu.js) can be asked for more by a crowd of close-up people;
      // most chips allow much more, which has to be asked for too: up to 256 MB (the kit's lists stop growing at
      // whatever the device then says)
      // Points' inputs a shader may read: WebGPU promises 16, and a palm's fronds as gs.props draws them read 18 when GSSR
      // wants motion (6 of their own, the copy's place, where it was last frame, and the copy's place again for each
      // leaf's root): refused on the Fold (Adreno 840, 2026-11-23), every palm close by drawn without its leaves. Most
      // chips allow 30 or more, which has to be asked for (hd3d-gpu.js fronds also does without when it isn't there)
      let room = 32, pics = 16, list = 0, buf = 0, ins = 16;
      try {
        const lim = (await deviceWait(navigator.gpu.requestAdapter({ powerPreference: 'high-performance', featureLevel: 'compatibility' }), 1800))?.limits;
        room = Math.min(64, lim?.maxColorAttachmentBytesPerSample || 32); pics = Math.min(32, lim?.maxSampledTexturesPerShaderStage || 16);
        ins = Math.min(32, lim?.maxVertexAttributes || 16);
        list = Math.min(BIG_LIST, lim?.maxStorageBufferBindingSize || 0); buf = Math.min(BIG_LIST, lim?.maxBufferSize || 0);
      } catch (e) { if (e === deviceTimeout) throw e; /* otherwise try the default limits */ }
      const make = async (cv, bytes) => {
        const limits = { ...(bytes > 32 ? { maxColorAttachmentBytesPerSample: bytes } : {}), ...(pics > 16 ? { maxSampledTexturesPerShaderStage: pics } : {}), ...(ins > 16 ? { maxVertexAttributes: ins } : {}), ...(list > 134217728 ? { maxStorageBufferBindingSize: list } : {}), ...(buf > 268435456 ? { maxBufferSize: buf } : {}) };
        const r = new W.WebGPURenderer({ canvas: cv, alpha: true, antialias: false, depth: SCREEN_DEPTH.on, powerPreference: 'high-performance', trackTimestamp: true, reversedDepthBuffer: REVERSED.on && STEER.depth !== false, ...(hdr ? { outputType: W.HalfFloatType } : {}), ...(Object.keys(limits).length ? { requiredLimits: limits } : {}) });
        await startRenderer(r); return r;
      };
      let r = null;
      const more = () => room > 32 || pics > 16 || ins > 16 || list > 134217728 || buf > 268435456;
      try { r = await make(canvas, room); } catch (e) { if (e === deviceTimeout || !more()) throw e; }
      if (more() && !r?.backend?.isWebGPUBackend) { r?.dispose(); pics = ins = 16; list = buf = 0; r = await make(document.createElement('canvas'), 32); }
      r.gsPixelBytes = r.backend?.device?.limits?.maxColorAttachmentBytesPerSample || 32;
      // (a browser that says how its canvas is set up but leaves out the tone mapping doesn't know HDR canvases: it shows
      // the picture clipped at white, so the view keeps its highlights at white too; one too old to say is taken at its word)
      r.gsHdr = hdr && canvasMode(r) === 'extended';
      if (!r.backend?.isWebGPUBackend) { console.warn('WebGPU: three fell back to WebGL 2'); r.dispose(); return null; }   // three fell back to WebGL 2: keep our own WebGL path
      r.gsBackend = 'webgpu'; r.setOpaqueSort(cutLast);
      watchDevice(r.backend.device, W.REVISION);   // (pipelines a round makes are noted, and made ahead next time: pipes.js)
      if (STEER.submit !== false) holdSubmits(r.backend.device);   // (a frame's passes go to the chip in one submit: submit.js)
      fx.manyLights(r);
      fx.listWalk(r);   // (three's walk of the scene for each render, over the scene's list: scene-list.js)
      freeUnbuilt(r); sendChanged(r); oneWrite(r); sameText(r, W); ownMaps(W);
      keepTexts(r, W);   // (a shader's text written at an earlier start is put back in place of writing it again: texts.js)
      keepAttachmentFormats(r.backend);
      noWait(r);   // (no frame of a view waits for a shader: built in the background, the thing shown once it's there, nowait.js)
      await fx.halfCheck(r);   // half precision in the kit's own passes, where the chip has it and compiles them (half.js)
      fx.sharpMips(r);   // textures read for the screen's size when SGSR 2 upscales
      fx.aoInShading(r);   // ambient occlusion on the light that bounces only, in each thing's own shading (hd3d-gpu.js)
      fx.plainShadows(r);   // one shadow shader for every caster that can't cut holes in its shadow (hd3d-gpu.js)
      installPack(r);   // code-made textures packed into the chip's compressed formats (spark.js)
      // the graphics chip went away (its driver restarted, the browser's GPU process crashed): three is told it is
      // lost (it stops drawing on it) and lostGPU() makes a new one (said here, not by three's own handler, which
      // logs an error)
      r.onDeviceLost = () => { r._isDeviceLost = true; };
      const dev = r.backend.device;
      dev?.lost?.then(info => lostGPU(r, info));
      // what the chip refuses (a pipeline it won't make, a bind group that doesn't fit its shader) leaves that thing undrawn
      // and says so only in the console, which no phone shows us: the first few of each kind go to the app (main.js: the
      // performance report's errors), so a thing missing on a phone can be found from its report
      try { dev?.addEventListener?.('uncapturederror', e => refused(e?.error)); } catch (_) { /* no events */ }
      return gpu = { r, W, fx, dev, at: LOSS.n };
    } catch (e) {
      // Keep the settled null just like a device with no adapter. Clearing
      // gpuLoad here sent every resumed bootGame() straight back to Graphics.
      console.warn('WebGPU did not start:', e);
      return null;
    } finally { gpuSettled = true; noted(); }
  })();
}
// A geometry freed (geometry.dispose()) has three free what each of its render objects sent to the chip, and
// three asks a render object for that by building its shader. One whose shader was still being built in the
// background (hd3d.js compileGPU: a new thing held back, a level part let go of before it showed) was built
// there and then, between frames, for the screen with no extra outputs, and three kept that build for the
// render object and under its key: the picture the scene is drawn into has two or more outputs, so the next
// thing of that look got a pipeline WebGPU refuses ("Color target has no corresponding fragment stage output")
// and was not drawn: people's eyes and clothes, after a scene that freed its people. A render object not built
// yet has sent nothing to the chip: there is nothing of it to free.
function freeUnbuilt(r) {
  const G = r._geometries, free = G?.deleteNodeAttributes;
  if (typeof free !== 'function') return;
  G.deleteNodeAttributes = function (ro) { if (ro.attributes == null && !ro._nodeBuilderState) return; return free.call(this, ro); };
}
// The same shader text on every launch. three puts the values that many shaders share (the camera's matrices, the
// lights' grid: the 'render' group) in one block, ordered by each value's node id, a count of nodes made so far in
// this run: which kit or game made its nodes first decides it, and that differs from launch to launch. So the same
// material's shader text came out with the block's members in another order (Frost Line: 27 of some 80 shaders, in
// two fresh launches on the build machine), and the phone's driver, which keeps the pipelines it compiled between
// launches by their text, and our own notes of what a round built (pipes.js), found nothing to reuse. Here the
// block is ordered by the value's own name first (three's are named: cameraProjectionMatrix, clusteredCameraNear...;
// the kit names its own), then its kind, then what it reads when it is one of three's reference values (gsKey: a
// shadow's bias, the fog's colour), and the node id only between unnamed values of one kind and key. Every shader that
// shares the block gets the same order, as before (the order is the block's, not the shader's: a shader written with
// its own order of the same values read the wrong ones, which is why sorting by the name each shader gives a value
// failed in 2026-11-14's try).
// (gsKey: three makes a light's shadow values the first time that light's shadow is drawn, and the fog's when a frame
// first draws with it. Which came first went by how the start's builds fell (no frame waits for a shader: nowait.js),
// so a block of the same values came out in two orders from launch to launch, and Bunker Breakout's kept texts for
// half its shaders were not found again: texts-check, 2026-11-23. texts.js puts the same order in its fingerprints.)
const byName = (a, b) => {
  const x = a.nodeUniform.node, y = b.nodeUniform.node, nx = x.name || '', ny = y.name || '';
  if (nx !== ny) return nx < ny ? -1 : 1;
  const tx = a.nodeUniform.type || '', ty = b.nodeUniform.type || '';
  if (tx !== ty) return tx < ty ? -1 : 1;
  return byKey(x, y);
};
function stableSort() { return Array.prototype.sort.call(this, byName); }
function sameText(r, W) {
  // (a reference value's own uniform, made when it is first read: it is given the name of what it reads, as gsKey)
  const RP = W?.ReferenceNode?.prototype, set = RP?.setNodeType;
  if (typeof set === 'function' && !set.gsKey) {
    RP.setNodeType = function (...a) { const out = set.apply(this, a), n = this.node; if (n && !n.name && typeof this.property === 'string') n.gsKey = this.property; return out; };
    RP.setNodeType.gsKey = true;
  }
  const B = r._bindings, P = B && Object.getPrototypeOf(B), f = P?.getSharedBindGroup;
  if (typeof f !== 'function' || f.gsSame) return;
  P.getSharedBindGroup = function (group, ...a) {
    for (const b of group.bindings) if (b.isNodeUniformsGroup && b.uniforms.sort !== stableSort) Object.defineProperty(b.uniforms, 'sort', { value: stableSort, configurable: true, writable: true });
    return f.call(this, group, ...a);
  };
  P.getSharedBindGroup.gsSame = true;
}
// A shader written in the background keeps its own material's maps all the way through. three keeps ONE node for each
// map name (map, roughnessMap...) shared by every material (MaterialNode's cache), and sets its picture to the
// material in hand when it writes a shader and before each thing it draws. A background build (compileAsync, the
// no-wait queue, nowait.js) writes the text a stage at a time and gives the main thread back between, and the
// frames drawn meanwhile leave that node holding another material's picture. The text's last part (which pictures
// get a sampler) then read the other picture: two of Parcel Dash's city blocks, read with a sampler for their own
// smooth picture, had none declared because a car's palette (a tiny nearest-filtered one, which three reads without
// a sampler) was in the node by then; the chip refused the shaders and the blocks were never drawn (Rob's Fold,
// 2026-11-15: buildings missing on a first load). Here, after each give-back, the build's shared reference nodes
// are pointed at its own material and object again, as at its start (scripts/no-wait.cjs, "maps of two kinds").
function ownMaps(W) {
  const P = W.WGSLNodeBuilder?.prototype, f = P?.buildAsync;
  if (typeof f !== 'function' || f.gsOwn) return;
  P.buildAsync = function (yieldFn, ...a) {
    const b = this, give = yieldFn || (() => (self.scheduler?.yield ? self.scheduler.yield() : new Promise(res => requestAnimationFrame(res))));   // (three's own yieldToMain when none is given)
    return f.call(this, async () => {
      await give();
      for (const n of b.nodes) if (typeof n.getValueFromReference === 'function' && typeof n.updateValue === 'function' && n.node) { try { n.updateReference(b); n.updateValue(); } catch (e) { /* (a reference whose object has gone: left as it is) */ } }
    }, ...a);
  };
  P.buildAsync.gsOwn = true;
}
// HDR output: on screens that report a high dynamic range, unless a test turned it off or on (setHdr)
let hdrPick = null;
/** Tests: true or false to pick HDR output before WebGPU starts; null (default): the screen decides. */
export function setHdr(v) { hdrPick = v; }
/** How the WebGPU canvas is set up to show colours past white: 'extended' (HDR), 'standard', '' (WebGL, or not said). */
function canvasMode(r) {
  const ctx = r?.backend?.context ?? r?.backend?.getContext?.(); let c = null;
  try { c = ctx?.getConfiguration?.(); } catch (_) { c = null; }
  return c ? c.toneMapping?.mode || 'standard' : ctx?.getConfiguration ? '' : r?.backend?.parameters?.outputType ? 'extended' : '';
}
/**
 * HDR output, for the reports (phone tour, HDR check): { screen: the browser says the screen has a high dynamic range,
 * phone: Android says it can show HDR (its web view says no either way),
 * on: the WebGPU view draws past white, canvas: how the canvas is set up ('extended', 'standard', ''), why: '' or
 * why it is off }.
 */
export function hdrFacts() {
  let mq = false; try { mq = typeof matchMedia === 'function' && matchMedia('(dynamic-range: high)').matches; } catch (_) { mq = false; }
  const r = gpu?.r, on = !!r?.gsHdr, phone = scr.hdr && scr.ratio > 0, any = mq || phone;
  return { screen: mq, phone, on, canvas: r ? canvasMode(r) : '', why: on ? '' : !any ? 'the screen says it is SDR' : STEER.hdr === false ? 'kept off for this phone' : hdrPick === false ? 'turned off by a test' : !r ? 'WebGPU is not running' : 'the browser has no HDR canvas' };
}
function hdrScreen() { try { return hdrPick ?? (STEER.hdr !== false && typeof matchMedia === 'function' && matchMedia('(dynamic-range: high)').matches); } catch (_) { return false; } }
/**
 * What the WebGPU device says of itself, for the reports (the phone test tour): { vendor, arch (as the browser names
 * them: 'arm', 'valhall'), timing (the chip times its own passes: the timestamp-query feature), f16 (half floats in
 * shaders), subgroups, compat (compatibility mode), fragLists (lists a pixel shader may read: ray tracing needs 4),
 * pixelBytes (bytes a pixel the scene pass may write) }, or null (no WebGPU device now).
 */
export function gpuFacts() {
  const be = gpu?.r?.backend, dev = be?.device; if (!dev) return null;
  const ai = dev.adapterInfo || {}, l = dev.limits || {}, has = n => !!dev.features?.has?.(n);
  return { vendor: String(ai.vendor || ''), arch: String(ai.architecture || ''), timing: !!be.trackTimestamp, f16: has('shader-f16'), subgroups: has('subgroups'), compat: !has('core-features-and-limits'),
    fragLists: Math.min(l.maxStorageBuffersInFragmentStage ?? l.maxStorageBuffersPerShaderStage ?? 0, l.maxStorageBuffersPerShaderStage ?? 0), pixelBytes: l.maxColorAttachmentBytesPerSample || 32 };
}
/** The ready WebGPU setup { r (WebGPURenderer), W (three/webgpu), fx (hd3d-gpu.js) }, or null (not supported, not ready, or WebGL forced for a test). */
export const webgpu = () => pick === 'webgpu' ? gpu : null;

/* ---------- a lost graphics chip ---------- */
// WebGPU can lose its device at any moment: the phone's graphics driver restarts after a fault or a timeout, the
// browser's GPU process crashes, the system takes the chip back. Everything made on it is gone: three stops
// drawing (r._isDeviceLost), and a view kept on it would show its last picture for ever. So (as PlayCanvas and
// Babylon.js do) a new device and renderer are made at once (LOSS.wait later, so a GPU process that is starting
// again has room), and everything is sent to the new chip again: the 3D kits keep every renderer's things apart
// (each view's chain, twins, pictures and shaders say which renderer they were made for), so the next frame on the new
// renderer makes them anew. A view draws nothing while the new device is on its way (gpuMending), and its shaders are built
// anew under a cover (the app pauses a round being played: src/main.js). After LOSS.most losses in one session,
// or if no device comes back, 3D draws with WebGL from then on, as on a phone with no WebGPU. Each loss is
// reported (src/perf.js: kind 'gpu', with the chip and whether it came back).
// Not a loss: a device the app destroys itself (reason 'destroyed'), except for the test lever loseGPU().
const LOSS = { n: 0, last: null, mending: null, wait: 300, most: 3, test: false, quietTill: 0 };
// What was in flight on the lost device fails as it settles: three's error scopes (a pipeline made in the frame the
// device went: "Instance dropped in popErrorScope", left unhandled), buffer reads ("unmapped before mapping was
// resolved"). Those are the loss itself, already told once (src/perf.js): they are not script errors, so they are
// stopped here, from the loss until a few seconds after the new device came (src/perf.js leaves out what is stopped).
const LOST_ERR = /Instance dropped|Device (was )?(destroyed|lost)|unmapped before mapping|external Instance reference|device is lost/i;
if (typeof addEventListener === 'function') addEventListener('unhandledrejection', e => {
  if (performance.now() > LOSS.quietTill && !LOSS.mending) return;
  const r = e.reason, msg = String(r?.message ?? r ?? '');
  if (LOST_ERR.test(msg)) e.preventDefault();
});
// three logs (not throws) what fails the same way: a pipeline built in the background while the device went ("Async
// render pipeline creation failed (...): A valid external Instance reference no longer exists"). Stopped by the same
// rule; everything else three says goes on to the console as before.
let quieted = false;
function quietThree(W) {
  if (quieted || typeof W?.setConsoleFunction !== 'function') return;
  quieted = true;
  const was = W.getConsoleFunction?.() || null;
  W.setConsoleFunction((kind, msg, ...p) => {
    if (kind === 'error' && (LOSS.mending || performance.now() <= LOSS.quietTill) && LOST_ERR.test(String(msg) + ' ' + p.map(String).join(' '))) return;
    // (a pipeline three asked for and the chip refused: three catches it in an error scope of its own and only says so here)
    if (kind === 'error' && /pipeline creation failed/i.test(String(msg))) refused(String(msg).replace(/^(THREE\.)?WebGPURenderer: /, ''));
    if (was) return was(kind, msg, ...p);
    const out = console[kind] || console.log;
    if (p[0]?.isStackTrace) out(p[0].getError(msg)); else out(msg, ...p);
  });
}
const lossFns = new Set();
/**
 * Hear about lost graphics chips: fn({ kind: 'lost', reason, message, n, canvases (the lost renderers' own) }) at once, then
 * fn({ kind: 'back', backend, ms, n }): backend 'webgpu' (a new device), 'webgl' (none came back: 3D draws with WebGL from
 * now on) or 'none' (the browser now refuses this page any 3D, as Chrome does after its graphics process has crashed a few
 * times on it: until the app starts again). Gives a function that stops it.
 */
export function onGpuLoss(fn) { lossFns.add(fn); return () => lossFns.delete(fn); }
const tell = e => { for (const f of [...lossFns]) try { f(e); } catch (err) { console.warn('GPU loss listener', err); } };
/** While a new WebGPU device is being made after a loss: a promise of the new setup (or null: WebGL from now on); else null. */
export const gpuMending = () => LOSS.mending;
/** The losses this session: { n, last: { reason, message, at (ms since the page opened), backend, ms } | null, mending }. */
export const gpuLosses = () => ({ n: LOSS.n, last: LOSS.last && { ...LOSS.last }, mending: !!LOSS.mending });
/** Tests: lose the shared WebGPU device now, as a driver restart would (the app carries on, makes a new one and reports it). False if there is none. */
export function loseGPU() { const d = gpu?.dev; if (!d) return false; LOSS.test = true; d.destroy(); return true; }
// whether a WebGL 2 context can be had now (a throwaway one, given straight back)
function canWebGL() {
  try { const g = document.createElement('canvas').getContext('webgl2'); if (!g) return false; g.getExtension('WEBGL_lose_context')?.loseContext(); return true; } catch (_) { return false; }
}
const REFUSED = { seen: new Set(), most: 6 };
function refused(err) {
  if (!err) return;
  // (one kind of refusal is said once: its message with the numbers in it left out)
  const message = String(err.message || err).replace(/\s+/g, ' ').slice(0, 300), kind = message.replace(/\d+/g, '#').slice(0, 120);
  if (REFUSED.seen.has(kind) || REFUSED.seen.size >= REFUSED.most) return;
  REFUSED.seen.add(kind);
  tell({ kind: 'refused', message });
}
function lostGPU(r, info) {
  if (gpu?.r !== r) return;   // (one already given up: a test that switched to WebGL, a fallback at start)
  if (info?.reason === 'destroyed' && !LOSS.test) return;
  LOSS.test = false;
  const reason = info?.reason === 'destroyed' ? 'test' : String(info?.reason || 'unknown'), message = String(info?.message || '').slice(0, 120);
  const hadCon = !!con, canvases = [r.domElement, con?.r.domElement].filter(Boolean);
  gpu = null; con = null; conLoad = null; conTried = false; gpuLoad = null; if (computeShared) { compute = null; computeShared = false; }
  LOSS.n++; const n = LOSS.n, t0 = performance.now(); LOSS.quietTill = t0 + 5000;
  LOSS.last = { reason, message, at: Math.round(t0), backend: '', ms: 0 };
  console.warn(`WebGPU device lost (${reason}): ${message || 'no message'}; ${n > LOSS.most ? 'drawing with WebGL from now on' : 'making a new one'}`);
  tell({ kind: 'lost', reason, message, n, canvases });
  const mend = LOSS.mending = (async () => {
    if (n > LOSS.most) return null;
    await new Promise(ok => setTimeout(ok, LOSS.wait));
    const G = await prepareGPU();
    if (G && hadCon) await prepareConsoleGPU();
    return G;
  })().catch(() => null).then(G => {
    if (LOSS.mending === mend) LOSS.mending = null;
    const ms = Math.round(performance.now() - t0), backend = G ? 'webgpu' : canWebGL() ? 'webgl' : 'none';
    if (LOSS.n === n) Object.assign(LOSS.last, { backend, ms });
    LOSS.quietTill = Math.max(LOSS.quietTill, performance.now() + 3000);
    if (!G) console.warn(backend === 'webgl' ? 'WebGPU did not come back: 3D draws with WebGL' : 'WebGPU did not come back, and the browser refuses WebGL too: no 3D until the app starts again');
    tell({ kind: 'back', backend, ms, n });
    return G;
  });
}

/* ---------- Classic Console on WebGPU ---------- */
// Console games get a renderer of their own on the same device: a plain 8-bit canvas (no HDR) that draws
// in the screen's colours the way the WebGL Console renderer does (toon3d-gpu.js), and whose size and
// settings never fight the Next Gen renderer's. Made the first time a Console game asks (toon3d.js View).
let con = null, conLoad = null, conTried = false;
/** Gets the Console WebGPU renderer ready (once). Never rejects; resolves to what consoleGPU() returns. */
export function prepareConsoleGPU() {
  if (pick !== 'webgpu') return Promise.resolve(null);
  return conLoad ||= (async () => {
    try {
      const G = await prepareGPU(); if (!G) return null;
      const fx = await import('./toon3d-gpu.js');
      // (outputBufferType: three gives every scene pass the renderer's own kind of picture, 16-bit float unless told, whatever
      // the pass asked for: Console's passes ask for 8 bits, as its WebGL renderer draws, and without this were drawn in
      // twice the bytes, four samples a pixel)
      const r = new G.W.WebGPURenderer({ canvas: document.createElement('canvas'), device: G.r.backend.device, alpha: false, antialias: false, depth: SCREEN_DEPTH.on, ...(CONSOLE_8BIT.on ? { outputBufferType: G.W.UnsignedByteType } : {}) });
      await startRenderer(r);
      if (!r.backend?.isWebGPUBackend || gpu !== G) { r.dispose(); return null; }
      r.gsBackend = 'webgpu'; r.setOpaqueSort(cutLast); r.onDeviceLost = () => { r._isDeviceLost = true; }; freeUnbuilt(r); sendChanged(r); oneWrite(r); fx.setup(r); G.fx.listWalk(r);   // (its device is the Next Gen one's: lostGPU says when it goes)
      return con = { r, W: G.W, fx };
    } catch (e) { console.warn('Console WebGPU did not start:', e); return null; } finally { conTried = true; }
  })();
}
/** The ready Console WebGPU setup { r, W, fx (toon3d-gpu.js) }, or null (no WebGPU, not ready, or WebGL forced for a test). */
export const consoleGPU = () => pick === 'webgpu' ? con : null;
/** A promise to wait for if the Console WebGPU renderer could be had but hasn't been tried yet, else null. */
export const consoleWait = () => (webgpu() && !conTried ? prepareConsoleGPU() : null);

/* ---------- compute only (no drawing): gs.ai Swarm and other number crunching ---------- */
let compute = null, computeShared = false;   // (shared: the 3D renderer's device, so lost with it: lostGPU)
/**
 * A WebGPU device for compute shaders, or null where there's no WebGPU. Shares the 3D renderer's
 * device when WebGPU drawing is already running, else asks for its own (once). Never rejects. Callers keep a CPU
 * version for when this is null or the device is lost.
 */
export function computeDevice() {
  return compute ||= (async () => {
    try {
      const shared = webgpu()?.r?.backend?.device;   // already made for 3D: share it (never load three for this)
      if (shared) { computeShared = true; return shared; }
      if (!await hasWebGPU()) return null;
      const a = await navigator.gpu.requestAdapter(), d = a && await a.requestDevice();
      if (!d) return null;
      d.lost?.then(() => { compute = null; });
      return d;
    } catch (_) { compute = null; return null; }
  })();
}

// A camera cut can retire a render attachment between compileAsync collecting
// a pass and writing its pipeline descriptor. Three drops the GPU record
// on disposal. Keep just the last format while the build references it.
export function keepAttachmentFormats(backend) {
  const utils = backend.utils, lookup = utils?.getTextureFormatGPU;
  const destroy = backend.destroyTexture;
  if (!lookup || !destroy) return;
  const retired = new WeakMap();
  backend.destroyTexture = function (texture, ...args) {
    if (texture.isDepthTexture || texture.isRenderTargetTexture) {
      const format = this.get(texture).format;
      if (format) retired.set(texture, format);
    }
    return destroy.call(this, texture, ...args);
  };
  utils.getTextureFormatGPU = function (texture) {
    return lookup.call(this, texture) ?? retired.get(texture);
  };
}
