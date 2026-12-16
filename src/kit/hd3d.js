// Next Gen 3D kit: modern HD rendering for era:'nextgen' games (see docs/nextgen-3d.md).
//
// Where the Classic Console kit (toon3d.js) is flat cel shading with ink lines, this one is the
// current-generation look: physically based materials (roughness, metalness, normal maps),
// image-based reflections, real-time shadows, HDR lighting with bloom, ambient occlusion,
// MSAA, filmic tone mapping and a colour grade (vignette, grain, lens fringing), plus a GPU
// particle system for sparks, smoke and embers.
//
// One shared WebGL renderer and one post-processing chain draw every Next Gen game (phones only
// allow a few WebGL contexts). A game owns an HDView: a three.js scene + perspective camera. In
// draw(c) it moves things, then calls v.render(c, W, H), which renders the 3D frame into the
// slide's 2D canvas; the game then draws its 2D HUD on top.
//
// Performance: the kit watches frame times and adapts. It first lowers the render resolution
// (down to 55%), then drops a quality tier (ultra: full-size AO + MSAA + reflections -> high:
// half-size AO + MSAA -> medium -> low: no shadows, no AO). Tiers are listed in TIERS below. The starting tier and frame rate come
// from the phone's class (src/kit/speed.js: a top phone starts on ultra at 120 fps), and where a game
// settled is remembered for its next round.
//
// Speed tricks that keep the picture the same:
//  - the 3D canvas is shown directly on the playing card, under the card's 2D canvas (which keeps
//    the HUD), instead of being copied into it every frame. When the 3D canvas moves to another
//    card, the last frame is baked into the old card so it keeps its picture.
//  - bloom, tone mapping and the colour grade run as one final full-screen pass, and the bloom is a
//    small down/up-sampling chain at half resolution and below.
//  - shadow maps are only redrawn when something that casts a shadow (or a light) has moved.
import { timed, PROF, enter, leave, mark } from './prof.js';
import {
  Scene, Color, FogExp2, PerspectiveCamera, HemisphereLight, PointLight, SpotLight, DirectionalLight,
  MeshStandardMaterial, MeshPhysicalMaterial, ShaderMaterial, BufferGeometry, BufferAttribute, Points, AdditiveBlending, NormalBlending,
  CanvasTexture, RepeatWrapping, SRGBColorSpace, NoColorSpace, PCFShadowMap, ACESFilmicToneMapping, AgXToneMapping, NeutralToneMapping, HalfFloatType,
  WebGLRenderTarget, Vector2, Vector3, PMREMGenerator, LinearMipmapLinearFilter, Mesh, BoxGeometry, LinearFilter, AdditiveBlending as ADD,
  OrthographicCamera, PlaneGeometry, MeshBasicMaterial, MeshDepthMaterial, Group, Vector4, DataTexture, RGBAFormat, ShaderChunk,
  LightProbe, CubeCamera, WebGLCubeRenderTarget, Euler, Matrix4, Quaternion, DepthTexture, WebGLCoordinateSystem, Box3, Sphere, UnsignedIntType,
  Data3DTexture, UnsignedByteType, RectAreaLight, DoubleSide, Raycaster, Object3D, Box2, CylinderGeometry, Frustum,
  CustomBlending, OneFactor, OneMinusSrcAlphaFactor, ConstantColorFactor, ZeroFactor,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LUTCubeLoader } from 'three/examples/jsm/loaders/LUTCubeLoader.js';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { LightProbeGenerator } from 'three/examples/jsm/lights/LightProbeGenerator.js';
import { LightProbeGridWebGL } from 'three/examples/jsm/lighting/LightProbeGridWebGL.js';
import { LightBake } from './bake-light.js';
import { SurfaceLight } from './surface-light.js';
import { FixedBounce, fixedRounds } from './fixed-bounce.js';
import { SSRPass } from 'three/examples/jsm/postprocessing/SSRPass.js';
import { HorizontalBlurShader } from 'three/examples/jsm/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/examples/jsm/shaders/VerticalBlurShader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SGSR } from './sgsr.js';
import { SGSR2, SgsrFrame } from './sgsr2.js';
import { netFor } from './gssr-net.js';
import { lookPatch, looksOf, lookSpec } from './looks.js';
import { loading, later, after, pause, built } from './slices.js';
import { surfaceMath, roughMipsMath } from './surface-math.js';
import { run as runJob, canRun as canRunJob } from './jobs.js';
import { copyFrame, webgpu, setGpuPick, prepareGPU, gpuMending, onGpuLoss, loseGPU, gpuLosses, canvasShows, OPAQUE, SEND_CHANGED, ONE_WRITE } from './gpu.js';
import { noWaitFrame, NOWAIT, NOWAIT_STATS } from './nowait.js';
import { TEXTS } from './texts.js';
import { packing } from './pack.js';
import { ONE_SUBMIT, flushGPU, sendEarly } from './submit.js';
import { steerFor } from './steering.js';
import { traceDrew, traceMay, traceOff, traceLostChip, traceAgain } from './trace-guard.js';
import { SLIM, isSlim, meshBytes, SKIN_POOLED } from './slim.js';
import { makeRenderer } from './renderer.js';
import { detachPasses, releaseScene } from './scene-release.js';
import { LensDrops, DROPS_HEAD, DROPS_GLSL, DROPS_N } from './lens-drops.js';
import { BLOOM, BLOOM_OVER_GLSL, FLARE_GLSL, STREAK_TAPS, starPlan, starGlsl, STAR_HOT_GLSL } from './bloom.js';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { Occlusion } from './occlusion.js';
import { ShadowTiles, TILES } from './shadow-tiles.js';
import { LampPool, lampLightAt } from './lamps.js';
import { binCapsules } from './sunmask.js';
import { Caustic } from './caustics.js';
import { SOLID_LEAVES, solidLevels, fitSolidRungs, LEAF_PX } from './models/solid-cards.js';
import { OCC_BIT, occludeFrame, hideNow, showAll, copiesHidden, occlusionNow, depthBack, occludeDrop, DepthMeter } from './occlude.js';
import { DetailMesh, retireDetail, DETAIL, clustersFor, clustersNow, canCluster, partsOf, cutTwin, cutUpdate, headsOf, drawnOf, levelsFor, levelGeometry, frame as detailFrame, tick as detailTick, stats as detailStats, drawnTris } from './detail.js';
import { ownOnDraw } from './cleanup.js';
import { linksFor } from './links.js';
import { LOOKS as MOODS } from './look-presets.js';
import { reliefOf, reliefNews, noteHeight, relief as makeRelief, isRock, hasBumps } from './relief.js';
import { eachThing, eachShown, thingsOf, BODY_BIT, BODY_LAYER } from './scene-list.js';
import { stillFrame, stillOff, stillStats } from './still.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { power } from './power.js';
import { heat } from './heat.js';
import { hdrShown, hdrRoom } from './screenrate.js';
import { lensFrame, afTake, AF_LOG } from './lens.js';
import { DS, measured, resetSize, fromPixels } from './detail-size.js';
import { FADE, FADING, fadeStep, fadeAheadList, fadeSceneParts, endSceneFades, glTwins, hookGL, twinList, fadingCount } from './lod-fade.js';
import { ORIGIN, ORIGIN_U, ORIGIN_SET, ORIGIN_GLSL, follow as originFollow } from './origin.js';
import { poseOrigin } from './pose-origin.js';
import { BOX as FIELD_BOX } from './field.js';
import { MIRROR, mirrorCamera, mirrorCam, depthOf } from './mirror.js';
const MIR_CC = new Color();
import { memory } from './memory.js';
import { getready, waitsOn } from './getready.js';
import { speed, phoneClass, computer, fpsFor, stepDown, stepUp, holdRound, settle, settledFor, qualityVerdict } from './speed.js';
import { desktop, handheld } from '../desktop.js';

export * as THREE from 'three';

const rbs = new Map();
/** A bevelled box w x h x d with corner radius r (cached): real highlights on every edge. */
export function rbox(w, h, d, r = Math.min(w, h, d) * .2) {
  const k = [w, h, d, r].join();
  // (a level's worth of new sizes adds up: while a card loads they are made a few a frame, slices.js)
  if (!rbs.has(k)) { pause('Models'); rbs.set(k, new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) * .999)); built(); }
  return rbs.get(k);
}

/* ---------- quality tiers ---------- */
// px: most pixels rendered per frame before scaling up; shadow: shadow map size (0 = off);
// lights: how many nearby lamps get a real light (the rest just glow); ssr: screen-space reflections on
// the surfaces a game marks with v.reflect(); contact: soft contact shadows size; ao: screen-space ambient
// occlusion, worked out at this fraction of the picture's size (0 = off; half size costs a quarter); msaa: multisample count (0 = a cheap edge smoothing in the final pass instead);
// bloom: bloom resolution scale. 2x MSAA (not 4x) costs phone GPUs far less memory traffic, and the
// time saved goes into more pixels.
export const TIERS = [
  { name: 'low', px: .5e6, shadow: 0, lights: 2, ao: 0, msaa: 0, bloom: .5, ssr: false, contact: 0, relief: 0, ground: 0 },
  { name: 'medium', px: .85e6, shadow: 512, lights: 3, ao: 0, msaa: 0, bloom: .5, ssr: false, contact: 128, relief: 60000, ground: 1 },
  { name: 'high', px: 1.3e6, shadow: 1024, lights: 4, ao: .5, msaa: 2, bloom: .5, ssr: false, contact: 256, relief: 150000, ground: 2 },
  { name: 'ultra', px: 2e6, shadow: 1024, lights: 4, ao: 1, msaa: 2, bloom: .5, ssr: true, contact: 256, relief: 300000, ground: 3 },
];
// (relief: the triangles real surface detail may draw a frame, 0 = its meshes draw flat: see HD.reliefPx; ground: real bumps on a
// gs.outdoors Land near the camera, ground-relief.js RING_TIERS, 0 = none: see HD.groundRelief)
// Where a phone starts: top phones (Fold 8, recent iPhone Pro) on high, others on high or medium.
// Play never climbs above high on a phone (Rob, 2026-11-10: the Fold got hot and throttled in every 3D game on
// ultra, and then stuttered). Ultra stays for HD.force (tests, screenshots, the frame lab's A/B).
// A computer (the Mac and Windows app, src/desktop.js) starts where a phone of its class does and draws a tier's
// pixels as a phone does; it doesn't heat up in a hand, so it may climb to ultra, but only when the chip's own
// times show room (mayClimb): on a 60 Hz screen frames that keep up say nothing about how much more the chip could
// take. A tier above the start saved by a game (settle) is only taken up again when it was climbed to that way
// (startTier). (It used to start a 'top' computer on ultra with half as many pixels again in each tier: Rob's
// MacBook Air M5, 2026-11-13, played Long Shadow at 47 fps with 537 stutters a minute where the Fold 8 keeps 60;
// with that fixed it still started on ultra, as the game had settled there the run before, 2026-11-14.)
// (mid starts on medium: Rob's friend's Pixel 10a, a Mali-G715, drew the engine's Hall at 38 frames a second on high,
// 2026-11-14, and the phone performance report had its Next Gen games at 54 to 58 with 7% of frames slow; it climbs to
// high by itself where the frames show room)
const START = { top: 2, mid: 1, low: 1 };
// (a games handheld, src/desktop.js: a 'top' one, a ROG Ally, plays as a computer, up to ultra; a 'mid' one, a Steam
// Deck, runs on a battery in the hands with about a top phone's graphics: it is held to high as a phone is, and climbs as one)
const PC = !!desktop && (!handheld || handheld.klass === 'top');
const CAP = PC ? 3 : 2;
/**
 * The tier a game starts on (pure: tests). saved: where it settled last time (speed.js settledFor), cls: the
 * phone's class, computer: the Mac and Windows app. A computer's saved tier above its class's start only counts
 * with room: true (climbed to while the chip's own times showed room); else it starts at the class's start.
 */
export function startTier(saved, cls, computer) {
  const start = START[cls] ?? 2, t = Math.min(computer ? 3 : 2, saved?.tier ?? start);
  return computer && t > start && !saved?.room ? start : t;
}
/**
 * The highest tier between rounds (pure: tests), before the heat plan's: a phone's is high, medium while hot. A computer
 * may reach ultra, but warm (a fanless laptop under minutes of 3D: src/kit/power.js) or on a laptop's battery it plays
 * as a phone does.
 */
export function capFor(computer, isHot, onBattery) {
  if (computer && !isHot && !onBattery) return 3;
  return isHot ? 1 : 2;
}
/** May a game climb from this tier (pure: tests)? A phone may (up to CAP); a computer above its class's start only with room (the chip's times say so). */
export const mayClimb = (tier, cls, computer, room) => !computer || tier < (START[cls] ?? 2) || !!room;
// While the phone is warm or hot (src/kit/power.js), and for a minute after it cools, games draw one tier
// lower (from the next round: a tier change rebuilds shaders) and at most the first resolution step (now).
// The same a little before it gets warm, where the heat model (heat.js) sees it coming at full quality (heat.ahead),
// so the phone never gets as far as slowing itself down; and between rounds a game draws no higher than the tier
// the model says the phone can hold for as long as it is played (heat.cap), so it doesn't climb to one it would
// only have to give up again.
// The same while the phone is short of memory (src/kit/memory.js: low or critical), as a lower tier and
// a smaller picture keep fewer and smaller render targets; critical also takes the second resolution step.
const HOT_HOLD = 60000;
let hotAt = -1e9;
function hot(now = performance.now()) { if (power.heat >= 1 || heat.ahead || memory.level >= 2) hotAt = now; return now - hotAt < HOT_HOLD; }
// Resolution moves in a few fixed steps (each step reallocates the render targets, so it must be
// rare): drop a step after two slow windows of ~45 frames, climb back after ~6 s at full speed, and
// never climb back above a step that already proved too slow (for 30 s, longer each time a climb fails).
// A game starts at the tier and step it settled on last time. Tiers change the same way, but only
// between rounds (applyTier).
// The frame budget follows the game's frame rate (8.3 ms at 120 fps, 16.7 at 60, 33 at 30). At 120
// fps a struggling game first gives up a little resolution, then drops to 60 fps at full resolution
// (keeping the picture); at the lowest tier and resolution it can drop to 30.
// The steps are fine ones (about 8% of each side: until 2026-11-22 they were 1, .85, .7, .55, twice as far apart), so a
// game that is a little over its frame gives up a little: GSSR's history is the final picture's size and carries on
// through a step (sgsr2.js SgsrFrame), so a step is a few pixels fewer to gather from and no longer a picture started
// again. A slow game takes one step, or two at once where the chip's own time says one would not be enough (lvlDown);
// a climb is one at a time. L_HOT: where a hot phone's round is held and a new tier starts (the old first step);
// L_TIGHT: where a round goes when the phone is critically short of memory (the old second).
const LEVELS = [1, .92, .85, .77, .7, .62, .55], L_HOT = 2, L_TIGHT = 4;
/**
 * How many resolution steps a slow game takes from step lvl (pure: tests): one, or two where the chip's time a frame
 * (g, ms; null where it doesn't say) is so far over the budget that one step's pixels would not bring it under.
 * Where the chip doesn't say, two: the frames are late and nothing says by how much.
 */
export function lvlDown(lvl, g, budget) {
  const last = LEVELS.length - 1; if (lvl >= last) return 0;
  if (lvl + 1 >= last) return 1;
  return g == null || g * (LEVELS[lvl + 1] / LEVELS[lvl]) ** 2 > budget ? 2 : 1;
}
// Most pixels in the final picture once a game has stepped down (about a phone screen's worth; see draw()). On a
// computer, from the first frame: a Retina window is three to six times a phone screen's pixels, and the effects
// after the upscaler (bloom, motion blur, the finish) cost by the final picture's size, whatever the 3D's own is.
const OUT_PX = 2.4e6;
// The final picture follows the 3D's own size: the upscaler makes at most UPS[0] times the 3D's size each way (four
// pixels from one: past that it has too little to go on and the picture breaks up), and the screen stretches the
// rest. Its pass costs by the pixels it makes, whatever the 3D's own size is, so a resolution step used to leave
// it as it was: Long Shadow on Rob's Fold, unfolded and hot (2026-11-14), ended at 486 x 311 blown up four times
// to 1937 x 1239, the upscaler 5.9 ms of the chip's 11.6 a frame and the scene 3.0, at 46 frames a second, and it
// "looked weird". Now the final picture shrinks with the 3D, and it has steps of its own (Q.out: 2, 1.7 and 1.45
// times the 3D's size) that a slow game takes before the 3D gives up pixels, while the upscaler and the copy to
// the screen take a real share of the chip's frame (pickSize). The 3D's own picture is never under MIN_PX (or the
// tier's pixels, where those are fewer): below that a game is easier to read at a lower tier, or frame rate, than
// at fewer pixels still.
const UPS = [2, 1.7, 1.45], MIN_PX = .4e6, OUT_SHARE = .25, DS_MOST = 2.5, DS_FROM = .9, DSR = { n: 0, busy: false };
/**
 * The sizes a frame is drawn at (pure: tests). cw, ch: the screen's pixels (the card's); px: the tier's; lvl: the
 * resolution step (LEVELS); out: the final picture's step (UPS); capped: the final picture held to OUT_PX (a game
 * that has stepped down, a computer). { pw, ph }: the 3D's own size; { fw, fh }: the final picture's, which the
 * upscaler makes and the screen stretches.
 */
export function frameSizes(cw, ch, px, lvl = 0, out = 0, capped = false) {
  let fw = cw, fh = ch;
  if (capped && fw * fh > OUT_PX) { const k = Math.sqrt(OUT_PX / (fw * fh)); fw = Math.round(fw * k); fh = Math.round(fh * k); }
  const q0 = Math.min(1, Math.sqrt(px / (fw * fh))), q = Math.max(q0 * LEVELS[lvl], Math.min(q0, Math.sqrt(MIN_PX / (fw * fh))));
  const pw = Math.max(16, Math.round(fw * q)), ph = Math.max(16, Math.round(fh * q)), most = UPS[out];
  if (fw > pw * most) { fh = Math.round(fh * pw * most / fw); fw = Math.round(pw * most); }
  return { pw, ph, fw, fh };
}
/**
 * Which size a slow game held up by the chip gives up next (pure: tests): 'out' the final picture, 'lvl' the 3D's
 * own, or null (neither would get smaller). g: the chip's ms a frame (null where it doesn't say); parts:
 * HD.info.gpuParts. The final picture first while its passes (upscale, show) take OUT_SHARE of the chip's frame
 * and at least a millisecond; where the chip doesn't say, while it is over one and a half times the 3D's size.
 */
export function pickSize(cw, ch, px, lvl, out, g, parts) {
  const now = frameSizes(cw, ch, px, lvl, out, lvl + out > 0 || desktop);
  // (the 3D's own: two of its fine steps, the most a slow game takes at once: near its floor one alone may be too little to count)
  const o = out < UPS.length - 1 ? frameSizes(cw, ch, px, lvl, out + 1, true) : null, l = lvl < LEVELS.length - 1 ? frameSizes(cw, ch, px, Math.min(LEVELS.length - 1, lvl + 2), out, true) : null;
  const canOut = !!o && o.fw * o.fh < now.fw * now.fh * .9, canLvl = !!l && l.pw * l.ph < now.pw * now.ph * .9;
  if (!canOut || !canLvl) return canOut ? 'out' : canLvl ? 'lvl' : null;
  if (g != null && parts) return (parts.upscale || 0) + (parts.show || 0) >= Math.max(1, g * OUT_SHARE) ? 'out' : 'lvl';
  return now.fw > now.pw * 1.5 ? 'out' : 'lvl';
}
// A climb that turns out too slow again soon after doubles how long the step it fell back to holds
// (30 s, 1, 2, 4 min), so a game that's on the edge doesn't keep stuttering every half a minute.
const HOLD = 30000, HOLD_MAX = 240000;
const Q = { gsum: 0, gcnt: 0, gmax: 0, tier: 2, lvl: 0, out: 0, outCeil: 0, cw: 0, ch: 0, sum: 0, cnt: 0, late: 0, slow: 0, fast: 0, lastT: 0, ceil: 0, ceilT: 0, tierCeil: 3, capNow: CAP, force: null, game: undefined, easy: 0, fpsT: 0, hold: HOLD, upT: -1e9, fpsHold: 60000, fpsUpT: -1e9, fx: {}, fxLast: [], room: false, wantRoom: false };
// Effects that step down by their own cost (Rob's pick 3 of 2026-11-13). Before a slow game gives up
// resolution, the effect that costs the chip most (by the GPU's own time for each pass, HD.info.gpuParts)
// is drawn smaller: each has sizes (FXS), and only the size of its pictures changes, so no shader is built
// again mid-round. One is stepped only while it takes a real share of the chip's frame (FX_SHARE, and at
// least FX_MS). Where the chip doesn't say (WebGL, phones without timestamps) each effect in use gives one
// step, in FX_ORDER, before the resolution does. Climbing back is the other way round: once the resolution
// is full again, the last effect stepped down comes back first. Where a game settles is kept with its tier
// and resolution.
const LAMPS_FAR = 140;   // (m: the lamp list's grid reaches 160 m round the camera, hd3d-gpu-lamps.js GN * CELL / 2)
const FXS = { ao: [1, .7, .5], bloom: [1, .7, .5], reflections: [1, .7, .5], 'volumetric light': [1, .7, .5], 'light shafts': [1, .7, .5], 'sun mask': [1, .7, .5], 'bounce light': [1, .7, .5] };
// Which to step is a rate-distortion choice, as a video encoder makes one (Rob's pick 8 of 2026-11-15): the chip time a
// step saves for the picture it costs. FX_SEEN is what each step costs the picture, measured on eight test scenes on
// WebGPU with the camera still (scripts/detail-test, each effect at .7 and .5 against its full size, as a share of the
// difference between two full-size frames a moment apart: 0 is lost in that, 1 is as much again). Bloom's smaller
// sizes showed plainly where it is strong (the hall's lamps, the embers: 1.7 to 2.4 at .7, 6.6 to 9.6 at .5); every
// other effect's were lost in the frame-to-frame difference everywhere. So bloom, the cheapest, steps last.
// (bounce light: the radiance cascades' probes further apart, 8 pixels to 11 and 16, measured the same way on the cascades page's
// room, 240 x 320: 5.6 and 11.8. It shows, nearly as bloom does, so it steps late)
const FX_SEEN = { ao: [0, .05, .1], bloom: [0, 2, 8], reflections: [0, .05, .1], 'volumetric light': [0, .05, .1], 'light shafts': [0, .05, .1], 'sun mask': [0, .05, .1], 'bounce light': [0, 6, 12] };
const FX_SEEN_MIN = .25;   // (a step that shows nothing measurable still counts as this much: saved time decides between those)
const FX_ORDER = ['ao', 'reflections', 'sun mask', 'volumetric light', 'light shafts', 'bounce light', 'bloom'];   // (without the chip's times: by the same measure, the costliest that shows least first)
const FX_SHARE = .12, FX_MS = .5;
let fxOn = new Set();   // the effects the last frame drew (the frame sets it)
const FX_FRAME = new Set();   // (the one a frame fills: not a new one a frame)
const fxFrame = () => { FX_FRAME.clear(); return fxOn = FX_FRAME; };
/** This effect's size now (1: as the tier has it). */
const fxK = name => Q.force != null && !Q.fxPin ? 1 : FXS[name][Q.fx[name] | 0] ?? 1;
/**
 * Which effect to draw smaller next (the most chip time saved for the picture lost), or null (pure: tests). on: the effects the last frame drew (a Set);
 * steps: { name: steps taken }; g: the chip's ms a frame (null where it doesn't say); parts: HD.info.gpuParts.
 */
export function pickEffect(on, steps, g, parts) {
  let best = null, most = 0;
  if (g != null && parts) {
    for (const k of on) {
      const ms = parts[k] || 0, i = steps[k] | 0, sz = FXS[k];
      if (!sz || i >= sz.length - 1 || ms < Math.max(FX_MS, g * FX_SHARE)) continue;
      // (an effect's time goes with its pictures' area: the step from size a to b saves ms (1 - (b/a)^2))
      const saved = ms * (1 - (sz[i + 1] / sz[i]) ** 2), cost = Math.max(FX_SEEN_MIN, (FX_SEEN[k]?.[i + 1] ?? 1) - (FX_SEEN[k]?.[i] ?? 0)), v = saved / cost;
      if (v > most) { best = k; most = v; }
    }
  } else for (const k of FX_ORDER) if (on.has(k) && !(steps[k] > 0)) { best = k; break; }
  return best;
}
/** The slow verdict, GPU-bound: step down the effect that costs most (g: the chip's ms a frame, or null). False if none fits. */
function fxDown(g) {
  const best = pickEffect(fxOn, Q.fx, g, HD.info.gpuParts);
  if (!best) return false;
  Q.fx[best] = (Q.fx[best] | 0) + 1; Q.fxLast.push(best); return true;
}
function fxUp() { const k = Q.fxLast.pop(); if (!k) return false; Q.fx[k] = Math.max(0, (Q.fx[k] | 0) - 1); if (!Q.fx[k]) delete Q.fx[k]; return true; }
const fxSaved = () => Object.keys(Q.fx).length ? { ...Q.fx } : null;
// The budget governor (the open-city plan's step 3, 2026-11-29). What a game's own world can let go of, before its picture
// does: a kit (or the game) names a part it can thin, shed(name, { steps, kind, set, cost }), HDView.shed. On a slow window
// the quality steps thin one of them by a step before an effect is drawn smaller, the resolution drops, the tier waits for
// the next round or the frame rate drops to 30; on fast windows what was thinned comes back last first, after the effects
// and before the tier climbs. kind says whose time it is: 'cpu' (the main thread's: people, traffic), 'chip' (the graphics
// chip's: far lamps, shadow casters) or 'both' (rain: a loop over its drops, then their overdraw). Held up by the CPU (the
// chip's own times show room) only a cpu or both part can give, where before nothing could but the tier or 30; held up by
// the chip, a chip or both part; where the chip doesn't say (WebGL, a chip without timestamps), any. Of those that fit, the
// one whose cost() (its ms a frame now) is most goes first, else the first named; a cost of 0 has nothing to give now. set(step) is called with 0 (all of it)
// to steps (as thin as it goes), between frames; a new game starts every part at 0. Each part is the kit's to free
// (the handle's remove()) when what it thins goes.
const SHEDS = [], SHED_LAST = [];
/** Names a part the quality steps may thin before the picture (above). Returns { at (its step now), remove() }; a second part of the same name replaces the first. */
export function shed(name, { steps = 1, kind = 'both', set = null, cost = null } = {}) {
  for (let i = SHEDS.length; i--;) if (SHEDS[i].name === name) dropShed(SHEDS[i]);
  const s = { name: String(name), steps: Math.max(0, steps | 0), kind: kind === 'cpu' || kind === 'chip' ? kind : 'both', set, cost, at: 0 };
  SHEDS.push(s);
  return { get at() { return s.at; }, get name() { return s.name; }, remove: () => dropShed(s) };
}
function dropShed(s) { const i = SHEDS.indexOf(s); if (i >= 0) SHEDS.splice(i, 1); for (let j = SHED_LAST.length; j--;) if (SHED_LAST[j] === s) SHED_LAST.splice(j, 1); }
/** Which part to thin next (pure: tests): list of { name, steps, kind, at, cost? }; by: 'cpu' (the CPU holds the frames up), 'chip', or null (the chip doesn't say). Null when none fits. */
export function pickShed(list, by) {
  let best = null, most = -1;
  for (const s of list) {
    if (!(s.at < s.steps) || (by === 'cpu' && s.kind === 'chip') || (by === 'chip' && s.kind === 'cpu')) continue;
    let c = 0; if (typeof s.cost === 'function') { try { c = +s.cost() || 0; } catch { c = 0; } if (c <= 0) continue; }   // (a cost of 0: nothing to give now, as rain on a dry day)
    if (c > most) { best = s; most = c; }
  }
  return best;
}
const shedSet = s => { try { s.set?.(s.at); } catch (e) { console.warn(`3D: thinning ${s.name} failed`, e); } };
function shedDown(by) { const s = pickShed(SHEDS, by); if (!s) return false; s.at++; SHED_LAST.push(s); shedSet(s); return true; }
function shedUp() { const s = SHED_LAST.pop(); if (!s) return false; s.at = Math.max(0, s.at - 1); shedSet(s); return true; }
function shedReset() { SHED_LAST.length = 0; for (const s of SHEDS) if (s.at) { s.at = 0; shedSet(s); } }
// a new game is on screen: start from where it settled last time, or from the phone's class
// (and the resolution step it settled on, so a round doesn't start too sharp, stutter and step down again)
function startGame(def) {
  if (Q.held) { holdRound(null); Q.held = false; }
  Q.game = def; let s = settledFor(def?.id);
  Q.tier = startTier(s, phoneClass(), PC); Q.room = !!s?.room;
  if (s?.tier != null && Q.tier < Math.min(CAP, s.tier)) s = null;   // (a saved tier not taken up: its resolution and effects were for that tier)
  Q.lvl = Math.min(LEVELS.length - 1, s?.lvl ?? 0); Q.ceil = Q.lvl; Q.ceilT = performance.now(); Q.tierCeil = 3;
  Q.out = Math.min(UPS.length - 1, s?.out | 0); Q.outCeil = Q.out;
  Q.sum = Q.cnt = Q.late = Q.slow = Q.fast = Q.easy = Q.gsum = Q.gcnt = Q.gmax = 0; Q.lastT = 0; Q.want = null; Q.hold = HOLD; Q.upT = -1e9; Q.fpsHold = 60000;
  Q.fx = {}; Q.fxLast = []; Q.fxPin = false; resetSize(); shedReset();
  for (const k of FX_ORDER) { const n = Math.min(FXS[k].length - 1, s?.fx?.[k] | 0); if (n > 0) { Q.fx[k] = n; for (let i = 0; i < n; i++) Q.fxLast.push(k); } }
}
// WebGPU timestamps: three times every pass on the GPU, the picture's and the compute passes' (GPU particles,
// culling), and a read brings back all of them since the last read. Its own answer is only the last frame's draw
// passes (with two or three frames between reads the rest were dropped), so the passes are added up here, both
// kinds, and divided by the frames drawn since: the GPU's time for a frame. (One read at a time: the answer comes
// back a frame or two later.)
// HD.info.gpuParts says where that time went, by what each pass is for: { scene (the game's things), shadows (the
// shadow maps), ao, bloom, reflections, 'volumetric light', 'light shafts', 'sun mask' (finer sun shadows), 'bounce light', lamps (every lamp on the lit pixels), 'depth of field',
// 'motion blur', 'screen effects' (gs.fx3d's), finish (under an upscaler: the small picture finished, with the
// ambient occlusion and bloom laid on, graded and tone mapped), upscale (SGSR's own passes), effects (the other passes
// drawn into pictures of their own), show (the last pass, onto the screen), compute }, in
// milliseconds a frame. three tells its inspector as each pass begins (the name its time comes back under,
// what is drawn and into which picture, the compute list sent), and partOf() files it.
// HD.info.gpuSteps: the same for the steps inside a part, where its pictures name them (rt.gsStep): GSSR's, as
// { 'upscale:motion' (each pixel's motion and depth clip), 'upscale:flicker' (the flicker hold's brightness history),
// 'upscale:cut' (the cut check's one pixel), 'upscale:blend' (the full-size pass) }. They add up to the part, and nothing steers by them: the tour's GSSR runs tell them.
// A phone clocks its chip down until the work fills the time it is given (the Fold 8, 2026-11-22: the same frame
// 6.6 ms drawn 120 times a second, 12.6 ms at 60, 20.8 ms at 30), so these times say how busy the chip is kept, not
// how fast it could be: docs/engine-traps.md, "The chip's times on a phone".
// The chip can't take longer over its frames than the frames take to come: a chip whose times say it does is
// timing something else. Apple's (the Mac app, Rob's MacBook Air M5, 2026-11-13) take each pass's start and end at
// stage boundaries, so a chain of passes overlap (the next one's vertices start while the last is still drawing)
// and added up they came to 225 ms a frame, bloom's chain of small passes 66 ms of it, while the frames came every
// 16.7 ms. Each read is checked against the time its frames took; after BAD of the last 10 reads don't fit, the
// chip's times are left alone for the rest of the session (HD.info.gpuOff: null, as on WebGL, and the quality
// steps, the effects' sizes and the gas go by frame times). Twice the frames' time (and 2 ms) is let by: a
// software chip (the tests' SwiftShader) works on several threads, so its times run past its frames now and then
// (up to 3.7x, 2026-11-13).
export const chipFits = (gpuMs, wallMs) => !(gpuMs > wallMs * 2 + 2);
const BAD = 6;
const GT = { n: 0, busy: false, at: 0, fits: [] }, PARTS = new Map(), PSTEPS = new Map();
function partOf(o, rt) {
  if (rt?.gsPart) return rt.gsPart;   // (a picture marked by who made it: the bloom's, the upscaler's)
  if (o?.isScene) return o.name.startsWith('Shadow Map') ? 'shadows' : 'scene';   // (three names the scene so while it draws a shadow map)
  const n = o?.material?.name || '';
  return n === 'GTAO' ? 'ao' : n === 'SGSR2 out' ? 'show' : n.startsWith('SGSR') ? 'upscale' : n === 'Shadow map copy' ? 'shadows' : n.startsWith('SSRNode') ? 'reflections' : n === 'SSGI' ? 'bounce light' : rt ? 'effects' : 'show';
}
function gpuParts(r) {
  const ins = r.inspector; if (!ins || ins.gsParts) return; ins.gsParts = true;
  const was = ins.beginRender, wasC = ins.beginCompute;
  ins.beginRender = function (uid, scene, camera, rt) {
    if (PARTS.size > 4096) { PARTS.clear(); PSTEPS.clear(); }
    const part = partOf(scene, rt); PARTS.set(uid, part); if (rt?.gsStep) PSTEPS.set(uid, part + ':' + rt.gsStep);
    return was?.call(this, uid, scene, camera, rt);
  };
  ins.beginCompute = function (uid, nodes) { if (PARTS.size > 4096) PARTS.clear(); PARTS.set(uid, nodes?.gsPart || 'compute'); return wasC?.call(this, uid, nodes); };
}
// The code's time in three's own renders, by part (prof.js, while the frame lab or the test scenes report is on): each
// render three starts is a span, the scene's, a shadow map's or a pass's, of its own time without the renders it starts
// (a scene's shadow maps are drawn from inside it), and so is each compute list sent. (Rob's Fold, 2026-11-13: the
// square's 300 people of a skeleton each took 26 ms of the engine's code a frame, and nothing said where.)
const CODE = { scene: '3D: scene pass', shadows: '3D: shadow maps' }, OPEN = [];
function codeParts(r) {
  const ins = r.inspector; if (!ins || ins.gsCode) return; ins.gsCode = true;
  const b = ins.beginRender, f = ins.finishRender, bc = ins.beginCompute, fc = ins.finishCompute;
  // (the depth to close back to is kept for each render, so PROF turned on or off half way through one closes nothing else)
  const open = name => { if (OPEN.length > 64) OPEN.length = 0; OPEN.push(PROF.on ? mark() : -1); if (PROF.on) enter(name); }, shut = () => { const m = OPEN.pop(); if (m >= 0) leave(m); };
  ins.beginRender = function (uid, scene, camera, rt) { open(CODE[partOf(scene, rt)] || '3D: passes'); return b.call(this, uid, scene, camera, rt); };
  ins.finishRender = function (uid) { try { return f.call(this, uid); } finally { shut(); } };
  ins.beginCompute = function (uid, nodes) { open('3D: compute'); return bc.call(this, uid, nodes); };
  ins.finishCompute = function (uid) { try { return fc.call(this, uid); } finally { shut(); } };
}
function gpuTime(r) {
  codeParts(r);
  GT.n++;
  const be = r.backend;
  if (!be?.trackTimestamp || HD.info.gpuOff) return;
  gpuParts(r);
  if (GT.busy) return;
  const n = GT.n, by = {}, steps = {}, now = performance.now(), wall = GT.at ? (now - GT.at) / n : 0;
  GT.n = 0; GT.busy = true; GT.at = now;
  // (a read that brought nothing new leaves three's list as it was: its frames list is a new one after each real read)
  const read = type => {
    const pool = be.timestampQueryPool?.[type], was = pool?.frames;
    if (!pool) return 0;
    return r.resolveTimestampsAsync(type).then(() => {
      let s = 0;
      if (pool.frames !== was) for (const [uid, ms] of pool.timestamps) {
        const part = PARTS.get(uid) || (type === 'compute' ? 'compute' : 'effects'), step = PSTEPS.get(uid); PARTS.delete(uid); PSTEPS.delete(uid);
        if (ms > 0 && ms < 1000) { s += ms; by[part] = (by[part] || 0) + ms; if (step) steps[step] = (steps[step] || 0) + ms; }
      }
      return s;
    });
  };
  Promise.all([read('render'), read('compute')]).then(([draw, comp]) => {
    if (!(draw > 0)) { GT.n += n; GT.at = now - wall * n; return; }   // nothing read: those frames count towards the next read
    const f = (draw + comp) / n;
    if (wall > 0 && wall < 250) {
      GT.fits.push(chipFits(f, wall)); if (GT.fits.length > 10) GT.fits.shift();
      if (GT.fits.filter(x => !x).length >= BAD) { chipOff(); return; }
    }
    HD.info.gpuMs = f; HD.info.gpuCompute = comp / n; heat.chip(f);   // (the heat model's load: heat.js)
    for (const k in by) by[k] /= n; HD.info.gpuParts = by;
    for (const k in steps) steps[k] /= n; HD.info.gpuSteps = steps;
    if (f < 100) { Q.gsum += f; Q.gcnt++; if (f > Q.gmax) Q.gmax = f; }
  }, () => {}).finally(() => { GT.busy = false; });
}
function chipOff() {
  const I = HD.info; I.gpuOff = true; I.gpuMs = I.gpuParts = I.gpuSteps = null; I.gpuCompute = 0; Q.gsum = Q.gcnt = 0;
  console.warn('3D: the graphics chip\'s own times don\'t fit its frames here; the quality steps go by frame times');
}
// The quality steps' own record, for the frame lab's report (Rob's MacBook Air M5, 2026-11-14: Long Shadow stuttered
// for 26 s before anything was stepped down, and the report couldn't say why): each window of frames (performance.now(),
// its average gap in ms, frames a refresh or more late, the verdict, what was done about it), the last 400, and the
// frames not counted and why (pinned: HD.force; long: a gap of 100 ms or more; warming: drawn under the loading screen).
const STEPS = { log: [], off: { pinned: 0, long: 0, warming: 0 } };
function stepped(t, a, late, v, was) {
  let did = '';
  if (Q.out !== was.out) did = `final picture ${UPS[was.out]}x to ${UPS[Q.out]}x the 3D's size`;
  else if (Q.lvl !== was.lvl) did = `resolution ${Math.round(LEVELS[was.lvl] * 100)}% to ${Math.round(LEVELS[Q.lvl] * 100)}%`;
  else if (SHED_LAST.length > was.shed) { const k = SHED_LAST[SHED_LAST.length - 1]; did = `${k.name} thinned (${k.at} of ${k.steps})`; }
  else if (SHED_LAST.length < was.shed) did = `${was.shedName} back`;
  else if (Q.fxLast.length > was.fx) did = `${Q.fxLast[Q.fxLast.length - 1]} smaller`;
  else if (Q.fxLast.length < was.fx) did = 'an effect back';
  else if (Q.want != null && Q.want !== was.want) did = `${TIERS[Q.want].name} wanted (from the next round)`;
  else if (Q.game && fpsFor(Q.game) !== was.fps) did = `${Math.round(fpsFor(Q.game))} fps`;
  else if (v === 'slow') did = Q.slow ? 'waits for a second slow window' : Q.want != null ? `${TIERS[Q.want].name} waits for the next round` : 'nothing left to step down';
  else if (v === 'ok') did = 'holds';
  else if (v === 'fast') did = Q.fast ? `${Q.fast} fast in a row` : Q.lvl === 0 && !Q.fxLast.length && Q.tier < CAP && !mayClimb(Q.tier, phoneClass(), PC, false) ? `stays on ${TIERS[Q.tier].name} (the chip's own times show no room)` : 'nothing to step up';
  STEPS.log.push({ t: Math.round(t), avg: +a.toFixed(1), late, v, did }); if (STEPS.log.length > 400) STEPS.log.shift();
}
function adapt(gap) {
  if (Q.force != null) { STEPS.off.pinned++; return; }
  if (!(gap > 0 && gap < 100)) { if (gap >= 100) STEPS.off.long++; return; }
  const fps = Q.game ? fpsFor(Q.game) : 60, budget = 1000 / fps;
  Q.sum += gap; if (gap > budget * 1.5) Q.late++;   // a frame a whole refresh (or more) late: a stutter you can see
  if (++Q.cnt < 45) return;
  const a = Q.sum / Q.cnt, now = performance.now(), v = qualityVerdict(a, Q.late, budget), late = Q.late; Q.sum = Q.cnt = Q.late = 0;
  const was = { lvl: Q.lvl, out: Q.out, fx: Q.fxLast.length, want: Q.want, fps, shed: SHED_LAST.length, shedName: SHED_LAST[SHED_LAST.length - 1]?.name };
  decide(v, now, fps, budget);
  stepped(now, a, late, v, was);
}
function decide(v, now, fps, budget) {
  // the GPU's own time per frame (WebGPU timestamps, where the phone has them): how much of a slow frame
  // is the graphics chip's. A frame that's slow while the GPU has room is held up by the CPU, and fewer
  // pixels wouldn't help it; a GPU with plenty of room can take sharpness back sooner (Unreal and
  // Unity's dynamic resolution work from GPU time the same way)
  // (held up by the CPU: the chip's frames average well under the budget, and none of its reads in the window came
  // near it. On a hot phone the chip's clock swings: the Fold's reads were 9.7 ms in the middle and 22 at the worst
  // twentieth, 319 of 420 stutters with the chip over the beat, and by the average alone that counted as the CPU's
  // for 34 s, 2026-11-14)
  const g = Q.gcnt >= 5 ? Q.gsum / Q.gcnt : null, worst = Q.gmax; Q.gsum = Q.gcnt = Q.gmax = 0;
  const cpuBound = g != null && g < budget * .75 && worst < budget * .9, gpuRoom = g != null && g < budget * .6 && worst < budget * .9;
  if (now - Q.ceilT > Q.hold) { Q.ceil = 0; Q.outCeil = 0; Q.tierCeil = 3; }
  const tier0 = Q.tier, lvl0 = Q.lvl, out0 = Q.out, fx0 = Q.fxLast.length;
  if (v === 'slow') {
    Q.fast = 0; Q.easy = 0; if (++Q.slow < 2) return; Q.slow = 0; Q.ceilT = now;
    if (now - Q.upT < 20000) Q.hold = Math.min(HOLD_MAX, Q.hold * 2);   // the last climb didn't hold
    // (held up by the CPU above 60: fewer pixels wouldn't help and a lower tier costs the picture, so it's the frame rate that gives first)
    if (fps > 60 && (Q.lvl >= L_HOT || cpuBound) && stepDown(Q.game)) { Q.lvl = 0; Q.ceil = 0; Q.fpsT = now; if (now - Q.fpsUpT < 20000) Q.fpsHold = Math.min(8 * 60000, Q.fpsHold * 2); }
    // A 3D game is locked at 60 (speed.js): what gives is its picture, an effect drawn smaller, then the final picture or
    // the 3D's own, then the tier. 30 is the last step of all (below), and a game that took it keeps it.
    // (before any of the picture: a part of the game's world thinned, the governor above; by whose time holds the frames up)
    else if (shedDown(cpuBound ? 'cpu' : g != null ? 'chip' : null)) { /* a part of the world thinned first */ }
    else if (!cpuBound && fxDown(g)) { /* an effect drawn smaller next */ }
    else if (!cpuBound && sizeDown(g, budget)) { /* the final picture, or the 3D's own, smaller */ }
    // (from the tier being drawn: while hot that is one under the game's own, HD.tier, and a step to the one it already draws would change nothing)
    // (the tier itself waits for the round's end, applyTier; it is saved now, so that a game left mid-round starts on it next time:
    // Long Shadow on the Fold, 2026-11-15, wanted low for a whole minute of a mission at 35 fps, and would have started on medium again)
    // (and with that lower tier waiting and the frames still late, nothing else can give before the round ends: the rest of
    // the round at a steady 30 (speed.js holdRound), let go in applyTier, so 60 is tried again on the lower tier)
    else if (HD.tier > 0) {
      if (Q.want == null) { Q.tierCeil = HD.tier - 1; Q.want = HD.tier - 1; settle(Q.game?.id, { tier: Q.want, lvl: L_HOT, out: 0 }); }
      else if (Q.want < Q.tier && !Q.held && holdRound(Q.game)) Q.held = true;
    }
    else if (stepDown(Q.game)) { Q.lvl = L_HOT; Q.fpsT = now; }
  } else if (v === 'fast') {
    Q.slow = 0; if (++Q.fast < (gpuRoom && Q.lvl > Q.ceil ? 3 : 8)) return; Q.fast = 0;
    // (while hot the 3D keeps its first step; the tier may still climb from there to what the heat allows, HD.tier:
    // a hot phone used to stay on the tier it had fallen to for as long as it stayed hot)
    const top = Q.lvl === 0 || (Q.lvl <= L_HOT && hot(now));
    if (Q.lvl > Q.ceil && !top) { Q.lvl--; Q.upT = now; }
    else if (Q.out > Q.outCeil) { Q.out--; Q.upT = now; }
    else if (Q.lvl === 0 && Q.fxLast.length && now - Q.ceilT > Q.hold && !hot(now)) { fxUp(); Q.upT = now; }
    else if (Q.lvl === 0 && Q.out === 0 && SHED_LAST.length && now - Q.ceilT > Q.hold && !hot(now)) { shedUp(); Q.upT = now; }
    else if (top && Q.out === 0 && Q.want == null && Q.tier < Math.min(Q.tierCeil, Q.capNow) && mayClimb(Q.tier, phoneClass(), PC, gpuRoom)) { Q.want = Q.tier + 1; Q.upT = now; Q.wantRoom = gpuRoom; }
    // a long spell of easy frames at the top tier, a while after stepping the frame rate down: try one notch up
    // (speed.js stepUp: a computer's whole refreshes only. A phone's 3D game that fell from 60 to 30 keeps 30 until
    // that step is forgotten, a day on: a locked rate, not one that tries 60 again and stutters its way back down)
    else if (Q.lvl === 0 && Q.tier === CAP && ++Q.easy >= 3 && now - Q.fpsT > Q.fpsHold && stepUp(Q.game)) { Q.easy = 0; Q.fpsT = now; Q.fpsUpT = now; }
  } else { Q.slow = 0; Q.fast = 0; }
  if ((Q.tier !== tier0 || Q.lvl !== lvl0 || Q.out !== out0 || Q.fxLast.length !== fx0) && !(Q.want != null && Q.want < Q.tier)) settle(Q.game?.id, { tier: Q.tier, lvl: Q.lvl, out: Q.out, fx: fxSaved() });
}
/** The slow verdict, GPU-bound, with no effect left to draw smaller: the final picture or the 3D's own a step down (pickSize). False if neither can. */
function sizeDown(g, budget) {
  const k = Q.cw > 0 ? pickSize(Q.cw, Q.ch, pxOf(HD.tier), Q.lvl, Q.out, g, HD.info.gpuParts) : Q.lvl < LEVELS.length - 1 ? 'lvl' : null;
  if (k === 'out') { Q.out++; Q.outCeil = Q.out; }
  else if (k === 'lvl') {
    let n = Math.max(1, lvlDown(Q.lvl, g, budget));
    // (one step that the 3D's floor leaves too small to count: two)
    if (n === 1 && Q.cw > 0 && Q.lvl + 2 < LEVELS.length) { const px = pxOf(HD.tier), a = frameSizes(Q.cw, Q.ch, px, Q.lvl, Q.out, true), b = frameSizes(Q.cw, Q.ch, px, Q.lvl + 1, Q.out, true); if (!(b.pw * b.ph < a.pw * a.ph * .9)) n = 2; }
    Q.lvl = Math.min(LEVELS.length - 1, Q.lvl + n); Q.ceil = Q.lvl;
  }
  return !!k;
}
/**
 * Tests: the quality steps run over a list of windows of frames, each { v: 'slow' | 'fast' | 'ok', g: the chip's ms a
 * frame (or none), worst: its longest reading, parts: HD.info.gpuParts }, for a screen of o.cw x o.ch on tier o.tier
 * from steps o.lvl and o.out, with o.fx the effects drawn. Gives what each window did: 'out 1', 'lvl 2', 'fx',
 * 'shed people' (a part of the world thinned, shed()), 'back people', 'tier 1' (wanted, from the next round), 'round at 30'
 * (speed.js holdRound) or ''. o.sheds: parts to thin, as shed() takes them with a name each (the game's own are left out
 * meanwhile), or 'live': the game's own, left where the run put them (a test scene thinned as a slow machine would). o.game: a definition ({ id }) the steps are saved for (none: nothing saved). The game being played is left as it was.
 */
export function stepsRun(list, o = {}) {
  const keep = { ...Q, fx: { ...Q.fx }, fxLast: [...Q.fxLast] }, parts0 = HD.info.gpuParts, on0 = new Set(fxOn), did = [];
  const live = o.sheds === 'live', sheds0 = live ? null : SHEDS.splice(0), last0 = live ? null : SHED_LAST.splice(0);
  if (!live) for (const o2 of o.sheds || []) shed(o2.name, o2);
  Object.assign(Q, { game: o.game || null, force: null, tier: o.tier ?? 2, capNow: CAP, lvl: o.lvl | 0, ceil: 0, out: o.out | 0, outCeil: 0, cw: o.cw, ch: o.ch, slow: 0, fast: 0, easy: 0, want: null, held: false, fx: {}, fxLast: [], ceilT: -1e9, upT: -1e9, hold: HOLD, tierCeil: 3 });
  fxOn = new Set(o.fx || []);
  try {
    let now = performance.now();
    for (const w of list) {
      now += 750; Q.gcnt = w.g != null ? 9 : 0; Q.gsum = (w.g || 0) * 9; Q.gmax = w.worst ?? w.g ?? 0; HD.info.gpuParts = w.parts || null;
      const was = { lvl: Q.lvl, out: Q.out, fx: Q.fxLast.length, want: Q.want, held: Q.held, shed: SHED_LAST.length, shedName: SHED_LAST[SHED_LAST.length - 1]?.name };
      decide(w.v, now, 60, 1000 / 60);
      did.push(Q.out !== was.out ? 'out ' + Q.out : Q.lvl !== was.lvl ? 'lvl ' + Q.lvl : Q.fxLast.length !== was.fx ? 'fx' : SHED_LAST.length > was.shed ? 'shed ' + SHED_LAST[SHED_LAST.length - 1].name : SHED_LAST.length < was.shed ? 'back ' + was.shedName : Q.want !== was.want ? 'tier ' + Q.want : Q.held && !was.held ? 'round at 30' : '');
    }
  } finally { if (Q.held) holdRound(null); Object.assign(Q, keep); HD.info.gpuParts = parts0; fxOn = on0; if (!live) { SHEDS.splice(0, SHEDS.length, ...sheds0); SHED_LAST.splice(0, SHED_LAST.length, ...last0); } }
  return did;
}
// A new tier changes which shaders every material needs (shadows, lights, edge smoothing), so three.js
// rebuilds them all: a long stall. So a tier change waits until no round is being played (the
// game-over screen, the next card) and the round carries on at its lowest resolution until then.
function applyTier() {
  if (speed.playing()) {   // hot mid-round: the first resolution step (critically short of memory: the second)
    const l = memory.level >= 3 ? L_TIGHT : L_HOT;
    if (Q.force == null && Q.lvl < l && hot()) { Q.lvl = l; Q.ceil = Math.max(Q.ceil, l); }
    return;
  }
  if (Q.held) { holdRound(null); Q.held = false; }   // (the round's own 30 ends with the round)
  // between rounds: one tier lower while hot, and no higher than the phone holds (each tier's chip work for these
  // frames as a share of what is drawn now: its pixels at full resolution over the drawn tier's at this step)
  const drawn = Math.min(Q.tier, Q.capNow ?? CAP), lv = LEVELS[Q.lvl] ** 2;
  Q.capNow = Math.min(capFor(PC, hot(), power.onBattery && !handheld), heat.cap(t => pxOf(t) / (pxOf(drawn) * lv), drawn));
  if (Q.want == null) return;
  const down = Q.want < Q.tier; Q.tier = Q.want; Q.want = null; Q.lvl = L_HOT; Q.ceil = down ? L_HOT : 0; Q.out = Q.outCeil = 0; Q.sum = Q.cnt = Q.late = Q.slow = Q.fast = 0;
  if (!down) Q.room = !!Q.wantRoom;   // (room: climbed while the chip's times showed it; kept on the way down, as that climb was)
  settle(Q.game?.id, { tier: Q.tier, lvl: Q.lvl, out: Q.out, room: Q.room || undefined });
}
/** Is any of these marked things (HDView.reflect) still to be given reflections (pure: tests)? One a mirror took over is not. */
export function anyShiny(meshes) { for (const m of meshes) if (m?.userData?.gsReflect) return true; return false; }
const SHINY_HOLD = 5000;   // ms the reflection pass stays in the chain after the last shiny thing
/** Whether a real face's skin (pbr sss.skin) has been made: the chain then carries light on under skin (hd3d-gpu.js skinStage). */
let skinMade = false;
/**
 * Which of the chain's bounce light passes v.liveBounce asks for (pure: tests): 'screen' (screen-space diffuse bounce), 'voxel' (three's
 * VXGI), 'cascades' (screen-space radiance cascades, hd3d-gpu-cascades.js) or null. 'traced' asks for none: its light is
 * the traced grid's (HDView.bounceGrid). Where that isn't lit (traced: false), the one its `fallback` names takes its
 * place, or none.
 */
export function liveBounceKind(lb, traced = false) {
  if (!lb) return null;
  const k = typeof lb === 'string' ? lb : lb.kind;
  if (k !== 'traced') return k === 'voxel' || k === 'cascades' ? k : 'screen';
  const f = traced ? null : lb.fallback;
  return f === 'screen' || f === 'voxel' || f === 'cascades' ? f : null;
}
// A finite loop count and target size even for a malformed streamed
// option. Phones only reach this path when tracing is explicitly enabled.
export function probeBudget(spec, phone = false, into = {}) {
  const rays = Number.isFinite(spec.rays) ? Math.round(spec.rays) : 64;
  const batch = Number.isFinite(spec.batch) ? Math.round(spec.batch) : 96;
  into.rays = Math.min(phone ? 32 : 512, Math.max(1, rays));
  into.batch = Math.min(phone ? 48 : 2048, Math.max(1, batch));
  return into;
}
// what the phone and driver steering list says for this device and the game on screen (src/steer.js): a highest tier,
// no ray tracing, no half precision, a game kept on WebGL
const steered = () => steerFor(speed.game?.id);
/** Current quality: { tier, name, res }. Set HD.force = 0..3 to pin a tier (tests, screenshots). */
export const HD = {
  /** A streamed game can request bounded screen lighting only on readers that provide it. */
  screenBounce: true,
  /** null shares normals only when the motion targets leave no spare slot.
   * false keeps separate reflectance, true requests packing where supported. */
  ssgiPack: null,
  get tier() { return Q.force ?? Math.min(Q.tier, Q.capNow, steered().tier ?? 3); }, get name() { return TIERS[this.tier].name; }, get res() { return Q.force != null ? 1 : LEVELS[Q.lvl]; },
  /** The most the final picture may be of the 3D's own size, each way (2, or less once it has stepped down itself: frameSizes). */
  get out() { return Q.force != null ? UPS[0] : UPS[Q.out]; },
  set force(t) { Q.force = t; }, get force() { return Q.force; },
  /** The quality steps' record (the frame lab): { log: [{ t, avg, late, v, did }] each window of frames, off: frames not counted, by why }. */
  get steps() { return STEPS; },
  /** The parts of the world the governor can thin (shed()): [{ name, kind, at, steps }], at 0 is all of it. */
  get sheds() { return SHEDS.map(({ name, kind, at, steps }) => ({ name, kind, at, steps })); },
  /** The effects drawn smaller by their cost now (FXS): { name: size, 1 = as the tier has it }; {} when none is. */
  get fx() { const o = {}; for (const k in Q.fx) o[k] = fxK(k); return o; },
  /** Tests and the frame lab: draw this effect smaller by n of its steps now (0: full size), also under HD.force; until the next game. */
  fxStep(name, n) { if (!FXS[name]) throw new Error(`HD.fxStep: no effect '${name}' (${Object.keys(FXS).join(', ')})`); const v = Math.max(0, Math.min(FXS[name].length - 1, n | 0)); Q.fxLast = Q.fxLast.filter(k => k !== name); if (v) { Q.fx[name] = v; for (let i = 0; i < v; i++) Q.fxLast.push(name); } else delete Q.fx[name]; Q.fxPin = true; },
  /** Last frame: draw calls, triangles, milliseconds spent in render() on the CPU, and whether the shadows were redrawn. */
  /** GPU culling of gs.props copies on WebGPU: 'auto' (sets of GPU_CULL_MIN copies or more), true (every set), false (CPU). */
  gpuCull: 'auto',
  /** WebGPU: the kinds of gs.props that share a plain material drawn as one, picked and drawn by the chip in one draw a view (props-merge.js); false: kind by kind, as before. */
  gpuMerge: true,
  /** WebGPU: false gives each full-size effect step (volumetric mix, depth of field, motion blur, the finish under SGSR 2) a picture of its own, to compare; by default a step draws into the picture of the step two back. info.shared: pictures saved so. */
  shareTargets: true,
  /** WebGPU: true keeps three's colour picture beside each shadow map's depth (16 MB a 2048 map, never read), for maps made from then on, to compare. */
  shadowColour: false,
  /** WebGPU: true draws every caster's shadow with its look (three's way), to compare; by default a caster that can't cut holes in its shadow (no alphaTest, alpha hashing or mask) draws it with three's plain shadow material, one shader for all such casters. Before the shaders are built. */
  shadowLook: false,
  /** Casters draw both their sides into the shadow maps (from the near side, so no lit line along a joint where two things touch). false: only the side turned away from the light, as three does (then v.shadowsDirty()), to compare. */
  solidShadows: true,
  /** WebGPU: a sun's shadow map and its kept copy hold 16-bit depth (8 MB for a 2048 map where it was 16: half the memory, and half of what every pass on it loads and stores), for maps made from then on. false: 24 bits in 32, as three makes them, to compare. Lamps and spots keep 24. */
  shadow16: true,
  /** WebGPU: the effect steps' pictures (bloom, bounce light, reflections, the volumetric mix, depth of field, motion blur, screen effects, sun shafts) hold a colour in 4 bytes (rg11b10ufloat, where the chip can draw into it) and not 8; false: half floats of four channels, to compare. The chain is built again when it changes. */
  hdrSmall: true,
  /** Still scenery drawn from render bundles on WebGPU (still.js): what keeps still is recorded by area once and replayed. false: every thing draws itself. info.bundled / info.bundles: things and areas in bundles last frame. */
  bundle: true,
  /** Leaves, fronds, ferns, flowers and weeds (gs.models trees, plants, ivy, weeds) drawn as solid shapes cut to their pictures (models/solid-cards.js), so a phone chip's early depth test stays on; false: as cut-out cards, for plants made from then on, to compare. */
  get solidLeaves() { return SOLID_LEAVES.on; }, set solidLeaves(on) { SOLID_LEAVES.on = on !== false; },
  /** Detail levels fade into each other (lod-fade.js: people, animals, and gs.props copies on WebGPU) instead of popping; false: they switch at once. */
  get lodFade() { return FADE.on; }, set lodFade(on) { FADE.on = on !== false; },
  /** How long one fade takes (seconds). */
  get lodFadeTime() { return FADE.s; }, set lodFadeTime(s) { FADE.s = Math.max(.01, +s || .4); },
  /**
   * People on bones posed once a frame on the graphics chip (WebGPU, skin-gpu.js): one compute pass poses every point of
   * every mesh on bones in view, and the picture, the shadow maps and the motion picture all read it, instead of each
   * posing them again in its vertex shader. false: posed in each pass, as three does (tests, the engine test square).
   * info.skin: { meshes, posed, points, bones, kinds, poolMB, left } for the last frame (null when off or on WebGL; left: meshes the pool had no room for, posed in their own shaders).
   */
  gpuSkin: true,
  /**
   * People's shadows from a stand-in body (gs.models.human: the far level's 2,200 triangles, on a layer only shadows draw)
   * whatever level is shown, where each level drew its own (52,000 to 78,000 triangles close up, into every map and part
   * of one). false: each level casts its own again (tests, the frame lab's before and after).
   */
  shadowBody: true,
  /**
   * The world's centre moved along with the camera (origin.js), so far-off places don't shake: how far in metres
   * the camera goes from it before it moves (0: never). originAt: { x, z } a centre given outright (tests, the frame lab).
   * info.origin: [x, z] where the last frame's centre was, or null at the world's own.
   */
  get origin() { return ORIGIN_SET.far; }, set origin(m) { ORIGIN_SET.far = Math.max(0, +m || 0); },
  get originAt() { return ORIGIN_SET.at; }, set originAt(p) { ORIGIN_SET.at = p || null; },
  info: { skin: null, subgroups: '', gpuMs: null, gpuOff: false, gpuCompute: 0, gpuParts: null, gpuSteps: null, see: 0, calls: 0, tris: 0, cpu: 0, shadows: false, upscaled: false, backend: 'webgl', webgl: '', still: false, rw: 0, rh: 0, ow: 0, oh: 0, trace: null, refl: '', origin: null, half: 'full', spread: '', sky: '', gssrNet: '', skinScatter: false },
  /** Things needing a shader not built yet wait (hidden) at most this long while it builds in the background (v.holdNew); hold = false: build it in the frame instead. */
  holdMs: 500, hold: true,
  /** WebGPU: a shader the view's frame would build is left out of that frame and built in the background (nowait.js). Unset: on while hold is; true / false: on / off whatever hold says. Never on a view's first frame. */
  noWait: undefined,
  /** WebGPU: the kit's code-made textures packed into the chip's compressed formats (spark.js); false: plain (tests). */
  get pack() { return packing.on; }, set pack(v) { packing.on = v !== false; }, get packed() { return { textures: packing.packed, savedMB: +(packing.saved / 1048576).toFixed(1), failed: packing.failed }; },
  /**
   * Smaller meshes (slim.js): the dense things the kit makes (people, creatures, vehicles, land, real surface detail)
   * keep their points in about half the bytes, in JavaScript and on the chip. false: plain floats for what is made
   * from then on (tests). slimmed: how many meshes are kept that way now, and their megabytes before and after.
   */
  get slim() { return SLIM.on; }, set slim(v) { SLIM.on = v !== false; }, get slimmed() { const S = SLIM.stats; return { meshes: S.meshes, wasMB: +(S.was / 1048576).toFixed(2), nowMB: +(S.now / 1048576).toFixed(2) }; },
  /** The bytes the geometries under a thing keep, each list once: { js, chip (worked out for the renderer in use), points } (tests, the engine test scenes). */
  meshBytes(root) { return meshBytes(root, this.info.backend === 'webgpu'); },
  /** Cluster detail for big meshes (autoDetail below): false draws every mesh whole. detailMin: triangles a mesh needs before it is tried (under DETAIL_SURE it stays only while it pays); detailPx: pixels its simpler parts may be out by. */
  detail: true, detailMin: 8000, get detailPx() { return DETAIL.px; }, set detailPx(v) { DETAIL.px = Math.max(.1, +v || 1); },
  /**
   * Real surface detail (gs.models.relief): false draws those meshes flat, as they were. reliefPx: pixels its
   * simpler parts may be out by (2.5: the bumps' light and shade still come from the material's own picture,
   * so the triangles only have to carry the depth at edges and glancing angles; at 1, as it was at first, a
   * Galaxy Z Fold 8 drew 327,000 triangles for a row of houses and ran 1.7 times slower than with flat walls).
   * reliefTris: the most triangles it may draw a frame (null: by quality, TIERS' relief; 0 on low, where its
   * meshes draw flat): over that, everything is drawn a little coarser until it fits.
   */
  relief: true, reliefPx: 2.5, reliefTris: null,
  /** Rock drawn with gs.outdoors looks.rock (land.rocks(), boulders) gets real joints and grit by itself where real surface detail is on (relief.js); false: drawn as it was. */
  rockRelief: true,
  /** Bricks, stone, cobbles, roof tiles and bark (a material whose bumps were made to be deep: pbr({ tex, depth }), or a gs.models.material recipe; seen from its front) get real surface detail by itself, made the cheaper way (relief.js hasBumps); a game's own surface() with no depth stays flat (its height picture only shades). false: only what a game asks for with gs.models.relief. userData.noRelief on a mesh or its material leaves it out. */
  autoRelief: true,
  /** Real bumps on the ground near the camera (a gs.outdoors Land drawn with looks.ground, ground-relief.js): false for none; 1 to 3 that quality's whatever the tier (by quality: none on low). */
  groundRelief: true,
  /** Detail levels for copies (gs.props kinds and perCopy sets with none of their own; autoCopies below): false draws every copy whole. */
  copies: true,
  /**
   * Occlusion culling (occlude.js): what is fully hidden behind other things is not drawn. occlude: false draws it all.
   * occludeDepth: what hides things is found from the last frame's own depth, with nothing listed (false: only the boxes
   * a game lists with v.occluders). occludeSleep: a view where it saves less than finding it costs stops for a while (false: never,
   * and small views are tried too: tests). occludeTexels: the size of the depth picture it reads back, texels in all (more hides a
   * little more of what is small and far, for more work each frame: 6000 costs about twice as much). occludeShow:
   * tests, true works out what is hidden and draws it all the same (the picture to compare a frame with).
   */
  occlude: true, occludeDepth: true, occludeSleep: true, occludeTexels: 2400, occludeShow: false,
  /**
   * Shadows kept from frame to frame. shadowCache: false draws every shadow map whole whenever anything it sees changed.
   * shadowTiles: a sun's map is kept in tiles that slide with the camera, each drawn again only when what is in it changed
   * (shadow-tiles.js); false: the sun moves a shadow texel at a time, as it used to, and its map is drawn again whenever it does.
   * shadowCheck (tests): true makes a tiled map again from its kept copy and the moving things on frames with nothing to draw,
   * which is what it should hold already, so a kept copy that has gone wrong shows in the picture.
   * shadowOne (WebGPU): a kept map is written in as few passes as there can be, one on most frames: a part is emptied, and
   * the kept copy's parts are put back, in the pass of the things drawn over them (every pass loads the whole map into a
   * phone chip's tile memory and stores it again); false: a pass for each step, as before (the frame lab's Shadow passes check, tests).
   */
  shadowCache: true, shadowTiles: true, shadowCheck: false, shadowOne: true,
  /**
   * A sun that is aimed a little further round every frame (gs.sky's Sky with a speed, a game's own clock calling
   * sun.aim()) turns in steps of this many degrees: its light and shadows stay where they are until it has been aimed
   * that far away, then turn all the way at once (a bigger change, such as a cut to another time of day, is taken at
   * once too). A shadow map is only kept from frame to frame while its light points the same way, so a sun that turned
   * every frame had every shadow drawn again every frame, tiles or not. A tenth of a degree is 24 seconds of a real
   * day: a ten-minute game day takes a step six times a second. At a step the shadow of a 10 m wall moves about 3 cm
   * with the sun half way up the sky (more under a low sun, and for taller things): about a texel of the map, where a
   * shadow's soft edge is several wide. 0: the sun turns at every change, as it used to (tests). sun.step sets it
   * for one sun (a game with long shadows at dusk may want less, one with a heavy map more).
   */
  sunStep: .1,
  /**
   * Ray traced reflections (v.reflect() on WebGPU; hd3d-gpu-trace.js). traced: null traces on the best computers and
   * games handhelds (speed.js's 'top' class; on 'top' phones too with tracePhones) on high and ultra, true wherever the
   * chip can (tests, the phone tour's ray traced runs), false never: screen-space reflections then, as on every other phone. traceTris: triangles the traced copy of the level's still things
   * may hold (bigger meshes are simplified to fit; null: 300,000 on a computer, TRACE_PHONE_TRIS on a phone). HD.info.trace says what it holds while it draws.
   * traceSunMap: a hit the camera can't see reads the sun's shadow from the sun's shadow map where the map covers it
   * (false: a shadow ray through the traced copy always, as before).
   * traceScreen: each ray is first followed over the picture itself (a short march of the depth), and only the rays
   * that find nothing there go into the traced copy (off: on the build machine half the rays were found that way, but it saved 2%).
   * traceShow (tests): true draws the traced copy itself, lit as reflections light it, in place of the picture.
   * A graphics chip lost while reflections were ray traced switches the tracing off for the rest of the session, whoever
   * asks, and on this phone until the app is updated unless asked for outright (trace-guard.js; HD.info.traceOff says
   * 'lost' or 'before'; traceAgain(), tests: as if it never had).
   * regen (Ray Regeneration, hd3d-gpu-trace.js regenStage): the traced picture made at the picture's full size from
   * the rays of this frame and the frames before (rays that start elsewhere in their pixels each frame, a rough
   * surface's sent one way of its cone a frame, each pixel's reflection kept and found again where it was). null or
   * true: on with ray traced reflections; false: the rays laid over the picture with a blur, as they were.
   * regenLite (off, 0): 2 leaves out the catch-up taps where a pixel knows little yet (in the hall 17% less, as near the
   * truth); 1 reads a rough surface's history at one place, not three (noisier, and a moved thing lingers: tests only); 3 (true) both.
   * traceScale: the rays' share of the picture's size each way (0: a half on a computer, a quarter of the pixels; on a
   * phone TRACE_PHONE, .35, half as many rays again, which Ray Regeneration makes up from the frames before). regenRef (tests): a number draws the truth to hold the others against, a ray for every pixel
   * and every frame added to the ones before (another number starts it again).
   */
  traced: null, tracePhones: false, traceSunMap: true, traceScreen: false, regenLite: false, traceTris: null, traceShow: false, regen: null, regenRef: false, traceScale: 0,
  /** Screen-space radiance cascades' bounce light (v.liveBounce = 'cascades'): drawn pixels between its nearest probes (4..32; null: the game's, else 8). Fewer probes cost less and miss small things. */
  cascadeSpacing: null,
  /**
   * The light cache for the whole world (hd3d-gpu-cache.js; WebGPU, wherever rays are traced): how much bounced light
   * reaches each patch of surface, kept in one table, read by traced reflections' hits, the bounce grid's rays past the
   * grid, and (v.liveBounce 'traced') the screen past the grid. null: on computers and handhelds, false: off, true: on
   * phones that trace too (tests). lightCacheRays: rays from the camera a frame (each brings a second ray and a shadow
   * ray); lightCacheCells: places in its table (16 bytes each, and 16 more). HD.info.lightCache says what it holds.
   */
  lightCache: null, lightCacheRays: 8192, lightCacheCells: 1 << 18,
  /**
   * The most of a real head of hair's strands drawn (0..1; the rest drawn as that much thicker: gs.models.human, WebGPU). null: by the
   * quality tier (human.js STRANDS); a number in its place (the phone tour's "Hair only" times a quarter, half and all).
   */
  strandShare: null,
  /** Skip ribbons whose shader would give them zero width. False for comparison. */
  strandCull: true,
  /**
   * People a few metres off (under about 700 pixels tall) drawn at their near level (gs.models.human, WebGPU): about half the close
   * level's triangles and points, the close level's fine surface and shade baked into pictures made on the device (bake-normals.js),
   * half a brow's hairs and a quarter of a beard's, each wider. false: the close level all the way (the frame lab's before and after).
   */
  bakedNear: true,
  /** Rain lit by the lamps and the sky on Next Gen (gs.sky Weather, made then): null by the phone (not on low phones), true or false to choose. */
  litRain: null,
  /**
   * Every lamp lights the scene where the level is ray traced (WebGPU on the best computers and games handhelds;
   * hd3d-gpu-lamps.js). manyLamps: null or true, what a traced ray hits (reflections, traced bounce light) is lit by
   * one lamp picked from all of a frame's lamps, with a shadow ray (false: the nearest 8, no shadows, as before).
   * lampPixels: null or true, what the camera sees also takes every lamp's light (ReSTIR at half size: the lamps the
   * pool's lights leave out, and shadows for the ones they light without one); false: the pool's lights alone.
   * HD.info.lamps says what the list holds (lamps, listed: cells' entries, cut: left out past 1024, pool: lit by the
   * pool too, shadowed: with a shadow of their own). lampShow (tests): a number draws the light the lamp stage adds alone,
   * times it (red where it takes light off).
   */
  manyLamps: null, lampPixels: null, lampShow: 0,
  traceAgain() { traceAgain(); HD.info.traceOff = ''; },
  /** Upscale when the 3D is drawn below the screen's size (false: plain stretch). */
  upscale: true,
  /** Which upscaler: 'sgsr2' (Snapdragon GSR 2, temporal; Next Gen without reflections) or 'sgsr1' (one frame). AR and the rest use SGSR 1. */
  upscaler: 'sgsr2',
  /** Tests: film grain strength (null: the usual; 0: none, so two pictures can be compared pixel by pixel). */
  grain: null,
  /** Tests and the frame lab's A/B: false draws SGSR 2 as Qualcomm's shader has it, without our changes (hd3d-gpu.js sgsr2Gpu, sgsr2.js), and on WebGPU with the tier's MSAA under it. */
  sgsrTune: true,
  /**
   * WebGL: false leaves out GSSR's see-through mask (sgsr2.js SeePass: glass, water, smoke, sparks and rain drawn once more into a picture
   * of their own, so the upscaler knows where they are: nothing settles behind them and rain is not averaged away), to measure what it
   * costs. WebGPU's scene pass writes its mask beside the picture.
   * HD.info.see says how many things the last frame's mask drew (0: none in view, no mask drawn).
   */
  seeMask: true,
  /** Tests: true has WebGPU's scene pass write each pixel's motion for SGSR 2 off the card too (screenshots, scripts/upscale-compare.cjs), as it does for the game on the card. */
  motion: false,
  /**
   * GSSR's learned blend (gssr-net.js): a small trained network weighs the history pixel by pixel. false (the usual)
   * is the hand-written blend everywhere: games stopped using the network on Rob's choice of 2026-11-23, after his
   * Fold run timed it at 0.9 ms a frame and it stayed worse than the hand-written blend under a moving light even
   * retrained with moving lights (settled 2.34 against 1.23 out of 255). true is the trained network on WebGPU (the
   * hand-written blend on WebGL, where it left a moving box's trail 30% longer); an object is a network of its own
   * on both (scripts/gssr-train, upscale-compare --net with the -learned modes). Not with sgsrTune false.
   * HD.info.gssrNet says which ran.
   */
  gssrNet: false,
  /** The frame lab's switch and tests: false draws the kit's own WebGPU passes in full precision where the chip could do them in half (half.js). HD.info.half says which it is. */
  half: true,
  /** The frame lab's switch and tests: false sends each WebGPU pass to the chip by itself, as three does; true (default) holds a frame's passes and sends them together (submit.js). HD.info.submits: how many times the last frame went to the chip. */
  oneSubmit: true,
  /** With oneSubmit: true (default) also sends what is held before the scene is drawn, after a shadow map drawn inside the scene's pass and when the scene's pass is encoded, so the chip works while the frame's code goes on (three or four sends a frame); false: one send when the frame's code ends, to compare. */
  submitEarly: true,
  /** WebGPU: the 3D canvas is opaque to the page while the view fills it (every view but AR's, whose camera picture shows behind the 3D): the browser draws it without blending it over the card behind. false: blended always, as three sets it up, to compare. HD.info.canvas: 'opaque' or 'premultiplied' last frame. */
  opaque: true,
  /** WebGPU: an attribute marked as rewritten often (copies' places, cloth, particles, a posed mesh's index list) goes to the chip when it has changed, like any other; false: again every time a pass draws with it, changed or not, as three does, to compare (gpu.js sendChanged). */
  sendChanged: true,
  /** WebGPU: the changed numbers of one thing (its matrix, its normal matrix, its pose's place) go to the chip in one call; false: a call for each run of changed numbers, as three does, to compare (gpu.js oneWrite). */
  oneWrite: true,
  /** The frame lab's switch and tests: false builds the kit's compute passes without WebGPU subgroups where the chip has them (subgroups.js: GPU culling's lists, the still-frame check's count, the fluid's sums). HD.info.subgroups says which it is. */
  subgroups: true,
  /**
   * WebGPU: ambient occlusion, volumetric light and live bounce light take a part of their samples each frame, the
   * pattern turning from frame to frame, and the frames before fill in the rest (hd3d-gpu-spread.js). false: all of
   * them every frame, as before (the frame lab's A/B and spread check, tests); a list ('ao,vol,bounce') spreads only those.
   * HD.info.spread says which are spread.
   */
  spread: true,
  /**
   * WebGPU: ambient occlusion darkens the light that bounces (the sky's and the room's, and reflections by roughness), in each
   * thing's own shading, as Filament, Godot, Bevy and Unity do, not the whole lit picture (hd3d-gpu.js aoInShading).
   * false: the whole picture as before (the frame lab's A/B, tests). WebGL always lays it on the whole picture.
   */
  aoBack: true,
  /** With aoBack: the share of the occlusion still laid on the whole picture, direct light included (0..1; Unity's "direct lighting strength"). */
  aoDirect: .25,
  /**
   * WebGPU: v.decal() marks are boxes in the lamps' grid with their pictures in one atlas (decals-gpu.js): no mesh and no draw
   * each. false: a mesh cut from the surface for each, as on WebGL (the frame lab's A/B, tests); marks already made swap over.
   */
  gridDecals: true,
  /**
   * WebGPU: a gs.sky Sky's clouds marched through as real ones (high and ultra; hd3d-gpu-sky.js), shading the ground, the fog and
   * the light beams. false: the painted layer, as on WebGL. HD.info.sky says what the sky drew ('air', 'clouds', 'air + clouds').
   */
  clouds: true,
  /** WebGPU sky, set before creating the sky. Bound the march using maxima of the procedural weather field. */
  cloudBounds: true,
  /** Optional cloud lighting approximation. Reuse the ray's first density in the sunlight integral. */
  cloudSunReuse: false,
  /** WebGPU: a physical Sky's colours from Hillaire's air (atmosphere.js) in place of Preetham's sums, and the air's haze in the sky's colours. false: Preetham, as on WebGL. */
  atmosphere: true,
  /** Tests: act as if the graphics chip had half precision (the build machine's WebGPU has none), drawing the same passes in full, so the switch, the rebuild and the frame lab's check can be tried. */
  halfPretend: false,
  /** Tests and the frame lab's A/B: how textures are read under SGSR 2 on WebGPU. null: the usual, as the screen's size would read them (hd3d-gpu.js sharpMips); false: as drawn, the small picture's mip level; a number: that many mip levels on top of the usual (negative: sharper). */
  mipBias: null,
  /** Tests: draw the 3D at this fraction of the screen's size (null: the tier and frame rate decide). */
  scale: null,
  /**
   * An app on a computer (Reverie, not a game): the fewest pixels high and ultra may draw the 3D at, above the tier's
   * own px (null: the tier's). A tier's px is a phone's budget, so a laptop's 2.4 million pixel window had its 3D drawn
   * at about half that and upscaled, and the temporal upscaler stepped along the edges of things that keep moving (a
   * breathing character's outline, a glass dome). The steps still shrink it when frames are slow, and medium and low
   * keep their own sizes, so a computer that can't keep up still gets there.
   */
  leastPx: null,
  /** Show the 3D canvas directly on the card (false: copy each frame into the card's canvas, as tests and screenshots need). */
  direct: typeof navigator === 'undefined' || !navigator.webdriver,
};
Object.defineProperty(HD, 'fxStep', { enumerable: false }); Object.defineProperty(HD, 'traceAgain', { enumerable: false });   // (a test lever: left out of the read-only view games get)
// A shader's text can be written from any of the kit's settings: the fingerprint of a kept text holds them (texts.js)
{ const ks = Object.entries(Object.getOwnPropertyDescriptors(HD)).filter(([k, d]) => 'value' in d && k !== 'direct' && k !== 'scale' && (d.value === null || typeof d.value !== 'function' && typeof d.value !== 'object')).map(([k]) => k); TEXTS.also = () => { let s = HD.tier + '|'; for (const k of ks) { const v = HD[k]; s += (v === null || typeof v !== 'object' ? v : '{}') + ','; } try { s += JSON.stringify(steered()); } catch (e) { /* no rules */ } return s; }; }
const tier = () => TIERS[HD.tier];
/** The most pixels tier t draws its 3D at: the tier's own, or HD.leastPx where that is more (high and ultra only). */
const pxOf = t => t >= 2 && HD.leastPx > TIERS[t].px ? HD.leastPx : TIERS[t].px;
/** Kit use (outdoors.js): the quality of the real bumps on the ground near the camera (ground-relief.js RING_TIERS), 0 for none. */
export const groundLevel = () => (HD.groundRelief === false ? 0 : typeof HD.groundRelief === 'number' ? Math.max(0, Math.min(3, HD.groundRelief | 0)) : tier().ground ?? 0);
// Reflections ray traced: not switched off (HD.traced, the steering list), not after ray tracing lost this phone's
// graphics chip (trace-guard.js), and on the best computers and games handhelds, or wherever it is asked for outright
// (HD.traced = true). Phones only with HD.tracePhones: Rob's Fold 8 (2026-11-23, build 1.0.775) drew the engine test
// Hall ray traced at 37 frames a second, 25 ms of the chip's time a frame where a 60 lock has under 17, against 11 ms
// with reflections from the screen; until the tour shows tracing holds the game's lock there, phones reflect from the screen
// a phone's rays and traced copy: half as many rays as a computer's (Ray Regeneration makes up the rest from the frames
// before) through a third of the triangles (a tree two levels shallower, about 9 MB on the chip in place of 25)
const TRACE_PHONE = .35, TRACE_PHONE_TRIS = 1e5;
/** Kit use (hd-mirror.js): will this view ray trace its reflections here? */
export const traceWanted = () => HD.traced !== false && steered().traced !== false && traceMay(HD.traced === true) && (HD.traced === true || phoneClass() === 'top' && (computer() || HD.tracePhones));
// test hook: __hd.force = 3 pins ultra. Dev and test builds and test browsers only, not the store apps.
// (window.__hdView: the view drawn last, for the test scripts)
const TEST = typeof window !== 'undefined' && (import.meta.env?.MODE !== 'production' || navigator.webdriver);
if (TEST) { window.__hd = HD; window.__submit = ONE_SUBMIT; window.__nowait = { NOWAIT, NOWAIT_STATS, queue: () => { const r = webgpu()?.r, Q = r?.gsNoWait; return r ? { building: r.gsBuilding | 0, list: Q?.list.length, running: Q?.running, inflight: Q?.inflight, done: Q?.done, compiling: r._compilationPromises !== null, pre: !!r._precompilationState } : null; } }; window.__gpu = { pick: setGpuPick, ready: prepareGPU, lose: loseGPU, losses: gpuLosses, mending: () => !!gpuMending(), glMade: () => !!R }; }

// how many things are in a scene (to see whether any were added: a loading screen's frames warm them)
const countAll = scene => { let n = 0; scene.traverse(() => { n++; }); return n; };
let KEY_RT = null;   // (a picture only for which shader three picks: HDView.inPicture)
// A warm-up shows the hidden things for a moment so their shaders are built, but not hidden lights: a light
// counted in changes every lit shader (three writes the number of lights into them), so all of them were built
// for a light the round doesn't have, and each was built again when it first showed. hidden: [object, was] pairs
function unhide(scene, hidden) {
  const lit = new Set(); scene.traverseVisible(o => { if (o.isLight) lit.add(o); });
  scene.traverse(o => { if (!o.visible) { hidden.push(o, false); o.visible = true; } });
  scene.traverse(o => { if (o.isLight && o.visible && !lit.has(o)) { hidden.push(o, true); o.visible = false; } });
  // (a light inside a hidden group: the group shows, the light stays out)
}
function rehide(hidden) { for (let i = hidden.length - 2; i >= 0; i -= 2) hidden[i].visible = hidden[i + 1]; }

/* ---------- shared renderer + post chain ---------- */
let R = null, broken = false, comp = null, P = {}, envTex = null, compKey = '', pmGen = null;
// An explicit warm-up can build both shadow variants. Three keeps the LAST one it
// made as the material's program: it rebuilds a program when the lights change, not when the renderer's shadows are
// switched. So the frame's own setting goes last, or a material can keep drawing with no sun shadows at all (seen with
// bounce light or room reflections baking on WebGL: the sun shone through the walls).
const WARM_SH = () => { const on = tier().shadow > 0; return [!on, on]; };
// WebGLRenderer.compile(batch, camera, scene) takes lighting and fog from the real scene.
// A flat traversal leaves parents intact and never collects a nested mesh's lights twice.
// Only plain meshes with identical geometry, material and shadow state can share a visit.
class WarmBatch extends Group {
  constructor() { super(); this.parts = []; }
  traverse(fn) { for (const part of this.parts) fn(part); }
  traverseVisible() {} // lights are already collected from the target scene
}
function warmWebGL(view, r, shownOnly = false) {
  const batch = new WarmBatch(), seen = new Set();
  let shadows = false;
  const visit = shownOnly ? 'traverseVisible' : 'traverse';
  view.scene[visit](o => {
    if (o.isLight && o.visible && o.castShadow && o.layers.test(view.cam.layers)) shadows = true;
    if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return;
    if (o.constructor === Mesh && !Array.isArray(o.material) && !o.morphTargetInfluences) {
      const key = o.geometry.id + ':' + o.material.id + ':' + o.receiveShadow;
      if (seen.has(key)) return;
      seen.add(key);
    }
    batch.parts.push(o);
  });
  // With no shadow light both settings produce exactly the same program.
  // applyTier only changes the shadow tier between rounds. For a round under
  // cover, compile its actual program now and revisit it if the tier flips.
  // Keep both variants for explicit warm-ups outside that path.
  const on = tier().shadow > 0;
  const gated = getready.warming || view.warmShadow != null;
  const variants = shadows && !gated ? WARM_SH() : [on];
  for (const sh of variants) { r.shadowMap.enabled = sh; r.compile(batch, view.cam, view.scene); }
  // fadeAhead already prepares transitions for visible models one at a time
  // once the opening frames have settled. Keep those twins off this path.
  if (!shownOnly && HD.hold !== false && HD.lodFade !== false) view.warmFade(r, variants);
  if (gated) view.warmShadow = on;
}
function renderer() {
  if (R || broken) return R;
  try {
    const cv = document.createElement('canvas');
    R = makeRenderer({ canvas: cv, alpha: true, antialias: false, preserveDrawingBuffer: false, stencil: false });
    R.setPixelRatio(1); R.outputColorSpace = SRGBColorSpace;
    R.toneMapping = ACESFilmicToneMapping; R.toneMappingExposure = 1;
    R.shadowMap.enabled = true; R.shadowMap.type = PCFShadowMap; R.shadowMap.autoUpdate = false;   // redrawn only when something moved
    splitShadowsGL(R);
  } catch (e) { broken = true; R = null; }
  return R;
}
// The still/moving shadow split on WebGL (HDView.shadowLights): three draws the shadow maps inside
// render(), so its shadow drawing is wrapped. A light planned 'rebuild' has its still things drawn
// alone and copied aside; 'overlay' puts that copy back; then both draw just the moving things over it
// (the map is kept, not cleared: a map marked gsKeep skips three's clear). A sun planned 'tiles' does
// the same a part of its map at a time (shadowTiles below).
function splitShadowsGL(r) {
  const sm = r.shadowMap, draw = sm.render, clear = r.clear, box = new Box2(), at = new Vector2();
  let scene = null, camera = null, used = 0;
  r.clear = function (...a) { if (this.getRenderTarget()?.gsKeep) return; return clear.apply(this, a); };
  // (A part of the map is drawn through a camera of its own that looks at that part alone, and no camera
  // draws two parts in one frame. The light's own camera with its view narrowed would not do: three.js
  // sends a camera's projection to a shader only when the camera or the shader is another one than the
  // last thing drawn had, so a second part would be drawn through the first part's; and gs.props' sets
  // pick which of their copies to draw once a frame for each camera (@three.ez/instanced-mesh), so it
  // would draw the first part's copies.)
  const parts = [];
  const ops = {
    draw(l, mask, keep, q, px) {
      const sh = l.shadow, c0 = sh.camera, map = sh.map, N = map.width, vp = sh._viewports[0];
      let c = c0;
      if (q) {
        const x = q[0] * px, y = q[1] * px, w = q[2] * px, h = q[3] * px;
        c = parts[used++] ||= new OrthographicCamera(); c.left = c0.left; c.right = c0.right; c.top = c0.top; c.bottom = c0.bottom; c.near = c0.near; c.far = c0.far; c.up.copy(c0.up); c._reversedDepth = c0._reversedDepth; c.coordinateSystem = c0.coordinateSystem;
        c.setViewOffset(N, N, x, N - y - h, w, h); sh.camera = c;   // (only what is in the part is drawn, into that part of the map; three's clear, kept to it, empties it first)
        vp.set(x / N, y / N, w / N, h / N); map.scissor.set(x, y, w, h); map.scissorTest = true;
      }
      const m0 = c.layers.mask; c.layers.mask = mask; sh.needsUpdate = true; sm.needsUpdate = true; map.gsKeep = keep;
      try { draw.call(sm, [l], scene, camera); }
      finally { c.layers.mask = m0; map.gsKeep = false; if (q) { sh.camera = c0; vp.set(0, 0, 1, 1); map.scissor.set(0, 0, N, N); map.scissorTest = false; sh.updateMatrices(l); } }
    },
    copy(l, from, to, qs, px) {
      r.state.setScissorTest(false);
      if (!qs) { r.copyTextureToTexture(from.depthTexture, to.depthTexture); return; }
      for (const q of qs) { box.min.set(q[0] * px, q[1] * px); box.max.set((q[0] + q[2]) * px, (q[1] + q[3]) * px); r.copyTextureToTexture(from.depthTexture, to.depthTexture, box, at.copy(box.min)); }
    },
    // (sideways only: a blit can't make depths deeper, so shadowLights starts the tiles again when the light's depth moves)
    shift(l, from, to, dx, dy) {
      const N = to.width; box.min.set(Math.max(0, dx), Math.max(0, dy)); box.max.set(box.min.x + N - Math.abs(dx), box.min.y + N - Math.abs(dy));
      r.state.setScissorTest(false); r.copyTextureToTexture(from.depthTexture, to.depthTexture, box, at.set(Math.max(0, -dx), Math.max(0, -dy)));
    },
    make(l) { const t = new WebGLRenderTarget(sh0(l).x, sh0(l).y, { depthBuffer: true }); t.depthTexture = new DepthTexture(t.width, t.height, UnsignedIntType); r.initRenderTarget(t); return t; },
  };
  sm.render = function (lights, sc, cam) {
    if (sm.enabled === false || (!sm.autoUpdate && !sm.needsUpdate)) return;
    const t0 = r.info.render.triangles, c0 = r.info.render.calls; used = 0;
    let split = null;
    for (const l of lights) { const sh = l.shadow; if (sh.needsUpdate && sh.map && sh.gsPlan && sh.gsPlan.mode !== 'full') { (split ||= []).push(l); sh.needsUpdate = false; } }
    draw.call(sm, lights, sc, cam);
    if (split) {
      scene = sc; camera = cam;
      try { for (const l of split) shadowSplit(l, ops); }
      finally { scene = camera = null; r.setRenderTarget(r.getRenderTarget(), r.getActiveCubeFace(), r.getActiveMipmapLevel()); }   // (the copies leave no target bound)
    }
    sm.needsUpdate = false;
    HD.info.shTris = (HD.info.shTris || 0) + r.info.render.triangles - t0; HD.info.shCalls = (HD.info.shCalls || 0) + r.info.render.calls - c0;
  };
}
const sh0 = l => l.shadow.mapSize;
// One light's still/moving shadow drawing, the same on WebGL and WebGPU. ops (each backend's own):
// draw(l, layers, keep, part, px) draws the map from the things on those layers (keep: over what is
// there; part: only that rectangle of it, [x, y, w, h] in tiles of px texels, emptied first unless
// kept); copy(l, from, to, parts, px) copies a depth picture, or those parts of it; shift(l, from, to,
// dx, dy, dz) copies it moved by whole texels (and deeper by dz); make(l) makes the copy's target.
function shadowSplit(l, ops) {
  const sh = l.shadow, plan = sh.gsPlan;
  if (sh.gsCache && (sh.gsCache.width !== sh.mapSize.x || sh.gsCache.height !== sh.mapSize.y)) { sh.gsCache.dispose(); sh.gsCache = null; }
  if (plan.mode === 'tiles') { shadowTiles(l, ops); return; }
  if (plan.mode === 'rebuild' || !sh.gsCache) {
    ops.draw(l, SH_STILL_BIT, false);
    ops.copy(l, sh.map, sh.gsCache ||= ops.make(l));
    ops.draw(l, SH_MOVE_BIT, true, null, 1, ops.one ? ops.none : null, sh.gsCache);
  }
  // (WebGPU, one pass: the map is cleared, the kept copy written into it and the moving things drawn over that, where
  // it was a copy of the whole map and then a pass that loaded it all again)
  else if (ops.one) ops.draw(l, SH_MOVE_BIT, false, null, sh.mapSize.x, ALL_OF_IT, sh.gsCache);
  else { ops.copy(l, sh.gsCache, sh.map); ops.draw(l, SH_MOVE_BIT, true); }
  HD.info.shSplit = (HD.info.shSplit || 0) + 1;
}
const ALL_OF_IT = [[0, 0, 1, 1]];
// A sun's map in tiles (shadow-tiles.js has the book-keeping and says why). The plan made in
// shadowLights is carried out here: the kept copy slides with the map when the sun has stepped a tile,
// the parts whose still things changed are drawn again and copied aside, the parts where only moving
// things changed get the kept copy back, and the moving things are drawn over what was put back.
function shadowTiles(l, ops) {
  const sh = l.shadow, st = sh.gsTiles, p = st.plan, px = sh.mapSize.x / st.T, I = HD.info;
  let cache = sh.gsCache;
  const one = !!ops.one;
  if (p.reset || !cache) {
    cache = sh.gsCache ||= ops.make(l);
    // (one pass: the rectangles that will ride in these two kinds of pass have their shaders made here, with one of no size)
    ops.draw(l, SH_STILL_BIT, false, null, px, one ? ops.none : null, null);
    ops.copy(l, sh.map, cache);
    ops.warm?.(l, sh.map, cache);
    ops.draw(l, SH_MOVE_BIT, true, null, px, one ? ops.none : null, cache);
    I.shTiles = (I.shTiles || 0) + st.T * st.T; I.shWhole = (I.shWhole || 0) + 1;
  } else if (one) {
    // WebGPU, where every pass on the map loads the whole of it into the chip's tile memory and stores it again: as
    // few passes as there can be. A part drawn again is emptied in the pass that draws it; a map that slid has no
    // moving things in it yet when its new parts are drawn, so the kept copy is one plain copy of it afterwards (no
    // pass); and the parts put back go in the pass of the moving things drawn over them. A frame where only things
    // that move changed is one pass (it was two), a sun's step with a new row and column four (it was seven).
    if (p.shift) { ops.shift(l, cache, sh.map, p.shift[0], p.shift[1], p.shift[2]); I.shSlid = (I.shSlid || 0) + 1; }
    for (const q of p.redo) ops.draw(l, SH_STILL_BIT, false, q, px);
    if (p.shift) ops.copy(l, sh.map, cache);
    else if (p.redo.length) ops.copy(l, sh.map, cache, p.redo, px);
    const whole = !p.movers || (p.movers[2] === st.T && p.movers[3] === st.T), put = p.back.length ? p.back : null;
    // (every tile put back: the map is cleared, not loaded, and the kept copy fills it)
    if (p.movers) ops.draw(l, SH_MOVE_BIT, !(put && p.put >= st.T * st.T), whole ? null : p.movers, px, put, cache);
    else if (put) ops.copy(l, cache, sh.map, put, px);
    I.shTiles = (I.shTiles || 0) + p.tiles; I.shPut = (I.shPut || 0) + p.put;
  } else {
    if (p.shift) { ops.shift(l, cache, sh.map, p.shift[0], p.shift[1], p.shift[2]); ops.copy(l, sh.map, cache); I.shSlid = (I.shSlid || 0) + 1; }
    for (const q of p.redo) ops.draw(l, SH_STILL_BIT, false, q, px);
    if (p.redo.length) ops.copy(l, sh.map, cache, p.redo, px);
    if (p.back.length) ops.copy(l, cache, sh.map, p.back, px);
    if (p.movers) ops.draw(l, SH_MOVE_BIT, true, p.movers[2] === st.T && p.movers[3] === st.T ? null : p.movers, px);
    I.shTiles = (I.shTiles || 0) + p.tiles; I.shPut = (I.shPut || 0) + p.put;
  }
  st.commit();
  I.shSplit = (I.shSplit || 0) + 1;
}
/** True if this device can draw Next Gen games. */
export const hasHD = () => !!renderer();
/** The shared WebGL renderer, for kit bakes (outdoors impostor()); null without 3D. */
export const bakeRenderer = () => renderer();
// A sky or a custom reflection scene can supply the entire environment. Only bake
// the fallback when a view actually needs it. PMREM already filters each roughness.
function studioGL() {
  if (envTex || !renderer()) return envTex;
  const room = new RoomEnvironment(), pm = new PMREMGenerator(R);
  try { envTex = pm.fromScene(room).texture; }
  finally { pm.dispose(); room.dispose(); }
  return envTex;
}
/** The studio reflections for lighting a thing drawn off screen (gs.models.icon): the bake renderer's, or a WebGPU renderer's (G: gpu.js webgpu()). */
export const bakeEnv = (G = null) => G ? gpuEnv(G) : studioGL();

// The final pass: bloom, tone mapping, sRGB and the colour grade in one full-screen pass (they used
// to be four: bloom blend, output, grade, plus bloom's own full-size copy). The grade is a vignette,
// fine film grain, a touch of lens fringing at the edges, and a hurt tint the game can pulse
// (v.hurt = 0..1). With no MSAA the same pass smooths jagged edges (a light FXAA).
//
// Bloom is a small chain: the bright parts are picked out into a half-size buffer, shrunk four more
// times, then grown back up, each step adding a softer copy. That's 9 tiny passes, where the old
// bloom took 13 bigger ones.
const QV = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const qmat = (fs, uniforms, o = {}) => new ShaderMaterial({ uniforms, vertexShader: QV, fragmentShader: fs, depthTest: false, depthWrite: false, ...o });
// bright parts only (what of each colour is over the bloom's threshold: bloom.js says why), 4 taps
const BRIGHT = `uniform sampler2D tDiffuse; uniform vec2 px; varying vec2 vUv;
  ${BLOOM_OVER_GLSL}
  vec4 pick(vec2 o){ vec3 c = texture2D(tDiffuse, vUv + o * px).rgb; float l = dot(c, vec3(.2126, .7152, .0722)), w = 1. / (1. + l);
    return vec4(c * bloomOver(c) * w, w); }
  void main(){ vec4 c = pick(vec2(-1., -1.)) + pick(vec2(1., -1.)) + pick(vec2(-1., 1.)) + pick(vec2(1., 1.)); gl_FragColor = vec4(c.rgb / c.a, 1.); }`;
// (the four taps weighed by 1 / (1 + brightness), Karis's average: one tiny very bright pixel, a glint on wet ground or a
// spark, no longer blooms into a square that flickers as it moves; even bright areas come out as before)
// a quarter the size, each pixel the exact average of a 4 x 4 block (four bilinear reads between texels; px: one source texel)
const BOX4 = `uniform sampler2D tDiffuse; uniform vec2 px; varying vec2 vUv;
  void main(){ gl_FragColor = vec4(.25 * (texture2D(tDiffuse, vUv + vec2(-px.x, -px.y)).rgb + texture2D(tDiffuse, vUv + vec2(px.x, -px.y)).rgb + texture2D(tDiffuse, vUv + vec2(-px.x, px.y)).rgb + texture2D(tDiffuse, vUv + px).rgb), 1.); }`;
const DOWN = `uniform sampler2D tDiffuse; uniform vec2 px; varying vec2 vUv;
  void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb * 4.;
    c += texture2D(tDiffuse, vUv + vec2(-px.x, -px.y)).rgb + texture2D(tDiffuse, vUv + vec2(px.x, -px.y)).rgb + texture2D(tDiffuse, vUv + vec2(-px.x, px.y)).rgb + texture2D(tDiffuse, vUv + px).rgb;
    gl_FragColor = vec4(c / 8., 1.); }`;
// v.film's anamorphic streaks, smeared sideways once at an eighth of the screen (bloom.js STREAK_TAPS a side, weighed as
// the streak fades), then read once in the final pass.
const STREAK = `uniform sampler2D tDiffuse; uniform float len; varying vec2 vUv;
  void main(){ vec3 s = vec3(0.); float ws = 0.;
    for (int j = 1; j <= ${STREAK_TAPS}; j++) { float f = float(j) / ${STREAK_TAPS}., w = exp(-3. * f); vec2 o = vec2(f * len, 0.); s += (texture2D(tDiffuse, vUv + o).rgb + texture2D(tDiffuse, vUv - o).rgb) * w; ws += 2. * w; }
    gl_FragColor = vec4(s / ws, 1.); }`;
const UP = `uniform sampler2D tDiffuse; uniform vec2 px; uniform float k; varying vec2 vUv;
  void main(){ vec3 c = texture2D(tDiffuse, vUv + vec2(-2. * px.x, 0.)).rgb + texture2D(tDiffuse, vUv + vec2(2. * px.x, 0.)).rgb + texture2D(tDiffuse, vUv + vec2(0., -2. * px.y)).rgb + texture2D(tDiffuse, vUv + vec2(0., 2. * px.y)).rgb;
    c += 2. * (texture2D(tDiffuse, vUv + vec2(-px.x, -px.y)).rgb + texture2D(tDiffuse, vUv + vec2(px.x, -px.y)).rgb + texture2D(tDiffuse, vUv + vec2(-px.x, px.y)).rgb + texture2D(tDiffuse, vUv + px).rgb);
    gl_FragColor = vec4(c / 12. * k, 1.); }`;
// The final pass's effects, each a named piece of the one shader (so the pass stays a single
// full-screen draw on phones, and each piece can be ported to a WebGPU node on its own). They run
// in this order; FINAL is them joined. Uniforms: the pass's own (FinalPass below).
export const FINAL_EFFECTS = [
  { name: 'head', what: 'uniforms, the tone mapping three leaves out under SGSR, helpers', glsl: `uniform sampler2D tDiffuse, tBloom, tBig, tSoft; uniform float t, hurt, vig, bloom, grain, oled, pain, low, beat, aimK; uniform vec2 px; varying vec2 vUv;
  uniform float gradeOn, sat, con, glare, aspect; uniform vec3 lo, hi, sunCol; uniform vec2 sunUV;
  uniform float fringe, gLum, gSize, gCol, flick;
  uniform sampler2D tBloom1;   // (the bloom's softer level: v.flare's ghosts)
  #ifdef FILM
  uniform sampler2D tStreak;   // (v.film's streaks, smeared sideways at an eighth of the screen: STREAK)
  uniform float hal, streak; uniform vec3 halTint, streakTint;
  #endif
  #ifdef LUT
  uniform highp sampler3D tLut; uniform float lutS, lutO, lutK;
  #endif
  #ifdef FLARE
  uniform sampler2D tDirt; uniform float flareTh, flareSp, flareFade, flareK, dirtK; uniform vec3 flareTint;
  #endif
  #ifdef STAR
  uniform sampler2D tStar; uniform float starK; uniform vec3 starTint;   // (v.star's spikes, read out of the hot points at a quarter of the screen: bloom.js starHot, starGlsl)
  #endif
${DROPS_HEAD}  // (three.js adds its tone mapping and sRGB helpers to every ShaderMaterial drawn to the screen; when
  // SGSR upscales after this pass, it draws into a buffer and three leaves tone mapping out, so here it is)
  #ifndef TONE_MAPPING
${ShaderChunk.tonemapping_pars_fragment}
  #endif
  float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  vec3 tex(vec2 p){ return texture2D(tDiffuse, p).rgb; }
  float luma(vec3 c){ float l = dot(c, vec3(.299, .587, .114)); return l / (1. + l); }
` },
  { name: 'main', what: 'start', glsl: `  void main(){
    vec2 d = vUv - .5; float r2 = dot(d, d);
` },
  { name: 'smooth', what: 'edge smoothing (FXAA, no MSAA) or lens fringing', glsl: `  #ifdef FXAA
    // light edge smoothing: find the edge direction from the four diagonal neighbours, blur along it
    vec3 cM = tex(vUv); float lM = luma(cM), lNW = luma(tex(vUv + vec2(-1., -1.) * px)), lNE = luma(tex(vUv + vec2(1., -1.) * px)),
      lSW = luma(tex(vUv + vec2(-1., 1.) * px)), lSE = luma(tex(vUv + vec2(1., 1.) * px));
    // (lMin / lMax, not lo / hi: those names are the grade's tints below)
    float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE))), lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
    vec3 col = cM;
    if (lMax - lMin > max(.04, lMax * .125)) {
      vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
      float rcp = 1. / (min(abs(dir.x), abs(dir.y)) + max((lNW + lNE + lSW + lSE) * .03125, .0078125));
      dir = clamp(dir * rcp, -8., 8.) * px;
      vec3 a = .5 * (tex(vUv + dir * (1. / 3. - .5)) + tex(vUv + dir * (2. / 3. - .5)));
      vec3 b = a * .5 + .25 * (tex(vUv - dir * .5) + tex(vUv + dir * .5));
      float lb = luma(b); col = lb < lMin || lb > lMax ? a : b;
    }
  #else
    vec2 off = d * r2 * fringe;
    vec3 col = vec3(tex(vUv + off).r, tex(vUv).g, tex(vUv - off).b);
  #endif
` },
  { name: 'react', what: 'the screen reacting to play: a hit\'s colour fringe (v.hit), aiming softens the edges (v.aiming)', glsl: `    // a hit splits the colours at the edges for a moment
    if (pain > 0.) { vec2 po = d * r2 * pain * .06; col.r = tex(vUv + po).r; col.b = tex(vUv - po).b; }
    // aiming: the edges go soft, softer further out (tSoft: a quarter-size picture, tBig: a sixteenth), the middle stays sharp
    if (aimK > 0.) col = mix(col, mix(texture2D(tSoft, vUv).rgb, texture2D(tBig, vUv).rgb, smoothstep(.12, .3, r2)), smoothstep(.04, .2, r2) * aimK * .8);
` },
  { name: 'bloom', what: 'bloom', glsl: `    col += texture2D(tBloom, vUv).rgb * bloom;
` },
  { name: 'film', what: 'film halation and anamorphic streaks (v.film)', glsl: `  #ifdef FILM
    // halation: light that went through the film and back off its base, a warm red glow round what is bright
    col += texture2D(tBloom, vUv).rgb * halTint * hal;
    // anamorphic streaks: what is bright smeared sideways, as an anamorphic lens draws it (STREAK)
    if (streak > 0.) col += texture2D(tStreak, vUv).rgb * streakTint * streak;
  #endif
` },
  { name: 'star', what: 'lens starbursts (v.star: the iris\'s diffraction spikes round lamps and headlights; bloom.js starPlan)', glsl: `  #ifdef STAR
    col += texture2D(tStar, vUv).rgb * starTint * starK * bloom;
  #endif
` },
  { name: 'flare', what: 'lens flare and dirt (v.flare: faint soft ghosts of what blooms, mirrored through the middle; bloom.js)', glsl: FLARE_GLSL },
  { name: 'drops', what: 'rain on the lens (v.drops: lens-drops.js; gs.sky.Weather lands them)', glsl: DROPS_GLSL },
  { name: 'grade', what: 'colour grade (v.grade)', glsl: `    // the game's colour grade (v.grade): saturation, contrast round mid grey, a tint for the shadows and one for the highlights
    if (gradeOn > .5) {
      float l = dot(col, vec3(.2126, .7152, .0722));
      col = max(mix(vec3(l), col, sat), 0.);
      col = pow(col / .18 + 1e-5, vec3(con)) * .18;
      col *= mix(lo, hi, smoothstep(.15, .85, clamp(log2(max(l, 0.) / .18 + 1e-4) * .16 + .5, 0., 1.)));
    }
    // hurt and low on health, the colour drains (v.hit, v.health)
    col = mix(col, vec3(dot(col, vec3(.2126, .7152, .0722))), clamp(pain * .5 + low * .65, 0., .9));
` },
  { name: 'glare', what: 'sun glare (v.glare)', glsl: `    // sun glare (v.glare): a soft bloom round the sun and two faint lens ghosts, only while the sun itself shows
    if (glare > 0.) {
      vec3 s0 = texture2D(tDiffuse, sunUV).rgb + texture2D(tDiffuse, sunUV + vec2(.006, 0.)).rgb + texture2D(tDiffuse, sunUV - vec2(.006, 0.)).rgb + texture2D(tDiffuse, sunUV + vec2(0., .008)).rgb + texture2D(tDiffuse, sunUV - vec2(0., .008)).rgb;
      float seen = smoothstep(1.5, 6., dot(s0, vec3(.2126, .7152, .0722)) * .2);
      vec2 q = (vUv - sunUV) * vec2(aspect, 1.), g1 = (vUv - (.5 - (sunUV - .5) * .55)) * vec2(aspect, 1.), g2 = (vUv - (.5 - (sunUV - .5) * 1.3)) * vec2(aspect, 1.);
      float gl = exp(-dot(q, q) * 14.) * .5 + exp(-length(q) * 6.) * .22 + (1. - smoothstep(.045, .06, length(g1))) * .05 + (1. - smoothstep(.08, .1, length(g2))) * .035;
      col += sunCol * gl * glare * seen;
    }
` },
  { name: 'tone', what: 'tone mapping (v.tone: ACES, Khronos Neutral or AgX; three.js\'s own) and sRGB', glsl: `    col = TONE_FN(col);
    col = sRGBTransferOETF(vec4(col, 1.)).rgb;
` },
  { name: 'lut', what: 'colour look (v.lut: a 3D lookup table, gs.hd.lut)', glsl: `  #ifdef LUT
    col = mix(col, texture(tLut, clamp(col, 0., 1.) * lutS + lutO).rgb, lutK);
  #endif
` },
  { name: 'oled', what: 'big bright areas a little dimmer while the phone saves power (OLED screens light each pixel, so a bright sky costs; heat.js oled)', glsl: `    // (tBig: the picture before tone mapping, each pixel the average of a 16 x 16 block (FinalPass.big): high only where
    // a big area is bright, so a small highlight, a spark or the sun's disc keeps its full brightness; blue a little
    // more, the costliest of an OLED's three lights)
    if (oled > 0.) col *= 1. - oled * smoothstep(.1, .7, dot(texture2D(tBig, vUv).rgb * toneMappingExposure, vec3(.2126, .7152, .0722))) * vec3(.9, .9, 1.2);
` },
  { name: 'vignette', what: 'vignette (closing in with a heartbeat when low on health, and a little when aiming)', glsl: `    col *= max(0., 1. - (vig + low * (.38 + .22 * beat) + aimK * .2) * smoothstep(.12, .62, r2 * 1.6));
` },
  { name: 'grain', what: 'film grain (v.film: following the brightness, in clumps, a touch of colour) and the film\'s flicker', glsl: `    if (flick != 0.) col *= 1. + (h(vec2(t * 3.1, 1.7)) - .5) * flick;
    if (grain > 0.) { vec2 gp = gSize > 1. ? floor(vUv / px / gSize) + .5 : vUv / px;
      float gl = clamp(dot(col, vec3(.2126, .7152, .0722)), 0., 1.), ga = grain * mix(1., .45 + 3.4 * gl * (1. - gl), gLum);
      vec3 g = vec3(h(gp + t) - .5);
      if (gCol > 0.) g = mix(g, vec3(h(gp + t + 17.3), h(gp + t + 41.7), h(gp + t + 71.1)) - .5, gCol);
      col += g * ga; }
` },
  { name: 'hurt', what: 'hurt tint (v.hurt, and a hit\'s pulse: v.hit)', glsl: `    col = mix(col, col * vec3(1.25, .45, .4) + vec3(.12, 0., 0.), max(hurt, pain * .8) * smoothstep(.04, .4, r2));
` },
  { name: 'out', what: 'end', glsl: `    gl_FragColor = vec4(col, 1.);
  }` },
];
const FINAL = FINAL_EFFECTS.map(e => e.glsl).join('');
// v.tone: which of three.js's tone mappers turns the light into screen colours. ACES (the film look,
// the default) pushes very bright colours towards yellow and white; Neutral (Khronos PBR Neutral)
// keeps colours true to the material; AgX keeps hue in bright light and rolls off softly (Blender's).
const TONE_FN = { aces: 'ACESFilmicToneMapping', neutral: 'NeutralToneMapping', agx: 'AgXToneMapping' };
const TONES = { aces: ACESFilmicToneMapping, neutral: NeutralToneMapping, agx: AgXToneMapping };
const MIPS = 5;
// v.film's looks (filmSet): halation (a warm glow round what is bright, from the bloom's pictures), grain (times the usual
// fine grain; it follows the brightness: most in the mid tones, least in deep shadow and highlights), grainSize (in drawn
// pixels: film grain comes in clumps), grainColour (0 grey, 1 a speck of colour in each channel), fringe (lens fringing at
// the edges; .012 is the view's usual), streaks (anamorphic: what is bright smeared sideways), streakLength (a part of the
// picture's width each way), flicker (the exposure wavering from frame to frame, as old film's does), and the tints.
const FILM_LOOKS = {
  film: { halation: .3, grain: 1.8, grainSize: 1.5, grainColour: .3, fringe: .02, streaks: 0, streakLength: .2, flicker: 0, halationTint: [1, .32, .1], streakTint: [.35, .55, 1] },
  anamorphic: { halation: .25, grain: 1.4, grainSize: 1.5, grainColour: .25, fringe: .028, streaks: .45, streakLength: .25, flicker: 0, halationTint: [1, .32, .1], streakTint: [.35, .55, 1] },
  old: { halation: .45, grain: 3.2, grainSize: 2, grainColour: .15, fringe: .03, streaks: 0, streakLength: .2, flicker: .05, halationTint: [1, .4, .15], streakTint: [.35, .55, 1] },
};
// The most the OLED dimming (FINAL_EFFECTS 'oled', hd3d-gpu.js the same) takes off a big bright area, in screen
// colours: a tenth (about a fifth of the light, a quarter of the blue), eased in over two seconds (heat.oled)
const OLED_MAX = .1;
class FinalPass extends Pass {
  constructor() {
    super(); this.needsSwap = false;
    this.bright = qmat(BRIGHT, { tDiffuse: { value: null }, px: { value: new Vector2() } });
    this.down = qmat(DOWN, { tDiffuse: { value: null }, px: { value: new Vector2() } });
    this.up = qmat(UP, { tDiffuse: { value: null }, px: { value: new Vector2() }, k: { value: 1 } }, { blending: ADD });
    this.final = qmat(FINAL, { tDiffuse: { value: null }, tBloom: { value: null }, tBig: { value: null }, tSoft: { value: null }, oled: { value: 0 }, pain: { value: 0 }, low: { value: 0 }, beat: { value: 0 }, aimK: { value: 0 }, t: { value: 0 }, hurt: { value: 0 }, vig: { value: .32 }, grain: { value: .035 }, bloom: { value: .7 }, px: { value: new Vector2(1, 1) }, toneMappingExposure: { value: 1 },
      gradeOn: { value: 0 }, sat: { value: 1 }, con: { value: 1 }, lo: { value: new Vector3(1, 1, 1) }, hi: { value: new Vector3(1, 1, 1) }, glare: { value: 0 }, sunUV: { value: new Vector2() }, sunCol: { value: new Color() }, aspect: { value: 1 }, tLut: { value: null }, lutS: { value: 1 }, lutO: { value: 0 }, lutK: { value: 1 }, tDirt: { value: null }, flareTh: { value: .3 }, flareSp: { value: .25 }, flareFade: { value: 25 }, flareK: { value: 1 }, dirtK: { value: 0 }, flareTint: { value: new Vector3(1, 1, 1) },
      drops: { value: Array.from({ length: DROPS_N }, () => new Vector4()) }, dropN: { value: 0 },
      fringe: { value: .012 }, gLum: { value: 0 }, gSize: { value: 1 }, gCol: { value: 0 }, flick: { value: 0 },
      tBloom1: { value: null }, tStreak: { value: null }, hal: { value: 0 }, streak: { value: 0 }, halTint: { value: new Vector3(1, .3, .1) }, streakTint: { value: new Vector3(.35, .55, 1) },
      tStar: { value: null }, starK: { value: 0 }, starTint: { value: new Vector3(1, 1, 1) } }, { defines: { SRGB_TRANSFER: '', TONE_FN: TONE_FN.aces } });
    this.starM = null; this.starT = null; this.starH = null; this.starHM = null; this.starKey = '';
    this.streakM = qmat(STREAK, { tDiffuse: { value: null }, len: { value: .2 } }); this.streakT = null;
    this.box = qmat(BOX4, { tDiffuse: { value: null }, px: { value: new Vector2() } }); this.big = [];   // (the OLED dimming's picture of how bright each area is: drawn only while it dims)
    this.quad = new FullScreenQuad(null); this.mips = []; this.scale = .5; this.w = 0; this.h = 0; this.fxaa = false; this.strength = .7;
  }
  setSize(w, h) {
    this.w = w; this.h = h;
    const qw = Math.max(1, Math.ceil(w / 4)), qh = Math.max(1, Math.ceil(h / 4));
    if (this.big[0]?.width !== qw || this.big[0]?.height !== qh) {
      for (const m of this.big) m.dispose();
      this.big = [[qw, qh], [Math.max(1, Math.ceil(qw / 4)), Math.max(1, Math.ceil(qh / 4))]].map(([x, y]) => new WebGLRenderTarget(x, y, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
    }
    const bw = Math.max(1, Math.round(w * this.scale)), bh = Math.max(1, Math.round(h * this.scale));
    if (this.mips[0] && this.mips[0].width === bw && this.mips[0].height === bh) return;
    for (const m of this.mips) m.dispose(); this.mips = []; this.streakT?.dispose(); this.streakT = null; this.starT?.dispose(); this.starT = null; this.starH?.dispose(); this.starH = null;
    for (let i = 0, x = bw, y = bh; i < MIPS && x >= 2 && y >= 2; i++, x = Math.max(1, x >> 1), y = Math.max(1, y >> 1))
      this.mips.push(new WebGLRenderTarget(x, y, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
  }
  setTone(t) { const f = TONE_FN[t] || TONE_FN.aces; if (this.final.defines.TONE_FN === f) return; this.final.defines.TONE_FN = f; this.final.needsUpdate = true; }
  // v.lut: the look's table (null: none) and how much of it (0..1)
  setLut(t, k = 1) {
    const u = this.final.uniforms, on = !!t && k > 0;
    if (on) { const n = t.image.width; u.tLut.value = t; u.lutS.value = (n - 1) / n; u.lutO.value = .5 / n; u.lutK.value = Math.min(1, k); }
    if (on === ('LUT' in this.final.defines)) return;
    if (on) this.final.defines.LUT = ''; else delete this.final.defines.LUT;
    this.final.needsUpdate = true;
  }
  // v.flare: lens flare ghosts and dirt (null: off; needs bloom)
  setFlare(f) {
    const u = this.final.uniforms, on = !!f;
    if (on) { u.flareTh.value = f.threshold; u.flareSp.value = f.spacing; u.flareFade.value = f.fade; u.flareK.value = f.strength; u.dirtK.value = f.dirt; u.flareTint.value.copy(f.tint); u.tDirt.value = f.dirtTex; }
    if (on === ('FLARE' in this.final.defines)) return;
    if (on) this.final.defines.FLARE = ''; else delete this.final.defines.FLARE;
    this.final.needsUpdate = true;
  }
  // v.star: lens starbursts (starSet: null for none; needs bloom). Its pass is made for the iris's blade count (starGlsl)
  setStar(st) {
    const u = this.final.uniforms, on = !!st;
    if (on) {
      u.starK.value = st.strength; u.starTint.value.copy(st.tint);
      if (this.starKey !== st.plan.key) { this.starM?.dispose(); this.starM = qmat(starGlsl(st.plan), { tDiffuse: { value: null }, len: { value: .15 }, turn: { value: 0 }, aspect: { value: 1 } }); this.starKey = st.plan.key; }
      const m = this.starM.uniforms; m.len.value = st.length; m.turn.value = st.turn;
    }
    this.starOn = on;
    if (on === ('STAR' in this.final.defines)) return;
    if (on) this.final.defines.STAR = ''; else delete this.final.defines.STAR;
    this.final.needsUpdate = true;
  }
  // v.drops: rain on the lens (null: none can land, and the loop is left out)
  setDrops(d) {
    const u = this.final.uniforms, on = !!d;
    if (on) { u.drops.value = d.vecs; u.dropN.value = d.count; }
    if (on === ('DROPS' in this.final.defines)) return;
    if (on) this.final.defines.DROPS = ''; else delete this.final.defines.DROPS;
    this.final.needsUpdate = true;
  }
  // v.film (filmSet: null for none): grain, fringing and flicker always; halation and streaks only with bloom (FILM)
  setFilm(f) {
    const u = this.final.uniforms;
    u.fringe.value = f ? f.fringe : .012; u.gLum.value = f ? 1 : 0; u.gSize.value = f ? f.grainSize : 1; u.gCol.value = f ? f.grainColour : 0; u.flick.value = f ? f.flicker : 0;
    const on = !!f && this.strength > 0 && (f.halation > 0 || f.streaks > 0);
    u.streak.value = 0;
    if (on) { u.hal.value = f.halation; u.streak.value = f.streaks; this.streakM.uniforms.len.value = f.streakLength; u.halTint.value.copy(f.halationTint); u.streakTint.value.copy(f.streakTint); }
    if (on === ('FILM' in this.final.defines)) return;
    if (on) this.final.defines.FILM = ''; else delete this.final.defines.FILM;
    this.final.needsUpdate = true;
  }
  setFxaa(on) { if (this.fxaa === on) return; this.fxaa = on; if (on) this.final.defines.FXAA = ''; else delete this.final.defines.FXAA; this.final.needsUpdate = true; }
  pass(r, mat, target) { this.quad.material = mat; r.setRenderTarget(target); this.quad.render(r); }
  render(r, writeBuffer, readBuffer) {
    const M = this.mips, F = this.final.uniforms, auto = r.autoClear;
    const on = this.strength > 0 && M.length > 1;
    if (on) {
      const b = this.bright.uniforms; b.tDiffuse.value = readBuffer.texture; b.px.value.set(.5 / readBuffer.width, .5 / readBuffer.height);
      this.pass(r, this.bright, M[0]);
      for (let i = 1; i < M.length; i++) { const u = this.down.uniforms; u.tDiffuse.value = M[i - 1].texture; u.px.value.set(1 / M[i - 1].width, 1 / M[i - 1].height); this.pass(r, this.down, M[i]); }
      if (this.starOn && 'STAR' in this.final.defines) {   // v.star's spikes, out of the hot points at a quarter of the screen
        // (first the hot points: what is far over the threshold, gathered from the picture itself at that size, as bloom.js starHot says why)
        const S = M[1], rt = () => new WebGLRenderTarget(S.width, S.height, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
        if (this.starT?.width !== S.width || this.starT?.height !== S.height) { this.starT?.dispose(); this.starH?.dispose(); this.starT = rt(); this.starH = rt(); }
        const h = (this.starHM ||= qmat(STAR_HOT_GLSL, { tDiffuse: { value: null }, tSur: { value: null }, px: { value: new Vector2() } })).uniforms;
        h.tDiffuse.value = readBuffer.texture; h.tSur.value = M[Math.min(3, M.length - 1)].texture; h.px.value.set(.25 / S.width, .25 / S.height); this.pass(r, this.starHM, this.starH);
        const u = this.starM.uniforms; u.tDiffuse.value = this.starH.texture; u.aspect.value = this.w / Math.max(1, this.h); this.pass(r, this.starM, this.starT); F.tStar.value = this.starT.texture;
      }
      r.autoClear = false;   // grow back up, adding a share of each softer level onto the sharper one (bloom.js: fall)
      for (let i = M.length - 1; i > 0; i--) { const u = this.up.uniforms; u.tDiffuse.value = M[i].texture; u.px.value.set(.5 / M[i].width, .5 / M[i].height); u.k.value = BLOOM.fall; this.pass(r, this.up, M[i - 1]); }
      r.autoClear = auto;
    }
    if (!(on && this.starOn)) F.tStar.value = M[0]?.texture ?? null;
    F.tDiffuse.value = readBuffer.texture; F.tBloom.value = M[0]?.texture ?? null; F.tBloom1.value = M[1]?.texture ?? M[0]?.texture ?? null; F.bloom.value = on ? this.strength * .8 : 0;
    if (on && F.streak.value > 0 && 'FILM' in this.final.defines) {   // v.film's streaks: smeared sideways at an eighth of the screen (STREAK)
      const S = M[2] || M[1];
      this.streakT ||= new WebGLRenderTarget(S.width, S.height, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
      this.streakM.uniforms.tDiffuse.value = S.texture; this.pass(r, this.streakM, this.streakT); F.tStreak.value = this.streakT.texture;
    } else F.tStreak.value = M[0]?.texture ?? null;
    if ((F.oled.value > 0 || F.aimK.value > 0 || !this.boxBuilt) && this.big.length) {   // the OLED dimming and aiming's soft edges: the picture averaged in 4 x 4 and 16 x 16 blocks
      this.boxBuilt = true;   // (drawn on the first frame too, so its shader is built under the loading screen, not at the first aim)
      const b = this.box.uniforms; b.tDiffuse.value = readBuffer.texture; b.px.value.set(1 / readBuffer.width, 1 / readBuffer.height); this.pass(r, this.box, this.big[0]);
      b.tDiffuse.value = this.big[0].texture; b.px.value.set(1 / this.big[0].width, 1 / this.big[0].height); this.pass(r, this.box, this.big[1]);
      F.tBig.value = this.big[1].texture; F.tSoft.value = this.big[0].texture;
    } else { F.oled.value = 0; F.aimK.value = 0; F.tBig.value = F.tSoft.value = M[0]?.texture ?? null; }
    F.toneMappingExposure.value = r.toneMappingExposure; F.px.value.set(1 / readBuffer.width, 1 / readBuffer.height);
    if (this.eyeView?.eye) {   // auto exposure's light meter, from the scene before tone mapping
      const v = this.eyeView, src = readBuffer.texture;
      v.eyeRead(() => {
        const M = this.eyeM ||= { rt: new WebGLRenderTarget(16, 16, { depthBuffer: false }), mat: qmat(EYE_FS, { tDiffuse: { value: null } }), px: new Uint8Array(1024) };
        M.mat.uniforms.tDiffuse.value = src; this.pass(r, M.mat, M.rt);
        return r.readRenderTargetPixelsAsync(M.rt, 0, 0, 16, 16, M.px);
      });
    }
    this.pass(r, this.final, this.renderToScreen ? null : writeBuffer);
  }
  dispose() { this.eyeM?.rt.dispose(); this.eyeM?.mat.dispose(); for (const m of [...this.mips, ...this.big]) m.dispose(); for (const m of [this.bright, this.down, this.up, this.final, this.box, this.starM, this.starHM]) m?.dispose(); this.starT?.dispose(); this.starH?.dispose(); this.quad.dispose(); }
}
// Sun shafts (v.shafts): light streaming past trees, through windows and round a hill top. A small
// pass of its own (so it can be swapped for a WebGPU node later without touching the final pass):
// the bright sky near the sun is picked out at quarter size, smeared towards the sun, and added
// back on top. Where something blocks the sky, the streak has a gap: that's the shaft.
// A sky that is light, not paint (Sky physical) is far brighter round the sun: it says how bright
// (v.shaftsAt), and the mask then only picks out the sky nearer the sun, capped and scaled back, so
// the shafts look the same as with a painted sky and never white out the screen.
const SHAFT_MASK = `uniform sampler2D tDiffuse; uniform vec2 sunUV; uniform float aspect, thr, hi, cap, gain; varying vec2 vUv;
  void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; float l = dot(c, vec3(.2126, .7152, .0722)); if (l > cap) { c *= cap / l; l = cap; } c *= gain;
    vec2 q = (vUv - sunUV) * vec2(aspect, 1.); float near = exp(-dot(q, q) * 3.);
    gl_FragColor = vec4(c * smoothstep(thr, hi, l) * near, 1.); }`;
const SHAFT_BLUR = `uniform sampler2D tDiffuse; uniform vec2 sunUV; uniform float decay, density; varying vec2 vUv;
  #define N 24
  void main(){ vec2 d = (vUv - sunUV) * density / float(N); vec2 p = vUv; vec3 sum = vec3(0.); float w = 1.;
    for (int i = 0; i < N; i++) { p -= d; sum += texture2D(tDiffuse, p).rgb * w; w *= decay; }
    gl_FragColor = vec4(sum / float(N) * 2.2, 1.); }`;
const SHAFT_ADD = `uniform sampler2D tDiffuse, tShaft; uniform float strength; uniform vec3 tint; varying vec2 vUv;
  void main(){ gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb + texture2D(tShaft, vUv).rgb * tint * strength, 1.); }`;
class ShaftsPass extends Pass {
  constructor() {
    super(); this.needsSwap = true; this.strength = 0;
    this.mask = qmat(SHAFT_MASK, { tDiffuse: { value: null }, sunUV: { value: new Vector2(.5, .5) }, aspect: { value: 1 }, thr: { value: 1.1 }, hi: { value: 2.42 }, cap: { value: 1e9 }, gain: { value: 1 } });
    this.blur = qmat(SHAFT_BLUR, { tDiffuse: { value: null }, sunUV: { value: new Vector2(.5, .5) }, decay: { value: .955 }, density: { value: .9 } });
    this.add = qmat(SHAFT_ADD, { tDiffuse: { value: null }, tShaft: { value: null }, strength: { value: 0 }, tint: { value: new Color(1, .9, .75) } });
    this.quad = new FullScreenQuad(null); this.a = null; this.b = null;
  }
  setSize(w, h) {
    const bw = Math.max(8, Math.round(w / 4)), bh = Math.max(8, Math.round(h / 4));
    if (this.a?.width === bw && this.a?.height === bh) return;
    this.a?.dispose(); this.b?.dispose();
    const o = { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter };
    this.a = new WebGLRenderTarget(bw, bh, o); this.b = new WebGLRenderTarget(bw, bh, o);
  }
  /** How bright the sky is that starts a shaft (1.1 for a painted sky; brighter skies pass more). */
  bright(at = 1.1) { const u = this.mask.uniforms, t = Math.max(1.1, at), lit = t > 1.1; u.thr.value = t; u.hi.value = lit ? t * 1.2 : t * 2.2; u.cap.value = lit ? t * 1.2 : 1e9; u.gain.value = 1.1 / t; }
  /** Where the sun is on screen (0..1) and how much it shows (0 hides the shafts). */
  aim(uv, aspect, amount, col) { this.mask.uniforms.sunUV.value.copy(uv); this.blur.uniforms.sunUV.value.copy(uv); this.mask.uniforms.aspect.value = aspect; this.amount = amount; if (col) this.add.uniforms.tint.value.copy(col); }
  pass(r, mat, target) { this.quad.material = mat; r.setRenderTarget(target); this.quad.render(r); }
  render(r, writeBuffer, readBuffer) {
    const on = this.strength * (this.amount || 0);
    if (on > 0 && this.a) {
      this.mask.uniforms.tDiffuse.value = readBuffer.texture; this.pass(r, this.mask, this.a);
      this.blur.uniforms.tDiffuse.value = this.a.texture; this.pass(r, this.blur, this.b);
    }
    const u = this.add.uniforms; u.tDiffuse.value = readBuffer.texture; u.tShaft.value = this.b?.texture ?? null; u.strength.value = on > 0 ? on : 0;
    this.pass(r, this.add, this.renderToScreen ? null : writeBuffer);
  }
  dispose() { this.a?.dispose(); this.b?.dispose(); for (const m of [this.mask, this.blur, this.add]) m.dispose(); this.quad.dispose(); }
}

// Depth of field (v.focus = { at, range, depth, blur }): what's `at` metres away (give or take
// `range`) stays sharp, the rest goes soft, fully so `depth` x `at` metres nearer or further on; blur
// is the widest blur in pixels. A pass of its own, reading the depth picture the ambient occlusion
// already draws (so high and ultra only, and no second scene draw). See-through things (leaf cards)
// aren't in that picture: they take the depth of what's behind them.
// With v.lens (lens.js) the blur is a real lens's instead (phys: pixels of blur per dioptre, the focus in dioptres, the
// widest blur, on), and the sky is as far as can be; WebGPU draws it with bokeh discs (hd3d-gpu-lens.js), this is the fallback.
// A lens's blur can be 40 pixels across on a phone, where 16 taps of the sharp picture leave a bright lamp as a ring of
// dots: so it reads a copy at half size whose smaller sizes (mipmaps) are made by the chip, each tap from the size
// whose texels are as wide as the gaps between taps. That copy holds only what is itself out of focus (colour times
// how soft it is, and how soft it is), so a sharp thing never bleeds into the blur round it.
const DOF_PRE = `uniform sampler2D tDiffuse, tDepth; uniform vec4 phys; uniform float cn, cf; varying vec2 vUv;
  void main(){ float d = texture2D(tDepth, vUv).x, z = d >= 1. ? 1e9 : cn * cf / (cf - d * (cf - cn));
    float r = min(abs(phys.x * (phys.y - 1. / z)), phys.z), w = smoothstep(.5, 2.5, r);
    gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb * w, w); }`;
const DOF = `uniform sampler2D tDiffuse, tDepth, tPre; uniform vec2 px; uniform vec4 lens, phys; uniform float cn, cf; varying vec2 vUv;
  float dist(vec2 uv){ float d = texture2D(tDepth, uv).x; return d >= 1. ? (phys.w > .5 ? 1e9 : 0.) : cn * cf / (cf - d * (cf - cn)); }
  float coc(float z){ if (phys.w > .5) return clamp(abs(phys.x * (phys.y - 1. / z)) / phys.z, 0., 1.);
    return z <= 0. ? 0. : clamp((abs(z - lens.x) - lens.y) / max(lens.x * lens.z, 1e-3), 0., 1.); }
  void main(){ vec3 base = texture2D(tDiffuse, vUv).rgb; float z = dist(vUv), c = coc(z);
    if (c * lens.w < .5) { gl_FragColor = vec4(base, 1.); return; }
    if (phys.w > .5) {   // a lens: 24 taps of the half-size copy, at the size that fills the gaps between them
      float R = c * lens.w, lod = max(0., log2(R * .36 * .5));
      vec3 sum = base; float wsum = 1.;
      for (int i = 1; i < 24; i++) { float r = sqrt(float(i) / 23.) * .82, a = float(i) * 2.39996;
        vec2 o = vec2(cos(a), sin(a)) * r * R * px; float zs = dist(vUv + o);
        float w = zs < z ? coc(zs) : 1.;   // a sharp thing in front doesn't smear over a soft background
        vec4 s = textureLod(tPre, vUv + o, lod); sum += s.rgb * w; wsum += s.a * w; }
      gl_FragColor = vec4(sum / wsum, 1.); return; }
    vec3 sum = base; float wsum = 1.;
    for (int i = 1; i < 16; i++) { float r = sqrt(float(i) / 15.), a = float(i) * 2.39996;
      vec2 o = vec2(cos(a), sin(a)) * r * c * lens.w * px; float zs = dist(vUv + o), cs = coc(zs);
      float w = zs > 0. && zs < z ? cs : 1.;   // a sharp thing in front doesn't smear over a soft background
      sum += texture2D(tDiffuse, vUv + o).rgb * w; wsum += w; }
    gl_FragColor = vec4(sum / wsum, 1.); }`;
// v.lens's autofocus: the distance at nine points round the spot, as log2(metres) in two bytes, and the sky (lens.js afTake)
const AF_FS = `uniform sampler2D tDepth; uniform float cn, cf; uniform vec4 af; varying vec2 vUv;
  void main(){ float d = texture2D(tDepth, af.xy + (vUv - .5) * 2. * af.zw).x, z = cn * cf / (cf - min(d, .999999) * (cf - cn));
    float n = clamp((log2(z) - (${AF_LOG[0]}.)) / ${AF_LOG[1]}., 0., 1.) * 65535., hi = floor(n / 256.);
    gl_FragColor = vec4(hi / 255., (n - hi * 256.) / 255., d >= 1. ? 1. : 0., 1.); }`;
class DofPass extends Pass {
  constructor() {
    super(); this.needsSwap = true;
    this.mat = qmat(DOF, { tDiffuse: { value: null }, tDepth: { value: null }, tPre: { value: null }, px: { value: new Vector2() }, lens: { value: new Vector4() }, phys: { value: new Vector4() }, cn: { value: .1 }, cf: { value: 1000 } });
    this.quad = new FullScreenQuad(this.mat); this.pre = null; this.preM = null;
    this.view = null; this.af = null;   // (v.lens with focus 'auto': the view, and its lens numbers)
  }
  render(r, writeBuffer, readBuffer) {
    const u = this.mat.uniforms; u.tDiffuse.value = readBuffer.texture; u.px.value.set(1 / readBuffer.width, 1 / readBuffer.height);
    const L = this.af;
    if (L && this.view) this.view.lensRead(() => {
      const M = this.afM ||= { rt: new WebGLRenderTarget(3, 3, { depthBuffer: false }), mat: qmat(AF_FS, { tDepth: { value: null }, cn: { value: .1 }, cf: { value: 1000 }, af: { value: new Vector4() } }), px: new Uint8Array(36) };
      M.quad ||= new FullScreenQuad(M.mat);
      const a = M.mat.uniforms; a.tDepth.value = u.tDepth.value; a.cn.value = u.cn.value; a.cf.value = u.cf.value;
      a.af.value.set(L.spot[0], 1 - L.spot[1], .025 * readBuffer.height / Math.max(1, readBuffer.width), .025);
      r.setRenderTarget(M.rt); M.quad.render(r);
      return r.readRenderTargetPixelsAsync(M.rt, 0, 0, 3, 3, M.px);
    });
    if (u.phys.value.w > .5) {   // (a lens: the half-size copy of what is out of focus, its smaller sizes made as it is drawn)
      const w = Math.max(1, readBuffer.width >> 1), h = Math.max(1, readBuffer.height >> 1);
      if (this.pre?.width !== w || this.pre?.height !== h) { this.pre?.dispose(); this.pre = new WebGLRenderTarget(w, h, { type: HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter }); }
      const m = this.preM ||= qmat(DOF_PRE, { tDiffuse: { value: null }, tDepth: { value: null }, phys: { value: new Vector4() }, cn: { value: .1 }, cf: { value: 1000 } }), a = m.uniforms;
      a.tDiffuse.value = readBuffer.texture; a.tDepth.value = u.tDepth.value; a.phys.value.copy(u.phys.value); a.cn.value = u.cn.value; a.cf.value = u.cf.value;
      this.quad.material = m; r.setRenderTarget(this.pre); this.quad.render(r); this.quad.material = this.mat;
      u.tPre.value = this.pre.texture;
    } else u.tPre.value = null;
    r.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(r);
  }
  dispose() { this.mat.dispose(); this.quad.dispose(); this.pre?.dispose(); this.preM?.dispose(); if (this.afM) { this.afM.rt.dispose(); this.afM.mat.dispose(); this.afM.quad?.dispose(); } }
}

// Volumetric light (v.beams = { light, density, far, glow, strength }): light seen in the air, with the
// shadows cutting it into beams (sun through trees or a window, a lamp's cone in a dusty room). Each
// pixel steps along its view ray (`steps`, 24 by default, jittered, to the surface or `far` metres), asks the
// light's shadow map at each step whether the light reaches there, and adds up how much air is lit,
// weighted toward looking at the light (a Henyey-Greenstein phase, glow 0..0.9). Drawn at half size, then
// softened and added on top in the light's colour. The same steps as three.js's GodraysNode (from
// three-good-godrays), written out for both renderers so WebGL and WebGPU draw the same beams and
// keep working when the kit resizes a shadow map. Sun and spot lights; high and ultra (it reads the
// depth the ambient occlusion draws), and only where the light has shadows (no shadows: plain glowing air).
const VOL_MAX = 48;
const VOL = `uniform sampler2D tDepth; uniform highp sampler2DShadow tShadow; uniform mat4 shadowM, invProj, camWorld; uniform vec3 camPos, lDir, lPos;
  uniform vec4 lt; uniform float density, far, g, hasShadow, steps; varying vec2 vUv;
  // lt: kind (0 sun, 1 spot), the cone's edge and full cosines, the spot's reach
  float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
  void main(){
    float d = texture2D(tDepth, vUv).x;
    vec4 v = invProj * vec4(vUv * 2. - 1., d * 2. - 1., 1.); v /= v.w;
    vec3 rd = (camWorld * vec4(v.xyz, 1.)).xyz - camPos; float L = length(rd); rd /= max(L, 1e-4);
    L = d >= 1. ? far : min(L, far);
    float dt = L / steps, t = dt * ign(gl_FragCoord.xy), sum = 0.;
    for (int i = 0; i < ${VOL_MAX}; i++) { if (float(i) >= steps) break;
      vec3 p = camPos + rd * t; vec4 s = shadowM * vec4(p, 1.); s.xyz /= s.w;
      bool inside = s.w > 0. && all(greaterThanEqual(s.xyz, vec3(0.))) && all(lessThanEqual(s.xyz, vec3(1.)));
      float lit = inside && hasShadow > .5 ? texture(tShadow, s.xyz) : 1.;
      vec3 toL = -lDir;
      if (lt.x > .5) { vec3 q = p - lPos; float dl = length(q); q /= max(dl, 1e-4); toL = -q; lit *= smoothstep(lt.y, lt.z, dot(q, lDir)) / (1. + dl * dl / (lt.w * lt.w)); }
      float c = dot(rd, toL);
      sum += lit * (1. - g * g) / pow(1. + g * g - 2. * g * c, 1.5) * .25; t += dt;
    }
    gl_FragColor = vec4(1. - exp(-density * L * sum / steps), 0., 0., 1.); }`;
const VOL_ADD = `uniform sampler2D tDiffuse, tVol; uniform vec2 vpx; uniform vec3 tint; varying vec2 vUv;
  void main(){ float a = texture2D(tVol, vUv + vpx * vec2(-1, -1)).r + texture2D(tVol, vUv + vpx * vec2(1, -1)).r
    + texture2D(tVol, vUv + vpx * vec2(-1, 1)).r + texture2D(tVol, vUv + vpx * vec2(1, 1)).r;
    gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb + tint * a * .25, 1.); }`;
/** The numbers both renderers draw v.beams with this frame (into v._bm), or null when there's no light to use. */
function beamsFrame(v) {
  const b = v.beams, L = b?.light || v.sun; if (!b || !L || !(L.isDirectionalLight || L.isSpotLight)) return null;
  const m = v._bm ||= { lDir: new Vector3(), lPos: new Vector3(), lt: new Vector4(), tint: new Color(), shadowM: null, map: null, density: 0, far: 0, g: 0, steps: 24 };
  L.updateMatrixWorld(); L.target.updateMatrixWorld();
  L.getWorldPosition(m.lPos); L.target.getWorldPosition(m.lDir); m.lDir.sub(m.lPos).normalize();
  const spot = !!L.isSpotLight, a = spot ? L.angle : 0;
  m.lt.set(spot ? 1 : 0, Math.cos(a), Math.cos(a * (1 - (L.penumbra || 0)) * .999), spot ? L.distance || 20 : 1); m.light = L;
  m.map = L.castShadow && L.shadow?.map?.depthTexture || null; m.shadowM = L.shadow.matrix;   // (the light's own: the renderer updates it when it redraws the map this frame)
  m.tint.copy(L.color).multiplyScalar(Math.max(0, b.strength ?? 1));
  m.density = Math.max(0, b.density ?? .02); m.far = Math.max(1, b.far ?? 60); m.g = Math.min(.9, Math.max(0, b.glow ?? .5)); m.steps = Math.round(Math.min(VOL_MAX, Math.max(4, b.steps ?? 24)));
  return m;
}
// froxel fog (v.fog3d, WebGPU: hd3d-gpu.js froxels): this frame's numbers for it
const FOG_C = new Color(), FOG_L = [];
function fogFrame(v) {
  const f = v.fog3d, m = v._fz ||= { colour: new Color(), ambient: new Color(), sunDir: new Vector3(0, 1, 0), sunCol: new Color(), shadow: null, shadowM: null, lamps: [], wind: [1, .4], t: 0 };
  m.near = v.cam.near; m.far = Math.max(5, f.far ?? 60); m.density = Math.max(0, f.density ?? .03); m.height = f.height ?? 0; m.falloff = Math.max(0, f.falloff ?? .15);
  m.noise = Math.min(1, Math.max(0, f.noise ?? .5)); m.g = Math.min(.9, Math.max(-.5, f.glow ?? .4)); m.wind = f.wind || m.wind; m.t = v.t;
  m.colour.set(f.colour ?? '#c8d0d8'); m.ambient.setScalar(f.ambient ?? .35);
  const L = v.sun;
  if (L?.isDirectionalLight && L.visible) {
    L.updateMatrixWorld(); L.target.updateMatrixWorld(); L.getWorldPosition(m.sunDir); L.target.getWorldPosition(GV); m.sunDir.sub(GV).normalize();
    m.sunCol.copy(L.color).multiplyScalar(L.intensity * (f.strength ?? 1) * 4);
    m.shadow = L.castShadow && L.shadow?.map?.depthTexture || null; m.shadowM = L.shadow.matrix;
  } else { m.sunCol.setRGB(0, 0, 0); m.shadow = null; }
  // the nearest lit lamps (point and spot lights), up to 8
  FOG_L.length = 0; const cp = CW.setFromMatrixPosition(v.cam.matrixWorld);   // (where the frame's matrices put it, as the lamps are: origin.js)
  if (f.lamps !== false) eachShown(v.scene, o => { if ((o.isPointLight || o.isSpotLight) && o.intensity > 0) FOG_L.push(o); });
  if (FOG_L.length > 8) FOG_L.sort((a, b) => a.getWorldPosition(GV).distanceToSquared(cp) - b.getWorldPosition(GW).distanceToSquared(cp));
  const n = Math.min(8, FOG_L.length);
  while (m.lamps.length < n) m.lamps.push({ p: new Vector4(), c: new Vector4() });
  m.lamps.length = n;
  for (let i = 0; i < n; i++) { const o = FOG_L[i]; o.getWorldPosition(GV); m.lamps[i].p.set(GV.x, GV.y, GV.z, o.distance || 10); FOG_C.copy(o.color).multiplyScalar(o.intensity * (f.strength ?? 1)); m.lamps[i].c.set(FOG_C.r, FOG_C.g, FOG_C.b, 0); }
  FOG_L.length = 0;
  return m;
}
// ray traced reflections (hd3d-gpu-trace.js): what lights a spot a ray hit that the camera can't see. The sun,
// the sky's light, the nearest lamps (point and spot lights, up to 8) and the scene's fog
const TR_L = [], seenIn = (o, scene) => { for (let p = o; p; p = p.parent) { if (!p.visible) return false; if (p === scene) return true; } return false; };
function traceLights(v, list) {
  const m = v._trl ||= { far: 120, sunMap: null, sunM: null, sunDir: new Vector3(0, 1, 0), sunCol: new Color(), sky: new Color(), ground: new Color(), envI: 1, fogCol: new Color(), fogK: 0, lamps: [] };
  m.far = Math.min(v.cam.far, 500); m.envI = v.scene.environmentIntensity ?? 1;
  let sun = v.sun?.isDirectionalLight && v.sun.visible && v.sun.intensity > 0 ? v.sun : null;
  m.sky.setRGB(0, 0, 0); m.ground.setRGB(0, 0, 0); TR_L.length = 0;
  for (const o of list) {
    if (!(o.intensity > 0) || !seenIn(o, v.scene)) continue;
    if (o.isPointLight || o.isSpotLight) TR_L.push(o);
    else if (o.isHemisphereLight) { m.sky.r += o.color.r * o.intensity; m.sky.g += o.color.g * o.intensity; m.sky.b += o.color.b * o.intensity; m.ground.r += o.groundColor.r * o.intensity; m.ground.g += o.groundColor.g * o.intensity; m.ground.b += o.groundColor.b * o.intensity; }
    else if (o.isAmbientLight) { FOG_C.copy(o.color).multiplyScalar(o.intensity); m.sky.add(FOG_C); m.ground.add(FOG_C); }
    else if (o.isDirectionalLight && !sun && o.name !== 'sun-near') sun = o;
  }
  if (sun) { sun.getWorldPosition(m.sunDir); sun.target.getWorldPosition(GV); m.sunDir.sub(GV).normalize(); m.sunCol.copy(sun.color).multiplyScalar(sun.intensity); } else m.sunCol.setRGB(0, 0, 0);
  // (the sun's shadow map, where it has one: a hit it covers reads its sun from it in place of a shadow ray, HD.traceSunMap)
  m.sunMap = sun && HD.traceSunMap !== false && sun.castShadow && sun.shadow?.map?.depthTexture || null; m.sunM = m.sunMap ? sun.shadow.matrix : null;
  const f = v.scene.fog; if (f?.isFogExp2) { m.fogCol.copy(f.color); m.fogK = f.density; } else m.fogK = 0;
  const cp = CW.setFromMatrixPosition(v.cam.matrixWorld);
  // every lamp (hd3d-gpu-lamps.js, where the chip can list them): the frame's lamp spots, the pool that lights the nearest,
  // and the scene's other point and spot lights. The spots count while the game places them, or the pool still has a
  // light lit (a game that placed its lamps once); a game that turns its lamps off for the day leaves them all dark
  const P = v.lampPool, pl = m.extra ||= []; pl.length = 0; (m.cam ||= new Vector3()).copy(cp);
  m.pool = P || null; m.spots = P?.spots && (performance.now() - (P.placedAt ?? -1e9) < 250 || v.lamps.some(l => l.visible && l.intensity > 0)) ? P.spots : null;
  const served = m.spots ? (m.served ||= new Set()) : null; if (served) { served.clear(); for (const l of P.used.values()) served.add(l); }
  for (const o of TR_L) if (!served?.has(o)) pl.push(o);
  if (TR_L.length > 8) TR_L.sort((a, b) => a.getWorldPosition(GV).distanceToSquared(cp) - b.getWorldPosition(GW).distanceToSquared(cp));
  const n = Math.min(8, TR_L.length);
  while (m.lamps.length < n) m.lamps.push({ p: new Vector4(), c: new Vector4(), d: new Vector4(), k: new Vector4() });
  m.lamps.length = n;
  for (let i = 0; i < n; i++) {
    const o = TR_L[i], l = m.lamps[i]; o.getWorldPosition(GV); l.p.set(GV.x, GV.y, GV.z, o.distance || 0);
    l.c.set(o.color.r * o.intensity, o.color.g * o.intensity, o.color.b * o.intensity, o.decay ?? 2);
    if (o.isSpotLight) { o.target.getWorldPosition(GW).sub(GV).normalize(); l.d.set(GW.x, GW.y, GW.z, 0); l.k.set(Math.cos(o.angle), Math.cos(o.angle * (1 - (o.penumbra || 0))), 1, 0); }
    else { l.d.set(0, -1, 0, 0); l.k.set(-1, 1, 0, 0); }
  }
  TR_L.length = 0;
  return m;
}
class BeamsPass extends Pass {
  constructor() {
    super(); this.needsSwap = true; this.a = null;
    this.vol = qmat(VOL, { tDepth: { value: null }, tShadow: { value: null }, shadowM: { value: new Matrix4() }, invProj: { value: new Matrix4() }, camWorld: { value: new Matrix4() },
      camPos: { value: new Vector3() }, lDir: { value: new Vector3() }, lPos: { value: new Vector3() }, lt: { value: new Vector4() }, density: { value: 0 }, far: { value: 60 }, g: { value: .5 }, hasShadow: { value: 0 }, steps: { value: 24 } });
    this.add = qmat(VOL_ADD, { tDiffuse: { value: null }, tVol: { value: null }, vpx: { value: new Vector2() }, tint: { value: new Color() } });
    this.quad = new FullScreenQuad(null);
  }
  setSize(w, h) {
    const bw = Math.max(8, Math.round(w / 2)), bh = Math.max(8, Math.round(h / 2));
    if (this.a?.width === bw && this.a?.height === bh) return;
    this.a?.dispose(); this.a = new WebGLRenderTarget(bw, bh, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  }
  /** m: beamsFrame(); depth: the camera's depth picture; cam: the camera. */
  aim(m, depth, cam) {
    const u = this.vol.uniforms;
    u.tDepth.value = depth; u.tShadow.value = m.map; u.hasShadow.value = m.map ? 1 : 0; u.shadowM.value = m.shadowM;
    u.invProj.value.copy(cam.projectionMatrixInverse); u.camWorld.value.copy(cam.matrixWorld); cam.getWorldPosition(u.camPos.value);
    u.lDir.value.copy(m.lDir); u.lPos.value.copy(m.lPos); u.lt.value.copy(m.lt); u.density.value = m.density; u.far.value = m.far; u.g.value = m.g; u.steps.value = m.steps;
    this.add.uniforms.tint.value.copy(m.tint);
  }
  render(r, writeBuffer, readBuffer) {
    this.quad.material = this.vol; r.setRenderTarget(this.a); this.quad.render(r);
    const u = this.add.uniforms; u.tDiffuse.value = readBuffer.texture; u.tVol.value = this.a.texture; u.vpx.value.set(1 / this.a.width, 1 / this.a.height);
    this.quad.material = this.add; r.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(r);
  }
  dispose() { this.a?.dispose(); this.vol.dispose(); this.add.dispose(); this.quad.dispose(); }
}

// Motion blur (v.motionBlur = { amount, max, sharp }): each pixel is smeared along how far it moved on
// screen since the last frame as the camera turned and moved, found from its depth and the camera's
// last frame (so the world blurs in a fast turn or at speed). amount: how much of that move (0.5 = a
// half-frame shutter); max: the longest smear, as a part of the screen's width; sharp: things nearer
// than this many metres stay sharp (the car or hands the camera carries move with it). Camera motion
// only, the same on WebGL and WebGPU (things moving by themselves don't blur: that needs each object's
// own motion, which WebGL doesn't draw). High and ultra (it reads the ambient occlusion's depth).
const MB_N = 8;
const MB = `uniform sampler2D tDiffuse, tDepth; uniform mat4 invProj, camWorld, prevVP; uniform vec4 mb; uniform vec2 px; varying vec2 vUv;
  // mb: amount, max (screen widths), sharp (metres), aspect
  void main(){ vec3 base = texture2D(tDiffuse, vUv).rgb; float d = texture2D(tDepth, vUv).x;
    vec4 v = invProj * vec4(vUv * 2. - 1., d * 2. - 1., 1.); v /= v.w;
    vec4 pc = prevVP * (camWorld * vec4(v.xyz, 1.)); vec2 pu = pc.xy / max(pc.w, 1e-4) * .5 + .5;
    vec2 vel = (vUv - pu) * mb.x; vec2 vs = vel * vec2(mb.w, 1.); float l = length(vs), mx = mb.y * mb.w;
    if (pc.w <= 0.) vel = vec2(0.); else if (l > mx) vel *= mx / l;
    vel *= d >= 1. ? 1. : smoothstep(mb.z, mb.z * 1.5 + .01, -v.z);
    if (length(vel / px) < .75) { gl_FragColor = vec4(base, 1.); return; }
    vec3 sum = vec3(0.);
    for (int i = 0; i < ${MB_N}; i++) sum += texture2D(tDiffuse, vUv + vel * (float(i) / ${MB_N - 1}. - .5)).rgb;
    gl_FragColor = vec4(sum / ${MB_N}., 1.); }`;
/** The numbers both renderers blur with this frame (into v._mbm): call once per frame before drawing. cut: the camera jumped. */
function blurFrame(v, cut) {
  const b = v.motionBlur, cam = v.cam, m = v._mbm ||= { prev: new Matrix4(), cur: new Matrix4(), prevVP: new Matrix4(), has: false, mb: new Vector4() };
  cam.updateMatrixWorld(); m.cur.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  m.prevVP.copy(m.has && !cut ? m.prev : m.cur); m.prev.copy(m.cur); m.has = true;
  if (!b) return null;
  m.mb.set(Math.max(0, v._ls?.mb ?? b.amount ?? .5), Math.max(0, b.max ?? .04), Math.max(0, b.sharp ?? 0), v.W / v.H);
  m.obj = b.objects !== false && !cut && m.had ? 1 : 0; m.had = true;   // (WebGPU: each thing's own move, not just the camera's)
  return m;
}
class BlurPass extends Pass {
  constructor() {
    super(); this.needsSwap = true;
    this.mat = qmat(MB, { tDiffuse: { value: null }, tDepth: { value: null }, invProj: { value: new Matrix4() }, camWorld: { value: new Matrix4() }, prevVP: { value: new Matrix4() }, mb: { value: new Vector4() }, px: { value: new Vector2() } });
    this.quad = new FullScreenQuad(this.mat);
  }
  aim(m, depth, cam) { const u = this.mat.uniforms; u.tDepth.value = depth; u.invProj.value.copy(cam.projectionMatrixInverse); u.camWorld.value.copy(cam.matrixWorld); u.prevVP.value.copy(m.prevVP); u.mb.value.copy(m.mb); }
  render(r, writeBuffer, readBuffer) {
    const u = this.mat.uniforms; u.tDiffuse.value = readBuffer.texture; u.px.value.set(1 / readBuffer.width, 1 / readBuffer.height);
    r.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(r);
  }
  dispose() { this.mat.dispose(); this.quad.dispose(); }
}

// Ambient occlusion and reflections draw their own depth + normals picture of the scene with one
// plain material, so anything see-through came out as a solid wall: Suit Ops' light shafts (and any
// glow, blob shadow, rotor blur or contact-shadow plane) became dark bands fixed to the camera, and
// leaf and fern cards (alpha-cut) became dark squares. Only solid, opaque surfaces go into that
// picture now. A game can also keep a mesh out with mesh.userData.noAO = true.
function seeThrough3d(o) {
  if (o.isPoints || o.isLine || o.isLine2 || o.isSprite || o.userData.noAO) return true;
  if (!o.isMesh) return false;
  const ms = Array.isArray(o.material) ? o.material : [o.material];
  return ms.some(m => m && (m.transparent || !m.depthWrite || m.alphaTest > 0 || m.alphaMap || m.blending !== NormalBlending));
}
function hideSeeThrough(scene, cache) {
  eachShown(scene, o => { if (seeThrough3d(o)) cache.push(o); });
  for (const o of cache) o.visible = false;
}
function aoHide() { hideSeeThrough(this.scene, this._visibilityCache); }
// A crowd (gs.props.Crowd) is posed by a shader of its own, which such a one-material picture knows nothing of:
// it draws nothing with another's material, and draws itself into the picture afterwards. how: 'normal' | 'black'.
function drawPosed(scene, r, cam, rt, how) { const s = scene.userData.gsPosed; if (s) for (const c of s) c.drawPosed(r, cam, rt, how); }
function chain(r, w, h) {
  const T = tier();
  if (comp && compKey !== T.msaa) {   // MSAA on/off: re-create just the two buffers
    compKey = T.msaa;
    for (const rt of [comp.renderTarget1, comp.renderTarget2]) { rt.dispose(); rt.samples = T.msaa; }
  }
  if (!comp) {
    compKey = T.msaa;
    const rt = new WebGLRenderTarget(w, h, { type: HalfFloatType, samples: T.msaa, depthTexture: new DepthTexture(w, h) });   // depth: SGSR 2 reads it
    comp = new EffectComposer(r, rt);
    P.render = new RenderPass(new Scene(), new PerspectiveCamera());
    P.ao = new GTAOPass(new Scene(), new PerspectiveCamera(), w, h);
    P.ao.updateGtaoMaterial({ radius: .6, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 12 }); P.ao.blendIntensity = .9;
    P.ao._overrideVisibility = aoHide;
    const aoOver = P.ao._renderOverride.bind(P.ao); P.ao._renderOverride = (r0, m, t, cc, ca) => { aoOver(r0, m, t, cc, ca); drawPosed(P.ao.scene, r0, P.ao.camera, t, 'normal'); };
    // the AO is worked out at the tier's fraction of the picture (half size on high) and blended back up
    const aoSize = P.ao.setSize.bind(P.ao); P.ao.scale = 1;
    P.ao.setSize = (w, h) => { P.ao.fw = w; P.ao.fh = h; aoSize(Math.max(1, Math.round(w * P.ao.scale)), Math.max(1, Math.round(h * P.ao.scale))); };
    P.final = new FinalPass();
    for (const p of [P.render, P.ao, P.final]) comp.addPass(p);
    comp.setSize(w, h); comp.cw = w; comp.ch = h;
  }
  return comp;
}

// See-through chain for AR games (src/kit/ar3d.js): the camera picture is drawn first, so the 3D
// frame keeps a transparent background. Just the scene (with MSAA) and tone mapping: bloom and the
// colour grade would also tint the real world behind it.
let arComp = null, arKey = '';
function seeThrough(r, w, h) {
  const T = tier();
  if (arComp && arKey !== T.msaa) { arKey = T.msaa; for (const rt of [arComp.renderTarget1, arComp.renderTarget2]) { rt.dispose(); rt.samples = T.msaa; } }
  if (!arComp) {
    arKey = T.msaa;
    arComp = new EffectComposer(r, new WebGLRenderTarget(w, h, { type: HalfFloatType, samples: T.msaa }));
    P.arRender = new RenderPass(new Scene(), new PerspectiveCamera(), null, new Color(0), 0);
    P.arOut = new OutputPass();
    arComp.addPass(P.arRender); arComp.addPass(P.arOut);
    arComp.setSize(w, h); arComp.cw = w; arComp.ch = h;
  }
  return arComp;
}

/* ---------- materials and procedural textures ---------- */
// glass: { thin: true }: glass with no depth to it (a wine glass, a pane, a bulb, a bottle's shoulder) laid over what is behind
// it, as it is drawn: transmission's picture of what's behind holds only the solid things, so a wine glass drew the wall
// through the wine in it and looked frosted. Here the glass's own light (its reflections, near nothing else) is added in
// full over what is behind, and other glass, liquids and smoke behind it show. No picture of what's behind, so it costs no
// more than a solid thing. Clear glass: what's behind shows by 1 - the glass's share, which grows to a mirror edge on
// (Schlick, as three's own reflections do). Coloured glass (a tint): what's behind is multiplied by the tint, each colour
// apart (the blend's constant colour, both backends), so a green bottle turns what's behind it green; its edges brighten
// with their reflections rather than darken.
const THIN_GLASS = '  { float gsTgC = 1. - abs(dot(normal, geometryViewDir)), gsTgC2 = gsTgC * gsTgC; diffuseColor.a = mix(diffuseColor.a, 1., .04 + .96 * gsTgC2 * gsTgC2 * gsTgC); }\n';
function thinGlass(m, g, smooth) {
  const t = new Color(g.tint ?? '#ffffff'), clear = Math.min(t.r, t.g, t.b) > .8;
  m.transparent = true; m.depthWrite = false; m.blending = CustomBlending; m.blendSrc = OneFactor;
  if (smooth) m.roughness = .02;
  if (clear) {
    const a0 = .04 + .6 * (1 - (t.r + t.g + t.b) / 3);
    m.color = t.multiplyScalar(a0); m.opacity = a0; m.blendDst = OneMinusSrcAlphaFactor;   // (its light in full, over what's behind times 1 - alpha)
    lookPatch(m, 'thinglass', { gpuShared: true, fragment: [['#include <opaque_fragment>', 'before', THIN_GLASS]] });   // (WebGPU: hd3d-gpu.js gpuLooks.thinglass)
  } else {
    // (what's behind times the tint, less the share the glass reflects face on; its own colour a little of the tint, as
    // light scattered in the glass)
    m.blendDst = ConstantColorFactor; m.blendColor = t.clone().multiplyScalar(.96); m.color = t.multiplyScalar(.05);
    m.blendSrcAlpha = ZeroFactor; m.blendDstAlpha = OneFactor;   // (the picture's alpha left as it was)
  }
}

/**
 * A PBR material. col: base colour; rough/metal 0..1; glow: emissive strength (values above 1
 * bloom); tex: a surface() set; rep: texture repeat [u, v]. Extra options pass to three.js.
 */
export function pbr(col = '#ffffff', { rough = .6, metal = 0, glow, glowCol, tex, rep, clear = 0, sss, depth = 0, aniso = 0, anisoDir = 0, film = 0, grating = null, glass, wet = 0, porosity, smudge, ...o } = {}) {
  const M = clear || o.sheen || sss || aniso || film || glass || wet ? MeshPhysicalMaterial : MeshStandardMaterial;
  const m = new M({ color: col, roughness: rough, metalness: metal, ...o });
  if (clear) { m.clearcoat = clear; m.clearcoatRoughness = .15; }
  // richer surfaces, all three.js's own physical material (both backends):
  // aniso: brushed metal, hair, satin, a CD's streaks (highlights stretched along anisoDir, radians)
  if (aniso) { m.anisotropy = aniso; m.anisotropyRotation = anisoDir; }
  // film: a thin rainbow film (soap bubbles, oil on water, beetle shells, coated lenses, tempered metal): see thinFilm
  if (film) thinFilm(m, film);
  // grating: scratch glints, the rainbow fans a lamp throws off brushed steel, a CD or scratched paint (hd3d-gpu-grating.js;
  // 'brushed' | 'radial' | 'scratched' | { pattern, spacing, strength, spread, orders, scale }). WebGPU: one more term in each
  // light's sum; WebGL: the plain shine (give brushed metal aniso too)
  if (grating) scratchGlints(m, grating);
  // glass: light through it, bent (true or { thickness, ior, tint }); costs a picture of what's behind
  if (glass?.thin) thinGlass(m, glass, o.roughness === undefined && rough === .6);
  else if (glass) { const g = glass === true ? {} : glass; m.transmission = 1; m.thickness = g.thickness ?? .3; m.ior = g.ior ?? 1.5; m.attenuationColor = new Color(g.tint ?? '#ffffff'); m.attenuationDistance = g.distance ?? (g.tint ? .5 : Infinity); if (o.roughness === undefined && rough === .6) m.roughness = .05; }
  // wet (0..1): rain on a surface, as Lagarde's wet surfaces: darker where porous, smoother, and a water film on top
  if (wet) { const k = Math.min(1, wet), por = porosity ?? 1 - metal; m.color.multiplyScalar(1 - .45 * k * por); m.roughness = m.roughness * (1 - .7 * k); m.clearcoat = Math.max(m.clearcoat, k); m.clearcoatRoughness = .05; }
  // subsurface scattering (skin, wax, leaves, jade, ears against the light): light passing through and
  // glowing out the far side. WebGPU: three.js's MeshSSSNodeMaterial (fast translucency, Barré-Brisebois
  // and Bouchard, as in Frostbite); WebGL phones get a soft tinted rim (sheen) in its place.
  if (sss) {
    const S = m.userData.sss = { colour: new Color(sss.colour ?? sss.color ?? '#ff5a3c'), power: sss.power ?? 3, scale: sss.scale ?? 1, distortion: sss.distortion ?? .2, ambient: sss.ambient ?? .02, attenuation: sss.attenuation ?? .35, thin: !!sss.thin, back: sss.back ?? .8, skin: sss.skin || false };
    if (S.skin) skinMade = true;
    m.userData.gsGpu = 'sss'; if (!o.sheen) { m.sheen = .5; m.sheenColor = S.colour.clone(); m.sheenRoughness = .7; }
  }
  if (glow) { m.emissive = new Color(glowCol || col); m.emissiveIntensity = glow; }
  if (tex) {
    const t = rep ? tex.repeat(rep[0], rep[1]) : tex;
    m.map = t.map; m.normalMap = t.normal; m.roughnessMap = t.rough; if (t.metal) { m.metalnessMap = t.metal; }
    if (t.emissive && glow !== 0) { m.emissiveMap = t.emissive; if (!glow) { m.emissive = new Color(glowCol || '#ffffff'); m.emissiveIntensity = 1; } }
    m.normalScale.set(t.ns ?? 1, t.ns ?? 1);
    // depth (in texture widths, e.g. .04): parallax occlusion mapping on WebGPU, the bumps' raised parts
    // standing up and hiding what's behind them as you look across the surface (bricks, cobbles, planks);
    // WebGL keeps the normal map's shading. Not with sss (one or the other).
    if (depth > 0 && t.height && !sss) { m.userData.pom = { height: t.height, depth }; m.userData.gsGpu = 'pom'; }
  }
  if (smudge) smudged(m, smudge);
  return m;
}
// smudge: 0..1 or { amount, repeat: [u, v], seed }: the marks of use on a smooth surface, which a real one always has and a
// made one never does: fingerprints, smears where it was wiped, a few hairline scratches and specks of dust. Only the
// shine changes (they show in the reflections, as on a real glass, a glaze or a steel cup): the material gets a roughness
// picture, its own roughness where it is clean, rougher on the marks. Both backends, one picture shared by all of a kind.
// Not on a material with a roughness picture of its own (a recipe): a second one in a clear coat took a wooden table's
// materials past the 16 pictures a WebGPU shader may read, and it failed to build.
// film: a film a few hundred nanometres thick on a surface, light reflected off its top and off its bottom meeting again a
// little out of step, so some colours add and others cancel: the rainbow of a soap bubble, oil on a wet road, a beetle's
// shell, a coated lens's purple. It is three's own iridescence (Belcour and Barla's model: the two reflections summed as
// waves, worked out in the material, no extra rays), both backends. A number is the old even film (120 to 480 nm, IOR 1.3);
// { amount, pattern, ior, thin, thick } picks how thick the film lies where, from a picture made in code (FILM_KINDS): an
// even film shows one colour shifting with the angle, a film that varies shows bands. thin/thick: nanometres; rep: the
// picture's repeat; channel: the uv it is read by (1: uv1). Only the reflection is coloured, so a film shows where the surface catches light.
export const FILM_KINDS = {
  /** one thickness: a coated lens or glass (purple to green with the angle), tempered steel */
  even: { ior: 1.38, thin: 140, thick: 140 },
  /** oil on water: patches and swirls from grey through gold, magenta and blue to green */
  oil: { ior: 1.47, thin: 150, thick: 900 },
  /** a soap bubble: thin at the top (gold, then clear), thick at the bottom, swirling (for a sphere's uv) */
  bubble: { ior: 1.33, thin: 60, thick: 900 },
  /** a beetle's or a fly's shell: one strong colour with a little drift (green to blue, by the thickness) */
  shell: { ior: 1.56, thin: 260, thick: 360 },
};
const FILMS = new Map();
// a picture of how thick the film is (green; three's iridescence thickness map) and how much of it there is (red), repeating
function filmTex(kind) {
  let t = FILMS.get(kind); if (t) return t;
  const N = 256, P = 8, d = new Uint8Array(N * N * 4);
  // repeating value noise: P cells across the picture at the first octave
  const vn = (x, y, f, s) => {
    const X = x * P * f, Y = y * P * f, i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), q = P * f;
    const H = (a1, b1) => { const v1 = Math.sin((((i + a1) % q + q) % q) * 127.1 + (((j + b1) % q + q) % q) * 311.7 + s * 74.7 + f * 9.1) * 43758.5453; return v1 - Math.floor(v1); };
    return (H(0, 0) * (1 - a) + H(1, 0) * a) * (1 - b) + (H(0, 1) * (1 - a) + H(1, 1) * a) * b;
  };
  const fbm = (x, y, s) => vn(x, y, 1, s) * .55 + vn(x, y, 2, s) * .28 + vn(x, y, 4, s) * .17;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = (y * N + x) * 4;
    // a warped field: the film is pushed round into swirls, as oil spreads on water and a bubble's film drains
    const wu = u + (fbm(u, v, 3) - .5) * .5, wv = v + (fbm(u, v, 7) - .5) * .5;
    let k;
    if (kind === 'bubble') k = Math.min(1, Math.max(0, .12 + .78 * Math.pow(1 - v, 1.4) + (fbm(wu, v * .5, 11) - .5) * .5));   // (a sphere's uv: v 0 at the bottom, where the film drains to)
    else if (kind === 'shell') k = .5 + (fbm(u * .5, v * .5, 5) - .5) * .8;
    else k = Math.min(1, Math.max(0, (fbm(wu, wv, 1) - .25) * 1.6));
    d[i] = 255; d[i + 1] = Math.round(k * 255); d[i + 2] = 0; d[i + 3] = 255;
  }
  t = new DataTexture(d, N, N, RGBAFormat); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = NoColorSpace; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  t.name = 'film:' + kind; FILMS.set(kind, t); return t;
}
/** Kit use (pbr's grating): scratch glints on a standard or physical material (hd3d-gpu-grating.js says what each option does). */
export function scratchGlints(m, g) {
  const o = g === true ? {} : typeof g === 'string' ? { pattern: g } : { ...g };
  return lookPatch(m, 'grating', { grating: o, gpuKey: JSON.stringify(o) });
}
/** Kit use (pbr's film): a thin film on a physical material (see FILM_KINDS). */
export function thinFilm(m, film) {
  const o = typeof film === 'number' ? { amount: film } : film === true ? {} : film, K = o.pattern ? FILM_KINDS[o.pattern] || FILM_KINDS.oil : null;
  m.iridescence = Math.max(0, o.amount ?? 1);
  if (!K) { m.iridescenceIOR = o.ior ?? 1.3; m.iridescenceThicknessMinimum = o.thin ?? 120; m.iridescenceThicknessMaximum = o.thick ?? 480; return m; }
  m.iridescenceIOR = o.ior ?? K.ior; m.iridescenceThicknessMinimum = o.thin ?? K.thin; m.iridescenceThicknessMaximum = o.thick ?? K.thick;
  if (o.pattern !== 'even') {
    let t = filmTex(o.pattern);
    if (o.rep || o.channel) { t = t.clone(); if (o.rep) t.repeat.set(o.rep[0] ?? o.rep, o.rep[1] ?? o.rep); t.channel = o.channel | 0; t.needsUpdate = true; }
    m.iridescenceThicknessMap = t;
  }
  return m;
}
const SMUDGES = new Map();
function smudgeTex(clean, k, seed) {
  const key = `${clean.toFixed(2)}|${k.toFixed(2)}|${seed}`; let t = SMUDGES.get(key); if (t) return t;
  const n = 512, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', CPU);
  let sd = 9 + seed * 7919; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const g = Math.round(clean * 255); x.fillStyle = `rgb(${g},${g},${g})`; x.fillRect(0, 0, n, n);
  // each mark drawn at the tile's edges too, so the picture repeats with no seam
  const wrap = (px, py, r, draw) => { for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) if (px + ox > -r && px + ox < n + r && py + oy > -r && py + oy < n + r) { x.save(); x.translate(px + ox, py + oy); draw(); x.restore(); } };
  x.lineCap = 'round';
  // fingerprints: an oval of ridges, broken and fading out to its edge
  for (let i = 0, N = Math.round(4 + 10 * k); i < N; i++) {
    const r = 14 + R() * 16, rot = R() * 6.28, sq = .62 + R() * .2, a = (.25 + R() * .35) * (.5 + k / 2);
    wrap(R() * n, R() * n, r, () => {
      x.rotate(rot); x.scale(1, sq);
      for (let q = 3; q < r; q += 2.2) { x.strokeStyle = `rgba(255,255,255,${a * (1 - q / r)})`; x.lineWidth = 1.1; const a0 = R() * 6.28; x.beginPath(); x.arc(0, 0, q, a0, a0 + 2.5 + R() * 3); x.stroke(); }
    });
  }
  // smears: wide soft strokes where a cloth or a hand went across it
  for (let i = 0, N = Math.round(2 + 5 * k); i < N; i++) {
    const rr = 60 + R() * 160, a0 = R() * 6.28, len = .4 + R() * .8, w = 8 + R() * 22, a = .06 + R() * .1 * k;
    wrap(R() * n, R() * n, rr + w, () => { x.strokeStyle = `rgba(255,255,255,${a})`; x.lineWidth = w; x.beginPath(); x.arc(0, 0, rr, a0, a0 + len); x.stroke(); });
  }
  // hairline scratches, and specks of dust
  for (let i = 0, N = Math.round(10 + 40 * k); i < N; i++) {
    const l = 20 + R() * 90, an = R() * 6.28, a = .12 + R() * .25;
    wrap(R() * n, R() * n, l, () => { x.rotate(an); x.strokeStyle = `rgba(255,255,255,${a})`; x.lineWidth = .6; x.beginPath(); x.moveTo(-l / 2, 0); x.quadraticCurveTo(0, (R() - .5) * 8, l / 2, 0); x.stroke(); });
  }
  for (let i = 0, N = Math.round(80 + 300 * k); i < N; i++) { const r = .6 + R() * 1.6; x.fillStyle = `rgba(255,255,255,${.3 + R() * .5})`; wrap(R() * n, R() * n, r, () => { x.beginPath(); x.arc(0, 0, r, 0, 6.28); x.fill(); }); }
  t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = NoColorSpace; t.anisotropy = 4; t.minFilter = LinearMipmapLinearFilter;
  SMUDGES.set(key, t); return t;
}
function smudged(m, o) {
  const s = typeof o === 'number' ? { amount: o } : o, k = Math.min(1, Math.max(0, s.amount ?? .5)), seed = s.seed | 0;
  const marked = Math.min(.8, .3 + .35 * k);   // (how rough a mark is)
  if (m.roughnessMap) return;
  const base = m.roughness, top = Math.max(base + .05, marked);
  let t = smudgeTex(base / top, k, seed); if (s.repeat) { t = t.clone(); t.repeat.set(s.repeat[0], s.repeat[1]); }
  m.roughnessMap = t; m.roughness = top;
}
// Pictures the kit paints in code to put on things are painted in the phone's memory, not on the chip
// (willReadFrequently keeps a canvas there). Handing a canvas painted on the chip to WebGPU makes the
// main thread wait for the chip's process to finish its picture first, and that process is busy drawing
// frames: on the test machine each 128 x 128 surface uploaded in the middle of a Long Shadow round held
// the main thread for about a second (20 ms with nothing else drawing); from memory the same upload is a
// copy of its pixels, a fifth of a millisecond. (The painting itself costs about the same either way.)
const CPU = { willReadFrequently: true };
/**
 * Make a tiling surface texture set in code (no image files). paint(g) draws three layers on
 * size x size canvases: g.col (colour), g.h (height: white = raised), g.r (roughness: white =
 * rough). The kit turns the height layer into a normal map. Returns { map, normal, rough,
 * repeat(u, v) } where repeat() returns a copy with that tiling.
 */
export function surface(size, paint, { strength = 2.5, metal = false, emissive = false, worker = null, pixelsOnly = false } = {}) {
  // (worker, kit use: ['recipe', data], a job that paints the same layers as paint() off the main thread)
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const C = mk(), Hc = mk(), Rc = mk(), N = mk(), g = { col: C.getContext('2d', CPU), h: Hc.getContext('2d', CPU), r: Rc.getContext('2d', CPU), size };
  N.getContext('2d', CPU);
  g.h.fillStyle = '#808080'; g.h.fillRect(0, 0, size, size); g.r.fillStyle = '#999'; g.r.fillRect(0, 0, size, size);
  const Mc = metal ? mk() : null; if (Mc) { g.m = Mc.getContext('2d', CPU); g.m.fillStyle = '#000'; g.m.fillRect(0, 0, size, size); }   // (metal: white = metal; its blue is what three reads)
  const Ec = emissive ? mk() : null; if (Ec) { g.e = Ec.getContext('2d', CPU); g.e.fillStyle = '#000'; g.e.fillRect(0, 0, size, size); }
  const tx = (cv, srgb, pack = true) => { const t = new CanvasTexture(cv); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace; t.anisotropy = 4; t.minFilter = LinearMipmapLinearFilter; if (pack) t.userData.gsPack = srgb ? 'srgb' : 'linear'; return t; };
  // Copies share a core. open tracks every texture still waiting for a worker.
  // Kit materials normally only draw the pixels. Keep the canvases, leaving
  // the extra 16 bytes per pixel (normals and roughness) to detail() on demand.
  const core = { size, strength, pixelsOnly, nf: null, rd: null, wait: null, open: [], g, N };
  const base = { map: tx(C, true), normal: tx(N), rough: tx(Rc, false, false), height: tx(Hc), size, core, ...(Mc ? { metal: tx(Mc) } : {}), ...(Ec ? { emissive: tx(Ec, true) } : {}), canvases: { col: C, h: Hc, r: Rc, ...(Mc ? { m: Mc } : {}), ...(Ec ? { e: Ec } : {}) } };
  for (const k of TEX) if (base[k]) core.open.push([k, base[k]]);
  noteHeight(base.normal, base.height, core);   // (which height picture a material's bumps came from, and whether it is painted yet: real surface detail reads it, relief.js)
  // The number work (height -> normal map, rougher small copies of the roughness map) is four fifths of
  // a surface's cost. While a card loads it goes to a background worker and the card waits for it
  // (slices.js later()); anywhere else, or with no workers, it is done here and now.
  const off = loading() && canRunJob();
  if (off && worker) core.wait = runJob(worker[0], { ...worker[1], strength, pixelsOnly });   // (painted there too)
  else {
    paint(g);
    // (reading the two layers back is put off too, a few surfaces a frame: slices.js after())
    if (off) core.wait = after(() => {
      if (!core.open) return null;
      const hd = g.h.getImageData(0, 0, size, size).data, rd = g.r.getImageData(0, 0, size, size).data;
      return runJob('surface', { hd, rd, size, strength, pixelsOnly }, [hd.buffer, rd.buffer]);
    });
  }
  if (core.wait) {
    core.paint = worker ? paint : null;
    core.wait = core.wait.then(r => bakeDone(core, r), () => bakeDone(core, null));
    if (!later(core.wait)) bakeDone(core, null);
  } else bakeDone(core, null);
  const set = (u, v, b = base) => {
    if (u === 1 && v === 1) return { ...b, repeat: set };
    const cl = {}; for (const k of TEX) { if (!b[k]) continue; cl[k] = b[k].clone(); cl[k].repeat.set(u, v); cl[k].needsUpdate = true; if (core.open) core.open.push([k, cl[k]]); }
    noteHeight(cl.normal, cl.height, core);
    return { ...cl, core, repeat: set };
  };
  return { ...base, repeat: set };
}
const TEX = ['map', 'normal', 'rough', 'height', 'metal', 'emissive'];
function readBumps({ g, size, strength, pixelsOnly }) {
  return surfaceMath(g.h.getImageData(0, 0, size, size).data, g.r.getImageData(0, 0, size, size).data, size, strength, pixelsOnly);
}
// a surface's number work is in (r), or couldn't be done in a worker (null: done here from the canvases)
function bakeDone(core, r) {
  if (!core.open) return;
  const { size, g, N } = core, put = (ctx, d) => ctx.putImageData(new ImageData(d, size, size), 0, 0);
  if (!r) { if (core.paint) core.paint(g); r = readBumps(core); }
  else if (r.layers) { put(g.col, r.layers.col); put(g.h, r.layers.h); put(g.r, r.layers.r); if (g.m && r.layers.m) put(g.m, r.layers.m); if (g.e && r.layers.e) put(g.e, r.layers.e); }   // (painted in the worker)
  put(N.getContext('2d', CPU), r.out);
  core.nf = r.nf ?? null; core.rd = r.rd ?? null;
  const mips = r.mips && mipCanvases(r.mips);
  for (const [k, t] of core.open) { if (k === 'rough' && mips) { t.mipmaps = [t.image, ...mips]; t.generateMipmaps = false; } t.needsUpdate = true; }
  core.open = core.wait = core.paint = null;
}
// the roughness map's smaller copies (surface-math.js) as canvases, the way three takes mipmaps
function mipCanvases(mips) {
  return mips.map(d => { const s = Math.sqrt(d.length / 4), cv = document.createElement('canvas'); cv.width = cv.height = s; cv.getContext('2d', CPU).putImageData(new ImageData(d, s, s), 0, 0); return cv; });
}
// a set whose number work is in (done here and now if a worker still has it: detail() needs the numbers)
function baked(set) {
  const core = set.core;
  if (core && !core.nf) {
    core.pixelsOnly = false;
    if (core.open) bakeDone(core, null);
    else { const { nf, rd } = readBumps(core); core.nf = nf; core.rd = rd; }
  }
  return core;
}
/**
 * Detail normals: a fine surface's bumps laid over a big one's, `times` repeats of the fine one across the
 * big one (pores on skin, weave on cloth, grain on wood, scratches on metal), so a surface stays detailed
 * close up without a bigger texture. The two normal maps are blended once, here, the way game engines
 * blend detail normals ("whiteout" blending), so it costs nothing per frame on either backend.
 * Returns a surface set like surface()'s.
 */
export function detail(big, fine, { times = 4, strength = .7 } = {}) {
  const bc = baked(big), fc = baked(fine);
  const n = big.size, A = bc.nf, B = fc.nf, m = fine.size, out = new Float32Array(n * n * 3);
  const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', CPU), im = x.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let X = 0; X < n; X++) {
    const i = (y * n + X) * 3, fx = Math.floor(X * times * m / n) % m, fy = Math.floor(y * times * m / n) % m, j = (fy * m + fx) * 3;
    const bx = B[j] * strength, by = B[j + 1] * strength;
    let nx = A[i] + bx, ny = A[i + 1] + by, nz = A[i + 2] * (B[j + 2] * strength + 1 - strength); const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    out[i] = nx; out[i + 1] = ny; out[i + 2] = nz;
    const k = (y * n + X) * 4; im.data[k] = (nx * .5 + .5) * 255; im.data[k + 1] = (ny * .5 + .5) * 255; im.data[k + 2] = (nz * .5 + .5) * 255; im.data[k + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = NoColorSpace; t.anisotropy = 4; t.minFilter = LinearMipmapLinearFilter; t.userData.gsPack = 'linear';
  const rough = big.rough.clone(), mips = roughMipsMath(bc.rd, out, n);
  if (mips) { rough.mipmaps = [rough.image, ...mipCanvases(mips)]; rough.generateMipmaps = false; }
  const base = { ...big, normal: t, rough, core: { size: n, nf: out, rd: bc.rd, wait: null, open: null } };
  noteHeight(base.normal, base.height);
  const set = (u, v, b = base) => {
    if (u === 1 && v === 1) return { ...b, repeat: set };
    const cl = { ...b }; for (const k of TEX) if (b[k]) { cl[k] = b[k].clone(); cl[k].repeat.set(u, v); cl[k].needsUpdate = true; }
    noteHeight(cl.normal, cl.height);
    return { ...cl, repeat: set };
  };
  return { ...base, repeat: set };
}
/** Speckle noise helper for surface painters: n dots of colour col, radius up to r. */
// The lens dirt for v.flare: smudges, specks and a few wipe marks, drawn once in code (no image file),
// seeded so every phone gets the same lens. Lit only where bright light falls on it.
let DIRT = null;
function lensDirt() {
  if (DIRT) return DIRT;
  const n = 512, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', CPU);
  let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  x.fillStyle = '#000'; x.fillRect(0, 0, n, n); x.globalCompositeOperation = 'lighter';
  const blob = (px, py, r, a, tint) => { const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, `rgba(${tint},${a})`); g.addColorStop(1, `rgba(${tint},0)`); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); };
  for (let i = 0; i < 70; i++) blob(R() * n, R() * n, 12 + R() * 60, .05 + R() * .12, R() < .5 ? '255,236,210' : '210,230,255');   // smudges
  for (let i = 0; i < 260; i++) blob(R() * n, R() * n, 1 + R() * 4, .25 + R() * .5, '255,250,240');                                   // dust specks
  x.lineCap = 'round';
  for (let i = 0; i < 6; i++) { x.strokeStyle = `rgba(255,245,230,${.04 + R() * .05})`; x.lineWidth = 10 + R() * 26; x.beginPath(); const cx = R() * n, cy = R() * n, rr = 80 + R() * 200, a0 = R() * 6.28; x.arc(cx, cy, rr, a0, a0 + .6 + R()); x.stroke(); }   // wipe marks
  DIRT = new CanvasTexture(c); DIRT.colorSpace = NoColorSpace;
  return DIRT;
}
// Colour looks (v.lut): a 3D lookup table, the way films and big games grade their pictures. It
// changes the finished screen colours (after tone mapping), so any recipe of curves, tints and channel
// mixing costs one texture read. Made in code: a look's name, your own function, or the text of a
// .cube file pasted into the game (three.js's LUTCubeLoader reads it; the free looks online are .cube).
const L_LUM = (r, g, b) => .2126 * r + .7152 * g + .0722 * b;
const L_S = (x, k) => { const y = x - .5; return Math.min(1, Math.max(0, .5 + y * k / (1 + Math.abs(y) * (k - 1) * 2))); };   // S-curve round mid grey
const L_SAT = (c, l, k) => c.map(x => l + (x - l) * k);
const LOOKS = {
  film: (r, g, b) => { const l = L_LUM(r, g, b), w = L_S(l, 1.15), t = w * w * (3 - 2 * w); return L_SAT([r, g, b], l, 1.08).map((x, i) => L_S(x, 1.1) + [(t - .5) * .08, (t - .5) * .01, (.5 - t) * .09][i]); },   // teal shadows, warm highlights
  bleach: (r, g, b) => { const l = L_LUM(r, g, b); return L_SAT([r, g, b], l, .45).map(x => L_S(x * .5 + l * .5, 1.45)); },   // bleach bypass: hard, silvery, washed colour
  noir: (r, g, b) => { const l = L_S(L_LUM(r, g, b), 1.6); return [l, l, l * .97]; },
  sepia: (r, g, b) => { const l = L_S(L_LUM(r, g, b), 1.1); return [l * 1.07 + .03, l * .9 + .02, l * .7]; },
  warm: (r, g, b) => [r * 1.06 + .015, g * 1.01 + .005, b * .9],
  cold: (r, g, b) => [r * .9, g * .99 + .005, b * 1.07 + .02],
  faded: (r, g, b) => { const l = L_LUM(r, g, b); return L_SAT([r, g, b], l, .78).map(x => .07 + x * .86); },   // lifted blacks, softer colour
  vivid: (r, g, b) => { const l = L_LUM(r, g, b); return L_SAT([r, g, b], l, 1.3).map(x => L_S(x, 1.12)); },
  night: (r, g, b) => { const l = Math.pow(L_LUM(r, g, b), .7); return [l * .25, Math.min(1, l * 1.15 + .04), l * .3]; },   // night vision
};
const LUT_CACHE = new Map();
/** A colour look for v.lut: lut('film' | 'bleach' | 'noir' | 'sepia' | 'warm' | 'cold' | 'faded' | 'vivid' | 'night'),
 * lut((r, g, b) => [r, g, b]) with screen colours 0..1, or lut(cubeFileText). { size } (32) points per side. */
export function lut(look, { size = 32 } = {}) {
  if (look?.isData3DTexture) return look;
  const key = typeof look === 'string' ? look + '|' + size : null;
  if (key && LUT_CACHE.has(key)) return LUT_CACHE.get(key);
  let t;
  if (typeof look === 'string' && /LUT_3D_SIZE/.test(look)) t = new LUTCubeLoader().setType(UnsignedByteType).parse(look).texture3D;
  else {
    const f = typeof look === 'function' ? look : LOOKS[look];
    if (!f) throw new Error(`gs.hd.lut: no look called ${look} (${Object.keys(LOOKS).join(', ')})`);
    const n = size, d = new Uint8Array(n * n * n * 4);
    for (let b = 0, i = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++, i += 4) {
      const c = f(r / (n - 1), g / (n - 1), b / (n - 1));
      for (let k = 0; k < 3; k++) d[i + k] = Math.round(Math.min(1, Math.max(0, c[k])) * 255);
      d[i + 3] = 255;
    }
    t = new Data3DTexture(d, n, n, n); t.type = UnsignedByteType;
  }
  t.format = RGBAFormat; t.minFilter = t.magFilter = LinearFilter; t.generateMipmaps = false; t.unpackAlignment = 1; t.needsUpdate = true;
  if (key) LUT_CACHE.set(key, t);
  return t;
}
export function speckle(ctx, size, n, col, r = 1.5, a = .2) {
  ctx.save(); ctx.fillStyle = col;
  for (let i = 0; i < n; i++) { ctx.globalAlpha = Math.random() * a; ctx.beginPath(); ctx.arc(Math.random() * size, Math.random() * size, Math.random() * r + .3, 0, 7); ctx.fill(); }
  ctx.restore();
}

/* ---------- shared noise ---------- */
// A 256 x 256 picture of smooth noise that tiles, made once in code: r big soft shapes, g and b finer
// ones, a broad patches. Clouds, cloud shadows and patchy mist all read it.
let noiseT = null;
function tileNoise(size, base, oct, seed) {
  const out = new Float32Array(size * size); let amp = 1, st = seed * 7919 + 1;
  const R = () => { st = st + 0x6D2B79F5 | 0; let t = Math.imul(st ^ st >>> 15, 1 | st); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  for (let k = 0; k < oct; k++, amp *= .5) {
    const p = base << k, L = new Float32Array(p * p); for (let i = 0; i < L.length; i++) L[i] = R();
    for (let y = 0; y < size; y++) {
      const fy = y / size * p, yi = Math.floor(fy), ty = fy - yi, sy = ty * ty * (3 - 2 * ty), r0 = (yi % p) * p, r1 = ((yi + 1) % p) * p;
      for (let x = 0; x < size; x++) {
        const fx = x / size * p, xi = Math.floor(fx), tx = fx - xi, sx = tx * tx * (3 - 2 * tx), a = L[r0 + xi % p], b = L[r0 + (xi + 1) % p], c = L[r1 + xi % p], e = L[r1 + (xi + 1) % p];
        out[y * size + x] += (a + (b - a) * sx + (c - a) * sy + (a - b - c + e) * sx * sy) * amp;
      }
    }
  }
  let lo = Infinity, hi = -Infinity; for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo || 1);
  return out;
}
/** The kit's shared tiling noise texture (r, g, b, a: four kinds of smooth noise, 0..1). */
// v.room(): a direction from the probe, moved to where it meets the room's walls from this point (box-projected)
const ROOM_GLSL = ORIGIN_GLSL + `varying vec3 gsRW; uniform vec3 gsRoomAt, gsRoomSize;
vec3 gsBox(vec3 d) { vec3 n = normalize(d), pos = step(0., n), safe = mix(min(n, vec3(-1e-5)), max(n, vec3(1e-5)), pos), e = gsRoomSize * .5, at = gsRoomAt - gsOrigin;
  vec3 t = (mix(-e, e, pos) + at - gsRW) / safe; return gsRW + n * min(min(t.x, t.y), t.z) - at; }
`;
// a box from a Box3, { min, max } or an Object3D
function boxOf(b) {
  if (b?.isBox3) return b.clone();
  if (b?.isObject3D) { b.updateWorldMatrix(true, true); return new Box3().setFromObject(b); }
  return new Box3(new Vector3(...b.min), new Vector3(...b.max));
}
/**
 * A glowing ring that sweeps out from a point over a lit material: sonar, a shockwave, a scanner.
 * pulse(material, { at, radius, strength, color, width, fill }): at is a { value: Vector3 }, radius and
 * strength { value } objects the game changes each frame (strength 0 = off); color (linear [r, g, b] or
 * a Color), width (how thick the ring is, metres) and fill (a faint glow inside the ring) are fixed.
 * One per material; works on WebGL and WebGPU (hd3d-gpu.js gpuLooks.pulse). Returns the material.
 */
export function pulse(m, { at, radius, strength, color = [.15, .95, 1], width = 1.4, fill = .22 } = {}) {
  const col = Array.isArray(color) ? new Vector3(...color) : new Vector3(color.r, color.g, color.b);
  const spec = {
    uniforms: { gsPulseAt: at || { value: new Vector3() }, gsPulseR: radius || { value: 0 }, gsPulseA: strength || { value: 0 }, gsPulseCol: { value: col }, gsPulseW: { value: width }, gsPulseFill: { value: fill }, gsOrigin: ORIGIN_U },
    vertexHead: 'varying vec3 gsPW;\n',
    vertex: [['#include <project_vertex>', 'after', '\n  gsPW = (modelMatrix * vec4(transformed, 1.)).xyz;\n#ifdef USE_INSTANCING\n  gsPW = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;\n#endif\n']],
    fragmentHead: ORIGIN_GLSL + 'varying vec3 gsPW; uniform vec3 gsPulseAt, gsPulseCol; uniform float gsPulseR, gsPulseA, gsPulseW, gsPulseFill;\n',
    fragment: [['#include <emissivemap_fragment>', 'after', '\n  float gsPd = distance(gsPW, gsPulseAt - gsOrigin); float gsPb = exp(-pow((gsPd - gsPulseR) / gsPulseW, 2.)) + gsPulseFill * step(gsPd, gsPulseR) * (1. - gsPd / max(gsPulseR, .01));\n  totalEmissiveRadiance += gsPulseCol * gsPb * gsPulseA;\n']],
  };
  lookPatch(m, 'pulse', spec);
  return m;
}

export function noiseTex() {
  if (noiseT) return noiseT;
  pause('Textures');   // (while a card loads, a frame may go by first: slices.js)
  const S = 256, data = new Uint8Array(S * S * 4);
  [[4, 5, 1], [8, 4, 2], [16, 3, 3], [2, 5, 4]].forEach(([b, o, seed], ch) => { const f = tileNoise(S, b, o, seed); for (let i = 0; i < S * S; i++) data[i * 4 + ch] = Math.round(f[i] * 255); });
  noiseT = new DataTexture(data, S, S, RGBAFormat); noiseT.wrapS = noiseT.wrapT = RepeatWrapping;
  noiseT.magFilter = LinearFilter; noiseT.minFilter = LinearMipmapLinearFilter; noiseT.generateMipmaps = true; noiseT.needsUpdate = true;
  built();
  return noiseT;
}

/* ---------- outdoor air ---------- */
// v.air({...}) gives a view distance haze that warms towards the sun, mist lying low in the valleys,
// cloud shadows drifting over everything and wet, darker, shinier surfaces in the rain. The kit adds it
// to every lit material in the scene before it first draws (and to plain and point materials: haze
// only), so a game turns it on in one line. All patched materials read one set of values (AIR); the
// view being drawn writes its own in each frame.
const AIR = {
  gsAirOn: { value: 0 }, gsSun: { value: new Vector3(0, 1, 0) }, gsAirC: { value: new Color() }, gsAirSun: { value: new Color() },
  gsHaze: { value: 0 }, gsMist: { value: new Vector4() }, gsCloud: { value: new Vector4() }, gsDrift: { value: new Vector2() }, gsWet: { value: 0 }, gsNoise: { value: null },
  gsCasc: { value: new Vector4(-1, -1, .06, 0) },   // shadow cascades: near light's index, far light's index, edge fade
  // the weather's world (gs.sky.Weather with a level: air.world): how wet, how much snow, how much in puddles, and how far along a
  // surface's normal the cover is read; the cover picture (cover.js: the height of the highest thing over each spot) and where it lies
  // (its middle x, z, 1 / its width, how far from the middle it reaches: 0 with no cover)
  gsWx: { value: new Vector4() }, gsCover: { value: null }, gsCoverAt: { value: new Vector4() },
  // the rain as it falls (0..1) and the weather's own clock for running water, which runs while it rains and slows as it dries
  gsRain: { value: new Vector4() },
  gsOrigin: ORIGIN_U,   // where the drawing's centre is in the world (origin.js): the clouds, mist patches and wet ground are where they are in the world
  // the puddle mirror (mirror.js): its picture, its view-projection, and (on, the most blur): read only by the mirror's own meshes (GS_MIRROR)
  gsMirror: { value: null }, gsMirVP: { value: MIRROR.vp }, gsMirOn: { value: new Vector4() },
};
const AIR_GLSL = ORIGIN_GLSL + `
uniform float gsAirOn, gsHaze, gsWet; uniform vec3 gsSun, gsAirC, gsAirSun; uniform vec4 gsMist, gsCloud, gsCasc, gsWx, gsCoverAt, gsRain; uniform vec2 gsDrift; uniform sampler2D gsNoise, gsCover; varying vec3 gsW;
#ifdef GS_MIRROR
uniform sampler2D gsMirror; uniform mat4 gsMirVP; uniform vec4 gsMirOn;
#endif
float gsH12(vec2 p){ vec3 a = fract(p.xyx * .1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
float gsVN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(gsH12(i), gsH12(i + vec2(1., 0.)), f.x), mix(gsH12(i + vec2(0., 1.)), gsH12(i + vec2(1., 1.)), f.x), f.y); }
float gsInside(vec4 c){ vec3 p = c.xyz / c.w; vec2 e = min(p.xy, 1. - p.xy); return p.z > 0. && p.z < 1. ? smoothstep(0., gsCasc.z, min(e.x, e.y)) : 0.; }
float gsShadeAt(vec3 wp){
  vec2 c = wp.xz + gsOrigin.xz + gsSun.xz / max(gsSun.y, .15) * (gsCloud.z - wp.y);
  float n = texture2D(gsNoise, c / gsCloud.w + gsDrift).r;
  return 1. - gsCloud.y * smoothstep(1. - gsCloud.x, 1.12 - gsCloud.x * .6, n);
}
vec3 gsAir(vec3 col, vec3 wp){
  vec3 rd = wp - cameraPosition; float t = length(rd); rd /= max(t, 1e-3);
  float haze = 1. - exp(-t * gsHaze);
  float k = rd.y * gsMist.y, fy = gsMist.x * exp(-gsMist.y * (cameraPosition.y - gsMist.z)) * (abs(k) < 1e-4 ? t : (1. - exp(-t * k)) / k);
  float n = texture2D(gsNoise, (wp.xz + gsOrigin.xz) * .006 + gsDrift * 1.7).a;
  float mist = 1. - exp(-max(fy, 0.) * mix(1., .35 + n * 1.3, gsMist.w));
  float s = max(dot(rd, gsSun), 0.);
  return mix(col, mix(gsAirC, gsAirSun, pow(s, 6.) * .9), 1. - (1. - haze) * (1. - mist));
}
`;
// The air is one named look effect (src/kit/looks.js) so the WebGPU port can swap it for a node.
// (gsWet: the game's own, everywhere. gsWx: the weather's, only on what the sky can see: wet, then puddles on
// flat ground that spread as it goes on raining, then snow, on the flattest tops first and in patches, then on
// everything that is not too steep. Not on what is marked GS_NO_SETTLE: water, and things that move about.
// While it rains (gsRain) water runs: rivulets wander down walls and windows with drops sliding down them,
// beads stand on smooth things (glass, paint, polished stone; more the longer it rains) and rings spread on
// the puddles where drops land. All worked out where they are drawn, no pictures and no pass of their own.
// hd3d-gpu.js gpuWet is the same sums as nodes.)
const AIR_WET = `#ifdef USE_FOG
#ifndef GS_NO_SETTLE
  if (gsAirOn > .5 && gsRain.z > 0.) {   // the world's own variation (air.macro): a few metres across, tone and roughness drift, so no two walls are alike and a repeat doesn't show
    vec3 gsMp = gsW + gsOrigin; vec2 gsMq = vec2(gsMp.x + gsMp.y * .6, gsMp.z - gsMp.y * .4);
    float gsM = (texture2D(gsNoise, gsMq * .09).r * .6 + texture2D(gsNoise, gsMq * .023).a * .4 - .5) * gsRain.z;
    diffuseColor.rgb *= 1. + gsM * .45; roughnessFactor = clamp(roughnessFactor + gsM * .25, .02, 1.);
  }
#endif
  if (gsAirOn > .5 && gsWet + gsWx.x + gsWx.y + gsWx.z + gsRain.x > 0.) {
    mat3 gsVi = transpose(mat3(viewMatrix)); vec3 gn = gsVi * normal, gg = gsVi * nonPerturbedNormal; float gsOpen = 1.;
    vec2 gsT = gsW.xz + gsOrigin.xz;
    if (gsCoverAt.w > 0.) { vec2 gp = gsT + gg.xz * gsWx.w, gd = abs(gp - gsCoverAt.xy);
      if (max(gd.x, gd.y) < gsCoverAt.w) gsOpen = smoothstep(-.7, -.25, gsW.y - texture2D(gsCover, gp * gsCoverAt.z).r); }
    float w = max(gsWet, gsWx.x * gsOpen) * (.3 + .7 * smoothstep(.15, .85, gn.y)), gsR0 = roughnessFactor;
    // (how much water a surface drinks: rough, not metal soaks and goes much darker and richer; metal, glass and paint only get a film)
    float gsPor = smoothstep(.25, .85, gsR0) * (1. - metalnessFactor), gsL = dot(diffuseColor.rgb, vec3(.299, .587, .114));
    roughnessFactor = mix(roughnessFactor, .12, w * .8); diffuseColor.rgb = max(mix(vec3(gsL), diffuseColor.rgb, 1. + w * gsPor * .3), 0.) * (1. - w * mix(.1, .45, gsPor));
    if (gsRain.x + gsWx.x > 0.) {
      // a frame along the surface: level across it (ga) and up it (gd), in metres
      vec3 gP = gsW + gsOrigin, ga = abs(gg.y) > .98 ? vec3(1., 0., 0.) : normalize(vec3(gg.z, 0., -gg.x)), gd = cross(gg, ga);
      vec2 gu = vec2(dot(gP, ga), dot(gP, gd)), tilt = vec2(0.);
      float steep = 1. - smoothstep(.45, .8, abs(gg.y)), slick = 1. - smoothstep(.12, .45, gsR0), now = max(gsRain.x, gsWx.x * .6) * gsOpen, run = 0., bead = 0.;
#ifdef USE_CLEARCOAT
      slick = max(slick, min(1., clearcoat * 2.) * (1. - smoothstep(.35, .7, clearcoatRoughness)));   // (paint under a clear coat: the coat is what the water stands on)
#endif
      if (steep * now > 0.) {   // rivulets down walls and windows (finer on glass; wide wet streaks on brick and stone), some running, drops sliding down them
        float q = gu.x * mix(9., 24., slick), h = gsH12(vec2(floor(q), 7.));
        float x = fract(q) - .5 + (h - .5) * .35 - (sin(gu.y * 4.1 + h * 31.) * .11 + sin(gu.y * 10.3 + h * 17.) * .05) * (1. + slick);
        float wd = (.07 + .06 * fract(h * 13.)) * (2.2 - 1.2 * slick), ln = smoothstep(wd, wd * .35, abs(x)) * step(h, .25 + .55 * gsWx.x + .2 * gsRain.x);
        float hd = fract(gu.y * (.5 + h * .6) + gsRain.y * (.3 + h * .45) + h * 9.), drip = smoothstep(0., .05, hd) * smoothstep(.3, .05, hd);
        run = ln * steep * now * (.5 + .5 * drip); tilt.x -= clamp(x / wd, -1., 1.) * run * .5;
      }
      if (slick * gsOpen > 0.) {   // beads on what is smooth, in two layers of cells: a dome each, mostly small, more as it goes on raining; far off, a fine sheen
        for (int k = 0; k < 2; k++) {
          vec2 b = k == 0 ? gu * 42. : (mat2(.8, .6, -.6, .8) * gu + 3.7) * 27., f = fract(b) - .5, c = floor(b) + float(k) * 41.3; float h = gsH12(c), h2 = gsH12(c + 17.31), r = .1 + .28 * pow(gsH12(c + 3.1), 3.);
          vec2 d = (f - (vec2(h, h2) - .5) * (1. - 2. * r) * .9) / r; float dd = dot(d, d), nr = 1. - smoothstep(.35, .9, length(fwidth(b)));
          float on = step(h2, .2 + .6 * gsWx.x) * (1. - smoothstep(.8, 1., dd)) * slick * gsOpen * step(1e-3, gsWx.x) * smoothstep(-.35, -.1, gg.y);   // (not under what faces down)
          tilt += d * on * nr * .9; bead = max(bead, on * mix(.35, 1., nr));
        }
      }
      normal = normalize(normal + mat3(viewMatrix) * (ga * tilt.x + gd * tilt.y));
      roughnessFactor = mix(roughnessFactor, .03, max(run, bead)); diffuseColor.rgb *= 1. - run * mix(.35, .15, slick);
    }
#ifndef GS_NO_SETTLE
#ifdef GS_GROUND_PAINT
    float gsGv = gsGroove;   // (ground-paint.js: + a joint or crack here, - paint standing a little proud)
#else
    float gsGv = 0.;
#endif
    if (gsWx.y + gsWx.z > 0. || gsGv * gsWx.x > 0.) {
      vec4 gsN1 = texture2D(gsNoise, gsT * .05); float gsN2 = texture2D(gsNoise, gsT * .021).r * .4, gsFlat = smoothstep(.97, .995, gg.y) * gsOpen;
      // the puddles (Saltline's way, 2026-11-16): one water level (pl, rising as it rains on) against how low the ground lies, with a
      // shore that wanders at 40, 15 and 5 cm (the finer only near), so one gradient runs from standing water through a soaked band
      // and a damp halo to dry; and water left in the joints and cracks of painted ground
      vec2 gsTm = mod(gsT, 512.); float gsD = length(cameraPosition - gsW), gsF2 = 1. - smoothstep(18., 45., gsD), gsF3 = 1. - smoothstep(6., 16., gsD);
      float sn1 = gsVN(gsTm * 2.5 + 3.), shore = sn1 * .5 + mix(.5, gsVN(gsTm * 6.7 + 17.), gsF2) * .3 + mix(.5, gsVN(gsTm * 20. + 9.), gsF3) * .2;
      float pl = mix(.86, .55, gsWx.z), dep = gsN1.b * .6 + gsN2 - pl + (shore - .5) * .045 + max(gsGv, 0.) * .022 + min(gsGv, 0.) * .012, on = step(1e-6, gsWx.z) * gsFlat;
      float p = smoothstep(0., .03, dep) * on, deep = smoothstep(0., .14, dep);
      float soak = smoothstep(-(.01 + .03 * sn1 * sn1), 0., dep) * on, halo = smoothstep(-.085, -.004, dep) * on * (.75 + .25 * shore);
      float film = clamp(max(gsGv, 0.) * max(gsWx.x * gsOpen, soak), 0., 1.) * gsFlat;
      float sn = gsN1.g * .6 + gsN2, lim = mix(.97, .55, gsWx.y);
      float s = step(1e-6, gsWx.y) * smoothstep(lim, lim + .14, gg.y + (sn - .5) * .22) * smoothstep(0., .3, gsWx.y * 1.2 - sn * .6) * gsOpen;
      roughnessFactor = mix(roughnessFactor, roughnessFactor * .68, halo); roughnessFactor = mix(roughnessFactor, .2, soak * .85); roughnessFactor = mix(roughnessFactor, .1, film * .8);
      roughnessFactor = mix(mix(roughnessFactor, .03, p), .85, s); metalnessFactor *= 1. - s;
      diffuseColor.rgb *= (1. - halo * .14) * (1. - soak * .32) * (1. - film * .3);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * mix(.85, .42, deep) + vec3(.004, .006, .0065) * deep, p);   // (a shallow rim shows the wet bed, deeper water goes murky: never a black cut-out)
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .9, .96), s); normal = normalize(mix(normal, nonPerturbedNormal, max(max(p * .92, soak * .45), s * .6)));
      if (gsRain.x * p > 0.) {   // rings spreading on the puddles where drops land: two layers of drops, one a cell, a new one each beat (none at the very rim)
        vec2 rr = vec2(0.);
        for (int k = 0; k < 2; k++) {
          vec2 q = gsT * 4.2 + float(k) * vec2(.37, .71), c = floor(q) + float(k) * 19.7, f = fract(q) - .5; float h = gsH12(c);
          float ph = fract(gsRain.y * (.9 + h * .5) + h * 13.); vec2 dv = f - (vec2(h, gsH12(c + 5.3)) - .5) * .4; float dl = length(dv) + 1e-4, xr = (dl - ph * .45) * 22.;
          rr += dv / dl * sin(xr * 3.14159) * (1. - smoothstep(0., 1.5, abs(xr))) * (1. - ph) * (1. - ph) * step(h, gsRain.x * .85 + .1);
        }
        normal = normalize(normal + mat3(viewMatrix) * vec3(rr.x, 0., rr.y) * .4 * p * smoothstep(0., .03, dep));
      }
#ifdef GS_MIRROR
      // the puddle mirror (mirror.js): what stands round the water, in place of the sky the material reflects there, by the water's
      // Fresnel term (hd3d-gpu.js gpuWet has the same sums); bent by ripples and rings, blurred as rough as the water is
      float gsMw = max(p, max(soak * .6, film * .7)) * (1. - s) * gsMirOn.x;
      if (gsMw > 0.) {
        vec3 gsNw = gsVi * normal, gsV = normalize(cameraPosition - gsW); vec4 gsMc = gsMirVP * vec4(gsW, 1.);
        vec2 gsMq = clamp(gsMc.xy / gsMc.w * .5 + .5 + gsNw.xz * .06, .002, .998);
        float gsNv = clamp(dot(gsNw, gsV), 0., 1.), gsFr = .04 + (max(1. - roughnessFactor, .04) - .04) * pow(1. - gsNv, 5.);
        vec4 gsMs = textureLod(gsMirror, gsMq, clamp((roughnessFactor - .03) * 16., 0., gsMirOn.y)); vec3 gsSky = vec3(0.);
#ifdef USE_ENVMAP
        gsSky = getIBLRadiance(normalize(vViewPosition), normal, roughnessFactor);
#endif
        totalEmissiveRadiance += (gsMs.rgb - gsSky * gsMs.a) * gsFr * gsMw;
      }
#endif
    }
#endif
  }
#endif
`;
// Shadow cascades (sun().fit(view, { near })): a second sun light with a small sharp shadow close to
// the camera. Each spot takes its light from the near one inside its box (fading at the edges) and
// from the far one elsewhere, so the sun isn't counted twice. Three's own CSM swaps the shader chunks
// for every game; this rides on the air's light patch instead (WebGPU: CSMShadowNode).
const CASC_NEAR = `  float gsNearW = 0.;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
    if ( float( UNROLLED_LOOP_INDEX ) == gsCasc.x ) gsNearW = gsInside( vDirectionalShadowCoord[ i ] );
  }
  #pragma unroll_loop_end
#endif
`;
const CASC_W = `#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
    if ( float( UNROLLED_LOOP_INDEX ) == gsCasc.x ) directLight.color *= gsNearW; else if ( float( UNROLLED_LOOP_INDEX ) == gsCasc.y ) directLight.color *= 1. - gsNearW;
#endif
`;
function cascades(chunk) {
  const at = chunk.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  if (at < 0) return chunk;
  const i = chunk.indexOf(call, at); if (i < 0) return chunk;
  return chunk.slice(0, at) + CASC_NEAR + chunk.slice(at, i) + CASC_W + chunk.slice(i);
}
const airSpec = (lit, wets) => ({
  uniforms: AIR,
  check: sh => sh.fragmentShader.includes('#include <fog_fragment>') && sh.vertexShader.includes('#include <fog_vertex>'),
  vertexHead: 'varying vec3 gsW;\n',
  vertex: [['#include <fog_vertex>', 'after', '\n#ifdef USE_FOG\n  gsW = transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz);\n#endif']],
  fragment: [
    ['void main() {', 'before', AIR_GLSL],
    ['#include <fog_fragment>', 'replace', () => '#ifdef USE_FOG\n  if (gsAirOn > .5) gl_FragColor.rgb = gsAir(gl_FragColor.rgb, gsW); else {\n' + ShaderChunk.fog_fragment + '\n  }\n#endif'],
    ...(lit ? [['#include <lights_fragment_begin>', 'replace', () => '#ifdef USE_FOG\n  float gsShade = gsAirOn > .5 && gsCloud.y > 0. ? gsShadeAt(gsW) : 1.;\n#else\n  float gsShade = 1.;\n#endif\n'
      + cascades(ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= gsShade;'))]] : []),
    ...(wets ? [['#include <emissivemap_fragment>', 'before', AIR_WET]] : []),
  ],
});
const airSpecs = [[false, false], [true, false], [true, true]].map(([l, w]) => airSpec(l, w));
const airDone = new WeakSet();
function airPatch(m, o) {
  if (!m || airDone.has(m)) return;
  airDone.add(m);
  if (m.isShaderMaterial || m.isRawShaderMaterial || m.fog === false || m.isMeshDepthMaterial || m.isMeshDistanceMaterial || m.isShadowMaterial) return;
  const lit = m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial, wets = m.isMeshStandardMaterial;
  if (wets && noSettle(m, o)) (m.defines ||= {}).GS_NO_SETTLE = '';
  lookPatch(m, 'air', airSpecs[wets ? 2 : lit ? 1 : 0]);
}
// what puddles and snow do not form on: water, and people and animals (userData.noSettle on a mesh or a material says so for anything else)
const noSettle = (m, o) => !!(o?.isSkinnedMesh || o?.userData?.noSettle || m?.userData?.noSettle);
const airOf = o => { if (o.material) { if (Array.isArray(o.material)) for (const m of o.material) airPatch(m, o); else airPatch(o.material, o); } };

/* ---------- particles ---------- */
const PV = `attribute float size; attribute vec4 tint; varying vec4 vT; uniform float scale;
  void main(){ vT = tint; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_PointSize = size * scale / max(.05, -mv.z); gl_Position = projectionMatrix * mv; }`;
// (seeWhole: 1 only while GSSR's see-through mask is drawn, for puffs marked reactive: whole wherever they show at all, sgsr2.js SeePass)
const PF = `varying vec4 vT; uniform float soft; uniform float seeWhole; void main(){ vec2 d = gl_PointCoord - .5; float r = dot(d, d) * 4.; if (r > 1.) discard;
  float a = soft > .5 ? (1. - r) * (1. - r) : smoothstep(1., .3, r); gl_FragColor = vec4(vT.rgb, min(vT.a * a * (1. + 49. * seeWhole), 1.)); }`;
/**
 * A pool of camera-facing soft particles, drawn in view v (new Particles(v, ...)). additive: true for sparks / fire / glints (colours
 * above 1 bloom), false for smoke and dust. p.emit({ x, y, z, vx, vy, vz, life, size, grow,
 * col: [r, g, b], a, drag, grav, blow }) then p.update(dt) once per frame. With { wind } (a gs.outdoors
 * Wind) they drift with it: blow is how much (1 = with the air, 0 = not at all; default the pool's blow).
 * reactive: true for faint puffs that move fast across the picture (a train's steam): the upscaler takes them from the
 * new frame instead of blending them into the frames before, where they fade to nothing (WebGPU).
 */
const PART_ATTRS = [['position', 3], ['size', 1], ['tint', 4]];   // (made once, not every frame)
const PLL = [0, 0, 0];   // (Particles: the lamps' light on a soft one)
export class Particles {
  constructor(view, { max = 300, additive = true, wind = null, blow = 1, reactive = false } = {}) {
    this.max = max; this.list = []; this.wind = wind; this.blow = blow; this.wAt = {}; this.reactive = reactive;
    this.links = wind == null ? linksFor(view) : null;   // (links.js: with no wind given, they drift with the Wind the game made; wind: false: still air)
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(max * 3), 3));
    g.setAttribute('size', new BufferAttribute(new Float32Array(max), 1));
    g.setAttribute('tint', new BufferAttribute(new Float32Array(max * 4), 4));
    this.mat = new ShaderMaterial({ vertexShader: PV, fragmentShader: PF, transparent: true, depthWrite: false, blending: additive ? AdditiveBlending : NormalBlending, uniforms: { scale: { value: 300 }, soft: { value: additive ? 0 : 1 }, seeWhole: { value: 0 } } });
    this.mat.userData.reactive = !!reactive;
    this.pts = new Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 5; view.scene.add(this.pts); view.parts.push(this);
    this.pts.userData.gsTwin = true;   // on WebGPU, hd3d-gpu.js draws them instead (gpuParticles)
    this.view = view; this.soft = !additive;   // (soft ones, smoke and dust, take the light of the lamps and flashes near them)
  }
  emit(o) { if (this.list.length >= this.max) this.list.shift(); this.list.push({ vx: 0, vy: 0, vz: 0, life: 1, size: .1, grow: 0, col: [1, 1, 1], a: 1, drag: 0, grav: 0, ...o, t: 0 }); }
  clear() { this.list.length = 0; }
  update(dt) {
    this.tick = (this.tick || 0) + 1;
    const L = this.list, g = this.pts.geometry, P = g.attributes.position.array, S = g.attributes.size.array, T = g.attributes.tint.array;
    const lit = this.soft ? this.view.effectLit : null, lamps = lit?.n > 0, air = this.wind || this.links?.one('wind');
    let n = 0;
    for (let i = 0; i < L.length; i++) {
      const p = L[i]; p.t += dt; if (p.t >= p.life) continue;
      const k = Math.max(0, 1 - p.drag * dt); p.vx *= k; p.vy = p.vy * k - p.grav * dt; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const bl = p.blow ?? this.blow; if (air && bl) { if (p.wx === undefined || ((i + this.tick) & 7) === 0) { const w = air.at(p.x, p.z, this.wAt); p.wx = w.x; p.wz = w.z; } p.x += p.wx * bl * dt; p.z += p.wz * bl * dt; }   // the wind where it is, looked up every 8th frame
      if (p.floor != null && p.y < p.floor) { p.y = p.floor; p.vy *= -.35; p.vx *= .6; p.vz *= .6; }
      const f = p.t / p.life;
      P[n * 3] = p.x; P[n * 3 + 1] = p.y; P[n * 3 + 2] = p.z; S[n] = p.size * (1 + p.grow * f);
      T[n * 4] = p.col[0]; T[n * 4 + 1] = p.col[1]; T[n * 4 + 2] = p.col[2]; T[n * 4 + 3] = p.a * (p.fadeIn ? Math.min(1, f * 6) : 1) * (1 - f) ** (p.ease ?? 1);
      if (lamps) { lampLightAt(lit, p.x, p.y, p.z, PLL); T[n * 4] *= 1 + PLL[0] * .3; T[n * 4 + 1] *= 1 + PLL[1] * .3; T[n * 4 + 2] *= 1 + PLL[2] * .3; }
      L[n++] = p;
    }
    L.length = n; g.setDrawRange(0, n); this.n = n;
    for (const [a, k] of PART_ATTRS) { const at = g.attributes[a]; at.clearUpdateRanges(); at.addUpdateRange(0, Math.max(1, n * k)); at.needsUpdate = true; }
  }
  /** Takes them out of the view for good. */
  dispose() {
    this.pts.removeFromParent(); this.pts.geometry.dispose(); this.mat.dispose();
    const tw = this.gpuTwin; if (tw) { tw.sprite.removeFromParent(); tw.sprite.geometry?.dispose(); this.gpuTwin = null; }
    const i = this.view.parts.indexOf(this); if (i >= 0) this.view.parts.splice(i, 1);
  }
}

/**
 * Lots of particles: sparks, embers, smoke, rain splashes, magic, confetti, fireworks. new GPUParticles(v, { max })
 * then p.emit(count, { at, radius, vel, spread, life, size, color, to, alpha, fadeIn, ease }) for a burst and
 * p.update(dt) once a frame. With the view on WebGPU they move on the graphics chip (tens of thousands are
 * cheap); on WebGL they move here on the CPU, capped to what the phone can afford (p.max says how many).
 * Options: max (20000), additive (true: glows; false: smoke and dust), gravity (m/s² down, 0), drag (0),
 * bounce (.35, off the floor), floor (a height they bounce on, or null), turbulence ({ strength, scale, speed }:
 * a swirl), wind (a gs.outdoors Wind: they drift with the air where they are). Burst fields: at [x, y, z] (or a
 * Vector3), radius (start anywhere in a ball this big, 0), vel [x, y, z] (0), spread (plus a random speed in any
 * direction up to this, 1), life (seconds, or [min, max]; 1), size (metres, or [start, end]; .1), color (colour or
 * [r, g, b], above 1 glows; white), to (colour at the end; color), alpha (1), fadeIn (false), ease (fade curve, 1).
 * Up to 16 bursts a frame. Switching between WebGL and WebGPU starts them afresh (they are only for looks: the
 * game can't read where they are; use Particles for the few that must).
 * p.pull(at, { strength, radius, swirl, axis, take }) draws them to a point (a portal, a magnet, a drain), pushes
 * them away (strength below 0: a blast's wake, a fan) or turns them round it (swirl: a whirlwind), and takes those
 * that come within take; it gives back the pull, whose fields can change each frame (pull.at, pull.strength...), and
 * pull.remove(). Up to 8. strength and swirl are m/s² at 1 m (steady closer in, falling as 1/d² beyond, and to nothing at
 * radius, if given); a swirl spins them up, so give the particles drag for them to spiral in rather than fly off. p.flow(fn, { box, strength }) moves them with a flow: fn(x, y, z) gives the air's or the
 * water's velocity there ([x, y, z] or { x, y, z }), sampled into 16 x 16 x 16 cells over box ({ min, max }, or a
 * THREE.Box3), which particles inside take up at strength a second; flow.update() samples it again, flow.remove().
 * One flow at a time. (Babylon.js 9's attractors and flow maps, the engines review's option 11.)
 */
const SPARK_CPU = { top: 12000, high: 6000, mid: 3000, low: 1500 };
const GPC = new Color();
export class GPUParticles {
  constructor(view, { max = 20000, additive = true, gravity = 0, drag = 0, bounce = .35, floor = null, turbulence = null, wind = null } = {}) {
    this.maxGpu = Math.max(16, Math.min(262144, max | 0));
    this.max = this.maxGpu;
    Object.assign(this, { additive, gravity, drag, bounce, floor, turbulence, wind, view });
    this.links = wind == null ? linksFor(view) : null;   // (links.js: with no wind given, they drift with the Wind the game made; wind: false: still air)
    this.bursts = []; this.head = 0; this.time = 0; this.pendingDt = 0; this.seed = 1; this.n = 0; this.wAt = {}; this.pulls = []; this.flowOn = null;
    this.cpuMax = Math.min(this.maxGpu, SPARK_CPU[phoneClass()] ?? 3000);
    const n = this.cpuMax, g = new BufferGeometry();
    this.P = new Float32Array(n * 4); this.V = new Float32Array(n * 4); this.C = new Float32Array(n * 4); this.E = new Float32Array(n * 4); this.S = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { this.P[i * 4 + 3] = 1; this.V[i * 4 + 3] = 0; }   // all dead
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('size', new BufferAttribute(new Float32Array(n), 1));
    g.setAttribute('tint', new BufferAttribute(new Float32Array(n * 4), 4));
    this.mat = new ShaderMaterial({ vertexShader: PV, fragmentShader: PF, transparent: true, depthWrite: false, blending: additive ? AdditiveBlending : NormalBlending, uniforms: { scale: { value: 300 }, soft: { value: additive ? 0 : 1 } } });
    this.pts = new Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 5; view.scene.add(this.pts); view.parts.push(this);
    this.pts.userData.gsTwin = true;
    this.onGpu = null;   // (not known until the view first draws)
  }
  /** A burst of count particles (see the class notes for the fields). */
  emit(count, o = {}) {
    if (this.bursts.length >= 16 || !(count > 0)) return this;
    const cap = this.onGpu ? this.maxGpu : this.cpuMax; count = Math.min(count | 0, cap);
    const at = o.at || [0, 0, 0], vel = o.vel || [0, 0, 0], V3 = a => a.isVector3 ? [a.x, a.y, a.z] : a;
    const life = Array.isArray(o.life) ? o.life : [o.life ?? 1, o.life ?? 1], size = Array.isArray(o.size) ? o.size : [o.size ?? .1, o.size ?? .1];
    const col = rgbOf(o.color ?? [1, 1, 1]), to = o.to != null ? rgbOf(o.to) : col;
    // (flash: a light that goes off with the burst, true or { i, reach, life, col }: the view's flashes)
    if (o.flash) { const F = o.flash === true ? {} : o.flash, a = V3(at), c = rgbOf(F.col ?? o.color ?? [1, .7, .4]); this.view.flash?.(a[0], a[1], a[2], { col: new Color(Math.min(1, c[0]), Math.min(1, c[1]), Math.min(1, c[2])), i: F.i ?? 20 * Math.sqrt(count / 50), reach: F.reach ?? 6, life: F.life ?? Math.min(.4, life[1] * .5) }); }
    this.bursts.push({ start: this.head, n: count, seed: (this.seed = (this.seed * 1103515245 + 12345) % 2147483648) / 2147483648 * 1000,
      at: V3(at), radius: o.radius ?? 0, vel: V3(vel), spread: o.spread ?? 1, life, size, col, a: o.alpha ?? 1, to, ease: o.ease ?? 1, fadeIn: o.fadeIn ? 1 : 0 });
    this.head = (this.head + count) % cap;
    return this;
  }
  clear() { this.bursts.length = 0; for (let i = 0; i < this.cpuMax; i++) { this.P[i * 4 + 3] = 1; this.V[i * 4 + 3] = 0; } this.twin?.reset(); this.head = 0; }
  /** Draws particles to a point, pushes them away (strength < 0) or swirls them round it; see the class notes. Null past 8. */
  pull(at, { strength = 5, radius = 0, swirl = 0, axis = [0, 1, 0], take = 0 } = {}) {
    if (this.pulls.length >= PULL_MAX) return null;
    const list = this.pulls, h = { at, strength, radius, swirl, axis, take, remove() { const i = list.indexOf(h); if (i >= 0) list.splice(i, 1); } };
    list.push(h); return h;
  }
  /** Moves particles with a flow field over a box; see the class notes. A new one replaces the last. */
  flow(fn, { box, strength = 2 } = {}) {
    const lo = v3(box?.min ?? [-5, -5, -5]), hi = v3(box?.max ?? [5, 5, 5]), N = FLOW_N;
    const size = [Math.max(1e-3, hi[0] - lo[0]), Math.max(1e-3, hi[1] - lo[1]), Math.max(1e-3, hi[2] - lo[2])];
    const f = { fn, min: lo, size, strength, cells: new Float32Array(N * N * N * 4), fresh: true,
      update: () => {
        for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const v = fn(lo[0] + size[0] * x / (N - 1), lo[1] + size[1] * y / (N - 1), lo[2] + size[2] * z / (N - 1)), j = (x + y * N + z * N * N) * 4;
          f.cells[j] = v?.x ?? v?.[0] ?? 0; f.cells[j + 1] = v?.y ?? v?.[1] ?? 0; f.cells[j + 2] = v?.z ?? v?.[2] ?? 0;
        }
        f.fresh = true; return f;
      },
      remove: () => { if (this.flowOn === f) this.flowOn = null; } };
    this.flowOn = f.update(); return f;
  }
  update(dt) {
    dt = Math.min(dt, .1); this.time += dt;
    // (the view hasn't drawn yet, so it isn't known where they move: what was asked for waits for its first frame. Taken on
    // the CPU here, the bursts of a system made before the view's first frame were lost on WebGPU, and the chip's copy was
    // then started afresh as if moved from WebGL)
    if (this.view._onGpu === undefined) { this.pendingDt += dt; return; }
    const gpu = !!this.view._onGpu, was = this.onGpu;
    if (gpu !== was) {   // moved between WebGL and WebGPU: what was flying is dropped, bursts already asked for still start
      this.onGpu = gpu; this.max = gpu ? this.maxGpu : this.cpuMax;
      if (was === null) { /* the first frame said where */ } else if (gpu) this.twin?.reset(); else { for (let i = 0; i < this.cpuMax; i++) { this.P[i * 4 + 3] = 1; this.V[i * 4 + 3] = 0; } this.head %= this.cpuMax; for (const b of this.bursts) { b.n = Math.min(b.n, this.cpuMax); b.start %= this.cpuMax; } }
    }
    if (gpu) { this.pendingDt += dt; return; }   // the WebGPU step runs at draw time (stepGpu)
    this.spawnCpu(); this.stepCpu(dt);
  }
  windNow() { const air = this.wind || this.links?.one('wind'); if (!air) return [0, 0, 0]; const b = this.lastAt || [0, 0, 0], w = air.at(b[0], b[2], this.wAt); return [w.x, 0, w.z]; }
  spawnCpu() {
    const N = this.cpuMax, { P, V, C, E, S } = this;
    for (const b of this.bursts) {
      this.lastAt = b.at;
      for (let k = 0; k < b.n; k++) {
        const i = (b.start + k) % N, j = i * 4, h = c => hashF(i, b.seed, c);
        const u = h(1) * 2 - 1, a = h(2) * 6.2831853, q = Math.sqrt(Math.max(0, 1 - u * u)), rr = Math.cbrt(h(3)) * b.radius;
        const u2 = h(4) * 2 - 1, a2 = h(5) * 6.2831853, q2 = Math.sqrt(Math.max(0, 1 - u2 * u2)), rv = Math.cbrt(h(6)) * b.spread;
        P[j] = b.at[0] + q * Math.cos(a) * rr; P[j + 1] = b.at[1] + u * rr; P[j + 2] = b.at[2] + q * Math.sin(a) * rr; P[j + 3] = 0;
        V[j] = b.vel[0] + q2 * Math.cos(a2) * rv; V[j + 1] = b.vel[1] + u2 * rv; V[j + 2] = b.vel[2] + q2 * Math.sin(a2) * rv; V[j + 3] = b.life[0] + (b.life[1] - b.life[0]) * h(7);
        C[j] = b.col[0]; C[j + 1] = b.col[1]; C[j + 2] = b.col[2]; C[j + 3] = b.a;
        E[j] = b.to[0]; E[j + 1] = b.to[1]; E[j + 2] = b.to[2]; E[j + 3] = b.ease;
        S[j] = b.size[0]; S[j + 1] = b.size[1]; S[j + 2] = b.fadeIn;
      }
    }
    this.bursts.length = 0;
  }
  stepCpu(dt) {
    const N = this.cpuMax, { P, V, C, E, S } = this, g = this.pts.geometry, PP = g.attributes.position.array, SS = g.attributes.size.array, TT = g.attributes.tint.array;
    const k = Math.max(0, 1 - this.drag * dt), gr = this.gravity, T = this.turbulence, ts = T?.strength ?? 0, tsc = T?.scale ?? 1, tt = this.time * (T?.speed ?? 1), w = this.windNow(), fl = this.floor;
    const pulls = this.pulls.map(pl => ({ p: v3(pl.at), strength: +pl.strength || 0, radius: +pl.radius || 0, swirl: +pl.swirl || 0, ax: unit(v3(pl.axis ?? [0, 1, 0])), take: +pl.take || 0 })), fo = this.flowOn;
    let n = 0;
    for (let i = 0; i < N; i++) {
      const j = i * 4; if (!(P[j + 3] < V[j + 3])) continue;
      let vx = V[j] * k, vy = V[j + 1] * k - gr * dt, vz = V[j + 2] * k;
      if (ts) { const x = P[j] * tsc, y = P[j + 1] * tsc, z = P[j + 2] * tsc;
        vx += (Math.sin(y + tt) + Math.sin(z * 1.7 - tt)) * .5 * ts * dt; vy += (Math.sin(z + tt * 1.3) + Math.sin(x * 1.3 + tt)) * .5 * ts * dt; vz += (Math.sin(x + tt * .7) + Math.sin(y * 1.9 - tt)) * .5 * ts * dt; }
      let took = false;
      for (const pl of pulls) {   // (as the chip's step: particles-gpu.js)
        const a = pl.p, dx = a[0] - P[j], dy = a[1] - P[j + 1], dz = a[2] - P[j + 2], dl = Math.max(1e-4, Math.hypot(dx, dy, dz)), nx = dx / dl, ny = dy / dl, nz = dz / dl;
        const fall = (pl.radius > 0 ? 1 - smooth(pl.radius * .67, pl.radius, dl) : 1) / Math.max(dl * dl, 1), s = pl.strength * fall * dt, sw = pl.swirl * fall * dt, ax = pl.ax;
        vx += nx * s + (ax[1] * nz - ax[2] * ny) * sw; vy += ny * s + (ax[2] * nx - ax[0] * nz) * sw; vz += nz * s + (ax[0] * ny - ax[1] * nx) * sw;
        if (dl < pl.take) took = true;
      }
      if (fo) {
        const qx = (P[j] - fo.min[0]) / fo.size[0], qy = (P[j + 1] - fo.min[1]) / fo.size[1], qz = (P[j + 2] - fo.min[2]) / fo.size[2];
        const ew = smooth(0, .1, qx) * (1 - smooth(.9, 1, qx)) * smooth(0, .1, qy) * (1 - smooth(.9, 1, qy)) * smooth(0, .1, qz) * (1 - smooth(.9, 1, qz));
        if (ew > 0) { const fv = flowAt(fo, qx, qy, qz), t = Math.min(fo.strength * dt, 1) * ew; vx += (fv[0] - vx) * t; vy += (fv[1] - vy) * t; vz += (fv[2] - vz) * t; }
      }
      if (took) P[j + 3] = V[j + 3];
      let x = P[j] + (vx + w[0]) * dt, y = P[j + 1] + vy * dt, z = P[j + 2] + (vz + w[2]) * dt;
      if (fl != null && y < fl) { y = fl; vy *= -this.bounce; vx *= .6; vz *= .6; }
      P[j] = x; P[j + 1] = y; P[j + 2] = z; P[j + 3] += dt; V[j] = vx; V[j + 1] = vy; V[j + 2] = vz;
      const f = Math.min(1, P[j + 3] / Math.max(1e-4, V[j + 3])); if (f >= 1) continue;
      PP[n * 3] = x; PP[n * 3 + 1] = y; PP[n * 3 + 2] = z; SS[n] = S[j] + (S[j + 1] - S[j]) * f;
      TT[n * 4] = C[j] + (E[j] - C[j]) * f; TT[n * 4 + 1] = C[j + 1] + (E[j + 1] - C[j + 1]) * f; TT[n * 4 + 2] = C[j + 2] + (E[j + 2] - C[j + 2]) * f;
      TT[n * 4 + 3] = C[j + 3] * (1 - f) ** E[j + 3] * (S[j + 2] ? Math.min(1, f * 6) : 1);
      n++;
    }
    g.setDrawRange(0, n); this.n = n;
    for (const [a, kk] of [['position', 3], ['size', 1], ['tint', 4]]) { const at = g.attributes[a]; at.clearUpdateRanges(); at.addUpdateRange(0, Math.max(1, n * kk)); at.needsUpdate = true; }
  }
  /* WebGPU (hd3d.js swapTwins): the compute twin and its step for this frame */
  makeTwin(G) { const t = G.fx.gpuSparks(this); this.twin = t; return t; }
  stepGpu(G) {
    const t = this.twin; if (!t) return;
    const rows = this._rows ||= Array.from({ length: 16 * 7 }, () => new Vector4());
    const B = this.bursts; for (let b = 0; b < B.length; b++) { const o = B[b], r = b * 7; this.lastAt = o.at;
      rows[r].set(o.start, o.n, 0, o.seed); rows[r + 1].set(o.at[0], o.at[1], o.at[2], o.radius); rows[r + 2].set(o.vel[0], o.vel[1], o.vel[2], o.spread);
      rows[r + 3].set(o.life[0], o.life[1], o.size[0], o.size[1]); rows[r + 4].set(o.col[0], o.col[1], o.col[2], o.a); rows[r + 5].set(o.to[0], o.to[1], o.to[2], o.ease); rows[r + 6].set(o.fadeIn, 0, 0, 0); }
    const T = this.turbulence, w = this.windNow();
    this._turb ||= new Vector4(); this._turb.set(T?.strength ?? 0, T?.scale ?? 1, T?.speed ?? 1, 0); this._wind ||= new Vector3(); this._wind.set(w[0], 0, w[2]);
    const pr = this._pullRows ||= Array.from({ length: PULL_MAX * 3 }, () => new Vector4()), pk = this._pk ||= { rows: pr, count: 0 };
    pk.count = this.pulls.length;
    this.pulls.forEach((pl, i) => { const a = v3(pl.at), ax = unit(v3(pl.axis ?? [0, 1, 0])); pr[i * 3].set(a[0], a[1], a[2], +pl.strength || 0); pr[i * 3 + 1].set(ax[0], ax[1], ax[2], +pl.swirl || 0); pr[i * 3 + 2].set(+pl.radius || 0, +pl.take || 0, 0, 0); });
    const fo = this.flowOn, fl = fo ? (this._fl ||= { min: new Vector3(), size: new Vector3() }) : null;
    if (fo) { fl.min.fromArray(fo.min); fl.size.fromArray(fo.size); fl.strength = fo.strength; fl.cells = fo.cells; fl.fresh = fo.fresh; fo.fresh = false; }
    t.step(G.r, { rows, count: B.length, dt: this.pendingDt, time: this.time, gravity: this.gravity, drag: this.drag, bounce: this.bounce, floor: this.floor, turb: this._turb, wind: this._wind, pulls: pk, flow: fl });
    B.length = 0; this.pendingDt = 0;
  }
  dispose() { this.pts.removeFromParent(); this.pts.geometry.dispose(); this.mat.dispose(); this.twin?.dispose(); this.twin?.sprite.removeFromParent(); const i = this.view.parts.indexOf(this); if (i >= 0) this.view.parts.splice(i, 1); }
}
const rgbOf = c => { if (Array.isArray(c)) return [c[0], c[1], c[2]]; const k = c.isColor ? c : GPC.set(c); return [k.r, k.g, k.b]; };
// (pulls and flow fields: as many as particles-gpu.js's PULLS, its FLOW_N cells a side)
const PULL_MAX = 8, FLOW_N = 16;
const v3 = a => a?.isVector3 ? [a.x, a.y, a.z] : [+a?.[0] || 0, +a?.[1] || 0, +a?.[2] || 0];
const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
// the flow's velocity at a place in its box (0..1 a side), between its cells' as the chip reads it
function flowAt(fo, qx, qy, qz) {
  const N = FLOW_N, g = [qx, qy, qz].map(q => Math.min(1, Math.max(0, q)) * (N - 1)), b = g.map(v => Math.min(N - 2, Math.max(0, Math.floor(v)))), f = g.map((v, i) => v - b[i]), out = [0, 0, 0];
  for (let c = 0; c < 8; c++) {
    const o = [c & 1, (c >> 1) & 1, (c >> 2) & 1], j = ((b[0] + o[0]) + (b[1] + o[1]) * N + (b[2] + o[2]) * N * N) * 4;
    const w = (o[0] ? f[0] : 1 - f[0]) * (o[1] ? f[1] : 1 - f[1]) * (o[2] ? f[2] : 1 - f[2]);
    out[0] += fo.cells[j] * w; out[1] += fo.cells[j + 1] * w; out[2] += fo.cells[j + 2] * w;
  }
  return out;
}
function hashF(i, s, c) { const x = Math.sin(i * 12.9898 + s * 78.233 + c * 37.719) * 43758.5453; return x - Math.floor(x); }

/* ---------- view ---------- */
const C_WARM = new Color('#ffe2b8'), GV = new Vector3(), GP = new Vector3(), GW = new Vector3(), GQ = new Vector2(), GL = new Vector3(), GH = new Vector3();
// a grade tint: '#rrggbb', a Color or [r, g, b] (1 = no change)
const toRGB = (c, out) => { if (c == null) out.set(1, 1, 1); else if (Array.isArray(c)) out.set(c[0], c[1], c[2]); else { const k = c.isColor ? c : new Color(c); out.set(k.r, k.g, k.b); } return out; };
// decal pictures: drawn once per key and kept (a soft round mark by default)
const decalTexs = new Map();
const DEFAULT_DECAL = (c, s) => { const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g.addColorStop(0, '#fff'); g.addColorStop(.55, '#ddd'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(0, 0, s, s); };
// (the grid's soft mark: white, its shape in the alpha, tinted by the decal's colour)
const SOFT_MARK = (c, s) => { const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.55, 'rgba(255,255,255,.87)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, s, s); };
function decalTex(paint, key) {
  if (!paint) return null;
  const k = key || paint; let t = decalTexs.get(k); if (t) return t;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const c = cv.getContext('2d', CPU); paint(c, 128);
  t = new CanvasTexture(cv); t.colorSpace = key === '_soft' ? NoColorSpace : SRGBColorSpace; t.anisotropy = 4;
  if (decalTexs.size > 32) { const [k0, t0] = decalTexs.entries().next().value; t0.dispose(); decalTexs.delete(k0); }
  decalTexs.set(k, t); return t;
}

export class HDView {
  /**
   * bg: background colour; fog: density of exponential fog (0 = none); env: strength of the
   * image-based reflections; sky/ground/amb: hemisphere fill light.
   */
  constructor({ bg = '#0a0c10', fog = 0, env = .35, sky = '#9ab0d0', ground = '#2a2420', amb = .25, fov = 70 } = {}) {
    this.scene = new Scene(); this.scene.background = new Color(bg); Object.defineProperty(this.scene, 'gsView', { value: this });   // (kit parts that animate on the view's own clock, v.t; not in userData, which copies go through JSON)
    if (fog) this.scene.fog = new FogExp2(bg, fog);
    this.envI = env; this.hemi = new HemisphereLight(sky, ground, amb); this.scene.add(this.hemi);
    this.cam = new PerspectiveCamera(fov, 1, .05, 120); this.scene.add(this.cam);
    this.hurt = 0; this.health = 1; this.aiming = 0; this.pain = 0; this._react = { at: 0, low: 0, ph: 0, beat: 0 }; this.t = 0; this.W = 240; this.H = 320; this.exposure = 1; this.bloom = .7; this.tone = 'aces'; this.autoExposure = false; this.eye = null; this.lut = null; this.lutAmount = 1; this.oit = false; this.flare = null; this.star = null; this.film = null; this.fog3d = null; this.liveBounce = null;
    this.drops = new LensDrops();   // rain on the lens (lens-drops.js): gs.sky.Weather lands drops while it rains; add() for a splash of your own
    this.lamps = []; this.tierSeen = -1; this.parts = []; this.reflectors = []; this.contacts = [];
    this.env = null; this.envMaker = null; this.grade = null; this.glare = 0; this._air = null;
    linksFor(this);   // (links.js: what is made with this view later, in update(), finds what the card made)
    this.shafts = 0; this.shaftsAt = null; this.decals = []; this.probes = []; this.probe = null; this.rooms = []; this.gi = null; this.focus = null; this.lens = null; this.cascade = null; this.beams = null; this.motionBlur = null;
    this.upscaler = undefined;   // 'sgsr1' keeps this view on Snapdragon GSR 1 (lots of fast movers: SGSR 2 can leave a short soft trail)
    this.details = null; ownOnDraw(this);
  }
  // A cached board can enter AR and return, or be played on another card.
  resumeResources() {
    if (!this._retiring) return;
    this._retiring = false;
    this._baked?.attach();
    for (const s of this._sheds || []) s.attach();
  }
  /** Called when the card leaves the feed (cleanup.js). */
  free() {
    // Only actual card disposal ends a generation. release() can move a board into AR, and even
    // a freed view can be drawn again before the previous renderer queue finishes.
    this._shaderEpoch = (this._shaderEpoch || 0) + 1;
    this._baked?.detach();
    this._surfaceLight?.remove(); this._surfaceLight = null;
    LIVE.delete(this); // A freed view must not count towards the next card’s loading gate.
    for (const s of this._sheds || []) s.detach();
    this._skinPool?.releaseScene(this.scene);
    this._skinPool = null;
    if (GS2?.view === this) GS2.view = null;
    if (DETAIL.camera === this.cam) DETAIL.camera = DETAIL.occ = null;
    endSceneFades(this.scene);
    if (lastView === this) lastView = null;
    if (TEST && window.__hdView === this) window.__hdView = null;
    this._shOps?.release(this.scene);
    if (this._shOps?.scene === this.scene) this._shOps.scene = this._shOps.camera = null;
    this._shOps = null;
    // The shared canvas should not keep a detached slide (and therefore
    // its input callbacks, game and scene) alive until the next 3D game.
    if (host?.view === this) {
      const cv = this._drawR?.domElement;
      if (host.canvas.previousSibling === cv) cv?.remove();
      host.canvas.classList.remove('hd-host');
      host.under?.remove();
      host = null;
    }
    for (let i = bakes.length - 1; i >= 0; i--) if (bakes[i][0] === this) bakes.splice(i, 1);
    this._drawR?.gsNoWait?.cancel(this);
    this._retiring = true;
    detachPasses(this, P, comp, LIVE);
    occludeDrop(this);
    for (const cs of this.contacts) {
      cs.gpuTwin?.dispose(); cs.gpuTwin = null;
      cs.set(0); cs.mat.map = null;
    }
    // Unwrap merged sets first, then the individual culling jobs. A
    // returning view recreates the GPU copies from the original sets.
    if (this.merged) { for (const M of this.merged.values()) M.dispose(); this.merged.clear(); }
    for (const s of this.sets || []) copiesNewTwin(s);
    webgpu()?.fx?.releasePyramid(this._drawR);
    if (this.shAhead) { this.shAhead.list.length = 0; this.shAhead.all?.ok(); }
    this.newRenderer(); this.ready = false; this.preparing = null;
    releaseScene(this, this._drawR, webgpu()?.fx?.modelRefs);
    this._mirGpu?.dispose(); this._mirGpu = null; this._mirRT?.dispose(); this._mirRT = null; MIRROR.on = 0; detailDropAll(this);
    this.bounceGrid(null, null); this.releaseTracer();
    this._far?.dispose(); this._far = null; this._field?.dispose(); this._field = null; this._fieldOn = this._fieldWant = false; this._fieldTr?.dispose(); this._fieldTr = null;
  }
  /**
   * Outdoor air for every lit material in the scene: haze (how thick the air is: .001 is about 1 km of
   * view), colour (far away fades to it) and sunColour (towards the sun), mist (thickness at mistY,
   * thinning by mistFall a metre upwards; patchy 0..1), clouds (cover 0..1) with cloudShade (how
   * dark their shadows are), cloudHeight, cloudSize (metres), wind ([x, z] m/s they drift, or a gs.outdoors Wind), and wet
   * (0..1: rain darkens things and makes up-facing surfaces shiny, everywhere; rough things that drink water, like
   * concrete and cloth, go much darker than metal or glass; a gs.sky.Weather that is given the level does it only where
   * the sky can see, with puddles and snow: it sets `world` here itself), macro (0..1, .5: tone and roughness drift a
   * little over a few metres of the world on everything that stays put, so no two walls look alike and repeats don't show).
   * sun: direction towards the sun (default: v.sun, the light from sun()). Returns the settings, which you
   * can change any time; v.air(false) turns it off.
   */
  air(o = {}) {
    if (o === false) { this._air = null; return null; }
    if (!this._air) {
      const fc = this.scene.fog?.color || this.scene.background || new Color('#c8d0d8');
      this._air = { haze: .0008, colour: new Color(fc.isColor ? fc : '#c8d0d8'), sunColour: null, mist: 0, mistFall: .08, mistY: 0, patchy: .7, clouds: 0, cloudShade: .45, cloudHeight: 400, cloudSize: 620, wind: [6, 2.5], wet: 0, macro: .5, sun: null, world: null };
      if (!this.scene.fog) this.scene.fog = new FogExp2(this._air.colour, 0);
    }
    const a = this._air;
    for (const [k, v] of Object.entries(o)) {
      if (k === 'colour' || k === 'sunColour') { if (v == null) a[k] = null; else (a[k] ||= new Color()).set(v); }
      else if (k === 'sun') a.sun = v ? (v.isVector3 ? v.clone().normalize() : new Vector3(...v).normalize()) : null;
      else a[k] = v;
    }
    return a;
  }
  /**
   * A whole mood in one line: 'rainy dusk' | 'golden hour' | 'overcast' | 'night rain' | 'city night' | 'fog' (look-presets.js). Sets
   * the sky colour and fill light, the sun's colour, strength and height (v.sun, from sun()), the air (haze, mist,
   * clouds, how wet, the world's variation), grade and a film look table, glare, shafts and beams, bloom, exposure and
   * the eye adapting, lens flare and dirt, a film camera's finish; a gs.sky.Weather made for
   * this view is set raining or dry to match. o: anything to change from the preset (the same names: { sun: false }
   * leaves the sun as it is, { air: { wet: 0 } }, { film: null }, { weather: false } leaves the weather alone). Returns
   * the settings used. Call again for another mood; v.look(null) forgets it (what it set stays).
   */
  look(name, o = {}) {
    if (name == null || name === false) { this._look = null; return null; }
    const L = MOODS[name]; if (!L) throw new Error(`v.look: no look '${name}' (${Object.keys(MOODS).join(', ')})`);
    const P = { ...L, ...o, air: { ...L.air, ...(o.air || {}) } };
    if (!this.scene.background || this.scene.background.isColor) this.scene.background = new Color(P.bg);
    this.hemi.color.set(P.sky); this.hemi.groundColor.set(P.ground); this.hemi.intensity = P.amb;
    if (P.sun && this.sun) { const [c, i, d] = P.sun; this.sun.color.set(c); this.sun.intensity = i; this.sun.aim?.(d[0], d[1], d[2]); }
    this.air(P.air);
    this.grade = P.grade ? { ...P.grade } : null; this.glare = P.glare; this.shafts = P.shafts; this.exposure = P.exposure; this.bloom = P.bloom; this.envI = P.env;
    this.lut = P.lut; this.lutAmount = P.lutAmount; this.flare = P.flare ? { ...P.flare } : null; this.film = P.film ? { ...P.film } : null; this.star = P.star ? { ...P.star } : null;
    this.autoExposure = P.eye ? { ...P.eye } : false; this.eye = null;
    this.beams = P.beams ? { ...P.beams } : null;
    const w = P.weather && linksFor(this)?.one('weather');
    if (w && w.view === this) { w.set(P.weather.kind, P.weather.amount); w.wet = P.weather.wet; w.pools = P.weather.pools; w.snow = 0; }
    this._look = P;
    return P;
  }
  /** The direction towards the sun this view uses for air, glare and cloud shadows. */
  /**
   * A mark on a surface: a scorch, a bullet mark, a footprint, paint, a splat. mesh: what was hit; point and normal:
   * where and which way it faces (from a ray hit: hit.point, hit.normal). Options: size (metres, or [w, h, depth]),
   * angle (turn round the normal; default random), colour, paint (c, s) => {} to draw your own mark on an s x s canvas
   * (cached by key), rough, glow, life (seconds; 0 = stays), max (oldest go first; default 40). Returns the decal
   * (dispose() removes it early).
   * On WebGPU it is no mesh and no draw: a box listed in the lamps' grid, whose picture every lit surface inside it
   * takes on (facing the same way: decals-gpu.js), so hundreds cost a little per pixel where they lie. Things that move
   * through it take it on too while inside, except people (bodies that bend), see-through things and a material
   * given material.decals = false. On WebGL, and past the 16 pictures the grid holds at once, it wraps over the mesh's
   * shape (three's DecalGeometry), one draw each.
   */
  decal(mesh, point, normal, { size = .3, angle = Math.random() * Math.PI * 2, colour = '#1a1410', paint = null, key = null, rough = .9, glow = 0, life = 0, max = 40, opacity = 1 } = {}) {
    if (!mesh?.isMesh) return null;
    const P0 = point.isVector3 ? point.clone() : new Vector3(...point), N0 = (normal?.isVector3 ? normal.clone() : new Vector3(...(normal || [0, 1, 0]))).normalize();
    const look = new Matrix4().lookAt(P0.clone().add(N0), P0, Math.abs(N0.y) > .99 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0));
    const q = new Quaternion().setFromRotationMatrix(look).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle));
    const sz = Array.isArray(size) ? new Vector3(size[0], size[1], size[2] ?? Math.max(size[0], size[1])) : new Vector3(size, size, size);
    // the picture, painted now (not at the first frame it shows): the game's, or a soft round mark in its colour
    const pic = paint ? decalTex(paint, key) : decalTex(SOFT_MARK, '_softA');
    const c = new Color(colour);
    const d = { target: mesh, at: P0, q, size: sz, paint: !!paint, key: key || paint || '_softA', pic, colour: c, rough, glow, life, left: life, opacity, alpha: opacity,
      m: null, cell: -1, kind: '', inv: null, r: .5 * sz.length(), tint: paint ? [1, 1, 1] : [c.r, c.g, c.b], glowC: [c.r * glow, c.g * glow, c.b * glow] };
    d.dispose = () => this.dropDecal(d);
    // where the view draws is known (it has drawn): made for it now; before its first frame, as a mesh (as on WebGL),
    // swapped for the grid at that frame if it draws on WebGPU (syncDecals)
    if (!(this._onGpu === true && this.gridDecal(d)) && !this.meshDecal(d)) return null;
    this.decals.push(d); this._decalsDirty = true;
    while (this.decals.length > max) this.dropDecal(this.decals[0]);
    return d;
  }
  /** (decal) In the lamps' grid on WebGPU: false when it can't be (WebGL, no grid, every picture square in use). */
  gridDecal(d) {
    const G = webgpu(); if (!G?.r.gsClustered || HD.gridDecals === false) return false;
    const cell = G.fx.decalCell(G.r, d.key, d.pic); if (cell < 0) return false;
    d.cell = cell; d.kind = 'grid'; d.fx = G.fx;
    d.inv ||= new Matrix4().compose(d.at, d.q, d.size).invert();
    return true;
  }
  /** (decal) A mesh wrapped over what it hit (three's DecalGeometry), one draw: false when nothing of it lies in the box. */
  meshDecal(d) {
    const mesh = d.target; mesh.updateMatrixWorld();
    let geo; try { geo = new DecalGeometry(mesh, d.at, new Euler().setFromQuaternion(d.q), d.size); } catch { return false; }
    if (!geo.attributes.position?.count) { geo.dispose(); return false; }
    const map = d.paint ? d.pic : null;
    const mat = new MeshStandardMaterial({ color: map ? '#ffffff' : d.colour, map, roughness: d.rough, metalness: 0, transparent: true, opacity: d.alpha, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, emissive: d.glow ? d.colour.clone() : new Color(0), emissiveIntensity: d.glow });
    if (!map) mat.alphaMap = decalTex(DEFAULT_DECAL, '_soft');
    const m = new Mesh(geo, mat); m.userData.noAO = true; m.receiveShadow = true; m.renderOrder = 2; m.userData.decal = d;
    this.scene.add(m); d.m = m; d.kind = 'mesh';
    return true;
  }
  /** Each frame, for where the view draws now: decals made for the other way made again for this one. */
  syncDecals(G) {
    const grid = !!G?.r.gsClustered && HD.gridDecals !== false;
    if (!this._decalsDirty && this._decalGrid === grid) return;
    this._decalGrid = grid; this._decalsDirty = false;
    for (const d of [...this.decals]) {
      if (grid ? d.kind === 'grid' : d.kind === 'mesh') continue;
      if (grid && this.gridDecal(d)) { this.unmesh(d); continue; }
      this.ungrid(d);
      if (!d.m && !this.meshDecal(d)) this.dropDecal(d);   // (made again where its mesh is now)
    }
    this.gsGrid = this.decals.filter(d => d.kind === 'grid');
  }
  unmesh(d) { const m = d.m; if (!m) return; d.m = null; m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }
  ungrid(d) { if (d.cell >= 0) d.fx?.decalFree(d.cell); d.cell = -1; if (d.kind === 'grid') d.kind = ''; }
  dropDecal(d) {
    const i = this.decals.indexOf(d); if (i < 0) return;
    this.decals.splice(i, 1); this.unmesh(d); this.ungrid(d); d.kind = ''; this._decalsDirty = true;
  }
  /**
   * Caustics: the light a glass, a bottle, a vase or a jug of water throws on what it stands on, a tinted shadow with the light its
   * round body gathers into a bright patch along it (caustics.js). thing: the mesh or group. o: tint (the colour of the glass or of
   * what is in it), shade (how much light the tinted shadow holds back, .6), strength (the gathered light, 1), focus (how far past
   * the middle of its body's shadow the light gathers, .45), every (frames between looks at where it falls, 6). The shadow's shape is
   * the thing's own, in slices by height (for upright round things). Its own shadow is turned off while it has them. Follows the view's sun (v.sun), and the thing as it moves. Returns it (dispose() takes it off).
   */
  caustics(thing, o = {}) {
    if (!thing?.isObject3D) return null;
    const c = new Caustic(this, thing, o), list = this._caustics ||= [], off = c.dispose.bind(c);
    c.dispose = () => { off(); const i = list.indexOf(c); if (i >= 0) list.splice(i, 1); };
    list.push(c); return c;
  }
  /** Removes every decal. */
  clearDecals() { for (const d of [...this.decals]) this.dropDecal(d); }
  tickDecals(dt) {
    for (const d of [...this.decals]) {
      if (!d.life) continue;
      d.left -= dt; if (d.left <= 0) { this.dropDecal(d); continue; }
      d.alpha = d.opacity * Math.min(1, d.left / Math.min(1, d.life * .3));
      if (d.m) d.m.material.opacity = d.alpha;
    }
  }
  /**
   * Bakes the light at a point into a light probe: how bright and what colour the surroundings are
   * from every direction (a sunny window, a red neon sign, green grass bouncing light up). Lit
   * materials nearby then pick up that colour, which makes rooms and caves look lit from inside
   * instead of flat. Bake once the level is built (in reset(), or after a big change), not every
   * frame. Several probes blend by where the camera is (or v.probeAt, e.g. the player): give each a
   * radius. strength scales them; lower the view's amb (hemisphere light) when using probes.
   * Returns a promise of the probe ({ at, radius, sh }) once its light is read back (a frame or two);
   * v.clearProbes() removes them all.
   */
  bakeLight(at, { radius = 10, strength = 1, size = 32 } = {}) {
    if (at && !at.isVector3 && !Array.isArray(at)) return this.bakeLevel(at);
    // on the renderer the view draws with: baking on WebGL built every WebGL shader for a view that never uses them
    const G = gpuFor(this), r = G ? G.r : renderer(); if (!r) return Promise.resolve(null);
    gpuSwap(this, G);
    const pos = at.isVector3 ? at.clone() : new Vector3(...at);
    const was = this.probe?.intensity ?? 0; if (this.probe) this.probe.intensity = 0;   // don't bake the probe into itself
    const env = this.scene.environment; let rt = null;
    try {
      this.scene.updateMatrixWorld(); this.scene.environment = this.envFor(G);
      if (G) rt = G.fx.bakeProbe(r, this.scene, pos, size);
      else {
        rt = new WebGLCubeRenderTarget(size, { type: HalfFloatType });
        const cc = new CubeCamera(.05, 400, rt); cc.position.copy(pos); this.scene.add(cc);
        try { cc.update(r, this.scene); } finally { cc.removeFromParent(); r.setRenderTarget(null); }
      }
    } catch { rt?.dispose(); return Promise.resolve(null); }
    finally { this.scene.environment = env; if (this.probe) this.probe.intensity = was; }
    // the read back is async (it has to be on WebGPU): the probe joins once its numbers are in
    const gen = this.probeGen ||= 1;
    return LightProbeGenerator.fromCubeRenderTarget(r, rt).then(probe => {
      rt.dispose();
      if (!probe?.sh || gen !== this.probeGen) return null;
      const p = { at: pos, radius, strength, sh: probe.sh };
      this.probes.push(p);
      if (!this.probe) { this.probe = new LightProbe(); this.scene.add(this.probe); }
      this.blendProbes();
      return p;
    }, () => { rt.dispose(); return null; });
  }
  /**
   * Baked light for a whole level (v.bakeLight({ ... }), bake-light.js): the phone works out the light of the still scenery
   * itself the first time the game is played (rays in background workers while the loading screen builds the shaders), keeps
   * it, and only reads it back after that. Light probes over box (the sky as each spot sees it and the sun bounced off
   * what is round it: people and vehicles moving through take it up), and light maps on maps (big still meshes with UVs, like
   * Land's ground: the dark foot of a wall, a hollow). The sun, its shadows, lamps and moving things stay live. Call it once the level's view is made,
   * before the first frame. Returns the bake: .progress, .rebake(), .remove().
   */
  bakeLevel(o = {}) {
    this._baked?.remove();
    // (how many pictures a material may read on the chip that will draw it: light maps are one more, and are left off at
    // 16, before any shader is made with them)
    const G = webgpu(), pics = G ? G.r?.backend?.device?.limits?.maxSampledTexturesPerShaderStage ?? 16 : R?.capabilities?.maxTextures;
    this._baked = new LightBake(this, o, pics);
    return this._baked;
  }
  /**
   * Bounce light (baked global illumination): light that has hit the floor, the walls and the props
   * and lights everything else, from a 3D grid of probes over box (a Box3, { min: [x, y, z], max }, or
   * an Object3D to cover). A red wall tints the floor beside it, a sunlit patch lifts a dark room, a
   * cave is lit from its mouth. spacing: metres between probes (more probes for a bigger box are capped,
   * so they spread out); bounces: extra passes of light bounced around (0 = only once); size: each
   * probe's picture. Baked by whichever renderer draws the view, the first frame after this (and after
   * a move between WebGL and WebGPU); v.bounce(...).bake() again after the level changes. Lower the
   * view's amb when using it. Works on WebGL and WebGPU (three.js LightProbeGrid).
   */
  bounce(box, { spacing = 1.5, bounces = 1, size = 8, far } = {}) {
    this.clearBounce();
    const b = boxOf(box), dims = b.getSize(new Vector3()), centre = b.getCenter(new Vector3());
    let sp = Math.max(.25, spacing); const count = d => Math.max(1, Math.round(d / sp));
    while (count(dims.x) * count(dims.y) * count(dims.z) > 512) sp *= 1.15;
    const gi = this.gi = { centre, dims, res: [count(dims.x), count(dims.y), count(dims.z)], bounces, size: Math.max(4, Math.round(size / 4) * 4), far: far ?? Math.max(20, dims.length() * 2), grids: {}, dirty: { gl: true, gpu: true } };
    gi.bake = () => { gi.dirty.gl = gi.dirty.gpu = true; return gi; };
    gi.remove = () => this.clearBounce();
    return gi;
  }
  /** Removes the bounce light. */
  clearBounce() { const gi = this.gi; if (!gi) return; for (const g of Object.values(gi.grids)) { g.removeFromParent(); g.dispose(); } this.gi = null; }
  /** Small sets of fixed floors and walls can exchange light without tracing or rendering another frame. */
  surfaceBounce(options) {
    this._surfaceLight?.remove();
    return this._surfaceLight = new SurfaceLight(options);
  }
  /**
   * Reflections that fit a room: shiny things inside box (a Box3, { min, max } or an Object3D) reflect
   * the room itself from its middle, moved to where each reflection meets the walls (box-projected), so
   * a polished floor shows the walls and windows in the right places instead of a far-off sky. Every lit
   * standard material on a mesh inside the box gets it (or only meshes: [...]); a material shared with
   * things outside gets it too. size: the picture's size; strength: how strong. Baked the first frame
   * after this; room.bake() again after the room changes. Works on WebGL and WebGPU.
   */
  room(box, { size = 128, strength = 1, meshes = null, far } = {}) {
    const b = boxOf(box), dims = b.getSize(new Vector3()), centre = b.getCenter(new Vector3());
    const spec = {
      size, far: far ?? Math.max(10, dims.length() * 2),
      uniforms: { gsRoomAt: { value: centre }, gsRoomSize: { value: dims }, gsOrigin: ORIGIN_U },   // (gsRW is where the drawing is, near its centre: origin.js)
      vertexHead: 'varying vec3 gsRW;\n',
      vertex: [['#include <project_vertex>', 'after', '\n  gsRW = (modelMatrix * vec4(transformed, 1.)).xyz;\n#ifdef USE_INSTANCING\n  gsRW = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;\n#endif\n']],
      fragmentHead: ROOM_GLSL,
      fragment: [['#include <envmap_physical_pars_fragment>', 'replace', () => ShaderChunk.envmap_physical_pars_fragment
        .replace('reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );', 'reflectVec = gsBox( transformDirectionByInverseViewMatrix( reflectVec, viewMatrix ) );')
        .replace('vec3 worldNormal = transformNormalByInverseViewMatrix( normal, viewMatrix );', 'vec3 worldNormal = gsBox( transformNormalByInverseViewMatrix( normal, viewMatrix ) );')]],
    };
    const rt = new WebGLCubeRenderTarget(size, { type: HalfFloatType });
    const room = { spec, rt, box: b, mats: new Set(), dirty: { gl: true, gpu: true } };
    const list = meshes || []; if (!meshes) this.scene.traverse(o => { if (o.isMesh && o.geometry) { o.geometry.boundingBox || o.geometry.computeBoundingBox(); o.updateWorldMatrix(true, false); if (b.containsPoint(o.geometry.boundingBox.getCenter(GV).applyMatrix4(o.matrixWorld))) list.push(o); } });
    for (const o of list) for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m?.isMeshStandardMaterial || room.mats.has(m)) continue;
      room.mats.add(m); m.envMap = rt.texture; m.envMapIntensity = strength; lookPatch(m, 'room', spec); m.needsUpdate = true;
    }
    room.bake = () => { room.dirty.gl = room.dirty.gpu = true; return room; };
    room.remove = () => { const i = this.rooms.indexOf(room); if (i >= 0) this.rooms.splice(i, 1); for (const m of room.mats) if (m.envMap === rt.texture) { m.envMap = null; m.needsUpdate = true; } rt.dispose(); };
    (this.rooms ||= []).push(room);
    return room;
  }
  /**
   * Cluster detail (a Nanite-style level of detail; see autoDetail below) happens by itself for big still
   * meshes. This asks for it on smaller ones too, or changes how fine it is: meshes (or groups) and
   * { px } pixels their simpler parts may be out by (default HD.detailPx, 1; lower is finer and costs
   * more). v.detail(meshes, false) keeps them out and draws them whole. v.details.map.size: how many
   * meshes are in; HD.info.detail: what the last frame drew through it.
   */
  detail(meshes, o = {}) {
    const set = o === false ? false : typeof o.px === 'number' ? o.px : true;
    for (const m of [meshes].flat(Infinity)) m?.traverse?.(x => { if (x.isMesh && !x.isDetailMesh && !x.isCutMesh) x.userData.detail = set; });
    return this;
  }
  /** Is cluster detail still getting ready: a big mesh not looked at yet or waiting for its clusters, or a twin waiting for its shader? (tests, the engine test scenes) */
  detailPending() {
    if (HD.detail === false) return false;
    const D = this.details;
    if (D) for (const e of D.map.values()) if (!e.twin || e.parts.some(p => p.twin.layers.mask & HOLD_BIT)) return true;
    let more = false;
    eachShown(this.scene, o => { if (!more && !D?.map.has(o) && o.isMesh && (detailable(o) || (reliefBudget() > 0 && detailFits(o) && reliefReady(o, reliefOf(o))))) more = true; });
    return more;
  }
  /**
   * Occlusion culling: what is fully hidden behind other things is skipped before the frame is drawn (city
   * blocks behind a row of buildings, rooms behind walls, a village behind a hill). It is automatic: a view
   * with enough in it to be worth it finds what hides things from the last frame's own depth, so nothing
   * has to be listed and anything solid counts (v.autoOcclude = false, or HD.occludeDepth = false, to stop
   * that). A view where it saves next to nothing stops by itself and looks again later.
   * occluders(list) also gives it boxes that hide things, for where there is no depth to go by (AR, the
   * first frames): boxes { x0, x1, y0, y1, z0, z1 } in world metres (city.occluders() gives them), Box3s, or
   * solid box-like meshes; null takes them away. List only big, solid, still things (not glass, not fences).
   * Every mesh (by its bounding box), each part of a cluster detail mesh and each copy of gs.props is
   * tested; mark a mesh userData.noOcclude to always draw it. Hidden things still cast their shadows, are
   * still hit by raycasts and still show in reflections. Same on WebGL and WebGPU (it runs on the CPU, see
   * occlusion.js). o: { max: boxes drawn per frame (nearest first, 300), w: the boxes' picture width (128) }.
   * v.occlusion.stats: { boxes, tested, hidden, ms, depth } for the last frame; HD.info.occluded: meshes hidden.
   */
  occluders(list, o = {}) {
    if (!list) { showAll(this); this.occlusion?.set([]); return this; }
    (this.occlusion ||= new Occlusion(o)).set(list); Object.assign(this.occlusion, o);
    return this;
  }
  /**
   * Shaders built in the background (WebGL and WebGPU): something that needs a shader the view hasn't
   * built yet (a new kind of thing appearing mid-round, a material swapped in) waits, hidden, for a
   * frame or two while three builds it on the driver's own threads (compileAsync: WebGPU's
   * createRenderPipelineAsync, WebGL's KHR_parallel_shader_compile), instead of the whole frame stopping
   * while it builds. What's there on the view's first frame, or when precompile() finishes, never
   * waits. It waits at most HD.holdMs (500 ms), then draws anyway (a cluster twin waits for its shader
   * however long it takes: its mesh draws meanwhile). userData.noHold draws a mesh at
   * once; HD.hold = false turns it all off.
   */
  holdNew(r, skip, now, rt = null, mrt = null) {   // rt, mrt: the picture the scene is drawn into (shaders are built for it)
    const held = this.held ||= new Map(), seen = this.shSeen ||= new Set(), jobs = this.shJobs ||= new Map();
    this._holdRT = rt;   // (and the fades' twins, on WebGL: fadeReady)
    // the ones whose shaders are ready (or waited long enough) come back. A thing something else draws in the
    // place of (a cluster twin: its mesh, detailShow) waits for its build however long that takes (j.keep): on
    // WebGPU three leaves a thing out of the frame while its pipeline is being made, so a twin let go early drew
    // nothing, and its mesh was hidden for it by then
    const late = j => !j.keep && now - j.t0 > HD.holdMs;
    for (const [o, j] of held) if (j.done || late(j) || skip || HD.hold === false) { o.layers.mask = (o.layers.mask | 1) & ~(1 << HOLD_LAYER); held.delete(o); }
    for (const [k, j] of jobs) if (j.done || late(j)) { seen.add(k); jobs.delete(k); }
    if (skip || HD.hold === false) return;
    // the first frame, and after warm() or precompile() (which built the hidden things' shaders too), are where
    // the waiting starts from: what's there now draws at once
    if (this.holdBase !== true) {
      const all = this.holdBase === 'all'; this.holdBase = true;
      // (not a set of copies with none in it: the frame draws it not at all, so nothing of its was built, and later, with
      // copies in it, it waits for its shader as a new thing does: Long Shadow's birds, 68 ms at the first shot)
      (all ? eachThing : eachShown)(this.scene, o => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && o.material && (all || !o.isInstancedMesh || o.count > 0 || !o.instanceMatrix?.count)) seen.add(shaderKey(o)); });
      return;
    }
    eachShown(this.scene, o => {
      if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.material || !(o.layers.mask & 1)) return;
      // Match the initial scan above. Empty instance pools draw nothing.
      // A pool entering the scene later still gets its normal shader check.
      if (o.isInstancedMesh && o.count === 0 && o.instanceMatrix?.count) return;
      const k = shaderKey(o);
      if (seen.has(k)) return;
      if (o.userData.noHold) return;
      let j = jobs.get(k);
      if (!j) {
        jobs.set(k, j = { t0: now, done: false });
        const fin = () => { j.done = true; };
        // built for the picture the scene is drawn into, with the thing on the camera's layer when its
        // build starts (on WebGPU it waits its turn, compileGPU, and by then the thing is held back)
        const forPicture = go => {
          const rt0 = r.getRenderTarget(), m0 = r.getMRT?.(), lm = o.layers.mask;
          try { o.layers.mask = lm | 1; r.setRenderTarget(rt); r.setMRT?.(mrt); return go(); } finally { o.layers.mask = lm; r.setRenderTarget(rt0); r.setMRT?.(m0 ?? null); }
        };
        // (WebGPU: the picture is the scene pass's own layout, set when the build's turn comes: compileGPU)
        const onLayer = go => inReach(o, go);
        try { (r.isWebGPURenderer ? compileGPU(r, o, this.cam, this.scene, onLayer, this) : Promise.resolve(forPicture(() => r.compileAsync(o, this.cam, this.scene)))).then(fin, fin); } catch (_) { fin(); }
      }
      if (!j.done) { if (o.isDetailMesh || o.isCutMesh) j.keep = true; held.set(o, j); o.layers.mask = (o.layers.mask & ~1) | (1 << HOLD_LAYER); }
    });
    HD.info.held = held.size;
  }
  /**
   * The rest of the scene's shaders, built in the background (WebGPU): everything in the scene the frames so
   * far have not drawn (hidden things, what is behind the camera) is built for the picture the scene is drawn
   * into, one kind of thing at a time, a few milliseconds a frame, so that turning round, or a thing switched
   * on mid-round, does not stop a frame while its shader builds. Listed on the view's first frame, after
   * warm() or precompile(), and when the picture's layout changes (another quality tier, the upscaler coming
   * on: three keeps shaders by it). all: the whole list now, however long it takes (precompile); gives a
   * promise then. v.shadersLeft: how many things are still to look at.
   */
  buildAhead(r, ch, all = false) {
    const A = this.shAhead ||= { key: null, r: null, list: [], done: new Set(), busy: false, spent: 0, all: null, n: 0 };
    A.spent = 0;
    if (A.key !== ch.key || A.r !== r || this.aheadAgain) {
      A.key = ch.key; A.r = r; this.aheadAgain = false; A.done.clear(); A.list.length = 0;
      // the nearest first, and before all what the camera carries (a first-person rifle shown once play starts): the
      // list can take a minute to get through on a slow phone, well past the loading screen (Long Shadow's mission 2 on
      // the build machine, 2026-11-13), and in the scene's order its rifle came up in play before its turn and made
      // its shaders in that frame, 124 ms. (By where each was last drawn: worked out again, a deep scene's matrices
      // took longer than the list.)
      const cm = this.cam.matrixWorld.elements, cx = cm[12], cy = cm[13], cz = cm[14], far = new Map();
      this.scene.traverse(o => {
        if (!aheadFits(o)) return;
        let d = -1; for (let p = o.parent; p; p = p.parent) if (p === this.cam) { d = -2; break; }
        if (d === -1) { const e = o.matrixWorld.elements, x = e[12] - cx, y = e[13] - cy, z = e[14] - cz; d = x * x + y * y + z * z; }
        far.set(o, d); A.list.push(o);
      });
      A.list.reverse(); A.list.sort((a, b) => far.get(b) - far.get(a));   // (taken from the end: the nearest first, and a tie in the scene's order)
    }
    if (all && !A.all) { let ok; A.all = new Promise(res => { ok = res; }); A.all.ok = ok; }
    const fin = () => { A.busy = false; if ((this.shAhead !== A || !A.list.length) && A.all) { const p = A.all; A.all = null; p.ok(); } };
    const seen = this.shSeen ||= new Set(), key = A.key;
    const step = () => {
      for (;;) {
        if (this.shAhead !== A || A.key !== key || A.r !== r || !A.list.length || (!A.all && A.spent > AHEAD_MS)) return fin();   // (the rest next frame)
        const o = A.list.pop();
        if (!aheadFits(o) || !inScene(o, this.scene)) continue;
        const k = shaderKey(o);
        if (A.done.has(k)) continue;
        A.done.add(k); A.n++;
        const timed = go => { const t = performance.now(); try { return inReach(o, go); } finally { A.spent += performance.now() - t; } };
        const next = result => { if (this.shAhead === A && result !== CANCELLED) seen.add(shaderKey(o)); step(); };
        compileGPU(r, o, this.cam, this.scene, timed, this).then(next, step);
        return;
      }
    };
    if (!A.busy) { A.busy = true; step(); }
    return A.all || Promise.resolve();
  }
  /**
   * The view now draws with another renderer than last frame: WebGL after WebGPU or back, or a new WebGPU device made
   * after the last one was lost (gpu.js lostGPU). What it noted about built shaders was about the old one: the things
   * held back for theirs are let go, and the scene is looked at afresh, as on a view's first frame.
   */
  newRenderer() {
    // These passes, including GI history and readback buffers, belong to
    // this view and renderer. A preview can own a second, independent chain.
    this._gpuChain?.dispose(); this._gpuBakeChain?.dispose();
    this._gpuChain = this._gpuBakeChain = null;
    this._rendererEpoch = (this._rendererEpoch || 0) + 1;
    if (this._tb) this.bounceGrid(null, null);
    if (this._tracer || this._lc) this.releaseTracer();
    this._traceFailedOn = null;
    if (this.held) { for (const o of this.held.keys()) o.layers.mask = (o.layers.mask | 1) & ~(1 << HOLD_LAYER); this.held.clear(); }
    this.shJobs?.clear(); this._fadeFrames = 0; this.shSeen?.clear(); this.shAhead = null; this.shPre = null; this.envKeys = null;
    this.holdBase = false; this.warmed = false; this.warmShadow = null; this.aheadAgain = true; this._nwSeen = false;
  }
  /**
   * The shadow maps' shaders, ahead (WebGPU). A thing's shadow is drawn with a shader of its own (three's shadow
   * material with the thing's skinning, bones, position and cut-out nodes), made in the frame the thing is first drawn
   * into a map, and buildAhead builds the scene pass's alone. So a man's nearer level of detail, a thing switched
   * on, or a kind of thing first coming into the sun's view made its shadow shader in the middle of play: 2 to 24 ms
   * each on the build machine, 107 ms for the frame Long Shadow's bullet camera first came up close to the men
   * (2026-11-13). Here each thing that casts a shadow, of a kind not drawn this way yet, is drawn once through each
   * shadow light's own node into a 4 x 4 stand-in of its map (hd3d-gpu.js shadowOps pre), on a layer of its own and
   * with it and its parents shown for the draw, which makes its shader and pipeline as the real draw will want them.
   * all: everything waiting at once (the view's first frame, and a round getting ready under the loading screen);
   * else a few kinds a frame, of what came into the scene since (taken from the scene's list each time it changes).
   */
  shadowAhead(r, G, all) {
    const S = this.shPre ||= { seen: new Set(), looked: new WeakSet(), list: null, todo: [], sig: '' }, ops = G.shOps ||= G.fx.shadowOps(r);
    const lights = [];
    for (const l of this.shL) { const sh = l.shadow, node = sh.shadowNode; if (!l.isPointLight && sh.map && node?.gsSplit && node.shadowMap === sh.map) lights.push(l); }
    if (!lights.length) return;
    const sig = lights.map(l => l.id).join(','); if (sig !== S.sig) { S.sig = sig; S.seen.clear(); S.looked = new WeakSet(); S.list = null; }   // (another light: everything again)
    // (what has been looked at is not listed again when the scene changes: a scene that changes every frame would otherwise only ever get to its first few hundred things)
    const T = thingsOf(this.scene);
    if (T !== S.list) { S.list = T; S.todo.length = 0; for (let i = T.length - 1; i >= 0; i--) { const o = T[i]; if (o.castShadow && !S.looked.has(o) && casterFits(o)) S.todo.push(o); } }
    const pick = [];
    for (let looked = 0; S.todo.length && (all || (looked < PRE_LOOK && pick.length < PRE_N)); looked++) {
      const o = S.todo.pop();
      if (!o.castShadow || !casterFits(o) || !inScene(o, this.scene)) continue;
      S.looked.add(o);
      const k = shaderKey(o) + '|' + (o.skeleton ? o.skeleton.bones.length : '');   // (three keys a skinned thing's shaders by its bones too)
      if (S.seen.has(k)) continue;
      S.seen.add(k); pick.push(o);
    }
    if (!pick.length) return;
    const was = [], shown = [];
    for (const o of pick) {
      was.push(o.layers.mask, o.visible, o.frustumCulled);
      o.layers.mask |= PRE_BIT; o.visible = true; o.frustumCulled = false;
      for (let p = o.parent; p && p !== this.scene; p = p.parent) if (!p.visible) { p.visible = true; shown.push(p); }
    }
    this._shOps = ops; ops.scene = this.scene; ops.camera = this.cam;
    // (once the round is under way, the shaders the stand-in draw asks for are written in the background, as the scene pass's
    // are (nowait.js), not in the frame: drawn as three does, each was 2 to 31 ms on the build machine in the AR games where
    // things come in mid-round, Floor Golf's worst 31. Under the loading screen (all), at once, as before)
    const nw = !all && (HD.noWait ?? HD.hold !== false) && r.gsNoWait;
    if (nw) nw.begin(true, this);
    try { for (const l of lights) ops.pre(l, PRE_BIT); }
    finally {
      if (nw) nw.end(true);
      for (let i = 0; i < pick.length; i++) { const o = pick[i]; o.layers.mask = was[i * 3]; o.visible = was[i * 3 + 1]; o.frustumCulled = was[i * 3 + 2]; }
      for (const p of shown) p.visible = false;
      HD.info.shAhead = (HD.info.shAhead || 0) + pick.length;
    }
  }
  /**
   * three keys every lit shader by the scene's lights (how many of each kind, which cast shadows), its sky light and its
   * fog as well as by the thing, and the kit's own key for a shader (shaderKey) has none of that. So when a game sets up
   * other lights or another sky (Long Shadow's next mission, under the loading screen), what was built ahead for the
   * hidden things before was taken as built, and each was made again in the frame it first showed: the rifle in your
   * hands, built while the card sat in the feed, 124 ms in the first frame of mission 2's play. A setting of those not
   * met before has them built again: buildAhead lists the scene again, and a thing hidden or out of view (whose kind
   * nothing in view shares: what is in view was drawn, and so made, for them in this frame) is no longer taken as built,
   * so if it shows before its turn it waits for its shader as a new thing does (holdNew). (Back to a setting met before: its shaders
   * are still kept.)
   */
  envCheck(r) {
    let k; try { k = r._nodes.getCacheKey(this.scene, r.lighting.getNode(this.scene)); } catch (e) { return; }
    const E = this.envKeys ||= new Set();
    if (E.has(k)) return;
    E.add(k);
    if (E.size < 2) return;
    this.aheadAgain = true;
    const seen = this.shSeen; if (!seen?.size) return;
    // (shown and in the camera's view: a thing shown but out of view was not drawn, so not made for the new setting either)
    const draws = o => (o.isMesh || o.isPoints || o.isLine || o.isSprite) && o.material, shown = new Set(), keys = new Set(), cam = this.cam;
    VIEW_FR.setFromProjectionMatrix(VIEW_M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), cam.coordinateSystem, cam.reversedDepth);
    const inView = o => { try { return !o.frustumCulled || VIEW_FR.intersectsObject(o); } catch (_) { return true; } };
    eachShown(this.scene, o => { if (draws(o) && (o.layers.mask & 1) && inView(o)) { shown.add(o); keys.add(shaderKey(o)); } });
    eachThing(this.scene, o => { if (draws(o) && !shown.has(o)) { const sk = shaderKey(o); if (!keys.has(sk)) seen.delete(sk); } });
  }
  /** Things whose shaders are still being built or still to look at (held back, close-up, and the rest of the scene). */
  get shadersLeft() { return (this.held?.size || 0) + (this.shJobs?.size || 0) + (this.shAhead ? this.shAhead.list.length + (this.shAhead.busy ? 1 : 0) : 0); }
  // Occlusion culling for this frame (occlude.js): works out what is hidden behind other things, from the last
  // frame's own depth (depth: this frame may use it) or the boxes the game listed. Nothing is hidden yet:
  // hideNow() does that round the main draw alone, so that everything else that looks at the scene (shadows,
  // raycasts, bakes, contact shadows) finds it whole. Gives the job for this frame's depth picture, or null.
  occludeStep(depth, pw, ph) {
    const I = HD.info, cam = this.cam;
    const job = occludeFrame(this, cam, { world: false, on: HD.occlude !== false, depth: depth && HD.occludeDepth !== false && this.autoOcclude !== false && !!cam.isPerspectiveCamera, other: lastView !== this, W: pw, H: ph, tris: this.drew?.[0] || 0, calls: this.drew?.[1] || 0, sleep: HD.occludeSleep, texels: HD.occludeTexels });
    const A = this.occAuto; I.occluded = A.hidden; I.occTris = A.tris; I.occAwake = A.awake; I.occMs = A.ms; I.occPays = A.pays;
    return job;
  }
  showHidden() { showAll(this); }
  /**
   * Gives back everything this view keeps off the camera's layer: pieces merged by static batching, ones
   * waiting for their shaders, and ones hidden behind occluders. For kit code that moves objects into
   * another view's scene (a board game's table going from its 3D room into AR): this view stops
   * drawing, so it would never put them back itself and they would stay unseen in the other view.
   */
  release() {
    if (this.batches?.list.length) unbatchAll(this);
    stillOff(this.scene);
    detailDropAll(this);
    if (this.held?.size) { for (const o of this.held.keys()) o.layers.mask = (o.layers.mask | 1) & ~(1 << HOLD_LAYER); this.held.clear(); }
    occludeDrop(this);
    if (this.flashes) this.flashes.length = 0;   // (their lights go out next frame)
    return this;
  }
  // live bounce light from traced rays (v.liveBounce = 'traced', WebGPU; hd3d-gpu-bounce.js): the grid of probes in the
  // scene and where it stands this frame (spec null: none). A grid over spec.box stays put; otherwise it follows the
  // camera in whole steps of its probes, two at a time, and says how far it moved (the probes keep what they found)
  /**
   * The level's distance field (v.distanceField, field.js): a maker of the level's shapes hands them over (gs.city does), or
   * takes them back with on false. A source has fieldBoxes() ({ boxes: Float32Array of field.js BOX numbers each, count }),
   * fieldRev (a number that changes when its shapes do), and may have fieldGround(x, z) (the ground's height there, or null
   * where it isn't its own) and fieldGroundColour (a Color).
   */
  fieldShapes(src, on = true) { const s = this._fieldSrc ||= new Set(); if (on) s.add(src); else s.delete(src); this._fieldKey = null; return this; }
  // what lights the field's bounce rays: the scene's lights, looked for again every half second
  fieldLights() { const c = this._fl ||= { n: 0, list: [] }; if (c.n++ % 30 === 0) { c.list.length = 0; this.scene.traverseVisible(o => { if (o.isLight) c.list.push(o); }); } return c.list; }
  // The field this frame (WebGPU, high and ultra, on a computer: a PC, a Mac, a handheld; HD.distanceField true anywhere, false
  // never): its windows follow the camera and the slabs due are worked out on the chip (field-gpu.js FieldGpu). Sets _fieldWant
  // (the field is wanted: the bounce grid stands in) and _fieldOn (some of it can be read this frame).
  fieldFrame(G, r, T, skip) {
    let spec = this.distanceField; if (spec === true) spec = this.distanceField = {};
    const want = !!spec && !!G.fx.FieldGpu && !!this._fieldSrc?.size && T.ao > 0 && !this.clearBg && HD.distanceField !== false && (computer() || HD.distanceField === true);
    this._fieldWant = want;
    if (!want) { if (this._field) { this._field.dispose(); this._field = null; this._fieldKey = null; } this._fieldOn = false; G.fx.fieldOff?.(); HD.info.field = null; return; }
    let F = this._field; if (F?.r !== r) { F?.dispose(); F = this._field = new G.fx.FieldGpu(r); this._fieldKey = null; }
    // the shapes again when a maker's changed
    let key = ''; for (const src of this._fieldSrc) key += (src.fieldRev ?? 0) + ',';
    if (key !== this._fieldKey) {
      this._fieldKey = key; const parts = []; let n = 0, colour = null;
      for (const src of this._fieldSrc) { const b = src.fieldBoxes?.(); if (b?.count) { parts.push(b); n += b.count; } colour ||= src.fieldGroundColour || null; }
      const all = new Float32Array(Math.max(1, n) * FIELD_BOX); let at = 0; for (const b of parts) { all.set(b.boxes.subarray(0, b.count * FIELD_BOX), at); at += b.count * FIELD_BOX; }
      const srcs = [...this._fieldSrc], ground = (x, z) => { for (const s of srcs) { const g = s.fieldGround?.(x, z); if (g != null) return g; } return 0; };
      F.shapes(all, n, ground, colour);
    }
    // (a card's picture or a frame drawn off the screen moves nothing: the windows stay where the game's own frames put them)
    if (!skip) { const p = this.cam.getWorldPosition(GV).add(ORIGIN); this._fieldOn = F.frame(p.x, p.y, p.z); } else this._fieldOn = F.frame(NaN, NaN, NaN);
    HD.info.field = F.info;
  }
  bounceGrid(G, spec) {
    // (while the traced grid runs it stands in for v.bounce()'s baked one, which is hidden: both are bounce light, and every lit
    // material reads a picture for each grid in the scene; with both, a wooden table's and the grapes' materials went past the
    // chip's 16 pictures and failed to build, and the frame came out black)
    if (this.gi) for (const g of Object.values(this.gi.grids)) g.visible = !spec;
    let b = this._tb;
    if (!spec) { if (b) { b.grid.removeFromParent(); b.grid.dispose(); b.run?.dispose(); this._tb = null; } if (HD.info.bounce) HD.info.bounce = null; return; }
    const follow = !spec.box;
    const bounds = follow ? null : boxOf(spec.box);
    let sp, res, min = null;
    if (follow) {
      sp = Math.max(.25, Number.isFinite(spec.spacing) ? spec.spacing : 2);
      res = [12, 6, 12].map((n, i) => Number.isFinite(spec.res?.[i]) ? Math.max(2, Math.min(32, Math.round(spec.res[i]))) : n);
    } else {
      const d = bounds.getSize(GV); sp = Math.max(.25, Number.isFinite(spec.spacing) ? spec.spacing : 1.5);
      const count = k => Math.max(2, Math.round(k / sp)); while (count(d.x) * count(d.y) * count(d.z) > 2048) sp *= 1.15;
      res = [count(d.x), count(d.y), count(d.z)]; min = bounds.min;
    }
    const key = res.join('x') + (follow ? '@' + sp : '|' + min.toArray().join(',') + '|' + bounds.max.toArray().join(','));
    if (b && b.key !== key) { this.bounceGrid(G, null); b = null; }
    if (!b) {
      const dims = follow ? new Vector3(res[0] * sp, res[1] * sp, res[2] * sp) : bounds.getSize(new Vector3());
      const grid = G.fx.bounceGrid(dims.x, dims.y, dims.z, ...res); grid.matrixAutoUpdate = false; this.scene.add(grid);
      grid.priority = 1;   // (three picks one grid a pixel, the highest: this live one over a baked one, v.bounce(), which lights where this doesn't run)
      b = this._tb = { grid, key, follow, res, dims, sp: new Vector3(dims.x / res[0], dims.y / res[1], dims.z / res[2]), minW: min || new Vector3(), cell: null, shift: new Vector3(), run: null };
    }
    b.shift.set(0, 0, 0);
    if (follow) {
      // the probe step a quarter of the grid ahead of the camera (what it looks at matters most), in the world's own numbers;
      // the grid moves when that is two steps off its middle
      this.cam.getWorldDirection(GP); GP.y = 0; if (GP.lengthSq() > 1e-6) GP.normalize();
      const c = this.cam.getWorldPosition(GW).add(ORIGIN), cx = Math.floor(c.x / sp + GP.x * res[0] / 4), cy = Math.floor(c.y / sp), cz = Math.floor(c.z / sp + GP.z * res[2] / 4);
      if (!b.cell) b.cell = new Vector3(cx, cy, cz);
      else if (Math.abs(cx - b.cell.x) >= 2 || Math.abs(cy - b.cell.y) >= 2 || Math.abs(cz - b.cell.z) >= 2) { b.shift.set(cx - b.cell.x, cy - b.cell.y, cz - b.cell.z); b.cell.set(cx, cy, cz); }
      b.minW.set((b.cell.x - (res[0] >> 1)) * sp, (b.cell.y - (res[1] >> 1)) * sp, (b.cell.z - (res[2] >> 1)) * sp);
    }
    // (the grid's box where the drawing has it: originOff puts it back in the world's own numbers)
    const bb = b.grid.boundingBox; bb.min.copy(b.minW).sub(ORIGIN); bb.max.copy(bb.min).add(b.dims);
    b.grid.intensity = spec.strength ?? 1;
  }
  // The far world as a picture (v.farWorld = true or { from, every, res, slack }; WebGPU: hd3d-gpu-far.js says how): whether it
  // stands in for the far things in this frame's scene pass. skip: a card's picture or a frame drawn off the screen (all live).
  farStep(G, r, ph, skip, shc, cut = false) {
    const fw = this.farWorld, spec = fw && (typeof fw === 'object' ? fw : {});
    if (!spec || this.clearBg || !G.fx.FarWorld) {
      if (this._far) { this._far.dispose(); this._far = null; } this._farSpec = null; HD.info.far = null; return false;
    }
    if (skip || HD.farWorld === false) { this._farSpec = null; return false; }   // (HD.farWorld false: everything live, the pictures kept)
    const from = Math.max(20, spec.from ?? 150);
    this._farSpec = { from, slack: spec.slack ?? Math.max(1, from * .02), max: Math.max(256, HD.farRes || spec.res || 1024), every: spec.every ?? 6, h: ph, shadowCams: shc, cut };
    let F = this._far; if (F?.r !== r) { F?.dispose(); F = this._far = new G.fx.FarWorld(r, { shBits: SH_BITS, prep: m => G.fx.noAO(m) }); }
    if (F.box.parent !== this.scene) this.scene.add(F.box);
    const on = F.step(this.scene, this.cam, this._farSpec); HD.info.far = F.info;
    F.draw(this.scene, this.cam, this._farSpec);   // (a picture that is due, for the frames after this one)
    if (on) F.hide(this.cam, shc);
    return on;
  }
  // the light cache for the whole world (HD.lightCache; hd3d-gpu-cache.js): on computers wherever rays are traced, the
  // tracer's own (the reflections and the bounce grid read it through the tracer); dropped when it stops or fails
  releaseTracer() {
    this._tracer?.dispose(); this._tracer = null;
    this._lc?.dispose(); this._lc = null;
    this._traceRefl = this._gc = null;
    if (lastView === this) HD.info.lightCache = null;
  }
  cacheRun(TK, r, allow = true) {
    const tr = this._tracer, want = allow && (HD.lightCache === true || (HD.lightCache !== false && computer())) && !this._lcFailed && !!TK.LightCache && TK.cacheFits(r);
    let c = this._lc;
    if (c && (!want || c.r !== r || c.K !== Math.max(256, Math.round(HD.lightCacheRays || 8192)) || c.N !== 1 << Math.round(Math.log2(Math.max(1024, HD.lightCacheCells || 1 << 18))))) { c.dispose(); c = this._lc = null; }
    if (want && !c) c = this._lc = new TK.LightCache(r, { rays: HD.lightCacheRays || 8192, cells: HD.lightCacheCells || 1 << 18 });
    const ok = !!c && c.frame(tr, this.cam, this.scene.environment);
    if (c?.failed) { this._lcFailed = true; c.dispose(); c = this._lc = null; }
    // (the reflections' chain and the bounce grid build their shaders again when this changes: they read the table)
    tr.cache = ok || (c && tr.cache === c) ? c : null;
    if (!tr.cache) this._gc = null;
    HD.info.lightCache = c ? { ...c.info, on: ok } : null;
  }
  bounceRun(TK, r, spec, tracer = this._tracer) {
    const b = this._tb; if (!b) return;
    const { rays, batch } = probeBudget(spec, spec.kind === 'traced' && !computer(), b.budget ||= {});
    if (b.run?.r !== r || b.run.gsKind !== spec.kind || b.run.R !== rays || b.run.B !== Math.min(batch, b.run.N)) {
      b.run?.dispose(); b.run = new TK.TracedBounce(r, b.grid, { rays, batch, follow: b.follow }); b.run.gsKind = spec.kind;
    }
    const ok = b.run.frame(tracer, b.minW, b.sp, b.shift, this.scene.environment);
    if (b.run.failed) { this._tbFailed = true; this.bounceGrid(null, null); return; }
    HD.info.bounce = { ...b.run.info, on: ok, follow: b.follow, spacing: +b.sp.x.toFixed(2), kind: spec.kind };
    b.fixed?.advance(HD.info.bounce, tracer.info);
  }
  // Keep a fixed grid in the scene after its final update. Its atlas is a
  // separate texture so the working set can leave on the following draw.
  holdBounce(spec) {
    const b = this._tb;
    if (!b) return false;
    const rounds = fixedRounds(spec);
    if (!rounds && !b.fixed) return false;
    const budget = probeBudget(spec, !computer(), b.budget ||= {});
    if (!b.fixed?.valid(this, rounds, budget)) {
      b.run?.dispose(); b.run = null;
      b.fixed = rounds ? new FixedBounce(this, rounds, budget) : null;
    }
    if (!b.fixed?.done) return false;
    b.run?.dispose(); b.run = null;
    HD.info.bounce = b.fixed.done;
    return true;
  }
  // bounce light and room reflections, baked by the renderer drawing this frame (G: WebGPU) when they need it
  bakeExtras(G, r) {
    const k = G ? 'gpu' : 'gl', gi = this.gi;
    if (!(gi && (gi.dirty[k] || !gi.grids[k]?.parent)) && !this.rooms?.some(rm => rm.dirty[k])) return;   // nothing to bake this frame
    this.showHidden();   // (the bakes look from elsewhere, so everything is drawn)
    // (three's bakes put their cameras where the probes and rooms are in the world's own numbers: drawn with the scene in those too)
    const near = ORIGIN.x || ORIGIN.z; if (near) originOff(this);
    try { this.bakeExtras1(G, r); } finally { if (near) originOn(this); }
  }
  bakeExtras1(G, r) {
    // light, not a picture (no tone mapping), with the sun's shadows in it as the frame will have them
    const tm = r.toneMapping, sh = r.shadowMap.enabled; r.toneMapping = 0; r.shadowMap.enabled = tier().shadow > 0;
    this.scene.updateMatrixWorld();
    this.shadowLights(true, !!G); if (!G) r.shadowMap.needsUpdate = true;
    try { this.bakeExtras2(G, r); } finally { r.toneMapping = tm; r.shadowMap.enabled = sh; if (!G) { this.shadowsDirty(); r.shadowMap.needsUpdate = true; } }
  }
  bakeExtras2(G, r) {
    const gi = this.gi, k = G ? 'gpu' : 'gl';
    if (gi) {
      gi.grids[G ? 'gl' : 'gpu']?.removeFromParent();
      let g = gi.grids[k];
      if (!g) { g = gi.grids[k] = G ? new G.fx.LightProbeGrid(gi.dims.x, gi.dims.y, gi.dims.z, ...gi.res) : new LightProbeGridWebGL(gi.dims.x, gi.dims.y, gi.dims.z, ...gi.res); g.position.copy(gi.centre); }
      if (!g.parent) this.scene.add(g);
      if (gi.dirty[k]) {
        gi.dirty[k] = false; g.updateMatrixWorld(true);
        try { g.bake(r, this.scene, { cubemapSize: gi.size, near: .05, far: gi.far, bounces: gi.bounces }); } catch (e) { console.warn('bounce light did not bake', e); }
      }
    }
    for (const rm of this.rooms || []) {
      if (!rm.dirty[k]) continue;
      rm.dirty[k] = false;
      try {
        if (G) G.fx.bakeRoom(r, this.scene, rm.spec);
        else {
          const cc = rm.cam ||= new CubeCamera(.05, rm.spec.far, rm.rt); cc.position.copy(rm.spec.uniforms.gsRoomAt.value); this.scene.add(cc); cc.updateMatrixWorld(true);
          try { cc.update(r, this.scene); } finally { cc.removeFromParent(); r.setRenderTarget(null); }
          rm.rt.texture.needsPMREMUpdate = true;
        }
      } catch (e) { console.warn('room reflections did not bake', e); }
    }
  }
  clearProbes() { this.probeGen = (this.probeGen || 1) + 1; this.probes = []; if (this.probe) { this.probe.removeFromParent(); this.probe = null; } }
  blendProbes() {
    const L = this.probe; if (!L || !this.probes.length) return;
    const at = this.probeAt?.isVector3 ? this.probeAt : this.probeAt ? GV.set(this.probeAt.x || 0, this.probeAt.y || 0, this.probeAt.z || 0) : this.cam.position;
    const c = L.sh.coefficients; for (const v of c) v.set(0, 0, 0);
    let sum = 0, strength = 0;
    for (const p of this.probes) {
      const d = p.at.distanceTo(at), w = Math.max(0, 1 - d / p.radius) ** 2 + 1e-4 / (1 + d * d);
      sum += w; strength += p.strength * w;
      for (let i = 0; i < 9; i++) c[i].addScaledVector(p.sh.coefficients[i], w);
    }
    if (sum > 0) { for (const v of c) v.multiplyScalar(1 / sum); L.intensity = strength / sum; }
  }
  sunDir(out = new Vector3()) { const a = this._air; return a?.sun ? out.copy(a.sun) : this.sun?.dir ? out.copy(this.sun.dir) : this.sun?.isLight ? out.copy(this.sun.position).sub(this.sun.target.position).normalize() : out.set(.4, .8, .3).normalize(); }
  /**
   * Reflections and sky light from a scene of your own (a sky dome, a painted room): it's rendered
   * once into the view's environment, used instead of the kit's soft studio. gs.sky's Sky does this
   * for you with { env: true }. Set v.env = null to go back to the studio. The view keeps the scene
   * and makes them again if it moves between WebGL and WebGPU; o.wrap(bake) runs round each bake
   * (to change the scene just for its reflections).
   */
  envFrom(scene, o = {}) {
    // kept, so the view can make them again on the other renderer (WebGL / WebGPU) when it moves
    this.envSrc = { scene, o, n: (this.envSrc?.n || 0) + 1, tex: null };
    // A view that has not drawn yet asks which renderer will draw it. (It was taken for WebGL's: a game's envFrom() in
    // make() made the WebGL renderer for a view WebGPU draws, baked there, and was baked again on WebGPU at its first
    // frame.) While a lost device is being made again there is none to ask: the first frame bakes it (envFor).
    if (this._onGpu === undefined) { if (gpuMending()) { this.env = null; return null; } gpuFor(this); }
    const G = this._onGpu && webgpu();
    return G ? this.gpuEnvBake(G) : this.glEnvBake();
  }
  glEnvBake() {
    const r = renderer(), S = this.envSrc; if (!r) return null;
    const { size = 256, blur = .03, far = 5000 } = S.o;
    swapTwins(S.scene, null);
    // one generator kept for the app (making one compiles its shaders), and the same size as the
    // studio's, so swapping between them doesn't rebuild every material's shader
    const bake = () => (pmGen ||= new PMREMGenerator(r)).fromScene(S.scene, blur, .1, far, { size }), rt = S.o.wrap ? S.o.wrap(bake) : bake();
    if (this.envRT && this.envRT !== rt) this.envRT.dispose();
    this.envRT = rt; this.env = S.tex = rt.texture; this._glEnvN = S.n; return rt.texture;
  }
  gpuEnvBake(G) {
    const S = this.envSrc;
    swapTwins(S.scene, G, null, null, this._air);
    const bake = () => G.fx.envFrom(G.r, S.scene, S.o), rt = S.o.wrap ? S.o.wrap(bake) : bake();
    if (this._gpuEnvRT && this._gpuEnvRT !== rt) this._gpuEnvRT.dispose();
    this._gpuEnvRT = rt; this.env = S.tex = rt.texture; this._gpuEnvN = S.n; this._gpuEnvR = G.r; return rt.texture;
  }
  // the reflections for the renderer drawing this frame: the studio, or the view's own (envFrom),
  // made again for this renderer if they were last made on the other one
  envFor(G) {
    const S = this.envSrc;
    if (S && this.env !== S.tex) this.envSrc = null;   // the game set v.env itself (or back to null)
    if (this.envSrc) {
      if (G) { if (this._gpuEnvN !== S.n || this._gpuEnvR !== G.r) this.gpuEnvBake(G); else this.env = S.tex = this._gpuEnvRT.texture; }   // (made again on a new renderer: a lost device's pictures are gone)
      else if (this._glEnvN !== S.n) this.glEnvBake(); else this.env = S.tex = this.envRT.texture;
    }
    return G ? (this.envSrc ? this.env : gpuEnv(G)) : this.env || studioGL();
  }
  // the kit's air goes into every material before it first draws
  patchAir(all = false) { if (!this._air) return; if (all) this.scene.traverse(airOf); else this.scene.traverseVisible(airOf); }
  airUniforms() {
    const a = this._air; AIR.gsAirOn.value = a ? 1 : 0; if (!a) return;
    const U = AIR; this.sunDir(U.gsSun.value);
    U.gsAirC.value.copy(a.colour);
    if (a.sunColour) U.gsAirSun.value.copy(a.sunColour); else U.gsAirSun.value.copy(a.colour).lerp(this.sun?.color || C_WARM, .35).multiplyScalar(1.15);
    U.gsHaze.value = a.haze; U.gsMist.value.set(a.mist, a.mistFall, a.mistY, a.patchy);
    U.gsCloud.value.set(a.clouds, a.clouds > 0 ? a.cloudShade : 0, a.cloudHeight, a.cloudSize);
    const w = a.wind; U.gsDrift.value.set((w.x ?? w[0]) * this.t / a.cloudSize, (w.z ?? w[1]) * this.t / a.cloudSize);
    U.gsWet.value = a.wet; U.gsNoise.value = noiseTex();
    const wx = a.world, cv = wx?.cover?.ready !== undefined && wx.cover.ix === wx.cover.ix ? wx.cover : null;   // (a cover that has been placed)
    U.gsWx.value.set(wx ? wx.wet : 0, wx ? wx.snow : 0, wx ? wx.pools : 0, cv ? cv.cell * 1.3 : 0); U.gsRain.value.set(wx?.rain ?? 0, wx?.runT ?? 0, a.macro ?? 0, 0);
    if (cv) { U.gsCover.value = cv.texture; U.gsCoverAt.value.set(cv.cx, cv.cz, 1 / cv.span, cv.reach); } else U.gsCoverAt.value.w = 0;
    U.gsCasc.value.x = U.gsCasc.value.y = -1;
    const cs = this.cascade;
    if (cs?.near.visible && cs.near.castShadow && cs.near.parent) {
      // three numbers the sun lights in the order it meets them in the scene, shadow casters first
      const dirs = []; eachShown(this.scene, o => { if (o.isDirectionalLight && o.layers.test(this.cam.layers)) dirs.push(o); });
      const key = l => (l.castShadow ? 2 : 0) + (l.map ? 1 : 0);
      dirs.sort((p, q) => key(q) - key(p));
      U.gsCasc.value.x = dirs.indexOf(cs.near); U.gsCasc.value.y = dirs.indexOf(cs.far); U.gsCasc.value.z = cs.fade;
    }
  }
  /**
   * Marks shiny surfaces (a wet floor, a polished wall, a car) for reflections of what is around them.
   * On WebGPU on the best phones they are ray traced (high and ultra): the surface shows what is behind
   * the camera, off the screen's edge and hidden behind other things too. Other phones on WebGPU (high
   * and ultra) and WebGL (ultra) reflect what is on screen; elsewhere the surfaces keep their usual look.
   * Give a thing `userData.moves = true` if it moves from the start (it is then never taken for part of
   * the still level), `userData.noTrace = true` to keep it out of traced reflections.
   */
  reflect(...meshes) {
    for (const m of meshes.flat()) if (m && !this.reflectors.includes(m)) { this.reflectors.push(m); m.userData.gsReflect = true; }
    if (this.reflectors.length && traceWanted()) webgpu()?.fx?.traceKit?.();   // (the ray tracing part, on its way before the first frame)
    return this;
  }
  /**
   * (WebGPU) fn(renderer, scene, camera, nw) is called each frame before the scene's pass, after the camera and its
   * jitter are set: a picture the pass reads (gs.hd Mirror's planar glass) drawn as a render of its own. Returns a remover.
   */
  beforeScene(fn) { const l = this._before ||= []; l.push(fn); return () => { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }; }
  /**
   * Flat ground whose puddles mirror what stands round them (mirror.js): wet, its standing water, soaked band and the water
   * in its joints show the buildings, props and people round it, upside down, bent by ripples and blurred where the water
   * is rough. For phones that don't ray trace their reflections (there the meshes are traced: they are marked as reflect()
   * marks them), from medium up, while something is wet. The meshes are level at one height: their top, or o.y. Call it
   * before their first frame (gs.outdoors.Ground does it for its own ground).
   */
  mirror(...args) {
    const o = args.length && !args[args.length - 1]?.isObject3D && !Array.isArray(args[args.length - 1]) ? args.pop() : {};
    const list = this.mirrors ||= [];
    for (const m of args.flat()) {
      if (!m || list.includes(m)) continue;
      list.push(m); m.updateMatrixWorld(true);
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        if (!mat || mat.userData.gsMirror) continue;
        mat.userData.gsMirror = true; mat.defines = { ...mat.defines, GS_MIRROR: '' }; mat.needsUpdate = true;
      }
      if (this.mirrorY == null) { const b = new Box3().setFromObject(m); this.mirrorY = b.max.y; }
    }
    if (o.y != null) this.mirrorY = o.y;
    if (traceWanted()) this.reflect(args.flat().filter(Boolean));   // (where reflections are ray traced, the puddles are too)
    return this;
  }
  // The puddle mirror's picture for this frame (before the scene's pass and before what is hidden behind things is hidden):
  // whether it is wanted, the camera turned over, the scene drawn into it (mirror.js; WebGPU: hd3d-gpu-mirror.js)
  mirrorStep(G, r, T, pw, ph, skip, nw = null) {
    const ms = this.mirrors, wx = AIR.gsWx.value;
    const traced = HD.info.refl === 'traced' && ms?.some(m => this.reflectors.includes(m));
    const want = !!ms?.length && !skip && HD.mirror !== false && T.name !== 'low' && !this.clearBg && AIR.gsAirOn.value > .5 && (wx.z > 0 || wx.x > .05) && !traced;
    const off = why => { MIRROR.on = 0; AIR.gsMirOn.value.x = 0; HD.info.mirror = why; if (ms) for (const m of ms) if (this.reflectors.includes(m)) m.userData.gsReflect = true; return false; };
    if (!want) { if (!skip) { if (!ms?.length) HD.info.mirror = null; else off(traced ? 'traced' : 'dry or off'); } return false; }
    const mc = this._mirCam ||= mirrorCam();
    this.cam.updateMatrixWorld();
    if (!mirrorCamera(this.cam, this.mirrorY ?? 0, mc, depthOf(this.cam, !!G))) return off('under');
    const k = T.name === 'medium' ? .35 : .5, w = Math.max(32, Math.round(pw * k)), h = Math.max(32, Math.round(ph * k));
    const every = T.name === 'medium' ? 2 : 1, due = !this._mirOk || (this._mirN = (this._mirN || 0) + 1) % every === 0;
    for (const m of ms) if (this.reflectors.includes(m)) m.userData.gsReflect = false;   // (not the screen's reflections as well)
    if (!due) { MIRROR.on = AIR.gsMirOn.value.x = 1; return true; }
    const hid = this._mirHid ||= [];
    for (const m of ms) if (m.visible) { m.visible = false; hid.push(m); }
    let ok = false;
    try {
      if (G) {
        let M = this._mirGpu; if (M?.r !== r) { M?.dispose(); M = this._mirGpu = new G.fx.Mirror(r); }
        M.size(w, h); ok = M.draw(this.scene, mc, nw);   // (nw: a thing whose shader isn't built yet sits the mirror out a frame or two, as in the scene's pass: nowait.js)
        HD.info.mirror = { w, h, every, why: M.info.why };
      } else {
        let rt = this._mirRT;
        if (!rt || rt.width !== w || rt.height !== h) { rt?.dispose(); rt = this._mirRT = new WebGLRenderTarget(w, h, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, depthBuffer: true }); }
        const was = r.getRenderTarget(), cc = r.getClearColor(MIR_CC), ca = r.getClearAlpha();
        try { r.setRenderTarget(rt); r.setClearColor(0x000000, 0); r.clear(); r.render(this.scene, mc); }
        finally { r.setClearColor(cc, ca); r.setRenderTarget(was); }
        AIR.gsMirror.value = rt.texture; MIRROR.lod = Math.max(0, Math.floor(Math.log2(Math.min(w, h))) - 2); ok = true;
        HD.info.mirror = { w, h, every, why: '' };
      }
    } finally { for (const m of hid) m.visible = true; hid.length = 0; }
    if (!ok) return off('building');
    this._mirOk = true;
    MIRROR.vp.multiplyMatrices(mc.projectionMatrix, mc.matrixWorldInverse); MIRROR.on = 1; AIR.gsMirOn.value.set(1, MIRROR.lod, 0, 0);
    return true;
  }
  /**
   * Soft contact shadows on a floor: the dark, blurry patch right under things that makes them sit
   * on the ground. y: the floor height; size: metres across; follow it with cs.at(x, z). Medium tier
   * and up.
   */
  contact(o = {}) { const cs = new ContactShadows(o); this.scene.add(cs.group); this.contacts.push(cs); return cs; }
  /**
   * A pool of real lights placed each frame at the nearest of many lamp spots (the far ones only glow). Call
   * v.lampLights(maxDistance) once, then v.placeLamps(spots, x, y, z) per frame with spots = [{ x, y, z, col, i,
   * flick }] and, for any of them: reach (metres it lights, else maxDistance), dir ([x, y, z]: a spot light shining
   * that way), angle (its half width, radians), soft (0..1, its edge), shadow (true: it casts shadows, the nearest by
   * quality), shape (a light shape it shines through: 'headlamp', 'window', 'blinds', 'cage', 'leaves', 'grille',
   * 'stained', 'bars'), near (metres from the lamp its shadow starts: past a car's own nose for its headlights; .1),
   * tube ([x, y, z]: a neon tube from x, y, z to there) or rect ({ w, h, normal }: a glowing sign). lamps.js says how;
   * neon() and sign() make tubes and signs with their spots.
   */
  lampLights(dist = 7) {
    this.lampDist = dist;
    const P = this.lampPool ||= new LampPool(this, dist); P.dist = dist; P.only = 0;
    for (let i = 0; i < 4; i++) { const l = new PointLight('#ffd8a0', 0, dist, 1.6); this.scene.add(l); this.lamps.push(l); P.adopt(l); }
    return this;
  }
  /**
   * How far out (metres) to list lamp spots for placeLamps: while every lamp lights the scene (a PC or handheld's
   * traced view, HD.manyLamps) as far as its grid reaches round the camera, else 0 (the pool's own reach is enough).
   */
  get lampsFar() { return this._lampsAll ? LAMPS_FAR : 0; }
  placeLamps(spots, x, y, z, t = 0) {
    // (kept, so the frame's flashes can be placed with them when the game doesn't place its lamps every frame)
    this.gameLamps = spots; (this.gameLampsAt ||= [0, 0, 0, 0]).splice(0, 4, x, y, z, t); this.lampsPlaced = true;
    this.putLamps(this.flashSpots?.length ? spots.concat(this.flashSpots) : spots, x, y, z, t);
  }
  putLamps(spots, x, y, z, t) {
    // on WebGPU, clustered lighting (hd3d-gpu.js manyLights) lights 8 times as many of the nearest lamps
    // for about the same cost; the pool grows as needed (WebGL keeps its few, and a few spot lights with shadows)
    const G = gpuFor(this), many = HD.manyLights !== false && !!G?.r.gsClustered;
    const P = this.lampPool ||= new LampPool(this, this.lampDist ?? 7);
    // A light switching on or off changes how many lights every material is built for on WebGL, so three.js
    // rebuilds all their shaders: a stutter each time a lamp came into or left range. So there the pooled
    // lights stay switched on (the tier sets how many) and a spare one just goes dark.
    P.place(spots, x, y, z, t, tier(), HD.tier, many, !!G);
  }
  /**
   * A short-lived light: a muzzle flash, an explosion, sparks, lightning. v.flash(x, y, z, o) or v.flash(point, o), o:
   * { col ('#ffb060'), i (strength, 30), reach (metres, 8), life (seconds it fades out over, .2), decay (1.6) }; or
   * keep: true for one that stays until stop() (a fire, a flare), with flicker 0..1 for a flame's waver. It goes in with
   * the lamps (v.placeLamps' pool), before the lamps round it: on WebGPU among the clustered lights, so many at once are
   * cheap; on WebGL it takes one of the pool's few lights, or the one light of its own that v.wantFlashes() makes.
   * gs.fx3d's fire, explosions and sparks, GPUParticles bursts with flash and gs.gas explosions make theirs by
   * themselves. Returns { at(x, y, z) (or at(point)), stop(), on }.
   */
  /**
   * A hit taken: the screen's edges pulse red, the colours split and drain for a moment, more for a bigger hit (damage
   * as the game counts it: 10 a light one, 40 a heavy one). v.health (0..1, 1) below a half drains the colour and
   * closes the edges in with a heartbeat that quickens as it falls; v.aiming (0..1) softens the edges round the middle
   * (a gs.camera GunRig sets it as it aims).
   */
  hit(damage = 10) { this.pain = Math.min(1, this.pain + .3 + Math.max(0, damage) / 50); return this; }
  // the screen's reactions this frame (eased on the wall clock, so they run at the same speed at any frame rate)
  reactions(now, frozen = false) {
    const R = this._react, dt = R.at ? Math.min(.1, Math.max(0, (now - R.at) / 1000)) : 0; R.at = now;
    const out = R.out ||= { pain: 0, low: 0, beat: 0, aim: 0 };
    if (frozen) { out.pain = out.low = out.beat = out.aim = 0; return out; }
    this.pain = Math.max(0, this.pain - dt * 2.2);
    const h = Math.max(0, Math.min(1, this.health ?? 1)), to = 1 - Math.min(1, Math.max(0, (h - .15) / .35)), lowTo = to * to * (3 - 2 * to);
    R.low += (lowTo - R.low) * (1 - Math.exp(-dt * 3));
    R.ph = (R.ph + dt * (68 + 62 * R.low) / 60) % 1;   // (a heartbeat, quicker the lower it gets: two beats close together)
    const f = R.ph; R.beat = R.low > .001 ? Math.exp(-f * 16) + .65 * (f > .2 ? Math.exp(-(f - .2) * 16) : 0) : 0;
    out.pain = this.pain; out.low = R.low < .001 ? 0 : R.low; out.beat = R.beat; out.aim = Math.max(0, Math.min(1, +this.aiming || 0)); return out;
  }
  flash(x, y, z, o = {}) {
    if (typeof x === 'object' && x) { o = y || {}; z = x.z; y = x.y; x = x.x; }
    const f = { s: { x, y, z, col: o.col || o.colour || '#ffb060', i: 0, reach: o.reach ?? 8, decay: o.decay ?? 1.6, rank: .05 }, i0: o.i ?? 30, life: Math.max(.016, o.life ?? .2), age: 0, keep: !!o.keep, flicker: o.flicker ?? 0, seed: Math.random() * 100, on: true };
    f.at = (a, b, c) => { if (typeof a === 'object' && a) { c = a.z; b = a.y; a = a.x; } f.s.x = a; f.s.y = b; f.s.z = c; return f; };
    f.stop = () => { f.on = false; return f; };
    this.wantFlashes(); (this.flashes ||= []).push(f);
    return f;
  }
  /**
   * Light on people, as a film lights its actors at night: a soft warm key from the camera's side and above, and a cool rim
   * from behind, following each of `who` (a person, a thing, or a list of them) so they read against a dark street. Two
   * flashes that stay (v.flash keep), first among the lamps, moved each frame to where the camera sees them from; the ground
   * round their feet takes a little of it, as under a film light. o: { key (strength, 5), rim (7), reach (metres, 3.5), height
   * (of the head, 1.6), col ('#ffe4cc'), rimCol ('#a8c0ff'), amount (0..1, scales both: fade it in for a fight or a cutscene) }.
   * Returns { who, amount, stop() }. Each is two of the lamps' lights: on WebGPU among hundreds, on WebGL two of a few.
   */
  keyLight(who, o = {}) {
    const k = { who: [].concat(who).filter(Boolean), amount: o.amount ?? 1, o: { key: 5, rim: 7, reach: 3.5, height: 1.6, col: '#ffe4cc', rimCol: '#a8c0ff', ...o }, lights: [], on: true };
    for (const w of k.who) {
      const key = this.flash(0, -1e4, 0, { keep: true, col: k.o.col, i: 0, reach: k.o.reach, decay: 2 }), rim = this.flash(0, -1e4, 0, { keep: true, col: k.o.rimCol, i: 0, reach: k.o.reach * .85, decay: 2 });
      k.lights.push({ w, key, rim });
    }
    k.stop = () => { k.on = false; for (const l of k.lights) { l.key.stop(); l.rim.stop(); } this.keyLit = this.keyLit.filter(x => x !== k); return k; };
    (this.keyLit ||= []).push(k);
    return k;
  }
  // (each frame, before the flashes are placed: the key lights moved to where the camera sees their people from)
  keyFrame() {
    // The lamp pool takes game positions. A camera or actor in this scene has already moved
    // with its drawing centre. Plain points and detached actors are still in game coordinates.
    const c = lampCamera(this, FLASH_P), cx = c.x, cz = c.z;
    for (const k of this.keyLit) for (const L of k.lights) {
      const w = L.w; w.updateWorldMatrix?.(true, false);
      const e = w.matrixWorld?.elements, shifted = (ORIGIN.x || ORIGIN.z) && inScene(w, this.scene);
      const x = e ? e[12] + (shifted ? ORIGIN.x : 0) : w.x ?? 0, y = e ? e[13] : w.y ?? 0, z = e ? e[14] + (shifted ? ORIGIN.z : 0) : w.z ?? 0;
      let dx = cx - x, dz = cz - z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
      const h = y + k.o.height, sx = -dz, sz = dx, a = Math.max(0, k.amount);
      // the key: towards the camera, a little to one side and above the head; the rim: behind them, on the other side
      L.key.at(x + dx * 1.3 + sx * .9, h + .7, z + dz * 1.3 + sz * .9); L.key.i0 = k.o.key * a;
      L.rim.at(x - dx * 1.1 - sx * .6, h + .4, z - dz * 1.1 - sz * .6); L.rim.i0 = k.o.rim * a;
    }
  }
  /**
   * Ready for flashes before any is wanted (kits that make them call it when they are made, in make() or reset()): on WebGL a
   * game with no lamps then has one light of its own for them from the start (a light added later would rebuild every shader).
   */
  wantFlashes() {
    if (this.lampPool) return this;
    const P = this.lampPool = new LampPool(this, this.lampDist ?? 7); P.only = 1;
    const l = new PointLight('#ffb060', 0, 8, 1.6); this.scene.add(l); this.lamps.push(l); P.adopt(l);
    return this;
  }
  /** What lamps and flashes lit last frame, for effects lit on the CPU (lamps.js lampLightAt), or null (__hd.effectLights = false). */
  get effectLit() { return HD.effectLights === false ? null : this.lampPool?.lit || null; }
  /** The light the lamps and flashes lit last frame shine on a point: [r, g, b] (for things a game lights itself, like sprites). */
  lightAt(x, y, z, out = [0, 0, 0]) { return lampLightAt(this.lampPool?.lit, x, y, z, out); }
  // The frame's flashes, faded by their age; placed with the game's lamps (or, when it placed none since the last frame,
  // with the ones it placed last, from where it placed them), and once more when the last has gone, to put its light out.
  flashFrame(now) {
    if (this.keyLit?.length) this.keyFrame();
    const F = this.flashes; if (!F?.length && !this.flashLit) { this.lampsPlaced = false; return; }
    const dt = Math.min(.1, Math.max(0, (now - (this.flashT ?? now)) / 1000)), on = HD.effectLights !== false; this.flashT = now;
    const S = this.flashSpots ||= []; S.length = 0;
    if (F) {
      let n = 0;
      for (const f of F) {
        f.age += dt; if (!f.on || (!f.keep && f.age >= f.life)) continue;
        F[n++] = f;
        const k = f.keep ? 1 - f.flicker * (.25 + .25 * Math.sin(f.age * 13 + f.seed) * Math.sin(f.age * 4.1 + f.seed * 3)) : (1 - f.age / f.life) ** 2;
        f.s.i = f.i0 * k; if (on) S.push(f.s);
      }
      F.length = n;
    }
    if (!this.lampsPlaced) {
      const g = this.gameLampsAt, c = g ? null : lampCamera(this, FLASH_P);
      this.putLamps(this.gameLamps ? this.gameLamps.concat(S) : S, g ? g[0] : c.x, g ? g[1] : c.y, g ? g[2] : c.z, g ? g[3] : this.t);
    }
    this.lampsPlaced = false; this.flashLit = S.length > 0;
  }
  /** What the lamps' shadows did last frame (WebGPU): slots with a lamp, slots drawn, slots waiting their turn. */
  get lampShadows() { return this.lampPool?.stats || null; }
  /** A part of the game's world the quality steps may thin before the picture (the budget governor, hd3d.js shed()): { steps, kind: 'cpu' | 'chip' | 'both', set(step), cost() }. Returns { at, remove() }. */
  shed(name, o) {
    const list = this._sheds ||= new Set();
    let part = shed(name, o);
    const entry = {
      detach() { part.remove(); },
      attach() { part = shed(name, o); },
    };
    list.add(entry);
    return { get name() { return part.name; }, get at() { return part.at; }, remove() { part.remove(); list.delete(entry); } };
  }
  /**
   * A soft light on a person's face from beside the camera, as a film crew's fill or eye light, for close-ups and cutscenes: it lifts the
   * shadow side of the face, puts a small bright point in each eye and falls off within a couple of steps, so it hardly touches anything
   * else (one spot light, no shadow, aimed at the face every frame wherever the camera and the person go). On WebGPU it lights skin as a
   * big soft source does, with no shine of its own on it. person: a gs.models.human (it
   * finds the 'head' bone; anything else: its middle), null to let it go dark. o: { strength (.5: about half a sunny sky's fill), colour,
   * side (where beside the camera, -1 left .. 1 right: .4), up (.3) }. Call it once in make(): the light is made then and stays (a light
   * coming or going rebuilds every material's shader); null only dims it. Returns the light.
   */
  faceLight(person, o = {}) {
    let F = this.faceLit;
    if (!F) {
      const L = new SpotLight(o.colour ?? '#fff3e6', 0, 3, .3, 1, 2); L.castShadow = false; L.name = 'face light'; L.userData.noTrace = true; L.userData.gsFill = true;
      this.scene.add(L, L.target); F = this.faceLit = { light: L, person: null, head: null, strength: .5, side: .4, up: .3 };
    }
    if (o.colour) F.light.color.set(o.colour);
    Object.assign(F, { person: person || null, head: person?.getObjectByName?.('head')?.isBone ? person.getObjectByName('head') : null, strength: o.strength ?? F.strength, side: o.side ?? F.side, up: o.up ?? F.up });
    if (!person) F.light.intensity = 0;
    return F.light;
  }
  /** The auto exposure multiplier for this frame (1 without v.autoExposure; card pictures keep the settled one). */
  eyeAt(still) {
    let o = this._ls?.ae || this.autoExposure; if (!o) { this.eye = null; return 1; }   // (v.lens with iso 'auto': the camera's own meter)
    const eye = this.eye ||= new Eye(); if (o === true) o = this.autoExposure = {};
    const now = performance.now(), dt = Math.min(.1, (now - (eye.t || now)) / 1000); eye.t = now;   // real time: the same speed at any frame rate
    return still ? 2 ** eye.e : eye.step(dt, o);
  }
  // v.lens this frame (lens.js): the focus eased on, the exposure it adds; still: a card's picture (nothing moves on)
  lensStep(still) {
    const now = performance.now(), dt = still ? 0 : Math.min(.1, (now - (this._lensT || now)) / 1000);
    if (!still) this._lensT = now;
    return lensFrame(this, dt, !still && (lastView !== this || this._cut));
  }
  // the autofocus picture back now and then (read(): starts the reading; one at a time, every other frame)
  lensRead(read) {
    const S = this._ls; if (!S?.afWant || S.busy || ++S.n % 2) return;
    S.busy = true;
    let p; try { p = read(); } catch (e) { p = null; }
    Promise.resolve(p).then(px => { if (px && this._ls === S) afTake(S, px); }, () => {}).finally(() => { S.busy = false; });
  }
  // after a frame: a new light meter reading now and then (r: the renderer, read(): starts the reading)
  eyeRead(read) {
    const eye = this.eye; if (!eye || !eye.want()) return;
    const epoch = this._rendererEpoch;
    eye.busy = true;
    let p; try { p = read(); } catch (e) { p = null; }
    Promise.resolve(p).then(px => {
      if (px && epoch === this._rendererEpoch && eye === this.eye) eye.take(px, this._ls?.ae || this.autoExposure || {});
    }, () => {}).finally(() => { eye.busy = false; });
  }
  // v.flare as numbers: true or { strength, ghosts' threshold, spacing, fade, tint, dirt }
  flareSet() {
    const f = this.flare; if (!f) return null;
    const o = f === true ? {} : f, F = this._flareO ||= { tint: new Vector3() };
    F.strength = o.strength ?? 1; F.threshold = o.threshold ?? .15; F.spacing = o.spacing ?? .3; F.fade = o.fade ?? 20; F.dirt = o.dirt ?? .5;
    toRGB(o.tint ?? [1, .92, .85], F.tint); F.dirtTex = lensDirt();
    return F;
  }
  // v.star as numbers: true, a strength, or { strength, blades, turn (degrees), length (a part of the picture's height), tint }.
  // blades: the iris's (6 left out, or v.lens's own when it has some): an even count gives that many spikes, an odd one twice as many
  starSet() {
    const s = this.star; if (!s) return null;
    const o = s === true ? {} : typeof s === 'number' ? { strength: s } : s, S = this._starO ||= { tint: new Vector3() };
    const blades = o.blades ?? (this.lens?.blades >= 3 ? this.lens.blades : 6);
    if (S.plan?.N !== Math.min(12, Math.round(blades >= 3 ? blades : 6))) S.plan = starPlan(blades);
    S.strength = Math.max(0, o.strength ?? 1); S.length = Math.max(.01, o.length ?? .14); S.turn = ((o.turn ?? (this.lens?.turn || 0) + 15)) * Math.PI / 180;
    toRGB(o.tint ?? [1, 1, 1], S.tint);
    return S.strength > 0 ? S : null;
  }
  // v.film as numbers: true / 'film', 'anamorphic', 'old', or { halation, grain, grainSize, grainColour, fringe, streaks,
  // streakLength, flicker, halationTint, streakTint } (what an object leaves out is the 'film' look's)
  filmSet() {
    const f = this.film; if (!f) return null;
    const look = FILM_LOOKS[typeof f === 'string' ? f : 'film'] || FILM_LOOKS.film, o = typeof f === 'object' ? { ...look, ...f } : look;
    const F = this._filmO ||= { halationTint: new Vector3(), streakTint: new Vector3() };
    F.halation = Math.max(0, o.halation); F.grain = Math.max(0, o.grain); F.grainSize = Math.max(1, o.grainSize); F.grainColour = Math.min(1, Math.max(0, o.grainColour));
    F.fringe = Math.max(0, o.fringe); F.streaks = Math.max(0, o.streaks); F.streakLength = Math.max(.01, o.streakLength); F.flicker = Math.max(0, o.flicker);
    toRGB(o.halationTint, F.halationTint); toRGB(o.streakTint, F.streakTint);
    return F;
  }
  // v.lut as a texture: a look's name, a function, a .cube text or a table from gs.hd.lut (made once)
  lutTex() {
    const l = this.lut; if (!l) return null;
    if (this._lutOf !== l) { this._lutOf = l; try { this._lutT = lut(l); } catch (e) { console.warn(e.message); this._lutT = null; } }
    return this._lutT;
  }
  /** Size the camera to the game's W x H (call from draw before render). */
  fit(W, H) { if (W !== this.W || H !== this.H || this.cam.aspect !== W / H) { this.W = W; this.H = H; this.cam.aspect = W / H; this.cam.updateProjectionMatrix(); } return this; }
  /** Logical screen position of a world point: [x, y, depth] (depth > 1 = behind the camera). */
  // (the third number: under 1 in front of the camera, over 1 behind it or nearer than its near plane, whichever way the renderer keeps depth: gpu.js REVERSED)
  toScreen(x, y, z) { const p = (this._scrV ||= new Vector3()).set(x, y, z).project(this.cam); return [(p.x + 1) / 2 * this.W, (1 - p.y) / 2 * this.H, this.cam.reversedDepth ? 1 - p.z : p.z]; }
  /**
   * Compile every shader the scene can need now (hidden things too: muzzle flashes, explosions,
   * swapped materials), so nothing compiles mid-game and stutters. Call after building a level;
   * extra materials that get swapped in later can be passed in.
   */
  warm(...extra) { return this.warmOn(gpuFor(this), extra); }
  // (a frame already being drawn warms for its own renderer: asked again in the middle of a WebGL frame, a
  // view that had just come to fit WebGPU swapped its WebGPU materials in, and WebGL then drew them)
  warmOn(G, extra = []) {
    this.holdBase = 'all';   // (what it builds never waits: holdNew)
    if (G) { gpuSwap(this, G); this.warmed = true; try { this.envMaker?.(); } catch (e) { /* the studio reflections stay */ } this.scene.environment = this.envFor(G); this.aheadAgain = true; compileGPU(G.r, this.scene, this.cam, null, null, this).catch(buildFailed); return; }   // (hidden things: buildAhead, from the next frame)
    if (gpuMending()) return;   // (a lost graphics chip being made again: warmed for the new one later, not on WebGL now)
    const r = renderer(); if (!r) return; this.warmed = true; gpuSwap(this, null);
    // Large worlds can defer hidden props to holdNew. Never mark those programs
    // as built, and keep an explicit warm() outside the loading cover exhaustive.
    const shownOnly = this.warmVisibleFirst && getready.warming && HD.hold !== false && !extra.length;
    if (shownOnly) this.holdBase = false;
    const hidden = [], tmp = [];
    if (!shownOnly) unhide(this.scene, hidden);
    for (const m of extra) { const ms = new Mesh(new BoxGeometry(.01, .01, .01), m); this.scene.add(ms); tmp.push(ms); }
    this.patchAir(true); this.airUniforms();
    try { this.envMaker?.(); } catch (e) { /* the studio reflections stay */ }
    this.scene.environment = this.envFor(null);
    const was = r.shadowMap.enabled;
    this.inPicture(r, () => { try { warmWebGL(this, r, shownOnly); } catch (e) { /* compile is only a warm-up */ } });
    r.shadowMap.enabled = was;
    rehide(hidden); for (const ms of tmp) { this.scene.remove(ms); ms.geometry.dispose(); }
  }
  // WebGL: the shaders of what is in the scene now, hidden things too, with the same settings (what warmOn
  // does, without making the reflections again): for things made after the first warm-up
  warmNew(r) {
    const shownOnly = this.warmVisibleFirst && getready.warming && HD.hold !== false;
    const hidden = [];
    if (!shownOnly) unhide(this.scene, hidden);
    this.patchAir(true);
    const was = r.shadowMap.enabled;
    this.inPicture(r, () => { try { warmWebGL(this, r, shownOnly); } catch (e) { /* only a warm-up */ } });
    r.shadowMap.enabled = was;
    rehide(hidden);
  }
  // Pre-compiles dithered LOD cross-fade twins (glTwin) for all fadeable objects in this.scene in one compile pass
  warmFade(r, shList, jobs = null) {
    const seen = this.shSeen ||= new Set(), swaps = [];
    fadeSceneParts(this.scene, m => {
      const tw = glTwins(m); if (!tw) return;
      const k = shaderKeyAs(m, tw); if (seen.has(k)) return;
      swaps.push(m, m.material, tw, k);
    });
    if (!swaps.length) return;
    const batch = new WarmBatch();
    for (let i = 0; i < swaps.length; i += 4) {
      swaps[i].material = swaps[i + 2];
      batch.parts.push(swaps[i]);
    }
    try {
      for (const sh of shList) {
        r.shadowMap.enabled = sh;
        if (jobs) jobs.push(r.compileAsync(batch, this.cam, this.scene)); else r.compile(batch, this.cam, this.scene);
      }
      for (let i = 0; i < swaps.length; i += 4) seen.add(swaps[i + 3]);
    } catch (_) { /* warm-up only */ } finally {
      for (let i = 0; i < swaps.length; i += 4) swaps[i].material = swaps[i + 1];
    }
  }
  // WebGL: runs go() with the renderer drawing into the kind of picture the scene is drawn into. three makes a
  // different shader for a picture of the post chain (no tone mapping, linear colours) than for the screen, so
  // a warm-up compiled for the screen built shaders no frame used: each hidden thing's real one was built in
  // the frame it first showed (a victory marker, a burst of drops), mid-round
  inPicture(r, go) {
    const rt = this.clearBg ? null : this._holdRT || (KEY_RT ||= new WebGLRenderTarget(1, 1, { depthBuffer: false })), rt0 = r.getRenderTarget();
    try { r.setRenderTarget(rt); return go(); } finally { r.setRenderTarget(rt0); }
  }
  /**
   * Get ready to draw without a stall, in the background: the shaders compile on the GPU driver's own
   * threads (KHR_parallel_shader_compile, through three's compileAsync) and the textures upload a few
   * at a time, while the card waits below the one being played. Returns a promise; v.ready is true
   * once it's done. The kit calls this itself the first time a card is drawn off screen.
   */
  prepare() {
    if (this.preparing) return this.preparing;
    return this.preparing = this.precompile();
  }
  /**
   * Compile every shader the scene can need now and upload its textures, in the background (no
   * stall), like prepare() but every time it's called: after building a new level, call it while the
   * screen is faded out and fade back in when it resolves, instead of v.warmed = false (which compiles
   * everything on the next frame, all at once).
   */
  precompile() {
    this.resumeResources();
    const G = gpuFor(this), epoch = this._shaderEpoch;
    const current = () => this._shaderEpoch === epoch;
    // (a lost graphics chip being made again: built for the new one once it is there. On WebGL meanwhile every shader of
    // the scene was built for a renderer the view would not draw with)
    if (!G && gpuMending()) return gpuMending().then(() => current() ? this.precompile() : null);
    if (G) {
      gpuSwap(this, G); this.scene.environment = this.envFor(G); this.warmed = true;
      // (the hidden things too, before it says it is ready, once the view has drawn a frame of the game: before that the
      // picture its shaders are for is not known, and they are built over the first frames instead, buildAhead)
      const ch = this._gpuChain?.r === G.r && this._gpuChain.sp ? this._gpuChain : null;
      this.aheadAgain = true;
      return compileGPU(G.r, this.scene, this.cam, null, null, this).catch(buildFailed)
        .then(() => current() && ch && this._gpuChain === ch ? this.buildAhead(G.r, ch, true) : null)
        .catch(() => {}).then(() => { if (current()) { this.ready = true; this.holdBase = 'all'; } });
    }
    const r = renderer(); if (!r) return Promise.resolve();
    gpuSwap(this, null);
    const hidden = [], jobs = [], was = r.shadowMap.enabled, sh = tier().shadow > 0;
    unhide(this.scene, hidden);
    this.patchAir(true); this.airUniforms();
    this.scene.environment = this.envFor(null);
    this.inPicture(r, () => {
      try {
        for (const on of [!sh, sh]) { r.shadowMap.enabled = on; jobs.push(r.compileAsync(this.scene, this.cam)); }   // (the frame's own last: WARM_SH says why)
        if (HD.hold !== false && HD.lodFade !== false) this.warmFade(r, [sh], jobs);
      } catch (e) { /* only a warm-up */ }
    });
    r.shadowMap.enabled = was;
    rehide(hidden);
    this.warmed = true;
    const texs = new Set();
    this.scene.traverse(o => { for (const m of [o.material].flat()) if (m) for (const k in m) if (m[k]?.isTexture) texs.add(m[k]); });
    return Promise.all(jobs).catch(() => {}).then(async () => {
      for (const t of texs) { if (!current()) return; try { r.initTexture(t); } catch (_) { /* uploads on first use instead */ } await idle(); }
      if (current()) { this.ready = true; this.holdBase = 'all'; }
    });
  }
  /** Called when the quality tier changes: let the game switch shadows on lights it owns. */
  onTier(fn) { this.tierFn = fn; return this; }
  /**
   * Which shadow maps need drawing this frame, and how. Each shadow light keeps its own map and a
   * number made from the light (where it is, where it points, its shadow camera) and from the shadow
   * casters its shadow camera can see. Only a light whose number changed is drawn again, so a car
   * moving at one end of the level redraws the lamp over it, not every lamp (what Unity and Unreal
   * call cached shadow maps, updated on demand).
   *
   * A light that stays put over a level that mostly doesn't move also keeps a copy of the map with only
   * the still things in it (things that haven't moved for SH_STILL frames). When only moving things
   * changed, that copy is put back and just the moving things are drawn over it: a few draws instead
   * of the whole level (Unity's mixed cached shadows, Unreal's static/dynamic shadow split). Both
   * steps use three.js's own shadow drawing, so the shadows look exactly the same.
   * Returns true if any light needs its map drawn.
   */
  shadowLights(force, gpu = false) {
    if (this.shAll) { force = true; this.shAll = false; }   // (shadowsDirty(): the kept copies of still things too)
    const L = this.shL ||= [], keys = this.shK ||= new Map(), TL = this.shT ||= []; L.length = 0;
    eachShown(this.scene, o => { if (o.isLight && o.castShadow && o.shadow) L.push(o); });
    // (WebGPU: the lamps' shadow slots, each a spot light outside the scene that stands in for its lamp: lamps.js)
    if (gpu && this.lampPool) for (const p of this.lampPool.proxies()) L.push(p);
    const n = L.length; if (!n) return false;
    if (SH_H.length < n * 5) SH_H = new Float64Array(n * 10);
    const H = SH_H; H.fill(0, 0, n * 5);   // per light: [own, still sum, moving sum, still triangles, moving triangles]
    TL.length = n;
    const cm = this.cam.layers.mask | BODY_BIT;
    for (let i = 0; i < n; i++) {
      const l = L[i], sh = l.shadow, c = sh.camera, e = l.matrixWorld.elements, t = l.target?.matrixWorld.elements;
      // (a map three draws whole looks at the view camera's layers unless its own camera has more than the first: the
      // shadow bodies are on one the view camera doesn't have, scene-list.js BODY_LAYER)
      if ((c.layers.mask & cm) !== cm) c.layers.mask |= cm;
      if (!l.isPointLight) sh.updateMatrices(l);   // (three does the same as it draws; here it also gives the frustum)
      H[i * 5] = sh.mapSize.x + e[12] * 3.1 + e[13] * 3.7 + e[14] * 4.3 + (t ? t[12] * 5.3 + t[13] * 5.9 + t[14] * 6.1 : 0) + (l.angle || 0) * 11 + (l.distance || 0) * 13
        + (c.left ?? 0) * 17 + (c.right ?? 0) * 19 + (c.top ?? 0) * 23 + (c.bottom ?? 0) * 29 + c.near * 31 + c.far * 37 + (c.fov ?? 0) * 41 + sh.bias * 43 + (sh.map ? 0 : Math.random());
      // a sun's map in tiles (shadow-tiles.js): where its tiles are this frame
      const N = sh.mapSize.x, tiled = HD.shadowTiles !== false && HD.shadowCache !== false && l.isDirectionalLight && c.isOrthographicCamera && c.zoom === 1 && !c.view?.enabled
        && N === sh.mapSize.y && N % TILES === 0 && N >= TILES * 16 && sh.getViewportCount() === 1 && (!gpu || sh.shadowNode?.gsSplit);
      let st = null;
      if (tiled) { st = sh.gsTiles ||= new ShadowTiles(); st.begin(c.matrixWorld.elements, c.left, c.right, c.bottom, c.top, c.near, c.far, N, gpu); } else sh.gsTiles?.drop();
      TL[i] = st;
    }
    eachShown(this.scene, o => {
      if (o.isLight || o.layers.mask === BATCH_BIT) return;   // (a merged piece: its group's mesh casts for it)
      // (a person's shadow body casts for the levels shown, gs.models.human; HD.shadowBody = false: each level for itself again)
      const sf = o.userData.gsShadowFor;
      if (sf) { const on = HD.shadowBody !== false; if (o.castShadow !== on) { o.castShadow = on; for (let j = 0; j < sf.length; j++) sf[j].castShadow = !on; } }
      if (!o.castShadow) { if (o.layers.mask & SH_BITS) o.layers.mask &= ~SH_BITS; return; }
      if (!gpu) ownDepthMat(o);
      solidShadow(o);
      const e = o.matrixWorld.elements, w = (o.id % 89) + 1, held = (o.layers.mask & HOLD_BIT) !== 0;
      let h = ((o.geometry?.id ?? 0) % 97 * .37 + e[0] * 1.3 + e[1] * 1.7 + e[2] * 2.3 + e[4] * 2.9 + e[5] * 3.1 + e[6] * 3.7 + e[8] * 4.1 + e[9] * 4.3 + e[10] * 4.7 + e[12] * 5.3 + e[13] * 5.9 + e[14] * 6.1 + (held ? .5 : 0)) * w;
      let wide = false, copies = 1, ball = false;   // instanced things and things placed on the chip: counted for every light (their bounds move without the object)
      const tw = o.userData.gsTwin, g = o.geometry;
      // (a set of copies counts up when one of them is moved, hidden or shown: props.js watched(); nothing else about it changes)
      if (o.isInstancedMesh2) h += ((o._parentLOD || o).userData.gsChanged || 0) * 13 * w;
      if (tw?.matrixWorld) { h += ((tw.instanceCount ?? 0) * 7 + (tw.matricesTexture?.version ?? 0) + (tw.userData.gsChanged || 0) * 13 + tw.matrixWorld.elements[12] * 3 + tw.matrixWorld.elements[14] * 5) * w; wide = true; copies = o.count; }
      else if (o.userData.gsMergedSets) { copies = 0; for (const m of o.userData.gsMergedSets) { const q = m._parentLOD || m; h += ((q.userData.gsChanged || 0) * 13 + (q.instancesCount ?? 0) * 7 + (q.matricesTexture?.version ?? 0) + q.matrixWorld.elements[12] * 3 + q.matrixWorld.elements[14] * 5) * w; copies += q.instancesCount ?? 0; } wide = true; }   // (sets drawn as one, props-merge.js: by the sets themselves, as when each drew itself)
      else if (o.userData.gsMoved !== undefined) { h += (o.userData.gsMoved + 1) * 7 * w; wide = !o.userData.gsBall; copies = g?.isInstancedBufferGeometry ? g.instanceCount : o.count ?? 1; }   // (moved on the graphics chip: a count that goes up when it does, gs.fluid's drops; gsBall: its shape's ball is kept round where it is drawn, gs.props.Crowd)
      // (a gs.props set by how many copies it has, not by how many of them the last camera to draw it could see: that changes as the camera turns, and nothing about the shadows does)
      else if (o.isInstancedMesh2) { h += (((o._parentLOD || o).instancesCount ?? 0) * 7 + (o.matricesTexture?.version ?? 0)) * w; wide = true; copies = (o._parentLOD || o).instancesCount ?? 1; }
      else if (o.isInstancedMesh) { h += (o.instanceMatrix.version + o.count * 7) * w; wide = true; copies = o.count; }
      else if (o.isDetailMesh && o.copySrc) { h += o.copyStamp * 7 * w; wide = true; copies = o._n; }   // (copies drawn in clusters: a count that goes up when one moves, or the set does)
      else if (o.isBatchedMesh && !o.isDetailMesh) { h += ((o.instanceCount ?? o.count ?? 0) * 7 + (o.matricesTexture?.version ?? 0)) * w; wide = true; copies = o.instanceCount ?? 1; }
      if (o.isSkinnedMesh && o.skeleton) {
        // a posed body: where its bones are says where it is (a ball round them, and as much again as a third of the body's own size for the flesh on them)
        const b = o.skeleton.bones; let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
        for (let j = 0; j < b.length; j++) {
          const m = b[j].matrixWorld.elements, x = m[12], y = m[13], z = m[14];
          if (j % 3 === 0) h += (x * 1.1 + y * 1.9 + z * 2.7 + m[0] + m[5] * 1.3) * (j + 1);
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
        }
        if (!wide && b.length && g) {
          const gs = g.boundingSphere || (g.computeBoundingSphere(), g.boundingSphere), sc = Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
          SH_S.center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); SH_S.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + .1 + .3 * (gs?.radius || 1) * sc; ball = true;
        } else wide = true;
      }
      // still or moving: frames since it last changed
      let rec = SH_LAST.get(o); if (!rec) SH_LAST.set(o, rec = { h, still: 0 }); else if (rec.h !== h) { rec.h = h; rec.still = 0; } else if (rec.still < 1e4) rec.still++;
      const still = rec.still >= (HD.shadowStill ?? SH_STILL) && !held, bit = held ? 0 : still ? SH_STILL_BIT : SH_MOVE_BIT;
      if ((o.layers.mask & SH_BITS) !== bit) o.layers.mask = (o.layers.mask & ~SH_BITS) | bit;
      const bs = !wide && !ball && g && (g.boundingSphere || (g.computeBoundingSphere(), g.boundingSphere));
      const tris = o.isDetailMesh ? o.fullTris * (o.copySrc ? o._n : 1) : g ? ((g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3) * copies : 0;
      if (bs) { SH_S.copy(bs).applyMatrix4(o.matrixWorld); ball = true; }
      for (let i = 0; i < n; i++) {
        const l = L[i];
        if (ball) {
          if (l.gsProxy && l.gsAt.distanceToSquared(SH_S.center) > (l.distance + SH_S.radius) ** 2) continue;   // (a lamp's slot: out of its reach, a quick no)
          const sees = l.isPointLight ? SH_P.setFromMatrixPosition(l.matrixWorld).distanceTo(SH_S.center) < SH_S.radius + (l.distance || l.shadow.camera.far) : l.shadow._frustum.intersectsSphere(SH_S);
          if (!sees) continue;
        }
        const b = i * 5; if (still) { H[b + 1] += h; H[b + 3] += tris; } else { H[b + 2] += h; H[b + 4] += tris; }
        const st = TL[i]; if (st) { if (ball) st.add(still, h, SH_S.center.x, SH_S.center.y, SH_S.center.z, SH_S.radius); else st.addAll(still, h); }
      }
    });
    let any = false;
    for (let i = 0; i < n; i++) {
      const l = L[i], sh = l.shadow, b = i * 5, all = H[b] + H[b + 1] + H[b + 2], st = TL[i];
      sh.autoUpdate = false;
      const changed = force || !sh.map || keys.get(l) !== all; keys.set(l, all);
      // the still/moving split: a light that isn't a point light, one map, still things well outweighing moving ones
      const plan = sh.gsPlan ||= { mode: 'full', key: 0 }, sKey = H[b] + H[b + 1];
      // (in tiles the moving things cost what they cover, not a copy of the whole map: the still things need only be enough to be worth keeping)
      const fits = HD.shadowCache !== false && !l.isPointLight && sh.getViewportCount() === 1 && H[b + 3] >= SH_MIN_TRIS && (st || H[b + 3] >= 2 * H[b + 4]) && (!gpu || sh.shadowNode?.gsSplit);
      const kept = !!sh.gsCache && sh.gsCache.width === sh.mapSize.x && sh.gsCache.height === sh.mapSize.y;
      if (st && fits && sh.map) {
        // a sun in tiles: the tiles say what there is to draw (until they have been drawn once, the map as a whole does)
        if (!st.valid && !changed) continue;
        if (!st.finish(force || !kept).any && !(HD.shadowCheck && st.valid && st.putBack())) continue;   // (shadowCheck, for tests: with nothing to draw, the map is made again from its kept copy, so a kept copy that has gone wrong shows)
        plan.mode = 'tiles'; plan.key = NaN;
      } else {
        st?.drop();
        if (!changed) continue;
        plan.mode = !fits ? 'full' : force || !kept || plan.key !== sKey ? 'rebuild' : 'overlay';
        plan.key = fits ? sKey : 0;
      }
      sh.needsUpdate = true; any = true;
    }
    return any;
  }
  /** The level's still pieces changed. Refresh voxel lighting, the fixed grid and blocker visibility. */
  levelChanged() {
    this._giRebuild = true;
    if (this._tb?.fixed) this._tb.fixed = null;
    this._surfaceLight?.invalidate();
    return this;
  }
  /** Redraw the shadow maps next frame even if nothing seems to have moved (e.g. after changing a geometry in place). */
  shadowsDirty() { this.shK?.clear(); this.shAll = true; return this; }
  // The WebGPU frame (render() decided this view fits): the same numbers as the WebGL chain, drawn by hd3d-gpu.js.
  // up: { pw, fw, fh, s1 } when the scene is drawn pw wide and upscaled to the canvas (fw x fh) by SGSR 2, or SGSR 1 if s1
  // Finer sun shadows (WebGPU, sunmask-gpu.js): what this frame's sun mask holds, and whether materials read the last
  // one. contact: v.contactShadows (by itself at ultra); far: v.farShadows (a map of heights round the camera,
  // for shadows past the sun's own box); capsules: crowds' far members (gs.props.Crowd), whose shadows then leave the
  // sun's map; smoke: gs.gas's shadow. Null when there is nothing to put in it.
  sunMaskFrame(G, r, T, still, cut) {
    const cs = this.cascade, sun = cs?.far?.parent ? cs.far : this.suns.find(l => l.visible && l.castShadow && l.parent);
    const ok = !still && !this.clearBg && T.shadow > 0 && !!sun && HD.sunMask !== false;
    const cw = this.contactShadows, contact = ok && (cw ?? HD.tier >= 3) ? { length: .3, thickness: .25, out: 40, ...(typeof cw === 'object' ? cw : {}) } : null;
    // (the level's distance field, where it is on, gives the far part: field-gpu.js fieldShadow, in place of the map of heights)
    const field = ok && !!this._fieldOn && this.distanceField?.shadows !== false && HD.fieldShadows !== false;
    const far = ok && (field || !!this.farShadows);
    // gs.gas's smoke: its shadow goes in the mask, and the froxel fog reads it too (so it is handed over even when the mask is off)
    const lit = HD.effectLights !== false, gas = lit ? this.extras?.find(e => e.gsFx?.kind === 'gas')?.gas : null, smoke = !!(ok && gas?.draws && gas.twin?.lightT);
    G.fx.sunGas(gas || null);
    this.gsCapsules = ok && HD.capsules !== false;
    const list = this._capList ||= []; list.length = 0;
    if (this.gsCapsules) for (const c of this.scene.userData.gsPosed || []) c.capsules?.(list, this.cam);
    if (far && !field) { const p = this.cam.getWorldPosition(SM_P); G.fx.farTiles(r, this.scene, p.x, p.y, p.z, this.cam.layers.mask | BODY_BIT, typeof this.farShadows === 'object' ? this.farShadows : {}); this._farOn = true; }
    else if (this._farOn) { G.fx.farTilesOff(); this._farOn = false; }
    if (!contact && !far && !list.length && !smoke) { G.fx.sunMaskOn(false); HD.info.sunMask = null; return null; }
    sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
    const L = (this._sunL ||= new Vector3()).setFromMatrixPosition(sun.matrixWorld).sub(SM_P.setFromMatrixPosition(sun.target.matrixWorld)).normalize();
    let caps = null;
    if (list.length) { list.sort((a, b) => a[7] - b[7]); const { caps: cA, grid } = G.fx.sunCaps(); caps = binCapsules(list, [L.x, L.y, L.z], cA, grid, 40, ORIGIN); }
    G.fx.sunMaskOn(!cut && G.fx.sunMaskOwner() === this);
    HD.info.sunMask = { contact: !!contact, far: field ? 'field' : far, caps: caps?.n || 0, full: caps?.full || 0, smoke };
    const reach = field ? this.distanceField?.reach : typeof this.farShadows === 'object' && this.farShadows.reach;
    return { owner: this, L, contact, far, field, farReach: reach || 0, box: sun.castShadow && sun.shadow.map ? sun.shadow.matrix : null, caps, k: fxK('sun mask') };
  }
  drawGPU(G, r, T, baking, off, now, up, direct) {
    const s2 = up && !up.s1 ? up : null;
    // soft sun shadows: fewer taps on a turning pattern while the upscaler's history averages them (hd3d-gpu.js PCSS)
    G.fx.pcssFrame?.(!!s2 && !baking, this._pcssF = (this._pcssF || 0) + 1);
    // card pictures (bakes) draw with no upscaler, which the chain is built for: one
    // shared chain flipped between the two and rebuilt all its passes twice whenever the game's card was baked
    const ck = baking ? '_gpuBakeChain' : '_gpuChain';
    const ch = this[ck]?.r === r ? this[ck] : (this[ck] = new G.fx.GpuChain(r, this.scene, this.cam, !!this.clearBg));
    // the game on screen: drawn into a picture and shown (see GpuChain.liveFrame). Nothing on screen has
    // changed for a while (the picture check and the camera agree, and no finger moved): show the last
    // frame again instead of drawing it, and draw for real every few refreshes to look again
    const live = direct && !baking && !off;
    if (live && this.stillSkip(ch, now)) { HD.info.still = true; HD.info.cpu = performance.now() - now; return; }
    if (!baking && !off) HD.info.still = false;
    // (the canvas is opaque unless this view lets what is behind it show, AR's camera picture: gpu.js canvasShows)
    OPAQUE.on = HD.opaque !== false; SEND_CHANGED.on = HD.sendChanged !== false; ONE_WRITE.on = HD.oneWrite !== false; { const m = canvasShows(r, !!this.clearBg); if (!baking && !off) HD.info.canvas = m; }
    if (!baking && !off) HD.info.depth = r.reversedDepthBuffer ? 'reversed' : 'forward';   // (gpu.js REVERSED)
    // people on bones posed once a frame on the chip (skin-gpu.js): this frame's meshes are taken into the pool now, before
    // anything below draws or builds a shader for them; they are posed once the world's matrices are this frame's (below)
    ONE_SUBMIT.on = HD.oneSubmit !== false; ONE_SUBMIT.early = HD.submitEarly !== false; if (!baking && !off) { HD.info.submits = ONE_SUBMIT.sent - (HD.sentAt ?? ONE_SUBMIT.sent); HD.sentAt = ONE_SUBMIT.sent; }   // (submit.js: the frame before's)
    G.fx.SUB.on = HD.subgroups !== false; HD.info.subgroups = G.fx.subgroupsInfo(r);   // (subgroups.js: passes built from now on use them or not)
    const SK = this._skinPool = G.fx.skinPool(r);
    if (SK) { SK.set(HD.gpuSkin !== false); SK.list(this.scene, eachShown); }
    try { this.envMaker?.(); } catch (e) { /* the studio reflections stay */ }
    this.scene.environment = this.envFor(G); this.scene.environmentIntensity = this.envI;
    let fogN = null;
    if (this._air) { this.airUniforms(); const a = gpuAir(G); a.sync(); fogN = a.node(); } else AIR.gsAirOn.value = 0;
    // froxel fog (v.fog3d): lit by the sun and lamps, over the air's haze when both are on (high and ultra)
    if (this.fog3d && T.ao > 0) { const fz = this._froxels?.r === r ? this._froxels : (this._froxels = { r, ...G.fx.froxels() }); fz.update(r, this.cam, fogFrame(this)); fogN = fz.node(fogN); }
    this.scene.fogNode = fogN;
    // the sun lights: cloud shadows and the near shadow cascade's share (hd3d-gpu.js gpuSunLight)
    const cs = this.cascade, casc = !!(cs?.near.visible && cs.near.castShadow && cs.near.parent);
    G.fx.setCascade(casc ? cs.near : null, cs?.fade ?? .06);
    const ls = this.lensStep(baking || off);   // (v.lens: a real lens's focus and exposure, lens.js)
    r.toneMapping = TONES[this.tone] ?? ACESFilmicToneMapping; r.toneMappingExposure = this.exposure * this.eyeAt(baking || off) * (ls ? ls.exp : 1);
    this.syncDecals(G);
    if (this.decals.length && !baking && !off) this.tickDecals(Math.min(.1, (now - (this.decalT || now)) / 1000)); this.decalT = now;
    if (this._caustics?.length) for (const c of this._caustics) c.update();
    if (!baking && !off) this.t += 1 / 60;
    gpuSwap(this, G);
    for (const l of this.suns) sunRoles.get(l).value = casc ? (l === cs.near ? 1 : l === cs.far ? 2 : 0) : 0;   // (the suns gpuSwap's walk found)
    if (this.gi || this.rooms?.length) this.bakeExtras(G, r);
    if (this.probes.length > 1) this.blendProbes();
    // (built for the screen, not the chain's own picture: a pipeline built for that picture also bound it to read, which WebGPU refuses)
    const first = !this._nwSeen; if (!baking && !off) this._nwSeen = true;   // (the view's first frame, or the first with a new renderer: what's there draws at once, below)
    // During progressive startup the frame queue already builds every visible
    // draw, including scenery added after frame one. Let it batch those draws
    // instead of compiling each new material serially through holdNew too.
    if (!baking && !off && this.warmVisibleFirst && getready.warming && HD.hold !== false &&
        HD.noWait !== false && r.gsNoWait && !this.held?.size && !this.shJobs?.size) this.holdBase = false;
    this.holdNew(r, baking || off, now);
    // (the frame lab's CPU by part, prof.js: each piece of the frame on its own while the lab is open)
    const pm = PROF.on ? mark() : -1;
    if (pm >= 0) enter('3D: detail'); detailShow(this); if (pm >= 0) leave(pm);
    // SGSR 2: the scene at pw x ph (ph the passes' own rounding of the canvas height), upscaled to the canvas
    const pw = up ? up.pw : r.domElement.width, ph = up ? Math.max(1, Math.floor(up.fh * (pw + .5) / up.fw)) : r.domElement.height;
    // what is hidden behind other things this frame (a card's picture is drawn whole)
    // World matrices once, for all that follows: what is hidden, the shadow maps, the picture. three works every
    // one of them out again for each thing it draws the scene into (every shadow map, every part of a map drawn
    // in tiles, the contact shadows, the picture) unless told the scene's are up to date, which they are from
    // here to the end of the frame: nothing below moves anything (the lights' shadow cameras see to themselves).
    this.scene.updateMatrixWorld();
    const worldAuto = this.scene.matrixWorldAutoUpdate; this.scene.matrixWorldAutoUpdate = false;
    try {
    if (pm >= 0) enter('3D: occlusion');
    const occJob = baking || off ? (DETAIL.occ = null) : this.occludeStep(!this.clearBg, pw, ph);
    if (HD.occludeShow) DETAIL.occ = null;
    if (pm >= 0) { leave(pm); enter('3D: copies'); }
    const shc = this.shadowCams ||= []; shc.length = 0;
    if (tier().shadow > 0) eachShown(this.scene, o => { if (o.isLight && o.castShadow && o.shadow?.camera) { shc.push(o.shadow.camera); if (o.isPointLight) o.shadow.camera.gsPoint = true; } });
    // the lamps' shadow slots (lamps.js): handed out now the lamps' matrices are this frame's, and their atlas made
    const LP = this.lampPool;
    if (LP?.gpu) {
      LP.prepare(T, HD.tier); LP.pictures(G.fx, r);   // (signs lit with their own picture: their squares of the decals' atlas)
      const at = G.fx.lampAtlas(r, LP.cols, LP.rows, LP.slotPx, LP); LP.atlasGen = G.fx.lampAtlasInfo().gen;
      for (const p of LP.proxies()) { p.shadow.map = at; shc.push(p.shadow.camera); }
    }
    // GPU culling (HD.gpuCull): big sets of copies are picked on the chip (hd3d-gpu.js gpuProps)
    const gc = HD.gpuCull, gcOk = gc !== false, occ = !baking && !off && HD.occlude !== false && !HD.occludeShow;
    const ocNow = occ ? occlusionNow(this) : null;   // (GPU culling asks the same depth pyramid on the chip: props-gpu.js)
    const fr = baking || off ? null : fadeReady(this, G, r, 'copy');   // (copies changing level fade: lod-fade.js)
    // many kinds that share a plain material: one pool, picked and drawn by the chip in one draw a view (props-merge.js; HD.gpuMerge)
    const mg = HD.gpuMerge !== false && !baking && !off, byKey = this._mergeNow ||= new Map(); byKey.clear();
    for (const o of this.sets) {
      if (!o.userData.gpuHid) continue;
      const tw = o.userData.gpuTwin, k = mg && tw.group.visible ? G.fx.mergeFits(o) : null;
      if (k) { let l = byKey.get(k); if (!l) byKey.set(k, l = []); l.push(o); tw.group.visible = false; continue; }
      tw.sync(this.cam, occ ? copiesHidden(this, o) : null, shc, gcOk && (gc === true || (o._instancesArrayCount || 0) >= GPU_CULL_MIN) ? r : null, fr, ocNow);   // (the sets gpuSwap's walk found)
    }
    const MG = this.merged ||= new Map();
    for (const [k, l] of byKey) {
      let M = MG.get(k);
      if (!M || M.r !== r) { M?.dispose(); MG.set(k, M = Object.assign(G.fx.mergedProps(this.scene, l[0].material), { r })); }
      const before = M.mesh;
      M.take(l); M.sync(r, this.cam, shc, ocNow);
      // The pool creates its own material after gpuSwap's walk. Give it
      // the same look now, or it first draws dry and compiles again with
      // air and wetness on the very next frame. A resize can replace it.
      if (M.mesh && M.mesh !== before) {
        if (this._air) airOf(M.mesh);
        gpuLook(this, G, M.mesh, M.mesh.material);
      }
    }
    for (const [k, M] of MG) if (!byKey.has(k)) { if (mg) { M.dispose(); MG.delete(k); } else if (M.mesh) M.mesh.visible = false; }   // (a frame baked or drawn off screen: kept for the next)
    if (pm >= 0) { leave(pm); enter('3D: skinning'); }
    HD.info.skin = SK?.on ? (SK.run(this.cam, shc), SK.info) : null;
    if (pm >= 0) { leave(pm); enter('3D: contact shadows'); }
    // (contact shadows draw the scene from below with one material of their own: a kind of thing first seen mid-round had
    // its shader for them written in the frame, 87 to 410 ms on the build machine in the AR games where things are added
    // in play (Domino Run, Floor Golf, Laser Mirrors, Treasure Drop). Put off as the scene pass's are (nowait.js): that
    // thing's contact shadow comes a frame or a few later)
    const nwc = !baking && !off && !first && (HD.noWait ?? HD.hold !== false) && r.gsNoWait;
    if (nwc && this.contacts.length) nwc.begin(true, this);
    try { for (const cs of this.contacts) { const tw = cs.gpuTwin?.r === r ? cs.gpuTwin : (cs.gpuTwin = { r, ...G.fx.gpuContact(cs) }); tw.update(r, this.scene, T.contact); } } finally { if (nwc && this.contacts.length) nwc.end(true); }
    if (pm >= 0) leave(pm);
    // (WebGPU multisamples 4 times a pixel or not at all: three draws a tier's 2 as 1. So there 2 is none, and the finishing pass's own edge
    // smoothing (FXAA) does the work, as on the tiers without MSAA; it had been left off as if MSAA were on, and its place taken by the lens
    // fringing, which turns a dark hair or a lash over skin or sky magenta and green, a pixel to each side)
    const ms = T.msaa >= 4 ? 4 : 0;
    const o = { tone: this.tone, w: pw, h: ph, fw: r.domElement.width, fh: r.domElement.height, s2: null, s1: !!up?.s1, ao: T.ao * fxK('ao'), msaa: ms, bloomScale: T.bloom * fxK('bloom'), smooth: !ms, bloom: this.bloom, t: this.t % 10, hurt: this.hurt, grade: null, glare: 0, lut: this.lutAmount > 0 ? this.lutTex() : null, lutK: this.lutAmount, oit: !!this.oit, drops: this.drops.on ? this.drops : null, flare: this.bloom > 0 ? this.flareSet() : null, star: this.bloom > 0 ? this.starSet() : null, sunUV: GQ.set(.5, .5), sunCol: C_WARM, aspect: this.W / this.H,
      dofOn: false, lens: null, near: this.cam.near, far: this.cam.far, shaftsOn: false, shaft: 0, shaftCol: null, film: this.filmSet(), grain: HD.grain };
    if (o.film && HD.grain == null) o.grain = .035 * o.film.grain;
    o.oled = baking || off ? 0 : heat.oled() * OLED_MAX;   // (big bright areas dimmer while saving power: FINAL_EFFECTS oled)
    // (HDR screens: how many times paper white the brightest highlight may be, as far as the screen can show it now: screenrate.js
    // hdrRoom. A picture kept for a card is copied to an ordinary one, so it stops at white)
    o.headroom = baking || off ? 1 : HD.headroom ?? hdrRoom();   // (HD.headroom: tests)
    o.react = this.reactions(now, baking || off);   // (a hit, low health, aiming: FINAL_EFFECTS react, vignette, hurt)
    // gs.fx3d's screen effects, and reflections where the game marked shiny things: high and
    // ultra here (WebGL: ultra only), traced at half size on high
    o.fx = this.extras?.length ? this.extras : null;
    // the level's distance field round the camera (v.distanceField: field.js), before what reads it: the sun mask, the bounce light, the shade
    if (pm >= 0) enter('3D: distance field'); this.fieldFrame(G, r, T, baking || off); if (pm >= 0) leave(pm);
    // (ray traced where the phone and the chip can, at half size: hd3d-gpu-trace.js; a tracer that has stopped leaves the screen-space ones)
    // (only while a marked thing is still shiny: one a mirror has taken over (mirrorStep, a game's own planar reflector) has
    // userData.gsReflect false, and with none left the pass read the whole picture every frame to add nothing. Held on a
    // few seconds after the last one, so a puddle that dries and wets again doesn't have the chain built again each time)
    if (anyShiny(this.reflectors)) this._shinyAt = now;
    const wantRefl = this.reflectors.length && now - (this._shinyAt ?? -1e9) < SHINY_HOLD && T.ao > 0 && !this.clearBg;
    let tr = null, lampTr = null;
    // (the tracing part loads the first time it is wanted: until it is in, and on a chip that can't, reflections come from the screen)
    const traceable = traceWanted() && this.scene.environment && G.fx.traceFits(r) && this._traceFailedOn !== r;
    // live bounce light from the same rays (v.liveBounce = 'traced', hd3d-gpu-bounce.js): its grid stands in the scene from the
    // first frame it is wanted, before the tracing part is in, so no material is built again when the light starts
    const lbs = this.liveBounce;
    // (the level's distance field, v.distanceField, lights a grid of its own from rays through the field where the game asked for
    // no other bounce light: field-gpu.js FieldTracer, no ray tracing part's copy of the level. Its grid stands in from the first
    // frame the field is wanted too. Where the chip reads only 16 pictures a shader, never: the grid is one more for every material)
    const fs = this._fieldWant ? this.distanceField : null, fb = !!fs && !lbs && fs.bounce !== false && HD.fieldBounce !== false && !this._tbFailed && (HD.fieldBounce === true || (r.backend?.device?.limits?.maxSampledTexturesPerShaderStage ?? 16) > 16);
    const lbSpec = fb ? { kind: 'field', strength: fs.bounce?.strength ?? 1, spacing: fs.bounce?.spacing ?? 4, res: fs.bounce?.res || [24, 8, 24], rays: fs.bounce?.rays ?? 48, batch: fs.bounce?.batch ?? 96 } : lbs && (typeof lbs === 'string' ? { kind: lbs } : lbs);
    const fieldB = lbSpec?.kind === 'field';
    const wantBounce = fieldB ? T.ao > 0 : lbSpec?.kind === 'traced' && T.ao > 0 && !this.clearBg && traceable && HD.tracedBounce !== false && !this._tbFailed;
    this.bounceGrid(G, wantBounce ? lbSpec : null);
    // every lamp lighting what the camera sees (ReSTIR, hd3d-gpu-lamps.js lampStage): wherever the level is traced and the game has lamps
    const wantLamps = traceable && T.ao > 0 && !this.clearBg && !!this.lampPool && HD.manyLamps !== false && HD.lampPixels !== false;
    const heldBounce = wantBounce && this.holdBounce(lbSpec);
    const runBounce = wantBounce && !heldBounce;
    const traced = (wantRefl && traceable) || (runBounce && !fieldB) || wantLamps, TK = traced || runBounce ? G.fx.traceKit() : null;
    let tracedFrame = false;
    if (TK && traced) {
      // (HD.manyLamps changed: a tracer made again, with its lamp list or without)
      TK.HD_LAMPS.on = HD.manyLamps !== false;
      if (this._tracer?.r !== r || (this._tracer && !!this._tracer.lamps !== (TK.HD_LAMPS.on && this._tracer.lampsFit))) {
        if (this._tracer) this.releaseTracer();
        this._tracer = new TK.Tracer(r, this.scene, { bits: 1 | BATCH_BIT | HOLD_BIT | OCC_BIT, budget: HD.traceTris || (computer() ? 3e5 : TRACE_PHONE_TRIS), twins: fn => { const D = this.details; if (D) for (const e of D.map.values()) for (const p of e.parts) fn(e.o, p.twin); } });
      }
      this._tracer.show = !!HD.traceShow;
      if (pm >= 0) enter('3D: traced reflections');
      if (this._tracer.frame(now, this._trLights ||= list => traceLights(this, list))) {
        tracedFrame = true;
        if (wantRefl) tr = this._tracer;
        if (wantLamps && this._tracer.lamps) lampTr = this._tracer;
        // the light cache for the whole world (hd3d-gpu-cache.js), filled before anything reads it this frame (the reflections
        // and the traced bounce light read it; a tracer made for the lamps alone has no use for it)
        // A small local grid can opt out of a second, world-wide set of
        // rays. Reflections still get the cache they asked for.
        if (!baking && !off) {
          if (pm >= 0) { leave(pm); enter('3D: light cache'); }
          this.cacheRun(TK, r, !!wantRefl || (runBounce && !fieldB && (lbSpec.cache ?? !this._tb.fixed)));
        }
        if (runBounce && !fieldB && !baking && !off) { if (pm >= 0) { leave(pm); enter('3D: traced bounce light'); } this.bounceRun(TK, r, lbSpec); }
      } else if (this._tracer.failed) {
        this._traceFailedOn = r;
        this.releaseTracer();
        if (!fieldB && !heldBounce) this.bounceGrid(null, null);
      }
      if (pm >= 0) leave(pm);
    } else if (this._tracer || this._lc) this.releaseTracer();
    if (!this._lc && !baking && !off) HD.info.lightCache = null;
    if (TK && fieldB && wantBounce && !baking && !off) {
      if (pm >= 0) enter('3D: field bounce light');
      const ft = this._fieldTr ||= new G.fx.FieldTracer(); ft.on = !!this._fieldOn; ft.lights(traceLights(this, this.fieldLights()));
      this.bounceRun(TK, r, lbSpec, ft);
      if (pm >= 0) leave(pm);
    }
    // (Ray Regeneration, HD.regen: the rays rebuilt at the picture's size from the frames before; HD.regenRef, tests: the
    // reference, a ray for every pixel and every frame kept)
    if (tr) { const t = this._traceRefl ||= { scale: .5, traced: null, regen: true, ref: false }; t.traced = tr; t.regen = HD.regen !== false; t.ref = t.regen ? HD.regenRef || 0 : 0; t.scale = HD.traceScale || (computer() || !t.regen ? .5 : TRACE_PHONE); t.screen = !!HD.traceScreen; t.lite = HD.regenLite === true ? 3 : +HD.regenLite || 0; }
    o.refl = wantRefl ? (tr ? this._traceRefl : T.ssr ? REFL_FULL : REFL_HALF) : null;
    o.lamps = lampTr; this._lampsAll = !!lampTr; o.lampShow = HD.lampShow || 0; HD.info.lamps = lampTr ? lampTr.lamps.info : null;
    HD.info.trace = tr ? tr.info : null; HD.info.refl = o.refl ? (tr ? 'traced' : 'screen') : ''; HD.info.traceOff = traceOff();
    if (!baking && !off) traceDrew(tracedFrame);
    // SGSR 2 smooths every edge from its history (also at full size, where it is the anti-aliasing), and the
    // picture measured the same with MSAA under it as without: so the scene is drawn without, which saves the
    // multisampled colour, depth and motion pictures and their resolves
    if (s2 && HD.sgsrTune !== false) o.msaa = 0;
    o.s2Plain = HD.sgsrTune === false;
    // (GSSR's learned blend on high and ultra, while the final picture is as the tier has it: below high, and once
    // the final picture has stepped down, the hand-written blend, which is the lighter of the two. A pinned tier
    // (tests, the frame lab's A/B) has what HD.gssrNet says.)
    o.s2Net = s2 && !o.s2Plain && (Q.force != null || HD.tier >= 2) ? netFor(HD.gssrNet) : null;
    o.s2Light = !!o.s2Net && Q.force == null && Q.out > 0; HD.info.gssrNet = o.s2Net && !o.s2Light ? o.s2Net.id : '';
    G.fx.HALF.on = HD.half !== false && steered().half !== false; G.fx.HALF.pretend = !!HD.halfPretend; HD.info.half = G.fx.halfInfo();   // (the chain is built again when this changes: hd3d-gpu.js halfKey)
    if (G.fx.SHADOW_16) G.fx.SHADOW_16.on = HD.shadow16 !== false;
    if (G.fx.SHADOW_LOOK) G.fx.SHADOW_LOOK.on = HD.shadowLook === true;   // (casters' looks in their shadow shaders, hd3d-gpu.js plainShadows: to compare)
    if (G.fx.SHADOW_DEPTH) G.fx.SHADOW_DEPTH.on = HD.shadowColour !== true;   // (shadow maps of depth alone, hd3d-gpu.js: for a light's map made from now on)
    if (G.fx.HDR_SMALL) G.fx.HDR_SMALL.on = HD.hdrSmall !== false;   // (the effect steps' pictures in 4 bytes a pixel, hd3d-gpu.js hdrPic: the chain is built again when it changes)
    if (G.fx.SHARE) G.fx.SHARE.on = HD.shareTargets !== false;   // (the effect steps' pictures shared two apart, hd3d-gpu.js sharePictures: the chain is built again when it changes)
    const g = this.grade;
    if (g) o.grade = { sat: g.saturation ?? 1, con: g.contrast ?? 1, lo: toRGB(g.shadows, GL), hi: toRGB(g.highlights, GH) };
    // depth of field and sun shafts: in the chain from the first time the view uses them (high and ultra
    // for focus, as on WebGL; not on the lowest tier for shafts), so turning them on and off doesn't rebuild it
    this._dofUsed ||= !!this.focus; this._shaftsUsed ||= this.shafts > 0;
    o.dofOn = this._dofUsed && T.ao > 0; o.shaftsOn = this._shaftsUsed && T.shadow > 0;
    if (o.dofOn && this.focus) { const f = this.focus; o.lens = [f.at ?? 50, f.range ?? 2, f.depth ?? .5, (f.blur ?? 6) * ph / 640]; }
    // a camera like a real lens (v.lens; bokeh, focus pulls): in the chain from the first time the view uses it, high and ultra
    this._lensUsed ||= !!this.lens; o.lensOn = this._lensUsed && T.ao > 0; o.lensL = o.lensOn ? ls : null;
    // light carried on under real skin (WebGPU, high and ultra, on a computer: a PC, a Mac, a handheld; HD.skinScatter true on a phone
    // too, false off): once a real face's skin has been made (hd3d-gpu.js skinStage)
    o.skin = skinMade && T.ao > 0 && !this.clearBg && HD.skinScatter !== false && (computer() || HD.skinScatter === true); o.skinReach = HD.skinReach ?? 1;
    HD.info.skinScatter = o.skin;
    // live bounce light (v.liveBounce, WebGPU, high and ultra): 'screen' (screen-space diffuse bounce), 'voxel' (three's VXGI) or 'cascades'
    // (screen-space radiance cascades: no noise, the same cost every frame, phones too; spacing: pixels between its nearest
    // probes, reach: how far its rays go, against the default)
    // ('traced' is the traced grid's alone, above. It used to draw three's SSGI as well, always: on top of the grid where
    // rays are traced, in its place where they aren't, which no page said. Now a game that wants a stand-in where rays
    // aren't traced names it, { kind: 'traced', fallback: 'screen' }, and it is drawn only there)
    const lb = this.liveBounce, lbKind = liveBounceKind(lb, wantBounce && !!this._tb && !this._tbFailed);
    if (lbKind && T.ao > 0) {
      const spec = typeof lb === 'string' ? { kind: lb } : lb, gi = this._gi ||= { kind: 'screen', strength: 1, res: 64, box: null, rebuild: false, spacing: 8, reach: 1 };
      gi.kind = import.meta.env?.DEV && HD.ssgiReference && lbKind === 'screen' ? 'reference' : lbKind;
      gi.radius = Number.isFinite(spec.radius) ? Math.max(.1, Math.min(100, spec.radius)) : 6;
      gi.sun = this.sun?.visible === false ? 0 : this.sun?.intensity || 0;
      gi.strength = Number.isFinite(spec.strength) ? Math.max(0, spec.strength) : 1;
      gi.res = Math.min(128, Math.max(16, spec.res ?? 64)); gi.box = spec.box || null;
      // (spacing and reach are the cascades' own when it asked for them: a traced grid's spacing, falling back to these, is in metres)
      const own = spec.kind === 'cascades' ? spec : {};
      gi.spacing = gi.spacing0 = Math.min(32, Math.max(4, Math.round(HD.cascadeSpacing ?? own.spacing ?? 8))); gi.reach = Math.max(.1, own.reach ?? 1);
      gi.rebuild = !!this._giRebuild; this._giRebuild = false; o.gi = gi;
    } else if (wantBounce && !fieldB && T.ao > 0 && this._tracer?.cache && this._tb && HD.lightCacheScreen !== false) {
      // past the traced grid, the light cache's bounce light on the screen (hd3d-gpu-cache.js cacheStage): the whole world
      const c = this._tracer.cache, gi = this._gc ||= { kind: '', strength: 1, cache: null, grid: null, follow: false };
      gi.kind = 'cache:' + c.id; gi.cache = c; gi.grid = this._tb.grid; gi.follow = this._tb.follow; gi.strength = lbSpec.strength ?? 1; o.gi = gi;
    }
    // volumetric light and motion blur: the same tiers as WebGL (high and ultra, and shadows for the light)
    this._volUsed ||= !!this.beams; this._mbUsed ||= !!this.motionBlur;
    o.volOn = this._volUsed && T.ao > 0 && T.shadow > 0; o.vol = o.volOn && this.beams ? beamsFrame(this) : null;
    const mbm = blurFrame(this, lastView !== this || this._cut); o.mbOn = this._mbUsed && T.ao > 0; o.mb = o.mbOn ? mbm : null;
    if (this.glare > 0 || (o.shaftsOn && this.shafts > 0)) {
      const sd = this.sunDir(GV), cam = this.cam; GP.setFromMatrixPosition(cam.matrixWorld).addScaledVector(sd, 1000).project(cam);
      cam.getWorldDirection(GW);
      if (GW.dot(sd) > 0 && Math.abs(GP.x) < 1.6 && Math.abs(GP.y) < 1.6) {
        const seen = Math.min(1, (1.6 - Math.max(Math.abs(GP.x), Math.abs(GP.y))) * 2);
        o.glare = this.glare * seen;
        o.sunUV.set(GP.x * .5 + .5, GP.y * .5 + .5); o.sunCol = this.sun?.color || C_WARM;
        if (o.shaftsOn) { o.shaft = Math.min(2, this.shafts) * seen; o.shaftCol = this.sun?.color || C_WARM; o.shaftAt = this.shaftsAt; }
      }
    }
    if (!baking && !off) { autoLod(this, r.domElement.height); if (this.batches?.list.length) unbatchAll(this); }   // (static batching: WebGL only, see autoBatch)
    // still scenery drawn from render bundles (HD.bundle, on by default; still.js): what has kept still for a second is
    // recorded by area once and replayed, and what changed this frame goes back to drawing itself before anything is drawn
    if (HD.bundle === false || !r.backend?.beginBundle) { stillOff(this.scene); HD.info.bundled = HD.info.bundles = 0; }
    else if (!baking && !off) {
      if (pm >= 0) enter('3D: still');
      stillFrame(this.scene, thingsOf(this.scene), now, SH_BITS); HD.info.bundled = stillStats.things; HD.info.bundles = stillStats.cells;
      if (pm >= 0) leave(pm);
    }
    r.info.autoReset = false; r.info.reset();   // (HD.info counts the frame from here: the shadow maps drawn below as well, as on WebGL)
    // shadows: each light's map is drawn again only when it or a caster it sees moved (shadowLights)
    r.shadowMap.enabled = T.shadow > 0; r.shadowMap.type = PCFShadowMap;
    let shAhead = null;
    // (a shader put off from a frame (nowait.js) and built since: the shadow maps it was left out of are drawn again)
    // (as holdNew: not on the view's first frame, and not with the hold off (HD.hold = false: the test pages that draw a
    // few frames and take the picture, each built in its frame), unless HD.noWait says so)
    // Under a cover, visible-first games can use the asynchronous queue from
    // frame one. Its pending draws count as hard waits, including shadow maps.
    const opening = this.warmVisibleFirst && getready.warming && HD.hold !== false;
    const nwq = r.gsNoWait, nw = !baking && !off && (!first || opening) && (HD.noWait ?? HD.hold !== false) && nwq;
    if (nwq) nwq.opening = !!opening;
    // During covered loading, redraw missing casters together once the batch
    // drains. Rebuilding the entire map after each shader stalls the queue.
    if (nwq && (!opening || !nwq.pending || this._nwDone === undefined) && nwq.done !== this._nwDone) { if (this._nwDone !== undefined) this.shadowsDirty(); this._nwDone = nwq.done; }
    if (nw) nw.begin(false, this);   // (from here to the end of the scene pass no shader is built in the frame: nowait.js)
    try {
    if (T.shadow > 0) {
      if (pm >= 0) enter('3D: shadows');
      if ((o.shDrawn = !!this.shadowLights(lastView !== this || baking || off, true)) && !baking && !off) HD.info.shDraws = (HD.info.shDraws || 0) + 1;
      for (const l of this.shL) {
        const sh = l.shadow;
        // (a sun that could go into tiles: the shaders its tiles' copies need are made now, not in the frame it goes in: hd3d-gpu.js shadowOps ahead)
        if (sh.gsTiles && sh.map && sh.shadowNode?.gsSplit && sh.shadowNode.shadowMap === sh.map && !baking && !off) (G.shOps ||= G.fx.shadowOps(r)).ahead(l);
        if (!sh.needsUpdate || !sh.map || sh.gsPlan?.mode === 'full' || !sh.gsPlan || !sh.shadowNode?.gsSplit || sh.shadowNode.shadowMap !== sh.map) continue;
        const ops = G.shOps ||= G.fx.shadowOps(r); this._shOps = ops; ops.scene = this.scene; ops.camera = this.cam;
        G.fx.SHADOW_ONE.on = HD.shadowOne !== false;
        shadowSplit(l, ops);
        sh.needsUpdate = false;
      }
      if (pm >= 0) leave(pm);
      // (the shadow shaders of what these maps have not drawn yet: shadowAhead, after the scene pass below, once this frame's uniforms are set)
      // (a view first drawn once a round is under way, as a game that makes its view again for the next round does, has its
      // shadow shaders put off like the rest, a few a frame: all at once there was Floor Golf's 13 ms frame on the build machine)
      if (!opening && !baking && !off && HD.hold !== false) shAhead = getready.warming || (!this.warmed && !speed.playing());
    }
    // the lamps' slots that are due, a few a frame (lamps.js finish), and each lamp's numbers for the lights node
    if (LP?.gpu) {
      if (pm >= 0) enter('3D: lamp shadows');
      const mask = this.cam.layers.mask | BODY_BIT;   // (shadow bodies too: scene-list.js BODY_LAYER)
      LP.finish(T.shadow > 0 ? HD.tier : 0, s => G.fx.drawSlot(r, this.scene, s, mask));
      if (pm >= 0) leave(pm);
    }
    } finally { if (nw) nw.end(); }
    if (!this.warmed && !off) { this.warmed = true; this.aheadAgain = true; }   // (what this frame does not draw is built over the next ones: buildAhead)
    // an instanced mesh made with room for none (an empty list in a game) has a zero-size buffer that WebGPU
    // won't bind; it draws nothing anyway, so it sits this frame out
    const empty = []; eachShown(this.scene, o => { if (o.isInstancedMesh && (!o.count || !o.instanceMatrix.count)) empty.push(o); });
    for (const e of empty) e.visible = false;
    const cut = lastView !== this || this._cut; lastView = this; this._cut = false; if (TEST) window.__hdView = this;
    if (s2) { o.s2 = GS2 ||= new SgsrFrame(); o.s2.begin(this.cam, pw, ph, o.fw, o.fh, this, now, cut, true); o.s2.fsr = HD.sgsrFsr || null; }   // WebGPU pictures count rows from the top
    // SGSR 2 moves the camera by a fraction of a pixel each frame (its jitter) and three's motion picture
    // includes the change: SGSR 2 takes it back out (in NDC: x right, y up, so rows down are minus)
    if (s2) {
      const j = o.s2.jitter, x = 2 * j.x / pw, y = -2 * j.y / ph, p = !cut && this._s2J || [x, y], jd = [x - p[0], y - p[1]]; this._s2J = [x, y];
      o.s2.jd = jd;
    } else this._s2J = null;
    // the scene's pass writes each pixel's motion and the see-through mask for SGSR 2 (the passes spread over frames,
    // ray regeneration and motion blur read the motion too where it is there: hd3d-gpu-motion.js)
    o.live = live; o.mrt = (live || HD.motion === true) && !!s2; o.still = live && HD.still !== false;
    if (o.gi) o.gi.packed = o.gi.kind === 'screen' && (HD.ssgiPack ?? (o.mrt && (r.gsPixelBytes || 32) < 40));
    // finer sun shadows: what goes into this frame's sun mask (drawn after the scene), and whether this frame reads the last one
    if (pm >= 0) enter('3D: sun mask'); o.sunMask = this.sunMaskFrame(G, r, T, baking || off, cut); if (pm >= 0) leave(pm);
    // (effects spread over frames: a cut starts them from this frame alone)
    // (a card's picture is a frame of its own: it keeps nothing from the last one baked)
    o.spread = HD.spread === false ? false : typeof HD.spread === 'string' ? HD.spread : true; o.cut = cut || !!baking;
    o.aoBack = HD.aoBack !== false; o.aoDirect = HD.aoDirect;   // (ambient occlusion on bounce light only, and the share still on the whole picture: hd3d-gpu.js aoInShading)
    { const f = this._fieldOn ? this.distanceField : null; o.fieldShade = f && f.shade !== false && HD.fieldShade !== false ? f.shade?.strength ?? 1 : 0; }   // (the field's shade in the ambient occlusion: field-gpu.js fieldAO)
    // the effects drawn smaller by their cost (FXS), and which this frame draws (for the next step down)
    o.fxK = { reflections: fxK('reflections'), vol: fxK('volumetric light'), shafts: fxK('light shafts') };
    // Lower the gather resolution or put cascade probes further apart.
    if (o.gi?.kind === 'screen') o.gi.scale = fxK('bounce light');
    if (o.gi?.kind === 'cascades') o.gi.spacing = Math.round(o.gi.spacing0 / fxK('bounce light'));
    if (!baking && !off) { fxFrame(); if (o.ao > 0) fxOn.add('ao'); if (o.bloom > 0) fxOn.add('bloom'); if (o.refl) fxOn.add('reflections'); if (o.gi?.kind === 'cascades' || o.gi?.kind === 'screen') fxOn.add('bounce light'); if (o.vol) fxOn.add('volumetric light'); if (o.shaft > 0) fxOn.add('light shafts'); if (o.sunMask) fxOn.add('sun mask'); }
    // sharper textures while SGSR 2 upscales (hd3d-gpu.js sharpMips): read as the screen's size would read them
    G.fx.mipScale(s2 && HD.mipBias !== false ? Math.min(1, pw / o.fw * 2 ** (HD.mipBias ?? 0)) : 1);
    if (pm >= 0) enter('3D: puddle mirror'); this.mirrorStep(G, r, T, pw, ph, baking || off, nw); if (pm >= 0) leave(pm);
    // pictures drawn before the scene's pass, each a render of its own (gs.hd Mirror's planar glass: hd-mirror.js)
    if (this._before?.length && !off) { if (pm >= 0) enter('3D: upright mirrors'); for (const f of this._before) f(r, this.scene, this.cam, nw); if (pm >= 0) leave(pm); }
    if (!baking && !off && !HD.occludeShow) hideNow(this);
    // the far world from its pictures (v.farWorld): its still far things leave the camera's layer for the scene's pass
    if (pm >= 0) enter('3D: far world');
    const farOn = this.farStep(G, r, ph, baking || off, shc, o.cut);
    if (pm >= 0) leave(pm);
    // the sky's own pictures (a gs.sky Sky on WebGPU: its air, its clouds and their shadow, hd3d-gpu-sky.js), before the scene that shows them
    const sky = this._sky?.dome.parent ? this._sky.gpu : null;
    if (sky) { if (pm >= 0) enter('3D: sky'); sky.frame(r, this.cam, { w: pw, h: ph, cut: o.cut, bake: baking || off, tier: T, t: this.t, flags: HD }); if (pm >= 0) leave(pm); }
    else { G.fx.SKY.on.value = 0; G.fx.SKY.shadeOn.value = 0; }
    HD.info.sky = sky ? sky.info : '';
    if (pm >= 0) enter('3D: drawing');
    fadeOn(this, G, r, !!s2, baking || off);   // (things changing detail level: drawn dithered, lod-fade.js)
    sendEarly('before the scene');   // (skinning, compute, the kit's shadow maps and the sky's pictures go to the chip now, to be drawn while the scene is encoded: submit.js)
    if (nw) nw.begin(false, this);
    try { ch.render(o); HD.info.spread = ch.spread ? ch.spread.trim() : ''; HD.info.shared = ch.shared || 0; HD.info.ssgi = ch.giN?.isScreenBounce ? ch.giN.info : null; HD.info.cascades = ch.giN?.isCascades ? ch.giN.info : null; } finally { showAll(this); if (farOn) this._far.back(); lodBack(this); fadeBack(this); G.fx.mipScale(1); for (const e of empty) e.visible = true; if (s2) o.s2.end(this.cam); if (nw) { nw.end(); noWaitFrame(r); } if (pm >= 0) leave(pm); }
    if (pm >= 0) enter('3D: shaders ahead');
    if (!baking && !off && HD.hold !== false) { this.envCheck(r); if (!opening) this.buildAhead(r, ch); }
    if (pm >= 0) leave(pm);
    // (drawn after the scene pass: a look's per-frame colours (live uniforms) have no value until the pass has run once, and three reads them as it draws a shadow)
    if (shAhead !== null) { if (pm >= 0) enter('3D: shadows ahead'); this.shadowAhead(r, G, shAhead); if (pm >= 0) leave(pm); }
    // this frame's depth, boiled down and read back for the frames to come (occlude.js; pad: the picture is drawn a fraction of a pixel off, or with several samples a pixel)
    // (three draws a scene's pass once a screen refresh: a view drawn again within one has the first draw's depth, not this camera's)
    const drawn = ch.occAt !== r.info.frame; ch.occAt = r.info.frame;
    // (the meter's shader is made the first frame the chain has its depth picture, whether or not occlusion is awake yet: hd3d-gpu.js depthMeter)
    if (ch.sp && !baking && !off && HD.occlude !== false && HD.occludeDepth !== false && this.autoOcclude !== false && ch.occWarm !== ch.sp) { ch.occWarm = ch.sp; (ch.occM ||= G.fx.depthMeter(r)).warm(ch.sp.getTexture('depth')); }
    if (occJob && ch.sp && drawn) { occJob.pad = s2 || o.msaa ? 1 : 0; (ch.occM ||= G.fx.depthMeter(r)).read(ch.sp.getTexture('depth'), occJob, occBack); }
    if (this.eye && !baking && !off && ch.sp) this.eyeRead(() => (ch.eyeM ||= G.fx.eyeMeter(r)).read(ch.sp.getTexture('output')));
    if (ls?.afWant && !baking && !off && ch.lensN?.on) this.lensRead(() => ch.lensN.readAF(r));   // (v.lens autofocus: the distance under the spot)
    // how busy each part of the picture is, for the next frame's contact shadow steps (sunmask-gpu.js BUSY: visual masking;
    // the soft shadows' taps no longer read it, hd3d-gpu.js pcss, so with no contact shadows it is not drawn)
    if (!baking && !off && ch.sp && G.fx.BUSY) {
      if (o.sunMask && HD.mask !== false && G.fx.BUSY.on) { try { (ch.busyM ||= G.fx.busyMeter(r)).draw(ch.sp.getTexture('output'), r.toneMappingExposure); } catch (e) { ch.busyM?.off(); } }
      else ch.busyM?.off();
    }
    // the picture's own detail now and then, for the size the frames after are drawn at (detail-size.js; one reading at a time)
    const ds = this._ds;
    if (ds && !baking && !off && ch.sp && !DSR.busy && ++DSR.n % DS.every === 0) {
      DSR.busy = true;
      let p; try { p = (ch.dsM ||= G.fx.detailMeter(r)).read(ch.sp.getTexture('output'), r.toneMappingExposure); } catch (e) { p = null; }
      Promise.resolve(p).then(px => { if (px) { const [e1, e2] = fromPixels(px); measured(e1, e2, ds.r, ds.full); } }, () => {}).finally(() => { DSR.busy = false; });
    }
    if (!baking && !off) {
      gpuTime(r);
      { const C = G.fx.SHADOW_COST; HD.info.shTris = (HD.info.shTris || 0) + C[0]; HD.info.shCalls = (HD.info.shCalls || 0) + C[1]; C[0] = C[1] = 0; }
      HD.info.calls = r.info.render.drawCalls; HD.info.tris = r.info.render.triangles;
      if (this.merged) for (const M of this.merged.values()) if (M.mesh?.visible) { const d = M.drawn; HD.info.calls += d.calls; HD.info.tris += d.tris; }   // (draws the chip sizes itself, props-merge.js: three counts none)
      (this.drew ||= [0, 0])[0] = HD.info.tris; this.drew[1] = HD.info.calls; HD.info.cpu = performance.now() - now; HD.info.shadows = T.shadow > 0; HD.info.upscaled = s2 ? 'sgsr2' : up ? 'sgsr1' : false; HD.info.backend = 'webgpu'; HD.info.hdr = !!r.gsHdr; if (r.gsHdr) hdrShown(); HD.info.detail = detailStats;
    }
    } finally { this.scene.matrixWorldAutoUpdate = worldAuto; }
  }
  // Still frames: true when this refresh can show the last frame again instead of drawing (see drawGPU).
  stillSkip(ch, now) {
    const st = ch.still, S = this._still ||= { cam: new Float64Array(32), run: 0, seen: -1, skip: 0, hurt: 0 };
    if (!st || HD.still === false || getready.warming || lastView !== this || this._cut || !ch.lastColor || FADING.size || ch.r.gsNoWait?.pending) { S.run = 0; return false; }   // (nor while a shader put off from a frame is on its way: nowait.js)   // (a round getting ready: every frame is drawn, that is what they are for; nor while a detail level fades)
    const cam = this.cam; cam.updateMatrixWorld();
    const e = cam.matrixWorld.elements, p = cam.projectionMatrix.elements, k = S.cam; let same = true;
    for (let i = 0; i < 16; i++) { if (k[i] !== e[i]) { same = false; k[i] = e[i]; } if (k[16 + i] !== p[i]) { same = false; k[16 + i] = p[i]; } }
    // a change it can't see in the picture yet: the camera, the hurt flash, a finger or key in the last moment
    if (!same || this.hurt !== S.hurt || this.pain > 0 || this._react.low > .001 || this.aiming > 0 || now - (speed.inputAt || 0) < 300 || this._ls?.moving) { S.run = 0; S.hurt = this.hurt; return false; }
    // a new answer from the picture check (a frame or two late): how many checks in a row saw nothing change
    if (st.seen !== S.seen) { S.seen = st.seen; S.run = st.changed() === 0 ? S.run + 1 : 0; }
    if (S.run < 3) return false;
    if (++S.skip >= 6) { S.skip = 0; return false; }   // draw one in six to look again
    return ch.showLast();
  }
  /**
   * (No longer does anything: it pointed the frames frame generation made, which the engine no longer has.
   * Kept so a game that calls it still runs.) Returns the view.
   */
  aimNow(fn) { return this; }
  /**
   * The camera cut to somewhere new (a teleport, another camera, a replay): the next frame starts
   * fresh instead of building on the last (GSSR's history, the effects spread over frames, motion blur).
   * Returns the view.
   */
  cut() { this._cut = true; return this; }
  /** Tests: what GSSR's cut check saw in the last frame drawn (sgsr2.js): { share: how much of the history missed the new frame (0..1), cut: whether the frame started again for it }; null where the check didn't run. */
  async _cutSeen() { const ch = this._gpuChain; return ch?.s2?.cutRead ? ch.s2.cutRead(ch.r) : this._s2gl ? this._s2gl[0].cutRead(this._s2gl[1]) : null; }
  /**
   * The 3D canvas belongs to another card now: draw this view's last frame under the HUD already on
   * its canvas (and the camera picture under that, for AR), so the card keeps its picture.
   */
  bake(c, small = false) {
    // (on the renderer the view draws with: asking for the WebGL one made a WebGL context, and built its studio
    // reflections, for a view drawn on WebGPU; while a lost chip is made again nothing is drawn, draw3d)
    const G = gpuFor(this); if (!G && (gpuMending() || !renderer())) return;
    this.render(c, this.W, this.H, small ? 'small' : true);
    const u = this.under;
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'destination-over';
    const W = c.canvas.width, H = c.canvas.height;
    if (u?.videoWidth) { const s = Math.max(W / u.videoWidth, H / u.videoHeight); c.drawImage(u, (W - u.videoWidth * s) / 2, (H - u.videoHeight * s) / 2, u.videoWidth * s, u.videoHeight * s); }
    else if (this.clearBg) { c.fillStyle = '#151a22'; c.fillRect(0, 0, W, H); }
    c.restore();
  }

  /**
   * Render the frame for 2D canvas c (logical units w x h), with post-processing. Normally the 3D
   * canvas is shown on the card right under c, and c is cleared so the game draws its HUD on top.
   * For a game in the AR kit, v.under (an element, the camera video) is shown under the 3D canvas and
   * v.underCss is a CSS background for it. With HD.direct off (tests), the frame is copied into c.
   */
  render(c, w = this.W, h = this.H, baking = false) {
    ownOnDraw(this);
    this.resumeResources();
    this._surfaceLight?.update();
    HD.info.surfaceLight = this._surfaceLight?.info ?? null;
    // (baked light, bake-light.js: its probes and light maps for this frame's colours, in the world's own numbers)
    // (baked for a round being played or got ready, not for a card in the feed; pics: how many pictures a material may read)
    if (this._baked && HD.baked !== false) { const g = gpuFor(this); this._baked.before(g, !baking && !speed.offscreen && (getready.warming || speed.playing()), g ? g.r?.backend?.device?.limits?.maxSampledTexturesPerShaderStage ?? 16 : R?.capabilities?.maxTextures); }
    else this._baked?.hide();
    if (this._groundPaint && !speed.offscreen) {
      if (this._onGpu === undefined) gpuFor(this);
      this._groundPaint.update(this.cam.position);
    }
    // City chose hidden poses at update time. A game may have moved its camera
    // in draw(). Check it here, before origin shifting, on either renderer.
    if (this._cityPoses?.size) {
      this.fit(w, h); this.cam.updateWorldMatrix(true, false);
      for (const reveal of this._cityPoses) reveal(this.cam);
    }
    // (far from the world's centre: drawn with every place worked out from near the camera, origin.js)
    const t0 = performance.now(), near = !baking && speed.offscreen ? false : originOn(this), t1 = performance.now();
    try { this.draw3d(c, w, h, baking); } finally { const t2 = performance.now(); if (near) originOff(this); if (!baking) HD.info.originMs = t1 - t0 + performance.now() - t2; }
  }
  /** render()'s own work. */
  draw3d(c, w, h, baking) {
    this.fit(w, h);
    if (this.faceLit?.person) aimFaceLight(this);
    const G = gpuFor(this);
    // the graphics chip was lost and a new one is on its way (gpu.js lostGPU): nothing is drawn meanwhile (on WebGL
    // every shader of the scene would be built for one frame, and then built again on the new chip). The app has
    // paused a round being played and covers it while the new chip catches up (src/main.js)
    if (!G && gpuMending()) { if (!baking && !HD.direct) { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height); c.restore(); } return; }
    const r = G ? G.r : renderer();
    if (r && this._drawR !== r) { if (this._drawR) this.newRenderer(); this._drawR = r; }
    // WebGPU's depth runs 0..1 and WebGL's -1..1, so the camera's projection differs. three switches it
    // only when the camera's own setting disagrees, and the SGSR 2 jitter puts back the matrix it saved
    // before, so a switch made inside the frame was undone (on WebGPU the near clip sat at twice its
    // distance: Long Shadow's rifle was cut away). Switch it here, before anything saves it.
    // The same for which way depth runs (gpu.js REVERSED: WebGPU keeps it reversed, 1 near to 0 far): three turns the
    // camera's projection round inside the frame the first time it draws with it, the jitter put the old one back,
    // and from then on three took the camera for turned. Until a game changed its field of view the depth test ran
    // backwards: the furthest thing won, so a valley drew as its far hills and the water under the land, with no
    // village and no people (Long Shadow's flyover). And a camera once turned stays turned if the view goes on to
    // WebGL (a lost chip), which three never turns back.
    const cs = G ? G.r.coordinateSystem : WebGLCoordinateSystem, rev = !!(G && G.r.reversedDepthBuffer);
    if (this.cam.coordinateSystem !== cs || this.cam.reversedDepth !== rev) { this.cam.coordinateSystem = cs; this.cam._reversedDepth = rev; this.cam.updateProjectionMatrix(); }
    if (!r) { c.fillStyle = this.scene.background ? '#' + this.scene.background.getHexString() : '#0b0f14'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = '600 12px Rubik, sans-serif'; c.textAlign = 'center'; c.fillText('This device cannot show 3D', w / 2, h / 2); return; }
    const now = performance.now();
    // where the frame goes: straight onto the card (moving the 3D canvas here first, which bakes the
    // last frame into the card it leaves), or copied into c
    // A card being added below the one on screen (speed.offscreen) gets a copied frame: it mustn't take
    // the 3D canvas, the quality tuning or a shader warm-up away from the game being played.
    const off = !baking && speed.offscreen;
    // A card being added below the one on screen: draw no 3D now, paint its picture in later, once its
    // shaders and textures are ready (drawing would stall the feed while they compile) and the feed is
    // still (a whole frame plus its copy, and the playing card's frame drawn again, landed mid-swipe)
    if (off) {
      if (speed.feedPics !== false && !waiting.has(c)) { waiting.add(c); (this.ready ? Promise.resolve() : this.prepare()).then(() => { waiting.delete(c); if (c.canvas.isConnected && host?.canvas !== c.canvas) bakeLater(this, c); }); }
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height); c.restore();
      return;
    }
    // (crowds keep their members' numbers as the last frame drew them, for the motion GSSR and motion blur read: gs.props.Crowd)
    { const posed = this.scene.userData.gsPosed; if (posed) for (const p of posed) p.frame(); }
    // (each is a whole frame of another card plus a copy: never while a round is played or the feed moves)
    if (!baking && !off) { this.drawnAt = now; liveView(this, now); if (bakes.length && !speed.playing() && !getready.warming && !speed.busy()) { const [v, bc] = bakes.shift(); if (bc.canvas.isConnected && host?.canvas !== bc.canvas) try { v.bake(bc, true); } catch (_) { /* best effort */ } } }   // (one a frame: several at once were one long stall)
    const direct = HD.direct && !baking && !off && !!c.canvas.parentNode && mount(r.domElement, c, this);
    if (!baking && !off) {
      if (Q.game !== speed.game) startGame(speed.game);
      // adaptive quality: first resolution, then tier (and frame rate)
      // (a round getting ready behind the loading screen, getready.js: its frames build what the round needs and say
      // nothing about how fast the phone draws, so none of them count; the measuring starts with the round)
      const gap = now - (Q.lastT || now); Q.lastT = now; if (getready.warming) { Q.sum = Q.cnt = Q.late = Q.gsum = Q.gcnt = 0; STEPS.off.warming++; } else adapt(gap); applyTier();
    }
    const T = tier();
    if (this.tierSeen !== HD.tier) { this.tierSeen = HD.tier; this.tierFn?.(T); }
    // (the lamp pool's dark lights as this tier keeps them, before anything is built for them: LampPool.rest)
    if (this.lampPool && !baking) { const LG = gpuFor(this); this.lampPool.rest(T, HD.tier, HD.manyLights !== false && !!LG?.r.gsClustered, !!LG); }
    if (!baking && !off) this.flashFrame(now);
    // The final picture (upscaler, last effects, the copy onto the card) is the screen's own size. On a big
    // screen (a foldable opened up) that's twice a phone's pixels and the resolution steps can't lighten it,
    // so once the game has had to step down (Q.lvl >= 1), it's also drawn at no more than OUT_PX and the
    // screen stretches it. A game keeping up is never touched on a phone; on a computer it always is.
    // And it is never more than twice the 3D's own size each way, less once it has stepped down itself (frameSizes).
    let fw = c.canvas.width, fh = c.canvas.height;
    const sized = !baking && !off && HD.scale == null && Q.force == null;
    if (sized) { Q.cw = fw; Q.ch = fh; }
    let pw = fw, ph = fh; const px = baking === 'small' ? Math.min(T.px, PIC_PX) : pxOf(HD.tier);
    if (sized) ({ pw, ph, fw, fh } = frameSizes(fw, fh, px, Q.lvl, Q.out, Q.lvl + Q.out > 0 || desktop));
    else { const q = HD.scale ?? Math.min(1, Math.sqrt(px / (pw * ph))) * HD.res; pw = Math.max(16, Math.round(pw * q)); ph = Math.max(16, Math.round(ph * q)); }
    // ...and only as big as the picture's own detail needs (detail-size.js; WebGPU with GSSR, HD.detailSize false: off): a
    // share of the size above, never under MIN_PX, nor blown up more than DS_MOST times each way. Only while GSSR is
    // already upscaling (the quality steps' size under DS_FROM of the final): at the final size it is the edge smoothing,
    // and going under that at all cost the village scene 5 to 6 dB however little (30.3 dB at .95 of the size, 30.6 at
    // .75), where once upscaling a smaller size cost it about half a dB more
    this._ds = null;
    if (sized && G && HD.detailSize !== false && DS.on && HD.upscale && !this.clearBg && (this.upscaler ?? HD.upscaler) === 'sgsr2' && pw < fw * DS_FROM) {
      const full = pw / fw, k = Math.min(1, Math.max(DS.use, Math.sqrt(MIN_PX / (pw * ph)), fw / (pw * DS_MOST)));
      if (k < 1) { pw = Math.max(16, Math.round(pw * k)); ph = Math.max(16, Math.round(ph * k)); }
      this._ds = { full, r: pw / fw, k };
    }
    if (!baking && !off) HD.info.detailSize = this._ds ? { k: this._ds.k, want: DS.k, db: DS.db } : null;
    if (!baking && !off) { HD.info.rw = pw; HD.info.rh = ph; HD.info.ow = fw; HD.info.oh = fh; }   // the 3D's own size and the final picture's (the frame lab's resolution counter)
    // The 3D is drawn at pw x ph (fewer pixels on big screens and when the phone struggles). Below the
    // screen's size, Snapdragon GSR 2 (sgsr2.js, temporal: jitters the camera and builds on the frames
    // before) or GSR 1 (sgsr.js, AR and SSR) upscales it to the full screen as the last pass (on WebGPU,
    // hd3d-gpu.js's TSL versions of both); HD.upscale = false shows the plain stretched picture instead (tests, comparisons).
    const up = HD.upscale && !baking && pw < fw * .95;
    // SGSR 2 also runs at full size, as anti-aliasing (grass and leaves stop shimmering); not for AR,
    // SSR (it draws the scene itself) or card pictures. On WebGPU it's hd3d-gpu.js's TSL version.
    const ssr = !G && !this.clearBg && T.ssr && this.reflectors.length > 0;
    const s2on = HD.upscale && !baking && !this.clearBg && !ssr && (this.upscaler ?? HD.upscaler) === 'sgsr2';
    const s2 = s2on && !G ? (P.sgsr2 ||= new SGSR2()) : null;
    this._s2gl = s2 ? [s2, r] : null;   // (tests: _cutSeen)
    const ow = up || s2on ? fw : pw, oh = up || s2on ? fh : ph;
    const cv = r.domElement; if (cv.width !== ow || cv.height !== oh) r.setSize(ow, oh, false);
    gridRoom(r, this);   // (before this view's first picture of any size: a small one for its card would set the lights' room)
    if (!baking && !off) speed.gpu = !!G;   // (the game on screen is drawn with WebGPU: the tour and the frame lab say so)
    autoDetail(this, now, !!(baking || off), ph);
    autoCopies(this, ph, now, !!(baking || off));
    if (this.occHid?.size) showAll(this);   // (nothing stays hidden between frames: see occludeStep)
    if (G) this.drawGPU(G, r, T, baking, off, now, (s2on || up) && { pw, fw, fh, s1: !s2on }, direct);
    else {
    if (this._tb) this.bounceGrid(null, null);   // (traced bounce light is WebGPU's: its grid leaves a WebGL frame's scene)
    if (this._tracer || this._lc) this.releaseTracer();
    if (!baking && !off) HD.info.lightCache = null;
    if (this._far) { this._far.dispose(); this._far = null; HD.info.far = null; }   // (and the far world's picture: WebGL draws it all live)
    gpuSwap(this, null);
    const cp = this.clearBg ? seeThrough(r, pw, ph) : chain(r, pw, ph); if (cp.cw !== pw || cp.ch !== ph) { cp.setSize(pw, ph); cp.cw = pw; cp.ch = ph; }
    if (up) { P.sgsr ||= new ShaderPass(SGSR); P.sgsr.uniforms.ViewportInfo.value = (P.sgsrV ||= new Vector4()).set(1 / pw, 1 / ph, pw, ph); }
    if (this.clearBg) cp.passes = up ? [P.arRender, P.arOut, P.sgsr] : [P.arRender, P.arOut];
    this.scene.environment = this.envFor(null); this.scene.environmentIntensity = this.envI;
    this.patchAir(); this.airUniforms();
    if (this.gi || this.rooms?.length) this.bakeExtras(null, r);
    this.holdNew(r, baking || off, now, this.clearBg ? null : cp.readBuffer);
    const pm = PROF.on ? mark() : -1;   // (the frame lab's CPU by part, prof.js)
    if (pm >= 0) enter('3D: detail'); detailShow(this); if (pm >= 0) leave(pm);
    const ls = this.lensStep(baking || off);   // (v.lens, lens.js)
    r.toneMappingExposure = this.exposure * this.eyeAt(baking || off) * (ls ? ls.exp : 1);
    if (this.clearBg) { P.arRender.scene = this.scene; P.arRender.camera = this.cam; } else { P.render.scene = P.ao.scene = this.scene; P.render.camera = P.ao.camera = this.cam; }
    // reflections (ultra, and only if the game marked shiny surfaces): SSR draws the scene itself
    if (ssr) {
      if (!P.ssr) {
        P.ssr = new SSRPass({ renderer: r, scene: this.scene, camera: this.cam, width: pw, height: ph, selects: [], groundReflector: null });
        const ro = P.ssr._renderOverride.bind(P.ssr);   // its normals picture: solid surfaces only (see seeThrough3d)
        P.ssr._renderOverride = (...a) => { const hid = []; hideSeeThrough(P.ssr.scene, hid); try { ro(...a); } finally { for (const o of hid) o.visible = true; } drawPosed(P.ssr.scene, a[0], P.ssr.camera, a[2], 'normal'); };
        const rm = P.ssr._renderMetalness.bind(P.ssr); P.ssr._renderMetalness = (...a) => { rm(...a); drawPosed(P.ssr.scene, a[0], P.ssr.camera, a[2], 'black'); };
        Object.assign(P.ssr, { thickness: .02, maxDistance: 8, opacity: .55, blur: true, fresnel: true, distanceAttenuation: true, bouncing: false, infiniteThick: false }); P.ssr.cw = pw; P.ssr.ch = ph;
      }
      P.ssr.scene = this.scene; P.ssr.camera = this.cam; P.ssr.selects = this.reflectors;
      if (P.ssr.cw !== pw || P.ssr.ch !== ph) { P.ssr.setSize(pw, ph); P.ssr.cw = pw; P.ssr.ch = ph; }
    }
    for (const cs of this.contacts) cs.update(r, this.scene, T.contact);
    this.syncDecals(null);
    if (this.decals.length && !baking && !off) this.tickDecals(Math.min(.1, (now - (this.decalT || now)) / 1000)); this.decalT = now;
    if (this._caustics?.length) for (const c of this._caustics) c.update();
    if (this.probes.length > 1) this.blendProbes();
    for (const p of this.parts) p.mat.uniforms.scale.value = ph / (2 * Math.tan(this.cam.fov * Math.PI / 360));
    if (!baking && !off) this.t += 1 / 60;
    if (!this.clearBg) {
      const F = P.final, aoK = T.ao * fxK('ao'), blK = T.bloom * fxK('bloom'); P.ao.enabled = T.ao > 0; if (T.ao > 0 && P.ao.scale !== aoK) { P.ao.scale = aoK; P.ao.setSize(P.ao.fw || pw, P.ao.fh || ph); }
      if (F.scale !== blK) { F.scale = blK; if (F.w) F.setSize(F.w, F.h); }   // (the effects ladder, FXS: the bloom's pictures smaller)
      if (!baking && !off) { fxFrame(); if (T.ao > 0) fxOn.add('ao'); if (this.bloom > 0 && T.bloom) fxOn.add('bloom'); }
      F.strength = this.bloom; F.setTone(this.tone); F.setLut(this.lutTex(), this.lutAmount); F.setFlare(this.bloom > 0 && T.bloom ? this.flareSet() : null); F.setStar(this.bloom > 0 && T.bloom ? this.starSet() : null); F.setDrops(this.drops.on ? this.drops : null); F.eyeView = baking || off ? null : this; F.setFxaa(!s2 && (!T.msaa || ssr));   // SGSR 2 smooths edges itself
      const film = this.filmSet(); F.setFilm(film && T.bloom ? film : film && { ...film, halation: 0, streaks: 0 });
      const u = F.final.uniforms, rx = this.reactions(now, baking || off); u.t.value = this.t % 10; u.hurt.value = this.hurt; u.pain.value = rx.pain; u.low.value = rx.low; u.beat.value = rx.beat; u.aimK.value = rx.aim; u.grain.value = HD.grain ?? .035 * (film ? film.grain : 1); u.oled.value = baking || off ? 0 : heat.oled() * OLED_MAX;
      const g = this.grade; u.gradeOn.value = g ? 1 : 0;
      if (g) { u.sat.value = g.saturation ?? 1; u.con.value = g.contrast ?? 1; toRGB(g.shadows, u.lo.value); toRGB(g.highlights, u.hi.value); }
      u.glare.value = 0;
      const shafts = this.shafts > 0 && T.shadow > 0;   // not on the lowest tier
      if (shafts) P.shafts ||= new ShaftsPass();
      if (P.shafts) P.shafts.amount = 0;
      if (this.glare > 0 || shafts) {
        const sd = this.sunDir(GV), cam = this.cam; GP.setFromMatrixPosition(cam.matrixWorld).addScaledVector(sd, 1000).project(cam);
        cam.getWorldDirection(GW);
        if (GW.dot(sd) > 0 && Math.abs(GP.x) < 1.6 && Math.abs(GP.y) < 1.6) {
          const seen = Math.min(1, (1.6 - Math.max(Math.abs(GP.x), Math.abs(GP.y))) * 2);
          u.sunUV.value.set(GP.x * .5 + .5, GP.y * .5 + .5); u.aspect.value = this.W / this.H; u.sunCol.value.copy(this.sun?.color || C_WARM);
          if (this.glare > 0) u.glare.value = this.glare * seen;
          if (shafts) { P.shafts.strength = Math.min(2, this.shafts); P.shafts.bright(this.shaftsAt ?? 1.1); P.shafts.aim(u.sunUV.value, this.W / this.H, seen, this.sun?.color || C_WARM); }
        }
      }
    }
    // extra effects a game added (gs.fx3d: outline, glitch, trails, depth of field, pixelate) go between the scene and the final pass
    if (!this.clearBg) {
      const dof = (this.focus || ls) && T.ao > 0 && P.ao.depthTexture ? (P.dof ||= new DofPass()) : null;
      if (dof) {
        const u = dof.mat.uniforms; u.tDepth.value = P.ao.depthTexture; u.cn.value = this.cam.near; u.cf.value = this.cam.far;
        // (v.lens: a real lens's blur, without WebGPU's bokeh discs; the autofocus read back as there)
        if (ls) { const mx = Math.max(.5, ls.max * ph); u.lens.value.set(0, 0, 0, mx); u.phys.value.set(ls.K * ph, ls.D, mx, 1); dof.view = this; dof.af = ls.afWant && !baking && !off ? ls : null; }
        else { const f = this.focus; u.lens.value.set(f.at ?? 50, f.range ?? 2, f.depth ?? .5, (f.blur ?? 6) * ph / 640); u.phys.value.w = 0; dof.af = null; }
      }
      // volumetric light (v.beams) and motion blur (v.motionBlur): before and after the depth of field
      const bm = this.beams && T.ao > 0 && T.shadow > 0 && P.ao.depthTexture ? beamsFrame(this) : null;
      const beams = bm ? (P.beams ||= new BeamsPass()) : null; if (beams) beams.aim(bm, P.ao.depthTexture, this.cam);
      const mbm = blurFrame(this, lastView !== this || this._cut);
      const mb = mbm && T.ao > 0 && P.ao.depthTexture ? (P.mb ||= new BlurPass()) : null; if (mb) mb.aim(mbm, P.ao.depthTexture, this.cam);
      const ex = this._ex ||= []; ex.length = 0;
      if (beams) ex.push(beams); if (dof) ex.push(dof); if (mb) ex.push(mb);
      if (this.extras) for (let i = 0; i < this.extras.length; i++) if (this.extras[i]) ex.push(this.extras[i]);
      const first = ssr ? P.ssr : P.render;
      const sh = P.shafts && P.shafts.amount > 0 ? P.shafts : null;
      if (sh && (sh.cw !== pw || sh.ch !== ph)) { sh.setSize(pw, ph); sh.cw = pw; sh.ch = ph; }
      // SGSR 2 reads the scene's depth straight after it's drawn
      const passes = this._passes ||= []; passes.length = 0;
      passes.push(first);
      // (its see-through mask, drawn straight after the scene: sgsr2.js SeePass)
      if (s2 && HD.seeMask !== false) { s2.seePass.scene = this.scene; s2.seePass.camera = this.cam; passes.push(s2.seePass); }
      if (s2) passes.push(s2.convertPass);
      passes.push(P.ao);
      for (let i = 0; i < ex.length; i++) passes.push(ex[i]);
      if (sh) passes.push(sh);
      passes.push(P.final);
      if (s2) passes.push(s2.upscalePass); else if (up) passes.push(P.sgsr);
      cp.passes = passes;
      P.final.needsSwap = up || !!s2;   // the final pass writes into the next buffer only when SGSR reads it
      for (let i = 0; i < ex.length; i++) { const p = ex[i]; if (p.cw !== pw || p.ch !== ph) { p.setSize(pw, ph); p.cw = pw; p.ch = ph; } }
    }
    // Fade twins use the same shadow setting as their source. Forget their old
    // keys on a switch so hidden models and their transitions are both ready.
    if (!off && this.warmShadow != null && this.warmShadow !== (T.shadow > 0)) {
      this.shSeen?.clear();
      this.warmed = false;
    }
    if (!this.warmed && !off) { this.warmOn(null); this.warmCount = countAll(this.scene); }
    // under the loading screen (getready.js) the round's first update() runs after the first frames: what it made
    // (a hidden marker, a burst's particles) is warmed too, as the WebGPU path's buildAhead does, or its shader is
    // built mid-round the first time it shows. And the occlusion pass's own shader (made the first time it wakes,
    // seconds in: a hitch then)
    else if (getready.warming && !off) { const n = countAll(this.scene); if (n !== this.warmCount) { this.warmCount = n; this.warmNew(r); } }
    if (!off && HD.occlude !== false && this.autoOcclude !== false) (P.occ ||= new DepthMeter()).warm(r);
    // shadows: redraw the maps only when a shadow caster or a shadow light moved (or the tier, view or map changed)
    this.scene.updateMatrixWorld();
    if (!baking && !off) { autoLod(this, r.domElement.height); autoBatch(this, now); }
    // what is hidden behind other things this frame (a card's picture is drawn whole), and this frame's depth read back for the frames to come
    if (pm >= 0) enter('3D: occlusion');
    P.occ?.poll();
    const occJob = baking || off ? (DETAIL.occ = null) : this.occludeStep(!this.clearBg && !ssr, pw, ph);
    if (pm >= 0) leave(pm);
    if (HD.occludeShow) DETAIL.occ = null;
    if (occJob) { occJob.pad = s2 || T.msaa ? 1 : 0; (P.occ ||= new DepthMeter()).job = occJob; cp.passes.splice(1, 0, P.occ); }
    r.shadowMap.enabled = T.shadow > 0;
    let shadows = false; const cut = lastView !== this || this._cut; this._cut = false;
    if (T.shadow > 0 && this.shadowLights(lastView !== this)) r.shadowMap.needsUpdate = shadows = true;
    if (shadows && !baking && !off) HD.info.shDraws = (HD.info.shDraws || 0) + 1;
    lastView = this; if (TEST) window.__hdView = this;
    r.info.autoReset = false; r.info.reset();
    const mwa = this.scene.matrixWorldAutoUpdate; this.scene.matrixWorldAutoUpdate = false;   // already updated above
    if (s2) { s2.tuned = HD.sgsrTune !== false; s2.fsr = HD.sgsrFsr || null; s2.net = HD.gssrNet === true ? null : netFor(HD.gssrNet); HD.info.gssrNet = s2.net ? s2.net.id : ''; s2.begin(this.cam, pw, ph, fw, fh, this, now, cut); }   // the camera's move and this frame's jitter
    if (pm >= 0) enter('3D: puddle mirror'); this.mirrorStep(G, r, T, pw, ph, baking || off); if (pm >= 0) leave(pm);
    if (!baking && !off && !HD.occludeShow) hideNow(this);
    if (pm >= 0) enter('3D: drawing');   // (on WebGL the shadow maps are drawn in here too)
    fadeOn(this, null, r, !!s2, baking || off);   // (things changing detail level: drawn dithered, lod-fade.js)
    try { cp.render(); } finally { showAll(this); lodBack(this); fadeBack(this); this.scene.matrixWorldAutoUpdate = mwa; s2?.end(this.cam); if (pm >= 0) leave(pm); }
    HD.info.see = s2 && HD.seeMask !== false ? s2.seePass.drawn : 0;   // (how many see-through things GSSR's mask drew, sgsr2.js SeePass)
    if (!baking && !off) { HD.info.calls = r.info.render.calls; HD.info.tris = r.info.render.triangles; (this.drew ||= [0, 0])[0] = HD.info.tris; this.drew[1] = HD.info.calls; HD.info.cpu = performance.now() - now; HD.info.shadows = shadows; HD.info.upscaled = s2 ? 'sgsr2' : up && 'sgsr1'; HD.info.backend = 'webgl'; HD.info.ssgi = HD.info.cascades = HD.info.bounce = null; HD.info.hdr = false; HD.info.webgl = this._gpuWhy || ''; HD.info.detail = detailStats; HD.info.trace = null; HD.info.half = ''; HD.info.refl = ssr ? 'screen' : ''; }
    }
    if (direct) { flushGPU('frame'); c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height); c.restore(); return; }   // (the frame's passes go to the chip now, together: submit.js)
    c.save(); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    if (baking) { c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'destination-over'; copyFrame(r, c, 0, 0, ow, oh, 0, 0, c.canvas.width, c.canvas.height); }
    else copyFrame(r, c, 0, 0, ow, oh, 0, 0, w, h);
    c.restore();
  }
}

/* ---------- WebGPU (gpu.js, hd3d-gpu.js) ---------- */
const REFL_FULL = { scale: 1 }, REFL_HALF = { scale: .5 };
// A view draws on WebGPU when the player switched it on, it's ready, and everything in the view has a
// WebGPU version so far. Anything else keeps the view on WebGL: game effects (gs.fx3d), GPU particles,
// contact shadows, reflections, sun shafts, light probes, a sky's own reflections, cloud shadows and
// rain on the air, and any material with its own shader (ShaderMaterial or a shader patch that isn't
// one of the kit's ported look effects). docs/webgpu-move.md lists what's left to port.
const PORTED_LOOKS = new Set(['air', 'pulse', 'ground', 'hills', 'rock', 'leaves', 'fronds', 'meadow', 'room', 'flow', 'lava', 'sea']);
PORTED_LOOKS.add('sdf');   // gs.fx3d's 3D text (text3d.js)
PORTED_LOOKS.add('crowd');   // gs.props.Crowd (crowd.js, crowd-gpu.js)
PORTED_LOOKS.add('rooms');   // gs.city's rooms behind the windows (city-rooms.js, city-gpu.js)
PORTED_LOOKS.add('carpaint').add('carglass');   // gs.models.vehicle's paint and glass (models/vehicle-looks.js, models/vehicle-gpu.js)
PORTED_LOOKS.add('groundpaint');   // gs.city's ground paint (ground-paint.js, ground-paint-gpu.js)
PORTED_LOOKS.add('thinglass');   // pbr glass: { thin: true } (THIN_GLASS; hd3d-gpu.js gpuLooks.thinglass)
PORTED_LOOKS.add('relief').add('sink');   // real bumps on a gs.outdoors Land near the camera (ground-relief.js, ground-relief-gpu.js)
PORTED_LOOKS.add('grating');   // pbr grating: scratch glints (hd3d-gpu-grating.js; a phone keeps the plain shine where its spec says phones: false)
// kit ShaderMaterials with a node material twin (hd3d-gpu.js gpuMaterials; material.userData.gsGpu)
const GPU_TWINS = new Set(['skyDome']);
// (gs.props' InstancedMesh2 puts a material's own onBeforeCompile back as an own property after each draw: not a shader of its own)
const BASE_OBC = Object.getPrototypeOf(MeshBasicMaterial.prototype).onBeforeCompile;
function materialFits(m) {
  if (!m) return true;
  if (m.isShaderMaterial || m.isRawShaderMaterial) return GPU_TWINS.has(m.userData.gsGpu);
  if (Object.hasOwn(m, 'onBeforeCompile') && m.onBeforeCompile !== BASE_OBC) { const l = looksOf(m); return l.length > 0 && l.every(n => PORTED_LOOKS.has(n)); }
  return true;
}
/** '' if every part of this view has a WebGPU version, else what keeps it on WebGL (HD.info.webgl). */
export function gpuFits(v) {
  if (steered().webgpu === false) return 'the steering list (' + (steered().rules.join(', ') || 'this game') + ')';
  const T = tier();
  // (gs.fx3d's own effects have WebGPU versions, hd3d-gpu-fx.js; a pass a game made itself hasn't)
  if (v.extras?.some(p => !p.gsFx)) return 'a screen effect of the game\'s own';
  if (v.env && !v.envSrc) return 'sky reflections (a texture of its own)';
  let why = '';
  // (every frame: no array is made per thing, so the walk leaves no garbage behind)
  const no = (o, m) => { why = `a material with its own shader (${m.type}${o.name ? ' on ' + o.name : ''})`; };
  eachThing(v.scene, o => {
    const ms = o.material; if (why || !ms || o.userData.gsTwin) return;
    if (!Array.isArray(ms)) { if (!materialFits(ms)) no(o, ms); return; }
    for (let i = 0; i < ms.length; i++) if (!materialFits(ms[i])) { no(o, ms[i]); break; }
  });
  return why;
}
// asked every frame (a quick walk over the scene), so a game that adds an effect mid-round moves back to WebGL before it draws
function gpuFor(v) {
  const G = webgpu(); if (!G) { v._onGpu = false; return null; }
  v._gpuWhy = gpuFits(v);
  // a material the air hasn't been laid on yet (instanced grass, with its library's own hook) reads as a
  // shader of its own: lay the air on first and ask again, or the view's first frame went to WebGL (every
  // WebGL shader built for one frame) before it moved to WebGPU
  if (v._gpuWhy && v._air && v._gpuWhy.startsWith('a material')) { v.patchAir(true); v._gpuWhy = gpuFits(v); }
  v._onGpu = !v._gpuWhy;
  return v._gpuWhy ? null : G;
}
// swap each view's parts between their WebGL and WebGPU versions (particles: points or sprites)
const gpuLooked = new WeakSet(), gpuTwins = new WeakMap(), gpuLists = new WeakMap(), sunRoles = new WeakMap();
const SM_P = new Vector3(), FLASH_P = new Vector3();   // (sunMaskFrame, flashFrame)
function lampCamera(v, out) {
  const p = v.cam.getWorldPosition(out);
  return (ORIGIN.x || ORIGIN.z) && inScene(v.cam, v.scene) ? p.add(ORIGIN) : p;
}
// kit ShaderMaterials (GPU_TWINS) swapped for their node material twin on WebGPU, and back
// A twin can have a close-up version (gs.models materials: the recipe worked out per pixel, fading to the
// baked look pixel by pixel as the textures get fine enough): drawn while the thing is within its distance
// of the camera, once its shader for that kind of mesh has built in the background. Until then the far
// look goes on being drawn, and the close-up one is marked as built for the view when it comes in (seen:
// the view's holdNew set), so walking up to a wall, or standing on a floor, never hides it while a shader
// builds. (holdNew took the swap for a new thing appearing and hid it for a few frames; the upscaler then
// took half a second to bring it back.)
const GPU_CULL_MIN = 2000;   // copies in one gs.props set before the chip picks them (HD.gpuCull 'auto'): below it the CPU's list is quick
// Shaders built ahead on WebGPU, one build at a time for each renderer. three.js keeps its place in a
// build in one field of the renderer, so two builds running at once trip over each other: one of them
// throws, the renderer's count of nested renders is left one too high, every render after that starts on
// a fresh set of render states, and builds still waiting make pipelines for a depth picture that has
// gone ("Async render pipeline creation failed"). A build waits its turn, so `around` (optional) sets
// up what it needs when it starts (which picture, which material) and puts it back: around(go) => go().
// A build of one thing's shaders takes the thing as three would draw it when the build's turn comes: one that
// is hidden, off the camera's layer or out of its view by then is left out, the build ends at once with
// nothing made, and the thing was marked as built: its shader was then made in the frame it first drew
// (a wall behind the player is as near as one in front, so this was the usual case for close-up shaders).
// So while three takes it (the part of the build inside the call) the thing is shown, on the camera's layer
// and not left out for being out of view.
function inReach(o, go) {
  const lm = o.layers.mask, vis = o.visible, cull = o.frustumCulled;
  try { o.layers.mask = lm | 1; o.visible = true; o.frustumCulled = false; return go(); } finally { o.layers.mask = lm; o.visible = vis; o.frustumCulled = cull; }
}
// view: the view the build is for. Its shaders are built for the picture its scene is drawn into (GpuChain.buildFor),
// as that stands when the build's turn comes.
// r.gsBuilding: builds waiting their turn or running on this renderer (a loading screen waits for none).
// (said, not swallowed: a build that fails leaves its shaders to be made in the frames, which looks like nothing but a stutter)
const buildFailed = e => { console.warn('3D: a background shader build failed', e); };
const CANCELLED = Symbol('view freed');
function compileGPU(r, o, cam, scene, around = null, view = null) {
  const epoch = view?._shaderEpoch;
  // (a build that waited its turn on a renderer whose graphics chip has since been lost, gpu.js: nothing to build it on)
  const go = () => { hideSets(o); return forPass(r, view, () => r.compileAsync(o, cam, scene)); };
  const p = (r.gsCompiling || Promise.resolve()).then(async () => {
    if (r._isDeviceLost || view?._shaderEpoch !== epoch) return CANCELLED;
    // Let three restore its own state on an in-flight build. Its result cannot mark a reused view ready.
    await (around ? around(go) : go());
    if (view?._shaderEpoch !== epoch) return CANCELLED;
  });
  const done = () => { r.gsBuilding--; };
  r.gsBuilding = (r.gsBuilding || 0) + 1; p.then(done, done);
  r.gsCompiling = p.catch(() => {});
  return p;
}
// The rest of a scene's shaders (v.buildAhead): what a frame has not drawn yet. A thing three would not build
// as the scene stands is one that is hidden (a muzzle flash, the next room), behind the camera or out of its
// view, and each of those used to build its shader in the frame it first showed. AHEAD_MS: the time a frame
// gives to starting such builds (making a shader's text is work on the main thread; the pipeline is the driver's).
const AHEAD_MS = 3;
// ...and for its shadow alone: that, or a thing only shadows draw (a person's shadow body, scene-list.js BODY_LAYER)
const casterFits = o => aheadFits(o) || (o.layers.mask & ~(SH_BITS | HOLD_BIT | OCC_BIT | PRE_BIT)) === BODY_BIT;
function aheadFits(o) {
  if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.material || !o.geometry) return false;
  if (o.isInstancedMesh2 || o._parentLOD || o.userData.gsTwin?.isInstancedMesh2) return false;   // (sets of copies are their library's to draw: gpuSwap, hideSets)
  // (room for none: a buffer of no size, which WebGPU won't bind. One with room but none shown yet, a flock that only
  // takes off at the first shot, is built: three builds its shader and pipeline whatever its count, and draws nothing)
  if (o.isInstancedMesh && !o.instanceMatrix?.count) return false;
  const lm = o.layers.mask & ~(SH_BITS | HOLD_BIT | OCC_BIT);
  return lm === 1 || lm === 0;   // (0: held back or hidden for this frame alone; the batch layer and a game's own layers are never drawn by the view's camera as they are)
}
// Runs a build (go: r.compileAsync) with the renderer set to the view's scene pass's layout, and sets it back.
// three's build goes on after its call returns, a thing at a time. For each thing it sets the renderer to
// the picture and outputs (MRT) the build began with, and afterwards "back" to those same two, taking it
// that its caller keeps them set until the whole build is done. Ours can't: frames are drawn meanwhile.
// Left so, the next frame drew the screen's picture into the stand-in with the pass's outputs (and with the
// pass's own picture in the stand-in's place, into the picture it was reading, which WebGPU refuses: why
// builds used to be made for the screen). So each thing's note of what to go back to is set here, as three
// writes it, to what the renderer had before the build.
function forPass(r, view, go) {
  const make = r._createObjectPipeline, pic = view?._gpuChain?.r === r && typeof make === 'function' && '_compilationPromises' in r ? view._gpuChain.buildFor() : null;
  gridRoom(r, view);
  if (!pic) return go();
  const rt0 = r.getRenderTarget(), m0 = r.getMRT();
  r._createObjectPipeline = function (...a) {
    const list = this._compilationPromises, n = list ? list.length : 0;
    make.apply(this, a);
    if (list) for (let i = n; i < list.length; i++) { const st = list[i].precompilationState; if (st) { st.outputRenderTarget = rt0; st.outputMRT = m0; } }
  };
  // (and whether there is a depth picture: three's frames take that from the picture drawn into, its builds from the
  // renderer's own setting, which is the screen's: none, gpu.js SCREEN_DEPTH. Left so, every shader made ahead was
  // made for a pass with no depth picture, and made again, in the frame, the first time it was drawn)
  const d0 = r.depth, s0 = r.stencil;
  try { r.setRenderTarget(pic.rt); r.setMRT(pic.mrt); r.depth = pic.rt.depthBuffer !== false; r.stencil = pic.rt.stencilBuffer === true; return go(); }
  finally { delete r._createObjectPipeline; r.setRenderTarget(rt0); r.setMRT(m0); r.depth = d0; r.stencil = s0; }
}
// three's clustered lights (hd3d-gpu.js manyLights) keep, for each cell of a grid laid over the picture, a list
// of the lamps that reach it, and the room for those lists is made for the first picture the grid meets, with
// half as much again to spare. A picture that needs more makes the lists anew, which gives the scene's lights
// a new key: every lit shader's text written until then is thrown away and written again in the frames (10 to
// 28 ms each on the build machine, for a village of houses). The first picture is often a small one: a build's
// 4 x 4 stand-in, a canvas nothing has sized yet, a card's small picture. So before a view's first build or frame the grid is given
// room for the most pixels a frame of this tier can have. (The kit's shadow maps keep away from it: KitLighting.)
const gridAsked = new WeakMap();
// The world's centre moved along with the camera (origin.js). While a view draws, the scene's matrixWorld is a
// step back by the view's centre, so every world matrix on the chip is worked out from near the camera (in
// JavaScript's 64-bit numbers, before it goes to the chip as 32-bit ones), and put back afterwards: nothing in the
// game or the kits sees anything but the world's own numbers. Things whose world matrix nothing works out
// (matrixWorldAutoUpdate off), and a light's target that isn't in the scene (three only reads its matrix, which
// is whatever the last updateMatrixWorld() made it), are stepped back and forward by hand; such a target is held
// under the scene for the frame, so anything that works its matrix out again then puts it near the centre too.
const OP = new Vector3();
function originOn(v) {
  const at = v.origin ||= new Vector3(), cam = v.cam;
  const p = !cam.parent || cam.parent === v.scene ? cam.position : cam.getWorldPosition(OP);
  if (originFollow(at, p, ORIGIN_SET)) {
    // a frame drawn about a new centre: the pictures kept from before (the upscaler's, motion blur's) were drawn about the
    // old one, so they start again; shadow maps are worked out again by themselves (their lights' places changed)
    v._cut = true; v.originMoves = (v.originMoves || 0) + 1;
  }
  ORIGIN.copy(at); HD.info.origin = at.x || at.z ? [at.x, at.z] : null;
  if (!at.x && !at.z) return false;
  const S = v.scene, orph = v._orphans ||= [], sky = v._skyLights ||= [], grids = v._grids ||= [];
  orph.length = sky.length = grids.length = 0;
  if (!cam.parent) { S.add(cam); v._camIn = true; }   // (a camera taken out of the scene, by scene.clear(): drawn about the same centre as the rest)
  S.traverse(o => {
    if (o === S || o.userData.gsMerged) return;   // props-merge sends each copy in drawing coordinates
    if (o.isSkinnedMesh) poseOrigin(o);
    if (o.isHemisphereLight) { sky.push(o); if (o.matrixWorldAutoUpdate) skyShift(o, at.x, at.z); return; }
    // bounce light (v.bounce: three's LightProbeGrid): its box is kept from where it is, not from its matrices
    if (o.isLightProbeGrid && o.boundingBox) { grids.push(o); const b = o.boundingBox; b.min.x -= at.x; b.max.x -= at.x; b.min.z -= at.z; b.max.z -= at.z; }
    if (!o.matrixWorldAutoUpdate) { const m = o.matrixWorld.elements; m[12] -= at.x; m[14] -= at.z; }
    const t = o.target; if (t?.isObject3D && !t.parent && o.isLight) orph.push(t);
  });
  v._worldAutoWas = S.matrixWorldAutoUpdate;
  S.updateMatrix(); S.matrixWorld.makeTranslation(-at.x, 0, -at.z).multiply(S.matrix);
  S.matrixWorldAutoUpdate = false; S.updateMatrixWorld(true);
  for (const t of orph) { t.parent = S; const m = t.matrixWorld.elements; m[12] -= at.x; m[14] -= at.z; }
  return true;
}
// A sky light (HemisphereLight) is a direction, not a place: three takes which way is up for it from where it is, as seen
// from the centre, so it is drawn where it is in the world's own numbers (moved with the rest, a sky light 1 m up would be
// 768 m off to one side and nearly level, and the ground under it went dark). It is moved the other way by as much while
// the view draws (its parents are taken to be neither turned nor scaled: a sky light is the scene's own, or in a group)
function skyShift(o, x, z) {
  if (o.matrixAutoUpdate) { o.position.x += x; o.position.z += z; o.updateMatrix(); } else { const e = o.matrix.elements; e[12] += x; e[14] += z; }
}
function originOff(v) {
  const at = v.origin, S = v.scene, x = at.x, z = at.z;
  S.matrixWorldAutoUpdate = v._worldAutoWas; S.matrixWorld.copy(S.matrix);
  S.traverse(o => {
    if (o === S || o.userData.gsMerged) return;
    const m = o.matrixWorld.elements; m[12] += x; m[14] += z;
    if (o.isCamera) o.matrixWorldInverse.copy(o.matrixWorld).invert();
    else if (o.isSkinnedMesh && o.bindMode === 'attached') o.bindMatrixInverse.copy(o.matrixWorld).invert();
  });
  for (const t of v._orphans) { if (t.parent === S) { t.parent = null; const m = t.matrixWorld.elements; m[12] += x; m[14] += z; } }
  for (const o of v._skyLights) { const m = o.matrixWorld.elements; m[12] -= x; m[14] -= z; if (o.matrixWorldAutoUpdate) skyShift(o, -x, -z); }   // (it was where it is all along)
  for (const o of v._grids) { const b = o.boundingBox; b.min.x += x; b.max.x += x; b.min.z += z; b.max.z += z; }
  if (v._camIn) { v._camIn = false; if (v.cam.parent === S) S.remove(v.cam); }
  v._orphans.length = v._skyLights.length = v._grids.length = 0; ORIGIN.set(0, 0, 0);
}

function gridRoom(r, view) {
  const n = r.gsClustered && view?.scene?.isScene ? r.lighting.getNode(view.scene) : null;
  if (!n?.isClusteredLightsNode) return;
  const cv = r.domElement, px = Math.max(HD.scale != null ? Math.max(cv.width * cv.height, 16384) : pxOf(HD.tier), view.gsGridPx || 0);   // (gsGridPx: a picture drawn before the pass with the same lights, gs.hd Mirror's)
  if ((gridAsked.get(n) || 0) >= px) return;
  gridAsked.set(n, px);
  const side = Math.ceil(Math.sqrt(px)); n.setSize(side, side);
}
// A set of copies (gs.props) is WebGL's to draw, through its library's own hooks: on WebGPU its plain twins
// draw (gpuSwap). One made since the view's last frame (a game building its level between two frames, a card
// still loading) is still showing when a build that waited its turn starts. three then ran the library's
// hook on it, which threw with the set's material left patched: the view took that for a shader of the
// game's own and went back to WebGL, where the patched material called itself until the stack ran out. So a
// build hides them first, as the next frame's gpuSwap() would (it makes their twins, or shows them again on WebGL).
function hideSets(root) {
  root.traverseVisible(o => {
    if (!o.isInstancedMesh2 || o._parentLOD) return;
    const ud = o.userData; if (!ud.gpuHid) { ud.gpuHid = true; ud.gpuWasVisible = true; }
    o.visible = false;
  });
}
const NEAR_S = new Sphere(), NEAR_B = new Box3(), nearBusy = new WeakSet(), CW = new Vector3();   // (CW: the camera where the frame's matrices put it)
// within d of the camera: the mesh's sphere first (cheap), then its box (a wide floor's sphere reaches far above it)
function closeTo(o, at, d) {
  const g = o.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (NEAR_S.copy(g.boundingSphere).applyMatrix4(o.matrixWorld).distanceToPoint(at) >= d) return false;
  if (!g.boundingBox) g.computeBoundingBox();
  return NEAR_B.copy(g.boundingBox).applyMatrix4(o.matrixWorld).distanceToPoint(at) < d;
}
// a material's WebGPU twin, made once for a renderer
function twinOf(gl, G, o, air) {
  let tw = gpuTwins.get(gl);
  if (tw?.r !== G.r) {
    gpuTwins.set(gl, tw = { r: G.r, m: G.fx.gpuMaterials[gl.userData.gsGpu](gl), built: new Set(), building: new Set() });
    // (with the air on they get wet in the rain as plain materials do: AIR_WET, before their shaders are built)
    // (a person's skin and clothes: wet, muddy, dusty and snowy by person.grime as well as the weather, hd3d-gpu.js grime)
    if (gl.userData.grime && tw.m.isMeshStandardNodeMaterial) G.fx.grime(tw.m, gl.userData.grime, o, AIR, gl.fog !== false ? air : null);
    else if (air && gl.isMeshStandardMaterial && gl.fog !== false) for (const t of [tw.m, tw.m.userData.gsNear]) if (t?.isMeshStandardNodeMaterial) G.fx.gpuWet(t, o, AIR, noSettle(gl, o), noiseTex(), !!air.world);
    // (scratch glints on a twin too: a brushed steel recipe, pbr's grating with depth)
    if (looksOf(gl).includes('grating')) for (const t of [tw.m, tw.m.userData.gsNear]) if (t?.isMeshStandardNodeMaterial) G.fx.gpuLooks.grating(t, lookSpec(gl, 'grating'));
  }
  return tw;
}
function swapTwins(scene, G, cam = null, seen = null, air = null, view = null) {   // (air: the view's air settings, if it has the air on; view: whose pass close-up shaders are built for)
  scene.traverse(o => { if (o.isMesh) swapOne(o, scene, G, cam, seen, air, view); });
}
const anyGpu = ms => { for (let i = 0; i < ms.length; i++) if (ms[i]?.userData?.gsGpu) return true; return false; };   // (a loop, not some(): a closure for each mesh each frame)
function swapOne(o, scene, G, cam, seen, air, view) {
  {
    const gl = o.userData.gsGlMat || o.material;
    if (Array.isArray(gl)) {
      // a mesh in several materials (a sculpted person: skin, eyes, cloth, leather...): each drawn as its own twin where it has one
      // (skin that light soaks through, a recipe's own textures). No close-up versions here: those are built for one material a mesh.
      if (!anyGpu(gl)) return;
      if (G) {
        let list = gpuLists.get(gl);
        if (list?.r !== G.r) gpuLists.set(gl, list = { r: G.r, m: gl.map(m => m?.userData?.gsGpu ? twinOf(m, G, o, air).m : m) });
        o.userData.gsGlMat = gl; o.material = list.m;
      } else if (o.userData.gsGlMat) { o.material = gl; delete o.userData.gsGlMat; }
      return;
    }
    if (!gl?.userData?.gsGpu) return;
    if (G) {
      const tw = twinOf(gl, G, o, air);
      o.userData.gsGlMat = gl;
      const near = tw.m.userData.gsNear;
      let use = tw.m;
      if (near && cam && !o.isInstancedMesh && HD.closeUp !== false && closeTo(o, CW.setFromMatrixPosition(cam.matrixWorld), tw.m.userData.gsNearDist)) {
        const k = shaderKeyAs(o, near);   // (a shader for each kind of mesh the material is on)
        // The opening frame queue can compile the close material directly
        // for visible meshes. Avoid building both variants in series.
        if (view?.warmVisibleFirst && (getready.warming || o.material === near) && G.r.gsNoWait && HD.hold !== false && HD.noWait !== false) {
          use = near;
        } else if (tw.built.has(k)) { use = near; seen?.add(k); }
        else if (!tw.building.has(k) && !nearBusy.has(G.r)) {
          // one close-up build at a time per renderer: many at once can stall the graphics chip (and a
          // phone's frame) while they all compile; a build that never settles frees the queue after 4 s
          tw.building.add(k); nearBusy.add(G.r);
          const done = () => { nearBusy.delete(G.r); clearTimeout(cap); }, cap = setTimeout(done, 4000);
          const withNear = go => { const keep = o.material; o.material = near; try { return inReach(o, go); } finally { o.material = keep; } };
          compileGPU(G.r, o, cam, scene, withNear, view).then(result => { if (result === CANCELLED) tw.building.delete(k); else tw.built.add(k); done(); }, done);   // (a build that fails: it stays far)
        }
      }
      o.material = use;
    } else if (o.userData.gsGlMat) { o.material = gl; delete o.userData.gsGlMat; }
  }
}
// Set the nodes before three turns a material into its node material. With
// air on, lit standard materials also get wet in the rain (AIR_WET).
function gpuLook(v, G, o, m) {
  if (!m || gpuLooked.has(m) || m.isNodeMaterial) return;
  gpuLooked.add(m);
  for (const n of looksOf(m)) G.fx.gpuLooks[n]?.(m, lookSpec(m, n), o, tier());
  if (seeThrough3d(o)) G.fx.noAO(m);
  if (v._air && m.isMeshStandardMaterial && m.fog !== false) G.fx.gpuWet(m, o, AIR, noSettle(m, o), noiseTex(), !!v._air.world);
}
// One walk over everything in the scene, hidden things too, does all of this for each thing (each used to be a
// walk of its own, six a frame on WebGPU with the two in drawGPU that now read v.suns and v.sets: a scene
// that keeps thousands of things switched off, a pool, the other half of a level, paid for them all six times).
function gpuSwap(v, G) {
  const suns = v.suns ||= [];
  if (G) v._everGpu = true;
  else if (!v._everGpu) {
    const T = thingsOf(v.scene);
    if (v._sunsT !== T) {
      v._sunsT = T;
      suns.length = 0;
      for (let i = 0; i < T.length; i++) if (T[i].isDirectionalLight) suns.push(T[i]);
    }
    if (v.sims?.length) {
      const chipMs = HD.info.gpuMs, frameMs = 1000 / (Q.game ? fpsFor(Q.game) : 60);
      for (const s of v.sims) s.gpuStep(null, chipMs, frameMs);
    }
    return;
  }
  v._sunsT = null;
  if (!G && v.merged?.size) { for (const M of v.merged.values()) M.dispose(); v.merged.clear(); }   // (drawn with WebGL again: the sets draw themselves)
  const seen = G ? v.shSeen ||= new Set() : null, props = v.sets ||= []; props.length = suns.length = 0;
  if (AREA_LTC && G && !AREA_GPU) { G.fx.areaLTC(AREA_LTC); AREA_GPU = true; }   // area lights' tables for WebGPU (panel)
  // shadow maps: each renderer keeps its own. WebGL drew into WebGPU's map when it found one on the light
  // (and the other way round), which made WebGPU remake it in the middle of a frame that still used it:
  // that frame was lost, and every frame after it while the old one stayed bound
  // skeletons: WebGL pads a skeleton's bone matrices out to a square texture (15 bones: 16 matrices),
  // which overflows the bone buffer WebGPU made for the real count. Back on WebGPU they're cut back to
  // the bones (WebGL pads them again when it next needs its texture)
  const lightOrBones = o => {
    const sk = G && o.isSkinnedMesh && o.skeleton;
    if (sk?.boneTexture) { const n = sk.bones.length * 16; sk.boneTexture.dispose(); sk.boneTexture = null; if (sk.boneMatrices.length !== n) sk.boneMatrices = sk.boneMatrices.slice(0, n); }
    // the sun lights' part in cloud shadows and the near shadow cascade (hd3d-gpu.js gpuSunLight; drawGPU sets which part each frame), there before their shaders are built
    if (o.isDirectionalLight) { suns.push(o); if (G && !sunRoles.has(o)) sunRoles.set(o, G.fx.gpuSunLight(o, AIR, noiseTex())); }
    const sh = o.isLight && o.shadow;
    // (each spot and sun light gets a shadow node the still/moving split can drive, before its shaders are built)
    if (G && sh && o.gsSoft && o.isDirectionalLight && !sh.filterNode) sh.filterNode = G.fx.pcss(o);   // (sun().softShadows)
    if (G && sh && !o.isPointLight && sh.shadowNode === undefined) sh.shadowNode = G.fx.splitShadowNode(o);
    if (!sh?.map) return;
    if (sh.gsCache && !!G !== !sh.gsCache.isWebGLRenderTarget) { sh.gsCache.dispose(); sh.gsCache = null; }   // (a copy belongs to the renderer that made it)
    if (G) { if (sh.map.isWebGLRenderTarget) { sh.map.dispose(); sh.map = sh.gpuMap || null; sh.needsUpdate = true; } }
    else if (!sh.map.isWebGLRenderTarget) { sh.gpuMap = sh.map; sh.map = null; sh.needsUpdate = true; }
  };
  // (the air is laid on every material here, as WebGL's frame does. A material made since the last frame got
  // it whenever something next asked for all of them (a city building a block in its first update()), which
  // marks it changed: three then built it again and it was hidden meanwhile, the van a round starts in)
  eachThing(v.scene, o => {   // (every frame: no array is made per thing)
    if (G && v._air && o.material) airOf(o);
    if (o.isMesh) {
      swapOne(o, v.scene, G, v.cam, seen, v._air, v);
      if (G) { const ms = o.material; if (Array.isArray(ms)) { for (let i = 0; i < ms.length; i++) gpuLook(v, G, o, ms[i]); } else gpuLook(v, G, o, ms); }
    }
    if (o.isLight || o.isSkinnedMesh) lightOrBones(o);
    if (o.isInstancedMesh2 && !o._parentLOD) props.push(o);
  });
  // gs.props (InstancedMesh2): plain instanced twins on WebGPU (hd3d-gpu.js gpuProps)
  // (listed first: adding and removing the twins while walking the scene skipped things and threw)
  for (const o of props) {
    const ud = o.userData;
    if (G) {
      if (ud.gpuTwin?.r !== G.r) { ud.gpuTwin?.group.removeFromParent(); ud.gpuTwin = { r: G.r, ...G.fx.gpuProps(o) }; }
      if (o.parent && ud.gpuTwin.group.parent !== o.parent) o.parent.add(ud.gpuTwin.group);
      if (!ud.gpuHid) { ud.gpuHid = true; ud.gpuWasVisible = o.visible; }
      o.visible = false; ud.gpuTwin.group.visible = ud.gpuWasVisible;
    } else if (ud.gpuHid) { o.visible = ud.gpuWasVisible; ud.gpuHid = false; ud.gpuTwin?.group.removeFromParent(); }
  }
  // simulations with a compute twin (gs.outdoors FloodWater, gs.gas): with the chip's time and the game's frame, so they can do less while the chip is behind
  const chipMs = HD.info.gpuMs, frameMs = 1000 / (Q.game ? fpsFor(Q.game) : 60);
  for (const s of v.sims || []) s.gpuStep(G, chipMs, frameMs);
  for (const p of v.parts) {
    if (G) {
      let tw = p.gpuTwin;
      if (tw?.r !== G.r) {
        // (a twin made for another renderer, a lost graphics chip's: the new one takes its place in the scene, or the old
        // one's sprite stayed there, never swapped back for the points on WebGL, which can't draw it)
        const old = tw; tw = p.gpuTwin = { r: G.r, ...(p.makeTwin ? p.makeTwin(G) : G.fx.gpuParticles(p)) };
        if (old?.sprite.parent) { old.sprite.parent.add(tw.sprite); old.sprite.removeFromParent(); }
      }
      if (p.pts.parent) { p.pts.parent.add(tw.sprite); p.pts.removeFromParent(); }
      if (p.stepGpu) p.stepGpu(G); else tw.sync(p.n || 0);
    } else if (p.gpuTwin?.sprite.parent) { p.gpuTwin.sprite.parent.add(p.pts); p.gpuTwin.sprite.removeFromParent(); }
  }
}
const gpuEnvs = new WeakMap();
const gpuEnv = G => { let e = gpuEnvs.get(G); if (!e) { e = G.fx.studioEnv(G.r); gpuEnvs.set(G, e); } return e; };
const gpuAirs = new WeakMap();
const gpuAir = G => { let a = gpuAirs.get(G); if (!a) { a = G.fx.airNodes(AIR); gpuAirs.set(G, a); } return a; };

/* ---------- showing the 3D canvas on the card ---------- */
// The 3D canvas (and, for AR, the camera video under it) sits inside the card's screen, right before
// the card's own canvas, filling the same box (CSS .hd-layer). The card's canvas stays on top for the
// HUD and takes all the touches.
let host = null, lastView = null, GS2 = null;   // GS2: SGSR 2's frame numbers on WebGPU
// Pictures of cards that finished getting ready (prepare) wait here and are drawn into their cards
// just before the playing card's next frame, which then redraws the shared 3D canvas.
const bakes = [], waiting = new WeakSet();   // waiting: card canvases whose picture is already on its way
// A card's picture before it's played is drawn with fewer pixels (it's copied off the graphics chip,
// which costs in proportion): its first live frame, once it's on screen and still, is full quality.
const PIC_PX = .6e6;
const idle = () => new Promise(res => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => res(), { timeout: 200 }) : setTimeout(res, 16)));
// A card's shaders finish compiling whenever they do, often while the next swipe is under way or a
// round has started: its picture waits until the feed is still and no round is being played.
function bakeLater(view, c) {
  if (speed.busy() || speed.playing()) { if (waiting.has(c)) return; waiting.add(c); setTimeout(() => { waiting.delete(c); if (c.canvas.isConnected && host?.canvas !== c.canvas) bakeLater(view, c); }, 250); return; }
  if (host && host.canvas.isConnected && performance.now() - (host.view.drawnAt || 0) < 300) { if (!bakes.some(b => b[1] === c)) bakes.push([view, c]); return; }
  // (a lost graphics chip being made again: the picture waits for the new one. Asked for now, the WebGL renderer was
  // made a moment after the browser's graphics process went, its shaders built on a context that was lost or not yet back)
  const mend = gpuMending(); if (mend) { if (waiting.has(c)) return; waiting.add(c); mend.then(() => { waiting.delete(c); if (c.canvas.isConnected && host?.canvas !== c.canvas) bakeLater(view, c); }); return; }
  // no 3D game is being played: give the card that holds the 3D canvas its own last picture, take the
  // canvas off it, and draw this card's picture (on the renderer the view draws with: a WebGPU view's card made no WebGL)
  const G = gpuFor(view), r = G ? G.r : renderer(); if (!r) return;
  if (host) { const old = host; host = null; if (old.canvas.isConnected) try { old.view.bake(old.ctx); } catch (_) { /* best effort */ } old.canvas.classList.remove('hd-host'); old.under?.remove(); }
  R?.domElement.remove(); webgpu()?.r.domElement.remove();
  try { view.bake(c, true); } catch (_) { /* best effort */ }
}
// Getting a round ready (getready.js; the app draws the round's first frames under its loading screen): what
// the views on the 3D canvas still have on their way. Hard: shaders being built in the background and the
// things hidden until theirs are (holdNew), and on WebGPU every build still waiting its turn. Soft: cluster
// detail not in yet (it only makes frames quicker, and comes in unseen), shaders a view is building ahead
// for things it has not shown yet (view.shadersLeft, where a view has it, counts those too), and on WebGPU
// textures still being packed into the chip's own formats (r.gsPacking: each upload can hold up a frame).
const LIVE = new Set();   // the views drawn on the 3D canvas lately (a game can draw more than one)
function liveView(v, now) { LIVE.add(v); if (LIVE.size > 1) for (const o of LIVE) if (now - o.drawnAt > 2000) LIVE.delete(o); }
function stillComing() {
  if (gpuMending()) return { hard: 1, soft: 0, what: 'Graphics' };   // (a lost graphics chip being made again: gpu.js)
  const now = performance.now(); let hard = 0, soft = 0, ahead = 0;
  for (const v of LIVE) {
    // drawnAt marks the start of a draw. A software frame can itself last
    // over a second. Keep the current warm-up view until its shader holds
    // clear, while still ageing out older cards and auxiliary views.
    if (now - v.drawnAt > 1000 && !(getready.warming && v === lastView)) continue;
    const here = (v.held?.size || 0) + (v.shJobs?.size || 0);
    hard += here; if (v.shadersLeft > here) ahead++;
    if (HD.detail !== false && v.detailPending()) soft++;
  }
  const G = webgpu(), packs = G?.r.gsPacking || 0;   // (textures still to pack: pack.js)
  hard += G?.r.gsBuilding || 0;
  return hard || soft || ahead || packs ? { hard, soft: soft + ahead + packs, what: hard || ahead ? 'Shaders' : soft ? 'Detail' : 'Textures' } : null;
}
waitsOn(stillComing);
// the canvases of renderers whose graphics chip was lost (gpu.js): taken off the card the next time a view mounts its own
const LOST_CANVAS = new WeakSet();
onGpuLoss(e => {
  if (e.kind !== 'lost') return;
  for (const cv of e.canvases || []) LOST_CANVAS.add(cv);
  // (lost while reflections were ray traced: the tracing is what the driver would not take, trace-guard.js)
  if (traceLostChip()) { HD.info.traceOff = traceOff(); console.warn('3D: the graphics chip was lost while reflections were ray traced; they come from the screen from now on'); }
});
// The app, in the frame a round's last picture was drawn (src/covers.js keeps it as the card's picture in the feed):
// the canvas that holds the 3D of 2D canvas c's card, readable until the frame is shown, or null if it isn't on c.
// (Tests copy each frame into c itself, HD.direct off: then c.)
speed.cardShot = c => !HD.direct ? c : host && host.canvas === c && c.isConnected ? (gpuFor(host.view)?.r ?? R)?.domElement || null : null;
function mount(cv, c, view) {
  const hc = c.canvas, par = hc.parentNode, prevUnder = host?.under;
  if (host && host.canvas !== hc) {
    const old = host; host = null;
    // (the card it leaves has just gone off screen: a lighter picture, until it's played again, made once
    // the feed is still: drawn here, a whole frame of it plus its copy landed in the middle of the swipe)
    // (not where the app keeps the feed free of 3D work, speed.feedPics false: it shows the card's saved picture instead, src/main.js)
    if (speed.feedPics !== false && old.canvas.isConnected && !bakes.some(b => b[1] === old.ctx)) bakes.push([old.view, old.ctx]);
    old.canvas.classList.remove('hd-host');
  }
  // a view that moved between WebGL and WebGPU: take the other renderer's canvas off this card
  const prev = hc.previousSibling; if (prev && prev !== cv && (prev === R?.domElement || prev === webgpu()?.r.domElement || LOST_CANVAS.has(prev))) prev.remove();
  if (hc.previousSibling !== cv) par.insertBefore(cv, hc);
  cv.classList.add('hd-layer'); hc.classList.add('hd-host');
  const u = view.under || null;
  if (prevUnder && prevUnder !== u) prevUnder.remove();
  if (u) { u.classList.add('hd-layer'); if (cv.previousSibling !== u) par.insertBefore(u, cv); }
  const bg = view.underCss || ''; if (cv._bg !== bg) { cv._bg = bg; cv.style.background = bg; }
  host = { canvas: hc, ctx: c, view, under: u };
  return true;
}

/**
 * Sunlight: a shadow-casting directional light covering a size x size metre box that follows the
 * action (s.follow(x, y, z) each frame; it moves a tile of its shadow map at a time, so edges don't shimmer and
 * most of the map is kept from frame to frame: shadow-tiles.js). For big
 * outdoor levels use s.fit(view, { far, ground }) each frame instead: the shadow then covers just what
 * the camera can see, out to `far` metres, and gets sharper the narrower the view (a zoomed scope gets
 * crisp shadows where it looks). s.aim(x, y, z) points it (the direction towards the sun); aimed a little
 * further round every frame, it turns in small steps (HD.sunStep, or s.step for this sun), so its shadows are
 * kept between them.
 * Cascades: s.fit(view, { far: 300, near: 40 }) adds a second, much sharper shadow over the first 40 m
 * (high and ultra tiers, with v.air() on), so the grass at your feet and the far hills both get theirs.
 */
// A new shadow map size, set between frames. WebGL makes a new map when the old one is gone. On WebGPU three's
// shadow node keeps its map and resizes it itself, but in the middle of drawing the frame, which throws away
// a texture that frame has already used ("Destroyed texture used in a submit", the frame is lost). So the
// map is resized here, before the frame, and three then finds it the right size.
function shadowSize(sh, n) {
  sh.mapSize.set(n, n); sh.needsUpdate = true;
  if (sh.map?.isWebGLRenderTarget) { sh.map.dispose(); sh.map = null; } else sh.map?.setSize(n, n, sh.map.depth);
}
// Automatic level of detail for the game's own meshes (Unreal and Unity make these on import; here they're
// made in the background as a game plays). A detailed mesh (LOD_MIN_TRIS or more) gets simpler copies
// from meshoptimizer, each with the most it may move a point (its error, in metres at the mesh's size).
// Each frame the simplest copy whose error would show as less than LOD_PX pixels on screen is drawn, so
// nobody can see the swap: far away a mesh needs a fraction of its triangles. The copies share the
// original's points (only the triangle list changes), so normals, colours and UVs stay exact.
// Skinned and morphing meshes too (their bone weights and shapes are shared points). Off for instanced and
// multi-material meshes, see-through ones and userData.noLod. (Sets of copies, gs.props, get levels of
// their own: autoCopies below.)
// The swap is for the frame's drawing only: lodBack() puts each mesh's own geometry back once the frame is
// drawn, so the game never meets a copy. (It once did: Frost Line reshapes its slope's pieces as it goes and
// calls mesh.geometry.computeVertexNormals(); run on a far copy's few triangles, that zeroed nine normals in
// ten of the shared list, and the slope drew black once the rider got near.) A copy is made for the points
// and triangles as they were then, so a mesh whose points or triangles change is drawn whole, and its
// copies are made again once it has kept still for LOD_STILL ms (one that changes every frame is drawn whole).
const LOD_MIN_TRIS = 3000, LOD_PX = .6, LOD_KEEP = [.5, .25, .1], LOD_STILL = 1000;
const LODS = new WeakMap();   // geometry -> { lv: its levels (null: none yet, or not worth it), pos, ver, idx, iv: what they were made from, due, at }
let lodReady = false; MeshoptSimplifier.ready.then(() => { lodReady = true; }, () => {});
function lodLevels(g) {
  const idx = g.index, pos = g.attributes.position;
  if (!lodReady || !idx || !pos || pos.itemSize !== 3 || pos.isInterleavedBufferAttribute) return null;
  const P = pos.array instanceof Float32Array && pos.array.length === pos.count * 3 ? pos.array : Float32Array.from({ length: pos.count * 3 }, (_, i) => pos.getComponent(i / 3 | 0, i % 3));
  const I = idx.array instanceof Uint32Array ? idx.array : new Uint32Array(idx.array), scale = MeshoptSimplifier.getScale(P, 3);
  const out = [{ g, err: 0, tris: I.length / 3 }];
  for (const k of LOD_KEEP) {
    const [ix, err] = MeshoptSimplifier.simplify(I, P, 3, Math.max(3, Math.floor(I.length * k / 3) * 3), .05, ['LockBorder']);
    if (ix.length >= out.at(-1).tris * 3 * .85 || !ix.length) break;   // (not much simpler: stop)
    const lg = new BufferGeometry();
    for (const n in g.attributes) lg.setAttribute(n, g.attributes[n]);
    lg.morphAttributes = g.morphAttributes; lg.morphTargetsRelative = g.morphTargetsRelative;
    lg.setIndex(new BufferAttribute(pos.count > 65535 ? ix : Uint16Array.from(ix), 1));
    lg.boundingSphere = g.boundingSphere; lg.boundingBox = g.boundingBox; lg.name = g.name + ':lod'; lg.userData.gsLodOf = g;
    out.push({ g: lg, err: err * scale, tris: ix.length / 3 });
  }
  return out.length > 1 ? out : null;
}
// a geometry's entry in LODS, brought up to date: levels made for points or triangles that have changed since are let go
function lodEntry(g, now) {
  let e = LODS.get(g); const p = g.attributes.position, ix = g.index;
  if (!e) LODS.set(g, e = { lv: null, due: true, at: -Infinity });   // (new: made as soon as there's a frame for it)
  else if (e.pos === p && e.ver === p.version && e.idx === ix && e.iv === ix?.version && lodLists(g, e.lv)) return e;
  else { e.lv = null; e.due = true; e.at = now; }   // changed: drawn whole until it keeps still
  e.pos = p; e.ver = p?.version; e.idx = ix; e.iv = ix?.version;
  return e;
}
// the copies still share the geometry's lists (the game may have added, swapped or taken one away)
function lodLists(g, lv) {
  if (!lv) return true;
  const lg = lv[1].g;
  for (const n in g.attributes) if (lg.attributes[n] !== g.attributes[n]) return false;
  for (const n in lg.attributes) if (!(n in g.attributes)) return false;
  return true;
}
function autoLod(v, ph) {
  if (v.lodOn?.length) lodBack(v);   // (each mesh starts the frame as itself)
  if (HD.autoLod === false) return;
  const cam = v.cam, k = ph / (2 * Math.tan(cam.fov * Math.PI / 360)), now = performance.now();   // k: pixels per metre at 1 m
  let built = 0;
  eachShown(v.scene, o => {
    if (!o.isMesh || o.isInstancedMesh || o.isInstancedMesh2 || o.isBatchedMesh || o.userData.noLod) return;
    // leaves as solid shapes (models/solid-cards.js) bring their own coarser levels, cut to coarser outlines of their picture (the
    // simplifier can do little with thousands of separate leaves, all edge): one is drawn where its outline is off by under LEAF_PX
    const sl = solidLevels(o.geometry);
    if (sl !== undefined) {
      if (!sl) return;
      const px = pxPerMetre(o, sl[0].g, cam, k); let pick = null;
      for (let i = sl.length - 1; i > 0; i--) if (sl[i].err * px < LEAF_PX) { pick = sl[i].g; break; }
      if (pick) { o.geometry = pick; (v.lodOn ||= []).push(o); }
      return;
    }
    let L = o.userData.gsLod;
    if (L === undefined) {
      if (v.details?.map.has(o)) return;   // (cluster detail has it, or its clusters are on their way)
      const g = o.geometry;
      if (!g?.index || g.groups.length > 1 || Array.isArray(o.material) || o.material.transparent || g.index.count < LOD_MIN_TRIS * 3) { o.userData.gsLod = null; return; }
      if (!g.boundingSphere) g.computeBoundingSphere();
      o.userData.gsLod = L = { base: g };
    }
    if (!L) return;
    const g = L.base;
    if (o.geometry !== g) { o.userData.gsLod = undefined; return; }   // the game swapped the geometry itself
    const E = lodEntry(g, now);
    if (E.due && lodReady && now - E.at >= LOD_STILL && built++ === 0) { E.due = false; try { E.lv = lodLevels(g); } catch (err) { E.lv = null; } }   // one a frame
    const lv = E.lv; if (!lv || !g.boundingSphere) return;
    const px = pxPerMetre(o, g, cam, k);
    let pick = null;
    for (let i = lv.length - 1; i > 0; i--) if (lv[i].err * px < LOD_PX) { pick = lv[i].g; break; }
    if (!pick) return;
    pick.boundingSphere = g.boundingSphere; pick.boundingBox = g.boundingBox;   // (the game may have made new ones)
    o.geometry = pick; (v.lodOn ||= []).push(o);
  });
}
// how many pixels a metre of o's geometry g (as made) covers at its nearest point to the camera (k: pixels per metre at 1 m)
function pxPerMetre(o, g, cam, k) {
  if (!g.boundingSphere) g.computeBoundingSphere();
  const bs = g.boundingSphere, e = o.matrixWorld.elements, sc = Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
  LOD_V.copy(bs.center).applyMatrix4(o.matrixWorld);
  const d = Math.max(.01, LOD_V.distanceTo(CW.setFromMatrixPosition(cam.matrixWorld)) - bs.radius * sc);
  return k * sc / d;
}
// after the frame: every mesh drawn by a simpler copy gets its own geometry back
function lodBack(v) {
  const list = v.lodOn; if (!list) return;
  for (const o of list) { const g = o.geometry?.userData.gsLodOf; if (g) o.geometry = g; }
  list.length = 0;
}
const LOD_V = new Vector3();
// Detail levels that fade into each other (lod-fade.js). Each frame, just before the scene is drawn: the people
// and animals changing level are moved along their fades, and every mesh drawn dithered this frame (theirs, and
// the lists of gs.props copies changing level) has its material(s) swapped for the dithered twins, put back as
// soon as the frame is drawn (fadeBack), so nothing else (the walks over the scene, holdNew, the games) ever sees
// a twin. A twin's shader is built in the background the first time it is wanted (fadeReady), one build at a
// time for each renderer, and marked built for the view as holdNew's are; until then a change waits a moment
// (lod-fade.js FADE.wait), then pops.
const FADE_LIST = [], FADE_GPU = { object: new WeakMap(), copy: new WeakMap() }, fadeBusy = new WeakSet();
const TWIN_OF = new WeakMap();   // (the maker for each renderer and kind, made once: not a new closure each call, each frame)
function fadeTwinsOf(o, G, per) {
  if (!G) return per === 'object' ? glTwins(o) : null;
  let T = TWIN_OF.get(G); if (!T) TWIN_OF.set(G, T = { object: m => G.fx.fadeTwin(m, 'object', G.r), copy: m => G.fx.fadeTwin(m, 'copy', G.r) });
  return twinList(o, FADE_GPU[per], T[per]);
}
function fadeReady(v, G, r, per) {
  const seen = v.shSeen ||= new Set(), jobs = v.fadeJobs ||= new Set();
  // one build at a time for each renderer, in the background: o as it will be drawn (with mats, its twins, if given;
  // shown, on the camera's layer, and an empty list of copies given one), into the picture the scene is drawn into
  const build = (o, k, mats) => {
    // No transitions are visible behind the cover. The visible levels
    // remain drawn while their dither variants wait for live frames.
    if (G && v.warmVisibleFirst && getready.warming) return;
    if (jobs.has(k) || fadeBusy.has(r) || v.shJobs?.has(k)) return;   // (v.shJobs: holdNew is building it)
    // (the view's own shaders first: builds wait their turn on a renderer, and things new on screen are held back until
    // theirs are built, so a twin built in a view's first frames, or while the view builds, kept the whole view's copies
    // from showing for that long)
    if ((v._fadeFrames || 0) < FADE_SETTLE || v.shadersLeft > 0) return;
    jobs.add(k); fadeBusy.add(r);
    let fin = false;
    const done = ok => { if (fin) return; fin = true; if (ok) seen.add(k); jobs.delete(k); fadeBusy.delete(r); clearTimeout(cap); }, cap = setTimeout(() => done(false), 4000);
    const swap = go => { const keep = o.material, n = o.count; if (mats) o.material = mats; if (o.isInstancedMesh && !o.count) o.count = 1; try { return inReach(o, go); } finally { o.material = keep; if (o.isInstancedMesh) o.count = n; } };
    const forPic = go => { const rt0 = r.getRenderTarget(); try { r.setRenderTarget(v._holdRT ?? null); return go(); } finally { r.setRenderTarget(rt0); } };
    try {
      const p = G ? compileGPU(r, o, v.cam, v.scene, swap, v) : Promise.resolve(swap(() => forPic(() => r.compileAsync(o, v.cam, v.scene))));
      p.then(result => done(result !== CANCELLED), () => done(false));
    } catch (e) { done(false); }
  };
  const SK = G?.fx.skinPool(r);
  return o => {
    if (HD.hold === false) return true;   // (holding off: built in the frame, as holdNew's are)
    // a level on bones not shown yet is taken into the chip's pool now (skin-gpu.js), so its shaders are built as
    // they will be drawn: posed from the pool, not in their own vertex stage
    if (o.isSkinnedMesh) SK?.take(o);
    // a level cluster detail draws through cut twins (detail.js cutTwin): the twins are what is drawn, theirs the shaders
    // to build (their own ones are holdNew's), each with its part of the dithered twins
    const e = o.userData.gsDetailed ? v.details?.map.get(o) : null;
    if (e && per === 'object') {
      const tw = fadeTwinsOf(o, G, per);
      if (!tw || (Array.isArray(tw) && tw.some(t => !t))) return false;
      for (const p of e.parts) {
        const t = p.twin; if (!t?.isCutMesh) continue;
        if (!(t.layers.mask & 1) && !o.userData.noHold) return false;   // (its own shader still building)
        const m = partMaterial(tw, p); if (!m) continue;
        const k = shaderKeyAs(t, m); if (!seen.has(k)) { build(t, k, m); return false; }
      }
      return true;
    }
    // a person's level coming in is drawn with its own shader once the fade ends: built too (on WebGL nothing else
    // builds a hidden thing's ahead), and while holdNew has it back for that build, it waits
    if (per === 'object' && !o.userData.noHold) {
      if (!(o.layers.mask & 1)) return false;
      const kb = shaderKey(o);
      if (!seen.has(kb)) { build(o, kb, null); return false; }
    }
    const tw = fadeTwinsOf(o, G, per);
    if (!tw || (Array.isArray(tw) && tw.some(t => !t))) return false;
    const k = shaderKeyAs(o, tw);
    if (seen.has(k)) return true;
    build(o, k, tw);
    return false;
  };
}
const NOT_NOW = () => false;
const FADE_SETTLE = 20;   // frames a view draws before twins are built (fadeReady)
function fadeOn(v, G, r, smooth, still) {
  v._fadeFrames = (v._fadeFrames || 0) + 1;
  const keep = v._fadeKeep ||= []; keep.length = 0;
  const ready = still ? NOT_NOW : fadeReady(v, G, r, 'object');
  fadeStep(v.scene, ready, smooth, FADE_LIST);
  if (!still && FADE.on && !fadeBusy.has(r) && !getready.warming) fadeAhead(v, r, ready);   // (not under a loading screen: it waits for no more than it did)
  for (let i = 0; i < FADE_LIST.length; i += 3) {
    const o = FADE_LIST[i], val = FADE_LIST[i + 1], casts = FADE_LIST[i + 2];
    keep.push(o, o.material, o.visible, o.castShadow, o.onBeforeRender);
    // (a level cluster detail draws through cut twins, detail.js cutTwin: the twins fade in its place, with its share)
    const e = o.userData.gsDetailed ? v.details?.map.get(o) : null;
    if (e) for (const p of e.parts) { const t = p.twin; if (t) keep.push(t, t.material, t.visible, t.castShadow, t.onBeforeRender); }
    if (!val) { o.visible = false; if (e) for (const p of e.parts) if (p.twin) p.twin.visible = false; continue; }   // (a level waiting for its twins' shaders: not shown yet)
    o.material = fadeTwinsOf(o, G, 'object');
    if (!G) { hookGL(o); if (!casts) o.castShadow = false; }   // (WebGL: the value goes in before each draw; the shadow from one level at a time)
    if (e) for (const p of e.parts) {
      const t = p.twin; if (!t?.isCutMesh) continue;   // (a still mesh's clusters, DetailMesh: drawn as they are)
      const m = partMaterial(o.material, p); if (!m) continue;
      t.material = m; t.userData.gsFadeV = o.userData.gsFadeV;
      if (!G) { hookGL(t); if (!casts) t.castShadow = false; }
    }
  }
  if (G) for (const s of v.sets || []) {
    const f = s.userData.gpuTwin?.fades?.(); if (!f) continue;
    for (const m of f) if (m.visible) { const tw = fadeTwinsOf(m, G, 'copy'); keep.push(m, m.material, m.visible, m.castShadow, m.onBeforeRender); if (tw && !(Array.isArray(tw) && tw.some(t => !t))) m.material = tw; else m.visible = false; }
  }
  FADE_LIST.length = 0;
  HD.info.fading = fadingCount();
}
// The twins of the people and animals on screen, built ahead in the background (one at a time, as the frames go),
// so that their first change of level fades too rather than waiting for its shaders and popping
// (the walk's state in module scope and its functions made once: a frame of people on screen makes no closures)
const AH = { ok: null, n: 0, r: null, ready: null, all: true };
const aheadMesh = m => { if (AH.all !== null && m.isMesh && m.material && !AH.ready(m)) AH.all = fadeBusy.has(AH.r) ? null : false; };
const aheadRoot = (root, parts) => {
  if (AH.ok.get(root) > AH.n - 120) return true;   // (all built: looked at again now and then)
  AH.all = true;
  for (let i = 0; i < parts.length; i++) parts[i]?.traverse(aheadMesh);
  if (AH.all) AH.ok.set(root, AH.n);
  return AH.all !== null;   // (a build started: the rest when it is done)
};
function fadeAhead(v, r, ready) {
  AH.ok = v._fadeOk ||= new WeakMap(); AH.n = FADE.n; AH.r = r; AH.ready = ready;
  try { fadeAheadList(aheadRoot); } finally { AH.ready = AH.r = AH.ok = null; }
}
function fadeBack(v) {
  const keep = v._fadeKeep; if (!keep?.length) return;
  for (let i = keep.length - 5; i >= 0; i -= 5) {
    const o = keep[i]; o.material = keep[i + 1]; o.visible = keep[i + 2]; o.castShadow = keep[i + 3];
    if (o.onBeforeRender !== keep[i + 4]) { if (Object.hasOwn(o, 'onBeforeRender') && keep[i + 4] === Object.getPrototypeOf(o).onBeforeRender) delete o.onBeforeRender; else o.onBeforeRender = keep[i + 4]; }
  }
  keep.length = 0;
}
// Auto exposure (v.autoExposure): the eye adapting, as every big engine does. A light meter reads the
// scene's brightness every few frames (a 16 x 16 grid of log brightness, read back without waiting:
// readRenderTargetPixelsAsync), and the exposure drifts towards the one that puts the average at
// mid grey: stepping out of a dark bunker into sunlight dazzles for a moment, then settles. Faster
// to darken than to brighten, like eyes.
const EYE_FS = `uniform sampler2D tDiffuse; varying vec2 vUv;
  void main(){ float s = 0.;
    for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { vec3 c = texture2D(tDiffuse, vUv + (vec2(float(x), float(y)) - 1.5) / 64.).rgb; s += log2(max(dot(c, vec3(.2126, .7152, .0722)), 1e-4)); }
    float n = clamp((s / 16. + 14.) / 20., 0., 1.) * 255.; gl_FragColor = vec4(floor(n) / 255., fract(n), 0., 1.); }`;
class Eye {
  constructor() { this.e = 0; this.goal = 0; this.busy = false; this.n = 0; this.key = null; }   // log2 of the exposure
  // the 16 x 16 bytes back: mean log brightness (the middle of the screen counts twice)
  take(px, o) {
    // weighed towards the middle of the screen (a soft centre, as a camera's centre-weighted meter), and the brightest and
    // darkest twentieth left out: the sun, a lamp or a black doorway in view no longer swing the exposure
    const L = this.L ||= new Float32Array(256), K = this.K ||= Float32Array.from({ length: 256 }, (_, j) => { const dx = (j % 16) - 7.5, dy = (j >> 4) - 7.5; return .3 + Math.exp(-(dx * dx + dy * dy) / 40); });
    const ord = this.ord ||= Array.from({ length: 256 }, (_, j) => j);
    let all = 0; for (let j = 0; j < 256; j++) { L[j] = (px[j * 4] + px[j * 4 + 1] / 255) / 255 * 20 - 14; all += K[j]; }
    ord.sort((a, b) => L[a] - L[b]);
    let s = 0, w = 0, run = 0; const lo = all * .05, hi = all * .95;
    for (const j of ord) { const k0 = run, k1 = run += K[j], k = Math.max(0, Math.min(k1, hi) - Math.max(k0, lo)); s += L[j] * k; w += k; }
    const avg = this.avg = s / Math.max(w, 1e-6), key = o.key ? Math.log2(o.key) : (this.key ??= avg), d = key - avg;   // no key: the game's look as it starts is the target
    // eyes don't fully make up the difference (amount); a camera's meter (v.lens) does, but only part of it when it's dark (night: night stays night)
    this.goal = Math.min(Math.log2(o.max ?? 2.5), Math.max(Math.log2(o.min ?? .4), (d > 0 ? d * (o.night ?? 1) : d) * (o.amount ?? .7)));
  }
  step(dt, o) { const up = this.goal > this.e, k = 1 - Math.exp(-dt * (up ? o.speed ?? 1.2 : o.darken ?? 3)); this.e += (this.goal - this.e) * k; return 2 ** this.e; }
  // read now and then (one read at a time)
  want() { return !this.busy && ++this.n % 6 === 0; }
}
const occBack = (job, px) => depthBack(job, px, false);   // (a depth picture back from the WebGPU meter: its rows run from the top)
// Automatic static batching (HD.batch, on by default): the many small still things of a level (crates,
// posts, rocks, walls, lamps) that share a material are merged into one mesh per material and area, one
// draw call (and one shadow draw) where there were dozens: Unity's static batching, done by itself.
// Merged meshes use the same shaders as the pieces (nothing new to build, so no stutter) and no work
// per frame. WebGL only: there each draw call costs the phone's driver real time, while on WebGPU draws are
// cheap and merging measured slower (bigger meshes fall in more of the lamps' shadow views). A mesh joins once it has kept still for about 1.5 s; the moment one moves, hides, changes
// material or geometry, or leaves the scene, its group goes back to drawing piece by piece (and the
// others merge again later without it), so a game never has to know. Not merged: skinned, morphing,
// instanced, see-through, multi-material and big meshes (those get automatic LOD instead), kit twins,
// and mesh.userData.noBatch. The pieces stay in the scene for the game, and for raycasts (three's
// Raycaster also sees the batch layer they move to), just off the camera's layer.
const BATCH_LAYER = 26, BATCH_BIT = 1 << BATCH_LAYER, BATCH_SCAN = 500, BATCH_STILL = 3, BATCH_MIN = 4, BATCH_MAX_TRIS = LOD_MIN_TRIS, BATCH_CELL = 24, BATCH_WORK = 12000;
for (const k of ['intersectObject', 'intersectObjects']) {   // (a batched mesh is still hit by raycasts that look at the default layer)
  const f = Raycaster.prototype[k];
  Raycaster.prototype[k] = function (...a) { const m = this.layers.mask; if (m & 1) this.layers.mask = m | BATCH_BIT; try { return f.apply(this, a); } finally { this.layers.mask = m; } };
}
const BATCH_SNAP = new WeakMap(), BATCH_GKEY = new WeakMap(), NO_RAY = () => {};
function batchable(o) {
  if (!o.isMesh || o.isInstancedMesh || o.isInstancedMesh2 || o.isBatchedMesh || o.isSkinnedMesh || o.morphTargetInfluences || o.userData.noBatch || o.userData.gsTwin || o.userData.gsLod) return false;
  const m = o.material, g = o.geometry;
  if (!m || Array.isArray(m) || m.transparent || m.userData?.gsGpu || !g || g.morphAttributes?.position || g.attributes.position?.isInterleavedBufferAttribute || isSlim(g)) return false;   // (groups are ignored with one material; lists kept in fewer bytes, slim.js, don't merge with plain ones)
  if ((o.layers.mask & ~SH_BITS) !== 1 || !o.frustumCulled || o.onBeforeRender !== Object3D.prototype.onBeforeRender) return false;
  return (g.index ? g.index.count : g.attributes.position.count) / 3 < BATCH_MAX_TRIS;
}
function batchKey(o) {
  const g = o.geometry, e = o.matrixWorld.elements, cell = Math.floor(e[12] / BATCH_CELL) + ',' + Math.floor(e[14] / BATCH_CELL);   // (by area too, so off-screen groups are still skipped whole)
  let gk = BATCH_GKEY.get(g);
  if (gk === undefined) BATCH_GKEY.set(g, gk = Object.keys(g.attributes).sort().map(k => k + g.attributes[k].itemSize).join(',') + (g.index ? '+i' : ''));
  return o.material.id + '|' + gk + '|' + (o.castShadow ? 1 : 0) + (o.receiveShadow ? 1 : 0) + '|' + cell;
}
// (kept in the scene's own numbers, so the drawing's centre moving along, origin.js, is not a piece moving: se is the scene's world matrix now)
function sameMatrix(a, b, se) { for (let i = 0; i < 16; i++) { const t = i === 12 ? se[12] : i === 13 ? se[13] : i === 14 ? se[14] : 0; if (Math.abs(a[i] - t - b[i]) > 1e-7) return false; } return true; }
function ownMatrix(out, el, se) { out.set(el); out[12] -= se[12]; out[13] -= se[13]; out[14] -= se[14]; return out; }
function shownInScene(o, scene) { for (let x = o; x; x = x.parent) { if (x === scene) return true; if (!x.visible) return false; } return false; }
function autoBatch(v, now) {
  const B = v.batches ||= { list: [] }, se = v.scene.matrixWorld.elements;
  if (HD.batch === false) { if (B.list.length) unbatchAll(v); return; }
  // every frame: a group with a piece the game changed goes back to drawing piece by piece
  for (let i = B.list.length - 1; i >= 0; i--) {
    const b = B.list[i];
    for (const [o, e] of b.items) {
      o.updateWorldMatrix(true, false);   // (moved in this frame's update: split before the frame is drawn)
      if (o.material === b.mesh.material && o.geometry === e.g && sameMatrix(o.matrixWorld.elements, e.m, se) && shownInScene(o, v.scene)) continue;
      const sn = BATCH_SNAP.get(o); if (sn) { sn.left = (sn.left || 0) + 1; sn.n = sn.left > 1 ? -1e9 : -20; }   // (moves now and then: ~10 s before it tries again; twice: a mover, left be)
      unbatch(B, b, se); break;
    }
  }
  // now and then: what has kept still for a while is merged (one group a time, to spread the work)
  if (now - (B.t || 0) < BATCH_SCAN) return; B.t = now;
  const groups = new Map();
  v.scene.traverseVisible(o => {
    if (!batchable(o)) return;
    const el = o.matrixWorld.elements; let s = BATCH_SNAP.get(o);
    if (!s) { BATCH_SNAP.set(o, { m: ownMatrix(new Float64Array(16), el, se), n: 0 }); return; }
    if (!sameMatrix(el, s.m, se)) { ownMatrix(s.m, el, se); s.n = Math.min(s.n, 0); return; }
    if (++s.n < BATCH_STILL) return;
    const k = batchKey(o); let a = groups.get(k); if (!a) groups.set(k, a = []); a.push(o);
  });
  for (const a of groups.values()) if (a.length >= BATCH_MIN) { makeBatch(v, B, a); return; }
}
function makeBatch(v, B, list) {
  const parts = []; let verts = 0;
  for (const o of list) { const n = o.geometry.attributes.position.count; if (verts + n > BATCH_WORK) break; verts += n; parts.push(o); }   // (a little at a time: no hitch while it merges)
  if (parts.length < BATCH_MIN) return;
  // (merged about the first piece, in the scene's own numbers: the frame's world matrices are a step back by the drawing's centre, origin.js)
  const se = v.scene.matrixWorld.elements, e0 = parts[0].matrixWorld.elements, cx = e0[12] - se[12], cy = e0[13] - se[13], cz = e0[14] - se[14];
  const geos = parts.map(o => { const g = BufferGeometry.prototype.clone.call(o.geometry); g.applyMatrix4(o.matrixWorld); g.translate(-e0[12], -e0[13], -e0[14]); g.clearGroups(); g.morphAttributes = {}; return g; });
  let g; try { g = mergeGeometries(geos, false); } catch (e) { g = null; } for (const x of geos) x.dispose();
  if (!g) { for (const o of parts) BATCH_SNAP.get(o).n = -1e9; return; }   // (pieces that won't merge: left be)
  g.computeBoundingSphere(); g.computeBoundingBox();
  const o0 = parts[0], mesh = new Mesh(g, o0.material);
  mesh.castShadow = o0.castShadow; mesh.receiveShadow = o0.receiveShadow; mesh.position.set(cx, cy, cz); mesh.updateMatrix(); mesh.matrixAutoUpdate = false; mesh.raycast = NO_RAY;
  mesh.name = 'gs-batch'; mesh.userData.noBatch = mesh.userData.noLod = mesh.userData.noHold = true;
  const b = { mesh, items: new Map() };
  for (const o of parts) { b.items.set(o, { g: o.geometry, m: ownMatrix(new Float64Array(16), o.matrixWorld.elements, se), mask: o.layers.mask }); o.layers.mask = BATCH_BIT; }   // off the camera's (and the shadow passes') layers, still in the scene
  v.scene.add(mesh); mesh.updateMatrixWorld(true); B.list.push(b);   // (made after this frame's matrices were worked out: without its own, it drew its pieces about the world's centre for a frame)
  HD.info.batched = (HD.info.batched || 0) + parts.length; HD.info.batches = (HD.info.batches || 0) + 1;
}
function unbatch(B, b, se) {
  for (const [o, e] of b.items) { o.layers.mask = (o.layers.mask & ~BATCH_BIT) | e.mask; const sn = BATCH_SNAP.get(o); if (sn) { ownMatrix(sn.m, o.matrixWorld.elements, se); sn.n = Math.min(sn.n, 0); } }
  HD.info.batched = Math.max(0, (HD.info.batched || 0) - b.items.size);
  b.mesh.removeFromParent(); b.mesh.geometry.dispose(); B.list.splice(B.list.indexOf(b), 1);
}
function unbatchAll(v) { const B = v.batches; while (B.list.length) unbatch(B, B.list[0], v.scene.matrixWorld.elements); }
// Cluster detail (HD.detail, on by default; detail.js): a Nanite-style level of detail for the game's big
// meshes (HD.detailMin triangles or more: a hillside, a cliff, a cathedral made in code, a person close up). Where
// automatic LOD above swaps a whole mesh for a simpler copy, here the mesh is cut into clusters of a few
// hundred triangles with coarser and coarser versions of each neighbourhood, and every frame each part of
// it is drawn only as finely as shows in the picture (within HD.detailPx pixels) and not at all where it
// is out of view: the near end of a long wall at full detail, the far end at a fraction, with no cracks
// between them. Shadow maps pick for themselves the same way. So a model can carry far more triangles
// close up without costing more far away.
// As Unreal's Nanite now does, it takes nearly everything solid: still or moving (a twin follows its mesh's
// place every frame and is picked from where the camera is in the mesh's own space, so a mesh that is carried
// about, spun or thrown is picked just as a still one), copies (a three InstancedMesh: each copy picked on
// its own, a near copy fine and a far one from a few clusters), meshes in several materials (each material's
// part built and drawn by a twin of its own, the seams between them kept still at every level so they never
// crack), cut-out leaves and fences (alpha-tested: built without the rough merge that would melt their cards
// together), and meshes on bones or with blend shapes (people, animals: one cut a frame from where the camera
// is in the mesh's space at rest through the bone that carries most of it, written into an index list of the
// twin's own; the twin is skinned as the mesh was, on WebGPU by the chip's skinning pool from the mesh's own
// posed points; detail.js cutTwin).
// The clusters take a second or so for each quarter of a million triangles, in a worker; the mesh draws
// whole until they arrive (and until the cluster shader has built, in the background), and they are kept
// by the mesh's content (memory, then IndexedDB), so the next round and the next visit have them at once.
// The game's mesh stays in the scene, untouched, for the game and for raycasts, on the batch layer no
// camera draws; twins are drawn in its place and follow its place, materials, shadows and visibility. The
// moment the mesh's geometry or material stops fitting, or it leaves the scene, the twins go and the mesh
// draws as itself again. Not for: see-through materials (drawn back to front), materials that move points
// in the shader (water, wind in leaves: positionNode, displacement maps), meshes whose points the game
// rewrites (their clusters would be of the old shape), copies on bones, gs.props sets (they have levels of
// their own: autoCopies below), marked reflectors, and mesh.userData.detail = false. userData.detail = true takes a smaller mesh too (from DETAIL_OWN_TRIS).
// A set of copies is taken from DETAIL_COPY_TRIS triangles a copy and HD.detailMin in all, up to
// DETAIL_COPIES copies: each copy is a few draws of its own, so thousands of small ones are better whole.
const DETAIL_OWN_TRIS = 2000, DETAIL_SCAN = 400, DETAIL_ASK = 2, DETAIL_WORTH = .6, DETAIL_COPY_TRIS = 2000, DETAIL_COPIES = 256;
// Does a mesh pay? Triangles left out against the draws added. A mesh drawn whole is one draw; in clusters it is a
// draw for each run of them, and its twins are looked after every frame. The rates are the Galaxy Z Fold 8's (2026-11-12
// engine test scenes: 740,000 fewer triangles saved 6.9 ms of the chip; a run inside a mesh's own draws, the same shader and
// lists, is far cheaper than a draw of a thing of its own, taken as a sixth of one). A mesh of DETAIL_SURE triangles or more
// stays in (a big one saves plenty once it is a few metres off); a smaller one (HD.detailMin up to that) is tried, and one that
// over DETAIL_TRY frames saves less than it costs goes back to drawing whole until DETAIL_AGAIN ms later.
const DETAIL_SURE = 20000, TRI_MS = 9.3e-6, RUN_MS = .002, MESH_MS = .01, DETAIL_TRY = 90, DETAIL_AGAIN = 12000;
const DETAIL_RESTS = new WeakMap();   // mesh -> when it may be tried again
const DRAWN = [0, 0];
const DETAIL_LOOKS = new Set(['air', 'pulse', 'room', 'ground', 'hills', 'rock', 'rooms', 'sink', 'grating']);   // kit looks that leave the points where they are (sink: a land lowered a little near the camera, under its real bumps: ground-relief.js)
const NO_DETAIL = new WeakSet();   // geometries that can't be clustered, aren't worth it, or keep changing
let detailAsking = 0;
const OBR = Object3D.prototype.onBeforeRender, OAR = Object3D.prototype.onAfterRender;
function detailMaterial(m) {
  if (!m || Array.isArray(m) || m.transparent || m.wireframe || m.displacementMap || (m.positionNode && !m.gsSinkOnly) || m.isShaderMaterial || m.isRawShaderMaterial) return false;
  if (Object.hasOwn(m, 'onBeforeCompile') && m.onBeforeCompile !== BASE_OBC) { const l = looksOf(m); if (!l.length || !l.every(n => DETAIL_LOOKS.has(n))) return false; }
  return true;
}
// (a list of materials: every one of them, each drawn by a part of its own)
const detailMaterials = m => (Array.isArray(m) ? m.length > 0 && m.every(detailMaterial) : detailMaterial(m));
const cutOut = m => (Array.isArray(m) ? m.some(cutOut) : m.alphaTest > 0 || !!m.alphaHash);
const detailVersion = g => g.attributes.position.version + (g.index ? g.index.version * 65537 : 0);
// what kind of twin a mesh gets: 'cut' (on bones, or with blend shapes), 'copies' (an InstancedMesh) or 'mesh'
const detailKind = o => (o.isSkinnedMesh || o.morphTargetInfluences?.length ? 'cut' : o.isInstancedMesh ? 'copies' : 'mesh');
// a mesh twins can stand in for: drawn the ordinary way, on the ordinary layer
function detailFits(o) {
  if (!o.isMesh || o.isInstancedMesh2 || o.isBatchedMesh || o.isDetailMesh || o.isCutMesh) return false;
  const ud = o.userData; if (ud.detail === false || ud.gsTwin || ud.gsReflect || ud.decal) return false;
  if (o.isInstancedMesh && (o.isSkinnedMesh || o.morphTargetInfluences || o.count > DETAIL_COPIES || o.count < 1)) return false;
  if (o.isSkinnedMesh && !o.skeleton) return false;
  if (!detailMaterials(ud.gsGlMat || o.material) || (o.customDepthMaterial && !o.userData.gsOwnDepth) || o.customDistanceMaterial) return false;
  return (o.layers.mask & ~SH_BITS) === 1 && o.onBeforeRender === OBR && o.onAfterRender === OAR;
}
function detailable(o) {
  if (!detailFits(o)) return false;
  const ud = o.userData, g = ud.gsLod?.base || o.geometry;
  if (!g || NO_DETAIL.has(g)) return false;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  const m = ud.gsGlMat || o.material;
  if (Array.isArray(m) && (g.groups.length < 2 || g.groups.some(gr => !m[gr.materialIndex ?? 0]))) return false;   // (a list of materials draws by its groups: every group needs one)
  const tris = (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3, n = o.isInstancedMesh ? o.count : 1;
  const enough = ud.detail ? tris >= DETAIL_OWN_TRIS : n > 1 ? tris >= DETAIL_COPY_TRIS && tris * n >= HD.detailMin : tris >= HD.detailMin;
  return enough && canCluster(g, detailKind(o) === 'cut');
}
// Real surface detail (gs.models.relief, relief.js): a mesh whose relief has arrived is drawn by a twin
// made from the relief's geometry, however few triangles the mesh itself has. The mesh keeps its own
// simple geometry for the game. The twin's material is the mesh's own without its parallax (the depth
// is real now), a copy kept for each material.
const RELIEF_MATS = new WeakMap();
function reliefMaterial(m) {
  if (!m.userData?.pom) return m;
  let f = RELIEF_MATS.get(m);
  if (!f) {
    const ud = m.userData; m.userData = {};   // (three copies userData through JSON, which would write the height picture out as text)
    try { f = m.clone(); } finally { m.userData = ud; }
    f.userData = { ...ud }; delete f.userData.pom; delete f.userData.gsLooks;
    // (a gs.models.material recipe keeps its own WebGPU look, close up sharper than its pictures, as a recipe without depth has it)
    if (f.userData.gsGpu === 'pom') { const r = ud.recipe; if (r && (r.closeUp || r.solid || r.scatter)) f.userData.gsGpu = 'recipe'; else delete f.userData.gsGpu; }
    for (const n of looksOf(m)) lookPatch(f, n, lookSpec(m, n));
    RELIEF_MATS.set(m, f);
  }
  return f;
}
// A twin whose places are on a grid is drawn through a matrix that scales them back, and three.js's WebGL shaders move a
// shadow lookup along a normal that such a scale shortens or lengthens. Its normal matrix is given without the grid's
// scale, so the twin is lit and shadowed exactly as its mesh would be.
function gridNormals(t, scale) { const nm = t.normalMatrix, get = nm.getNormalMatrix; nm.getNormalMatrix = function (m) { get.call(this, m); return this.multiplyScalar(scale); }; }
const reliefReady = (o, R) => R?.state === 'ready' && (o.userData.gsLod?.base || o.geometry) === R.base && R.base.attributes.position.version === R.ver;
// the triangles real surface detail may draw a frame (0: its meshes draw flat)
const RELIEF_TRIED = new WeakSet();   // (meshes whose relief was asked for by itself: once each, so one the game took off stays off)
const reliefBudget = () => (HD.relief === false ? 0 : Math.max(0, HD.reliefTris ?? tier().relief ?? 150000));
function inScene(o, scene) { for (let x = o; x; x = x.parent) if (x === scene) return true; return false; }
function detailDrop(v, e, never = false) {
  const o = e.o, D = v.details;
  D.map.delete(o); e.gone = true; if (e.kind === 'cut' && e.shown) v._shAgain = 3;
  if (never && !e.relief) NO_DETAIL.add(e.g);
  for (const p of e.parts) if (p.twin) { retireDetail(p.twin, webgpu()?.r ?? v._gpuChain?.r); p.twin = null; }
  e.twin = null;
  if (o.layers.mask === BATCH_BIT) o.layers.mask = 1;
  if (o.userData.gsLod === null) o.userData.gsLod = undefined;   // (automatic LOD may have it again)
  delete o.userData.gsDetailed;
}
function detailDropAll(v) { const D = v.details; if (D) for (const e of [...D.map.values()]) detailDrop(v, e); }
// the parts of a mesh: one for each material of a list (detail.js partsOf), or the whole of it
function detailParts(o, g) {
  const m = o.userData.gsGlMat || o.material;
  if (!Array.isArray(m)) return [{ g, material: -1, cl: null, twin: null }];
  const ps = partsOf(g); return ps ? ps.map(p => ({ g: p.g, material: p.material, cl: null, twin: null })) : null;
}
// a part's material, as the mesh has it now
const partMaterial = (m, p) => (p.material < 0 ? m : Array.isArray(m) ? m[p.material] : null);
function detailEntry(o, g, R) {
  if (R) return { o, g: R.geometry, base: R.base, ver: detailVersion(R.base), kind: 'mesh', parts: [{ g: R.geometry, material: -1, cl: R.clusters, twin: null }], twin: null, failed: false, gone: false, relief: R, shown: false, mats: Array.isArray(o.material) };
  const parts = detailParts(o, g); if (!parts) return null;
  const tris = (g.index ? g.index.count : g.attributes.position.count) / 3, full = tris * (o.isInstancedMesh ? o.count : 1);
  return { o, g, base: g, ver: detailVersion(g), kind: detailKind(o), parts, twin: null, failed: false, gone: false, relief: null, shown: false, mats: Array.isArray(o.userData.gsGlMat || o.material), cut: cutOut(o.userData.gsGlMat || o.material),
    full, trial: full < DETAIL_SURE && o.userData.detail == null, wf: 0, gain: 0 };
}
// before the frame's other housekeeping: new big meshes are found and asked for, twins are made and follow their meshes
function autoDetail(v, now, quiet, ph = 1080) {
  const D = v.details ||= { map: new Map(), t: 0, rk: 1 };
  // a body on bones (cut twins) shown in clusters or whole again: its shadow is drawn again over the next frames, until
  // it is posed for every pass on the chip (skin-gpu.js), where a body that keeps still would otherwise keep a shadow
  // drawn before then (the shadow cache sees nothing move)
  if (v._shAgain > 0) { v._shAgain--; v.shadowsDirty(); }
  // Real surface detail keeps to its triangles a frame (reliefBudget): what its twins drew last frame says how
  // much coarser than HD.reliefPx they must all be drawn (rk), eased back as the camera moves off. A step finer
  // that went over is not tried again (D.bad: the scale that went over) until the view is a quarter lighter or
  // the budget changes: a few surfaces seen whole jump between two levels, one over the budget and one well
  // under, and the scale swung between them every frame, the surfaces changing with it.
  const budget = reliefBudget(), reliefOn = budget > 0;
  if (!quiet) {
    let drew = 0; for (const e of D.map.values()) if (e.relief && e.twin) drew += drawnTris(e.twin);
    if (D.badB !== budget) { D.bad = 0; D.badB = budget; }
    if (reliefOn && drew > budget * 1.1) { D.bad = D.rk; D.badDrew = -1; D.rk = Math.min(8, D.rk * Math.min(2, drew / budget)); }
    else if (D.rk > 1 && drew < budget * .7) {
      if (D.bad) { if (D.badDrew < 0) D.badDrew = drew; else if (!drew || drew < D.badDrew * .75) D.bad = 0; }
      const next = Math.max(1, D.rk / 1.1);
      if (next > D.bad) D.rk = next;
    }
    HD.info.reliefTris = drew; HD.info.reliefPx = HD.reliefPx * D.rk;
    detailTick(); detailFrame(v.cam);
  }
  const rpx = HD.reliefPx * D.rk;
  if (HD.detail === false) { if (D.map.size) detailDropAll(v); return; }
  for (const e of D.map.values()) {
    const o = e.o, base = e.base, m0 = o.userData.gsGlMat || o.material;
    // the game changed it: back to drawing as itself (a geometry whose points changed under us is left alone from then on)
    const changed = detailVersion(base) !== e.ver, R = reliefOf(o);
    const ud0 = o.userData, lm = o.layers.mask & ~(SH_BITS | HOLD_BIT | OCC_BIT);   // (1: drawing as itself; BATCH_BIT: its twin is; anything else: the game moved it to a layer of its own)
    if (changed || e.failed || (o.geometry !== base && ud0.gsLod?.base !== base) || ud0.detail === false || ud0.gsReflect || !detailMaterials(m0) || Array.isArray(m0) !== e.mats || (lm !== 1 && lm !== BATCH_BIT && lm !== 0) || o.onBeforeRender !== OBR || !inScene(o, v.scene) ||
      (e.kind === 'copies' && (o.count > DETAIL_COPIES || o.count < 1 || (e.twin && !!o.instanceColor !== !!e.twin._colorsTexture) || o.instanceMatrix.count > (e.twin?.copyMax ?? Infinity))) ||
      (e.kind === 'cut' && o.isSkinnedMesh && !o.skeleton) || (!e.relief && cutOut(m0) !== e.cut)) { detailDrop(v, e, changed || e.failed); continue; }
    if (e.relief ? R !== e.relief || !reliefOn : R?.state === 'ready' && reliefOn) { detailDrop(v, e); D.t = 0; continue; }   // (its relief was taken off or turned off, or has just arrived: looked at again below)
    if (!e.twin) {
      if (e.parts.some(p => !p.cl)) continue;   // still being built
      let coarse = 0, full = 0; for (const p of e.parts) { coarse += p.cl.coarseTris; full += p.cl.fullTris; }
      if (!e.relief && coarse > full * DETAIL_WORTH) { detailDrop(v, e, true); continue; }   // (a mesh that won't simplify, all hard edges: nothing to gain)
      if (o.geometry !== base) o.geometry = base;
      o.userData.gsLod = null;
      const px = typeof o.userData.detail === 'number' ? o.userData.detail : e.relief ? rpx : null;
      for (const p of e.parts) {
        const mt = partMaterial(e.relief && m0 ? reliefMaterial(m0) : m0, p);
        const t = p.twin = e.kind === 'cut' ? cutTwin(o, p.g, mt, p.cl, { px }) : new DetailMesh(p.g, mt, p.cl, { px, copies: e.kind === 'copies' ? o : null });
        t.name = 'gs-detail'; t.matrixAutoUpdate = false; t.raycast = NO_RAY; t.userData.noBatch = t.userData.noLod = true; t.visible = false;
        if (p.g.userData.gsGrid) gridNormals(t, p.g.userData.gsGrid.scale);
        // (first in the scene, so a close-up shader for its material is built for the twin, which draws, before the mesh, which doesn't: swapTwins builds for the first it meets)
        v.scene.add(t); const ch = v.scene.children; ch.unshift(ch.pop());
      }
      e.twin = e.parts[0].twin;
    }
    const ud = o.userData;
    o.updateWorldMatrix(true, false);
    const se = v.scene.matrixWorld.elements, px = typeof ud.detail === 'number' ? ud.detail : e.relief ? rpx : null, shown = shownInScene(o, v.scene);
    for (const p of e.parts) {
      const t = p.twin, td = t.userData, m = partMaterial(e.relief && m0 ? reliefMaterial(m0) : m0, p);
      const grid = p.g.userData.gsGrid;   // (a relief's places are on a 16-bit grid of its own, slim.js: the twin's matrix puts them back where the mesh is)
      if (grid) t.matrix.multiplyMatrices(o.matrixWorld, grid.matrix); else t.matrix.copy(o.matrixWorld);
      // (the twin sits right under the scene: its own matrix is where the mesh is in the world's numbers, and its world matrix the
      // scene's times that, which while a view draws is a step back by the drawing's centre: origin.js)
      { const te = t.matrix.elements; te[12] -= se[12]; te[13] -= se[13]; te[14] -= se[14]; }
      t.matrixWorld.multiplyMatrices(v.scene.matrixWorld, t.matrix);
      t.visible = shown;
      if ((td.gsGlMat || t.material) !== m) { t.material = m; delete td.gsGlMat; }
      t.castShadow = o.castShadow; t.receiveShadow = o.receiveShadow; t.renderOrder = o.renderOrder;
      if (t.isDetailMesh) t.px = px; else t.cut.px = px;
      // (once it has drawn it is never hidden for a shader again: its mesh would have to stand in with a shader of its own to build, and for a moment neither drew)
      td.noAO = ud.noAO; td.noOcclude = ud.noOcclude; td.noContact = ud.noContact; td.noHold = ud.noHold || e.shown;
      if (e.kind === 'copies') t.syncCopies();
      else if (e.kind === 'cut' && shown && !quiet) cutUpdate(t, v.cam, ph);
    }
    // a smaller mesh on trial: what the last frame saved against what it cost (counted only while it was drawn)
    if (e.trial && e.shown && !quiet && shown) {
      let tris = 0, runs = 0; for (const p of e.parts) { drawnOf(p.twin, DRAWN); tris += DRAWN[0]; runs += DRAWN[1]; }
      if (runs) { e.wf++; e.gain += (e.full - tris) * TRI_MS - Math.max(0, runs - 1) * RUN_MS - MESH_MS * e.parts.length; }
      if (e.wf >= DETAIL_TRY) {
        if (e.gain <= 0) { DETAIL_RESTS.set(o, now + DETAIL_AGAIN); detailDrop(v, e); HD.info.detailRested = (HD.info.detailRested || 0) + 1; continue; }
        e.wf = 0; e.gain = 0;
      }
    }
  }
  // now and then: the scene's big meshes that aren't in yet (their clusters come from memory at once, or are asked for, a couple at a time)
  if (quiet || (now - D.t < DETAIL_SCAN && D.news === reliefNews.n)) return; D.t = now; D.news = reliefNews.n;
  eachShown(v.scene, o => {
    if (D.map.has(o)) return;
    let R = o.isMesh ? reliefOf(o) : undefined;
    // rock drawn with looks.rock gets real joints and grit by itself (relief.js): asked for the first time it is seen
    // and so do bricks, stone, cobbles, roof tiles and bark: a material that paints its bumps with a height picture
    if (!R && reliefOn && o.isMesh && !o.userData.noRelief && detailFits(o) && detailKind(o) === 'mesh') {
      const m = o.userData.gsGlMat || o.material;
      if (!RELIEF_TRIED.has(o) && (HD.rockRelief !== false && isRock(m) || HD.autoRelief !== false && hasBumps(m))) { RELIEF_TRIED.add(o); makeRelief(o, { auto: true }); }
      R = reliefOf(o);
    }
    if (R && reliefOn && reliefReady(o, R)) { if (detailFits(o) && !Array.isArray(o.material) && detailKind(o) === 'mesh') D.map.set(o, detailEntry(o, null, R)); return; }
    if (!detailable(o)) return;
    const rest = DETAIL_RESTS.get(o); if (rest && now < rest) return;   // (tried a moment ago, and it did not pay)
    const g = o.userData.gsLod?.base || o.geometry, e = detailEntry(o, g, null);
    if (!e) { NO_DETAIL.add(g); return; }
    // (cut-out leaves: never the rough merge; on bones or with blend shapes: measured in test poses too, detail.js moved)
    const opts = { sloppy: !e.cut, heads: o.isSkinnedMesh ? headsOf(o) : null, morphs: !!o.morphTargetInfluences?.length };
    let missing = 0;
    for (const p of e.parts) { try { p.cl = clustersNow(p.g, opts); } catch (err) { NO_DETAIL.add(g); return; } if (!p.cl) missing++; }
    if (missing && detailAsking >= DETAIL_ASK) return;
    D.map.set(o, e);
    if (!missing) return;
    detailAsking++;
    Promise.all(e.parts.map(p => p.cl || clustersFor(p.g, opts).then(c => { p.cl = c; }))).catch(() => { e.failed = true; }).finally(() => { detailAsking--; });
  });
}
// Detail for copies (HD.copies, on by default): the same idea for things placed many times. A set of copies
// (a gs.props kind, a perCopy() set: the copies library's InstancedMesh2) with no detail levels of its own
// gets them by itself: the mesh simplified a few times over in the detail worker (detail-build.js
// buildLevels: about a half, a fifth, a fifteenth... of its triangles, each with its measured error), kept
// by the mesh's content like clusters. Each copy is then drawn at the simplest level whose error is under
// LOD_PX pixels where it stands, so the swap can't be seen: the copies library picks a level by a copy's
// distance, and the distances are worked out here from the errors, the size the 3D is drawn at and the
// camera's field of view, and follow them (a scope's zoom, another graphics tier). Shadows come from the
// level drawn. A copy is near or far as a whole, so it gets a whole level, not a cut through clusters: a
// thing that is near and far at once (a cliff, a town wall) is better as a mesh of its own, which cluster
// detail then takes.
// Taken: sets of COPY_MIN_TRIS triangles a copy and COPY_MIN_ALL in all (userData.detail = true, which
// props.kind(..., { lod: 'auto' }) sets: from COPY_OWN_TRIS, however few copies). Every level in use is a
// draw of its own in the picture and in each shadow map, so a small set loses more in draws than it saves
// in triangles (two dozen rings of 768 triangles: 70 more draws on WebGL for 2% fewer triangles). Not for: sets with levels
// of their own, see-through, alpha-tested (leaves, grass), multi-material, skinned and morphing ones, and
// userData.detail = false or userData.noLod.
const COPY_MIN_TRIS = 200, COPY_MIN_ALL = 60000, COPY_OWN_TRIS = 60, COPY_ASK = 2;
const NO_LEVELS = new WeakSet();   // geometries that won't simplify, or can't be read
let copiesAsking = 0;
const copyMaterial = m => !!m && !Array.isArray(m) && !m.transparent && !(m.alphaTest > 0) && !m.alphaHash && !m.wireframe && !m.displacementMap && !m.positionNode;
function copyable(o) {
  if (!o.isInstancedMesh2 || o._parentLOD) return false;
  const ud = o.userData; if (ud.detail === false || ud.noLod || ud.gsLevels) return false;
  if (o.LODinfo?.render || o.LODinfo?.shadowRender || o.boneTexture || o.morphTexture || o.skeleton) return false;
  const g = o.geometry; if (!g || NO_LEVELS.has(g) || !copyMaterial(ud.gsGlMat || o.material)) return false;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;   // (a geometry's groups only matter with a list of materials, turned away above)
  const tris = (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3, n = o._instancesArrayCount || 0;
  return (ud.detail === true ? tris >= COPY_OWN_TRIS : tris >= COPY_MIN_TRIS && tris * n >= COPY_MIN_ALL) && canCluster(g);
}
// the biggest any copy is scaled (with the set's own scale), and how far a copy reaches from its own middle
function copyReach(o, e) {
  const n = o._instancesArrayCount || 0, D = o.matricesTexture?._data; let s2 = 0;
  if (D) for (let i = 0; i < n; i++) { const m = i * 16; s2 = Math.max(s2, D[m] * D[m] + D[m + 1] * D[m + 1] + D[m + 2] * D[m + 2], D[m + 4] * D[m + 4] + D[m + 5] * D[m + 5] + D[m + 6] * D[m + 6], D[m + 8] * D[m + 8] + D[m + 9] * D[m + 9] + D[m + 10] * D[m + 10]); }
  const w = o.matrixWorld.elements, ws = Math.sqrt(Math.max(w[0] * w[0] + w[1] * w[1] + w[2] * w[2], w[4] * w[4] + w[5] * w[5] + w[6] * w[6], w[8] * w[8] + w[9] * w[9] + w[10] * w[10]));
  const g = e.g; if (!g.boundingSphere) g.computeBoundingSphere();
  e.scale = (Math.sqrt(s2) || 1) * (ws || 1); e.reach = (g.boundingSphere.center.length() + g.boundingSphere.radius) * e.scale; e.count = n;
}
function copiesDrop(v, e) {
  const o = e.o, info = o.LODinfo; v.copies.map.delete(o);
  if (e.objs.length && info?.render) {
    for (const obj of e.objs) {
      const i = info.render.levels.findIndex(l => l.object === obj); if (i > 0) { info.render.levels.splice(i, 1); info.render.count.splice(i, 1); }
      const j = info.objects.indexOf(obj); if (j >= 0) info.objects.splice(j, 1);
      o.remove(obj);
      // The level owns its triangle list and its WebGL visibility buffer. The points are shared.
      for (const k of Object.keys(obj.geometry.attributes)) if (k !== 'instanceIndex') obj.geometry.deleteAttribute(k);
      obj.geometry.dispose();
    }
    if (info.render.levels.length <= 1) info.render = null;
    copiesNewTwin(o);
  }
  delete o.userData.gsLevels;
}
// (WebGPU draws a set through twins of its levels, hd3d-gpu.js gpuProps: made again for a new list of levels)
function copiesNewTwin(o) { const ud = o.userData; if (ud.gpuTwin) { ud.gpuTwin.dispose?.(); ud.gpuTwin.group.removeFromParent(); ud.gpuTwin = null; } }
function autoCopies(v, ph, now, quiet) {
  const C = v.copies ||= { map: new Map(), t: 0 };
  if (HD.copies === false) { for (const e of [...C.map.values()]) copiesDrop(v, e); return; }
  const scan = !quiet && now - C.t >= DETAIL_SCAN;
  const pe = v.cam.projectionMatrix.elements, K = pe[15] === 0 ? ph * Math.abs(pe[5]) * .5 : 0;   // pixels a metre covers at 1 m (0: a camera with no distance in it draws every copy whole)
  const far = (e, i) => K ? e.reach + e.lv.error[i] * e.scale * K / LOD_PX : 1e9;
  for (const e of C.map.values()) {
    const o = e.o, ud = o.userData, m = ud.gsGlMat || o.material;
    if (e.failed || o.geometry !== e.g || ud.detail === false || ud.noLod || !copyMaterial(m) || !inScene(o, v.scene) || (e.objs.length && o.LODinfo?.render?.levels.length !== e.objs.length + 1)) { copiesDrop(v, e); continue; }
    if (!e.lv) continue;   // still being built
    if (!e.objs.length) {
      if (!e.lv.levels) { NO_LEVELS.add(e.g); copiesDrop(v, e); continue; }
      copyReach(o, e);
      for (let i = 0; i < e.lv.levels; i++) { o.addLOD(levelGeometry(e.g, e.lv, i), m, far(e, i)); e.objs.push(o.LODinfo.objects.at(-1)); }
      e.k = K; ud.gsLevels = { levels: e.lv.levels, tris: Array.from(e.lv.count, c => c / 3), error: Array.from(e.lv.error) };
      copiesNewTwin(o);
    }
    // copies added or scaled since (looked at with the scan below); another zoom, field of view or picture size: the distances again
    if ((o._instancesArrayCount || 0) !== e.count || scan) { const s = e.scale, r = e.reach; copyReach(o, e); if (e.scale !== s || e.reach !== r) e.k = 0; }
    if (!(Math.abs(K - e.k) <= e.k * .03)) { e.k = K; for (let i = 0; i < e.objs.length; i++) o.updateLOD(i + 1, far(e, i)); }
    for (const obj of e.objs) { obj.castShadow = o.castShadow; obj.receiveShadow = o.receiveShadow; if ((obj.userData.gsGlMat || obj.material) !== m) { obj.material = m; delete obj.userData.gsGlMat; } }
  }
  if (!scan) return; C.t = now;
  eachShown(v.scene, o => {
    const ms = o.userData.gsMergedSets; if (ms) { for (const s of ms) if (!C.map.has(s) && copyable(s)) copiesAsk(C, s); return; }   // (sets drawn together, props-merge.js)
    const set = o.isInstancedMesh2 ? o : o.userData.gsTwin;   // (on WebGPU a set is itself hidden and its twins draw)
    if (!set?.isInstancedMesh2) return;   // particles and fluid mark their own twins with a boolean
    if (set.userData.gsLeafRungs) { fitSolidRungs(set, K); return; }
    if (!C.map.has(set) && copyable(set)) copiesAsk(C, set);
  });
}
function copiesAsk(C, o) {
  if (copiesAsking >= COPY_ASK) return;
  const e = { o, g: o.geometry, lv: null, objs: [], failed: false, k: 0, scale: 1, reach: 0, count: 0 };
  C.map.set(o, e); copiesAsking++;
  let p; try { p = levelsFor(e.g); } catch (err) { p = Promise.reject(err); }
  p.then(lv => { e.lv = lv; }, () => { e.failed = true; NO_LEVELS.add(e.g); }).finally(() => { copiesAsking--; });
}
// after the shader hold: a mesh hides once its twins are drawing (a twin whose shader is still building waits, and the mesh draws on)
function detailShow(v) {
  const D = v.details; if (!D?.map.size) return;
  for (const e of D.map.values()) {
    const o = e.o; if (!e.twin) continue;
    let held = false; for (const p of e.parts) if (p.twin.layers.mask & HOLD_BIT) held = true;
    if (held) {
      // (every part waits for the slowest: a person with their clothes drawn and their face not yet would be half there)
      for (const p of e.parts) if (!(p.twin.layers.mask & HOLD_BIT) && (p.twin.layers.mask & 1)) p.twin.layers.mask &= ~1;
      if (o.layers.mask === BATCH_BIT) o.layers.mask = 1;
      else if (o.layers.mask & HOLD_BIT) { o.layers.mask = (o.layers.mask | 1) & ~HOLD_BIT; v.held?.delete(o); }   // (the mesh stands in for its twins: it never waits as well)
    } else {
      for (const p of e.parts) if (!(p.twin.layers.mask & 1)) p.twin.layers.mask |= 1;
      const newly = !e.shown || o.layers.mask !== BATCH_BIT;
      e.shown = true; o.userData.gsDetailed = true; if (newly && e.kind === 'cut') { v._shAgain = 3; v._fadeOk = null; } if (o.layers.mask !== BATCH_BIT) { o.layers.mask = BATCH_BIT; v.occHid?.delete(o); v.held?.delete(o); }
    }
  }
}
// shadowLights(): scratch (no garbage per frame)
let SH_H = new Float64Array(40); const SH_S = new Sphere(), SH_P = new Vector3(), SH_LAST = new WeakMap();
const SKIN_DEPTH = new MeshDepthMaterial();
const INST_DEPTH = new MeshDepthMaterial(), INST_COL_DEPTH = new MeshDepthMaterial();
const BATCH_DEPTH = new MeshDepthMaterial(), BATCH_COL_DEPTH = new MeshDepthMaterial();
// A caster draws both its sides into the shadow maps (three draws only the side turned away from the light). From its far
// side alone, a thing that touches another (a wall under a ceiling, a skirting board on a wall, a box on the floor) is the
// shadow there at the very surface it touches: whatever is within the depth bias and a texel's slope of that surface is lit,
// and at a joint that is a thin line of sun along it, on WebGL and WebGPU alike (the contact shadows hid most of it on
// WebGPU). With the near side in the map the shadow at a joint starts the thing's whole thickness away. A lit surface is
// then tested against itself, which the normal offset (normalBias, every light the kit makes has one) keeps clean: the
// look-up point stands that far out along the surface's normal, so the surface is that far / cos(angle) behind it along
// the light. A one-sided sheet casts from either side now, as a one-sided wall turned away from the sun already did.
// HD.solidShadows = false gives three's own back again (and puts back what it changed).
function solidShadow(o) {
  const m = o.material; if (!m) return;
  if (Array.isArray(m)) { for (let i = 0; i < m.length; i++) solidSide(m[i]); } else solidSide(m);
}
function solidSide(m) {
  const on = HD.solidShadows !== false, mine = m.userData.gsSolid === true;
  if (on && !mine && m.side === 0 && m.shadowSide == null) { m.shadowSide = DoubleSide; m.userData.gsSolid = true; }
  else if (!on && mine) { m.shadowSide = null; delete m.userData.gsSolid; }
}
function ownDepthMat(o) {
  if (o.isInstancedMesh2 || o.isDetailMesh || o.isCutMesh || o.morphTexture || o.morphTargetInfluences) return;
  if (o.customDepthMaterial && !o.userData.gsOwnDepth) return;
  const g = o.geometry, m = o.material;
  if (!g || g.morphAttributes?.position || !m || Array.isArray(m) || m.alphaTest > 0 || m.alphaToCoverage || m.displacementMap || m.clipShadows || m.userData?.gsGpu) {
    if (o.userData.gsOwnDepth) { o.customDepthMaterial = undefined; delete o.userData.gsOwnDepth; }
    return;
  }
  let dm = null;
  if (o.isSkinnedMesh) dm = SKIN_DEPTH;
  else if (o.isInstancedMesh) dm = o.instanceColor ? INST_COL_DEPTH : INST_DEPTH;
  else if (o.isBatchedMesh) dm = o._colorsTexture ? BATCH_COL_DEPTH : BATCH_DEPTH;
  if (dm) { o.customDepthMaterial = dm; o.userData.gsOwnDepth = true; }
}
// the still/moving shadow split: frames before a thing counts as still, the layers that pick still or
// moving things for a shadow drawing (no camera of the game's draws them), and how many still triangles
// a light needs before keeping a copy pays for itself (the copy is one full-map depth copy per redraw)
const SH_STILL = 45, SH_STILL_BIT = 1 << 27, SH_MOVE_BIT = 1 << 28, SH_BITS = SH_STILL_BIT | SH_MOVE_BIT, SH_MIN_TRIS = 20000;
// the layer things wait on while their shaders build (holdNew): nothing draws it
const HOLD_LAYER = 29, HOLD_BIT = 1 << HOLD_LAYER;
// envCheck: the camera's view (scratch)
const VIEW_FR = new Frustum(), VIEW_M = new Matrix4();
// shadowAhead: the layer things are drawn on for their shadow shaders (alone), and how many kinds a frame once the round is under way, among how many things looked at
const PRE_BIT = 1 << 25, PRE_N = 6, PRE_LOOK = 400;
// what makes a thing need its own shader: its materials (and their versions), its kind and its geometry's layout
// (asked for every visible thing every frame: when nothing changed, the answer comes back without
// building any strings, so it leaves no garbage)
const KEYS = new WeakMap();
const matVer = m => m.transparent && m.side === DoubleSide && !m.forceSinglePass ? -1 : m.version;
function sameMats(c, mat, g) {
  if (c.g !== (g?.id ?? '')) return false;
  if (!Array.isArray(mat)) return c.n === -1 && c.m === mat && c.v === matVer(mat);
  if (c.n !== mat.length) return false;
  for (let i = 0; i < mat.length; i++) if (c.ids[i] !== mat[i].id || c.vs[i] !== matVer(mat[i])) return false;
  return true;
}
// (a list kept in fewer bytes, slim.js, is another layout to WebGPU, which builds a pipeline for each: so it is part of the key.
// A plain list of whole numbers, a skinned mesh's bones, is all one kind: three.js widens it to 32 bits in place the first time it
// is sent on WebGPU, and a key that changed then would have the mesh held for its shader a second time)
const listKind = a => {
  const A = a.array, x = a.isInterleavedBufferAttribute === true; if (!A || (!x && A instanceof Float32Array)) return '';
  const name = A.constructor.name;
  if (!x && !a.normalized && name[0] !== 'F') return name[0] === 'U' ? ':u' : ':i';
  return ':' + name[0] + A.BYTES_PER_ELEMENT + (a.normalized ? 'n' : '') + (x ? 'x' : '');
};
function shaderKey(o) {
  const mat = o.material, g = o.geometry, c = KEYS.get(o), pk = SKIN_POOLED.has(o.userData.gsPoseOf || o);   // (pk: posed once a frame on the chip, skin-gpu.js: other shaders)
  if (c && c.rs === o.receiveShadow && c.pk === pk && sameMats(c, mat, g)) return c.key;
  const ms = Array.isArray(mat) ? mat : [mat];
  // (three draws a two-sided see-through material as back faces then front faces, marking it changed for each,
  // so its version climbs every frame: its shaders are the same, so the version is left out, or holdNew
  // took it for a new shader every frame and kept it hidden for good)
  const sig = ms.map(m => m.id + '.' + (m.transparent && m.side === DoubleSide && !m.forceSinglePass ? 'd' : m.version)).join(',') + '|' + (g?.id ?? '');
  if (c?.sig === sig && c.pk === pk) { remember(o, c.sig, c.key, mat, g); return c.key; }
  const key = sig.replace(/\|.*$/, '') + '|' + (o.isSkinnedMesh ? 's' : '') + (o.isInstancedMesh ? 'i' : '') + (o.isBatchedMesh ? 'b' : '') + (o.isPoints ? 'p' : o.isLine ? 'l' : o.isSprite ? 'S' : '') +
    (o.morphTargetInfluences ? 'm' : '') + (g ? '|' + Object.keys(g.attributes).sort().map(k => k + listKind(g.attributes[k])).join(',') + (g.index ? '+i' : '') + '|' + Object.keys(g.morphAttributes || {}).join(',') : '') +
    // (three keys a shader by whether the thing takes shadows too: two things of one material and layout, one taking shadows,
    // were one to the kit, so the second, built for neither, drew its shader in the frame it first showed: Long Shadow's
    // mission 2 intro, two in its first frame, 126 and 69 ms on the build machine)
    (o.receiveShadow ? '+r' : '') + (pk ? '+k' : '');
  remember(o, sig, key, mat, g);
  return key;
}
// the key a thing would have with material m on it (its close-up twin, before that is swapped in), kept for each thing
const KEYS_AS = new WeakMap();
function shaderKeyAs(o, m) {
  const c = KEYS_AS.get(o), g = o.geometry?.id ?? '', pk = SKIN_POOLED.has(o.userData.gsPoseOf || o);
  if (c && c.m === m && c.v === m.version && c.g === g && c.rs === o.receiveShadow && c.pk === pk) return c.key;
  const keep = o.material, was = KEYS.get(o);
  o.material = m; KEYS.delete(o);
  const key = shaderKey(o);
  o.material = keep; if (was) KEYS.set(o, was); else KEYS.delete(o);
  KEYS_AS.set(o, { m, v: m.version, g, rs: o.receiveShadow, pk, key });
  return key;
}
function remember(o, sig, key, mat, g) {
  const arr = Array.isArray(mat);
  KEYS.set(o, { sig, key, rs: o.receiveShadow, pk: SKIN_POOLED.has(o.userData.gsPoseOf || o), g: g?.id ?? '', n: arr ? mat.length : -1, m: arr ? null : mat, v: arr ? 0 : matVer(mat),
    ids: arr ? mat.map(m => m.id) : null, vs: arr ? mat.map(matVer) : null });
}
// How far a sun's shadow test is pushed back towards the light (its depth bias), in metres: a few millimetres and a quarter of a
// texel of its map, never under four steps of a 16-bit map (hd3d-gpu.js SHADOW_16). It was a flat 4.8 cm (.0004 of follow()'s
// 119 m) and 3 cm in fit(): every surface within that of the back of what shades it was lit, so light leaked along every joint
// of walls and ceilings in a band and under things standing on the ground. A lit surface is tested against its own near
// side in the map (solidShadow), which the normal offset (normalBias, set here too) keeps clean, so it needs no more.
const BIAS_M = .006;
function followBias(s, size) {
  const c = s.shadow.camera, depth = c.far - c.near, tex = 2 * size / (s.shadow.mapSize.x || 1024);
  s.shadow.bias = -Math.max((BIAS_M + tex * .25) / depth, 4 / 65535);
  // (the normal offset: 4 cm, and never under most of a texel: a lit surface is tested against its own near side in the
  // map, solidShadow, and a texel's depth across a slope must stay inside it)
  s.shadow.normalBias = Math.max(.04, tex * .6);
}
export function sun(col = '#fff2d8', i = 3, size = 18, dir = [-.45, 1, .35]) {
  const s = new DirectionalLight(col, i), c = s.shadow.camera, d = new Vector3(...dir).normalize(), want = d.clone();
  s.castShadow = true; c.left = c.bottom = -size; c.right = c.top = size; c.near = 1; c.far = 120;
  s.shadow.radius = 2; followBias(s, size);
  s.setTier = T => { s.tierShadow = T.shadow; s.castShadow = T.shadow > 0; if (T.shadow && s.shadow.mapSize.x !== T.shadow * 2) shadowSize(s.shadow, T.shadow * 2); if (!s.fitted) followBias(s, size); };
  s.dir = d;
  // soft shadows that stay sharp where things touch and spread with height (PCSS on WebGPU, hd3d-gpu.js
  // pcss); deg is the sun's width in the sky (the real sun is .5; 2 reads as a soft summer day). WebGL
  // phones get an evenly softer edge. Call it when making the sun, before the first frame.
  s.softShadows = (deg = 2) => { s.gsSoft = deg; s.shadow.radius = 2 + Math.min(3, deg * .75); if (s.nearLight) { s.nearLight.gsSoft = deg; s.nearLight.shadow.radius = s.shadow.radius; } return s; };
  // Where the sun is wanted (s.want), and where the light and its shadows point (s.dir, what follow() and fit() place
  // it by): the second turns to the first in steps (HD.sunStep says why), and at once the first time it is aimed.
  s.want = want; s.step = null;   // (step: degrees for this sun; null takes HD.sunStep, 0 turns at every change)
  let aimed = false;
  s.aim = (x, y, z) => {
    if (x?.isVector3) want.copy(x); else want.set(x, y, z); want.normalize();
    const step = s.step ?? HD.sunStep ?? 0;
    if (!aimed || !(step > 0) || !(want.dot(d) > Math.cos(step * Math.PI / 180))) { d.copy(want); aimed = true; }
    return s;
  };
  s.follow = (x, y, z) => {
    if (s.fitted) { s.fitted = false; c.left = c.bottom = -size; c.right = c.top = size; c.near = 1; c.far = 120; c.updateProjectionMatrix(); followBias(s, size); }
    if (HD.shadowTiles === false) {
      const tx = 2 * size / s.shadow.mapSize.x; x = Math.round(x / tx) * tx; z = Math.round(z / tx) * tx;
      s.target.position.set(x, y, z); s.position.set(x + d.x * 50, y + d.y * 50, z + d.z * 50); s.target.updateMatrixWorld();
      return;
    }
    // The middle of the shadow moves a tile of its map at a time (a sixteenth of its width), along the
    // light's own sideways directions, and in depth only once it is well out: between steps the light
    // stays where it is, so nothing is drawn again for it, and at a step the map slides by a whole tile
    // and only the tiles that come in are drawn (shadow-tiles.js). A tile is a whole number of texels,
    // so shadow edges don't crawl. (A step is taken a little late, so standing on a tile's edge doesn't
    // step back and forth.)
    FZ.copy(d); FX.crossVectors(UPV, FZ); if (FX.lengthSq() < 1e-8) FX.set(1, 0, 0); FX.normalize(); FY.crossVectors(FZ, FX);
    const tw = 2 * size / TILES, a = x * FX.x + y * FX.y + z * FX.z, b = x * FY.x + y * FY.y + z * FY.z, e = x * FZ.x + y * FZ.y + z * FZ.z, at = s.gsAt ||= [NaN, NaN, NaN];
    if (!(Math.abs(a - at[0]) <= .6 * tw)) at[0] = Math.round(a / tw) * tw;
    if (!(Math.abs(b - at[1]) <= .6 * tw)) at[1] = Math.round(b / tw) * tw;
    // (in depth by whole steps of a 16-bit map, 1024 of them, 1.86 m: the kept copy moved deeper by a step in
    // depth lands on the map's own numbers again and again, with nothing rounded each time: hd3d-gpu.js SHADOW_16)
    const zs = 1024 * (c.far - c.near) / 65535;
    if (!(Math.abs(e - at[2]) <= 10)) at[2] = Math.round(e / zs) * zs;
    s.target.position.copy(FX).multiplyScalar(at[0]).addScaledVector(FY, at[1]).addScaledVector(FZ, at[2]);
    s.position.copy(s.target.position).addScaledVector(FZ, 50); s.target.updateMatrixWorld();
  };
  s.fit = (view, o = {}) => {
    const r = fitShadow(s, view, o), nf = o.near || 0;
    // a near cascade (high and ultra, with v.air on): a second, sharp shadow over the first `near` metres
    if (nf > 0 && s.castShadow && (s.tierShadow ?? 1024) >= 1024 && s.parent && view._air) {
      let n = s.nearLight;
      if (!n) { n = s.nearLight = new DirectionalLight(); n.name = 'sun-near'; n.dir = d; n.shadow.radius = s.shadow.radius; n.gsSoft = s.gsSoft; }
      if (n.parent !== s.parent) s.parent.add(n, n.target);
      n.visible = true; n.castShadow = true; n.color.copy(s.color); n.intensity = s.intensity;
      const ms = s.shadow.mapSize.x; if (n.shadow.mapSize.x !== ms) shadowSize(n.shadow, ms);
      const no = s._nearOpts ||= {};
      for (const k in no) delete no[k];
      Object.assign(no, o); no.far = nf; no.around = 0; no.max = nf * 2;
      fitShadow(n, view, no);
      const cas = view.cascade || (view.cascade = { near: n, far: s, fade: .06 });
      cas.near = n; cas.far = s; cas.fade = o.fade ?? .06;
    } else if (s.nearLight?.visible) { s.nearLight.visible = false; view.cascade = null; }
    return r;
  };
  return s;
}
// Fitting the sun's shadow to the view. Rays across the screen find what can be seen: where they meet
// the ground (o.ground(x, z) gives its height) or, without a ground function, the part of each ray
// between the heights o.low and o.high. Those points, and points o.tall metres above them (houses,
// trees, people), are boxed in the light's own frame. The box grows and shrinks in steps and its
// centre snaps to whole tiles of the shadow map (whole texels with HD.shadowTiles off), so turning the
// camera doesn't make shadow edges crawl and the map's tiles can be kept (shadow-tiles.js).
// around: k keeps the box to k times the distance to what's in the middle of the view (a scope looking
// across a valley: sharp shadows round the target instead of thin ones over the hills behind it).
// A box that changes size (or a light that moves up or down, or a depth range that changes) means the
// whole map is drawn again, so in tiles the box grows at once but shrinks only once it has been too big
// for SHRINK_HOLD fits in a row (frames: a second and a half at 60 fps), and the light's height and depth
// grow with ROOM metres to spare: looking round from one place (what's in view nearer, then further, then
// nearer again) keeps the box it has instead of drawing every shadow again every other frame. A camera that
// zooms (its fov or zoom changes, or around is turned on or off: a scope going up) is fitted at once.
const SHRINK_HOLD = 90, ROOM = 40;
const FX = new Vector3(), FY = new Vector3(), FZ = new Vector3(), FP = new Vector3(), FR = new Vector3(), UPV = new Vector3(0, 1, 0);
const step4 = h => 2 ** (Math.ceil(Math.log2(Math.max(h, 1)) * 4) / 4);
// v.faceLight(): the spot placed beside the camera and aimed at the face (the head bone's point between the eyes, 16.5 cm up from where the
// head turns and 9 cm forward), its cone a little wider than a head where it lands and its reach a little past it; brightness by distance,
// so the face gets the same light near or far
const _fa = new Vector3(), _fc = new Vector3(), _fr = new Vector3(), _fu = new Vector3();
function aimFaceLight(v) {
  const F = v.faceLit, L = F.light, cam = v.cam, p = F.person;
  if (F.head) { F.head.updateWorldMatrix(true, false); F.head.localToWorld(_fa.set(0, .165, .09)); } else if (p.isObject3D) { p.updateWorldMatrix(true, false); _fa.setFromMatrixPosition(p.matrixWorld); } else return;
  // Both the light and its target belong to the scene, so place them in game coordinates.
  if ((ORIGIN.x || ORIGIN.z) && inScene(F.head || p, v.scene)) _fa.add(ORIGIN);
  lampCamera(v, _fc); const d = Math.max(.3, _fc.distanceTo(_fa));
  _fr.setFromMatrixColumn(cam.matrixWorld, 0); _fu.setFromMatrixColumn(cam.matrixWorld, 1);
  L.position.copy(_fc).addScaledVector(_fr, F.side * .45 * d).addScaledVector(_fu, F.up * .45 * d);
  const dl = L.position.distanceTo(_fa); L.target.position.copy(_fa); L.target.updateMatrixWorld();
  L.distance = dl * 1.8; L.angle = Math.min(1, Math.atan(.3 / dl)); L.intensity = F.strength * dl * dl;
}
function fitShadow(s, view, { far = 250, ground = null, low = -5, high = 30, tall = 20, margin = 3, rays = 5, max = 500, soft = 1, around = 0 } = {}) {
  const cam = view.cam, c = s.shadow.camera, d = s.dir, o = cam.position;
  cam.updateMatrixWorld();
  const reach = (dx, dy, dz, lim) => {   // how far a ray goes before it meets the ground (lim if it doesn't)
    let t = cam.near, prev = t;
    while (t < lim) { const g = ground(o.x + dx * t, o.z + dz * t); if (g != null && o.y + dy * t <= g) break; prev = t; t += .5 + t * .04; }
    if (t >= lim) return lim;
    let a = prev, b = t; for (let k = 0; k < 5; k++) { const m = (a + b) / 2, g = ground(o.x + dx * m, o.z + dz * m); if (g != null && o.y + dy * m <= g) b = m; else a = m; }
    return b;
  };
  if (around > 0 && ground) { FR.set(0, 0, .5).unproject(cam).sub(o).normalize(); const tc = reach(FR.x, FR.y, FR.z, far); if (tc < far) far = Math.min(far, tc * around + margin); }
  FZ.copy(d); FX.crossVectors(UPV, FZ); if (FX.lengthSq() < 1e-8) FX.set(1, 0, 0); FX.normalize(); FY.crossVectors(FZ, FX);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity, n = 0;
  const add = p => { const a = p.dot(FX), b = p.dot(FY), e = p.dot(FZ); if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b; if (e < z0) z0 = e; if (e > z1) z1 = e; n++; };
  const both = p => { add(p); p.y += tall; add(p); };
  for (let i = 0; i < rays; i++) for (let j = 0; j < rays; j++) {
    FR.set(i / (rays - 1) * 2 - 1, j / (rays - 1) * 2 - 1, .5).unproject(cam).sub(o).normalize();
    if (ground) {
      // out along the ray until it meets the ground (bigger steps further away), then home in
      const t = reach(FR.x, FR.y, FR.z, far);
      if (t >= far && o.y + FR.y * t > high + tall) continue;   // only sky that way
      both(FP.copy(o).addScaledVector(FR, t));
    } else {
      let ta = cam.near, tb = far;
      if (Math.abs(FR.y) > 1e-6) { const t1 = (low - o.y) / FR.y, t2 = (high - o.y) / FR.y; ta = Math.max(ta, Math.min(t1, t2)); tb = Math.min(tb, Math.max(t1, t2)); }
      else if (o.y < low || o.y > high) continue;
      if (ta > tb) continue;
      add(FP.copy(o).addScaledVector(FR, ta)); add(FP.copy(o).addScaledVector(FR, tb));
    }
  }
  if (!n) { const g = ground ? ground(o.x, o.z) ?? o.y : o.y; both(FP.set(o.x, g, o.z)); }
  const msz = s.shadow.mapSize.x || 1024, tiles = HD.shadowTiles !== false, was = tiles ? s.gsFit ||= { hx: 0, hy: 0, cx: NaN, cy: NaN, top: NaN, depth: NaN, big: 0, lens: NaN, around: 0 } : null;
  // (in tiles, shadow-tiles.js: the box is a little bigger, so that its middle can go a tile at a time and
  // still cover what is seen, and it is kept while it is no more than a step too big, so a camera on
  // the edge of a step doesn't have every shadow drawn again each frame)
  const grow = tiles ? TILES / (TILES - 1.2) : 1;
  let hx = Math.min(max, step4(((x1 - x0) / 2 + margin) * grow)), hy = Math.min(max, step4(((y1 - y0) / 2 + margin) * grow));
  // the light sits above the tallest thing that could shade what's seen, low suns further off; the depth reaches below the lowest
  let top = Math.ceil((z1 + tall / Math.max(d.y, .05) + 10) / 10) * 10;
  const deep = t => Math.ceil((t - z0 + 20) / 10) * 10;
  let depth = deep(top);
  if (tiles) {
    // the box it has, while it still covers what is seen: kept while snug (no more than a step too big, and the light no more than
    // ROOM * 2 too high or deep), and for SHRINK_HOLD fits when too big (what's in view may be further off again in a moment)
    const fits = was.hx >= hx && was.hy >= hy && was.top >= top && was.depth >= deep(was.top);
    const snug = fits && was.hx <= hx * 1.2 && was.hy <= hy * 1.2 && was.top <= top + ROOM * 2 && was.depth <= deep(was.top) + ROOM * 2;
    const lens = cam.fov / (cam.zoom || 1), zoomed = Math.abs(lens - was.lens) > was.lens * .01 || around !== was.around;
    was.lens = lens; was.around = around;
    if (fits && !zoomed && (snug || ++was.big < SHRINK_HOLD)) { hx = was.hx; hy = was.hy; top = was.top; depth = was.depth; if (snug) was.big = 0; }
    else { top += ROOM; depth = deep(top) + ROOM; was.big = 0; }   // (grown, or shrunk at last: the box as needed, the light with room)
  }
  // too big to cover it all: keep the camera's end of it
  let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; const ox = o.dot(FX), oy = o.dot(FY);
  if ((x1 - x0) / 2 + margin > hx) cx = Math.min(Math.max(cx, ox - hx + margin), ox + hx - margin);
  if ((y1 - y0) / 2 + margin > hy) cy = Math.min(Math.max(cy, oy - hy + margin), oy + hy - margin);
  const tx = 2 * hx / (tiles ? TILES : msz), ty = 2 * hy / (tiles ? TILES : msz);
  if (tiles) {
    if (was.hx === hx && Math.abs(cx - was.cx) <= .6 * tx) cx = was.cx; else cx = Math.round(cx / tx) * tx;
    if (was.hy === hy && Math.abs(cy - was.cy) <= .6 * ty) cy = was.cy; else cy = Math.round(cy / ty) * ty;
  } else { cx = Math.round(cx / tx) * tx; cy = Math.round(cy / ty) * ty; }
  if (tiles) { was.hx = hx; was.hy = hy; was.cx = cx; was.cy = cy; was.top = top; was.depth = depth; }
  FP.copy(FX).multiplyScalar(cx).addScaledVector(FY, cy).addScaledVector(FZ, top);
  s.position.copy(FP); s.target.position.copy(FP).sub(FZ); s.target.updateMatrixWorld();
  if (c.right !== hx || c.top !== hy || c.far !== depth || !s.fitted) { c.left = -hx; c.right = hx; c.bottom = -hy; c.top = hy; c.near = .5; c.far = depth; c.updateProjectionMatrix(); view.shadowsDirty?.(); }
  s.fitted = true;
  const tex = Math.max(2 * hx / msz, 2 * hy / msz); s.shadow.normalBias = tex * 1.2 * soft;
  // (never under four steps of a 16-bit map, hd3d-gpu.js SHADOW_16: a box more than 500 m deep, where 3 cm is fewer)
  s.shadow.bias = -Math.max((BIAS_M + tex * .25) / depth, 4 / 65535);
  return { width: hx * 2, height: hy * 2, texel: tex };
}
/** A shadow-casting spotlight (torch, searchlight) whose shadow follows the quality tier. */
// Area lights (gs.hd.panel): light from a glowing rectangle (a window, a TV, a striplight, a softbox),
// with the soft, stretched highlights a point light can't make. three.js's RectAreaLight, lit by
// the LTC method (Heitz et al.) on both backends; its 300 KB of tables load the first time a game
// makes one (the light stays dark until then, a moment). No shadows: pair with a spot for those.
let AREA = null, AREA_LTC = null, AREA_GPU = false; const AREA_WAIT = [];
function areaTables() {
  return AREA ||= Promise.all([import('three/examples/jsm/lights/RectAreaLightUniformsLib.js'), import('three/examples/jsm/lights/RectAreaLightTexturesLib.js')])
    .then(([u, t]) => { u.RectAreaLightUniformsLib.init(); AREA_LTC = t.RectAreaLightTexturesLib; for (const l of AREA_WAIT) l.visible = true; AREA_WAIT.length = 0; }, () => { AREA = null; });
}
/** A glowing rectangle of light, w x h metres, shining out of its front (-z; aim it with lookAt).
 * { glow: true } also shows the rectangle itself, in the light's colour. */
export function panel(col = '#fff4e6', i = 8, w = 1, h = 1, { glow = false } = {}) {
  const l = new RectAreaLight(col, i, w, h);
  if (!AREA_LTC) { l.visible = false; AREA_WAIT.push(l); areaTables(); }
  if (glow) { const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: col, side: 2 })); m.material.color.multiplyScalar(Math.min(4, i / 4)); m.userData.noLod = true; l.add(m); }
  return l;
}
export function spot(col = '#fff2e0', i = 30, dist = 16, angle = .5) {
  const s = new SpotLight(col, i, dist, angle, .55, 1.6);
  s.castShadow = true; s.shadow.bias = -.0004; s.shadow.normalBias = .02; s.shadow.camera.near = .2; s.shadow.radius = 3;
  s.setTier = T => { s.castShadow = T.shadow > 0; if (T.shadow && s.shadow.mapSize.x !== T.shadow) shadowSize(s.shadow, T.shadow); };
  return s;
}

/**
 * A neon tube along points ([[x, y, z], ...] or Vector3s, a straight run between each): a glowing tube (it blooms) and
 * the lamp spots that light the world from it (tube lights: on WebGPU a wet road under it shows a long streak of its
 * colour). colour, thick (tube radius, m), glow (how bright the tube itself looks), i (light strength), reach (metres
 * it lights), lights (how many tube lights stand for it: its longest runs). Add the group to the scene; pass
 * n.spots() to v.placeLamps each frame (they follow the group wherever it is moved).
 */
export function neon(points, { colour = '#ff3d8b', thick = .025, glow = 5, i = 3, reach = 6, lights = 3 } = {}) {
  const P = points.map(p => p.isVector3 ? p.clone() : new Vector3(p[0], p[1], p[2]));
  const g = new Group(), m = new MeshStandardMaterial({ color: '#000', emissive: new Color(colour), emissiveIntensity: glow, roughness: .3 }); g.name = 'neon';
  for (let k = 1; k < P.length; k++) {
    const a = P[k - 1], b = P[k], len = a.distanceTo(b); if (len < 1e-4) continue;
    const t = new Mesh(new CylinderGeometry(thick, thick, len + thick, 8, 1), m); t.position.copy(a).add(b).multiplyScalar(.5);
    t.quaternion.setFromUnitVectors(UPV, FR.subVectors(b, a).normalize()); t.castShadow = false; t.userData.noContact = true; t.userData.noLod = true; g.add(t);
  }
  // the lights: the longest runs, each its own tube
  const runs = []; for (let k = 1; k < P.length; k++) runs.push([k, P[k - 1].distanceTo(P[k])]);
  runs.sort((a, b) => b[1] - a[1]); runs.length = Math.min(runs.length, Math.max(1, lights));
  const out = runs.map(([k]) => ({ a: P[k - 1], b: P[k], s: { x: 0, y: 0, z: 0, tube: [0, 0, 0], col: colour, i, reach } }));
  const A = new Vector3(), B = new Vector3();
  g.spots = (list = []) => { g.updateWorldMatrix(true, false); for (const o of out) { A.copy(o.a).applyMatrix4(g.matrixWorld); B.copy(o.b).applyMatrix4(g.matrixWorld); o.s.x = A.x; o.s.y = A.y; o.s.z = A.z; o.s.tube[0] = B.x; o.s.tube[1] = B.y; o.s.tube[2] = B.z; list.push(o.s); } return list; };
  g.material = m;
  return g;
}
/**
 * A glowing sign, w x h metres, facing +z (turn the group to aim it): paint(ctx, pw, ph) draws its face in a canvas
 * (text, a shape; what is bright glows), and it lights what is in front of it as a sign does (a rect light on WebGPU,
 * a lamp at its middle on WebGL). colour: its light's colour (the face's own colours glow as they are); glow, i,
 * reach, px (the canvas's pixels a metre). picture: true lights with its own picture instead (a TV, a video wall, a
 * stained window): each part of its light takes the colour of the part of the face it comes from (WebGPU; on WebGL
 * the face's average colour), and colour, white by default, tints it. g.paint(fn) paints the face again (each frame
 * for a screen that plays; the light follows). Pass s.spots() to v.placeLamps each frame.
 */
export function sign(w, h, paint, { picture = false, colour = picture ? '#ffffff' : '#ffd9a0', glow = 3, i = 4, reach = 7, px = 128 } = {}) {
  const cv = document.createElement('canvas'); cv.width = Math.max(8, Math.round(w * px)); cv.height = Math.max(8, Math.round(h * px));
  const c = cv.getContext('2d', { willReadFrequently: true }); c.fillStyle = '#000'; c.fillRect(0, 0, cv.width, cv.height); paint?.(c, cv.width, cv.height);
  const tex = new CanvasTexture(cv); tex.colorSpace = SRGBColorSpace;
  const m = new MeshStandardMaterial({ color: '#111', emissive: '#fff', emissiveMap: tex, emissiveIntensity: glow, roughness: .4 });
  const g = new Group(), face = new Mesh(new PlaneGeometry(w, h), m); face.userData.noContact = true; face.userData.noLod = true; g.add(face); g.name = 'sign';
  const s = { x: 0, y: 0, z: 0, col: colour, i, reach, rect: { w, h, normal: [0, 0, 1] }, picture: picture ? tex : undefined }, A = new Vector3(), N = new Vector3();
  g.spots = (list = []) => {
    g.updateWorldMatrix(true, false); A.setFromMatrixPosition(g.matrixWorld); N.set(0, 0, 1).transformDirection(g.matrixWorld);
    // (WebGL lights a sign from a lamp at its middle: a little in front, so the wall it hangs on is lit too)
    s.x = A.x + N.x * .05; s.y = A.y + N.y * .05; s.z = A.z + N.z * .05; s.rect.normal[0] = N.x; s.rect.normal[1] = N.y; s.rect.normal[2] = N.z; list.push(s); return list;
  };
  g.paint = fn => { c.fillStyle = '#000'; c.fillRect(0, 0, cv.width, cv.height); fn?.(c, cv.width, cv.height); tex.needsUpdate = true; return g; };
  g.material = m; g.texture = tex;
  return g;
}

/* ---------- contact shadows ---------- */
// The soft shadow right under things, made the usual way: render what's above the floor from below
// as darkness by height into a small texture, blur it, and lay it on the floor. Cheap and looks
// right for AR (things sit on your real floor) and for Next Gen on phones without real shadows.
export class ContactShadows {
  constructor({ y = 0, size = 8, blur = 2.5, darkness = 1.2, opacity = .55, height = 1.2 } = {}) {
    Object.assign(this, { size, blurAmount: blur, height });
    this.group = new Group(); this.group.position.y = y + .003; this.res = 0;
    this.mat = new MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, toneMapped: false });
    this.plane = new Mesh(new PlaneGeometry(size, size).rotateX(Math.PI / 2), this.mat);
    this.plane.renderOrder = 1; this.plane.scale.y = -1; this.plane.userData.noContact = true; this.group.add(this.plane);
    this.cam = new OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 0, height); this.cam.rotation.x = Math.PI / 2; this.group.add(this.cam);
    this.cam.layers.enable(BODY_LAYER);   // (people's shadow bodies: scene-list.js)
    this.depth = new MeshDepthMaterial(); this.depth.depthTest = this.depth.depthWrite = false;
    this.depth.userData.dark = { value: darkness };
    this.depth.onBeforeCompile = sh => {
      sh.uniforms.darkness = this.depth.userData.dark;
      sh.fragmentShader = 'uniform float darkness;\n' + sh.fragmentShader.replace('gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );', 'gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * darkness );');
    };
    this.hBlur = new ShaderMaterial(HorizontalBlurShader); this.hBlur.depthTest = false;
    this.vBlur = new ShaderMaterial(VerticalBlurShader); this.vBlur.depthTest = false;
    this.quad = new FullScreenQuad(null);
  }
  /** Moves the shadow area to centre on x, z (follow the action in a big level). */
  at(x, z) { this.group.position.x = x; this.group.position.z = z; return this; }
  set(res) {
    if (res === this.res) return;
    this.rt?.dispose(); this.rt2?.dispose(); this.res = res;
    if (!res) { this.rt = this.rt2 = null; this.mat.map = null; return; }
    this.rt = new WebGLRenderTarget(res, res); this.rt.texture.generateMipmaps = false;
    this.rt2 = new WebGLRenderTarget(res, res); this.rt2.texture.generateMipmaps = false;
    this.mat.map = this.rt.texture; this.mat.needsUpdate = true;
  }
  blur(r, amount) {
    this.hBlur.uniforms.tDiffuse.value = this.rt.texture; this.hBlur.uniforms.h.value = amount / 256;
    this.quad.material = this.hBlur; r.setRenderTarget(this.rt2); this.quad.render(r);
    this.vBlur.uniforms.tDiffuse.value = this.rt2.texture; this.vBlur.uniforms.v.value = amount / 256;
    this.quad.material = this.vBlur; r.setRenderTarget(this.rt); this.quad.render(r);
  }
  update(r, scene, res) {
    if (this.enabled === false) res = 0;
    this.set(res); this.plane.visible = !!res; if (!res) return;
    if (this.mat.map !== this.rt.texture) { this.mat.map = this.rt.texture; this.mat.needsUpdate = true; }   // back from WebGPU (hd3d-gpu.js gpuContact)
    // only things that cast shadows go in (not floors, shadow catchers or effects)
    const hidden = [];
    eachShown(scene, o => { if ((o.isMesh || o.isPoints || o.isSprite || o.isLine) && (!o.castShadow || o.userData.noContact)) hidden.push(o); });
    for (const o of hidden) o.visible = false;
    const bg = scene.background, fog = scene.fog, prevT = r.getRenderTarget(), clr = r.getClearAlpha(), auto = r.autoClear;
    scene.background = null; scene.fog = null; scene.overrideMaterial = this.depth;
    r.setClearAlpha(0); r.autoClear = true; r.setRenderTarget(this.rt); r.clear(); r.render(scene, this.cam);
    scene.overrideMaterial = null; scene.background = bg; scene.fog = fog;
    for (const o of hidden) o.visible = true;
    this.blur(r, this.blurAmount); this.blur(r, this.blurAmount * .4);
    r.setRenderTarget(prevT); r.setClearAlpha(clr); r.autoClear = auto;
  }
}

// per-frame work, timed while the frame lab is open (prof.js)
timed(HDView.prototype, 'render', '3D render');

// ready-made decal pictures for v.decal (decal-marks.js): signs, stencils, stains and damage, with a distress pass
export { mark, marks, distress } from './decal-marks.js';
export { Mirror } from './hd-mirror.js';
/** The last view drawn, for the frame lab's "Small triangles" line (tri-size.js measures it). */
export const labView = () => lastView;
