// The Next Gen look on WebGPU: three.js's WebGPURenderer with the screen effects written as TSL nodes.
// It loads on any device that has WebGPU (there is no setting: WebGPU where supported, else WebGL);
// gpu.js imports it. hd3d.js asks gpuFits(view) each frame and draws a view here only when
// everything in it has a WebGPU version, so a game with a part that doesn't yet (docs/webgpu-move.md)
// keeps drawing on WebGL as before.
//
// The pieces match hd3d.js's FINAL_EFFECTS one for one (bloom, grade, glare, tone, vignette, grain,
// hurt, smoothing), plus three's own GTAO for ambient occlusion and the outdoor air as a fog node.
// scripts/look-compare.cjs --webgpu draws the same scenes both ways and compares them.
// Kit use only.
import { StandardDrawingPipeline, RenderPipeline, PMREMGenerator, UnsignedShortType, UnsignedInt101111Type, RGBFormat, Vector2, Vector3, Vector4, Color, BackSide, Sprite, Group, InstancedMesh, BufferGeometry, Frustum, Sphere, InstancedBufferAttribute as IBA, SpriteNodeMaterial, InstancedBufferAttribute, AdditiveBlending, NormalBlending, Node, BlendMode, MaterialBlending,
  MeshBasicNodeMaterial, NodeMaterial, Data3DTexture, LinearMipmapLinearFilter, RectAreaLightNode, MeshSSSNodeMaterial, PhysicalLightingModel, MeshStandardNodeMaterial, MeshPhysicalNodeMaterial, QuadMesh, MRTNode, OutputStructNode, PMREMNode, CubeRenderTarget, CubeCamera, RenderTarget, Texture, Matrix4, HalfFloatType, FloatType, DepthTexture, NearestFilter, Storage3DTexture, LinearFilter, LessEqualCompare, NoToneMapping, ACESFilmicToneMapping, AgXToneMapping, NeutralToneMapping, SRGBColorSpace, LinearSRGBColorSpace, ShadowNode, DataTexture, RedFormat, RGFormat, UnsignedByteType, NoColorSpace, NodeBuilder, Mesh, BufferAttribute, OrthographicCamera, AlwaysDepth, RepeatWrapping , FramebufferTexture, RGBAFormat, ClampToEdgeWrapping, InterleavedBufferAttribute } from 'three/webgpu';
import {
  pass, mrt, output, velocity, normalView, uniform, texture, screenUV, context, screenCoordinate, screenSize, renderOutput, Fn,
  vec2, vec3, vec4, float, mix, smoothstep, dot, exp, length, max, pow, clamp, log2, fract, sin, abs, select,
  positionWorld, cameraPosition, instancedBufferAttribute, uv, rtt, depth, ivec2, min, materialEmissive, distance,
  textureSize, attribute, positionViewDirection, vertexColor, normalWorld, normalWorldGeometry, normalViewGeometry, positionLocal, positionGeometry, positionPrevious, modelWorldMatrix, modelWorldMatrixInverse,
  materialColor, materialOpacity, materialRoughness, cos, floor, step, fwidth, dFdx, dFdy, normalize, uniformArray, Loop, int, If, sqrt,
  roughness, specularColor, specularColorBlended, specularF90, diffuseContribution, BRDF_GGX, BRDF_Lambert, F_Schlick,
  modelViewProjection, acos, getParallaxCorrectNormal, perspectiveDepthToViewZ, orthographicDepthToViewZ, sign, getViewPosition, interleavedGradientNoise, Break, cameraViewMatrix, shadow as shadowOf, texture3D, parallaxDirection, normalMap, instanceIndex, sample, packNormalToRGB, unpackRGBToNormal, storageTexture3D, textureStore, diffuseColor, mx_noise_float, uvec3, ivec3,
} from 'three/tsl';
import * as TSL from 'three/tsl';
import { formula } from './light-formula.js';
// These shared uniforms remember their most recent mesh between frames.
// ModelNode.update overwrites object3d before using it on the next draw.
export const modelRefs = [modelWorldMatrix, TSL.modelDirection, TSL.modelPosition,
  TSL.modelScale, TSL.modelViewPosition, TSL.modelRadius];
import { lut3D } from 'three/examples/jsm/tsl/display/Lut3DNode.js';
import { tslOps } from './models/ops.js';
import { gpuCull, gpuCullFits, fewerLists } from './props-gpu.js';
export { releasePyramid } from './props-gpu.js';
import { FADE } from './lod-fade.js';
import { ATLAS, atlasNode } from './models/bake-atlas.js';
export { fadeTwin } from './lod-fade-gpu.js';
import { OCC_LAYER, copiesPad } from './occlude.js';
import { sendUsed } from './gpu.js';
import { ORIGIN } from './origin.js';
import { built } from './prof.js';
import { FROND } from './looks.js';
import { gratingLook } from './hd3d-gpu-grating.js';
import { SkyGpu, SKY, skyAt, cloudShadeAt, knee, cloudKnee } from './hd3d-gpu-sky.js';
export { SKY };
import { eachShown, listPipeline, RIDE, BODY_LAYER } from './scene-list.js';
import { sendEarly } from './submit.js';
import { fwdDepth, noDepth } from './depth-gpu.js';
import { stillRenderer } from './still.js';
import { halfFn, halfWanted, halfKey } from './half.js';
export { HALF, halfCheck, halfInfo, halfTexts } from './half.js';
export { SUB, subgroupsInfo } from './subgroups.js';
import { RECIPES, lookK } from './models/recipes.js';
import { seeded } from './models/materials.js';
import { compileGraph, graphMeta } from './models/graph.js';
import { oitPass } from 'three/examples/jsm/tsl/display/OITPassNode.js';
import { dropsNode, DROPS_N } from './lens-drops.js';
import { BLOOM, bloomOver, flareGhosts, STREAK_TAPS, starNode, starHot } from './bloom.js';
import { SeaFFT } from './sea-gpu.js';
import { ssgi } from 'three/examples/jsm/tsl/display/SSGINode.js';
import { vxgi } from 'three/examples/jsm/lighting/vxgi/VXGINode.js';
import { LightProbeGrid } from 'three/examples/jsm/lighting/LightProbeGrid.js';
// three's denoise makes its noise picture from Math.random(), a new one for every node. Two views of the same scene, or
// the same view on two runs, then smooth their ambient occlusion a little differently: a few pixels a frame, so no two
// pictures with ambient occlusion in them could be compared exactly on WebGPU. This is the same picture, from a fixed
// seed, made once and given to every denoise node.
let DN_NOISE = null;
function denoiseNoise() {
  if (DN_NOISE) return DN_NOISE;
  let s = 0x9e3779b9; const random = () => { s = s + 0x6d2b79f5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const simplex = new SimplexNoise({ random }), size = 64, data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) {
    const o = (i * size + j) * 4;
    data[o] = (simplex.noise(i, j) * .5 + .5) * 255; data[o + 1] = (simplex.noise(i + size, j) * .5 + .5) * 255; data[o + 2] = (simplex.noise(i, j + size) * .5 + .5) * 255; data[o + 3] = (simplex.noise(i + size, j + size) * .5 + .5) * 255;
  }
  const t = DN_NOISE = new DataTexture(data, size, size); t.wrapS = t.wrapT = RepeatWrapping; t.needsUpdate = true;
  return t;
}
// v.tone (hd3d.js): three.js's own tone mappers
const TONE = { aces: ACESFilmicToneMapping, neutral: NeutralToneMapping, agx: AgXToneMapping };
export { LightProbeGrid };
// live bounce light from traced rays (v.liveBounce = 'traced', hd3d-gpu-bounce.js): three's grid, its picture written by
// a compute pass (a picture of seven parts of nz slices, one more at each end, as three's bake packs it). Made before
// the ray tracing part has loaded, so materials are built with it from the first frame and not again when it starts.
export function bounceGrid(w, h, d, nx, ny, nz) {
  const g = new LightProbeGrid(w, h, d, nx, ny, nz); g._renderTarget.dispose();
  const t = new Storage3DTexture(nx, ny, 7 * (nz + 2));
  t.name = 'bounce light'; t.type = HalfFloatType; t.format = RGBAFormat; t.generateMipmaps = false;
  t.minFilter = t.magFilter = LinearFilter; t.wrapS = t.wrapT = t.wrapR = ClampToEdgeWrapping;
  g.texture = t; g._renderTarget = { texture: t, dispose: () => t.dispose() }; g.name = 'traced bounce light';
  return g;
}
export { bakeProbe };   // v.bakeLight() on this renderer
export { fits as mergeFits, mergedProps, MERGE } from './props-merge.js';   // many kinds of gs.props in one draw a view (HD.gpuMerge)
export { FarWorld } from './hd3d-gpu-far.js';   // v.farWorld: the far world drawn into pictures round the camera
export { Mirror } from './hd3d-gpu-mirror.js';   // v.mirror(): the puddle mirror
import { mirrorLight } from './hd3d-gpu-mirror.js';
import { FAR_LAYER } from './hd3d-gpu-far.js';
export { gpuFlood } from './flood-gpu.js';
export { gpuFluid } from './fluid-gpu.js';
export { gpuGas } from './gas-gpu.js';
export { gpuCloth } from './cloth-gpu.js';
export { skinPool } from './skin-gpu.js';   // (and, on import, the vertex stage that reads a mesh's points from the pool)
import GTAONode, { ao } from 'three/examples/jsm/tsl/display/GTAONode.js';
import { ClusteredLighting } from 'three/examples/jsm/lighting/ClusteredLighting.js';
import ClusteredLightsNode from 'three/examples/jsm/tsl/lighting/ClusteredLightsNode.js';
import { KitLampsNode } from './lamps-gpu.js';
export { lampAtlas, drawSlot, dropAtlas, lampAtlasInfo } from './lamps-gpu.js';
import { sunMaskAt, sunMask, gasSunAt, BUSY } from './sunmask-gpu.js';
export { BUSY, sunMaskOn, sunMaskOwner, sunCaps, sunMaskInfo, farTiles, farTilesOff, farTilesInfo, sunGas, gasSunAt } from './sunmask-gpu.js';
// a distance field of the level round the camera (v.distanceField: field.js, field-gpu.js)
import { fieldAO } from './field-gpu.js';
export { FieldGpu, FieldTracer, fieldOff } from './field-gpu.js';
import { denoise } from 'three/examples/jsm/tsl/display/DenoiseNode.js';
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
import { fxaa } from 'three/examples/jsm/tsl/display/FXAANode.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { crowdLook } from './crowd-gpu.js';
import { roomsLook } from './city-gpu.js';
import { carPaintLook, carGlassLook } from './models/vehicle-gpu.js';
import { groundPaintLook } from './ground-paint-gpu.js';
import { reliefLook, sinkLook } from './ground-relief-gpu.js';
export { groundPaintRender } from './ground-paint-gpu.js';
import { SpreadFrame, SpreadNode, ownFrames } from './hd3d-gpu-spread.js';
import { ScreenBounce } from './hd3d-gpu-screen.js';
import { packSurface, unpackSurfaceNormal, unpackSurfaceDiffuse } from './hd3d-gpu-pack.js';
import { CascadesNode } from './hd3d-gpu-cascades.js';
import { LensNode } from './hd3d-gpu-lens.js';
import { sdfLook, fxPlan, fxStages, fxFrame, fxDispose, reflMRT, reflStage, reflFrame, reflDispose, bakeProbe } from './hd3d-gpu-fx.js';
// Ray traced reflections (hd3d-gpu-trace.js) load the first time a view wants them (something marked shiny on
// one of the best phones), not with every 3D game: the part brings a tree builder and a simplifier with it.
let TR = null, trLoad = null, trTries = 0;
/** The ray tracing part once it has loaded ({ Tracer, ... }; null until then: asking starts the load, twice at most). */
export function traceKit() {
  if (!TR && !trLoad && trTries < 2) { trTries++; trLoad = import('./hd3d-gpu-trace.js').then(m => { TR = m; }, e => { trLoad = null; console.warn('[gs] ray traced reflections did not load: ' + (e?.message || e)); }); }
  return TR;
}
/** Can this chip trace? (The four lists a ray reads have to be reachable where pixels are drawn.) */
export function traceFits(r) {
  const l = r.backend?.device?.limits; if (!l) return false;
  return Math.min(l.maxStorageBuffersInFragmentStage ?? l.maxStorageBuffersPerShaderStage ?? 0, l.maxStorageBuffersPerShaderStage ?? 0) >= 4;
}
import { S2_HOLD, FSR_X, s2Shape, CUT_GRID, CUT_GAP, S2_CUT, CUT_SPEND, CUT_BLOCK, S2_YOUNG, fromHalf } from './sgsr2.js';
import { netText, netFor } from './gssr-net.js';
import { StillCheck, motionMRT, seeThrough, sharpStill } from './hd3d-gpu-motion.js';
// where the drawing's centre is in the world (origin.js): patterns made from where a point is add it back
const ORG = uniform(ORIGIN);

const LUM_K = [.2126, .7152, .0722], LUM = vec3(...LUM_K);

/** The studio reflections for this renderer (WebGL's can't be shared: it lives on the other GPU API). */
// Use the same near and far planes as the sky bake.
const ENV_FAR = 5000;
export function studioEnv(r) {
  const room = new RoomEnvironment(), pm = new PMREMGenerator(r);
  try { return pm.fromScene(room, .04, .1, ENV_FAR).texture; }
  finally { pm.dispose(); room.dispose(); }
}

/** Sky reflections and light from a scene (hd3d.js envFrom, gs.sky's { env: true }), on this renderer. */
const pmGens = new WeakMap();
export function envFrom(r, scene, { size = 256, blur = .03 } = {}) {
  let pm = pmGens.get(r); if (!pm) pmGens.set(r, pm = new PMREMGenerator(r));
  return pm.fromScene(scene, blur, .1, ENV_FAR, { size });
}

// The light a real face's skin scatters (FleshModel.finish), for the screen's pass that carries it on under the skin (skinStage), and
// whether that pass is on this frame (a uniform: the pre-integrated reach is cut back while it is, without building the material again)
const SKIN_DIFF = TSL.property('vec3', 'gsSkinDiff'), SKIN_SCATTER = uniform(0);
// Light through thin flesh (pbr's sss with `thin`: a person's skin). Two things on top of the usual light, both only where the
// mesh says it is thin (F.thin 0..1, measured when it was sculpted): the far side lit, glowing through wherever you look from
// (an ear with the sun behind it), and three's own term, brighter still seen straight against the light.
// Light square on to the far side has to have come from straight behind: it only counts as far as that way is open (F.open:
// the skull is behind an ear, and a shadow map is too coarse to tell an ear from the head a centimetre behind it).
class FleshModel extends PhysicalLightingModel {
  constructor(m, F) { super(m.useClearcoat, m.useSheen, m.useIridescence, m.useAnisotropy, m.useTransmission, m.useDispersion); this.F = F; }
  // (real skin: the light it scatters, direct and from round about, left for the screen's pass that carries it on under the skin, skinStage)
  finish(builder) { super.finish(builder); if (this.F.skin) { const R = builder.context.reflectedLight; SKIN_DIFF.assign(R.directDiffuse.add(R.indirectDiffuse)); } }
  direct(input, builder) {
    const { lightDirection, lightColor, reflectedLight } = input, F = this.F;
    if (input.lightNode?.light?.userData.gsFill) {   // (HDView.faceLight: a film crew's fill lights skin softly, as a big source does, and puts no shine
      // of its own on it: a small light beside the camera glinted off every pore and made a hot spot on a forehead)
      const nl = normalView.dot(lightDirection).add(.25).div(1.25).saturate();
      reflectedLight.directDiffuse.addAssign(nl.mul(lightColor).mul(BRDF_Lambert({ diffuseColor: diffuseContribution })));
      return;
    }
    const on = normalView.dot(lightDirection).negate().toVar(), back = on.add(.3).div(1.3).saturate().mul(F.back);
    const through = positionViewDirection.dot(lightDirection.add(normalView.mul(F.distortion)).normalize().negate()).saturate().pow(F.power).mul(F.scale);
    const way = mix(float(1), F.open, smoothstep(.35, .85, on));
    reflectedLight.directDiffuse.addAssign(F.colour.mul(lightColor).mul(back.add(through).mul(way).add(F.ambient).mul(F.attenuation).mul(F.thin)));
    if (F.skin) this.skin(input); else super.direct(input, builder);
  }
  // Skin (pbr's sss.skin: a real face). Light goes in, spreads under the skin and comes out a little way off, red furthest (it
  // travels millimetres in skin, blue hardly at all). Worked out as pre-integrated skin shading does (Penner and Borshukov, GPU Pro 2),
  // without its picture: where the surface turns faster than the light spreads (a nose, a chin, a cheek turning from the sun) light
  // reaches on round past where it would stop, so the line between lit and unlit is soft and warm instead of a grey edge. How fast
  // the surface turns is read from the screen (the smooth normal's change against the position's, a pixel to the next). And the
  // pores and fine lines darken only the light that does not travel: red, which has come from millimetres off, sees the smooth
  // surface under them, blue the pores (Penner's blurred normals); they all show in the shine. The shine is two lobes, as on a real
  // face: a tight one off the skin's oil and a broad one off its fine roughness.
  skin({ lightDirection: L, lightColor, reflectedLight }) {
    const F = this.F, nG = normalViewGeometry, lg = nG.dot(L), ld = normalView.dot(L), nl = vec3(lg, mix(lg, ld, .45), ld);
    const curve = length(fwidth(nG)).div(max(length(fwidth(positionView)), 1e-6));   // (1 / metres: a nose's tip is about 150, a cheek 20)
    const w = vec3(.62, .27, .14).mul(curve.mul(.02).clamp(.35, 1)).mul(F.wrap).mul(SKIN_SCATTER.mul(-.55).add(1));   // (less where skinStage carries the light on itself)
    const d = nl.add(w).div(w.add(1)).saturate(), lit = pow(d, w.add(1));   // (lit side as Lambert's; the reach past the edge in a tail, red's longest)
    const H = L.add(positionViewDirection).normalize(), fr = F_Schlick({ f0: specularColor, f90: specularF90, dotVH: positionViewDirection.dot(H).saturate() });
    reflectedLight.directDiffuse.addAssign(lit.mul(lightColor).mul(BRDF_Lambert({ diffuseColor: diffuseContribution })).mul(fr.oneMinus()));
    const spec = BRDF_GGX({ lightDirection: L, f0: specularColorBlended, f90: specularF90, roughness: roughness.mul(.92) }).mul(.8)
      .add(BRDF_GGX({ lightDirection: L, f0: specularColorBlended, f90: specularF90, roughness: roughness.mul(1.4).min(1) }).mul(.2));
    reflectedLight.directSpecular.addAssign(ld.saturate().mul(lightColor).mul(spec).mul(this.multiScatteringCompensation));
  }
}

// Hair, strand by strand (gs.models.human's strands: human-strands.js). Lit along the strand, not off a surface: a hair is a thin glassy tube, so
// what it shows depends on the way it runs (TSL tangentView), as Kajiya and Kay's hair and Marschner's measurements of real hair have it, the
// model films and the big engines' hair is lit with. Its parts: the light that goes into the hair mass and comes out all ways (wrapped round
// the strand, deeper in the shade of the hair round it: in the colours, human-strands.js); the shine off the outside of each strand (R: white,
// tight, tilted toward the tip by the scales on a hair's surface); a second, broader shine in the hair's own colour that has been in and out of
// the strand (TRT: tilted the other way, so a head of hair has two bands of shine, a white one and a coloured one); and light through it from
// behind (TT: hair against the sun glows at its edges).
// Hair strands lit as a hair fibre is: Unreal's hair shading (Karis 2016, "Physically Based Hair Shading in Unreal", after Marschner):
// R, the white glint off the fibre's surface, tilted toward the root by its scales; TT, light through the fibre, a warm glow in the hair's
// own colour when it is lit from behind; TRT, the coloured second glint, tilted toward the tip; and the light scattered on through many
// fibres, softer and deeper in colour the further it has gone (here: the side of the head away from the light). The same model the open
// WebGPU hair systems use. It replaced a Kajiya-Kay band and a made-up glow, under which hair read as plastic
const HAIR_F0 = ((1 - 1.55) / (1 + 1.55)) ** 2, HAIR_ROUGH = .34, HAIR_SHIFT = .035;
const hairF = c => float(HAIR_F0).add(float(1 - HAIR_F0).mul(pow(float(1).sub(c).max(0), 5)));
const hairM = (b, th) => TSL.exp(th.mul(th).mul(-.5).div(b.mul(b))).div(b.mul(Math.sqrt(2 * Math.PI)));
// (T: the way the hair runs, root to tip, in the view's space, where the mesh has no tangents of its own: the sculpted body, hairBody below.
// spec: how strong the white glint R is: Unreal's Specular .5 times 2. It had been multiplied by the material's own reflectance of a few
// hundredths as well, on top of the fibre's Fresnel in R itself, so there was no white glint at all and hair read as matte wool)
class HairModel extends PhysicalLightingModel {
  constructor(m, T = null, spec = 1) { super(false, false, false, false, false, false); this.T = T; this.spec = spec; }
  direct({ lightDirection: L, lightColor, reflectedLight }) {
    const t0 = this.T || TSL.tangentView, T = t0.div(max(length(t0), 1e-6)), N = normalView, V = positionViewDirection;   // (guarded: a nought-long way would be NaN, and one NaN pixel blooms over the frame)
    const nl = dot(N, L), col = diffuseContribution.max(1e-4);
    // (the side of the head away from the light is in the shade of the head, whichever way a strand there runs)
    const side = nl.add(.35).div(1.35).saturate();
    const sL = dot(T, L).clamp(-1, 1), sV = dot(T, V).clamp(-1, 1), cL = sqrt(float(1).sub(sL.mul(sL)).max(0)), cV = sqrt(float(1).sub(sV.mul(sV)).max(0));
    const cD = sqrt(cV.mul(cL).add(sV.mul(sL)).add(1).mul(.5).clamp(0, 1)).max(.05), Lp = L.sub(T.mul(sL)), Vp = V.sub(T.mul(sV));
    const cP = dot(Lp, Vp).mul(TSL.inverseSqrt(dot(Lp, Lp).mul(dot(Vp, Vp)).add(1e-4))).clamp(-1, 1), cH = sqrt(cP.mul(.5).add(.5).clamp(0, 1)), sum = sL.add(sV);
    const r2 = HAIR_ROUGH * HAIR_ROUGH, logC = TSL.log2(col), VoL = dot(V, L);
    // R
    const R = hairM(float(r2 * Math.SQRT2).mul(cH).max(1e-3), sum.add(HAIR_SHIFT * 2)).mul(cH.mul(.25)).mul(hairF(sqrt(VoL.mul(.5).add(.5).clamp(0, 1))));
    // TT
    const nP = float(1.19).div(cD).add(cD.mul(.36)), a = float(1).div(nP), h = cH.mul(float(1).add(a.mul(float(.6).sub(cP.mul(.8))))), fTT = hairF(cD.mul(sqrt(float(1).sub(h.mul(h)).max(0))));
    const TT = TSL.exp2(logC.mul(sqrt(float(1).sub(h.mul(a).pow(2)).max(0)).mul(.5).div(cD))).mul(hairM(float(r2 * .5), sum.sub(HAIR_SHIFT))).mul(TSL.exp(cP.mul(-3.65).sub(3.98))).mul(float(1).sub(fTT).pow(2));
    // TRT
    const fTRT = hairF(cD.mul(.5)), TRT = TSL.exp2(logC.mul(float(.8).div(cD))).mul(hairM(float(r2 * 2), sum.sub(HAIR_SHIFT * 4))).mul(TSL.exp(cP.mul(17).sub(16.78))).mul(float(1).sub(fTRT).pow(2).mul(fTRT));
    // (light from behind reaches through the hair at its outline, where the head does not stand in its way)
    const back = nl.negate().add(.2).saturate().mul(VoL.negate().saturate());
    reflectedLight.directSpecular.addAssign(lightColor.mul(R.mul(this.spec).mul(side).add(TRT.mul(side).mul(1.4)).add(TT.mul(mix(side, float(1), back)).mul(2.2))));
    // (scattered on through many fibres: soft, and deeper in colour where the light has gone further through the hair)
    const kk = float(1).sub(TSL.abs(sL)), wrap = dot(N, L).add(1).div(4).saturate(), lum = TSL.log2(TSL.luminance(col).max(1e-4));
    const tint = TSL.exp2(logC.sub(lum).mul(float(1).sub(side).mul(.8)));
    reflectedLight.directDiffuse.addAssign(col.mul(lightColor).mul(mix(side, mix(wrap, kk, .33).mul(side.mul(.75).add(.25)), .5)).mul(tint).mul(1 / Math.PI));
  }
}

/* ---------- kit materials with a shader of their own, as node materials ---------- */
// gs.models.human's weaves (human.js WEAVES: plain, twill, denim, knit, canvas, wool, fine): threads a tile, and the sheen each catches at a glance
const WEAVE_N = [0, 18, 11, 20, 9, 10, 30], WEAVE_SHEEN = [.12, .12, .08, .25, .06, .4, .1];
const HAIR_MIN_PX = .5, HAIR_MOST = 40;   // (hairs: the least a strand reaches out from its middle, in pixels, and the most it is widened by)
// A lash is thinner than the error left by subtracting a distant camera from a distant head
// in floats. Have Three compose the view transform once per object in JS doubles, alongside
// the local palette in pose-origin.js. Its high-precision path covers array cameras too.
function faceView() {
  return TSL.context({ modelViewMatrix: TSL.highpModelViewMatrix });
}
const ARM_OUT = .27;   // (human-shapes.js ARM: the arms out as a person's mesh was bound)
// PORES: what the 'skin' recipe's roughness picture holds on average, squared (the shader multiplied by it twice), at its own size, at half,
// and at a quarter and smaller (measured off the picture and its smaller copies: .525, .661 and .711 before squaring)
const PORES = [.2767, .4413, .5055];
const NO_BEND = new Vector4(0, -9, 0, 0), NO_GRIME = new Vector4(0, 0, 0, 0);   // (a mesh with no elbows or knees; a person clean and dry. All four noughts: three's Vector4 starts with a 1 in its fourth place, which here is the snow)
// What a person's mesh carries for its looks (userData.gsGrime, gsBends, gsWrinkle) is the mesh's that a twin stands in for when the view draws
// it through cluster detail (detail.js cutTwin: userData.gsPoseOf)
const lookOf = o => (o?.userData?.gsPoseOf || o)?.userData;
const ridge = x => { const f = fract(x); return f.mul(f.oneMinus()).mul(4); };   // a thread's round top: 0 at its edges, 1 along its middle
// hd3d.js swaps a mesh's material for its twin here while the view draws on WebGPU (material.userData.gsGpu
// names it). The twin reads the WebGL material's own uniform objects, so changes show on both.
export const gpuMaterials = {
  // pbr(col, { tex, depth }): parallax occlusion mapping (the classic steep-parallax march with a final
  // interpolation, as in Unreal's and Unity's POM nodes). three.js only has plain parallax offset
  // (parallaxUV), so the march is ours, on its tangent-space view direction (parallaxDirection: from
  // the screen-space derivatives when the mesh has no tangents). The surface's maps are read at the
  // marched place; height is surface()'s height layer (white raised).
  pom(gm) {
    const m = new (gm.isMeshPhysicalMaterial ? MeshPhysicalNodeMaterial : MeshStandardNodeMaterial)(), P = gm.userData.pom;
    for (const k in gm) if (k !== 'uuid' && k !== 'id' && k !== 'type') m[k] = gm[k];   // (as three's own NodeLibrary.fromMaterial)
    const H = texture(P.height), rp = P.height.repeat, depth = float(P.depth);
    const base = uv().mul(vec2(rp.x, rp.y)).add(vec2(P.height.offset.x, P.height.offset.y));
    // how many of the surface's texels one drawn pixel covers: its relief goes first (4 to 10), then its pattern
    const SIZE = P.height.image?.width || 256;
    const tpp = max(length(dFdx(base)), length(dFdy(base))).mul(SIZE).toVar('pomTpp'), far = smoothstep(4, 10, tpp).toVar('pomFar');
    const puv = Fn(() => {
      const gx = dFdx(base).mul(MIP_K), gy = dFdy(base).mul(MIP_K), h = q => H.sample(q).grad(gx, gy).r;
      const V = parallaxDirection.normalize(), N = 16, step = float(1 / N);
      // far off the relief is finer than the picture can show: marched there it only crawls as the camera moves
      // (roof tiles through a swaying scope), so it flattens out and the march stops
      const near = float(1).sub(far).toVar();
      const d = V.xy.div(max(V.z, .25)).mul(depth).mul(near).mul(step);   // (flat angles capped, or the march runs off sideways)
      const cur = base.toVar(), lay = float(0).toVar(), mapD = float(1).sub(h(base)).toVar();
      Loop(N, () => { If(lay.greaterThanEqual(mapD).or(near.lessThanEqual(0)), () => { Break(); }); cur.subAssign(d); lay.addAssign(step); mapD.assign(float(1).sub(h(cur))); });
      const prev = cur.add(d), after = mapD.sub(lay), before = float(1).sub(h(prev)).sub(lay).add(step);
      return mix(cur, prev, after.div(after.sub(before)).clamp(0, 1));
    })().toVar('pomUV');
    // The maps: sharper under SGSR 2 (MIP_K, see sharpMips) while the pattern is big enough to show. A pattern
    // only a few drawn pixels across (a roof's tiles from a hill away) is too fine for the upscaler to hold steady
    // from frame to frame: a tile's bump catches the light on one frame and not the next, and the roof shimmers.
    // So as it gets that small (a tenth of the texture is taken as one tile, brick or plank: 5 pixels across
    // down to 1.6) the bumps flatten and the colour goes over to the texture's own average: a calm, even surface.
    // (Measured on Long Shadow's tiled roofs under a slow pan, upscaled 1.5 times: the change from frame to frame
    // that steady motion doesn't explain fell to under a third where a tile is 2 pixels, a fifth where it is under 1.)
    const calm = smoothstep(SIZE / 50, SIZE / 16, tpp).toVar('pomCalm'), K = mix(MIP_K, float(1), calm).toVar('pomK');
    const at = (t, q) => texture(t, q).grad(dFdx(base).mul(K), dFdy(base).mul(K)), even = t => texture(t, base).level(Math.max(0, Math.log2(SIZE) - 2));
    if (gm.map) m.colorNode = mix(at(gm.map, puv), even(gm.map), calm).mul(materialColor);
    if (gm.normalMap) m.normalNode = normalMap(mix(at(gm.normalMap, puv), vec4(.5, .5, 1, 1), calm), uniform(gm.normalScale));
    if (gm.roughnessMap) m.roughnessNode = at(gm.roughnessMap, puv).g.mul(materialRoughness);
    m.map = m.normalMap = m.roughnessMap = null;   // (read above at the marched place; three's materialColor would multiply the map in again)
    m.name = gm.name || 'pom';
    return m;
  },
  // gs.models.material: the textures as baked (or laid on by position: solid; or with each tile moved: scatter),
  // and a second, close-up version that works the recipe out exactly per pixel (ops.js in TSL), used
  // while the thing is within a few metres (hd3d.js swapTwins picks, once it has built in the background)
  recipe(gm) { return recipeTwin(gm); },
  // pbr(col, { sss }): three's subsurface scattering material, with everything else copied as three does.
  // sss.thin (a person's skin): the mesh says how thin it is at each point and how open behind (a `gsThin` attribute, two numbers 0..1),
  // and light comes through only there (FleshModel). Three's own has no idea how thick a thing is: lit from behind, a whole head glowed like its ears.
  sss(gm) {
    const S = gm.userData.sss, m = S.thin ? new MeshPhysicalNodeMaterial() : new MeshSSSNodeMaterial();
    for (const k in gm) if (k !== 'uuid' && k !== 'id' && k !== 'type') m[k] = gm[k];   // (as three's own NodeLibrary.fromMaterial)
    if (S.thin) {   // (the soft tinted rim stays, as on WebGL: it stands for the light that scatters about under the skin, which this does not do;
      // real skin (S.skin) works that light out itself, FleshModel.skin(), and has no rim)
      const at = attribute('gsThin', 'vec2'), F = { ...S, colour: uniform(S.colour), thin: at.x, open: at.y, wrap: float(S.skin === true ? 1 : S.skin || 0) };
      if (S.skin) { m.sheen = 0; m.ior = 1.4; }   // (skin reflects a little less than glass or plastic: 2.8% straight on)
      // a real face's fine lines bend the light (a picture of how high the skin is, on the face's own UVs: human-paint.js paintDetail),
      // over the pores' own normals; and its oily parts (the middle of the forehead, the nose, the chin, the lips) shine more
      // (one picture, human-paint.js paintLines: how high, how oily, and two numbers of the lines that come with its expressions: four kinds,
      // two to a number and told apart by where they are, each sunk in as far as the person's live face shows it this frame, userData.gsWrinkle
      // on the mesh, human-face.js; a face of the same look but another expression shares the material, not the frame)
      const FL = S.skin && gm.userData.faceLines, LINES = gm.userData.faceLinesAt;
      if (FL) {
        const u1 = uv(1), D = texture(FL, u1), pores = gm.normalMap ? normalMap(texture(gm.normalMap), uniform(gm.normalScale)) : normalViewGeometry;
        const wr = uniform(new Vector4()).onObjectUpdate(({ object }) => lookOf(object)?.gsWrinkle ?? NO_WRINKLE);
        const sunk = D.b.mul(select(u1.y.greaterThan(LINES.brow), wr.x, wr.z)).add(D.a.mul(select(u1.y.greaterThan(LINES.nose), wr.y, wr.w)));
        m.normalNode = bumpN(D.r.sub(sunk.mul(2.6)), float(.00016), pores);
        // (and rougher where the pores turn the surface faster than a pixel can show, Kaplanyan and Hoffman's specular antialiasing: a pore
        // a pixel or two across had each caught the light as a glint of its own, so a close face glittered like wet sand, darkest skin most)
        // (the pores' own roughness is worked out, not read from their picture: that picture was one more than a shader could read once a
        // game had its lights and weather. What it held, on average, at each of its sizes (PORES: itself, half, and smaller, where the pores'
        // slopes have gone into it), by how big a dot of it is on screen; across one pore it varied by a twentieth, under what the lines do)
        m.roughnessMap = null;
        const pu = uv().mul(gm.roughnessMap?.image?.width || 256), lod = log2(max(max(length(dFdx(pu)), length(dFdy(pu))), 1e-6));
        const pores2 = gm.roughnessMap ? mix(mix(float(PORES[0]), float(PORES[1]), lod.saturate()), float(PORES[2]), lod.sub(1).saturate()) : float(1);
        const r0 = materialRoughness.mul(pores2).mul(D.g.mul(-.18).add(1).sub(smoothstep(.9, 1, D.g).mul(.22))), ex = dFdx(normalView), ey = dFdy(normalView);
        const spread = ex.dot(ex).add(ey.dot(ey)).mul(.5).min(.18).toVar();
        m.roughnessNode = sqrt(r0.mul(r0).add(spread)).min(1);
        // (and less of it where the skin is dry, and where the pores are too small to see: a pore's hollow shines little, so as they blur into
        // the surface it is their average that shows, a duller sheen. Kept at full strength, a dark face read as plastic, one smooth sheen)
        m.specularIntensityNode = D.g.mul(.4).add(.72).mul(float(1).sub(spread.div(.18).mul(.25)));
        // blood in the face (human-face.js gsFlush: x a blush, y hard work, z fear): redder where small vessels lie near the surface and fill
        // first, the cheeks, the nose, the ears (the thin parts), the chin and the forehead; after hard work the whole face a little, and the
        // forehead and nose shine with sweat; pale, less red all over. Where on the face from the paint's own coordinates (human-paint.js faceUV; faceSpan: its x1, y0, y1)
        const fl = uniform(new Vector4()).onObjectUpdate(({ object }) => lookOf(object)?.gsFlush ?? NO_WRINKLE);
        const SPAN = gm.userData.faceSpan || [.08, -.125, .085], fx = u1.x.mul(SPAN[0]), fy = u1.y.mul(SPAN[2] - SPAN[1]).add(SPAN[1]), blob = (cx, cy, r) => exp(fx.sub(cx).mul(fx.sub(cx)).add(fy.sub(cy).mul(fy.sub(cy))).div(-r * r));
        const cheek = blob(.036, -.032, .02), nose = blob(0, -.036, .012), chin = blob(0, -.1, .016), ears = smoothstep(.3, .7, at.x).mul(select(u1.x.greaterThan(.99), float(1), float(0))).mul(smoothstep(-.07, -.05, fy)).mul(smoothstep(.05, .03, fy));   // (thin, at the side, as high as the face: not a thin finger)
        const brow = smoothstep(.02, .04, fy).mul(smoothstep(.085, .07, fy)).mul(smoothstep(.06, .04, fx));
        const red = fl.x.mul(cheek.add(nose.mul(.6)).add(ears.mul(.8)).add(chin.mul(.3)).add(brow.mul(.25)))
          .add(fl.y.mul(cheek.mul(.9).add(nose.mul(.7)).add(ears.mul(.7)).add(brow.mul(.5)).add(chin.mul(.4)).add(.15))).min(1);
        // (less of it the darker the skin, as the paint's own redness: melanin over the vessels hides more of them)
        const lum = dot(materialColor.rgb.mul(vertexColor().rgb), vec3(.3, .59, .11)), seen = smoothstep(.04, .16, lum).mul(.55).add(.45), rd = red.mul(seen), pale = fl.z.mul(cheek.mul(.5).add(.5));
        m.colorNode = vec4(materialColor.rgb.mul(vec3(rd.mul(.03).add(1).sub(pale.mul(.18)), rd.mul(-.2).add(1).sub(pale.mul(.04)), rd.mul(-.16).add(1).add(pale.mul(.02)))), materialColor.a);
        m.specularIntensityNode = m.specularIntensityNode.mul(fl.y.mul(brow.add(nose.mul(.6)).add(.15)).mul(.4).add(1));
      }
      if (S.skin) { m.gsSkin = true; m.contextNode = faceView(); }
      m.setupLightingModel = function () { return new FleshModel(this, F); };
      // what light comes through throws no shadow: an ear would shade its own far side, where the light comes out
      // (a face turned from the light is tested against itself in the shadow map, and the map's own grain shows)
      m.maskShadowNode = F.thin.lessThan(.3);
    } else {
      if (gm.sheenColor?.equals(S.colour) && gm.sheenRoughness === .7) m.sheen = 0;   // (the WebGL stand-in)
      m.thicknessColorNode = uniform(S.colour); m.thicknessPowerNode = float(S.power); m.thicknessScaleNode = float(S.scale);
      m.thicknessDistortionNode = float(S.distortion); m.thicknessAmbientNode = float(S.ambient); m.thicknessAttenuationNode = float(S.attenuation);
    }
    m.name = gm.name || 'sss';
    return m;
  },
  // gs.models.human's hairs one by one (a real face's lashes, brows, moustache and beard: human-head.js eyeParts). A brow hair is a tenth
  // of a millimetre across, a small part of a pixel even with the face filling the screen: drawn as it is, only the few pixels whose middles
  // it crosses showed it, a dark speck each, and a brow or a beard read as specks. So each strand is drawn at least a pixel wide, widened
  // out from the middle of each of its rings (the way out in gsThin and uv1.x: human.js hairRings), and as see-through as it is thinner than
  // that: what a pixel shows is how much of it the hairs cover, as with a real face's brow seen from across a room. Its shadow is its own size.
  hairs(gm) {
    const m = new MeshPhysicalNodeMaterial();
    for (const k in gm) if (k !== 'uuid' && k !== 'id' && k !== 'type') m[k] = gm[k];
    m.name = gm.name || 'hairs';
    m.contextNode = faceView();
    const o = vec3(attribute('gsThin', 'vec2'), attribute('uv1', 'vec2').x), p11 = uniform(1).onRenderUpdate(({ camera }) => camera?.projectionMatrix?.elements[5] ?? 1);
    // (how many pixels its round reaches out from its middle here, at its depth; a pixel across is half of one out)
    const depth = max(TSL.modelViewMatrix.mul(vec4(positionLocal, 1)).z.negate(), 1e-3), px = length(o).mul(p11).mul(TSL.screenSize.y).mul(.5).div(depth);
    const wide = max(float(1), float(HAIR_MIN_PX).div(max(px, 1e-5))).min(HAIR_MOST);
    m.positionNode = positionLocal.add(o.mul(wide.sub(1)));
    m.castShadowPositionNode = positionLocal;
    m.opacityNode = materialOpacity.mul(TSL.varying(float(1).div(wide), 'gsHairCover'));
    m.transparent = true; m.depthWrite = false;
    return m;
  },
  // gs.models.human's hair strands (human-strands.js): each a ribbon along its middle line, its two edges turned square to the way to the
  // camera here (so a strand always shows its width), at least half a pixel out each way and as see-through as it is thinner than that, as
  // the hairs above. Further off fewer strands are drawn (the person's mesh.userData.gsKeep: those whose own number, uv's u, is under it),
  // each as much wider. The lit sculpted hair under them is their dense middle.
  strands(gm) {
    const m = new MeshPhysicalNodeMaterial();
    for (const k in gm) if (k !== 'uuid' && k !== 'id' && k !== 'type') m[k] = gm[k];
    m.name = gm.name || 'strands'; m.visible = true;
    m.contextNode = faceView();
    const w = attribute('tangent', 'vec4').w, keep = uniform(1).onObjectUpdate(({ object }) => 1 / Math.max(.0625, object?.userData?.gsKeep || 1));
    const cam = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz, along = TSL.tangentLocal.div(max(length(TSL.tangentLocal), 1e-6));
    // (a strand whose number is over the share kept is drawn as nothing: its ribbon has no width)
    const a0 = along.cross(cam.sub(positionLocal)), across = a0.div(max(length(a0), 1e-9)), half = abs(w).mul(keep).mul(step(uv().x, float(1).div(keep)));
    const p11 = uniform(1).onRenderUpdate(({ camera }) => camera?.projectionMatrix?.elements[5] ?? 1);
    const depth = max(TSL.modelViewMatrix.mul(vec4(positionLocal, 1)).z.negate(), 1e-3), px = half.mul(p11).mul(TSL.screenSize.y).mul(.5).div(depth);
    const wide = max(float(1), float(HAIR_MIN_PX).div(max(px, 1e-6))).min(HAIR_MOST);
    m.positionNode = positionLocal.add(across.mul(half.mul(wide).mul(sign(w))));
    m.opacityNode = materialOpacity.mul(TSL.varying(float(1).div(wide), 'gsStrandCover')).mul(float(1).sub(smoothstep(.85, 1, uv().y).mul(.45)));
    // (blended, from the innermost strand out, in the order they are listed: hashed see-through, which needs no order, left a dust of dots the
    // smoothing over frames turned purple at the outline)
    m.transparent = true; m.depthWrite = false;   // (the corners are laid so a ribbon always faces the camera the front way: one side drawn)
    m.setupLightingModel = function () { return new HairModel(this); };
    return m;
  },
  // gs.models.human's real head of hair, its sculpted body (the strands are drawn over it, above): over its last few centimetres it is left in
  // streaks, each a millimetre or so across and running down the hair, fewer of them the nearer its end (how much is left: gsThin.x, human.js;
  // half a millimetre across, they broke up into specks a little way off), so the body thins into its strands as real hair thins toward its ends. A streak is the same from frame to frame (by where it is on the
  // hair as made, not on the screen): cut out anew each frame it would crawl under the smoothing over frames
  hairBody(gm) {
    const m = new MeshPhysicalNodeMaterial();
    for (const k in gm) if (k !== 'uuid' && k !== 'id' && k !== 'type') m[k] = gm[k];
    m.name = gm.name || 'hair body';
    m.contextNode = faceView();
    // (the hair's solid body, gm.userData.hairSolid: triangles whole at every corner, human.js, so no mask: nothing thrown away, and a phone
    // chip's early depth test stays on. The band at the ends that may throw pixels away is drawn after the solid things: userData.gsCut, gpu.js isCut)
    if (!gm.userData.hairSolid) {
      const left = attribute('gsThin', 'vec2').x, P = positionGeometry, cell = floor(vec2(P.x, P.z).mul(800));
      m.maskNode = left.greaterThanEqual(1).or(left.greaterThan(hash21(cell).mul(.94).add(.03)));
    }
    if (gm.userData.gsBaked) { m.normalNode = bakedN(TSL.materialNormal); m.colorNode = materialColor.mul(vec4(vec3(bakedShade()), 1)); }   // (the near level: its curls and locks from the close one's, baked)
    // lit as the strands over it are (HairModel), as Unreal lights its hair cards and meshes with the same hair shading as its strands: lit as
    // a smooth surface with a stretched shine, the body had been a different, matte stuff from the strands at its ends. The way the hair runs
    // is down its picture's v (u runs round the head, v up it toward the crown), found from how v changes across the pixel (no tangents kept)
    const pv = positionView, nv = normalView, dp1 = dFdx(pv), dp2 = dFdy(pv), q = uv(), dv1 = dFdx(q.y), dv2 = dFdy(q.y);
    const up = TSL.cross(dp2, nv).mul(dv1).add(TSL.cross(nv, dp1).mul(dv2)), down = up.negate(), T = down.div(max(length(down), 1e-9));
    if (gm.anisotropy > 0) m.setupLightingModel = function () { return new HairModel(this, T); };   // (not coily hair's: its coils turn every way)
    return m;
  },
  // gs.models.human's near level, a material with no look of its own on WebGPU (the plain sculpted hair): as it is, lit by the baked fine surface
  baked(gm) {
    const m = new MeshPhysicalNodeMaterial();
    for (const k in gm) if (k !== 'uuid' && k !== 'id' && k !== 'type') m[k] = gm[k];
    m.name = gm.name || 'baked'; m.normalNode = bakedN(TSL.materialNormal); m.colorNode = materialColor.mul(vec4(vec3(bakedShade()), 1));
    return m;
  },
  // (what is drawn on WebGL alone: a real head of hair's strips, where the strands are drawn on WebGPU)
  hidden(gm) { const m = new MeshBasicNodeMaterial(); m.name = (gm.name || '') + ' (hidden)'; m.visible = false; return m; },
  // gs.models.human's clothes (userData.grime: 'cloth', 'leather', or 'far' for the plain stand-in further off). Close up each cloth is woven
  // its own way at the size of its threads (the weave in gsThin.x: human.js WEAVES), leather has its grain, and both crease at the inside of
  // an elbow and the back of a knee as far as it is bent (mesh.userData.gsBends: Grime in human-life.js). Each fades to the plain surface as
  // its threads get smaller than three pixels or so, before they can sparkle. Wet, mud, dust and snow go on after (grime(), hd3d.js twinOf).
  cloth(gm) {
    const kind = gm.userData.grime, m = new MeshPhysicalNodeMaterial();
    for (const k in gm) if (k !== 'uuid' && k !== 'id' && k !== 'type') m[k] = gm[k];
    m.name = gm.name || 'cloth';
    if (kind === 'far') return m;
    const q = uv(), P = positionGeometry, NG = TSL.normalGeometry, leather = kind === 'leather';
    const wv = leather ? float(0) : floor(attribute('gsThin', 'vec2').x.mul(8).add(.5)).toVar('gsWeave');
    const by = (list, d = 0) => list.reduceRight((acc, v, i) => (v === d ? acc : select(wv.equal(i), float(v), acc)), float(d));
    // threads a tile (64 tiles a metre: 0.9 mm a thread of twill, 1.4 of denim, 0.5 of shirting), and how many of them one pixel covers
    // (and where the tiles are laid on stretched, seen along the way they were projected, the threads would show many times their size: there
    // the weave goes too, by the tiles a metre of the surface really has, which should be 64 every way)
    const dqx = length(dFdx(q)), dqy = length(dFdy(q)), tight = min(dqx.div(max(length(dFdx(positionView)), 1e-7)), dqy.div(max(length(dFdy(positionView)), 1e-7)));
    const N = leather ? float(10) : by(WEAVE_N), per = max(dqx, dqy).mul(N), facing = abs(dot(normalView, positionViewDirection)).toVar('gsFacing');
    // (and both the weave and the creases go where the cloth is seen edge on, where bumps only sparkle along the outline)
    const near = smoothstep(.4, .15, per).mul(smoothstep(20, 40, tight)).mul(smoothstep(.12, .35, facing)).toVar('gsNear');
    // the threads' height (0..1) and each yarn's own shade, worked out only where they show (near over nought): everywhere else both are
    // weighed by near, so they came to nothing there, but the weave's sums and the grain's or wool's noise were still worked out in every
    // pixel of every person every frame (a branch a person's own pixels mostly take the same way, so the chip skips it as a whole)
    const ht = Fn(() => { const t = vec2(0, 1).toVar();
    If(near.greaterThan(0), () => { t.assign(leather ? vec2(mx_noise_float(vec3(q.mul(10), 3.7)).abs().min(.35).mul(1.6), 1)   // (pebbled grain: creases where the noise crosses nought)
      : Fn(() => {
        const h = float(0).toVar(), tone = float(1).toVar(), t = q.mul(N), c = floor(t), r = ridge;
        // over or under at each crossing: plain (canvas, shirting) alternates; a 2/2 twill (drill, wool) and a 3/1 (denim) step one along each row
        const woven = over => { const a = r(t.x), b = r(t.y); h.assign(select(over, a.mul(b.mul(.35).add(.65)), b.mul(a.mul(.35).add(.65)))); return over; };
        const own = over => tone.assign(float(1).add(hash21(select(over, vec2(c.x, 0), vec2(0, c.y))).sub(.5).mul(.1)));   // (each yarn a little lighter or darker)
        const diag = TSL.mod(c.x.add(c.y), 4);
        If(wv.equal(1).or(wv.equal(5)), () => { own(woven(diag.lessThan(2))); })
          .ElseIf(wv.equal(2), () => { const over = diag.lessThan(3); woven(over); own(over); tone.mulAssign(select(over, float(1), float(1.5))); })   // (the white weft shows between the blue ribs)
          .ElseIf(wv.equal(3), () => {
            // jersey: columns of small V-shaped loops, each leg leaning out towards the top of its row
            const k = q.mul(vec2(16, 20)), x = fract(k.x).sub(.5).abs(), y = fract(k.y);
            h.assign(smoothstep(.15, 0, x.sub(y.mul(.22).add(.14)).abs()).mul(r(k.y).mul(.35).add(.65)));
          })
          .ElseIf(wv.equal(4).or(wv.equal(6)), () => { own(woven(TSL.mod(c.x.add(c.y), 2).lessThan(1))); });
        If(wv.equal(5), () => { h.addAssign(mx_noise_float(vec3(q.mul(40), 1.3)).mul(.45)); });   // (wool's fuzz over its twill)
        return vec2(h, tone);
      })()); }); return t; })().toVar('gsThread');
    const h = ht.x, tone = ht.y;
    // the creases where an elbow or a knee bends, as far as it is bent: the cloth of the inside of the bend (the crook of an elbow, the back of
    // a knee) is pushed together into a few folds, the deepest at the middle of the bend and smaller either side, that run slanting across
    // the limb and break up round it, as a sleeve's and a trouser leg's do (not rings). Each fold is a broad ridge with a narrow dark valley
    // between it and the next (the valley's own shade: little light gets into it), which is what reads as a crease from a few metres off.
    // As a game's wrinkle maps are, they are weighted in by the pose (here by how far each joint is bent, userData.gsBends), but drawn in code.
    // Where each joint was as the mesh was made (the person bound standing, arms out by ARM).
    // (worked out only while a joint is bent at all: a person standing straight has none, and the fold's noise and the four joints' sums were
    // worked out in every pixel of their clothes for nothing. How far each is bent is the same for the whole person, so the whole draw goes one way)
    const Js = [0, 1, 2, 3].map(i => uniform(new Vector4(0, -9, 0, 0)).onObjectUpdate(({ object }) => lookOf(object)?.gsBends?.[i] ?? NO_BEND));
    const folds = Fn(() => { const fold = float(0).toVar(), dark = float(0).toVar();
    If(Js[0].w.add(Js[1].w).add(Js[2].w).add(Js[3].w).greaterThan(0), () => {
    const n = mx_noise_float(P.mul(18)).toVar();
    for (let i = 0; i < 4; i++) {
      const J = Js[i], arm = i < 2;
      const ax = arm ? vec3(TSL.sign(J.x).mul(Math.sin(ARM_OUT)), -Math.cos(ARM_OUT), 0) : vec3(0, -1, 0);
      const d = P.sub(J.xyz), along = dot(d, ax), off = d.sub(ax.mul(along)), r = length(off), inside = arm ? NG.z : NG.z.negate();
      // (round the limb: which way from its middle, so the folds slant, and a fold's place wanders with the noise)
      const th = TSL.atan(off.x.mul(TSL.sign(J.x)), arm ? off.z : off.z.negate());
      const bend = J.w.mul(2).min(1), reach = float(.05).add(bend.mul(.025));
      // (a bent joint squeezes the skin of its inside into a few pixels: the folds go before they are finer than the pixels can show)
      const env = smoothstep(reach, .01, abs(along)).mul(smoothstep(.13, .085, r)).mul(smoothstep(-.45, .5, inside)).mul(bend).mul(smoothstep(.45, .2, fwidth(along).div(.025))).mul(smoothstep(.12, .4, facing));
      const ph = along.mul(2 * Math.PI / .03).add(th.mul(1.3)).add(n.mul(1.6)), v = abs(sin(ph));
      const deep = env.mul(float(1).sub(abs(along).div(reach).min(1).mul(.55)));   // (the middle folds the deepest)
      fold.addAssign(sqrt(v).sub(.62).mul(deep));
      dark.addAssign(float(1).sub(sqrt(v)).mul(deep));
    }
    });
    return vec2(fold, dark); })().toVar('gsFolds'), fold = folds.x, dark = folds.y;
    m.normalNode = bumpN(h.mul(near).mul(leather ? .00018 : .00024).add(fold.mul(leather ? .0034 : .0042)), 1, gm.userData.gsBaked ? bakedN(TSL.materialNormal) : TSL.materialNormal);
    const valley = float(1).sub(dark.min(1).mul(leather ? .3 : .42)).toVar('gsFoldShade');
    m.aoNode = valley;
    const shade = gm.userData.gsBaked ? valley.mul(bakedShade()) : valley;
    m.colorNode = materialColor.mul(vec4(vec3(shade), 1));
    if (!leather) {
      m.colorNode = materialColor.mul(vec4(vec3(mix(float(1), tone, near).mul(shade)), 1));
      // the sheen of a cloth's fibres at a glance: most on wool and knits, least on smooth canvas and denim
      m.sheen = 1; m.sheenNode = diffuseColor.rgb.mul(.6).add(.4).mul(by(WEAVE_SHEEN, .12)); m.sheenRoughnessNode = by([.6, .6, .6, .7, .6, .8, .5], .6);
    }
    return m;
  },
  // gs.sky's dome (sky.js): the sky gradient and sun glow, or Preetham scattering (pSun.z > 0), the sun's
  // disc, and drifting clouds lit from the sun's side
  skyDome(gm) {
    const u = gm.uniforms, L = k => live(u[k]), clouds = 'CLOUDS' in (gm.defines || {});
    // (its GPU half: the air's picture (physical skies) and the clouds marched through, hd3d-gpu-sky.js; the view's drawGPU runs it)
    const S = gm.userData.gsSky, SG = S ? (S.gpu ||= new SkyGpu(S, clouds ? u.noise.value : null)) : null;
    const m = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    m.name = 'sky';
    m.colorNode = Fn(() => {
      const d = normalize(positionLocal), sd = normalize(L('sunDir')), h = clamp(d.y, -1, 1), s = max(dot(d, sd), 0);
      const pS = L('pSun'), pBR = L('pBR'), pBM = L('pBM'), sunCol = L('sunCol'), cloud = L('cloud'), c = vec3(0).toVar();
      If(pS.z.greaterThan(0), () => {
        // light scattered by the air towards the eye (Preetham)
        const zen = acos(max(d.y, 0)), inv = float(1).div(cos(zen).add(pow(float(93.885).sub(zen.mul(57.29578)), -1.253).mul(.15)));
        const fex = exp(pBR.mul(8400).mul(inv).add(pBM.mul(1250).mul(inv)).negate());
        const ct = dot(d, sd), g2 = pS.y.mul(pS.y);
        const r = pBR.mul(pow(ct.mul(.5).add(.5), 2).add(1).mul(.0596831)).add(pBM.mul(float(1).sub(g2).mul(.0795775).div(pow(float(1).sub(pS.y.mul(2).mul(ct)).add(g2), 1.5)))).div(pBR.add(pBM));
        const lin = pow(r.mul(pS.x).mul(fex.oneMinus()), vec3(1.5)).mul(mix(vec3(1), sqrt(r.mul(pS.x).mul(fex)), pS.w));
        const c1 = lin.add(fex.mul(.1)).mul(.04).add(vec3(0, .0003, .00075)).mul(pS.z);
        c.assign(mix(c1, c1.mul(.55), clamp(h.negate().mul(3), 0, 1)));
        // soft knee (as sky.js): the glow round a low sun is bright, but no brighter than a painted sky's
        const l = max(c.r, max(c.g, c.b)), e = max(l.sub(1), 0);
        c.mulAssign(select(l.greaterThan(1), float(1).add(e.div(float(1).add(e.div(1.5)))).div(max(l, 1e-4)), float(1)));
        // on WebGPU, Hillaire's air (hd3d-gpu-sky.js) in place of Preetham's sums: below the horizon, the horizon's own, darkened as before
        if (SG) If(SG.atmOn.greaterThan(.5), () => { const a = SG.domeAir(normalize(vec3(d.x, max(d.y, 0), d.z)), sd); c.assign(knee(mix(a, a.mul(.55), clamp(h.negate().mul(3), 0, 1)))); });
        // a city's light in the sky at night (sky.js glow; the painted sky takes it in its horizon)
        if (u.glow) c.addAssign(L('glow').mul(pow(float(1).sub(max(h, 0)), 5).mul(.9).add(.03)).mul(float(1).sub(clamp(h.negate().mul(3), 0, 1).mul(.45))));
      }).Else(() => {
        const c1 = mix(L('horizon'), L('top'), pow(max(h, 0), .55));
        c.assign(mix(c1, L('horizon').mul(.55), clamp(h.negate().mul(3), 0, 1)).add(sunCol.mul(pow(s, 24).mul(.35).add(pow(s, 90).mul(.4)))));
      });
      let sun = smoothstep(L('size'), L('size').add(.0004), s);
      if (clouds) {
        // (worked out everywhere and faded out below the horizon: textures can't be read inside a branch)
        const q = d.xz.div(max(h.add(.16), .13)).mul(.2).add(vec2(1, .4).mul(cloud.z)), N = u.noise.value;
        const n = texture(N, q).r.mul(.62).add(texture(N, q.mul(3.1).add(.37)).g.mul(.38));
        const cv = cloud.x.mul(float(1).sub(cloud.y.mul(pow(max(dot(normalize(d.xz.add(1e-4)), normalize(sd.xz.add(1e-4))), 0), 3)).mul(float(1).sub(smoothstep(.02, .22, h)))));
        const cov = smoothstep(cv.oneMinus(), float(1.1).sub(cv.mul(.62)), n), dens = smoothstep(cv.oneMinus(), float(1.32).sub(cv.mul(.5)), n);
        const cc = mix(L('cloudLit'), L('cloudDark'), dens.mul(.9)).add(sunCol.mul(cov).mul(dens.oneMinus()).mul(pow(s, 5).mul(2.2).add(.18)));
        const a = cov.mul(smoothstep(-.03, .1, h)).mul(step(-.03, h)).mul(SG ? SG.volOn.oneMinus() : float(1));   // (none where the real clouds are drawn)
        c.assign(mix(c, cc.add(vec3(.75, .8, 1).mul(cloud.w)), a.mul(.97))); sun = sun.mul(a.oneMinus());
        if (SG) {
          // the clouds marched through (high and ultra): what they let through of the sky behind, and their own light; lightning lights them too
          // (their light kept under the bloom's threshold, as a camera keeps a white cloud just under white: past it the bloom
          // spreads a whole sunlit cloud over the sky as a veil)
          const cl = SG.cloudTex.sample(screenUV), v = SG.volOn;
          c.assign(mix(c, c.mul(cl.a).add(cloudKnee(cl.rgb)).add(vec3(.75, .8, 1).mul(cloud.w).mul(cl.a.oneMinus())), v)); sun = sun.mul(mix(float(1), cl.a, v));
        }
      }
      return c.add(sunCol.mul(sun).mul(L('disc'))).add(vec3(.25, .27, .32).mul(cloud.w).mul(max(h, 0).mul(.6).add(.4)));
    })();
    return m;
  },
};

/* ---------- outdoor air (hd3d.js AIR_GLSL: haze and valley mist; the 'air' look effect) ---------- */
const airPath = formula('gsAirPath', 'vec4', {
  dir: 'vec3', dist: 'float', height: 'float', hazeK: 'float', cloud: 'vec3', patchy: 'float', noise: 'float',
  sun: 'vec3', ambient: 'vec3', sunny: 'vec3',
}, ([rd, t, y, hazeK, cloud, patchy, noise, sun, ambient, sunny]) => {
  const haze = float(1).sub(exp(t.mul(hazeK).negate())), k = rd.y.mul(cloud.y);
  const span = select(abs(k).lessThan(1e-4), t, float(1).sub(exp(t.mul(k).negate())).div(k));
  const fy = cloud.x.mul(exp(cloud.y.mul(y.sub(cloud.z)).negate())).mul(span);
  const mist = float(1).sub(exp(max(fy, 0).mul(mix(float(1), noise.mul(1.3).add(.35), patchy)).negate()));
  const s = max(dot(rd, sun), 0);
  const f = float(1).sub(float(1).sub(haze).mul(float(1).sub(mist)));
  return vec4(mix(ambient, sunny, pow(s, 6).mul(.9)), f);
});
// The same numbers as the WebGL patch: hd3d's AIR uniforms are copied in each frame (airSync).
export function airNodes(AIR) {
  const U = {
    sun: uniform(new Vector3(0, 1, 0)), c: uniform(new Color()), cs: uniform(new Color()), haze: uniform(0),
    mist: uniform(new Vector3()), patchy: uniform(0), drift: uniform(new Vector2()), noise: null,
  };
  for (const u of Object.values(U)) u?.setGroup(TSL.renderGroup);   // (the whole frame's: sent once a render, see frameWide)
  const sync = () => {
    U.sun.value.copy(AIR.gsSun.value); U.c.value.copy(AIR.gsAirC.value); U.cs.value.copy(AIR.gsAirSun.value); U.haze.value = AIR.gsHaze.value;
    const m = AIR.gsMist.value; U.mist.value.set(m.x, m.y, m.z); U.patchy.value = m.w; U.drift.value.copy(AIR.gsDrift.value);
  };
  let fogNode = null;
  const node = () => fogNode ||= Fn(() => {
    const wp = positionWorld, d = wp.sub(cameraPosition), t = length(d), rd = d.div(max(t, 1e-3));
    const n = texture(AIR.gsNoise.value, wp.xz.add(ORG.xz).mul(.006).add(U.drift.mul(1.7))).a;   // (patches where they are in the world: origin.js)
    const fog = airPath(rd, t, cameraPosition.y, U.haze, U.mist, U.patchy, n, U.sun, U.c, U.cs).toVar();
    const paint = fog.rgb, f = fog.a;
    // under a physical sky on WebGPU (hd3d-gpu-sky.js): the haze takes the low sky's own colour that way (orange towards a low sun,
    // blue-grey away from it: air near the ground lit as the horizon is, whatever the angle it is seen at), and real air's
    // extinction, bluest first, over the distance: the blue of far hills
    const low = normalize(vec3(rd.x, length(rd.xz).mul(.03).add(.001), rd.z));
    const air = mix(knee(skyAt(low, SKY.sun)), paint, SKY.night);
    const fa = vec3(f).oneMinus().mul(exp(SKY.ext.mul(t).negate())).oneMinus();
    return vec4(select(SKY.on.greaterThan(.5), mix(output.rgb, air, fa), mix(output.rgb, paint, f)), output.a);
  })();
  return { sync, node };
}

/* ---------- GPU particles (hd3d.js Particles) ---------- */
// WebGL draws them as points with a shader of their own; here they are instanced sprites reading the
// same arrays (position, size, tint), with the same round soft or glowing dot. size is the dot's
// width in metres, as on WebGL.
// Named looks (looks.js lookPatch) as nodes on the material, which three copies onto the node material
// it makes from it. 'air' is the scene's fog node instead (airNodes).
const live = o => uniform(o.value).onRenderUpdate(() => o.value);   // follows the { value } the game changes
// The same for a number the whole frame shares (the air's, the weather's: hd3d.js AIR): one node for everything that reads
// it, in three's per-render group, so it goes to the chip once a render. As a number of each thing's own it was written
// into every thing drawn, each frame it changed (a street: 310 of a frame's 394 writes were the mist's drift and the sky's
// horizon), and a thing three finds unchanged would never have had the new one at all.
const FRAME_WIDE = new Map();
const frameWide = o => { let n = FRAME_WIDE.get(o); if (!n) FRAME_WIDE.set(o, n = uniform(o.value).setGroup(TSL.renderGroup).onRenderUpdate(() => o.value)); return n; };
// Frames drawn (GpuChain.draw counts them), and a { value } as it was at the frame before this one: for
// motion that a shader makes itself (three only knows a mesh's matrices and bones from the frame before)
const DRAWN = { n: 0 };
// looks.js frondSway in TSL (the same sums): where a point of a leaf moves to in the wind, v its place less its leaf's root
const tTurn = (v, k, th) => v.mul(cos(th)).add(cross(k, v).mul(sin(th))).add(k.mul(dot(k, v)).mul(cos(th).oneMinus()));
function frondSway(v, a, id, len, t, wind, dir, sway, root) {
  const { GUSTS, RUN, DAMP } = FROND, z2 = 2 * DAMP;
  const w0 = sqrt(max(len, .15)).reciprocal().mul(6.28318 * 1.15).mul(fract(id.mul(.618)).mul(.2).add(.9)), dl = length(dir), lean = step(.5, dl);
  const d = select(lean.greaterThan(.5), dir.div(max(dl, 1e-6)), vec2(.7071)), along = dot(root, d), across = root.y.mul(d.x).sub(root.x.mul(d.y));
  let g = float(0), g2 = float(0);
  for (const [f, share] of GUSTS) {
    const w = 2 * Math.PI * f, r = w0.reciprocal().mul(w), q = r.mul(r).oneMinus(), H = sqrt(q.mul(q).add(r.mul(z2).mul(r.mul(z2)))).reciprocal();
    const ph = t.mul(w).sub(along.mul(w / RUN)).add(across.mul(.3));
    g = g.add(H.mul(cos(ph.sub(TSL.atan(r.mul(z2), q)))).mul(share)); g2 = g2.add(cos(ph).mul(share));
  }
  const ring = sin(w0.mul(t).sub(w0.mul(along).div(RUN)).add(id.mul(2.4))).mul(g2.mul(.45).add(.55)), k = wind.mul(sway);
  const bend = clamp(k.mul(lean.mul(k.mul(4).add(1.1)).add(g.mul(.9))), -1.1, 1.1), flap = k.mul(1.6).mul(ring), aa = max(a, 1e-3), m = pow(aa.oneMinus(), 4).oneMinus().div(aa.mul(4)).oneMinus().div(.75);
  const h = max(length(v.xz), 1e-6), vl = max(length(v), 1e-6), fl = tTurn(v, vec3(v.z.negate().div(h), 0, v.x.div(h)), flap.mul(m));
  const c = vec3(v.y.mul(d.y), v.z.mul(d.x).sub(v.x.mul(d.y)), v.y.negate().mul(d.x)).div(vl), cs = length(c);
  const o = select(cs.greaterThan(1e-6), tTurn(fl, c.div(max(cs, 1e-6)), bend.mul(m).mul(cs)), fl);
  return o.sub(v).sub(vec3(0, k.mul(len).mul(a).mul(a).mul(.12).mul(sin(t.mul(8.7).add(id.mul(3.1)).add(a.mul(6)))), 0));
}
const lastFrame = o => {
  const obj = typeof o.value === 'object', prev = obj ? o.value.clone() : null, cur = obj ? o.value.clone() : null;
  let seen = -1, p = o.value, c = o.value;
  return uniform(obj ? prev : o.value).onRenderUpdate(() => {
    if (seen !== DRAWN.n) {
      if (obj) { if (seen < 0) cur.copy(o.value); prev.copy(cur); cur.copy(o.value); } else { p = seen < 0 ? o.value : c; c = o.value; }
      seen = DRAWN.n;
    }
    return obj ? prev : p;
  });
};
// A look that changes the colour after the material's own (map, then vertex colours, as WebGL's
// color_fragment leaves it): fn(rgb) => rgb. Node materials multiply vertex colours in after colorNode,
// so the result is divided by them here; looks stack (each starts from the one before).
function afterColor(m, o, fn) {
  // (three multiplies the vertex colours, and each copy's own colour, in after the colour node: the look is given
  // the colour with them in and what it answers has them divided out again, so snow on tinted copies is white)
  const vc = m.vertexColors && o?.geometry?.attributes?.color ? vertexColor() : null;
  // Props can share a material across sets with and without copy colours.
  // The source set has a texture, but its WebGPU twin gets an attribute.
  // Use the twin being compiled so wetness sees the same tint as a pool.
  const ic = o?.isInstancedMesh2 ? Fn(b => b.object.instanceColor ? TSL.instanceColor : vec3(1))()
    : o?.instanceColor ? TSL.instanceColor : null;
  const base = m.colorNode ? vec4(m.colorNode) : materialColor; let d = base.rgb; if (vc) d = d.mul(vc.rgb); if (ic) d = d.mul(ic);
  let out = fn(d); if (vc) out = out.div(max(vc.rgb, 1e-4)); if (ic) out = out.div(max(ic, 1e-4));
  m.colorNode = vec4(out, base.a);
}
const hash2 = p => { const a = fract(vec3(p.x, p.y, p.x).mul(.1031)), b = a.add(dot(a, a.yzx.add(33.33))); return fract(b.x.add(b.y).mul(b.z)); };
// hd3d.js v.room(): the room's own cube picture, read box-projected. The reflection direction comes from
// three's own (roughness bend and all, through the context's getUV), then is moved to where it meets the
// room's walls, as the WebGL patch does.
class BoxPMREM extends PMREMNode {
  constructor(tex, at, size) { super(tex); this.gsAt = at; this.gsSize = size; }
  setup(builder) {
    const ctx = builder.getContext(), g = ctx.getUV;
    if (!g || ctx.gsBox) return super.setup(builder);
    builder.setContext({ ...ctx, gsBox: true, getUV: (n, b) => getParallaxCorrectNormal(g(n, b), this.gsSize, this.gsAt) });
    try { return super.setup(builder); } finally { builder.setContext(ctx); }
  }
}
/** The WebGPU picture of a room (v.room): its cube target, baked from the room's middle. */
export function bakeRoom(r, scene, s) {
  const g = s.gpu ||= { rt: new CubeRenderTarget(s.size, { type: HalfFloatType }) };
  const cc = g.cam ||= new CubeCamera(.05, s.far, g.rt);
  cc.position.copy(s.uniforms.gsRoomAt.value); scene.add(cc); cc.updateMatrixWorld(true);
  try { cc.update(r, scene); } finally { cc.removeFromParent(); }
  g.rt.texture.needsPMREMUpdate = true;
}
// leaves and fronds: alpha that thins less in the mips (outlines that hold up far away), light through towards
// the sun, both sides lit alike (looks.js leaves / fronds fragment)
function seeThroughLeaf(m, o, u) {
  const lq = uv().mul(live(u.lkAtlas)), dx = dFdx(lq), dy = dFdy(lq);
  m.opacityNode = (m.opacityNode ? float(m.opacityNode) : materialOpacity).mul(float(1).add(max(0, log2(max(dot(dx, dx), dot(dy, dy))).mul(.5)).mul(.35)));
  afterColor(m, o, c => c.mul(float(1).add(live(u.lkGlow).mul(pow(max(dot(normalize(positionWorld.sub(cameraPosition)), live(u.lkSun)), 0), 4)))));
  if (!m.normalMap) m.normalNode = normalViewGeometry;
}
// looks.js GROW_GLSL: solid leaves (solid-cards.js) grow out along lkGrow when small on screen, by half of each pixel past one texel
// they cover, to at most 10 texels (a cut-out's outline holding up in the picture's small copies). A local offset, or null: no
// lkGrow, no grow asked, or copies (an InstancedMesh: weeds, gs.props' plants; turning lkGrow by each copy's matrix takes inputs
// more than a phone's chip may allow, gpu.js, so they are drawn as they are)
function leafGrow(u, builder) {
  const o = builder.object; if (!u.lkScreen || !o?.geometry?.attributes?.lkGrow || o.isInstancedMesh) return null;
  const g = attribute('lkGrow', 'vec3'), p11 = uniform(1).onRenderUpdate(({ camera }) => camera?.projectionMatrix?.elements[5] ?? 1), persp = uniform(1).onRenderUpdate(({ camera }) => camera?.isOrthographicCamera ? 0 : 1);
  const gv = TSL.modelViewMatrix.mul(vec4(g, 0)).xyz, tx = max(length(gv), 1e-7), depth = max(TSL.modelViewMatrix.mul(vec4(positionLocal, 1)).z.negate(), 1e-3);
  const px = mix(float(1), depth, persp).mul(2).div(p11.mul(screenSize.y));
  return g.mul(min(max(px.div(tx).sub(1), 0).mul(.5), 10));
}
// looks.js PART_GLSL: a leaf brushed aside by what walks through a gs.outdoors.Marks grass field, more the higher it
// is on its plant: (world point, height) => a world offset. Only for a material given the field before it was first drawn.
function partPush(u) {
  if (!u.lkPart?.value) return null;
  return (wp, h, cap = null) => {
    const PA = live(u.lkPartAt), K = live(u.lkPartK), pd = abs(wp.xz.sub(PA.xy));
    const pk = texture(u.lkPart.value, wp.xz.mul(PA.z)).onRenderUpdate(() => u.lkPart.value || BLANK_PART()).mul(step(max(pd.x, pd.y), PA.w));
    let up = smoothstep(0, K.y, h).mul(K.x); if (cap) up = up.mul(cap);
    const ln = pk.rg.mul(2).sub(1.00392).mul(step(.5, pk.a));
    return vec3(ln.x.mul(up), length(ln).mul(up).mul(-.35), ln.y.mul(up));
  };
}
// gs.outdoors.Sea's fine waves (sea-gpu.js): one FFT per sea, found by its look's uniforms, made by whichever asks
// first (the look as the material is first drawn, or the sea's step before it)
const SEA_FFT = new WeakMap();
function seaFFT(u) {
  let f = SEA_FFT.get(u);
  if (!f) { const W = u.lkSeaW.value; SEA_FFT.set(u, f = new SeaFFT({ tile: W.w, wind: W.z, dir: Math.atan2(W.y, W.x), fine: u.lkSeaK.value.y })); }
  return f;
}
// the copies of the picture and its depths that the sea reads what is under it from (the scene pass's own formats)
let SEE = null;
const seeBehind = () => SEE ||= { colour: Object.assign(new FramebufferTexture(), { type: HalfFloatType }), depth: new DepthTexture(), depthF: Object.assign(new DepthTexture(), { type: FloatType }) };
/** sea.js gpuStep: the fine waves moved on to t, before the frame is drawn. */
export function seaStep(r, look, t) { seaFFT(look.uniforms).step(r, t); }
/** sea.js dispose: the FFT's buffers and texture. */
export function seaFree(look) { const f = SEA_FFT.get(look.uniforms); if (f) { f.dispose(); SEA_FFT.delete(look.uniforms); } }
export const gpuLooks = {
  // gs.fx3d's 3D text (text3d.js): distance-field letters
  sdf: sdfLook,
  // gs.props.Crowd (crowd.js): members posed from their kind's texture of moves
  crowd: (m, s, o) => crowdLook(m, s, o, afterColor),
  // gs.city's rooms behind every window (city-rooms.js, city-gpu.js)
  rooms: (m, s, o) => roomsLook(m, s, o, { afterColor, live }),
  // gs.models.vehicle's paint and glass (vehicle-looks.js, models/vehicle-gpu.js)
  carpaint: (m, s, o) => carPaintLook(m, s, o, { afterColor, live }),
  carglass: (m, s, o) => carGlassLook(m, s, o, { afterColor, live }),
  // gs.city's ground paint (ground-paint.js, ground-paint-gpu.js): the ground read from the pictures painted round the camera
  groundpaint: (m, s, o) => groundPaintLook(m, s, o, { live }),
  // hd3d.js pbr grating: scratch glints, the spectra of grooves and scratches added to each light's sum (hd3d-gpu-grating.js)
  grating: (m, s) => gratingLook(m, s?.grating),
  // hd3d.js pbr glass: { thin: true }: what's behind shows less edge on, to a mirror (THIN_GLASS there)
  thinglass(m) {
    const c = float(1).sub(abs(dot(normalView, positionViewDirection)));
    m.opacityNode = mix(m.opacityNode ? float(m.opacityNode) : materialOpacity, float(1), c.pow(5).mul(.96).add(.04));
  },
  // real bumps on a gs.outdoors Land near the camera (ground-relief.js, ground-relief-gpu.js): the rings round the camera, and the land lowered under them
  relief: (m, s, o) => reliefLook(m, s, o, { frameWide, live }),
  sink: (m, s, o) => sinkLook(m, s, o, { frameWide }),
  // hd3d.js v.room(): box-projected reflections
  room(m, s) {
    const g = s.gpu ||= { rt: new CubeRenderTarget(s.size, { type: HalfFloatType }) };
    m.envNode = new BoxPMREM(g.rt.texture, live(s.uniforms.gsRoomAt).sub(ORG), live(s.uniforms.gsRoomSize));   // (the room's middle near the drawing's centre, as positionWorld is: origin.js)
  },
  // hd3d.js pulse(): a glowing ring at distance r from a point
  pulse(m, s) {
    const u = s.uniforms, d = distance(positionWorld, live(u.gsPulseAt).sub(ORG)), r = live(u.gsPulseR), w = float(u.gsPulseW.value);
    const band = exp(d.sub(r).div(w).pow(2).negate()).add(float(u.gsPulseFill.value).mul(select(d.lessThanEqual(r), float(1), float(0))).mul(float(1).sub(d.div(max(r, .01)))));
    m.emissiveNode = materialEmissive.add(vec3(u.gsPulseCol.value).mul(band).mul(live(u.gsPulseA)));
  },
  // looks.js ground(): painted ground in world metres (meadow, fields with hedges, forest floor, rock,
  // trodden earth, river mud, lanes with ruts, puddles), from the land's gsMask and the detail textures
  ground(m, s, o) {
    const u = s.uniforms, L = k => live(u[k]), gA = L('lkGrassA'), gB = L('lkGrassB'), PL = L('lkPlough'), dirt = L('lkDirt');
    const roads = uniformArray(u.lkRoads.value, 'vec4'), rn = L('lkRoadN');
    const fields = (p, dt, dt2, grass) => {
      const A = L('lkFieldAngle'), FS = L('lkFieldSize');
      const f0 = vec2(cos(A).mul(p.x).sub(sin(A).mul(p.y)), sin(A).mul(p.x).add(cos(A).mul(p.y)));
      const fp = vec2(f0.x.add(hash2(vec2(floor(f0.y.div(FS.y)), 3.1)).mul(FS.x)), f0.y);
      const cell = floor(fp.div(FS)), f = fract(fp.div(FS));
      const ns = floor(hash2(cell).mul(3)).add(1), si = floor(f.y.mul(ns)), sf = fract(f.y.mul(ns)), kind = hash2(cell.mul(1.7).add(si.mul(13.3)).add(2));
      const edge = min(min(f.x, f.x.oneMinus()).mul(FS.x), min(sf, sf.oneMinus()).mul(FS.y).div(ns));
      const fz = fp.y.mul(L('lkFurrows')), fur = mix(float(.5), sin(fz).mul(.5).add(.5), clamp(float(1).sub(fwidth(fz).mul(.35)), 0, 1));
      const cA = mix(gA, gB, hash2(cell.add(9))).mul(dt.r.mul(.4).add(.8));
      const cB = L('lkCropA').mul(fur.mul(.26).add(.84).add(dt.r.sub(.5).mul(.25))).mul(hash2(cell.add(2)).mul(.16).add(.92));
      const cC = PL.mul(fur.mul(.55).add(.66)).mul(dt.g.mul(.24).add(.88));
      const cD = mix(PL, gB.mul(1.1), fur.mul(.85)).mul(dt.r.mul(.2).add(.9));
      const cE = L('lkCropB').mul(fur.mul(.2).add(.84).add(dt.g.sub(.5).mul(.2)));
      const c = select(kind.lessThan(.34), cA, select(kind.lessThan(.58), cB, select(kind.lessThan(.72), cC, select(kind.lessThan(.86), cD, cE))));
      const HG = L('lkHedge'), hw = HG.w.add(dt2.a.mul(.7)).mul(step(.22, hash2(cell.add(4.4)))), hedge = float(1).sub(smoothstep(hw.sub(.4), hw.add(.3), edge));
      return mix(mix(c, grass, float(1).sub(smoothstep(hw.add(.3), hw.add(1.7), edge)).mul(.85)), HG.rgb.mul(dt.r.mul(.8).add(.55)), hedge);
    };
    const G = Fn(() => {
      const wp = positionWorld.add(ORG), mask = m.gsMaskNode || attribute('gsMask', 'vec4'), sc = L('lkScale'), det = u.lkDetail.value;   // (gsMaskNode: the masks a ring of real bumps reads from the land: ground-relief-gpu.js)   // (where it is in the world: origin.js)
      const dt = texture(det, wp.xz.mul(sc.x)), dt2 = texture(det, wp.xz.mul(sc.y).add(.37)), nz = texture(u.lkNoise.value, wp.xz.mul(sc.z));
      const grass = mix(mix(gA, gB, smoothstep(.25, .75, nz.r)), L('lkDry'), smoothstep(.55, .85, nz.g).mul(.65)).mul(dt.r.mul(dt2.a.mul(.6).add(.7)).mul(.5).add(.74));
      const farm = mask.x.mul(smoothstep(.3, .5, nz.b.add(.25)));
      let c = mix(grass, fields(wp.xz, dt, dt2, grass), farm.mul(L('lkFieldsOn')).mul(step(.01, farm))), rough = float(.95);
      c = mix(c, L('lkForest').mul(dt.a.mul(.55).add(.65)).mul(dt.g.mul(.3).add(.85)), mask.y);
      const rk = smoothstep(.35, .7, mask.z.add(dt2.b.sub(.5).mul(.5)));
      c = mix(c, L('lkRock').mul(dt.b.mul(.65).add(.6)), rk); rough = mix(rough, .8, rk);
      c = mix(c, mix(grass, dirt, .75).mul(dt.g.mul(.4).add(.8)), mask.w.mul(smoothstep(.25, .6, dt2.r.add(nz.a.mul(.4)))));
      const B = L('lkBank'), bank = float(1).sub(smoothstep(B.x, B.y, wp.y.add(dt2.r.sub(.5).mul(1.2))));
      c = mix(c, L('lkMud').mul(dt.g.mul(.6).add(.65)), bank); rough = mix(rough, .45, bank.mul(smoothstep(B.z, B.w, wp.y)));
      const rd0 = float(1e4).toVar();
      Loop({ start: int(0), end: int(rn), type: 'int', condition: '<' }, ({ i }) => {
        const sg = roads.element(i), pa = wp.xz.sub(sg.xy), ba = sg.zw.sub(sg.xy), h = clamp(dot(pa, ba).div(max(dot(ba, ba), 1e-6)), 0, 1);
        rd0.assign(min(rd0, length(pa.sub(ba.mul(h)))));
      });
      const R = L('lkRoad'), rd = rd0.add(dt2.g.sub(.5).mul(.9)), road = float(1).sub(smoothstep(R.x, R.y, rd));
      const ruts = float(1).sub(smoothstep(.06, .42, abs(rd.sub(R.z)))), crown = float(1).sub(smoothstep(.2, .55, rd));
      c = mix(c, mix(dirt.mul(dt.g.mul(.38).add(.8)).mul(float(1).sub(ruts.mul(.3))), grass.mul(.85), crown.mul(.6)), road); rough = mix(rough, .88, road);
      const pud = L('lkWet').mul(smoothstep(.62, .7, dt2.a.mul(.6).add(ruts.mul(road).mul(.5)).add(nz.g.mul(.3))));
      return vec4(c.mul(float(1).sub(pud.mul(.45))), mix(rough, .04, pud));
    })().toVar('lkGround');
    afterColor(m, o, () => G.rgb);
    m.roughnessNode = G.a;
  },
  // looks.js hills(): woods, clearings and scree from noise over the hills' own colours
  hills(m, s, o) {
    const u = s.uniforms, sc = live(u.lkHillScale), N = u.lkNoise.value, W = live(u.lkWoods);
    afterColor(m, o, d => {
      const wp = positionWorld.add(ORG), n = texture(N, wp.xz.mul(sc)), mm = texture(N, wp.xz.mul(sc.mul(5.8)).add(.31)), q = texture(N, wp.xz.mul(sc.mul(37)).add(.7));
      const bare = smoothstep(.62, .85, d.b.div(max(d.r, 1e-3))), wood = smoothstep(W.sub(.05), W.add(.05), n.g.mul(.75).add(mm.r.mul(.4))).mul(bare.oneMinus());
      const c = mix(d.mul(mm.b.mul(.4).add(.78)), live(u.lkWood).mul(q.r.mul(.9).add(.55)), wood);
      return c.mul(float(1).sub(bare.mul(.35).mul(smoothstep(.4, .7, q.g))));
    });
  },
  // looks.js rock(): grit and cracks mapped three ways, moss on top
  rock(m, s, o) {
    const u = s.uniforms, D = u.lkDetail.value, k = live(u.lkRockScale);
    afterColor(m, o, c0 => {
      const wp = positionWorld.add(ORG), wn = normalWorld, w0 = pow(abs(wn), vec3(4)), w = w0.div(w0.x.add(w0.y).add(w0.z));
      const d = texture(D, wp.zy.mul(k)).mul(w.x).add(texture(D, wp.xz.mul(k)).mul(w.y)).add(texture(D, wp.xy.mul(k)).mul(w.z));
      const e = texture(D, wp.xz.mul(k.mul(.13)).add(.2));
      const c = c0.mul(d.b.mul(.3).add(d.g.mul(.4)).add(d.a.mul(.3)).mul(.5).add(.66)).mul(e.a.mul(.3).add(.85));
      const moss = smoothstep(.55, .85, wn.y.add(e.r.sub(.5).mul(.6)));
      return mix(c, live(u.lkMoss).mul(d.r.mul(.6).add(.7)), moss.mul(live(u.lkMossy)));
    });
  },
  // looks.js flow(): moving water on a gs.outdoors River (two crossfaded layers sliding at each point's speed)
  flow(m, s, o) {
    const u = s.uniforms, T = live(u.lkFlowT), K = live(u.lkFlowK), F = attribute('lkFlow', 'vec4'), D = attribute('lkDir', 'vec3'), N = u.lkNoise.value;
    const slide = (sc, sx, sy) => {
      const p0 = fract(T.mul(.5)), p1 = fract(T.mul(.5).add(.5)), w = abs(p0.mul(2).sub(1));
      const a = texture(N, vec2(F.x.mul(sx), F.y.mul(sy).sub(F.z.mul(p0).mul(2))).mul(sc));
      const b = texture(N, vec2(F.x.mul(sx), F.y.mul(sy).sub(F.z.mul(p1).mul(2))).mul(sc).add(.37));
      return mix(a, b, w);
    };
    const n = slide(K.x, 1, .6).toVar('lkN'), st = slide(K.x.mul(1.7), 2.5, .25);
    const foam = clamp(smoothstep(.55, .85, st.g.mul(.55).add(F.w.mul(.8)).add(n.r.mul(.25))).mul(K.z), 0, 1).toVar('lkFoam');
    afterColor(m, o, () => mix(mix(live(u.lkDeep), live(u.lkShallow), clamp(D.z.mul(D.z).add(n.a.sub(.5).mul(.4)), 0, 1)).mul(n.r.mul(.3).add(.85)), live(u.lkFoamC), foam));
    m.roughnessNode = mix(float(.06), float(.75), foam);
    const g = vec2(n.b, n.g).sub(.5).mul(K.y).mul(foam.oneMinus()), dd = D.xy, pp = vec2(dd.y.negate(), dd.x), gw = dd.mul(g.y).add(pp.mul(g.x));
    m.normalNode = normalize(normalViewGeometry.add(cameraViewMatrix.mul(vec4(gw.x, 0, gw.y, 0)).xyz));
  },
  // looks.js lava(): glowing cracks between drifting plates of crust, cooling downstream
  lava(m, s, o) {
    const u = s.uniforms, T = live(u.lkFlowT), K = live(u.lkLavaK), F = attribute('lkFlow', 'vec4'), N = u.lkNoise.value, G = live(u.lkGlowC);
    const slide = sc => {
      const p0 = fract(T.mul(.1)), p1 = fract(T.mul(.1).add(.5)), w = abs(p0.mul(2).sub(1));
      return mix(texture(N, vec2(F.x, F.y.sub(F.z.mul(p0).mul(10))).mul(sc)), texture(N, vec2(F.x, F.y.sub(F.z.mul(p1).mul(10))).mul(sc).add(.53)), w);
    };
    const n = slide(K.x).toVar('lkN'), mm = slide(K.x.mul(3.1)).toVar('lkM');
    const heat = clamp(float(1).sub(K.z.mul(F.y).div(max(K.w, 1))), 0, 1).mul(sin(T.mul(1.3).add(n.g.mul(6))).mul(.1).add(.9)).toVar('lkHeat');
    const cr = abs(n.r.sub(.5)).mul(2).add(mm.b.sub(.5).mul(.25)), crack = float(1).sub(smoothstep(.02, heat.mul(.1).add(.05), cr));
    const hot = clamp(crack.add(heat.mul(.2).mul(smoothstep(.55, .9, mm.g))).add(F.w.mul(.5)), 0, 1).toVar('lkHot');
    afterColor(m, o, () => mix(live(u.lkCrust).mul(mm.r.mul(.6).add(.6)), G.mul(.05), hot));
    m.roughnessNode = mix(float(.9), float(.5), hot);
    m.emissiveNode = materialEmissive.add(G.mul(hot).mul(heat).mul(K.y));
  },
  // looks.js sea(): gs.outdoors.Sea's water (sea.js): colour by depth, foam cut by the lace, the surface letting more of
  // what is under it through the steeper one looks down (Fresnel) and the deeper it is the less; the fine waves are
  // an FFT of the wind's spectrum (sea-gpu.js) where WebGL has eight sines, with whitecaps where its waves crowd
  sea(m, s, o, T) {
    const u = s.uniforms, F = attribute('lkSea', 'vec4'), wp = positionWorld.add(ORG), K = live(u.lkSeaK), W = live(u.lkSeaW), fft = seaFFT(u);
    const tile = W.w, px = length(fwidth(wp.xz)).toVar('lkPx'), texel = tile.div(fft.n);
    // two looks at the tile: as it is close by, and turned and four times bigger further out (so far water keeps a grain);
    // each fades as a pixel grows too big for its waves (the tile has no smaller copies)
    const a = texture(fft.texture, wp.xz.div(tile)), q = vec2(wp.x.mul(.8).sub(wp.z.mul(.6)), wp.x.mul(.6).add(wp.z.mul(.8))).div(tile.mul(4.1)), b = texture(fft.texture, q.add(.37));
    const near = float(1).sub(smoothstep(texel.mul(1.5), texel.mul(6), px)), far = float(1).sub(smoothstep(texel.mul(6), texel.mul(26), px)).mul(.6);
    const sl = a.gb.mul(near).add(vec2(b.g.mul(.8).add(b.b.mul(.6)), b.g.mul(-.6).add(b.b.mul(.8))).mul(far)).toVar('lkSl');
    const crowd = a.a.mul(near).add(b.a.mul(far).mul(.25));   // (the bigger copy's crests are four times less sharp)
    const depth = F.y, body = float(1).sub(exp(max(depth, 0).negate().div(K.x))), film = float(1).sub(smoothstep(-.05, .15, depth)), edge = smoothstep(0, .03, F.w);
    // whitecaps: on the swell's steep crests and where the fine waves crowd, in a fresh wind
    const cap = smoothstep(.62, .95, max(F.z, 0).mul(.85).add(crowd.mul(K.z).mul(.5))).mul(smoothstep(5, 11, W.z)).mul(float(1).sub(smoothstep(.4, 1.6, px)));
    const f0 = clamp(max(F.x, cap), 0, 1), foam = smoothstep(.36, .62, f0.mul(texture(u.lkLace.value, wp.xz.div(3)).a).mul(1.1).add(f0.mul(.08))).toVar('lkFoam');
    afterColor(m, o, () => mix(mix(live(u.lkShallow), live(u.lkDeep), body), live(u.lkFoamC), foam));
    m.roughnessNode = mix(float(.035), float(.75), foam);
    const nrm = normalize(normalViewGeometry.add(cameraViewMatrix.mul(vec4(sl.x.negate(), 0, sl.y.negate(), 0)).xyz.mul(foam.oneMinus()))).toVar('lkNrm');
    m.normalNode = nrm;
    m.emissiveNode = materialEmissive.add(live(u.lkShallow).mul(.18).mul(max(F.z, 0)).mul(foam.oneMinus()).mul(film.oneMinus()));   // (light through the thin crests)
    const cs = clamp(dot(positionViewDirection, nrm), 0, 1), fr = pow(cs.oneMinus(), 5).mul(.98).add(.02), slant = TSL.inverseSqrt(max(.05, float(1).sub(float(1).sub(cs.mul(cs)).mul(.5625))));
    if (!T || (T.name !== 'high' && T.name !== 'ultra')) {
      m.opacityNode = max(float(1).sub(fr.oneMinus().mul(exp(max(depth, 0).negate().mul(slant).div(K.x))).mul(mix(.88, .72, film))), foam).mul(edge);
      return;
    }
    // high and ultra: what lies under the water, from the picture drawn so far and its depths (copied as the water is
    // drawn): bent by the waves, dimmed and tinted by how far the light goes through the water (red goes first), with
    // light playing on it where the waves above focus the sun (caustics). The water is then drawn whole, over it
    const pv = TSL.positionView, dist = length(pv), wz = pv.z, see = seeBehind();
    const bend = nrm.xy.sub(normalViewGeometry.xy).mul(.05).div(max(1, dist.mul(.08))), qr = screenUV.add(bend);
    // (one copy of the depths, read where the bent ray goes; the scene pass's depth is 32-bit float with reversed depth, else 24-bit)
    const zR = Fn(builder => TSL.perspectiveDepthToViewZ(TSL.viewportDepthTexture(qr, null, builder.renderer.reversedDepthBuffer ? see.depthF : see.depth).x, TSL.cameraNear, TSL.cameraFar))();
    const bent = zR.lessThan(wz.sub(.02));   // (bent onto something nearer than the water: not bent, and as deep as the bed there says)
    const qb = select(bent, qr, screenUV), wide = select(bent, max(wz.sub(zR), 0).mul(dist).div(max(wz.negate(), 1e-3)), max(depth, 0).mul(slant));
    const ray = wide.toVar('lkRay'), Pb = positionWorld.add(normalize(positionWorld.sub(cameraPosition)).mul(ray));
    const below = max(positionWorld.y.sub(Pb.y), 0), lap = texture(fft.texture, Pb.xz.add(ORG.xz).div(tile)).a;
    const focus = float(1).div(clamp(float(1).sub(below.mul(.25).mul(lap)), .3, 2));
    const caustic = mix(float(1), focus, exp(below.div(-5)).mul(smoothstep(0, .3, below)));
    const Tr = exp(vec3(1.7, 1, .75).div(K.x).mul(ray.add(below)).negate());
    m.backdropNode = TSL.viewportTexture(qb, null, see.colour).rgb.mul(caustic).mul(Tr).div(max(Tr.g, 1e-3));
    m.backdropAlphaNode = Tr.g.mul(foam.oneMinus());
    m.opacityNode = edge;
  },
  // looks.js leaves(): sway (more towards the top, leaning downwind), light through towards the sun,
  // outlines that hold up far away, and both sides lit alike
  leaves(m, s, o) {
    const u = s.uniforms, t = live(u.lkTime), sw = live(u.lkSway), dir = live(u.lkWindDir);
    const wp = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.add(ORG), hh = max(positionGeometry.y.sub(sw.y), 0), ph = wp.x.mul(.19).add(wp.z.mul(.23));
    const k = live(u.lkWind).mul(hh).mul(sw.x), kWas = lastFrame(u.lkWind).mul(hh).mul(sw.x), dWas = lastFrame(u.lkWindDir);
    const sway = (t, k, dir) => {
      const swing = vec3(sin(t.mul(1.7).add(ph)).add(sin(t.mul(3.1).add(ph.mul(2.3))).mul(.3)), 0, cos(t.mul(1.3).add(ph.mul(1.4)))).mul(k);
      const lean = dir.mul(k).mul(sin(t.mul(.9).add(ph.mul(.5))).mul(.6).add(1.2));
      return modelWorldMatrixInverse.mul(vec4(swing.add(vec3(lean.x, 0, lean.y)), 0)).xyz;
    };
    // brushed aside by what walks through (looks.js PART_GLSL; only when given a Marks grass field before first drawn)
    const push = partPush(u), pushAt = push ? (sw, wp) => sw.add(modelWorldMatrixInverse.mul(vec4(push(wp, positionGeometry.y), 0)).xyz) : sw => sw;
    // the leaves where they swayed to last frame as well, for the motion three works out (SGSR 2,
    // motion blur): without it every leaf seemed to move by its whole sway each frame, and smeared
    m.positionNode = Fn(builder => {
      const gr = leafGrow(u, builder);
      if (builder.needsPreviousData()) positionPrevious.assign(positionPrevious.add(sway(lastFrame(u.lkTime), kWas, dWas)).add(gr ?? vec3(0)));
      return positionLocal.add(pushAt(sway(t, k, dir), wp)).add(gr ?? vec3(0));
    })();
    seeThroughLeaf(m, o, u);
  },
  // looks.js fronds(): long leaves from one point (palms, banana, fern, reeds, ivy, moss, weeds): each a springy
  // rod turning about its root (looks.js frondSway: its own pitch, gusts rolling downwind, bent by the drag across
  // it, bobbing), read from the mesh's lkFrond (where the leaf starts, how far along) and lkFrondId (which leaf, how
  // long); light through, outlines that hold up, both sides lit alike
  fronds(m, s, o) {
    const u = s.uniforms, F = attribute('lkFrond', 'vec4'), FI = attribute('lkFrondId', 'vec2'), a = F.w, push = partPush(u);
    // (positionLocal is already where its copy puts it on an InstancedMesh, as weeds and gs.props' plants are: the leaf's root
    // is put there too, by the copy's matrix, as the WebGL shader does under USE_INSTANCING; the same GPU buffer as three's own)
    // (that takes four inputs more than three's own: a chip that allows too few for them all, gpu.js, refuses the pipeline and the
    // leaves are not drawn. There the root is put where the copy moves the point (the copy's turn and size left out: each leaf
    // sways about a root a little off, and every leaf is drawn)
    const rootOf = builder => {
      const o = builder.object, im = o?.isInstancedMesh ? o.instanceMatrix : null; if (!im) return vec4(F.xyz, 1);
      const most = builder.renderer?.backend?.device?.limits?.maxVertexAttributes || 16;
      const need = Object.keys(o.geometry?.attributes || {}).length + 4 + (builder.needsPreviousData() ? 4 : 0) + (o.instanceColor ? 1 : 0) + 4;
      if (need > most) return vec4(positionLocal.sub(positionGeometry).add(F.xyz), 1);
      return TSL.mat4(...[0, 4, 8, 12].map(k => instancedBufferAttribute(new InterleavedBufferAttribute(im, 4, k)))).mul(vec4(F.xyz, 1));
    };
    // (where the leaf was last frame as well, for the motion three works out: see leaves)
    m.positionNode = Fn(builder => {
      // Materials are shared across cards. The instanced root refers to a
      // particular mesh's matrices, so keep these nodes local to the build.
      const wp = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.add(ORG);
      const rw = modelWorldMatrix.mul(rootOf(builder)).xyz.add(ORG), v = wp.sub(rw);
      const off = (t, wind, dir) => {
        let w = frondSway(v, a, FI.x, FI.y, t, wind, dir, live(u.lkSway), rw.xz);
        if (push) w = w.add(push(wp, a.mul(FI.y), smoothstep(1.8, 2.6, positionGeometry.y).oneMinus()));   // (pushed by how far along its leaf, not above a passer-by's reach)
        return modelWorldMatrixInverse.mul(vec4(w, 0)).xyz;
      };
      const gr = leafGrow(u, builder) ?? vec3(0);
      if (builder.needsPreviousData()) positionPrevious.assign(positionPrevious.add(off(lastFrame(u.lkTime), lastFrame(u.lkWind), lastFrame(u.lkWindDir))).add(gr)); return positionLocal.add(off(live(u.lkTime), live(u.lkWind), live(u.lkWindDir))).add(gr);
    })();
    seeThroughLeaf(m, o, u);
  },
  // looks.js meadow(): the blades of land.meadow(): each tuft shrinks into the ground towards the edge of the
  // patch that travels with the camera, bends downwind in rolling gusts, and is lit alike on both sides
  meadow(m, s, o) {
    const u = s.uniforms, K = live(u.lkMeadow), root = attribute('lkRoot', 'vec4').xyz, t = uv().y;
    // (the grass field is read only by blades that were given one before they were first drawn: looks.js meadow().part)
    const part = u.lkPart.value ? c => texture(u.lkPart.value, c).onRenderUpdate(() => u.lkPart.value || BLANK_PART()) : null, PA = part ? live(u.lkPartAt) : null;
    const moved = (p, time, bend, dir) => {
      const far = smoothstep(K.x, K.y, distance(root.xz, cameraPosition.xz.add(ORG.xz))), q = root.add(p.sub(root).mul(far.oneMinus())), hh = q.y.sub(root.y);
      const ph = dot(root.xz, dir).mul(.35).sub(time.mul(2.2)), gust = sin(ph).mul(.3).add(sin(ph.mul(2.7).add(root.z.mul(.9))).mul(.15)).add(.55);
      let b = bend.mul(gust).mul(t).mul(hh), fl = hh.mul(t).mul(.05), at = q;
      if (part) {   // grass that parts (gs.outdoors.Marks): pushed over away from what passes, and lying flat where it was trodden
        const pd = abs(root.xz.sub(PA.xy)), pk = part(root.xz.mul(PA.z)).mul(step(max(pd.x, pd.y), PA.w));
        const ln = pk.rg.mul(2).sub(1.00392).mul(step(.5, pk.a)), dn = min(float(.92), min(float(1), length(ln)).mul(.62).add(pk.b.mul(.9)));
        at = vec3(q.x.add(ln.x.mul(1.1).mul(hh)).add(q.x.sub(root.x).mul(pk.b).mul(1.5)), q.y.sub(hh.mul(dn)), q.z.add(ln.y.mul(1.1).mul(hh)).add(q.z.sub(root.z).mul(pk.b).mul(1.5)));
        b = b.mul(dn.oneMinus()); fl = fl.mul(dn.oneMinus());
      }
      return at.add(vec3(dir.x.mul(b).add(sin(time.mul(3.1).add(p.x.mul(9))).mul(fl)), b.mul(-.35), dir.y.mul(b).add(cos(time.mul(2.6).add(p.z.mul(9))).mul(fl))));
    };
    // (where the blades were last frame as well, for the motion three works out: see leaves)
    m.positionNode = Fn(builder => { if (builder.needsPreviousData()) positionPrevious.assign(moved(positionPrevious, lastFrame(u.lkTime), lastFrame(u.lkBend), lastFrame(u.lkBendDir))); return moved(positionLocal, live(u.lkTime), live(u.lkBend), live(u.lkBendDir)); })();
    // (grass lying flat shows its pale side: a trodden lane reads from above)
    if (part) { const pd = abs(root.xz.sub(PA.xy)), flat = part(root.xz.mul(PA.z)).b.mul(step(max(pd.x, pd.y), PA.w)); afterColor(m, o, c => c.mul(TSL.varying(vec3(1).add(vec3(.34, .3, .12).mul(flat))))); }
    m.normalNode = normalViewGeometry; m.userData.gsBothSides = true;   // (gpuWet: rain and snow lie on a blade's two sides alike, as on WebGL)
  },
};
// hd3d.js AIR_WET: wet, darker, shinier surfaces in the rain (lit standard materials with the air). gsWet is the
// game's own, everywhere; gsWx is the weather's (gs.sky.Weather with a level), only on what the sky can see by the
// cover picture: wet, puddles on flat ground, snow. dry: nothing settles on this one (water, people and animals).
// The puddle and snow amounts come from the surface's own normal, not the bumps on it, so they can flatten the bumps.
// world: is there such a weather on the view now (air.world)? Without one the material gets the game's own wet
// only, which reads no picture at all: nodes have no branch to skip the weather's three reads a pixel with.
let NO_PART = null;
// (stand-ins are filtered as the pictures they stand in for: a nearest-filtered one is read without a sampler, and a shader
// written while it was there reads the real picture that way too: ground-paint-gpu.js BLANK)
const BLANK_PART = () => NO_PART ||= Object.assign(new DataTexture(new Uint8Array([128, 128, 0, 255]), 1, 1), { minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false, needsUpdate: true });   // (grass that stands as it grew: a Marks that was taken away)
let BLANK_COVER = null;
const blankCover = () => BLANK_COVER ||= Object.assign(new DataTexture(new Uint16Array([58320]), 1, 1, RedFormat, HalfFloatType), { minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false, needsUpdate: true });   // (one spot at -1000 m: all open)
// the world's own variation (AIR_WET's air.macro): tone and roughness drift over a few metres, on what stays put
function macroVary(m, o, AIR, noise) {
  const wp = positionWorld.add(ORG), q = vec2(wp.x.add(wp.y.mul(.6)), wp.z.sub(wp.y.mul(.4)));
  const k = texture(noise, q.mul(.09)).r.mul(.6).add(texture(noise, q.mul(.023)).a.mul(.4)).sub(.5).mul(frameWide(AIR.gsRain).z).mul(frameWide(AIR.gsAirOn));
  m.roughnessNode = clamp((m.roughnessNode ? float(m.roughnessNode) : materialRoughness).add(k.mul(.25)), .02, 1);
  afterColor(m, o, c => c.mul(k.mul(.45).add(1)));
}
// wet colour (AIR_WET's sums): what drinks water (rough, not metal) goes much darker and richer, metal and glass only a little darker
function wetTint(c, w, por) {
  const l = dot(c, vec3(.299, .587, .114));
  return max(mix(vec3(l), c, w.mul(por).mul(.3).add(1)), vec3(0)).mul(float(1).sub(w.mul(mix(float(.1), float(.45), por))));
}
const porosity = (m, r0) => smoothstep(.25, .85, r0).mul(float(1).sub(m.metalnessNode ? float(m.metalnessNode) : TSL.materialMetalness));
export function gpuWet(m, o, AIR, dry = false, noise = AIR.gsNoise.value, world = true) {
  if (!dry && noise) macroVary(m, o, AIR, noise);
  if (!world) {
    const w = frameWide(AIR.gsWet).mul(frameWide(AIR.gsAirOn)).mul(smoothstep(.15, .85, normalWorld.y).mul(.7).add(.3)), r0 = m.roughnessNode ? float(m.roughnessNode) : materialRoughness, por = porosity(m, r0);
    m.roughnessNode = mix(r0, .12, w.mul(.8));
    afterColor(m, o, c => wetTint(c, w, por));
    return;
  }
  const facing = m.userData.gsBothSides ? n => n : TSL.negateOnBackSide || TSL.directionToFaceDirection;   // (the side of a two-sided thing that is looked at; grass blades are lit alike on both, so snow lies on both)
  const on = frameWide(AIR.gsAirOn), flat = facing(normalViewGeometry), { wx, wp, gg, open } = openSky(AIR, facing);
  const w = max(frameWide(AIR.gsWet), wx.x.mul(open)).mul(on).mul(smoothstep(.15, .85, normalWorld.y).mul(.7).add(.3)), r0 = m.roughnessNode ? float(m.roughnessNode) : materialRoughness;
  const por = porosity(m, r0);
  const coat = m.isMeshPhysicalNodeMaterial && m.clearcoat > 0 ? min(TSL.materialClearcoat.mul(2), 1).mul(smoothstep(.35, .7, TSL.materialClearcoatRoughness).oneMinus()) : null;
  const rw = runningWater(AIR, gg, wp, open.mul(on), r0, coat), runN = cameraViewMatrix.mul(vec4(rw.ga.mul(rw.out.x).add(rw.gd.mul(rw.out.y)), 0)).xyz;
  const base = m.normalNode ? vec3(m.normalNode) : TSL.materialNormal, wetN = base.add(runN).normalize();
  let rough = mix(mix(r0, .12, w.mul(.8)), .03, rw.out.z);
  if (dry) { m.roughnessNode = rough; afterColor(m, o, c => wetTint(c, w, por).mul(rw.out.w.oneMinus())); m.normalNode = wetN; return; }
  // the puddles (AIR_WET's sums, Saltline's way): one water level against how low the ground lies, a shore that wanders at 40, 15 and
  // 5 cm, standing water, a soaked band, a damp halo; water left in the joints and cracks of painted ground (gv: ground-paint-gpu.js)
  // (only a node: a material cloned after its ground was painted carries a JSON copy of it in userData, three's Material.copy,
  // and that wrote '[object Object]' into the shader: a second City on one view, its road a clone of the painted asphalt)
  const gv = m.userData.gsGroove?.isNode ? float(m.userData.gsGroove) : null, gvUp = gv ? max(gv, 0) : null;
  const n1 = texture(noise, wp.xz.mul(.05)), n2 = texture(noise, wp.xz.mul(.021)).r.mul(.4), pl = mix(float(.86), float(.55), wx.z), fl = smoothstep(.97, .995, gg.y).mul(open).mul(on);
  const tm = TSL.mod(wp.xz, 512), dc = distance(cameraPosition, positionWorld), f2 = smoothstep(18, 45, dc).oneMinus(), f3 = smoothstep(6, 16, dc).oneMinus();
  const sn1 = VN(tm.mul(2.5).add(3)).toVar(), shore = sn1.mul(.5).add(mix(float(.5), VN(tm.mul(6.7).add(17)), f2).mul(.3)).add(mix(float(.5), VN(tm.mul(20).add(9)), f3).mul(.2));
  let dep = n1.b.mul(.6).add(n2).sub(pl).add(shore.sub(.5).mul(.045)); if (gv) dep = dep.add(gvUp.mul(.022)).add(min(gv, 0).mul(.012));
  dep = dep.toVar();
  const ons = fl.mul(step(1e-6, wx.z)), p = smoothstep(0, .03, dep).mul(ons), deep = smoothstep(0, .14, dep);
  const soak = smoothstep(sn1.mul(sn1).mul(.03).add(.01).negate(), 0, dep).mul(ons), halo = smoothstep(-.085, -.004, dep).mul(ons).mul(shore.mul(.25).add(.75));
  const film = gv ? clamp(gvUp.mul(max(wx.x.mul(open).mul(on), soak)), 0, 1).mul(fl) : float(0);
  const sn = n1.g.mul(.6).add(n2), lim = mix(float(.97), float(.55), wx.y);
  const s = smoothstep(lim, lim.add(.14), gg.y.add(sn.sub(.5).mul(.22))).mul(smoothstep(0, .3, wx.y.mul(1.2).sub(sn.mul(.6)))).mul(open).mul(on).mul(step(1e-6, wx.y));
  rough = mix(rough, rough.mul(.68), halo); rough = mix(rough, .2, soak.mul(.85)); rough = mix(rough, .1, film.mul(.8));
  rough = mix(mix(rough, .03, p), .85, s);
  m.roughnessNode = rough;
  m.metalnessNode = (m.metalnessNode ? float(m.metalnessNode) : TSL.materialMetalness).mul(s.oneMinus());
  const damp = float(1).sub(halo.mul(.14)).mul(float(1).sub(soak.mul(.32))).mul(float(1).sub(film.mul(.3)));
  afterColor(m, o, c => { const d = wetTint(c, w, por).mul(rw.out.w.oneMinus()).mul(damp); return mix(mix(d, d.mul(mix(float(.85), float(.42), deep)).add(vec3(.004, .006, .0065).mul(deep)), p), vec3(.86, .9, .96), s); });
  const rr = puddleRings(AIR, wp, p);
  m.normalNode = mix(wetN, flat, max(max(p.mul(.92), soak.mul(.45)), s.mul(.6))).normalize().add(cameraViewMatrix.mul(vec4(rr.x, 0, rr.y, 0)).xyz.mul(p.mul(.4).mul(smoothstep(0, .03, dep)))).normalize();
  m.userData.gsPuddle = { p, soak, film };
  // the puddle mirror (v.mirror(), mirror.js): what stands round the water, laid on where it is (AIR_WET's sums)
  if (m.userData.gsMirror) {
    const nW = normalize(vec4(m.normalNode, 0).mul(cameraViewMatrix).xyz), mw = max(p, max(soak.mul(.6), film.mul(.7))).mul(s.oneMinus());
    m.emissiveNode = (m.emissiveNode ? vec3(m.emissiveNode) : materialEmissive).add(mirrorLight(mw, nW, rough));
  }
}
// value noise (AIR_WET's gsVN)
const VN = Fn(([p]) => {
  const i = floor(p).toVar(), f = fract(p).toVar(), u = f.mul(f).mul(f.mul(-2).add(3)).toVar();
  return mix(mix(hash2(i), hash2(i.add(vec2(1, 0))), u.x), mix(hash2(i.add(vec2(0, 1))), hash2(i.add(vec2(1, 1))), u.x), u.y);
}).setLayout({ name: 'gsWetVN', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });
// Rain that runs (hd3d.js AIR_WET has the same sums): rivulets down walls and windows with drops sliding down them, beads on what is
// smooth, more the longer it rains (r0: the material's own roughness; coat: a clear coat's say, or null). out: the tilt of the surface
// along it (x level across, y up it), how glassy the water makes it, how much darker; ga, gd: those two ways, in the world. Worked out
// only while it rains or is wet.
function runningWater(AIR, gg, wp, open, r0, coat) {
  const rain = frameWide(AIR.gsRain), wx = frameWide(AIR.gsWx);
  const ga = select(abs(gg.y).greaterThan(.98), vec3(1, 0, 0), normalize(vec3(gg.z, 0, gg.x.negate()))), gd = TSL.cross(gg, ga);
  const out = Fn(() => {
    const r = vec4(0).toVar();
    If(rain.x.add(wx.x).greaterThan(0), () => {
      const gu = vec2(dot(wp, ga), dot(wp, gd)), steep = smoothstep(.45, .8, abs(gg.y)).oneMinus(), now = max(rain.x, wx.x.mul(.6)).mul(open);
      let slick = smoothstep(.12, .45, r0).oneMinus(); if (coat) slick = max(slick, coat);
      const q = gu.x.mul(mix(float(9), float(24), slick)), h = hash2(vec2(floor(q), 7));
      const x = fract(q).sub(.5).add(h.sub(.5).mul(.35)).sub(sin(gu.y.mul(4.1).add(h.mul(31))).mul(.11).add(sin(gu.y.mul(10.3).add(h.mul(17))).mul(.05)).mul(slick.add(1)));
      const wd = fract(h.mul(13)).mul(.06).add(.07).mul(slick.mul(-1.2).add(2.2)), ln = smoothstep(wd, wd.mul(.35), abs(x)).mul(step(h, wx.x.mul(.55).add(rain.x.mul(.2)).add(.25)));
      const hd = fract(gu.y.mul(h.mul(.6).add(.5)).add(rain.y.mul(h.mul(.45).add(.3))).add(h.mul(9))), drip = smoothstep(0, .05, hd).mul(smoothstep(.3, .05, hd));
      const run = ln.mul(steep).mul(now).mul(drip.mul(.5).add(.5));
      let tilt = vec2(clamp(x.div(wd), -1, 1).mul(run).mul(-.5), 0), bead = float(0);
      for (let k = 0; k < 2; k++) {   // beads in two layers of cells
        const b = k === 0 ? gu.mul(42) : vec2(gu.x.mul(.8).sub(gu.y.mul(.6)), gu.x.mul(.6).add(gu.y.mul(.8))).add(3.7).mul(27), f = fract(b).sub(.5), c = floor(b).add(41.3 * k);
        const hb = hash2(c), hb2 = hash2(c.add(17.31)), rb = pow(hash2(c.add(3.1)), 3).mul(.28).add(.1);
        const d = f.sub(vec2(hb, hb2).sub(.5).mul(rb.mul(-2).add(1)).mul(.9)).div(rb), dd = dot(d, d), nr = smoothstep(.35, .9, length(fwidth(b))).oneMinus();
        const on = step(hb2, wx.x.mul(.6).add(.2)).mul(smoothstep(.8, 1, dd).oneMinus()).mul(slick).mul(open).mul(step(1e-3, wx.x)).mul(smoothstep(-.35, -.1, gg.y));
        tilt = tilt.add(d.mul(on).mul(nr).mul(.9)); bead = max(bead, on.mul(mix(float(.35), float(1), nr)));
      }
      r.assign(vec4(tilt, max(run, bead), run.mul(mix(float(.35), float(.15), slick))));
    });
    return r;
  })();
  return { out, ga, gd };
}
// rings spreading on the puddles (p) where drops land: two layers of drops, one a cell, a new one each beat (AIR_WET's sums)
function puddleRings(AIR, wp, p) {
  const rain = frameWide(AIR.gsRain);
  return Fn(() => {
    const rr = vec2(0).toVar();
    If(rain.x.mul(p).greaterThan(0), () => {
      for (let k = 0; k < 2; k++) {
        const q = wp.xz.mul(4.2).add(vec2(.37 * k, .71 * k)), c = floor(q).add(19.7 * k), f = fract(q).sub(.5), h = hash2(c);
        const ph = fract(rain.y.mul(h.mul(.5).add(.9)).add(h.mul(13))), dv = f.sub(vec2(h, hash2(c.add(5.3))).sub(.5).mul(.4)), dl = length(dv).add(1e-4), xr = dl.sub(ph.mul(.45)).mul(22);
        rr.addAssign(dv.div(dl).mul(sin(xr.mul(3.14159)).mul(smoothstep(0, 1.5, abs(xr)).oneMinus()).mul(ph.oneMinus().mul(ph.oneMinus())).mul(step(h, rain.x.mul(.85).add(.1)))));
      }
    });
    return rr;
  })();
}
// the weather's cover over this point (Weather's picture of the highest roof over each spot): 1 under the open sky, 0 under a roof
function openSky(AIR, facing) {
  const wx = frameWide(AIR.gsWx), at = frameWide(AIR.gsCoverAt), wp = positionWorld.add(ORG), gg = facing(normalWorldGeometry);
  const gp = wp.xz.add(gg.xz.mul(wx.w)), gd = abs(gp.sub(at.xy));
  const top = texture(AIR.gsCover.value || blankCover(), gp.mul(at.z)).onRenderUpdate(() => AIR.gsCover.value || blankCover()).r;
  const open = mix(float(1), smoothstep(-.7, -.25, wp.y.sub(top)), step(max(gd.x, gd.y), at.w).mul(step(1e-6, at.w)));
  return { wx, wp, gg, open };
}
// A person's skin and clothes, wet, muddy, dusty and snowy (gs.models.human: person.grime, Grime in human-life.js, which the mesh's
// userData.gsGrime carries: wet, mud, dust, snow), on top of what the weather does under the open sky. Rain soaks a person from the head and
// shoulders down, cloth going much darker and its fibres losing their sheen, leather a little darker and shiny, skin glistening; mud splashes
// up the legs from the feet (as high as mud says: up to mid-thigh), dust settles most low down and lightens and dulls, snow lies on what
// faces up (hat, shoulders, the tops of the arms). Measured where the point was on the person as made (standing, 1.8 m), so it stays on the
// cloth however the body moves. kind: 'cloth', 'leather', 'skin', 'far' (the plain stand-in further off, taken as cloth). air: the view's air
// settings, or null (only the person's own).
const MUD = vec3(.075, .052, .034), DUST = vec3(.42, .37, .3), SNOW = vec3(.68, .72, .78);
export function grime(m, kind, o, AIR, air) {
  const g = uniform(new Vector4()).onObjectUpdate(({ object }) => lookOf(object)?.gsGrime ?? NO_GRIME), P = positionGeometry;
  let ww = float(0), ws = float(0);
  if (air) {
    const on = frameWide(AIR.gsAirOn);
    if (air.world) { const { wx, open } = openSky(AIR, TSL.negateOnBackSide || TSL.directionToFaceDirection); ww = max(frameWide(AIR.gsWet), wx.x.mul(open)).mul(on); ws = wx.y.mul(open).mul(on); }
    else ww = frameWide(AIR.gsWet).mul(on);
  }
  const skin = kind === 'skin', leather = kind === 'leather', w = max(g.x, ww);
  // worked out only on a person who is wet, muddy, dusty or snowy (or stands in the rain or snow): on everyone else all four are nought, and
  // the noise they share had been worked out in every pixel of every person each frame. (Soaking now needs some wet: with none, the
  // noise had left the top of a dry head up to a tenth soaked, a little darker and shinier.)
  const sn = skin ? float(0) : max(g.w, ws.mul(.9));
  const all = Fn(() => { const soak = float(0).toVar(), mud = float(0).toVar(), dust = float(0).toVar(), snow = float(0).toVar();
  If(w.add(g.y).add(g.z).add(sn).greaterThan(0), () => {
    const n = mx_noise_float(P.mul(11)).toVar('gsGrimeN');
    soak.assign(smoothstep(.05, .3, w.mul(1.3).sub(float(1).sub(P.y.div(1.8)).mul(.35)).add(n.mul(.1))).mul(step(1e-6, w)));
    const top = g.y.mul(.55);
    mud.assign(smoothstep(top, top.sub(.1), P.y.add(n.mul(.05))).mul(smoothstep(0, .2, g.y)).mul(n.mul(.2).add(.85)).min(1));
    dust.assign(g.z.mul(smoothstep(1.5, .2, P.y).mul(.6).add(.4)).mul(n.mul(.3).add(.7)).mul(skin ? .5 : 1));
    if (!skin) snow.assign(smoothstep(.5, .95, normalWorld.y.add(n.mul(.35))).mul(sn.mul(1.5).min(1)));
  });
  return vec4(soak, mud, dust, snow); })().toVar('gsGrime'), soak = all.x, mud = all.y, dust = all.z, snow = all.w;
  const dark = skin ? .06 : leather ? .3 : .45, wetR = skin ? .4 : leather ? .28 : .6;   // (wet skin glistens, but rain on a face is beads and a film, not a varnish)
  let r = m.roughnessNode ? float(m.roughnessNode) : materialRoughness;
  r = mix(r, wetR, soak.mul(skin ? .55 : 1)); r = mix(r, .6, mud); r = mix(r, .95, dust); if (!skin) r = mix(r, .9, snow);
  m.roughnessNode = r;
  afterColor(m, o, c => { let k = mix(c.mul(float(1).sub(soak.mul(dark))), MUD, mud.mul(.88)); k = mix(k, DUST, dust.mul(.5)); return skin ? k : mix(k, SNOW, snow); });
  if (m.sheenNode) m.sheenNode = vec3(m.sheenNode).mul(float(1).sub(soak.mul(.8)).mul(mud.oneMinus()));
}
// The sun's light on WebGPU: cloud shadows drifting over everything (hd3d.js gsShadeAt) and the near
// shadow cascade's share (CASC_NEAR / CASC_W: the near light inside its box, fading at the edges, the far
// one elsewhere), as the light's colour node. role: a uniform per light, 0 plain, 1 near, 2 far.
const CASC = { m: uniform(new Matrix4()).setGroup(TSL.renderGroup), fade: uniform(.06).setGroup(TSL.renderGroup) };   // (the whole frame's: see frameWide)
export function setCascade(near, fade) { if (near) CASC.m.value = near.shadow.matrix; CASC.fade.value = fade; }
// Many lights (three.js's Forward+ clustered lighting): the view is cut into tiles and depth slices and
// each pixel only adds up the point and spot lights that reach it, so a scene can have dozens of lamps
// for about the cost of a few. Lights without shadows only; adding or removing one builds no shaders.
// (three r187: the clustered node passes itself as the light to the lighting model, and the AR floor's
// ShadowMaterial multiplies by its shadowNode, undefined there, so its shader fails: give it "no shadow")
if (ClusteredLightsNode.prototype.shadowNode === undefined) ClusteredLightsNode.prototype.shadowNode = null;
// (three r187: a light keeps the shadow node it made while shadows were on, and a shadow-only material (an
// AR floor, a board game's table) multiplies by it even after the quality tier has switched shadows off,
// when the node gives nothing back: the shader failed with "expected a float" and the floor went dark all
// over. With shadows off the node now answers "no shadow". look-compare's 'shadow-off' scene draws it.)
const shadowSetup = ShadowNode.prototype.setup;
ShadowNode.prototype.setup = function (builder) { return builder.renderer.shadowMap.enabled === false ? float(1) : shadowSetup.call(this, builder); };
// Shadow maps that hold depth alone. three r187's shadow node makes its map with a colour picture of the map's
// size beside the depth (RGBA, a byte a channel), which every shadow pass then draws into and nothing reads: only
// coloured shadows through see-through things would (renderer.shadowMap.transmitted, not used here). A sun's
// map is 2048 x 2048 on high, so that was 16 MB of the chip's memory for each map, and the chip writing 16 MB
// more each time one was drawn. The pass now draws depth alone (a render target with no colour pictures,
// which three draws as a depth-only pass). Point lights' cube maps keep theirs (their node has its own).
// HD.shadowColour = true (before the light's first frame) keeps three's colour pictures, to compare.
export const SHADOW_DEPTH = { on: true };
// A sun's shadow map in 16-bit depth (HD.shadow16; for a light's map made from now on). three makes every shadow
// map's depth 24 bits in a 32-bit texel: 16 MB for a 2048 map, and as much again for the copy the kit keeps of it
// (shadowOps make), each loaded and stored whole by every pass that writes it. A sun's light is a box, so its depth
// runs evenly from near to far: 65,536 steps over a follow()'s 119 m are 1.8 mm each, against a bias of 48 mm, and
// the map and its copy are 8 MB each. Lamps and spots keep 24 bits: their depth is a cone's, which crowds its
// steps up to the light and leaves the far end coarse.
export const SHADOW_16 = { on: true };
const shadowTarget = ShadowNode.prototype.setupRenderTarget;
ShadowNode.prototype.setupRenderTarget = function (shadow, builder) {
  const o = shadowTarget.call(this, shadow, builder), map = o.shadowMap;
  if (SHADOW_DEPTH.on && builder.renderer.shadowMap.transmitted !== true && !map.isCubeRenderTarget && map.textures.length === 1 && map.depthTexture) {
    map.textures.length = 0;
    // (three gives a picture of depth alone the size of its depth picture (Textures.updateRenderTarget), and a resize sets the
    // sizes of the colour pictures only (RenderTarget.setSize): a map asked for another size, a view stepping its quality, kept
    // its old size on the chip while the kit and three's shaders took it for the new. A sun's parts were then drawn with
    // rectangles outside the map and its kept copy copied from a map of another size: both refused, every frame)
    const setSize = map.setSize;
    map.setSize = function (w, h, d = 1) { const z = this.depthTexture?.image; if (z && (z.width !== w || z.height !== h)) { z.width = w; z.height = h; this.depthTexture.needsUpdate = true; } return setSize.call(this, w, h, d); };
  }
  if (SHADOW_16.on && !map.isCubeRenderTarget && map.depthTexture && shadow.camera?.isOrthographicCamera) map.depthTexture.type = UnsignedShortType;
  return o;
};
// Blend shapes in the motion picture. (three r187 moves a morphing mesh's points by its shapes but leaves
// where they were a frame ago unmoved by them, so the motion picture held each shape's whole offset every
// frame, still or not: fur.js's shells, pushed out along the normal by a shape, said they were sinking back
// into the skin; a face held in a smile said it was going back to rest. SGSR 2 and motion blur move pixels by
// that picture: fur and faces swam and smeared.)
// Where a pass writes motion, a frame ago's points now take the shapes too (three's own morph code run
// once more, before the skin's bones, which then move both as before). A shape changing between frames
// (a mouth opening) is not followed as motion: its pixels blend from one frame to the next, as unmarked
// changes do.
const positionSetup = NodeMaterial.prototype.setupPosition;
NodeMaterial.prototype.setupPosition = function (builder) {
  const { object, geometry } = builder;
  if (!geometry?.morphAttributes?.position || !object?.morphTargetInfluences || !builder.needsPreviousData()) return positionSetup.call(this, builder);
  TSL.morphReference(object);
  positionPrevious.assign(positionLocal);
  // the points and normals back as the geometry has them, for three's own pass (setupPosition)
  positionLocal.assign(positionGeometry);
  if (geometry.morphAttributes.normal && geometry.hasAttribute('normal')) TSL.normalLocal.assign(TSL.normalGeometry);
  return positionSetup.call(this, builder);
};
// Screen passes that rewrite their shaders for nothing. (three r187: a pass node (rtt(), SSR, GTAO, blur, bloom...)
// hands its inner material a brand new context node each time the material it sits in is built, and a new node
// is a new cache key, so the inner pass writes its shader again (the same WGSL; the chip's pipeline is kept). A
// pass is drawn once a frame, inside out, so one rebuild at the top of the effects chain ran down it a layer a
// frame: Long Shadow on a Mac rewrote 70-odd pass shaders over the next eight frames, a 200-550 ms freeze each
// time ("25 shaders built" in the frame lab).) A context node with the same node and the same values as the one
// the material has is the same context: the material keeps the one it has, its cache key stays, and three only
// bumps the version it saw. scripts/shader-hold.cjs --webgpu counts shader text written in play.
const CTX = Symbol('contextNode');
const sameContext = (a, b) => {
  if (a === b) return true;
  if (!a?.isContextNode || !b?.isContextNode || a.node !== b.node) return false;
  const x = a.value, y = b.value, kx = Object.keys(x);
  if (kx.length !== Object.keys(y).length) return false;
  for (const k of kx) if (!(k in y) || x[k] !== y[k]) return false;
  return true;
};
if (!Object.getOwnPropertyDescriptor(NodeMaterial.prototype, 'contextNode')) Object.defineProperty(NodeMaterial.prototype, 'contextNode', {
  configurable: true,
  get() { return this[CTX] ?? null; },
  set(n) { if (!sameContext(this[CTX], n)) this[CTX] = n; },
});
// (and three's ambient occlusion pass makes its shader's graph anew each time it is set up, a new key again: the graph is kept
// while the samples and the kind of camera it was made for are the same, so it too is written once a chain)
const gtaoSetup = GTAONode.prototype.setup;
GTAONode.prototype.setup = function (builder) {
  const m = this._material, made = this.samples.value + ':' + !!this._camera?.isPerspectiveCamera, keep = this._gsMade === made ? m.fragmentNode : null;
  const out = gtaoSetup.call(this, builder);
  if (keep) m.fragmentNode = keep;
  this._gsMade = made;
  return out;
};
// area lights' LTC tables (hd3d.js panel), once they've loaded
export function areaLTC(lib) { RectAreaLightNode.setLTC(lib.init()); }
// Soft shadows that harden where things touch (hd3d.js sun().softShadows): PCSS (Fernando, NVIDIA 2005)
// as three's own shadow.filterNode hook. A few taps find how far above the ground the blockers are,
// then the filter spreads by that gap times the sun's width: sharp at a foot, soft at a rooftop's edge.
// Sun (orthographic) shadows: depth there is linear, so the gap in metres is the depth gap x range.
// With the upscaler's history under it (SGSR 2 / GSSR: hd3d.js sets pcssFrame each frame), the taps' pattern turns
// by the golden ratio every frame and the history averages the turns, so fewer taps a frame give the same soft edge
// (the same trade spread.js and the ray tracer make): 5 + 7 instead of 8 + 12. With no history, the full count and
// a still pattern (a turning one would crawl). The counts are uniform loop bounds. Keep just one copy of the
// blocker search and one of the filter in each lit material, without rebuilding when the counts change.
const PCSS_FIND = 8, PCSS_TAPS = 12, GOLDEN = 2.39996323;
/** Taps (find, filter) a frame and the pattern's turn (0..1): hd3d.js pcssFrame() sets them. */
export const PCSS = { n: uniform(new Vector2(PCSS_FIND, PCSS_TAPS)), turn: uniform(0), busy: uniform(0), few: [5, 7], on: true };
/** Called once a frame: history (the upscaler keeps one this frame), frame (a counter). */
export function pcssFrame(history, frame) {
  const few = history && PCSS.on;
  PCSS.n.value.set(few ? Math.min(PCSS_FIND, Math.max(1, PCSS.few[0] | 0)) : PCSS_FIND,
    few ? Math.min(PCSS_TAPS, Math.max(1, PCSS.few[1] | 0)) : PCSS_TAPS);
  PCSS.turn.value = few ? frame * .6180339887 % 1 : 0;
  PCSS.busy.value = few && BUSY.on && BUSY.drawn ? 1 : 0;   // (fewer still where the picture is busy: sunmask-gpu.js BUSY)
}
// Visual masking (sunmask-gpu.js BUSY): how busy each block of 8 x 8 pixels of the last frame is, as the share of
// the contact shadow's steps it needs there.
export function busyMeter(r) {
  const src = texture(new Texture()), U = { exp: uniform(1), c0: uniform(BUSY.c0), least: uniform(BUSY.least) }, mat = new NodeMaterial(), rt = BUSY.rt;
  mat.fragmentNode = Fn(() => {
    // 16 pixels of the block (every other one each way), their brightness as the screen shows it; its spread
    const o = ivec2(floor(screenCoordinate.xy).mul(8)), top = ivec2(textureSize(src).sub(1)), a = float(0).toVar(), b = float(0).toVar();
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const l = max(dot(src.load(min(o.add(ivec2(x * 2, y * 2)), top)).rgb, vec3(.2126, .7152, .0722)).mul(U.exp), 0), g = pow(l.div(l.add(1)), 1 / 2.2);
      a.addAssign(g); b.addAssign(g.mul(g));
    }
    const c = sqrt(max(b.div(16).sub(a.div(16).mul(a.div(16))), 0));
    return vec4(clamp(pow(U.c0.div(max(c, 1e-4)), 1.4), U.least, 1), 0, 0, 1);
  })();
  const quad = new QuadMesh(mat);
  return {
    rt,
    draw(tex, exposure = 1) {
      const w = Math.max(1, Math.ceil((tex.image?.width || 8) / 8)), h = Math.max(1, Math.ceil((tex.image?.height || 8) / 8));
      if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
      src.value = tex; U.exp.value = exposure; U.c0.value = BUSY.c0; U.least.value = BUSY.least;
      const was = r.getRenderTarget(); r.setRenderTarget(rt); quad.render(r); r.setRenderTarget(was);
      BUSY.drawn = true; BUSY.k.value = BUSY.on ? 1 : 0;
    },
    off() { BUSY.drawn = false; BUSY.k.value = 0; },
    dispose() { this.off(); mat.dispose(); },
  };
}
function disc(n, limit, phi, sample) {
  // Compare the same light and camera against the original unrolled filter (detail-test sunref).
  if (import.meta.env?.DEV && PCSS.reference) {
    for (let i = 0; i < limit; i++) If(n.greaterThan(i), () => {
      const r = float(i + .5).div(n).sqrt(), a = phi.add(i * GOLDEN);
      sample(vec2(cos(a), sin(a)).mul(r));
    });
    return;
  }
  Loop({ start: int(0), end: int(n), type: 'int' }, ({ i }) => {
    const r = float(i).add(.5).div(n).sqrt(), a = phi.add(float(i).mul(GOLDEN)).toConst();
    sample(vec2(cos(a), sin(a)).mul(r));
  });
}
export function pcss(light) {
  const sh = light.shadow, cam = sh.camera;
  // texels of spread per unit of depth gap: depth range (m) x tan(sun width) / texel size (m)
  const K = uniform(1).onRenderUpdate(() => { const tx = (cam.right - cam.left) / sh.mapSize.x; return (cam.far - cam.near) * Math.tan((light.gsSoft || 2) * Math.PI / 180) / Math.max(1e-4, tx); });
  const TEXEL = uniform(new Vector2()).onRenderUpdate(() => TEXEL.value.set(1 / sh.mapSize.x, 1 / sh.mapSize.y));
  const MAXR = uniform(1).onRenderUpdate(() => Math.min(24, sh.mapSize.x / 64));   // widest spread (texels): ~16 at 1024
  return Fn(({ depthTexture, shadowCoord, depthLayer }, builder) => {
    const rev = builder.renderer.reversedDepthBuffer;
    const at = u => { let t = texture(depthTexture, u); if (depthTexture.isArrayTexture) t = t.depth(depthLayer); return t; };
    // (the raw depth by texel: the map's sampler is a comparing one, which can't read depths)
    const raw = u => { let t = texture(depthTexture).load(ivec2(u.div(TEXEL))); if (depthTexture.isArrayTexture) t = t.depth(depthLayer); return t.x; };
    const texel = TEXEL, z = shadowCoord.z, phi = fract(interleavedGradientNoise(screenCoordinate.xy).add(PCSS.turn)).mul(6.2831853).toVar();
    // (the numbers of taps as set: they were once fewer where the picture is busy, sunmask-gpu.js BUSY, but that map was one
    // more picture for every lit shader to read, and with it a material with five maps of its own read 17 where WebGPU allows 16
    // and was left out of the picture: detail-test.cjs --page pictures --webgpu. The contact shadows still read it, in their own pass)
    const NF = PCSS.n.x.toVar(), NT = PCSS.n.y.toVar();
    // 1: blockers in reach of the widest spread, their average depth
    const sum = float(0).toVar(), n = float(0).toVar();
    disc(NF, PCSS_FIND, phi, offset => {
      const d = raw(clamp(shadowCoord.xy.add(offset.mul(MAXR).mul(texel)), 0, .9999)).toConst();
      const b = rev ? step(z, d) : step(d, z);   // (closer to the sun than this point)
      sum.addAssign(d.mul(b)); n.addAssign(b);
    });
    const lit = float(1).toVar();
    If(n.greaterThan(0), () => {
      const gap = abs(z.sub(sum.div(n))), r = clamp(gap.mul(K), 1, MAXR).mul(texel).toConst();
      // 2: the filter, as wide as the gap says
      const acc = float(0).toVar();
      disc(NT, PCSS_TAPS, phi.add(1.7), offset => {
        acc.addAssign(at(shadowCoord.xy.add(offset.mul(r))).compare(z));
      });
      lit.assign(acc.div(NT));
    });
    return lit;
  });
}
// three's clustered lighting keeps one lights node for a scene and fits its grid of cells to the picture of each
// render of that scene that is not inside another one. A shadow map the kit draws itself (shadowOps draw, before
// the frame: three draws its own from inside it) is such a render, so the scene's grid was fitted to the shadow
// map and back again every frame. A map with more cells than the picture had room for (the sun's 2048 map, on
// any phone) made the grid's lists of lamps anew, which gives the scene's lights a new key: every lit shader's
// text written until then was thrown away and written again in the next frames, the ones the background builds
// were for. So a shadow map the kit draws has a lights node of its own (its materials use no lights: nothing is
// made for it), and the scene's grid only ever meets the game's own picture.
// (and a light that a material treats as no other, HDView.faceLight's fill, is lit the usual way: a clustered lamp reaches the lighting
// model as the cluster's node, not as itself). The lights node is the kit's own (lamps-gpu.js KitLampsNode): three's clustered lights
// with the lamps' shadows from one atlas, light shapes, and tube and sign lights.
const NO_WRINKLE = new Vector4(0, 0, 0, 0);   // (a face at rest, or a mesh with no live face)
class KitLighting extends ClusteredLighting {
  constructor(...a) { super(...a); this.gsShadowOf = null; this.gsShadowNodes = new WeakMap(); }
  createNode(lights = []) { return new KitLampsNode(this.maxLights, this.tileSize, this.zSlices, this.maxLightsPerCluster).setLights(lights); }
  getNode(scene) {
    if (scene !== this.gsShadowOf) { const n = super.getNode(scene); n.gsScene = scene; return n; }   // (its view's decals: decals-gpu.js)
    let n = this.gsShadowNodes.get(scene);
    if (!n) { n = this.createNode(); this.gsShadowNodes.set(scene, n); this._track?.(n); }
    return n;
  }
  /** go(), with every render of scene inside it taken for a shadow map's. */
  shadowDraw(scene, go) { const was = this.gsShadowOf; this.gsShadowOf = scene; try { return go(); } finally { this.gsShadowOf = was; } }
}
// decals in the lamps' grid (decals-gpu.js): the atlas's squares, for hd3d.js HDView.decal
export { takeCell as decalCell, giveCell as decalFree, refreshCell as decalRefresh, cellRect as decalRect, cellsInfo as decalCells } from './decals-gpu.js';
export function manyLights(r) { r.lighting = new KitLighting(256, 32, 24, 32); r.gsClustered = true; }
// three's walk of the scene for each render (the picture, each shadow map), made over the scene's list (scene-list.js)
let ListPipeline = null;
export function listWalk(r) { ListPipeline ||= listPipeline({ StandardDrawingPipeline }); r.drawingPipeline = new ListPipeline(); stillRenderer(r); }   // (and still scenery's render bundles: still.js)
/* ---------- sharper textures under SGSR 2 ---------- */
// A scene drawn smaller than the screen reads its textures for the small picture: a mip level too soft
// for the screen SGSR 2 builds it up to. The usual answer (FSR 2 and DLSS ask for it too) is a mip bias
// of log2(drawn width / screen width): textures are read at the level the full-size picture would read,
// and the jitter and the history settle the finer detail. WebGPU samplers have no bias and no shader is
// patched for it: three asks the renderer's context about every texture a material reads at the mesh's
// own uv (TextureNode setup, getTextureGradient), and there the texture's node is given MIP_B as its
// bias (three's own texture().bias(), textureSampleBias in the shader), which costs nothing to sample.
// It reaches colour, normal, roughness, metalness, glow and alpha maps (surface() and the gs.models
// recipes); the kit's materials that read their main textures somewhere else already pass their own
// gradients and scale them by MIP_K, which is the same bias (parallax, recipes laid on by position or
// scattered). The faint detail layers the land and rock looks read by world position are left as they
// are. It is on the renderer's context from the start, so a material keeps one shader wherever it is
// drawn (play, a card picture, a probe), and the bias is 0 whenever SGSR 2 is not upscaling (hd3d.js
// drawGPU sets it per picture).
// Measured on scripts/upscale-compare.cjs's textured scene: 8 to 9% closer to the true picture at 1.5x
// and 10 to 11% at 1.8x, with a little more flicker when nothing moves; half a mip level sharper again
// was closer still with more shimmer, so it stops at the usual value.
// Two things to know. The hook is three's place for handing a texture its uv gradients, and scaling
// those instead was tried first: it was closer still (11 to 13% at 1.5x), because under anisotropic
// filtering it also narrows the footprint, but every texture read then carries explicit gradients, a
// slower kind of read (15 to 20% of a frame in the software renderer on a fully textured scene; Arm's
// advice for Mali phones is to avoid it; not measured on a phone), so the plain bias it is. And three
// has no hook for a bias, so it is handed over for one read: three asks, then reads the node's biasNode
// into this one shader's properties, and that read puts the node back as it was. Nothing stays on the
// node (three shares one node per map name between all materials, and a copy of a node copies its bias),
// and a texture three reads without a sampler is left alone. If a three.js update changes that order no
// bias is read and textures are as drawn, and the comparison's textured runs fail (sharper must stay
// clearly closer), which is the tripwire for it.
// (in three's per-render group: a plain material that hasn't changed only has its shared uniforms sent again)
const MIP_K = uniform(1).setGroup(TSL.renderGroup), MIP_B = uniform(0).setGroup(TSL.renderGroup);
/** The mip bias for what is drawn next, as a scale: drawn width / screen width under SGSR 2, else 1. */
export const mipScale = k => { MIP_K.value = k; MIP_B.value = Math.log2(k); };
export function sharpMips(r) {
  const put = (node, value) => Object.defineProperty(node, 'biasNode', { value, writable: true, enumerable: true, configurable: true });
  const once = { configurable: true, enumerable: true, get() { put(this, null); return MIP_B; }, set(v) { put(this, v); } };
  r.contextNode.value.getTextureGradient = (node, builder) => {
    const t = node.value;
    // (builder.isUnfilterable: textures three reads without a sampler, nearest-filtered ones among them, can't take a bias)
    if (builder.shaderStage === 'fragment' && node.type === 'TextureNode' && t?.isTexture && !t.isRenderTargetTexture && !t.isDepthTexture && builder.isUnfilterable?.(t) === false) Object.defineProperty(node, 'biasNode', once);
    return null;   // (no gradients of ours: three samples with its own)
  };
}
// Auto exposure's light meter (hd3d.js Eye): the scene's brightness as 16 x 16 log values (each from a
// 4 x 4 grid of taps), packed into bytes so any phone can read them back without stalling.
export function eyeMeter(r) {
  const src = texture(new Texture()), mat = new NodeMaterial(), rt = new RenderTarget(16, 16, { depthBuffer: false });
  mat.fragmentNode = Fn(() => {
    const q = uv(), sum = float(0).toVar();
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const c = src.sample(q.add(vec2((x - 1.5) / 64, (y - 1.5) / 64))).rgb;
      sum.addAssign(log2(max(dot(c, vec3(.2126, .7152, .0722)), 1e-4)));
    }
    const n = clamp(sum.div(16).add(14).div(20), 0, 1).mul(255);
    return vec4(floor(n).div(255), fract(n), 0, 1);
  })();
  const quad = new QuadMesh(mat);
  return {
    async read(tex) {
      src.value = tex; const was = r.getRenderTarget();
      r.setRenderTarget(rt); quad.render(r); r.setRenderTarget(was);
      return r.readRenderTargetPixelsAsync(rt, 0, 0, 16, 16);
    },
    dispose() { rt.dispose(); mat.dispose(); },
  };
}
// The picture's own detail (detail-size.js): 32 x 32 blocks of 4 x 4 pixels spread over the 3D as drawn, each
// texel one block's two finest octaves (e1: each pixel against its 2 x 2's average; e2: those averages against the
// block's), in brightness as the screen shows it (tone mapped, gamma), as 16-bit logs in bytes any phone reads
// back without stalling (fromPixels decodes them).
export function detailMeter(r) {
  const N = 32, src = texture(new Texture()), U = { size: uniform(new Vector2(1, 1)), exp: uniform(1) }, mat = new NodeMaterial(), rt = new RenderTarget(N, N, { depthBuffer: false });
  mat.fragmentNode = Fn(() => {
    const o = ivec2(min(floor(uv().mul(U.size).div(4)).mul(4), U.size.sub(4)));
    const g = []; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const l = max(dot(src.load(o.add(ivec2(x, y))).rgb, vec3(.2126, .7152, .0722)).mul(U.exp), 0);
      g.push(pow(l.div(l.add(1)), 1 / 2.2).toVar());
    }
    const at = (x, y) => g[y * 4 + x], e1 = float(0).toVar(), m = [];
    for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2; bx++) {
      const q = [at(bx * 2, by * 2), at(bx * 2 + 1, by * 2), at(bx * 2, by * 2 + 1), at(bx * 2 + 1, by * 2 + 1)], a = q[0].add(q[1]).add(q[2]).add(q[3]).mul(.25).toVar();
      for (const v of q) e1.addAssign(v.sub(a).mul(v.sub(a)));
      m.push(a);
    }
    const mm = m[0].add(m[1]).add(m[2]).add(m[3]).mul(.25), e2 = float(0).toVar();
    for (const a of m) e2.addAssign(a.sub(mm).mul(a.sub(mm)));
    const code = e => clamp(log2(max(e, 2 ** -32)).add(32).div(32), 0, 1).mul(255);
    const c1 = code(e1.div(16)), c2 = code(e2.div(4));
    return vec4(floor(c1).div(255), fract(c1), floor(c2).div(255), fract(c2));
  })();
  const quad = new QuadMesh(mat);
  return {
    async read(tex, exposure = 1) {
      src.value = tex; U.size.value.set(tex.image?.width || 1, tex.image?.height || 1); U.exp.value = exposure;
      const was = r.getRenderTarget();
      r.setRenderTarget(rt); quad.render(r); r.setRenderTarget(was);
      return r.readRenderTargetPixelsAsync(rt, 0, 0, N, N);
    },
    dispose() { rt.dispose(); mat.dispose(); },
  };
}
// Occlusion culling's depth meter (occlude.js; the WebGL one is its DepthMeter): the frame's depth boiled
// down to a small picture and read back without waiting for it. Each texel is the FARTHEST depth of its
// block of the frame as three bytes (rounded up) and how much nearer the block's nearest is as a fourth
// (occlusion.js depth() says how). job: what occludeFrame() gave, with pad (pixels a block is widened by
// all round: 1 when the frame is drawn a fraction of a pixel off or with several samples a pixel);
// done(job, px): called when the picture is back, top row first.
// Its shader is one per renderer for each kind of depth picture (three writes another for a multisampled
// one), shared by every chain the renderer has: a chain made again (another quality tier, the upscaler
// coming on) gives the meter a new depth picture of the same kind, and the meter only points at it. Each
// kind's shader and pipeline are made in the frame a chain first has its depth picture (warm), which is
// under the loading screen when a round starts: made in the frame occlusion first woke (often a few
// seconds into a round), they held that frame 1 to 43 ms on the test machine writing the shader, and the
// pipeline was made on the spot. (Built in the background with compileAsync instead, three keyed that
// build differently from the meter's own draws, another lights node among other things, and made it again.)
const METER = new WeakMap();
const depthKind = (r, tex) => { let n = 1; try { n = r.backend.utils.getTextureSampleData(tex).primarySamples; } catch (e) { /* three's own default */ } return `${tex.type}|${tex.format}|${tex.minFilter}|${tex.magFilter}|${n}`; };
export function depthMeter(r) {
  const S = METER.get(r) || (METER.set(r, { U: { blk: uniform(new Vector2(1, 1)), pk: uniform(new Vector2()), size: uniform(new Vector2(1, 1)), pad: uniform(0) }, kinds: new Map() }), METER.get(r));
  const U = S.U;
  let rt = null, flying = 0, dead = false; const pool = [], pix = [];
  const make = tex => {
    const mat = new NodeMaterial(), dT = texture(tex);
    mat.name = 'Depth meter';
    mat.fragmentNode = Fn(() => {
      const t = floor(screenCoordinate.xy), pad = int(U.pad), top = ivec2(U.size).sub(1);
      const lo = max(ivec2(floor(t.mul(U.blk))).sub(pad), ivec2(0)).toVar(), hi = min(ivec2(TSL.ceil(t.add(1).mul(U.blk))).sub(1).add(pad), top).toVar();
      const far = float(0).toVar(), near = float(1).toVar();
      Loop({ start: lo.y, end: hi.y, condition: '<=' }, { start: lo.x, end: hi.x, condition: '<=' }, ({ i, j }) => {
        const d = fwdDepth(dT.load(ivec2(j, i)).r); far.assign(max(far, d)); near.assign(min(near, d));   // (0 near, 1 far, as occlusion.js works them out)
      });
      const none = far.greaterThanEqual(1);
      const q = select(none, float(16777215), min(float(16777214), TSL.ceil(far.mul(16777215)).add(1))).toVar();
      const D = U.pk.y.div(far.add(U.pk.x)), N = U.pk.y.div(near.add(U.pk.x));   // (how far each is: WebGPU's depth runs 0..1)
      const a = select(none, float(0), min(float(255), TSL.ceil(sqrt(max(float(0), float(1).sub(N.div(D)))).mul(255))));
      const b0 = floor(q.div(65536)).toVar(), rem = q.sub(b0.mul(65536)).toVar(), b1 = floor(rem.div(256)).toVar();
      return vec4(b0, b1, rem.sub(b1.mul(256)), a).div(255);
    })();
    return { mat, dT, quad: new QuadMesh(mat) };
  };
  // the shader for this kind of depth picture, pointed at tex (made the first time: warm)
  const kindOf = tex => {
    const k = depthKind(r, tex); let K = S.kinds.get(k);
    if (!K) S.kinds.set(k, K = make(tex));
    if (K.dT.value !== tex) K.dT.value = tex;
    return K;
  };
  return {
    /**
     * Makes the shader and pipeline for this kind of depth picture, if they aren't made, by drawing the meter
     * once into a picture of 4 x 4 (the same kind of picture as its own, so three keeps the same build for it).
     * Called in the frame a chain is made, which builds the chain's own shaders anyway.
     */
    warm(tex) {
      if (!tex || !r.backend?.device) return;
      const k = depthKind(r, tex); if (S.kinds.has(k)) return;
      const K = kindOf(tex), at = S.at ||= new RenderTarget(4, 4, { depthBuffer: false });
      U.blk.value.set(1, 1); U.size.value.set(1, 1); U.pk.value.set(1, 1); U.pad.value = 0;
      const was = r.getRenderTarget(); r.setRenderTarget(at); try { K.quad.render(r); } finally { r.setRenderTarget(was); }
    },
    /** Takes the picture of the depth just drawn (tex: the scene pass's depth texture). False when it could not. */
    read(tex, job, done) {
      const device = r.backend?.device; if (dead || !tex || !device || flying >= 2) return false;
      const K = kindOf(tex);
      const { w, h } = job;
      if (!rt || rt.width !== w || rt.height !== h) { rt?.dispose(); rt = new RenderTarget(w, h, { depthBuffer: false }); }
      U.blk.value.set(job.tag.W / w, job.tag.H / h); U.size.value.set(job.tag.W, job.tag.H); U.pk.value.set(job.tag.p10, job.tag.p14); U.pad.value = job.pad | 0;
      const was = r.getRenderTarget(); r.setRenderTarget(rt); K.quad.render(r); r.setRenderTarget(was);
      const gpuTex = r.backend.get(rt.texture)?.texture; if (!gpuTex) return false;
      // (three's own read makes a buffer on the chip for every read: these are kept and used again)
      const row = w * 4, bpr = Math.ceil(row / 256) * 256, size = bpr * h;
      let buf = null; while (pool.length && !buf) { const b = pool.pop(); if (b.size === size) buf = b; else b.destroy(); }
      buf ||= device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const enc = device.createCommandEncoder(); enc.copyTextureToBuffer({ texture: gpuTex }, { buffer: buf, bytesPerRow: bpr }, { width: w, height: h });
      device.queue.submit([enc.finish()]); flying++;
      buf.mapAsync(GPUMapMode.READ).then(() => {
        if (dead) { buf.unmap(); buf.destroy(); return; }
        const src = new Uint8Array(buf.getMappedRange()); let px = pix.pop(); if (!px || px.length !== row * h) px = new Uint8Array(row * h);
        if (bpr === row) px.set(src.subarray(0, row * h)); else for (let y = 0; y < h; y++) px.set(src.subarray(y * bpr, y * bpr + row), y * row);
        buf.unmap(); pool.push(buf);
        try { done(job, px); } finally { pix.push(px); }
      }, () => { try { buf.destroy(); } catch (e) { /* gone with its device */ } }).finally(() => { flying--; });
      return true;
    },
    // (the shaders stay with the renderer, for the chains that come after this one)
    dispose() { dead = true; rt?.dispose(); rt = null; for (const b of pool) b.destroy(); pool.length = pix.length = 0; },
  };
}
// The still/moving shadow split on WebGPU (hd3d.js shadowLights): the light gets three's own shadow
// node, made here so the kit can draw its map when it wants to (shadowOps draw), and over what is already
// there when told to keep it (three clears a shadow map each time it draws one).
let kitShadow = false;   // (the kit is drawing a shadow map itself, shadowOps: a part, a wipe, one made ahead)
export function splitShadowNode(l) {
  const node = shadowOf(l, l.shadow), base = node.renderShadow, update = node.updateShadow;
  node.gsSplit = true;
  node.gsKeep = node.gsPart = false;   // a first shadow pass between shader stages must not add fields to a shared node
  node.renderShadow = function (frame) {
    const r = frame.renderer;
    if (this.gsKeep) r.autoClear = false;
    if (!this.gsPart) return base.call(this, frame);
    // (a part of the map: three's own step would set the map's viewport back to the whole of it)
    const { shadow, light } = this, scene = frame.scene, name = scene.name;
    shadow.updateMatrices(light);
    scene.name = 'Shadow Map [ part ]'; try { r.render(scene, shadow.camera); } finally { scene.name = name; }
  };
  // (HD.info: what the shadow maps cost this frame, as on WebGL)
  node.updateShadow = function (frame) {
    const I = frame.renderer.info.render, t0 = I.triangles, c0 = I.drawCalls;
    // (a map three draws by itself, inside the scene's pass: sent now, to be drawn while the scene is encoded, submit.js;
    // the kit's own are sent together before the scene, hd3d.js drawGPU)
    try { return update.call(this, frame); } finally { SHADOW_COST[0] += I.triangles - t0; SHADOW_COST[1] += I.drawCalls - c0; if (!kitShadow) sendEarly('shadows'); }
  };
  return node;
}
/** Triangles and draws the shadow maps have taken since it was last emptied (hd3d.js empties it each frame). */
export const SHADOW_COST = [0, 0];
// What hd3d.js shadowSplit and shadowTiles ask of a backend (the WebGL ones are in splitShadowsGL). A part
// of a map is [x, y, w, h] in tiles of px texels, x to the light's right and y up: the light's camera looks
// at that part alone (a view offset), so only what is in it is drawn, into that part of the map.
const aheadDone = new WeakSet();
export function shadowOps(r) {
  let blit = null; const stands = new WeakMap();
  const copies = () => blit ||= shadowBlit(r, ops);
  const ops = {
    scene: null, camera: null,
    release(scene) { blit?.release(scene); },
    // back, from (one pass: SHADOW_ONE): those parts of `from` (none: "far") are written into the map first, in the
    // same pass as the things drawn over them. A pass loads the whole map into the chip's tile memory and stores
    // it again whatever part it writes, so two passes move the map four times and one moves it twice.
    draw(l, mask, keep, q, px, back, from) {
      const sh = l.shadow, node = sh.shadowNode, c = sh.camera, m0 = c.layers.mask, map = node.shadowMap, N = map.width, one = SHADOW_ONE.on;
      let ride = null;
      if (q) {
        // (WebGPU clears a whole picture or none of it: the part is emptied by drawing "far" over it, in this pass or one of its own)
        if (!keep) { if (one) ride = copies().ride(null, WHOLE, 1, N, WHOLE[0]); else copies().wipe(map, q, px); }
        const x = q[0] * px, w = q[2] * px, h = q[3] * px, y = N - q[1] * px - h;
        c.setViewOffset(N, N, x, y, w, h); map.viewport.set(x, y, w, h); map.scissor.set(x, y, w, h); map.scissorTest = true;
      }
      if (back) ride = copies().ride(from ? from.depthTexture : null, back, px, N, q);
      c.layers.mask = mask; node.gsKeep = keep || !!q; node.gsPart = !!q;
      const go = () => node.updateShadow({ renderer: r, scene: ops.scene, camera: ops.camera });
      RIDE.mesh = ride; RIDE.scene = ride && ops.scene; kitShadow = true;
      try { if (r.lighting?.shadowDraw) r.lighting.shadowDraw(ops.scene, go); else go(); }
      finally { kitShadow = false; RIDE.mesh = RIDE.scene = null; c.layers.mask = m0; node.gsKeep = node.gsPart = false; if (q) { c.clearViewOffset(); map.viewport.set(0, 0, N, N); map.scissor.set(0, 0, N, N); map.scissorTest = false; sh.updateMatrices(l); } }
    },
    /** One pass (hd3d.js shadowTiles, shadowSplit): what is put back goes in the pass of the things drawn over it. */
    get one() { return SHADOW_ONE.on; },
    /** A rectangle of no size, as `back`: nothing is written, the shaders of what rides in that kind of pass are made (a whole map drawn again is the frame for it). */
    none: NONE1,
    copy(l, from, to, qs, px) { if (qs) copies().copy(from.depthTexture, to, qs, px); else r.copyTextureToTexture(from.depthTexture, to.depthTexture); },
    shift(l, from, to, dx, dy, dz) { copies().shift(from.depthTexture, to, dx, dy, dz); },
    // the copies' shaders, built when the kept copy is made (a frame that is building shaders anyway) and not in
    // the frame the sun first steps a tile, which stopped for the three of them
    warm(l, map, cache) { copies().warm(map, cache); },
    // ...and before that, the first frames a sun that could go into tiles has its map (under the loading screen
    // when a round starts), on stand-ins of 4 x 4 of the same kinds as its map and its kept copy: a sun went into
    // tiles once enough still things were in its view, often seconds into a round, and that frame made the
    // three pipelines then and there. The real copies then take over those materials (shadowBlit matFor).
    ahead(l) { const map = l.shadow.map; if (map && !aheadDone.has(map)) { aheadDone.add(map); copies().ahead(map); } },
    // the shadow shaders of the things on layer bit (hd3d.js shadowAhead), made by drawing them through this light's own
    // shadow node into a 4 x 4 stand-in of its map's kinds (three keys a shadow shader by the thing, its material and
    // the picture's kinds, not by which picture or camera): the real map is left as it is. The stand-in stays, as three
    // keeps a pipeline while what was drawn with it is there.
    pre(l, bit) {
      const sh = l.shadow, node = sh.shadowNode, map = node.shadowMap, c = sh.camera, m0 = c.layers.mask;
      let st = stands.get(map);
      if (!st) {
        const d = map.depthTexture;
        st = new RenderTarget(4, 4, { depthBuffer: true, stencilBuffer: map.stencilBuffer, samples: map.samples, count: colours(map) });   // (depth alone, as the map: SHADOW_DEPTH)
        if (map.texture) { st.texture.type = map.texture.type; st.texture.format = map.texture.format; }
        if (d) { const z = st.depthTexture = new DepthTexture(4, 4, d.type); z.format = d.format; z.compareFunction = d.compareFunction; z.minFilter = d.minFilter; z.magFilter = d.magFilter; }
        r.initRenderTarget(st); stands.set(map, st);
      }
      // (gsPart: drawn as a part of a map is, without three's resize of the map to the light's map size)
      node.shadowMap = st; c.layers.mask = bit; node.gsKeep = false; node.gsPart = true;
      const go = () => node.updateShadow({ renderer: r, scene: ops.scene, camera: ops.camera });
      kitShadow = true;
      try { if (r.lighting?.shadowDraw) r.lighting.shadowDraw(ops.scene, go); else go(); }
      finally { kitShadow = false; node.shadowMap = map; c.layers.mask = m0; node.gsPart = false; sh.updateMatrices(l); }
    },
    make(l) {
      // (depth alone, as the map it keeps: no colour picture, see SHADOW_DEPTH)
      const w = l.shadow.mapSize.x, h = l.shadow.mapSize.y, t = new RenderTarget(w, h, { depthBuffer: true, count: colours(l.shadow.map) }), was = r.getRenderTarget(); t.depthTexture = new DepthTexture(w, h, l.shadow.map?.depthTexture?.type); t.depthTexture.name = 'ShadowDepthKept';   // (the map's own depth: 16 bits for a sun, SHADOW_16; a copy between two kinds is refused)
      r.initRenderTarget(t);
      // (three empties a picture's depth the first time something is drawn into it without a clear: so it is emptied here, before anything is kept in it, and not under a part written into it later)
      r.setRenderTarget(t); r.clearDepth(); r.setRenderTarget(was);
      return t;
    },
  };
  return ops;
}
// Parts of one depth picture written into another (WebGPU copies a depth picture whole or not at all): the
// parts are drawn as rectangles whose every texel takes its depth from the other picture, from off texels
// away and dz deeper (what comes from outside it, or ends up outside the depth range, is "far": nothing there).
/** Tests: `on: false` keeps (loads) the map under a whole-map slide, as before. */
export const SHIFT_CLEAR = { on: true };
/**
 * A shadow map kept in parts is written in as few passes as there can be (hd3d.js HD.shadowOne; tests: `on: false`
 * is a pass for each step, as before): a part is emptied, and the kept copy's parts are put back, in the pass of
 * the things drawn over them (scene-list.js RIDE).
 */
export const SHADOW_ONE = { on: true };
const WHOLE = [[0, 0, 1, 1]], NONE1 = [[0, 0, 0, 0]];
function shadowBlit(r, ops) {
  const U = { off: uniform(new Vector2()), dz: uniform(0), top: uniform(1) }, MAX = 64, RING = 8, ring = [], cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1), mats = new WeakMap(); let turn = 0;
  // Each use takes the next of a few meshes, with its own rectangles (and, as three keeps them for each thing drawn,
  // its own copy of the numbers): WebGPU does an upload at once, so a second use of one mesh in a frame changed the
  // rectangles of the first before its pass had gone to the chip, and the passes held to go together (submit.js)
  // had to be sent first, three times a frame in a town.
  const next = () => {
    let k = ring[turn];
    if (!k) {
      const pos = new Float32Array(MAX * 18), geo = new BufferGeometry(), at = new BufferAttribute(pos, 3); geo.setAttribute('position', at);
      const mesh = new Mesh(geo, null); mesh.frustumCulled = false; mesh.castShadow = true;   // (castShadow: three draws it in a shadow map's pass, where it rides)
      k = ring[turn] = { pos, geo, at, mesh };
    }
    turn = (turn + 1) % RING; return k;
  };
  // (allowOverride: drawn as it is in a shadow map's pass too, not with the light's shadow material)
  const finish = m => { m.name = 'Shadow map copy'; m.vertexNode = vec4(positionGeometry.xy, 0, 1); m.fragmentNode = vec4(0); m.colorWrite = false; m.depthTest = true; m.depthFunc = AlwaysDepth; m.depthWrite = true; m.fog = false; m.lights = false; m.allowOverride = false; return m; };
  let far = null;
  // (reversed depth, gpu.js REVERSED: a map's depths run 1 at the light's near plane to 0 at its far one, so "far" is 0 and deeper is less)
  const rev = !!r.reversedDepthBuffer, FAR = rev ? 0 : 1;
  const warmed = new WeakMap(), NONE = [[0, 0, 0, 0]], farMat = () => { if (!far) { far = new NodeMaterial(); far.depthNode = float(FAR); finish(far); } return far; };
  // materials made ahead for stand-ins (ahead), by the kind of depth picture they read: a real picture of that
  // kind takes one over (pointed at it) and its shader and pipeline are already made
  const spares = new Map(), kindOf = t => `${t.type}|${t.format}|${t.compareFunction}|${t.minFilter}|${t.magFilter}`;
  const used = new WeakMap(), stands = new Map();
  const bind = (tex, m) => {
    mats.set(tex, m);
    const scene = ops.scene;
    if (scene) {
      let set = used.get(scene);
      if (!set) used.set(scene, set = new Set());
      set.add(tex);
    }
    return m;
  };
  const matFor = (tex, spare = false) => {
    let m = mats.get(tex); if (m) return m;
    const k = kindOf(tex), sp = spares.get(k);
    if (sp) {
      if (spare) return sp;
      spares.delete(k);
      sp.gsSrc.value = tex;
      return bind(tex, sp);
    }
    m = new NodeMaterial(); const dT = texture(tex); m.gsSrc = dT;
    m.depthNode = Fn(() => {
      const p = ivec2(floor(screenCoordinate.xy)).add(ivec2(U.off)).toVar(), top = int(U.top);
      const inside = p.x.greaterThanEqual(0).and(p.x.lessThanEqual(top)).and(p.y.greaterThanEqual(0)).and(p.y.lessThanEqual(top));
      const d = dT.load(clamp(p, ivec2(0), ivec2(top))).r.toVar(), moved = rev ? d.sub(U.dz) : d.add(U.dz);
      if (rev) return select(inside.and(d.greaterThan(0)).and(moved.greaterThan(0)).and(moved.lessThanEqual(1)), moved, float(0));
      return select(inside.and(d.lessThan(1)).and(moved.greaterThanEqual(0)).and(moved.lessThan(1)), moved, float(1));
    })();
    finish(m);
    if (!spare) return bind(tex, m);
    spares.set(k, m);
    return m;
  };
  // the rectangles (texels, y up) as triangles in clip space, on the next mesh; part: the rectangle [x, y, w, h] the
  // pass draws into (its viewport), when that is not the whole picture
  const quads = (qs, px, N, part) => {
    const k = next(), pos = k.pos, n = Math.min(MAX, qs.length);
    const X = part ? part[0] * px : 0, Y = part ? part[1] * px : 0, W = part ? part[2] * px : N, H = part ? part[3] * px : N;
    for (let i = 0; i < n; i++) {
      const q = qs[i], x0 = (q[0] * px - X) / W * 2 - 1, y0 = (q[1] * px - Y) / H * 2 - 1, x1 = ((q[0] + q[2]) * px - X) / W * 2 - 1, y1 = ((q[1] + q[3]) * px - Y) / H * 2 - 1, o = i * 18;
      pos[o] = x0; pos[o + 1] = y0; pos[o + 3] = x1; pos[o + 4] = y0; pos[o + 6] = x1; pos[o + 7] = y1;
      pos[o + 9] = x0; pos[o + 10] = y0; pos[o + 12] = x1; pos[o + 13] = y1; pos[o + 15] = x0; pos[o + 16] = y1;
    }
    k.at.needsUpdate = true; k.geo.setDrawRange(0, n * 6);
    return k.mesh;
  };
  const ALL = [[0, 0, 1, 1]];
  // whole: every texel is written, so what was in the picture is not read back first (it is cleared: on a
  // phone's chip a pass that keeps a picture loads all of it into the chip's tile memory, a clear loads nothing)
  const run = (mesh, m, to, whole = false) => {
    const was = r.getRenderTarget(), ac = r.autoClear, st = to.scissorTest; mesh.material = m;
    r.autoClear = whole && SHIFT_CLEAR.on; to.scissorTest = false; r.setRenderTarget(to);
    try { r.render(mesh, cam); } finally { r.setRenderTarget(was); r.autoClear = ac; to.scissorTest = st; }
  };
  return {
    // Copy passes render a bare mesh on the shared fallback scene. Three
    // therefore holds the material (and the large source map) outside
    // this view's normal list of draws. Release only the real sources.
    release(scene) {
      const set = used.get(scene);
      if (!set) return;
      for (const tex of set) {
        const m = mats.get(tex);
        if (!m) continue;
        for (const slot of ring) if (slot.mesh.material === m) slot.mesh.material = null;
        mats.delete(tex); m.dispose();
      }
      used.delete(scene);
    },
    copy(tex, to, qs, px) { U.off.value.set(0, 0); U.dz.value = 0; U.top.value = to.width - 1; run(quads(qs, px, to.width), matFor(tex), to); },
    shift(tex, to, dx, dy, dz) { U.off.value.set(dx, -dy); U.dz.value = dz; U.top.value = to.width - 1; run(quads(ALL, to.width, to.width), matFor(tex), to, true); },
    wipe(to, q, px) { ALL2[0] = q; run(quads(ALL2, px, to.width), farMat(), to); },
    // the rectangles qs of the picture tex (none: "far"), as a mesh for the pass that draws into `part` of a picture
    // N across to take with it (shadowOps draw: RIDE)
    ride(tex, qs, px, N, part) { U.off.value.set(0, 0); U.dz.value = 0; U.top.value = N - 1; const mesh = quads(qs, px, N, part); mesh.material = tex ? matFor(tex) : farMat(); return mesh; },
    // each of the three drawn once with a rectangle of no size: nothing is written, the shaders and pipelines are made
    warm(map, cache) {
      if (warmed.get(cache) === map) return; warmed.set(cache, map);
      U.off.value.set(0, 0); U.dz.value = 0; U.top.value = map.width - 1;
      run(quads(NONE, 1, map.width), matFor(map.depthTexture), cache); run(quads(NONE, 1, map.width), matFor(cache.depthTexture), map); run(quads(NONE, 1, map.width), farMat(), map);
    },
    // the same three on stand-ins like a sun's map and the copy its tiles would keep (shadowOps make), kept for
    // the real ones (their pictures stay, 4 x 4: three keeps a pipeline while what was drawn with it is there).
    // The map's depth is read with either filter: three sets it again each time it builds a shader that takes
    // the shadow (ShadowNode setupShadow: linear for PCF where the chip compares, else nearest), and a
    // material made for the other one is a shader of its own.
    ahead(map) {
      const d = map.depthTexture; if (!d) return;
      const like = f => {
        const t = new RenderTarget(4, 4, { depthBuffer: true, stencilBuffer: map.stencilBuffer, samples: map.samples, count: colours(map) });
        if (map.texture) { t.texture.type = map.texture.type; t.texture.format = map.texture.format; }
        const z = t.depthTexture = new DepthTexture(4, 4, d.type); z.format = d.format; z.compareFunction = d.compareFunction; z.minFilter = z.magFilter = f;
        r.initRenderTarget(t); return t;
      };
      // Reuse the tiny stand-ins for the same pipeline across cards.
      const key = [d.type, d.format, d.compareFunction, map.stencilBuffer, map.samples,
        colours(map), map.texture?.type, map.texture?.format].join('|');
      let targets = stands.get(key);
      if (!targets) {
        const rt = new RenderTarget(4, 4, { depthBuffer: true, count: colours(map) });
        rt.depthTexture = new DepthTexture(4, 4, d.type); r.initRenderTarget(rt);
        stands.set(key, targets = [like(LinearFilter), like(NearestFilter), rt]);
      }
      const [lin, near, copy] = targets;
      U.off.value.set(0, 0); U.dz.value = 0; U.top.value = 3;
      const none = () => quads(NONE, 1, 4);
      run(none(), matFor(lin.depthTexture, true), copy); run(none(), matFor(near.depthTexture, true), copy); run(none(), matFor(copy.depthTexture, true), lin); run(none(), farMat(), lin);
    },
  };
}
const ALL2 = [null];
// (how many colour pictures a shadow map has: none where the shadow node made it depth-only, SHADOW_DEPTH)
const colours = map => map ? map.textures.length : SHADOW_DEPTH.on ? 0 : 1;


/* ---------- gs.models material recipes on WebGPU (materials.js) ---------- */
const { sRGBTransferEOTF, positionWorld: PW, normalWorld: NW, faceDirection, positionView, cross } = TSL;
// a height's slope turned into a bent normal (Mikkelsen's surface gradient, as three's bump map does), from n
const bumpN = (h, k, n) => {
  const dpx = dFdx(positionView), dpy = dFdy(positionView), r1 = cross(dpy, n), r2 = cross(n, dpx), det = dot(dpx, r1).mul(faceDirection);
  const g = TSL.sign(det).mul(dFdx(h).mul(k).mul(r1).add(dFdy(h).mul(k).mul(r2)));
  return normalize(abs(det).mul(n).sub(g));
};
// gs.models.human's near level (bake-normals.js, bake-atlas.js): the close level's fine surface, baked into the shared array of pictures,
// read where gsBake says (across, up, layer) and turned from the frame it was baked in, the one worked out here from how the place and the
// picture's place change across the pixel (Schüler's cotangent frame, divided by the triangle's facing as the baker's is, so a chart laid
// on either way round, or a mirrored piece, reads the same), about the surface's own normal. n: the material's own bent normal (a cloth's
// weave), whose bend from the surface is added on top. Only within the normal's own build (there normalView is the surface's).
let BAKE_BASE = null;
const bakedTexel = () => { const b = attribute('gsBake', 'vec3'); BAKE_BASE ||= atlasNode(texture(ATLAS.tex)); return BAKE_BASE.sample(b.xy).depth(b.z.add(.5).floor()); };
const bakedN = (n = null) => {
  const st = attribute('gsBake', 'vec3').xy, N = normalView;
  const rg = bakedTexel().xy.mul(2).sub(1), m = vec3(rg, sqrt(max(float(0), float(1).sub(dot(rg, rg)))));
  const q0 = dFdx(positionView), q1 = dFdy(positionView), s0 = dFdx(st), s1 = dFdy(st), q1p = cross(q1, N), q0p = cross(N, q0);
  const f = select(dot(cross(q0, q1), N).lessThan(0), float(-1), float(1));
  const T = q1p.mul(s0.x).add(q0p.mul(s1.x)).mul(f), B = q1p.mul(s0.y).add(q0p.mul(s1.y)).mul(f), d = max(dot(T, T), dot(B, B));
  const baked = normalize(T.mul(m.x).add(B.mul(m.y)).mul(select(d.greaterThan(0), d.inverseSqrt(), float(0))).add(N.mul(m.z)));
  return n ? normalize(baked.add(n).sub(N)) : baked;
};
// (and the close level's shade there over the near one's, its third number (bake-normals.js SHADE): the near level's colours are its fewer
// points' own, darkened as each is shut in, and between them they had run as long streaks down a head of hair whose close grooves are fine)
const bakedShade = () => TSL.exp2(bakedTexel().z.mul(255).sub(128).div(48));
const hash21 = q => fract(sin(dot(q, vec2(127.1, 311.7))).mul(43758.5453));
// the close-up look's share of a pixel by the baked texels it covers: all of it up to half a texel, none from one texel
const NEAR_FADE = [.5, 1];
function recipeTwin(gm) {
  const R = gm.userData.recipe, META = R.graph ? graphMeta(R.graph) : RECIPES[R.name], Cls = gm.isMeshPhysicalMaterial ? MeshPhysicalNodeMaterial : MeshStandardNodeMaterial;
  const copy = () => { const m = new Cls(); for (const k in gm) if (k !== 'uuid' && k !== 'id' && k !== 'type') m[k] = gm[k]; return m; };
  const rp = gm.map.repeat, solidK = R.solid ? (typeof R.solid === 'number' ? R.solid : 2) : 0, plain = !solidK && !R.scatter;
  const ax = abs(NW), useX = ax.x.greaterThan(ax.y).and(ax.x.greaterThan(ax.z)), useY = ax.y.greaterThan(ax.z);
  const PT = PW.add(ORG), q = solidK ? select(useX, PT.zy, select(useY, PT.xz, PT.xy)).div(solidK) : uv().mul(vec2(rp.x, rp.y));   // where in the tiles
  // far: the baked textures; scatter: four neighbouring tiles each moved by a random amount, blended
  const far = copy();
  const gx = dFdx(q).mul(MIP_K), gy = dFdy(q).mul(MIP_K), read = (t, qq) => texture(t, qq).grad(gx, gy);
  const c = floor(q.sub(.5)), f = q.sub(.5).sub(c), sw = f.mul(f).mul(f.mul(-2).add(3));
  const moved = (dx, dy) => q.add(vec2(hash21(c.add(vec2(dx, dy))), hash21(c.add(vec2(dx, dy)).add(17.3))));
  const four = at => mix(mix(at(0, 0), at(1, 0), sw.x), mix(at(0, 1), at(1, 1), sw.x), sw.y);
  const look = t => (R.scatter ? four((dx, dy) => read(t, moved(dx, dy))) : read(t, q));
  // (laid on by position or scattered: the kit reads the textures; by the mesh's UVs three reads them itself)
  const B = plain ? null : { col: look(gm.map), rough: look(gm.roughnessMap).g, metal: gm.metalnessMap ? look(gm.metalnessMap).b : float(1),
    ...(gm.emissiveMap ? { emit: look(gm.emissiveMap).rgb } : {}),
    n: bumpN(look(gm.userData.recipeHeight || gm.map).r, gm.normalScale.x * .06 * (solidK || 1), TSL.normalView) };
  if (B) {
    far.colorNode = B.col.mul(materialColor);
    far.roughnessNode = B.rough.mul(materialRoughness);
    if (gm.metalnessMap) far.metalnessNode = B.metal.mul(TSL.materialMetalness);
    if (B.emit) { far.emissiveNode = B.emit.mul(materialEmissive); far.emissiveMap = null; }
    far.normalNode = B.n;
    far.map = far.roughnessMap = far.metalnessMap = far.normalMap = null;
  }
  far.name = (gm.name || 'recipe') + ':far';
  if (!R.closeUp) return far;
  // near: the recipe itself at this pixel (sharp however close), its height bending the normal. Worked out
  // at one point of the pixel, it has no filtering: where the baked textures already have a texel or more
  // for every pixel of the screen it would only alias (thin lines far off crawl as the picture moves), so
  // each pixel fades to the baked look by how many texels it covers, and the recipe is left with the
  // pixels the textures are stretched over. A floor the camera stands on is close-up at its feet and
  // baked further off. The recipe is read where the textures were painted from (the same tile, and with
  // scatter the same four moved tiles), so the two looks lie on top of each other where they fade.
  const near = copy(), Oraw = tslOps(TSL), O = R.graph ? Oraw : seeded(Oraw, R.seed), graphFn = R.graph ? compileGraph(R.graph, Oraw, R.seed) : null, K = graphFn ? null : lookK(META, R.look, O);
  const num = v => (typeof v === 'number' ? float(v) : v), ref = TSL.materialReference;
  // (painted from the top row down, and a texture's v runs up: the recipe's y is turned over)
  const rec = qq => { const t = fract(qq), pt = vec2(t.x, t.y.oneMinus()).mul(META.P); return graphFn ? graphFn(pt) : META.f(O, pt, K); };
  const recs = R.scatter ? [rec(moved(0, 0)), rec(moved(1, 0)), rec(moved(0, 1)), rec(moved(1, 1))] : [rec(q)];
  const part = k => (R.scatter ? four((dx, dy) => num(recs[dx + dy * 2][k])) : num(recs[0][k]));
  // baked texels to a pixel of the screen, along the way the tiles are squeezed most (under SGSR 2: of the picture it builds)
  const per = max(length(dFdx(q)), length(dFdy(q))).mul(MIP_K).mul(gm.map.image?.width || 256), w = smoothstep(NEAR_FADE[0], NEAR_FADE[1], per).oneMinus();
  const col = sRGBTransferEOTF(part('col')), rough = part('rough').clamp(0, 1), metal = part('metal').clamp(0, 1);
  const hasEmit = !!gm.emissiveMap && !!META.emissive;
  const emitLin = hasEmit ? sRGBTransferEOTF(part('emit').clamp(0, 1)) : null;
  const bent = bumpN(part('h'), gm.normalScale.x * .05 * (solidK || 1 / Math.max(rp.x, rp.y)) * META.P / 4, TSL.normalView);
  // (the colour's alpha is a plain 1, as it was: three reads it for the shadow pass, which then drops the rest)
  if (B) {
    near.colorNode = vec4(mix(B.col.rgb, col, w), 1).mul(materialColor);
    near.roughnessNode = mix(B.rough, rough, w).mul(materialRoughness);
    if (gm.metalnessMap) near.metalnessNode = mix(B.metal, metal, w).mul(TSL.materialMetalness);
    if (B.emit && emitLin) { near.emissiveNode = mix(B.emit, emitLin, w).mul(materialEmissive); near.emissiveMap = null; }
    else if (B.emit) { near.emissiveNode = B.emit.mul(materialEmissive); near.emissiveMap = null; }
    near.normalNode = normalize(mix(B.n, bent, w));
    near.map = near.roughnessMap = near.metalnessMap = near.normalMap = null;
  } else {
    // the maps stay on: three's own reads of them are the baked look, and the recipe takes the material's
    // plain numbers (from this material by name: three also builds the colour for the shadow pass's material)
    near.colorNode = vec4(mix(materialColor.rgb, col.mul(ref('color', 'color', near)), w), 1);
    near.roughnessNode = mix(materialRoughness, rough.mul(ref('roughness', 'float', near)), w);
    near.metalnessNode = mix(TSL.materialMetalness, metal.mul(ref('metalness', 'float', near)), w);
    if (emitLin) near.emissiveNode = mix(materialEmissive, emitLin.mul(ref('emissive', 'color', near)).mul(ref('emissiveIntensity', 'float', near)), w);
    near.normalNode = normalize(mix(TSL.materialNormal, bent, w));
  }
  near.name = (gm.name || 'recipe') + ':near';
  far.userData.gsNear = near; far.userData.gsNearDist = 4;
  return far;
}
/* ---------- froxel fog (hd3d.js v.fog3d) ---------- */
// Fog lit by the sun through its shadows and by the lamps nearby, in a grid of small boxes fitted to
// the view (froxels: 64 x 36 across the screen, 48 deep, deeper slices further away), as Frostbite and
// Unreal do. One compute pass walks each column from the eye outwards, adding up the light the fog
// sends back and how much it lets through; every material then reads the grid at its own place
// (scene.fogNode), so see-through things are fogged right too. Built on three's compute + 3D textures.
const FX = 64, FY = 36, FZ = 48, FLAMPS = 8;
export function froxels() {
  const grid = new Storage3DTexture(FX, FY, FZ); grid.type = HalfFloatType; grid.magFilter = grid.minFilter = LinearFilter; grid.generateMipmaps = false;
  const U = {
    invVP: uniform(new Matrix4()), VP: uniform(new Matrix4()), cam: uniform(new Vector3()), nf: uniform(new Vector2(.5, 60)),
    dens: uniform(new Vector4(.03, 0, .15, .5)),   // density per metre, fog floor y, falloff per metre above it, noise
    drift: uniform(new Vector3()), col: uniform(new Color()), amb: uniform(new Color()), sunDir: uniform(new Vector3(0, 1, 0)), sunCol: uniform(new Color()),
    g: uniform(.4), shM: uniform(new Matrix4()), shOn: uniform(0), shSize: uniform(new Vector2(1, 1)),
    lPos: uniformArray(Array.from({ length: FLAMPS }, () => new Vector4()), 'vec4'), lCol: uniformArray(Array.from({ length: FLAMPS }, () => new Vector4()), 'vec4'), nl: uniform(0),
  };
  const shT = texture(NO_SHADOW);
  // slice edges: exponential in distance from the eye, near to far
  const sliceAt = k => U.nf.x.mul(pow(U.nf.y.div(U.nf.x), k.div(FZ)));
  const hg = c => U.g.mul(U.g).oneMinus().div(pow(U.g.mul(U.g).add(1).sub(U.g.mul(2).mul(c)), 1.5)).mul(1 / (4 * Math.PI));
  const compute = Fn(() => {
    const x = instanceIndex.mod(FX), y = instanceIndex.div(FX), q = vec2(float(x).add(.5).div(FX), float(y).add(.5).div(FY));
    const w4 = U.invVP.mul(vec4(q.mul(2).sub(1), .5, 1)), rd = normalize(w4.xyz.div(w4.w).sub(U.cam)).toConst();
    const sunPh = hg(dot(rd, U.sunDir)).toConst();
    const acc = vec3(0).toVar(), T = float(1).toVar();
    Loop({ start: 0, end: FZ }, ({ i }) => {
      const t0 = sliceAt(float(i)), t1 = sliceAt(float(i).add(1)), len = t1.sub(t0), p = U.cam.add(rd.mul(t0.add(t1).mul(.5))).toConst();
      // how thick the fog is here: thinning with height above its floor, and patchy, drifting with the wind
      const n = mx_noise_float(p.add(ORG).mul(.12).add(U.drift)).mul(.5).add(.5);
      const d = U.dens.x.mul(exp(max(p.y.sub(U.dens.y), 0).mul(U.dens.z).negate())).mul(mix(float(1), n.mul(1.8), U.dens.w)).toConst();
      // the sun, through its shadow map (read by texel: nearest is plenty at froxel size)
      const s4 = U.shM.mul(vec4(p, 1)), sc = s4.xyz.div(s4.w);
      const inside = U.shOn.greaterThan(.5).and(sc.x.greaterThan(0)).and(sc.x.lessThan(1)).and(sc.y.greaterThan(0)).and(sc.y.lessThan(1)).and(sc.z.greaterThan(0)).and(sc.z.lessThan(1));
      const sd = shT.load(ivec2(vec2(sc.x, sc.y.oneMinus()).mul(U.shSize))).x;
      const sunLit = Fn(b => b.renderer.reversedDepthBuffer === true ? step(sd, sc.z) : step(sc.z, sd))();   // (reversed depth: the light's near plane is 1)
      const lit = select(inside, sunLit, float(1)).mul(cloudShadeAt(p.add(ORG), U.sunDir)).mul(gasSunAt(p, U.sunDir));   // (and under the clouds' shadow, and gs.gas's smoke: sunmask-gpu.js)
      const L = vec3(U.sunCol).mul(lit.mul(sunPh)).add(U.amb).toVar();
      // lamps: soft round falloff to their range, scattered evenly
      Loop({ start: 0, end: FLAMPS }, ({ i: j }) => {
        If(float(j).greaterThanEqual(U.nl), () => { Break(); });
        const lp = U.lPos.element(j), lc = U.lCol.element(j), v = lp.xyz.sub(p), dd = dot(v, v), r2 = lp.w.mul(lp.w);
        const f = clamp(dd.div(r2).oneMinus(), 0, 1);
        L.addAssign(lc.xyz.mul(f.mul(f)).div(dd.add(1)).mul(1 / (4 * Math.PI)));
      });
      // add up (energy-conserving over the slice, as Frostbite): light sent back, and what gets through
      const S = L.mul(U.col).mul(d), tr = exp(d.mul(len).negate());
      acc.addAssign(T.mul(S.sub(S.mul(tr)).div(max(d, 1e-5))));
      T.mulAssign(tr);
      textureStore(grid, uvec3(x, y, i), vec4(acc, T)).toWriteOnly();
    });
  })().compute(FX * FY, [64]);
  // every material: its colour seen through the fog in front of it
  const nodes = new Map();
  const node = (inner = null) => {
    let n = nodes.get(inner); if (n) return n;
    n = Fn(() => {
      const base = inner ? vec4(inner) : output;
      const c4 = U.VP.mul(vec4(positionWorld, 1)), q = c4.xy.div(c4.w).mul(.5).add(.5);
      const t = length(positionWorld.sub(U.cam)), k = log2(max(t, U.nf.x).div(U.nf.x)).div(log2(U.nf.y.div(U.nf.x))).mul(FZ);
      const f = texture3D(grid, vec3(q, clamp(k.sub(.5).div(FZ), .5 / FZ, 1 - .5 / FZ)));
      // nearer than the first slice's middle: fade in from nothing
      const a = clamp(k.mul(2), 0, 1);
      return vec4(base.rgb.mul(mix(float(1), f.a, a)).add(f.rgb.mul(a)), base.a);
    })();
    nodes.set(inner, n); return n;
  };
  const PV = new Matrix4();
  return {
    U, node,
    update(r, cam, o) {
      cam.updateMatrixWorld(); PV.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      U.VP.value.copy(PV); U.invVP.value.copy(PV).invert(); cam.getWorldPosition(U.cam.value);
      U.nf.value.set(Math.max(.1, o.near), o.far); U.dens.value.set(o.density, o.height, o.falloff, o.noise);
      U.drift.value.set(o.wind[0] * o.t * .12, o.t * .02, o.wind[1] * o.t * .12); U.col.value.copy(o.colour); U.amb.value.copy(o.ambient);
      U.g.value = o.g; U.sunDir.value.copy(o.sunDir); U.sunCol.value.copy(o.sunCol);
      const sm = o.shadow; U.shOn.value = sm ? 1 : 0; shT.value = sm || NO_SHADOW; if (sm) { U.shM.value.copy(o.shadowM); U.shSize.value.set(sm.image.width, sm.image.height); }
      const ls = o.lamps; U.nl.value = ls.length;
      for (let i = 0; i < ls.length; i++) { U.lPos.array[i].copy(ls[i].p); U.lCol.array[i].copy(ls[i].c); }
      r.compute(compute);
    },
    dispose() { grid.dispose(); },
  };
}
export function gpuSunLight(l, AIR, noise) {
  const c = new Color(), col = uniform(c).onRenderUpdate(() => c.copy(l.color).multiplyScalar(l.intensity)), role = uniform(0);
  const wp = positionWorld, S = frameWide(AIR.gsSun), CL = frameWide(AIR.gsCloud), DR = frameWide(AIR.gsDrift);
  const cuv = wp.xz.add(ORG.xz).add(S.xz.div(max(S.y, .15)).mul(CL.z.sub(wp.y)));
  const n = texture(noise, cuv.div(max(CL.w, 1)).add(DR)).r;
  // (the clouds marched through on WebGPU cast their own shadow, hd3d-gpu-sky.js; else the painted clouds' pattern on the air)
  const flat = select(frameWide(AIR.gsAirOn).greaterThan(.5).and(CL.y.greaterThan(0)), float(1).sub(CL.y.mul(smoothstep(float(1).sub(CL.x), float(1.12).sub(CL.x.mul(.6)), n))), float(1));
  const shade = select(SKY.shadeOn.greaterThan(.5), cloudShadeAt(wp.add(ORG), S), flat);
  const sc = CASC.m.mul(vec4(wp, 1)), p = sc.xyz.div(sc.w), e = min(p.xy, p.xy.oneMinus());
  const nearW = select(p.z.greaterThan(0).and(p.z.lessThan(1)), smoothstep(0, CASC.fade, min(e.x, e.y)), float(0));
  // (and the finer shadows from last frame's sun mask: contact, far and capsule shadows, sunmask-gpu.js)
  l.colorNode = col.mul(shade).mul(select(role.equal(1), nearW, select(role.equal(2), nearW.oneMinus(), float(1)))).mul(sunMaskAt());
  return role;
}

// The shared material-reference node can keep the last sprite material
// alive. Its key needs no closure over the sprite or its parent world.
function reactiveKey(base) { return function () { return base.call(this) + '|reactive'; }; }
export function gpuParticles(parts) {
  const g = parts.pts.geometry, A = n => { const a = g.attributes[n]; return new InstancedBufferAttribute(a.array, a.itemSize); };
  const pos = A('position'), size = A('size'), tint = A('tint');
  const m = new SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: parts.mat.blending === AdditiveBlending ? AdditiveBlending : NormalBlending });
  m.positionNode = instancedBufferAttribute(pos); m.scaleNode = instancedBufferAttribute(size);
  const tn = instancedBufferAttribute(tint), d = uv().sub(.5), r = dot(d, d).mul(4);
  const soft = parts.mat.uniforms.soft.value > .5;
  const a = soft ? float(1).sub(r).mul(float(1).sub(r)) : smoothstep(1, .3, r);
  m.colorNode = tn.rgb; m.opacityNode = tn.a.mul(a).mul(select(r.greaterThan(1), float(0), float(1)));
  // (Particles({ reactive: true }): taken from the new frame by the upscaler, motionMRT; its own shader key, as three's leaves userData out)
  if (parts.reactive) { m.userData.reactive = true; m.customProgramCacheKey = reactiveKey(m.customProgramCacheKey); }
  const sp = new Sprite(m); sp.frustumCulled = false; sp.renderOrder = parts.pts.renderOrder; sp.count = 0;
  sp.userData.noAO = true;
  return { sprite: sp, sync(n) { for (const at of [pos, size, tint]) sendUsed(at, n); sp.count = n; } };
}

// The scene pass's extra pictures (normals, surface colour, shiny things, motion) say what the solid surface
// at each pixel is. three writes a pass's extra pictures with no blending unless told otherwise, so a see-through
// thing replaced them across everything it drew, its soft edges and empty corners too: each puff of dust (a soft
// disc on a square) put its own camera-facing normal over the ground's, ambient occlusion shaded the ground
// there as a wall facing the camera, and every puff sat in a dark square. Now those pictures are blended the
// material's own way (OWN), and what is drawn over the scene without writing depth (dust, smoke, glows, decals,
// blob shadows) writes nothing to them: zero leaves a picture as it was under every kind of blending three has.
// The surface behind keeps its normal and its ambient occlusion, as on WebGL, whose AO sees solid things only.
const OWN = new BlendMode(MaterialBlending);
class PerMaterial extends Node {   // one of two outputs, by the material being drawn (worked out once per material, when it compiles)
  constructor(pick) { super('vec4'); this.pick = pick; }
  setup(builder) { return this.pick(builder.material); }
}
const drawnOver = m => seeThrough(m) && m.depthWrite === false;
/** An extra picture of the scene's pass that things drawn over the scene leave alone (give the pass ownBlend() too). */
const surface = node => new PerMaterial(m => drawnOver(m) ? vec4(0) : node);
// (the normals picture's alpha: 1 where the pixel takes no ambient occlusion. See-through things that do write
// depth, water and glass, are the surface at their pixels: their normal goes in whole, with no AO on them)
// (kept in 8 bits a channel, as three's own examples keep it: the view-space normal moved into 0..1, packNormalToRGB; the
// readers take it back through sceneNormals below. A zero left by the pass's clear, or by something drawn over, stays zero)
const normalOut = skip => new PerMaterial(m => drawnOver(m) ? vec4(0) : vec4(packNormalToRGB(normalView), skip || seeThrough(m) ? 1 : 0));
const compactOut = () => new PerMaterial(m => drawnOver(m) ? vec4(0)
  : seeThrough(m) ? vec4(packNormalToRGB(normalView), 1) : packSurface(normalView, diffuseColor.rgb));
/**
 * The scene pass's pictures in fewer bytes (Rob's Fold, 2026-11-13: three quarters of the chip's frame went on the passes
 * that read the scene's pictures, so bytes read and written a pixel are what it pays for): the normals in 8 bits a channel
 * (half the bytes; the alpha only says whether a pixel takes ambient occlusion) and the motion in two channels (its other
 * two were never read: SGSR 2 and motion blur read x and y), and the see-through mask in one channel of 8 bits where it
 * had four of 16 (a byte a pixel for eight: only its x is read, how much of the pixel see-through things cover, 0..1,
 * and GSSR switches its hold off behind anything over .6: sgsr2Gpu). Both still blend by the alpha their shaders write (gsOut4, below).
 * Before the pass is first drawn (the formats are what its pipelines are built for).
 */
function slimPictures(sp, { normals, motion, mask }) {
  if (normals) { const t = sp.getTexture('normal'); t.type = UnsignedByteType; t.colorSpace = NoColorSpace; }
  if (motion) { const t = sp.getTexture('velocity'); t.format = RGFormat; t.userData.gsOut4 = true; }
  if (mask) { const t = sp.getTexture('reactive'); t.format = RedFormat; t.type = UnsignedByteType; t.colorSpace = NoColorSpace; t.userData.gsOut4 = true; }
}
// A see-through thing blends into the motion picture by its own blending (SGSR 2 and motion blur: its motion
// written with no weight, so the motion under it stays), which reads the alpha its shader writes. three gives a
// shader as many outputs as its target has channels, so with the motion in two channels those pipelines were invalid
// (WebGPU: "reading alpha but it is missing from fragment output") and three left the things out of every frame drawn
// with motion: a real-look person's wet eyes, eye shadow, lashes and soft hair strips, and any other blended thing. A picture marked
// gsOut4 keeps four outputs (WebGPU writes the channels its target has and the blend reads the fourth).
const outType = NodeBuilder.prototype.getOutputType;
if (!outType.gsOut4) {
  NodeBuilder.prototype.getOutputType = function (index = 0) {
    return this.renderer.getRenderTarget()?.textures[index]?.userData?.gsOut4 ? 'vec4' : outType.call(this, index);
  };
  NodeBuilder.prototype.getOutputType.gsOut4 = true;
}
/** The scene's normals as the readers want them (view space, -1..1; zero where nothing solid was drawn): a node that can be sampled anywhere. */
function sceneNormals(sp) {
  const t = sp.getTextureNode('normal');
  return sample(q => { const c = t.sample(q); return select(dot(c.rgb, c.rgb).lessThan(1e-6), vec3(0), unpackRGBToNormal(c.rgb)); });
}
const ownBlend = (m, names) => { for (const n of names) m.setBlendMode(n, OWN); return m; };

/** A material that takes no ambient occlusion (hd3d.js seeThrough3d: see-through, cut-out, noAO). */
// Its own MRT (output, and a normal that says so: the AO pass skips it). three builds a material MRT against the
// target it is drawn into and keeps only the outputs the target has textures for, so in a target with none
// of them (a cube camera's, a card's copy) nothing was left: an empty WGSL output, an invalid pipeline and
// that frame's whole command buffer dropped. There the plain colour is written instead.
class SoftMRT extends MRTNode {
  setup(builder) {
    const tex = builder.renderer.getRenderTarget()?.textures || [];
    if (!Object.keys(this.outputNodes).some(n => tex.some(t => t.name === n))) {
      this.members = [output.convert(builder.getOutputType(0))];
      return OutputStructNode.prototype.setup.call(this, builder);
    }
    return super.setup(builder);
  }
}
export function noAO(m) { m.mrtNode = new SoftMRT({ output, normal: normalOut(true) }); }   // (output too: without an MRT in use, three draws the material's own MRT alone)

/* ---------- gs.props on WebGPU ---------- */
// Props draws each kind as an InstancedMesh2 (@three.ez/instanced-mesh), which reads its matrices from a
// texture through a WebGL shader patch. Here each of its detail levels is a plain InstancedMesh instead,
// filled each frame with the copies in view (and each sun's, for its shadows: PROP_SHADOW below) at that level's distance,
// from the same matrices, visibility and colours.
// Each copy keeps its place (slot) in a level's list while it stays in view: three works out motion
// (SGSR 2, motion blur) from what each slot held last frame, so a list packed afresh every frame gave
// a tree another tree's motion whenever one came into or left the view (trees and lamps broke up). A copy that leaves keeps its slot for a few frames (it is off screen or behind a wall, so
// drawing it costs a little and shows nothing), so one coming straight back still has its true motion;
// a new one takes a free slot while it is still in the margin round the view, and three's list of last
// frame is told where it stands too, so in its first frame it moves with the camera like everything round it
// (a copy changing detail level takes a new slot in the middle of the picture: its motion came from whatever
// held that slot before, and it smeared across the screen).
// Only what changes goes up to the chip: a copy that stays in its slot is not written again (unless the
// game moved or recoloured a copy: the library's textures say so), and the slots that did change go up as
// a few short ranges. three keeps "last frame's" list in a copy of each list for motion, sent whole
// whenever the list changes: it is handed the same ranges a frame later. (Every copy in view written and
// sent every frame, twice over, was most of what a forest cost while its motion was written.)
// A set that casts shadows has a list for each sun too, and one for the lamps (PROP_SHADOW): each shadow map is
// drawn with the copies in its own light's view, and the picture with those in the camera's. One list for all
// of them (the copies in the view or in any light's) drew every map with every other map's copies and the
// picture with copies only a light could see: in the open city by day half of what the sun maps drew of the
// trees and parked cars, and two in three of what the picture drew, were out of the camera that drew them.
const PF = new Frustum(), PF2 = new Frustum(), PS = new Sphere(), PM = new Matrix4(), PV = new Vector3(), SF = [];
/** Tests: `on: false` draws a set's shadows from its one list again (the copies in the view or in any light's). */
export const PROP_SHADOW = { on: true };
const PROP_SUNS = 4;   // suns with lists of their own (the rest of the shadow cameras share one)
const VIEW = 1, REST = 128, SB = [];   // inL bits: the picture's list, a sun's (2 << its number), the other lights'
const PROP_PAD = 2;   // metres round a copy's own ball when asking whether a camera sees it (trees sway past it)
const PROP_LINGER = 20, SHADOW_LINGER = 3;   // frames a copy that left the view keeps its slot (a shadow list's: nothing is worked out from what its slots held last frame)
const PROP_RANGES = 48, PROP_GAP = 6;   // most ranges of changed slots sent for a list in a frame (more: one range over them all); slots apart that still share a range
// the slots of a list that changed this frame, as ranges [start, end) in R (n of them), slots given in any order
function touchSlot(R, s) {
  const n = R.n;
  if (n) { const a = R.a[n * 2 - 2], b = R.a[n * 2 - 1]; if (s >= a - PROP_GAP && s <= b + PROP_GAP) { if (s < a) R.a[n * 2 - 2] = s; if (s >= b) R.a[n * 2 - 1] = s + 1; return; } }
  if (n < PROP_RANGES) { R.a[n * 2] = s; R.a[n * 2 + 1] = s + 1; R.n = n + 1; return; }
  let lo = s, hi = s + 1; for (let i = 0; i < n; i++) { lo = Math.min(lo, R.a[i * 2]); hi = Math.max(hi, R.a[i * 2 + 1]); }
  R.a[0] = lo; R.a[1] = hi; R.n = 1;
}
// marks those ranges of an attribute to go up (ranges from a frame it wasn't drawn in are still waiting: kept, up to a point)
function sendRanges(a, R, n = R.n) {
  if (!a || !n) return;
  if (a.updateRanges.length > PROP_RANGES * 2) { let hi = 0; for (const r of a.updateRanges) hi = Math.max(hi, r.start + r.count); for (let i = 0; i < n; i++) hi = Math.max(hi, R.a[i * 2 + 1] * a.itemSize); a.clearUpdateRanges(); a.addUpdateRange(0, Math.min(a.array.length, hi)); }
  else for (let i = 0; i < n; i++) a.addUpdateRange(R.a[i * 2] * a.itemSize, (R.a[i * 2 + 1] - R.a[i * 2]) * a.itemSize);
  a.needsUpdate = true;
}
// ...and of three's copy of a list for motion (S.prev). three sets that copy's version back to the list's own
// after every draw, and only sends what has a higher version than the one last sent, so a plain "needs
// update" can land on the version already sent and wait a frame: this one is always higher.
function sendPrev(S, R) {
  if (!S.prev || !R.n) return;
  sendRanges(S.prev, R); S.prev.version = S.pv = Math.max(S.prev.version, S.pv + 1);
}
// A copy changing detail level fades from one to the other (lod-fade.js): for FADE.s seconds it is drawn in both
// levels' short lists of copies changing level (fd), each copy with its share of the dither (gsFade: share, +1
// coming in or -1 going out), not in either level's own list. Those lists are packed afresh each frame (a still
// copy's motion is the camera's, so "last frame" is this frame's place); room for FADE_COPIES copies a level, and a
// copy beyond that changes at once. They draw only once their dithered shaders are built (ready(mesh), hd3d.js):
// until then a change pops, as before.
const FADE_COPIES = 2048;
// Three can keep the instance attribute in a recycled render context long
// after a card has left. Its clone hook needs only the motion copy, never
// a closure over the mesh, main camera and all the scene's other props.
function watchMotionCopy(list, history) {
  const clone = list.clone;
  list.clone = function () { return history.prev = clone.call(this); };
}
export function gpuProps(im) {
  const levels = im.LODinfo?.render ? im.LODinfo.render.levels.map(l => ({ obj: l.object, lod: l, dist: 0 })) : [{ obj: im, lod: null, dist: 0 }];
  // (the library keeps distances squared; read each frame: a game moves them for a scope's zoom, and hd3d.js autoCopies for the picture's size)
  const dists = () => { for (const l of levels) if (l.lod) l.dist = l.lod.distance * (1 - (l.lod.hysteresis || 0)); };
  dists();
  const group = new Group(); group.name = im.name + ':webgpu';
  let cap = 0, tw = [], want = null, inL = null, sph = null;
  // fading: fd (a list a level), shownL (the level each copy is drawn at; -1 none), fromL (the one it is leaving), ft (how far: 1 settled)
  let fd = [], shownL = null, fromL = null, ft = null, fadeAt = 0, fcap = 0; const fading = [];
  // stale: the game has moved or recoloured a copy since the lists were filled (every such write goes through the library's textures)
  let stale = true, mt = null, ct = null; const wmWas = new Float64Array(16);
  const hook = t => { if (!t) return; if (!t.gsHooked) { t.gsHooked = true; const own = t.enqueueUpdate; t.enqueueUpdate = function (i) { this.gsStale?.(); return own.call(this, i); }; } t.gsStale = () => { stale = true; }; };
  const watch = () => { if (im.matricesTexture !== mt) { mt = im.matricesTexture; hook(mt); stale = true; } if (im.colorsTexture !== ct) { ct = im.colorsTexture; hook(ct); stale = true; } };
  // a level's list: the picture's (k null), a sun's (k its number) or the other lights' ('rest'); a shadow list is on
  // the layer only shadow passes draw (scene-list.js BODY_LAYER), and each list is drawn only by its own cameras (drawsFor)
  let sw = [], rw = [], split = false, mainCam = null;
  const sunCam = [], restCams = new Set(), lit = new Set();   // lit: the cameras with lists of their own this frame
  // A sun's map drawn in parts (hd3d.js shadowTiles: its camera looks at one part alone) draws the copies of the sun's
  // list in that part, packed into the sun list's part list as it is drawn: the whole list drew in each part, and
  // one part in a hundred of it was in there.
  const other = c => !lit.has(c) && c !== mainCam;   // (any other camera, a mirror's or the contact shadows', draws them all: what it used to have)
  const drawsFor = (k, c) => k === null ? !split || !lit.has(c) : k === 'rest' ? restCams.has(c) || other(c)
    : k >= 0 ? (c === sunCam[k] && !c.view?.enabled) || other(c) : c === sunCam[-1 - k] && !!c.view?.enabled;
  const twin = (L, k) => {
    const obj = levels[L].obj, src = k === null ? obj.geometry : tw[L].geometry, g = new BufferGeometry();   // the same buffers, without the library's index attribute (a shadow list: the picture list's own, already few)
    for (const a in src.attributes) if (a !== 'instanceIndex') g.setAttribute(a, src.attributes[a]);
    g.setIndex(src.index); g.groups = src.groups;
    if (!src.boundingSphere) src.computeBoundingSphere(); g.boundingSphere = src.boundingSphere;
    const m = new InstancedMesh(g, obj.material, cap); m.count = 0; m.frustumCulled = false;
    m.castShadow = im.castShadow; m.receiveShadow = im.receiveShadow;
    m.userData.gsTwin = im; m.userData.linger = k === null ? PROP_LINGER : SHADOW_LINGER;   // (hd3d.js shadowLights: its shadow changes when the props do, not when this view's culling does)
    if (k !== null) { m.layers.set(BODY_LAYER); m.castShadow = true; m.receiveShadow = false; m.visible = false; m.name = (im.name || 'props') + ':shadow' + (k === 'rest' ? 'R' : k < 0 ? 'P' + (-1 - k) : k) + '.' + L; }
    // (a camera that isn't the list's draws none of it: the count is put back after, three.js reads it as it draws)
    m.onBeforeRender = (r, sc, c) => { m.gsN = m.count; if (!drawsFor(k, c)) m.count = 0; else if (k < 0) m.count = inPart(m, c); };
    m.onAfterRender = () => { m.count = m.gsN; };
    if (im.colorsTexture) m.instanceColor = new IBA(new Float32Array(cap * 3), 3);   // (a shadow list too: the same shader as the picture's list, none made new)
    if (k === null) fewerLists(g, 2 + (im.colorsTexture ? 1 : 0));   // (the copies' places, where they were last frame, their colours: props-gpu.js fewerLists)
    // slotOf: copy -> slot + 1 (0: none); owner: slot -> copy + 1; idle: frames since its copy left the view;
    // now, last: the slots changed this frame and last, as ranges; fresh: the slots taken this frame;
    // prev: three's copy of the list for motion, once it makes one
    m.userData.slots = { slotOf: new Int32Array(cap), owner: new Int32Array(cap), idle: new Uint16Array(cap), top: 0,
      now: { a: new Int32Array(PROP_RANGES * 2), n: 0 }, last: { a: new Int32Array(PROP_RANGES * 2), n: 0 }, fresh: { a: new Int32Array(PROP_RANGES * 2), n: 0 }, prev: null, pv: 0 };
    watchMotionCopy(m.instanceMatrix, m.userData.slots);
    group.add(m); return m;
  };
  const make = () => {
    for (const t of tw) { t.removeFromParent(); t.dispose(); }
    for (const t of fd) { t.removeFromParent(); t.dispose(); }
    cap = Math.max(16, im._capacity || im._instancesArrayCount || 16);
    want = new Int8Array(cap); inL = new Uint8Array(cap); sph = new Float32Array(cap * 4); stale = true;
    shownL = new Int8Array(cap).fill(-1); fromL = new Int8Array(cap); ft = new Float32Array(cap).fill(1); fcap = Math.min(cap, FADE_COPIES);
    tw = levels.map((_, L) => twin(L, null));
    for (const l of sw) for (const t of l) for (const x of [t, t.userData.part]) if (x) { x.removeFromParent(); x.dispose(); }
    for (const t of rw) { t.removeFromParent(); t.dispose(); }
    sw = []; rw = [];
    fd = levels.map(({ obj }, L) => {
      const src = tw[L].geometry, g = new BufferGeometry();
      for (const k in src.attributes) g.setAttribute(k, src.attributes[k]);
      g.setIndex(src.index); g.groups = src.groups; g.boundingSphere = src.boundingSphere;
      g.setAttribute('gsFade', new IBA(new Float32Array(fcap * 2), 2));
      const m = new InstancedMesh(g, obj.material, fcap); m.count = 0; m.frustumCulled = false; m.visible = false;
      m.castShadow = im.castShadow; m.receiveShadow = im.receiveShadow; m.name = (im.name || 'props') + ':fade' + L;
      // (drawn only with its dithered twin, once that is built: holdNew and the shaders built ahead leave it alone)
      m.userData.gsTwin = im; m.userData.noHold = true; m.userData.gsFadeCopies = true;
      if (im.colorsTexture) m.instanceColor = new IBA(new Float32Array(fcap * 3), 3);
      fewerLists(g, 2 + (im.colorsTexture ? 1 : 0));
      watchMotionCopy(m.instanceMatrix, m.userData.motionCopy = {});
      group.add(m); return m;
    });
  };
  make();
  // which copies change level this frame, and their fade along (want: -2 for a copy drawn in the fade lists)
  const fadeCopies = (n, ready) => {
    const now = performance.now(), dt = Math.min(.1, Math.max(0, (now - fadeAt) / 1000)); fadeAt = now;
    // (asked each frame: the twins' shaders are built before the first change)
    const ok = !!(FADE.on && ready && levels.length > 1 && fd.every(m => ready(m))), can = () => ok;
    fading.length = 0;
    for (let i = 0; i < n; i++) {
      const w = want[i];
      if (w < 0) { shownL[i] = -1; ft[i] = 1; continue; }
      if (shownL[i] < 0) { shownL[i] = w; ft[i] = 1; continue; }   // (coming into view: at its level at once)
      if (ft[i] >= 1) { if (w !== shownL[i]) { if (can()) { fromL[i] = shownL[i]; ft[i] = 0; } shownL[i] = w; } }
      else if (w === fromL[i]) { fromL[i] = shownL[i]; shownL[i] = w; ft[i] = 1 - ft[i]; }   // (back where it came from: the fade turns round)
      else if (w !== shownL[i]) { fromL[i] = shownL[i]; shownL[i] = w; ft[i] = 0; }
      if (ft[i] < 1) { ft[i] += dt / Math.max(.01, FADE.s); if (ft[i] >= 1 || !can()) ft[i] = 1; }
      if (ft[i] < 1) fading.push(i);
    }
    const D = im.matricesTexture._data, C = im.colorsTexture?._data;
    for (const t of fd) t.count = 0;
    const put = (t, i, v) => {
      const s = t.count++, M = t.instanceMatrix.array, o = i * 16, m0 = s * 16, F = t.geometry.attributes.gsFade.array, A = t.instanceColor?.array;
      for (let j = 0; j < 16; j++) M[m0 + j] = D[o + j];
      F[s * 2] = ft[i]; F[s * 2 + 1] = v;
      if (C && A) { const a0 = s * 3, c0 = i * 4; A[a0] = C[c0]; A[a0 + 1] = C[c0 + 1]; A[a0 + 2] = C[c0 + 2]; }
    };
    for (const i of fading) {
      const a = fd[fromL[i]], b = fd[shownL[i]];
      if (a.count >= fcap || b.count >= fcap) { ft[i] = 1; continue; }   // (no room: it changes at once)
      put(a, i, -1); put(b, i, 1); want[i] = -2;
    }
    for (const t of fd) {
      t.visible = t.count > 0; if (!t.visible) continue;
      const pr = t.userData.motionCopy.prev, P = pr?.array, M = t.instanceMatrix.array, k = t.count * 16;
      // (last frame's place for each is where it is now: the lists are packed afresh, a still copy moves with the camera alone. Its version always
      // above the last sent, as sendPrev's: three sets it back to the list's own after each draw)
      if (P) { for (let j = 0; j < k; j++) P[j] = M[j]; pr.clearUpdateRanges(); pr.addUpdateRange(0, k); pr.version = t.userData.pv = Math.max(pr.version, (t.userData.pv || 0) + 1); }
      for (const a of [t.instanceMatrix, t.geometry.attributes.gsFade, t.instanceColor]) if (a) { a.clearUpdateRanges(); a.addUpdateRange(0, t.count * a.itemSize); a.needsUpdate = true; }
    }
  };
  // GPU culling (props-gpu.js; hd3d.js says when): its own meshes, so the CPU lists keep their slots for switching back
  let gc = null, onGpu = false;
  const useGpu = on => { if (on && !gc) gc = gpuCull(im, levels, group, copiesPad(levels.map(l => l.obj))); if (on === onGpu) return; onGpu = on; for (const t of tw) t.visible = false; for (const t of lists()) { t.visible = false; empty(t); } for (const m of gc?.meshes || []) m.visible = on; shownL?.fill(-1); };
  // a slot drawn as nothing: every point at the copy's own place
  const hide = (M, m0) => { const x = M[m0 + 12], y = M[m0 + 13], z = M[m0 + 14]; M.fill(0, m0, m0 + 16); M[m0 + 12] = x; M[m0 + 13] = y; M[m0 + 14] = z; M[m0 + 15] = 1; };
  // a part list: the copies of its sun list in the part of the map the camera now looks at (k < 0), sent at once
  const inPart = (m, c) => {
    const S = m.userData.of, sl = S.userData.slots, M = S.instanceMatrix.array, A = S.instanceColor?.array, to = m.instanceMatrix.array, B = m.instanceColor?.array;
    PM.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); PF2.setFromProjectionMatrix(PM, c.coordinateSystem);
    let n = 0;
    for (let s = 0; s < sl.top; s++) {
      const i = sl.owner[s] - 1; if (i < 0) continue;
      const q = i * 4; PS.center.set(sph[q], sph[q + 1], sph[q + 2]); PS.radius = sph[q + 3];
      if (!PF2.intersectsSphere(PS)) continue;
      const a = s * 16, b = n * 16; for (let j = 0; j < 16; j++) to[b + j] = M[a + j];
      if (A && B) { B[n * 3] = A[s * 3]; B[n * 3 + 1] = A[s * 3 + 1]; B[n * 3 + 2] = A[s * 3 + 2]; }
      n++;
    }
    for (const a of [m.instanceMatrix, m.instanceColor]) if (a && n) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    return n;
  };
  // a list with nothing in it, its slots all free
  const lists = () => { const o = [...rw]; for (const l of sw) for (const t of l) { o.push(t); if (t.userData.part) o.push(t.userData.part); } return o; };
  const empty = t => { const S = t.userData.slots; S.top = 0; S.slotOf.fill(0); S.owner.fill(0); };
  // a level's list: the copies wanted at that level in it (inL & bit), each in the slot it had (all: the game changed copies, all written again)
  const fill = (t, L, bit, n, D, C, all) => {
    const S = t.userData.slots, M = t.instanceMatrix.array, A = t.instanceColor?.array;
    // (copied number by number: a subarray view per copy per frame was garbage for the collector)
    const R = S.now, was = S.last; S.now = was; S.last = R;   // (last frame's ranges, for three's copy of the list; this frame's start empty)
    sendPrev(S, R);
    const N = S.now, F = S.fresh, P = S.prev?.array; N.n = 0; F.n = 0;
    const put = (s, i) => { const m0 = s * 16, o = i * 16; for (let j = 0; j < 16; j++) M[m0 + j] = D[o + j]; if (C && A) { const a0 = s * 3, c0 = i * 4; A[a0] = C[c0]; A[a0 + 1] = C[c0 + 1]; A[a0 + 2] = C[c0 + 2]; } touchSlot(N, s); };
    // the copies already here: stay put (written again only if the game has changed a copy); gone: linger a while (unless now drawn at another level), then free the slot
    for (let s = 0; s < S.top; s++) {
      const i = S.owner[s] - 1; if (i < 0) continue;
      const w = i < n ? want[i] : -3;
      if (w === L && (inL[i] & bit)) { if (all) put(s, i); S.idle[s] = 0; continue; }
      if ((w === -1 || w === L) && im.getActiveAndVisibilityAt(i) && ++S.idle[s] <= t.userData.linger) { if (all) put(s, i); continue; }   // (one changing level, -2, leaves at once: it is in the fade lists)
      hide(M, s * 16); S.owner[s] = 0; S.slotOf[i] = 0; touchSlot(N, s);
    }
    // the copies new to this list: the lowest free slots
    let free = 0;
    for (let i = 0; i < n; i++) {
      if (want[i] !== L || !(inL[i] & bit) || S.slotOf[i]) continue;
      while (free < S.top && S.owner[free]) free++;
      const s = free < S.top ? free : S.top++;
      S.owner[s] = i + 1; S.slotOf[i] = s + 1; S.idle[s] = 0; put(s, i);
      // (last frame it stood where it stands now, as far as anyone knows: not where the slot's last copy did)
      if (P) { const m0 = s * 16; for (let j = 0; j < 16; j++) P[m0 + j] = M[m0 + j]; touchSlot(F, s); }
    }
    while (S.top && !S.owner[S.top - 1]) S.top--;
    t.count = S.top;
    // (only the slots that changed go up to the chip)
    sendRanges(t.instanceMatrix, N); sendRanges(t.instanceColor, N); sendPrev(S, F);
    t.visible = t.count > 0;
  };
  return {
    group,
    /** Copies this many or more draw with GPU culling where allowed (HD.gpuCull 'auto'). */
    gpuFits: gpuCullFits(levels),
    isGpu: () => onGpu,   // (a function: the twin is copied with ...spread in hd3d.js)
    sends: () => gc?.sends() ?? 0,
    /** Triangles a frame the chip's own occlusion test leaves out (props-gpu.js; occlude.js counts them). */
    occHidden: () => (onGpu && gc ? gc.hiddenTris : 0),
    /** Tests: the chip's lists, { cam, all, hidden, fading } copies by level (props-gpu.js counts). */
    counts: r => (onGpu && gc ? gc.counts(r) : null),
    /** The lists of copies changing level drawn this frame (hd3d.js draws them with their dithered twins). */
    fades: () => onGpu ? gc.fades : fd,
    /** How many copies are changing level now. */
    fadingNow: () => onGpu ? -1 : fading.length,
    sync(cam, occ = null, shadowCams = null, gpuR = null, ready = null, oc = null) {   // occ: occlusion culling, a function of the copy's number (occlude.js copiesHidden; only for props without shadows: one list feeds both here); shadowCams: the lights' shadow cameras (each sun's map draws a list of the copies in its view, the other lights one list together); gpuR: the renderer, to cull on the GPU instead; ready(mesh): are a fade list's dithered shaders built (lod-fade.js); oc: the view's Occlusion when its culling is on (the GPU's own test, which keeps shadows)
      dists();
      useGpu(!!gpuR && this.gpuFits);
      if (onGpu) { for (const t of fd) t.visible = false; gc.sync(gpuR, cam, shadowCams, ready, oc); for (const m of gc.meshes) m.visible = true; return; }
      if ((im._capacity || 0) > cap) make();
      const n = Math.min(cap, im._instancesArrayCount || 0), D = im.matricesTexture?._data, C = im.colorsTexture?._data, wm = im.matrixWorld;
      if (!D) { for (const t of [...tw, ...lists()]) { t.count = 0; t.visible = false; empty(t); } for (const t of fd) { t.count = 0; t.visible = false; } shownL.fill(-1); stale = true; return; }
      cam.updateMatrixWorld(); PM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); PF.setFromProjectionMatrix(PM, cam.coordinateSystem);
      const nsf = im.castShadow && shadowCams ? shadowCams.length : 0;
      for (let j = 0; j < nsf; j++) { const c = shadowCams[j]; (SF[j] ||= new Frustum()).setFromProjectionMatrix(PM.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), c.coordinateSystem); }
      // each shadow camera's list: a sun's own (SB[j]: its bit), the rest together (SB[j] = REST)
      split = PROP_SHADOW.on && nsf > 0; mainCam = cam; lit.clear(); restCams.clear(); sunCam.length = 0;
      if (split) for (let j = 0; j < nsf; j++) {
        const c = shadowCams[j]; lit.add(c);
        if (c.isOrthographicCamera && !c.gsPoint && sunCam.length < PROP_SUNS) { SB[j] = 2 << sunCam.length; sunCam.push(c); } else { SB[j] = REST; restCams.add(c); }
      }
      const cp = cam.getWorldPosition(PV), cx = cp.x, cy = cp.y, cz = cp.z, R0 = levels[0].obj.geometry.boundingSphere?.radius ?? 1;
      // where each copy is and how far it reaches, worked out again only when a copy or the whole set has moved
      watch();
      const we = wm.elements; let moved = sph.r0 !== R0 || sph.n !== n; for (let j = 0; j < 16; j++) if (wmWas[j] !== we[j]) { wmWas[j] = we[j]; moved = true; }
      const all = stale; stale = false;
      if (all || moved) {
        for (let i = 0; i < n; i++) {
          const o = i * 16, sx = Math.sqrt(D[o] * D[o] + D[o + 1] * D[o + 1] + D[o + 2] * D[o + 2]), sy = Math.sqrt(D[o + 4] * D[o + 4] + D[o + 5] * D[o + 5] + D[o + 6] * D[o + 6]), sz = Math.sqrt(D[o + 8] * D[o + 8] + D[o + 9] * D[o + 9] + D[o + 10] * D[o + 10]);   // (Math.hypot made garbage for each copy)
          PS.center.set(D[o + 12], D[o + 13], D[o + 14]).applyMatrix4(wm);
          const q = i * 4; sph[q] = PS.center.x; sph[q + 1] = PS.center.y; sph[q + 2] = PS.center.z; sph[q + 3] = R0 * Math.max(sx, sy, sz) + PROP_PAD;
        }
        sph.r0 = R0; sph.n = n;
      }
      // which level each copy is drawn at this frame (-1: not drawn), and in which lists (inL: VIEW, a sun's bit, REST)
      want.fill(-1, 0, n);
      const hideOcc = occ && (split || !im.castShadow);   // (occlusion leaves out copies hidden from the camera: only from a list no shadow map draws)
      for (let i = 0; i < n; i++) {
        if (!im.getActiveAndVisibilityAt(i)) continue;
        const q = i * 4; PS.center.set(sph[q], sph[q + 1], sph[q + 2]); PS.radius = sph[q + 3];
        let b = PF.intersectsSphere(PS) && !(hideOcc && occ(i)) ? VIEW : 0;
        if (split) { for (let j = 0; j < nsf; j++) if (!(b & SB[j]) && SF[j].intersectsSphere(PS)) b |= SB[j]; }
        else if (!b) for (let j = 0; j < nsf; j++) if (SF[j].intersectsSphere(PS)) { b = VIEW; break; }   // (one list: the copies in the view or in any light's)
        inL[i] = b; if (!b) continue;
        const d = (PS.center.x - cx) ** 2 + (PS.center.y - cy) ** 2 + (PS.center.z - cz) ** 2;   // squared, like the levels
        let L = 0; while (L + 1 < levels.length && d >= levels[L + 1].dist) L++;
        want[i] = L;
      }
      fadeCopies(n, ready);
      for (let L = 0; L < tw.length; L++) fill(tw[L], L, VIEW, n, D, C, all);
      // the shadow lists (made when first wanted; a list not filled this frame starts again empty when it is)
      for (let k = 0; k <= PROP_SUNS; k++) {
        const on = split && (k < PROP_SUNS ? k < sunCam.length : restCams.size > 0), bit = k < PROP_SUNS ? 2 << k : REST;
        let ts = k < PROP_SUNS ? sw[k] : rw.length ? rw : null;
        if (!on) { if (ts) for (const t of ts) { if (t.visible || t.userData.slots.top) { t.visible = false; t.count = 0; empty(t); } const P = t.userData.part; if (P) P.visible = false; } continue; }
        if (!ts) {
          ts = levels.map((_, L) => twin(L, k < PROP_SUNS ? k : 'rest')); if (k < PROP_SUNS) sw[k] = ts; else rw = ts;
          if (k < PROP_SUNS) for (let L = 0; L < ts.length; L++) { const P = ts[L].userData.part = twin(L, -1 - k); P.userData.of = ts[L]; }
        }
        for (let L = 0; L < ts.length; L++) {
          fill(ts[L], L, bit, n, D, C, all);
          const P = ts[L].userData.part; if (P) { P.count = ts[L].count; P.visible = ts[L].visible; }   // (as many as its sun list at most: inPart says how many as it draws)
        }
      }
    },
    dispose() { for (const t of [...tw, ...fd, ...lists()]) t.dispose(); gc?.dispose(); },
  };
}

/* ---------- contact shadows (hd3d.js ContactShadows) ---------- */
// The same steps on this renderer: shadow casters drawn from below into a small picture (darker the
// closer to the floor), blurred across and down twice, shown on the floor plane.
const BLUR_W = [.051, .0918, .12245, .1531, .1633, .1531, .12245, .0918, .051];
export function gpuContact(cs) {
  const dark = uniform(cs.depth.userData.dark.value);
  const over = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false });
  over.colorNode = vec3(0); over.opacityNode = float(1).sub(depth).mul(dark);
  let res = 0, a = null, b = null;
  const src = texture(new Texture()), step = uniform(new Vector2()), mat = new NodeMaterial(), quad = new QuadMesh(mat);
  mat.fragmentNode = Fn(() => {
    let sum = vec4(0);
    for (let i = -4; i <= 4; i++) sum = sum.add(src.sample(uv().add(step.mul(i))).mul(BLUR_W[i + 4]));
    return sum;
  })();
  const blur = (r, x, y) => { src.value = a.texture; step.value.set(x, 0); r.setRenderTarget(b); quad.render(r); src.value = b.texture; step.value.set(0, y); r.setRenderTarget(a); quad.render(r); };
  return {
    update(r, scene, want) {
      if (cs.enabled === false) want = 0;
      if (want !== res) { a?.dispose(); b?.dispose(); res = want; a = b = null; if (res) { a = new RenderTarget(res, res); b = new RenderTarget(res, res); } }
      cs.plane.visible = !!res; if (!res) return;
      if (cs.mat.map !== a.texture) { cs.mat.map = a.texture; cs.mat.needsUpdate = true; }
      dark.value = cs.depth.userData.dark.value;
      const hidden = [];
      eachShown(scene, o => { if ((o.isMesh || o.isPoints || o.isSprite || o.isLine) && (!o.castShadow || o.userData.noContact)) hidden.push(o); });
      for (const o of hidden) o.visible = false;
      const bg = scene.background, fog = scene.fog, fogN = scene.fogNode, env = scene.environment, prevT = r.getRenderTarget(), clr = r.getClearAlpha();
      scene.background = null; scene.fog = null; scene.fogNode = null; scene.overrideMaterial = over;
      r.setClearAlpha(0); r.setRenderTarget(a); r.clear(); r.render(scene, cs.cam);
      scene.overrideMaterial = null; scene.background = bg; scene.fog = fog; scene.fogNode = fogN; scene.environment = env;
      for (const o of hidden) o.visible = true;
      const k = cs.blurAmount / 256; blur(r, k, k); blur(r, k * .4, k * .4);
      r.setRenderTarget(prevT); r.setClearAlpha(clr);
    },
    dispose() { a?.dispose(); b?.dispose(); over.dispose(); mat.dispose(); },
  };
}

/** sRGB-encoded value of a light level (1 paper white; past 1 the curve goes on, as an HDR canvas reads it). */
export const srgbEnc = l => l <= .0031308 ? 12.92 * l : 1.055 * Math.pow(l, 1 / 2.4) - .055;

/* ---------- smaller HDR pictures (HD.hdrSmall) ---------- */
// The effect steps drew into half-float pictures of four channels: 8 bytes a pixel, the fourth channel always 1.
// WebGPU has a packed HDR format with no fourth channel, rg11b10ufloat: 4 bytes a pixel, floats of 11, 11 and 10
// bits with no sign (the same top brightness as a half float, 6 bits of fraction in red and green and 5 in blue,
// where a screen's 8 bits show about as many steps in a picture's mid tones), which a phone chip loads into its
// tile memory, stores and reads at half the cost. Drawing into it is an optional feature most chips have
// ('rg11b10ufloat-renderable'); without it the pictures stay as they were. So: the bloom's ten pictures, bounce
// light, screen-space reflections, the volumetric mix, depth of field (and the real lens's last step), motion blur,
// gs.fx3d's screen steps and the sun shafts hold a colour in 4 bytes; the volumetric light's one number in 2
// (r16float) and motion blur's fastest move a tile in 4 (rg16float: a move has a sign). The scene's own picture,
// and GSSR's keep four channels (see-through AR, history weights), and so does anything traced.
// HDR_SMALL.on: HD.hdrSmall !== false (hd3d.js); the chain is built again when it changes.
export const HDR_SMALL = { on: true };
const HALF4 = { depthBuffer: false, type: HalfFloatType }, HDR3 = { depthBuffer: false, type: UnsignedInt101111Type, format: RGBFormat };
const HALF1 = { depthBuffer: false, type: HalfFloatType, format: RedFormat }, HALF2 = { depthBuffer: false, type: HalfFloatType, format: RGFormat };
// A colour as that format holds it. A chip that is given a number between two the format has may take the lower one
// (the test machine's does): half a step darker on average, a whole one in blue, and again in every step after, so
// three steps in a row turned a picture 2% darker and 5% less blue. So each step rounds its colour itself, to one of
// the two numbers either side with the odds of how near each is (a pattern of noise that stays put, one for the
// three channels): right on average whichever way the chip rounds, and no bands where a sky shades off.
const Q3 = vec3(1 / 64, 1 / 64, 1 / 32);
/** In a Fn: colour c (vec3) as rg11b10ufloat holds it, dithered. */
export const hdrFit = c => {
  const v = clamp(c, 0, 65000).toVar(), q = TSL.exp2(max(floor(log2(max(v, 1e-7))), -14)).mul(Q3).toVar();
  return floor(v.div(q).add(interleavedGradientNoise(screenCoordinate))).mul(q);
};
/** A step's output (a vec4 node) for a picture made with options P: fitted to the format when it is the packed one. */
export const hdrOut = (node, P) => P === HDR3 ? Fn(() => vec4(hdrFit(vec4(node).rgb), 1))() : node;
/** The options of an effect step's picture: colour (3), two numbers (2) or one (1). */
export const hdrPic = (r, n = 3) => !HDR_SMALL.on ? HALF4 : n === 1 ? HALF1 : n === 2 ? HALF2 : r?.hasFeature?.('rg11b10ufloat-renderable') ? HDR3 : HALF4;

/* ---------- bloom (hd3d.js BRIGHT, DOWN, UP: the same small chain) ---------- */
// The bright parts at the tier's bloom size (half the picture), shrunk four more times, then grown back
// up, each step adding a softer copy. Three's own bloom node spreads much wider and lifts dark rooms,
// so this is the WebGL chain step for step. size(w, h, scale) each frame; out is the sum at the top level.
const NO_FXK = { reflections: 1, vol: 1, shafts: 1 };   // (render(o) without o.fxK: every effect at its tier's size)
function bloomChain(src, aoF, P = HALF4) {
  const N = 5, px = [], M = [];
  const lvl = (fn, i) => { const p = uniform(new Vector2(1, 1)); px[i] = p; return fn(p); };
  // bright parts only (what of each colour is over the bloom's threshold: bloom.js says why), 4 taps
  M[0] = rtt(hdrOut(lvl(p => {
    // (Karis's average: each tap weighed by 1 / (1 + brightness), so a lone glint doesn't bloom into a flickering square: hd3d.js BRIGHT)
    const pick = o => { const c = src.sample(uv().add(o.mul(p))).rgb.mul(aoF), l = dot(c, LUM), w = float(1).div(l.add(1)); return vec4(c.mul(bloomOver(c)).mul(w), w); };
    const k = pick(vec2(-1, -1)).add(pick(vec2(1, -1))).add(pick(vec2(-1, 1))).add(pick(vec2(1, 1)));
    return vec4(k.rgb.div(k.a), 1);
  }, 0), P), 1, 1, P);
  for (let i = 1; i < N; i++) {
    const t = M[i - 1];
    M[i] = rtt(hdrOut(lvl(p => {
      const c = t.sample(uv()).rgb.mul(4).add(t.sample(uv().add(vec2(p.x.negate(), p.y.negate()))).rgb).add(t.sample(uv().add(vec2(p.x, p.y.negate()))).rgb)
        .add(t.sample(uv().add(vec2(p.x.negate(), p.y))).rgb).add(t.sample(uv().add(p)).rgb);
      return vec4(c.div(8), 1);
    }, i), P), 1, 1, P);
  }
  const upPx = [], up = (t, i) => {
    const p = uniform(new Vector2(1, 1)); upPx[i] = p; const at = o => t.sample(uv().add(o)).rgb;
    const c = at(vec2(p.x.mul(-2), 0)).add(at(vec2(p.x.mul(2), 0))).add(at(vec2(0, p.y.mul(-2)))).add(at(vec2(0, p.y.mul(2))))
      .add(at(vec2(p.x.negate(), p.y.negate())).add(at(vec2(p.x, p.y.negate()))).add(at(vec2(p.x.negate(), p.y))).add(at(p)).mul(2));
    return c.div(12);
  };
  // grow back up: U[i] = M[i] + fall * up(U[i + 1]) (bloom.js: each softer level adds a share of itself); the top one is added straight into the final picture
  // (rtt with a size of its own: sized in size() below, not with the screen)
  const Us = []; let U = M[N - 1];
  for (let i = N - 2; i >= 1; i--) U = Us[i] = rtt(hdrOut(vec4(M[i].sample(uv()).rgb.add(up(U, i).mul(BLOOM.fall)), 1), P), 1, 1, P);
  const out = M[0].sample(uv()).rgb.add(up(U, 0).mul(BLOOM.fall));
  const nodes = [...M];
  for (const n of [...nodes, ...Us]) if (n?.renderTarget) n.renderTarget.gsPart = 'bloom';   // (hd3d.js gpuTime: the chip's time by pass)
  // v.film's streaks (hd3d.js STREAK): smeared sideways once at an eighth of the screen, STREAK_TAPS reads a side, made
  // the first time the final pass asks (only with streaks on). Read at six wide steps, a thin bright ring came out as six
  // copies of itself either side.
  let ST = null, sizes = null;
  const streak = len => {
    if (ST) return ST;
    const S = Us[2] || M[2] || Us[1] || M[1], T = STREAK_TAPS; let s = vec3(0), ws = 0;
    for (let j = 1; j <= T; j++) { const f = j / T, w = Math.exp(-3 * f), o = vec2(len.mul(f), 0); s = s.add(S.sample(uv().add(o)).rgb.add(S.sample(uv().sub(o)).rgb).mul(w)); ws += 2 * w; }
    ST = rtt(hdrOut(vec4(s.div(ws), 1), P), 1, 1, P); ST.renderTarget.gsPart = 'bloom';
    if (sizes) ST.setSize(...sizes[Math.min(2, N - 1)]);
    return ST;
  };
  // v.star's spikes (bloom.js starPlan): the hot points (what is far over the threshold, gathered from the picture itself at a
  // quarter of the screen: bloom.js starHot says why), then read along each spike's line at that size; made the first time
  // the final pass asks (only with a star on)
  let SR = null, SH = null; const hotPx = uniform(new Vector2(1, 1));
  const star = (pl, len, turn, aspect) => {
    if (SR) return SR;
    SH = rtt(hdrOut(vec4(starHot(src, M[Math.min(3, N - 1)], uv(), hotPx, aoF), 1), P), 1, 1, P); SH.renderTarget.gsPart = 'bloom';
    SR = rtt(hdrOut(vec4(starNode(pl, SH, uv(), len, turn, aspect), 1), P), 1, 1, P); SR.renderTarget.gsPart = 'bloom';
    if (sizes) { const z = sizes[Math.min(1, N - 1)]; SH.setSize(...z); SR.setSize(...z); }
    return SR;
  };
  return {
    out,
    // (the second level grown back up: the softer bloom, read by v.flare's ghosts; hd3d.js FinalPass tBloom1)
    wide: Us[1] || M[1],
    streak, star,
    size(w, h, scale, light, streaks) {
      // Keep the targets and pipelines for the next burst, but skip the
      // pyramid when nothing uses bloom. Flare still needs its wide level.
      if (this.light !== light) {
        for (const n of nodes) n.autoUpdate = light;
        for (const n of Us) if (n) n.autoUpdate = light;
        this.light = light;
      }
      if (ST) ST.autoUpdate = streaks;
      if (this.key === `${w}x${h}x${scale}`) return;
      // the same sizes as FinalPass.setSize: the tier's scale, then halving
      let bw = Math.max(1, Math.round(w * scale)), bh = Math.max(1, Math.round(h * scale));
      const sz = [];
      for (let i = 0; i < N; i++) { sz.push([bw, bh]); bw = Math.max(1, bw >> 1); bh = Math.max(1, bh >> 1); }
      this.key = `${w}x${h}x${scale}`; sizes = sz; ST?.setSize(...sz[Math.min(2, N - 1)]); SR?.setSize(...sz[Math.min(1, N - 1)]); SH?.setSize(...sz[Math.min(1, N - 1)]);
      { const z = sz[Math.min(1, N - 1)]; hotPx.value.set(.25 / z[0], .25 / z[1]); }
      px[0].value.set(.5 / w, .5 / h);
      for (let i = 0; i < N; i++) { nodes[i].setSize(sz[i][0], sz[i][1]); if (i) px[i].value.set(1 / sz[i - 1][0], 1 / sz[i - 1][1]); }
      for (let i = 0; i < N - 1; i++) upPx[i].value.set(.5 / sz[i + 1][0], .5 / sz[i + 1][1]);
      for (let i = 1; i < N - 1; i++) Us[i].setSize(sz[i][0], sz[i][1]);
    },
    dispose() { for (const n of [...nodes, ...Us, ST, SR, SH]) n?.dispose(); },
  };
}
// How bright each part of the screen is on the whole, for the OLED dimming (hd3d.js FINAL_EFFECTS oled): the picture
// at a quarter and then a sixteenth of its size, each pixel the exact average of a 4 x 4 block (four bilinear reads
// between texels), so a big bright area reads bright and a small highlight hardly at all, and nothing flickers as
// things move. Two tiny passes (a sixteenth and a 256th of the pixels).
function bigChain(src, aoF, P = HALF4) {
  const px = [uniform(new Vector2(1, 1)), uniform(new Vector2(1, 1))], at = (t, p, x, y) => t.sample(uv().add(vec2(x, y).mul(p))).rgb;
  const box = (t, p, k) => at(t, p, -1, -1).add(at(t, p, 1, -1)).add(at(t, p, -1, 1)).add(at(t, p, 1, 1)).mul(k);
  const A = rtt(hdrOut(vec4(box(src, px[0], .25).mul(aoF), 1), P), 1, 1, P), B = rtt(hdrOut(vec4(box(A, px[1], .25), 1), P), 1, 1, P);
  A.renderTarget.gsPart = B.renderTarget.gsPart = 'effects';
  return {
    wide: B, soft: A,   // (A: also aiming's soft edges, hd3d.js FINAL_EFFECTS react)
    size(w, h, visible) {
      // RTTNode retains textureNeedsUpdate on creation and resize. Warm both
      // passes once, then refresh them only when this frame samples the blur.
      A.autoUpdate = B.autoUpdate = visible;
      if (this.key === `${w}x${h}`) return; this.key = `${w}x${h}`;
      const aw = Math.max(1, Math.ceil(w / 4)), ah = Math.max(1, Math.ceil(h / 4));
      A.setSize(aw, ah); B.setSize(Math.max(1, Math.ceil(aw / 4)), Math.max(1, Math.ceil(ah / 4)));
      px[0].value.set(1 / w, 1 / h); px[1].value.set(1 / aw, 1 / ah);
    },
    dispose() { A.dispose(); B.dispose(); },
  };
}

/* ---------- the screen effects ---------- */
// The last touches on the finished picture: vignette, film grain and the hurt flash. t moves the
// grain on; k is the grain's size (1: a pixel of the screen). The game on screen takes them as its finished
// picture is shown (GpuChain.show), so a still scene shown again without being drawn keeps its grain alive.
// v.film (hd3d.js FINAL_EFFECTS grain): the exposure's flicker, and grain that follows the brightness (gLum), comes in
// clumps of gSize drawn pixels and has a touch of colour (gCol); with no film look it is the fine grey grain as before.
const grainHash = p => fract(sin(dot(p, vec2(12.9898, 78.233))).mul(43758.5453));
function touches(U, col, t, k) {
  const d = screenUV.sub(.5), r2 = dot(d, d);
  const vg = U.vig.add(U.low.mul(U.beat.mul(.22).add(.38))).add(U.aimK.mul(.2));                    // (low health: closing in with a heartbeat; aiming: a little)
  col = col.mul(max(float(1).sub(vg.mul(smoothstep(.12, .62, r2.mul(1.6)))), 0));                    // vignette
  // Frame-wide uniforms, so pixels take the same branch. Ordinary grey
  // grain needs one hash instead of the four used for coloured film stock.
  const result = col.toVar();
  If(U.flick.notEqual(0), () => {
    result.mulAssign(float(1).add(grainHash(vec2(t.mul(3.1), 1.7)).sub(.5).mul(U.flick)));
  });
  If(U.grain.greaterThan(0), () => {
    const p = floor(vec2(screenCoordinate.x, screenSize.y.sub(screenCoordinate.y)).mul(k).div(U.gSize)).add(.5).add(t);
    const gl = clamp(dot(result, vec3(.2126, .7152, .0722)), 0, 1);
    const ga = U.grain.mul(mix(float(1), gl.mul(float(1).sub(gl)).mul(3.4).add(.45), U.gLum));
    const g = vec3(grainHash(p).sub(.5)).toVar();
    If(U.gCol.greaterThan(0), () => {
      g.assign(mix(g, vec3(grainHash(p.add(17.3)), grainHash(p.add(41.7)), grainHash(p.add(71.1))).sub(.5), U.gCol));
    });
    result.addAssign(g.mul(ga));
  });
  col = result;
  return mix(col, col.mul(vec3(1.25, .45, .4)).add(vec3(.12, 0, 0)), max(U.hurt, U.pain.mul(.8)).mul(smoothstep(.04, .4, r2)));   // hurt (and a hit's pulse)
}
// Snapdragon GSR 1 on WebGPU: sgsr.js's one pass (Qualcomm, BSD 3-Clause; the licence and what changed
// are in that file), written as TSL. The finished small picture is drawn at the render size, then this
// draws it at the screen's size: a 12-tap Lanczos-like filter on the edges with adaptive sharpening,
// the rest a plain bilinear read, alpha kept (AR draws over the camera). It works in WebGL's frame
// (rows counted from the bottom), as the shader was written, by turning the reads over.
function sgsr1Gpu(src) {
  const low = rtt(src, 1, 1, { depthBuffer: false, type: HalfFloatType }), vp = uniform(new Vector4(1, 1, 1, 1)); low.renderTarget.gsPart = 'finish';   // 1/w, 1/h, w, h of the small picture
  const node = Fn(() => {
    const H = int(vp.w), hi = ivec2(int(vp.z).sub(1), H.sub(1));
    const g = p => low.load(ivec2(p.x, H.sub(1).sub(p.y))).g;
    // textureGather(tex, coord, 1): the green of the 2 x 2 texels round coord, in gather order
    const gather = c => {
      const p = ivec2(floor(c.mul(vp.zw).sub(.5))), a = clamp(p, ivec2(0, 0), hi), b = clamp(p.add(1), ivec2(0, 0), hi);
      return vec4(g(ivec2(a.x, b.y)), g(b), g(ivec2(b.x, a.y)), g(a));
    };
    const lanczos = x => { const wA = x.sub(4), wB = x.mul(wA).sub(wA); return wB.mul(wA.mul(wA)); };
    const src0 = low.sample(screenUV), out = vec3(src0.rgb).toVar();
    const imgCoord = vec2(screenUV.x, float(1).sub(screenUV.y)).mul(vp.zw).add(vec2(-.5, .5)), pix = floor(imgCoord), pl = imgCoord.sub(pix);
    const coord = pix.mul(vp.xy).toVar(), left = gather(coord).toVar();
    const edgeVote = abs(left.z.sub(left.y)).add(abs(out.y.sub(left.y))).add(abs(out.y.sub(left.z)));
    If(edgeVote.greaterThan(8 / 255), () => {
      coord.assign(coord.add(vec2(vp.x, 0)));
      const right = gather(coord.add(vec2(vp.x, 0))).toVar();
      const u0 = gather(coord.add(vec2(0, vp.y.negate()))), u1 = gather(coord.add(vec2(0, vp.y)));
      const upDown = vec4(u0.w, u0.z, u1.y, u1.x).toVar();
      const mean = left.y.add(left.z).add(right.x).add(right.w).mul(.25);
      left.assign(left.sub(mean)); right.assign(right.sub(mean)); upDown.assign(upDown.sub(mean));
      const cw = out.y.sub(mean);
      const a4 = v => abs(v.x).add(abs(v.y)).add(abs(v.z)).add(abs(v.w));
      const std = float(2.181818).div(max(a4(left).add(a4(right)).add(a4(upDown)), 1e-5));
      const wy = (dx, dy, c) => { const w = lanczos(dx.mul(dx).add(dy.mul(dy)).mul(.55).add(clamp(abs(c).mul(std), 0, 1))); return vec2(w, w.mul(c)); };
      const X = pl.x, Y = pl.y;
      const aWY = wy(X, Y.add(1), upDown.x).add(wy(X.sub(1), Y.add(1), upDown.y)).add(wy(X.sub(1), Y.sub(2), upDown.z)).add(wy(X, Y.sub(2), upDown.w))
        .add(wy(X.add(1), Y.sub(1), left.x)).add(wy(X, Y.sub(1), left.y)).add(wy(X, Y, left.z)).add(wy(X.add(1), Y, left.w))
        .add(wy(X.sub(1), Y.sub(1), right.x)).add(wy(X.sub(2), Y.sub(1), right.y)).add(wy(X.sub(2), Y, right.z)).add(wy(X.sub(1), Y, right.w));
      const maxY = max(max(left.y, left.z), max(right.x, right.w)), minY = min(min(left.y, left.z), min(right.x, right.w));
      const finalY = clamp(aWY.y.div(aWY.x).mul(2), minY, maxY);   // edge sharpness 2
      out.assign(clamp(out.add(clamp(finalY.sub(cw), -23 / 255, 23 / 255)), 0, 1));   // (smooth high-contrast input)
    });
    return vec4(out, src0.a);
  })();
  return { node, size(w, h) { if (vp.value.z !== w || vp.value.w !== h) { low.setSize(w, h); vp.value.set(1 / w, 1 / h, w, h); } }, dispose() { low.dispose?.(); } };
}

// One chain per view (it draws that view's scene and camera). rebuild() when the shape changes (AO on
// or off, smoothing, see-through for AR); the numbers are uniforms set each frame.
// Snapdragon GSR 2 on WebGPU: the same two passes as sgsr2.js (Qualcomm, BSD 3-Clause; the licence and
// what changed are in that file), written as TSL. The finished small picture (fin) and the motion
// picture are drawn at the render size; the upscale is drawn at the screen's size into a history
// picture, which is copied to the screen and kept for next frame. Pictures here count rows from the
// top, so this is the shader's REQUEST_NDC_Y_UP variant, and WebGPU depth is already 0..1 like NDC z.
// mo (when the scene's pass writes them, hd3d-gpu-motion.js motionMRT): each pixel's own motion and the see-through mask.
// With them, things that move by themselves are followed (the shader's motion vector input; without, all
// motion comes from the depth and the camera's move, so moving things smear), and see-through things
// (sparks, smoke, glass) lean on the new frame instead of the history, so they leave no trails.
// tuned (the usual; HD.sgsrTune = false is Qualcomm's shader as it was, for comparing): two changes of
// ours to the upscale pass, each kept because it measured better (scripts/upscale-compare.cjs), and the
// same two as the WebGL version's (sgsr2.js):
// - the history is read sharply (hd3d-gpu-motion.js sharpAt: Catmull-Rom in 5 reads) where the shader read it
//   bilinearly. It is read again every frame the camera moves, and bilinear softens it a little each
//   time: with the camera moving the picture came out no closer to the full-size one than a plain stretch
// - a pixel that stays put settles: how long it has been left alone is kept in the history's alpha and
//   makes the history count for more there, up to S2_HOLD times, so a still picture shimmers less on
//   thin things and edges. Anything that moves, a cut or a see-through thing starts from the usual again
// (Tried and left out, each measured worse or no better: sharpening after the upscale, a colour box
// from 9 pixels in place of 5, and a looser colour box at full size.)
// SGSR 2's upscale maths, in half where the chip has it (half.js): Lanczos of the 5 nearest small pixels
// (S2_TAPS, the shader's order), a colour box from their mean and spread, the history clamped to it, then
// blended. so: this pixel's centre from the nearest small pixel's; hist: the history read at where this
// pixel was; m: the motion's length in pixels, the depth clip, the history's weight where nothing moved, a
// cut (1); see: see-through things (x: how much our hold and settling are off, and how much of the learned blend
// gives way to the hand-written one; y: the new frame counts for at least this); tuned: our two changes (sgsr2Gpu).
// Each step is the same as the TSL it was written from, in the same order (the build machine's pictures
// came out the same); only the smallest number divided by is bigger in half (HEPS).
const S2_TAPS = [[0, 1], [1, 0], [-1, 0], [0, 0], [0, -1]];
// GSSR's quick path for still pixels (Rob's pick 13 of 2026-11-15): their history is read once, not five times (hd3d-gpu-motion.js sharpStill). on: 0 for a test
export const QS = { on: uniform(1).setGroup(TSL.renderGroup) };
const S2_SIG = `(c0: vec3<f32>, c1: vec3<f32>, c2: vec3<f32>, c3: vec3<f32>, c4: vec3<f32>, so: vec2<f32>, hist: vec4<f32>, m: vec4<f32>, sr: vec2<f32>, see: vec2<f32>, tuned: f32, lockc: f32)`;
// (everything up to the blend: the same in the hand-written pass and the learned one)
const S2_HEAD = `  let mlen = hf(min(m.x, 1e4)); let df = hf(m.y); let start = hf(m.z); let reset = hf(m.w);
  let biasmax = hf(sr.x); let biasmin = max(hf(1.0), biasmax * hf(0.3) + hf(0.3));
  let kb = mix(biasmax, biasmin, df * hf(0.25)) * hf(0.5); let kb2 = kb * kb;
  let curve = mix(hf(-2.0), hf(-3.0), clamp(mlen * hf(0.02), hf(0.0), hf(1.0)));
  let s = hf2(so);
  var sw = hf(0.0); var scw = hf3(0.0); var bmin = hf3(c0); var bmax = hf3(c0); var sb = hf(0.0); var cen = hf3(0.0); var vr = hf3(0.0);
${S2_TAPS.map(([x, y], i) => `  { let c = hf3(c${i}); let o = s + hf2(${x.toFixed(1)}, ${y.toFixed(1)}); let dd = dot(o, o); let y = clamp(dd * kb2, hf(0.0), hf(1.0)) - hf(1.0);
    let w = (y * hf(0.75) + y * y) * (y * y); let bw = exp(dd * curve);
    sw += w; scw += c * w; bmin = min(bmin, c); bmax = max(bmax, c); sb += bw; cen += c * bw; vr += c * c * bw; }`).join('\n')}
  cen = cen / sb; vr = sqrt(abs(vr / sb - cen * cen));
  let upc = clamp(scw / sw, bmin - hf(0.075), bmax + hf(0.075)); let upw = sw * hf(${1 / 3});
  let hc = hf3(hist.rgb);
  var held = hf(1.0);
  if (tuned > 0.5) { held = min(clamp(hf(hist.a), hf(0.0), hf(1.0)) * hf(${(S2_HOLD - 1).toFixed(1)}) + hf(1.0), mix(hf(${S2_HOLD.toFixed(1)}), hf(1.0), max(hf(see.x), clamp(mlen * hf(10.0), hf(0.0), hf(1.0))))); }
  var base = held * (hf(1.0) - df);
  base = min(base, mix(base, upw * hf(10.0), clamp(mlen * hf(10.0), hf(0.0), hf(1.0))));
  base = min(base, mix(base, upw, clamp(mlen * hf(0.05), hf(0.0), hf(1.0))));
  let boxsize = mix(hf(sr.y), hf(1.0), max(df, clamp(mlen * hf(0.05), hf(0.0), hf(1.0))));
  let lo = max(bmin, cen - vr * boxsize); let hi = min(bmax, cen + vr * boxsize);
  let clamped = clamp(hc, lo, hi);
  let outside = any(lo > hc) || any(hc > hi);
  let lerpC = clamp(select(hf(1.0), max(start, hf(lockc)), outside), hf(0.0), hf(1.0));
  let h = mix(clamped, hc, lerpC);
  let ba = mix(min(base, hf(0.1)), base, lerpC);
  let own = upw / max(hf(HEPS), ba + upw);
  let a = max(clamp(own + reset, hf(0.0), hf(1.0)), hf(see.y));
`;
const S2_UP = halfFn('gsS2Up', `${S2_SIG} -> vec4<f32> {
${S2_HEAD}  var settled = hf(1.0);
  if (tuned > 0.5) { settled = select(clamp((held + upw - hf(1.0)) / hf(${(S2_HOLD - 1).toFixed(1)}), hf(0.0), hf(1.0)), hf(0.0), a > own + hf(1e-4)); }
  if (tuned > 1.5) { settled = settled * (hf(1.0) - df); }
  settled = settled * (hf(1.0) - hf(see.x));   // (nothing settles behind a see-through thing)
  return vec4<f32>(vec3<f32>(mix(h, upc, a)), f32(settled));
}`);
// GSSR's learned blend (gssr-net.js): the same maths up to the blend, then the network's seventeen inputs, the
// network, and its three corrections: to the hand-written new-frame weight, to how much of a history outside the
// colour box is kept as it is, and to the new frame's colour (towards the colour box's centre, smoother, or away
// from it, sharper). A pixel restarts its settling where the hand-written pass would (a cut, see-through)
// and where the network threw away more than half the history the hand-written pass kept (it saw a change).
// out: 'px' the pixel (rgb, settled); 0..7 the training numbers (scripts/gssr-train): the inputs four at a time,
// then (history, how much of it outside the box was kept), (clamped history, cut), (new frame's colour, own weight),
// the next four inputs, (the colour box's centre, the lock: x16).
const S2_FEAT = `  let spr = max(max(vr.x, vr.y), vr.z);
  let gap = max(max(lo - hc, hc - hi), hf3(0.0)); let outd = max(max(gap.x, gap.y), gap.z);
  let dif = abs(hc - upc); let difm = max(max(dif.x, dif.y), dif.z);
  let r6 = outd / (spr + hf(0.01)); let r7 = difm / (spr + hf(0.01));
  let x0 = log2(hf(1.0) + mlen) * hf(0.25); let x1 = df; let x2 = upw; let x3 = clamp(hf(hist.a), hf(0.0), hf(1.0));
  let x4 = hf(see.x) * hf(0.9); let x5 = spr / (spr + hf(0.03)); let x6 = r6 / (hf(1.0) + r6); let x7 = r7 / (hf(1.0) + r7);
  let x8 = dot(upc, hf3(${LUM_K.join(', ')})); let x9 = biasmax - hf(1.0); let x10 = clamp(own, hf(0.0), hf(1.0)); let x11 = start;
  let lk = hf3(${LUM_K.join(', ')}); let cl = dot(cen, lk);
  let r12 = (dot(upc, lk) - cl) / (spr + hf(0.01)); let r13 = (dot(hc, lk) - cl) / (spr + hf(0.01)); let r15 = dot(bmax - bmin, lk) / (spr + hf(0.01));
  let x12 = r12 / (hf(1.0) + abs(r12)); let x13 = r13 / (hf(1.0) + abs(r13)); let x14 = dot(s, s); let x15 = r15 / (hf(1.0) + r15);
  let x16 = clamp(hf(lockc), hf(0.0), hf(1.0));`;
const S2_PROBE = ['vec4<f32>(f32(x0), f32(x1), f32(x2), f32(x3))', 'vec4<f32>(f32(x4), f32(x5), f32(x6), f32(x7))', 'vec4<f32>(f32(x8), f32(x9), f32(x10), f32(x11))',
  'vec4<f32>(vec3<f32>(hc), f32(lerpC))', 'vec4<f32>(vec3<f32>(clamped), f32(reset))', 'vec4<f32>(vec3<f32>(upc), f32(own))',
  'vec4<f32>(f32(x12), f32(x13), f32(x14), f32(x15))', 'vec4<f32>(vec3<f32>(cen), f32(x16))'];
const S2_NETS = new Map();
function s2Net(net, out = 'px') {
  const k = net.id + ':' + out;
  if (!S2_NETS.has(k)) S2_NETS.set(k, halfFn(`gsS2Net${net.id}${out === 'px' ? '' : 'P' + out}`, `${S2_SIG} -> vec4<f32> {
${S2_HEAD}
${S2_FEAT}
${out === 'px' ? `${netText(net, 'wgsl')}
  let kc = clamp(z2, hf(-0.5), hf(1.0)); let cur = max(upc + (cen - upc) * kc, hf3(0.0));
  let ownc = clamp(own, hf(0.001), hf(0.999)); let lc = clamp(lerpC, hf(0.01), hf(0.99));
  let an = ownc / (ownc + (hf(1.0) - ownc) * exp(-z0)); let tn = lc / (lc + (hf(1.0) - lc) * exp(-z1));
  let hn = mix(clamped, hc, tn);
  let a2 = max(clamp(an + reset, hf(0.0), hf(1.0)), hf(see.y));
  let sv = clamp((held + upw - hf(1.0)) / hf(${(S2_HOLD - 1).toFixed(1)}), hf(0.0), hf(1.0));
  var settled = select(sv, hf(0.0), a > own + hf(1e-4) || an > own + (hf(1.0) - own) * hf(0.5));
  if (tuned > 1.5) { settled = settled * (hf(1.0) - df); }
  settled = settled * (hf(1.0) - hf(see.x));
  // (behind see-through things the network never learned: while the new frame was floored there its answer made no
  // difference, and left to itself it kept a moving pane's edge a frame late. There the hand-written blend stands,
  // but for where the new frame is floored (see.y: the network's own new frame, as it always was there))
  return vec4<f32>(vec3<f32>(mix(mix(hn, cur, a2), mix(h, upc, a), hf(see.x) * (hf(1.0) - hf(see.y) * hf(${(1 / .9).toFixed(4)})))), f32(settled));` : `  return ${S2_PROBE[out]};`}
}`));
  return S2_NETS.get(k);
}
{ const n = netFor(true); if (n) s2Net(n); }   // (the shipped network made at load, as S2_UP is, so the half-precision check builds it too)
// Render-target memory shared between passes that never overlap, as the big engines' render graphs alias the
// pictures a frame uses for a while and lets go of. The full-size steps after the scene pass (the volumetric
// mix, depth of field, motion blur, then the finishing pass under SGSR 2) each read the step just before them
// and nothing reads a step after the next one has, so each step from the third on is drawn into the picture of
// the step two back: two pictures for any number of steps. (three draws the pictures a pass reads in passes of
// their own, sent to the chip before it, so the step two back has always been read by then.) With depth of field
// and motion blur on, as Long Shadow has them, that is a full-size half-float picture less: 10 MB at 1080 x 2340
// on high. Not with a real lens (v.lens, pictures of its own) or gs.fx3d's screen effects (trails keep theirs
// from frame to frame). The chip's time by pass still goes to each step (partOf: the picture says whose pass it is
// as each is drawn). SHARE.on: HD.shareTargets !== false (hd3d.js); the chain is built again when it changes.
// (three draws an rtt() picture once a frame, and knows it has by the picture it draws into, updateReference: two
// steps drawing into one picture would be one step to it, and the second would not be drawn at all. So each step
// is known by itself.)
export const SHARE = { on: true };
function ownKey() { return this; }
function sharePictures(steps) {
  let n = 0;
  for (const t of steps) if (t.gsPartOwn === undefined) { const up = t.updateBefore; t.gsPartOwn = t.renderTarget.gsPart || null; t.gsStepOwn = t.renderTarget.gsStep; t.updateBefore = function (frame) { this.renderTarget.gsPart = this.gsPartOwn || undefined; this.renderTarget.gsStep = this.gsStepOwn; return up.call(this, frame); }; t.updateReference = ownKey; }
  for (let i = 2; i < steps.length; i++) {
    const b = steps[i], rt = steps[i - 2].renderTarget;
    if (b.renderTarget === rt) continue;
    if (b.renderTarget.texture.type !== rt.texture.type || b.renderTarget.texture.format !== rt.texture.format) continue;   // (a colour in 4 bytes and GSSR's four channels: not one picture)
    b.renderTarget.dispose(); b.renderTarget = rt; n++;
  }
  return n;
}
// net: GSSR's learned blend (gssr-net.js netFor), or null for the hand-written one
// shape (s2Shape): which of FSR 3.1's tricks the passes are built with. A trick that is off is left out of the
// shaders, not multiplied by nothing: as shipped (the flicker hold and the locks) the changes pass and the
// brightness history are one pass with two pictures where they were two, the changes picture is one number a
// pixel where it was four in two pictures, the motion pass reads last frame's depth nowhere and the upscale reads
// no patch averages. The sums are the same ones, so the picture is too (upscale-compare: the same scores to within a run's own spread); a switch that changes the shape (HD.sgsrFsr, the
// frame lab) builds the chain again.
// The first frame after a cut, smoothly (as sgsr2.js FIRST): Catmull-Rom over the small picture's 4 x 4 pixels round
// the place (J), held inside its middle four so its edges ring no further than they are. Only where the frame starts
// again (reset): the sixteen reads are skipped on every other frame.
function firstFrame(c, reset, low, J, rs) {
  return Fn(() => {
    const o = vec4(c).toVar();
    If(reset.greaterThan(.5), () => {
      const p = J.mul(rs).sub(.5), b = floor(p), f = p.sub(b), hi = ivec2(rs).sub(1), B = ivec2(b);
      const wt = t => [t.mul(t.mul(t.mul(-.5).add(1)).sub(.5)), t.mul(t).mul(t.mul(1.5).sub(2.5)).add(1), t.mul(t.mul(t.mul(-1.5).add(2)).add(.5)), t.mul(t).mul(t.mul(.5).sub(.5))];
      const wx = wt(f.x), wy = wt(f.y);
      let sum = vec3(0), lo = null, top = null;
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
        const v = low.load(clamp(B.add(ivec2(i - 1, j - 1)), ivec2(0, 0), hi)).rgb;
        sum = sum.add(v.mul(wx[i].mul(wy[j])));
        if ((i === 1 || i === 2) && (j === 1 || j === 2)) { lo = lo ? min(lo, v) : v; top = top ? max(top, v) : v; }
      }
      const cr = clamp(sum, lo, top);
      // (and the stairs along its edges smoothed, as sgsr2.js FIRST: the edge's way from the structure tensor of the
      // brightness slope over the 7 x 7 small pixels round the place, and the picture averaged along it 1.5 and 3 small
      // pixels each way, as much as the slope agrees with itself, cubed)
      const C = ivec2(floor(p.add(.5))), LW = vec3(.299, .587, .114), lum = q => dot(low.load(clamp(q, ivec2(0, 0), hi)).rgb, LW);
      const jxx = float(0).toVar(), jyy = float(0).toVar(), jxy = float(0).toVar();
      Loop(49, ({ i }) => {
        const dx = i.mod(7).sub(3), dy = i.div(7).sub(3), c = C.add(ivec2(dx, dy));
        const gx = lum(c.add(ivec2(1, 0))).sub(lum(c.sub(ivec2(1, 0)))).mul(.5), gy = lum(c.add(ivec2(0, 1))).sub(lum(c.sub(ivec2(0, 1)))).mul(.5);
        const wgt = exp(float(dx.mul(dx).add(dy.mul(dy))).div(-10.58));   // (sigma 2.3 small pixels)
        jxx.addAssign(wgt.mul(gx).mul(gx)); jyy.addAssign(wgt.mul(gy).mul(gy)); jxy.addAssign(wgt.mul(gx).mul(gy));
      });
      const tr = jxx.add(jyy), d = sqrt(jxx.sub(jyy).mul(jxx.sub(jyy)).add(jxy.mul(jxy).mul(4))), c2 = jxx.sub(jyy).div(max(d, 1e-9));
      const across = vec2(sqrt(max(c2.add(1).mul(.5), 0)), sign(jxy).mul(sqrt(max(float(1).sub(c2).mul(.5), 0)))), t = vec2(across.y.negate(), across.x);
      const coh = d.div(max(tr, 1e-9));
      const bl = q => { const Q = ivec2(floor(q)), fq = q.sub(floor(q)), at = (x, y) => low.load(clamp(Q.add(ivec2(x, y)), ivec2(0, 0), hi)).rgb;
        return mix(mix(at(0, 0), at(1, 0), fq.x), mix(at(0, 1), at(1, 1), fq.x), fq.y); };
      let acc = cr; for (const s of [-3, -1.5, 1.5, 3]) acc = acc.add(bl(p.add(t.mul(s))));
      const k = select(d.lessThan(1e-9), float(0), coh.mul(coh).mul(coh).mul(smoothstep(2e-4, 2e-3, tr)));
      o.assign(vec4(mix(cr, acc.div(5), k), o.a));
    });
    return o;
  })();
}
function sgsr2Gpu(fin, depthT, mo = null, tuned = true, net = null, shape = s2Shape()) {
  const disOn = tuned && shape[0] === '1', shadeOn = tuned && shape[1] === '1', flickOn = tuned && shape[2] === '1', full = disOn || shadeOn;
  // (the locks and the sharp history read, each on unless a test or the tour's GSSR runs switch it off to see what it costs)
  const lockOn = tuned && shape[3] === '1', sharpOn = tuned && shape[4] === '1', cutOn = tuned && shape[5] === '1';
  const U = { rs: uniform(new Vector2(1, 1)), os: uniform(new Vector2(1, 1)), jit: uniform(new Vector2()), sr: uniform(new Vector2(1, 1)),
    fov: uniform(1), minLerp: uniform(0), reset: uniform(1), c2p: uniform(new Matrix4()), jd: uniform(new Vector2()),
    nf: uniform(new Vector2(.1, 1000)), jm: uniform(new Vector2()), ortho: uniform(0), lockDec: uniform(.005), fsr: uniform(new Vector4(...FSR_X.slice(0, 4))), fsr2: uniform(new Vector4(...FSR_X.slice(4), 0)), cut: uniform(S2_CUT) };
  const low = rtt(fin, 1, 1, { depthBuffer: false }); low.renderTarget.gsPart = 'finish';   // (the finishing pass: hd3d.js gpuTime tells it apart from SGSR 2's own)
  // The cut check (sgsr2.js has the why and the numbers: CUT_GRID, CUT_GAP, S2_CUT, CUT_SPEND). Its answer is one
  // pixel, two pictures taking turns: x whether this frame is a cut, y what is left of the cuts it may still call,
  // z the share of the history that missed (tests read it), w the frames since the history last started again (S2_YOUNG). The passes read x where their corners are worked out,
  // three times a pass, not once a pixel.
  const CT = cutOn ? [0, 1].map(() => { const t = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter }); t.texture.name = 'cut check'; t.gsPart = 'upscale'; t.gsStep = 'cut'; return t; }) : null;
  let cc = 0;
  // (ctT: this frame's answer; ctP: last frame's; ctH: last frame's picture, the history: all three set as each frame draws)
  const ctT = CT ? texture(CT[0].texture) : null, ctP = CT ? texture(CT[1].texture) : null, ctH = CT ? texture(CT[0].texture) : null;
  // (and its three steps, as sgsr2.js: a pixel for each point, a 6 x 6 picture adding them up 8 x 8 at a time, and the
  // one pixel adding those: the one pixel going through all 2,304 points itself took 2.0 ms of the Fold's chip)
  const CP = CT ? [CUT_GRID, CUT_GRID / CUT_BLOCK].map(n => { const t = new RenderTarget(n, n, { type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter }); t.texture.name = 'cut check points'; t.gsPart = 'upscale'; t.gsStep = 'cut'; return t; }) : null;
  const cpT = CP ? texture(CP[0].texture) : null, csT = CP ? texture(CP[1].texture) : null;
  const ctMat = CT ? new NodeMaterial() : null, ptMat = CT ? new NodeMaterial() : null, smMat = CT ? new NodeMaterial() : null;
  const cutV = CT ? TSL.varying(ctT.load(ivec2(0, 0)).x, 'gsS2Cut') : null, ageV = CT ? TSL.varying(ctT.load(ivec2(0, 0)).w, 'gsS2Age') : null;
  // (a cut announced or seen: where the passes below ask whether the history starts again)
  const RESET = cutV ? max(U.reset, cutV) : U.reset;
  // at the render size, two of each taking turns as the history does: SD, how each small pixel changed since last
  // frame (x: the change in brightness where it came from, y: its sign, z: whether it flickers, w: its depth as a
  // distance from the camera, read by the next frame), with smaller copies (mipmaps) to read a patch's average;
  // LH, each small pixel's brightness in the last four frames
  // (full: with the disocclusion or the shading change on, the two as they are described. With the flicker hold
  // alone, FL: one picture of two taking turns, the brightness history and beside it whether the pixel flickers)
  const SD = full ? [0, 1].map(() => new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter })) : [];
  const LH = full ? [0, 1].map(() => new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })) : [];
  const FL = !full && flickOn ? [0, 1].map(() => { const t = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, count: 2 }); t.textures[1].format = RedFormat; t.textures[1].name = 'flicker'; return t; }) : [];
  for (const t of [...SD, ...LH, ...FL]) { t.gsPart = 'upscale'; t.gsStep = 'flicker'; }   // (hd3d.js gpuTime: the chip's time by pass, and by GSSR's own steps)
  let sc = 0;
  const prevD = full ? texture(SD[1].texture) : null, sdT = full ? texture(SD[0].texture) : FL.length ? texture(FL[0].textures[1]) : null, lhT = full ? texture(LH[1].texture) : FL.length ? texture(FL[1].texture) : null;
  const dist = d => select(U.ortho.greaterThan(.5), orthographicDepthToViewZ(d, U.nf.x, U.nf.y), perspectiveDepthToViewZ(d, U.nf.x, U.nf.y)).negate();
  // convert: motion back to last frame from the nearest depth and the camera's move, and the depth clip
  const conv = Fn(() => {
    const P = ivec2(screenCoordinate.xy), hi = ivec2(U.rs).sub(1);
    // (each of the 4 x 4 depths round the pixel read once: the nearest surface below is among them)
    const seen = new Map(), D = (x, y) => { const k = x + ',' + y; if (!seen.has(k)) seen.set(k, fwdDepth(depthT.load(clamp(P.add(ivec2(x, y)), ivec2(0, 0), hi)).x).toVar()); return seen.get(k); };
    // (D: 0 near, 1 far, as the comparisons below were written; raw() is that depth as the renderer keeps it, for the camera's own matrices: depth-gpu.js)
    const raw = fwdDepth;
    // textureGather's order round the 2 x 2 texels from o: (0,1) (1,1) (1,0) (0,0)
    const G = (ox, oy) => ({ x: D(ox, oy + 1), y: D(ox + 1, oy + 1), z: D(ox + 1, oy), w: D(ox, oy) });
    const bl = G(-1, -1), br = G(1, -1), tl = G(-1, 1), tr = G(1, 1);
    const min4 = g => min(min(g.y, g.x), min(g.z, g.w));
    const maxC = min(min(min(bl.z, br.w), tl.y), tr.x).toVar();
    const bl9 = min(tl.x, min(min(maxC, min4(bl)), br.x));
    const sep = float(1.37e-05).mul(U.fov).mul(length(U.rs)).mul(float(1).sub(maxC));
    const w = g => clamp(sep.div(abs(maxC.sub(min4(g))).add(1.19e-07)), 0, 1);
    const clip = select(maxC.lessThan(1 - 1e-5), clamp(float(1).sub(w(bl).add(w(br)).add(w(tl)).add(w(tr)).mul(.25)), 0, 1), float(0));
    const u = vec2(P).add(.5).div(U.rs), ndc = vec2(u.x.mul(2).sub(1), float(1).sub(u.y.mul(2)));
    const pre = U.c2p.mul(vec4(ndc, raw(bl9), 1)), camM = ndc.sub(pre.xy.div(pre.w));
    // the nearest surface in the 3 x 3 round it
    const at = (x, y) => clamp(P.add(ivec2(x, y)), ivec2(0, 0), hi);
    const near = ivec2(P).toVar(), nz = float(D(0, 0)).toVar();
    for (const [x, y] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
      const z = D(x, y); If(z.lessThan(nz), () => { nz.assign(z); near.assign(at(x, y)); });
    }
    let M = camM, rea = float(0);
    // with each thing's own motion: that of the nearest surface round it (edges move with what's in front), less the
    // change in jitter; where nothing was drawn (the sky), the camera's move
    // and the see-through mask: how much of the small pixel see-through things cover, in the lower half of the number
    // (0 .. .5), and 1 where it is covered whole (rain, snow, steam: marked userData.reactive, or anything thick
    // enough). The upscale pass reads this between small pixels: beside a whole streak it reads as part cover, which
    // is right (the streak has just arrived there or is about to), and a pane's cover never reads as whole
    if (mo) {
      M = select(nz.lessThan(1 - 1e-6), mo.vel.load(near).xy.sub(U.jd), camM);
      const c = mo.rea.load(P).x; rea = mix(c.mul(.5), 1, smoothstep(.85, .95, c));
    }
    // disocclusion (FSR 3.1's, ffx_fsr3upscaler_prepare_reactivity.h ComputeDisocclusions, read from last frame's
    // own depth where FSR builds it from this frame's): where last frame had something nearer at the place this
    // pixel came from, this surface was hidden behind it then, so the history there holds the thing in front
    if (!disOn) return vec4(M, clip, rea);
    const own = D(0, 0), pr = U.c2p.mul(vec4(ndc, raw(select(U.fsr.z.greaterThan(.5), own, nz)), 1)), want = dist(clamp(pr.z.div(pr.w), 0, 1));   // how far this surface was then, had it stood still
    // (last frame's pixels were drawn a jitter step apart from this frame's: read them where this one's point fell)
    const pu = vec2(u.x.sub(M.x.mul(.5)), u.y.add(M.y.mul(.5))), pp = pu.mul(U.rs).sub(.5).add(U.jm), b0 = ivec2(floor(pp)), fr = pp.sub(floor(pp));
    const K = float(1.37e-05).mul(length(U.rs.mul(.5)));
    let all = float(1), acc = float(0), ws = float(0);
    for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const q = b0.add(ivec2(ox, oy)), wt = (ox ? fr.x : float(1).sub(fr.x)).mul(oy ? fr.y : float(1).sub(fr.y));
      const use = wt.greaterThan(1e-3).and(q.x.greaterThanEqual(0)).and(q.y.greaterThanEqual(0)).and(q.x.lessThanEqual(hi.x)).and(q.y.lessThanEqual(hi.y));
      const was = prevD.load(clamp(q, ivec2(0, 0), hi)).w, diff = want.sub(was);
      all = all.mul(select(use.and(diff.lessThanEqual(1e-6)), float(0), float(1)));
      acc = acc.add(select(use, clamp(K.mul(max(want, was)).div(max(diff, 1e-6)), 0, 1).mul(wt), float(0))); ws = ws.add(select(use, wt, float(0)));
    }
    const dis = select(all.greaterThan(.5).and(ws.greaterThan(0)), clamp(float(1).sub(acc.div(max(ws, 1e-6))), 0, 1), float(0));
    // (experiments: U.fsr.x 0 SGSR 2's depth clip, 1 the larger of the two, 2 disocclusion alone)
    const df = select(U.fsr.x.lessThan(.5), clip, select(U.fsr.x.lessThan(1.5), max(clip, dis), dis));
    return vec4(M, df, rea);
  })();
  const mdc = rtt(conv, 1, 1, { depthBuffer: false }); mdc.renderTarget.gsPart = 'upscale'; mdc.renderTarget.gsStep = 'motion';
  if (ctMat) {
    ptMat.name = 'GSSR cut check points';
    ptMat.fragmentNode = Fn(() => {
      const hi = ivec2(U.rs).sub(1), q = screenCoordinate.xy.div(CUT_GRID), P = clamp(ivec2(q.mul(U.rs)), ivec2(0, 0), hi);
      const M = mdc.load(P).xy, pu = vec2(q.x.sub(M.x.mul(.5)), q.y.add(M.y.mul(.5)));
      const inside = pu.x.greaterThanEqual(0).and(pu.y.greaterThanEqual(0)).and(pu.x.lessThanEqual(1)).and(pu.y.lessThanEqual(1));
      const hc = ctH.sample(clamp(pu, 0, 1)).level(0).rgb;
      let lo = low.load(P).rgb, top = lo;
      for (const [x, y] of S2_TAPS) if (x || y) { const c = low.load(clamp(P.add(ivec2(x, y)), ivec2(0, 0), hi)).rgb; lo = min(lo, c); top = max(top, c); }
      const gap = max(max(lo.sub(hc), hc.sub(top)), vec3(0)), far = max(max(gap.x, gap.y), gap.z);
      return vec4(select(inside.and(far.greaterThan(CUT_GAP)), float(1), float(0)), select(inside, float(1), float(0)), 0, 1);
    })();
    smMat.name = 'GSSR cut check sums';
    smMat.fragmentNode = Fn(() => {
      const b = ivec2(screenCoordinate.xy).mul(CUT_BLOCK), sum = vec2(0).toVar();
      Loop(CUT_BLOCK * CUT_BLOCK, ({ i }) => { sum.addAssign(cpT.load(b.add(ivec2(i.mod(CUT_BLOCK), i.div(CUT_BLOCK)))).xy); });
      return vec4(sum.div(CUT_BLOCK * CUT_BLOCK), 0, 1);
    })();
    ctMat.name = 'GSSR cut check';
    ctMat.fragmentNode = Fn(() => {
      const N = CUT_GRID / CUT_BLOCK, sum = vec2(0).toVar();
      Loop(N * N, ({ i }) => { sum.addAssign(csT.load(ivec2(i.mod(N), i.div(N))).xy); });
      const miss = sum.x.mul(CUT_BLOCK * CUT_BLOCK), had = sum.y.mul(CUT_BLOCK * CUT_BLOCK);
      // (too few points with a history to go by, the camera turned right round: the motion says so itself, and those pixels start again anyway)
      const share = select(had.greaterThan(CUT_GRID * CUT_GRID * .1), miss.div(max(had, 1)), float(0)), spent = ctP.load(ivec2(0, 0)).y;
      // a cut where most of the history missed, unless the frame starts again anyway or the last cuts are too close behind
      const cut = share.greaterThan(U.cut).and(U.reset.lessThan(.5)).and(spent.lessThan(CUT_SPEND));
      return vec4(select(cut, float(1), float(0)), select(cut, spent.add(CUT_SPEND), max(spent.sub(1), 0)), share, select(cut.or(U.reset.greaterThan(.5)), float(0), min(ctP.load(ivec2(0, 0)).w.add(1), 64)));
    })();
  }
  // FSR 3.1's shading change and luma instability, at the render size (ffx_fsr3upscaler_shading_change_pyramid.h,
  // ffx_fsr3upscaler_luma_instability.h). Where this pixel came from last frame (its motion, and last frame's
  // pixels a jitter step apart: U.jm), as a place among last frame's small pixels
  const LUMV = vec3(.2126, .7152, .0722), lumOf = c => max(dot(c, LUMV), 1e-4);
  const cameFrom = Fn(() => {
    const P = ivec2(screenCoordinate.xy), M = mdc.load(P).xy;
    const pu = vec2(P).add(.5).div(U.rs).add(vec2(M.x.mul(-.5), M.y.mul(.5)));
    return vec4(pu.mul(U.rs).add(U.jm), select(pu.x.greaterThanEqual(0).and(pu.y.greaterThanEqual(0)).and(pu.x.lessThanEqual(1)).and(pu.y.lessThanEqual(1)).and(RESET.lessThan(.5)), float(1), float(0)), length(M.mul(.5).mul(vec2(3840, 2160))));
  });
  // LH: this frame's brightness, then last frame's three (read where this pixel came from)
  const lhMat = new NodeMaterial(); lhMat.name = 'GSSR brightness history';
  if (full) lhMat.fragmentNode = Fn(() => {
    const P = ivec2(screenCoordinate.xy), cf = cameFrom(), h = lhT.sample(cf.xy.div(U.rs)).mul(cf.z);
    return vec4(lumOf(low.load(P).rgb), h.x, h.y, h.z);
  })();
  // SD: the change in brightness, as the smallest difference between this frame's five pixels round here and
  // last frame's five round where it came from (a pixel stepping by a jitter step matches a neighbour: no change),
  // with its sign; whether it flickers (brighter, then darker, then brighter again: it matches one of the three
  // frames before last better than last frame's, on the same side); and this frame's depth for the next
  const sdMat = new NodeMaterial(); sdMat.name = 'GSSR changes';
  if (full) sdMat.fragmentNode = Fn(() => {
    const P = ivec2(screenCoordinate.xy), hi = ivec2(U.rs).sub(1), cf = cameFrom(), Q = ivec2(floor(cf.xy));
    const X = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]];
    const cur = X.map(([x, y]) => lumOf(low.load(clamp(P.add(ivec2(x, y)), ivec2(0, 0), hi)).rgb));
    const was = X.map(([x, y]) => max(lhT.load(clamp(Q.add(ivec2(x, y)), ivec2(0, 0), hi)).x, 1e-4));
    const rd = (a, b) => sign(a.sub(b)).mul(float(1).sub(min(a, b).div(max(a, b))));
    let best = rd(cur[0], was[0]);
    for (const a of cur) for (const b of was) { const d = rd(a, b); best = select(abs(d).lessThan(abs(best)), d, best); }
    const diff = best.mul(cf.z);
    // the flicker hold
    const Lc = cur[0], h = lhT.sample(cf.xy.div(U.rs)), mdm = (a, b) => min(a, b).div(max(max(a, b), 1e-6));
    const s0 = mdm(Lc, h.x), d0 = Lc.sub(h.x);
    let ms = s0;
    for (const k of ['y', 'z', 'w']) ms = select(sign(d0).equal(sign(Lc.sub(h[k]))), max(ms, mdm(Lc, h[k])), ms);
    const m = mdc.load(P), inst = select(ms.greaterThan(s0).and(s0.lessThan(1)).and(h.w.greaterThan(0)), float(1), float(0))
      .mul(cf.z).mul(float(1).sub(clamp(cf.w.div(20), 0, 1))).mul(float(1).sub(m.z)).mul(float(1).sub(clamp(m.w, 0, 1)));
    return vec4(diff, select(diff.equal(0), float(0), sign(diff)), inst, dist(depthT.load(P).x));
  })();
  // the flicker hold alone: the two passes above as one, with none of the change in brightness (ten reads and
  // twenty-five comparisons a pixel that only the shading change reads) and no depth kept (the disocclusion's)
  const flMat = FL.length ? new NodeMaterial() : null;
  if (flMat) {
    // (made here as they are, no Fn: the two pictures share what they read)
    const P = ivec2(screenCoordinate.xy), cf = cameFrom(), h = lhT.sample(cf.xy.div(U.rs)), Lc = lumOf(low.load(P).rgb), mdm = (a, b) => min(a, b).div(max(max(a, b), 1e-6));
    const s0 = mdm(Lc, h.x), d0 = Lc.sub(h.x);
    let ms = s0;
    for (const k of ['y', 'z', 'w']) ms = select(sign(d0).equal(sign(Lc.sub(h[k]))), max(ms, mdm(Lc, h[k])), ms);
    const m = mdc.load(P), inst = select(ms.greaterThan(s0).and(s0.lessThan(1)).and(h.w.greaterThan(0)), float(1), float(0))
      .mul(cf.z).mul(float(1).sub(clamp(cf.w.div(20), 0, 1))).mul(float(1).sub(m.z)).mul(float(1).sub(clamp(m.w, 0, 1)));
    const hk = h.mul(cf.z);
    flMat.name = 'GSSR flicker'; flMat.fragmentNode = new OutputStructNode(vec4(Lc, hk.x, hk.y, hk.z), vec4(inst, 0, 0, 1));
  }
  // two history pictures taking turns: this frame's upscale is drawn into one while it reads last
  // frame's from the other. (Copying into a single history picture broke after a resize, like
  // unfolding a Fold: a picture that is only copied into keeps its old size on the GPU.)
  // Each has a second picture: the lock of each pixel (FSR 3.1's: a thin thing found here stays held; none with the locks off)
  const H2 = [0, 1].map(() => { const t = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, count: lockOn ? 2 : 1 }); if (lockOn) { t.textures[1].format = RedFormat; t.textures[1].name = 'lock'; } t.gsPart = 'upscale'; t.gsStep = 'blend'; return t; });
  let cur = 0, fresh = true;   // fresh: nothing drawn yet, so the first frame starts the history (as after a cut)
  const histT = texture(H2[1].texture), outT = texture(H2[0].texture), lockT = lockOn ? texture(H2[1].textures[1]) : null;
  // upscale: Lanczos of the 5 nearest small pixels, a colour box, history clamped to it, then blended
  const half = halfWanted();
  // the pass's inputs and this frame's locks, made here as they are (no Fn: its body would only run when the
  // material is built, after the lock picture's node was wanted)
  const inputs = () => {
    let lockOut = float(0);
    const H = screenUV, J = clamp(H.add(U.jit.div(U.rs)), 0, 1), IP = ivec2(J.mul(U.rs)), hi = ivec2(U.rs).sub(1);
    const mda = mdc.sample(J), M = mda.xy;
    // see-through things (the mask as the convert step leaves it: the cover halved, or 1 for whole): our hold, locks
    // and settling are off behind them, as for anything that moves (seeOff), and the new frame counts for most (see)
    // only where they are whole (rain and steam, marked userData.reactive) or, below, on the frame one arrives over a
    // settled pixel (nothing settles behind one, so a settled history is of the place without it). A floor on the
    // new frame wherever they covered a tenth or more threw the history away behind every pane, water and puff of
    // smoke, every frame: what showed through was drawn jagged and shimmered (scripts/upscale-compare.cjs pane-moves)
    const seeOff = mo ? smoothstep(.05, .3, mda.w) : float(0), see = mo ? smoothstep(.5, .7, mda.w).mul(.9) : float(0);
    // shading change (FSR 3.1's): where a patch of the picture as a whole grew brighter or darker since last frame
    // (a shadow or a light moving over it, something moving that has no motion of its own), the most of three
    // patch sizes; counted as somewhere uncovered: the history there is no good
    let df = mda.z;
    if (shadeOn) { let shc = float(0); for (const k of [1, 2, 3]) { const v = sdT.sample(J).level(k); shc = max(shc, abs(v.x.mul(v.y))); } df = max(mda.z, clamp(shc.mul(U.fsr2.x), 0, 1)); }
    // (a young history counts as part uncovered: sgsr2.js S2_YOUNG; the frames since it started again are the cut check's w)
    if (ageV && tuned) df = max(df, clamp(float(1).sub(ageV.mul(S2_YOUNG)), 0, 1));
    // (whether the pixel flickers: the changes picture's z, or the flicker picture's one number)
    const inst = full && flickOn ? sdT.sample(J).level(0).z.mul(U.fsr2.y).mul(float(1).sub(df)) : FL.length ? sdT.sample(J).level(0).x.mul(U.fsr2.y).mul(float(1).sub(df)) : float(0);
    const pu = vec2(M.x.mul(-.5).add(H.x), M.y.mul(.5).add(H.y)), prevUV = clamp(pu, 0, 1);
    // (a pixel that hasn't moved, as everywhere still under a still camera, reads its history once: hd3d-gpu-motion.js sharpStill;
    // QS.on false reads it the long way everywhere, for a test)
    const mlen = length(M.mul(U.os)), quick = select(mlen.lessThan(1e-3), QS.on, float(0));
    const hist = sharpOn ? sharpStill(histT, prevUV, quick, half) : histT.sample(prevUV);
    const start = select(abs(M.x).add(abs(M.y)).greaterThan(1e-6), float(0), U.minLerp);
    // where this pixel's centre falls among the small pixels (full precision: a place on the screen), the
    // five nearest small pixels, and the rest of the pass's maths in half where the chip has it (S2_UP)
    const so = vec2(IP).add(.5).sub(U.jit).sub(H.mul(U.rs));
    const L = (x, y) => low.load(clamp(IP.add(ivec2(x, y)), ivec2(0, 0), hi)).rgb;
    // (arrived: the history is more settled than it could be had the thing been there last frame, when its settled
    // count would have been cut to 1 - seeOff at most)
    const arrive = mo ? smoothstep(.05, .5, seeOff).mul(smoothstep(0, .2, hist.a.sub(float(1).sub(seeOff)))).mul(.9) : float(0);
    const args = { so, hist, m: vec4(mlen, df, start, RESET), sr: U.sr, see: vec2(seeOff, max(see, arrive)), tuned: tuned ? float(1).add(U.fsr.w) : float(0), lockc: float(0) };
    S2_TAPS.forEach(([x, y], i) => { args['c' + i] = L(x, y); });
    // (the locks off: the flicker hold alone holds a pixel, and no thin thing is looked for)
    if (tuned && !lockOn) args.lockc = inst.mul(select(U.fsr2.z.greaterThan(.5), smoothstep(.25, .5, hist.a), float(1)));
    if (lockOn) {
      // locks (FSR 3.1's, ffx_fsr3upscaler_accumulate.h UpdateLockStatus): a pixel of a thin thing (a ridge in
      // brightness one small pixel wide: ComputeThinFeatureConfidence) gains a lock; while it holds, the
      // history there is kept even where this frame's few pixels missed the thin thing. A lock wears off
      // slowly, and at once where something uncovers the place or it is see-through
      const inside = pu.x.greaterThanEqual(0).and(pu.y.greaterThanEqual(0)).and(pu.x.lessThanEqual(1)).and(pu.y.lessThanEqual(1));
      const was = select(inside.and(RESET.lessThan(.5)), lockT.sample(prevUV).x, float(0));
      const dec = max(seeOff, df), held = max(was.sub(dec.mul(2)), 0);
      // (the flicker hold only where the pixel has settled, as FSR's only where it has gathered a few frames: not
      // just behind something moving)
      args.lockc = max(clamp(held.sub(1), 0, 1).mul(U.fsr.y), inst.mul(select(U.fsr2.z.greaterThan(.5), smoothstep(.25, .5, hist.a), float(1))));
      const lum = c => dot(c, vec3(.2126, .7152, .0722));
      const O = [[0, 0], [-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
      const Y = O.map(([x, y]) => { const i = S2_TAPS.findIndex(t => t[0] === x && t[1] === y); return lum(i >= 0 ? args['c' + i] : L(x, y)); });
      let lo = Y[0], hi2 = Y[0]; for (const y of Y.slice(1)) { lo = min(lo, y); hi2 = max(hi2, y); }
      const rng = max(hi2.sub(lo), 1e-6);
      const sim = Y.map((y, i) => i ? abs(y.sub(Y[0])).div(rng).lessThan(.9) : null);
      let dLo = float(1e9), dHi = float(0);
      for (let i = 1; i < 9; i++) { dLo = select(sim[i], dLo, min(dLo, Y[i])); dHi = select(sim[i], dHi, max(dHi, Y[i])); }
      const ridge = Y[0].greaterThan(dHi).or(Y[0].lessThan(dLo));
      const quad = (a, b, c) => sim[a].and(sim[b]).and(sim[c]);
      const flat = quad(1, 2, 4).or(quad(2, 3, 5)).or(quad(4, 6, 7)).or(quad(5, 7, 8));
      const thin = select(ridge.and(flat.not()), float(1).sub(lo.div(max(hi2, 1e-6))), float(0));
      // the lock goes on the screen pixel this frame's small pixel landed in (FSR: ComputeHrPosFromLrPos)
      const here = abs(so.x).lessThanEqual(U.rs.x.div(U.os.x).mul(.5)).and(abs(so.y).lessThanEqual(U.rs.y.div(U.os.y).mul(.5)));
      const add = select(here, thin, float(0)).mul(float(1).sub(seeOff));
      lockOut = max(min(held.add(add), 2).sub(U.lockDec.mul(float(1).sub(dec))), 0).mul(U.fsr.y);
    }
    return { args, lock: lockOut, J };
  };
  const I = inputs();
  // the hand-written blend (S2_UP) or the learned one (s2Net)
  let upscale = net ? s2Net(net)(I.args, half) : S2_UP(I.args, half);
  // the first frame after a cut (announced, or seen by the cut check) has no history to gather from: the pass's own five
  // small pixels around each screen pixel drew it blocky. It is drawn smoothly instead (FIRST: sgsr2.js has the why)
  if (tuned) upscale = firstFrame(upscale, RESET, low, I.J, U.rs);
  const both = c => lockOn ? new OutputStructNode(c, vec4(I.lock, 0, 0, 1)) : c;   // (the picture, and the locks beside it where they are on)
  const upMat = new NodeMaterial(); upMat.fragmentNode = both(upscale); upMat.name = 'SGSR2';
  // Beside the learned blend, the hand-written one from the same inputs into the same pictures (light: hd3d.js asks
  // for it once a game has had to step its final picture down: the network is some 500 multiply-adds for every pixel
  // of that picture, on top of the pass's own sums). Picked frame by frame, so nothing is built again mid-round.
  const upLight = net ? new NodeMaterial() : null;
  if (upLight) { upLight.fragmentNode = both(S2_UP(I.args, half)); upLight.name = 'SGSR2 hand'; }
  const qLight = upLight ? new QuadMesh(upLight) : null; let warmed = false;
  const cpMat = new NodeMaterial(); cpMat.fragmentNode = vec4(outT.sample(screenUV).rgb, 1); cpMat.name = 'SGSR2 out';
  const qUp = new QuadMesh(upMat), qCp = new QuadMesh(cpMat), qSd = new QuadMesh(sdMat), qLh = new QuadMesh(lhMat), qFl = flMat ? new QuadMesh(flMat) : null, qCt = ctMat ? new QuadMesh(ctMat) : null, qPt = ptMat ? new QuadMesh(ptMat) : null, qSm = smMat ? new QuadMesh(smMat) : null;
  // the training numbers (scripts/gssr-train): drawn after each upscale while asked for, from the same inputs
  // (in full: the network's inputs as the learned pass has them, with or without a network running)
  let probe = null;
  const probeDraw = r => {
    if (!probe) return;
    if (!probe.q) {
      const n = net || { id: 'probe', layers: [] };
      probe.q = S2_PROBE.map((_, k) => { const m = new NodeMaterial(); m.fragmentNode = s2Net(n, k)(I.args, false); m.name = 'GSSR probe ' + k; return new QuadMesh(m); });
    }
    const w = H2[0].width, h = H2[0].height;
    probe.t ||= probe.q.map(() => new RenderTarget(1, 1, { type: FloatType, depthBuffer: false }));
    probe.t.forEach((t, k) => { if (t.width !== w || t.height !== h) t.setSize(w, h); r.setRenderTarget(t); probe.q[k].render(r); });
  };
  return {
    U, key: '', low, shape,
    /** Draw with the hand-written blend where this was built with the learned one (the same history carries on). */
    light: false,
    /** Training (scripts/gssr-train): on, each upscale also draws the network's numbers for every pixel; read() gives them. */
    get probe() { return !!probe; },
    set probe(on) { if (!on && probe) { probe.q?.forEach(q => q.material.dispose()); probe.t?.forEach(t => t.dispose()); } probe = on ? probe || {} : null; },
    /** The last upscale's numbers: { w, h, parts: [8 x Float32Array of w x h x 4], out: the picture it drew (Uint16Array, half floats) }. */
    async read(r) {
      const t = probe?.t; if (!t) return null;
      const parts = []; for (const x of t) parts.push(await r.readRenderTargetPixelsAsync(x, 0, 0, x.width, x.height));
      const o = H2[1 - cur];   // (render() has turned: this frame's picture is the one it reads from next)
      return { w: o.width, h: o.height, parts, out: await r.readRenderTargetPixelsAsync(o, 0, 0, o.width, o.height, 0) };
    },
    size(pw, ph, fw, fh) {
      const k = `${pw}x${ph}>${fw}x${fh}`; if (k === this.key) return; this.key = k;
      low.setSize(pw, ph); mdc.setSize(pw, ph); for (const t of [...SD, ...LH, ...FL]) t.setSize(pw, ph); for (const t of H2) t.setSize(fw, fh);
    },
    set(f) {
      U.rs.value.copy(f.renderSize); U.os.value.copy(f.outputSize); U.jit.value.copy(f.jitter); U.sr.value.copy(f.scaleRatio);
      U.fov.value = f.fovH; U.minLerp.value = f.minLerp; U.reset.value = fresh ? 1 : f.reset; fresh = false; U.c2p.value.copy(f.clipToPrevClip);
      if (f.jd) U.jd.value.set(f.jd[0], f.jd[1]);
      U.nf.value.set(f.near, f.far); U.jm.value.copy(f.jitterMove); U.ortho.value = f.ortho ? 1 : 0; U.lockDec.value = .1 / f.jitters;
      // (Qualcomm's shader as it was: none of FSR 3.1's tricks either)
      if (!tuned) { U.fsr.value.set(0, 0, 0, 0); U.fsr2.value.set(0, 0, 0, 0); }
      else { const x = f.fsr || FSR_X; U.fsr.value.set(x[0], x[1], x[2] || 0, x[3] || 0); U.fsr2.value.set(x[4] || 0, x[5] || 0, x[6] || 0, 0); }
    },
    // draw (the scene and the small finished picture are drawn on the way, by the nodes the upscale reads);
    // show = false leaves the screen alone (the game on screen is shown by the chain's own copy: GpuChain.show)
    render(r, show = true) {
      const tm = r.toneMapping, cs = r.outputColorSpace; r.toneMapping = NoToneMapping; r.outputColorSpace = LinearSRGBColorSpace;
      try {
        const into = H2[cur], from = H2[1 - cur]; histT.value = from.texture; if (lockT) lockT.value = from.textures[1]; outT.value = into.texture;
        // (the cut check first: the passes after it go by its answer)
        if (qCt) { ctH.value = from.texture; r.setRenderTarget(CP[0]); qPt.render(r); r.setRenderTarget(CP[1]); qSm.render(r); ctP.value = CT[1 - cc].texture; r.setRenderTarget(CT[cc]); qCt.render(r); ctT.value = CT[cc].texture; cc = 1 - cc; }
        if (full) {
          prevD.value = SD[1 - sc].texture; sdT.value = SD[sc].texture; lhT.value = LH[1 - sc].texture;
          SD[sc].texture.generateMipmaps = U.fsr2.value.x > 0;   // (the smaller copies: only for the shading change)
          r.setRenderTarget(SD[sc]); qSd.render(r);   // (the small finished picture and the motion are drawn on the way)
          r.setRenderTarget(LH[sc]); qLh.render(r);
        } else if (qFl) { lhT.value = FL[1 - sc].texture; sdT.value = FL[sc].textures[1]; r.setRenderTarget(FL[sc]); qFl.render(r); }
        const q = this.light && qLight ? qLight : qUp;
        // (the first frame, under the loading screen, draws the other blend first: its shader is made then, not at the switch)
        if (qLight && !warmed) { warmed = true; r.setRenderTarget(into); (q === qUp ? qLight : qUp).render(r); }
        r.setRenderTarget(into); q.render(r);
        probeDraw(r);
        sc = 1 - sc;
        r.setRenderTarget(null); if (show) qCp.render(r);
        cur = 1 - cur;
      } finally { r.toneMapping = tm; r.outputColorSpace = cs; }
    },
    /** The picture the last render() made (it stays until the render after next: the two take turns). */
    last() { return H2[1 - cur].texture; },
    /** The picture the render before that made (it stays until the next render draws over it). */
    before() { return H2[cur].texture; },
    /** Tests: the cut check's last answer: { share: how much of the history missed the new frame (0..1), cut: whether the frame started again for it }, or null with the check off. */
    async cutRead(r) {
      if (!CT) return null;
      const a = await r.readRenderTargetPixelsAsync(CT[1 - cc], 0, 0, 1, 1);
      return { share: fromHalf(a[2]), cut: fromHalf(a[0]) > .5 };
    },
    dispose() { low.dispose(); mdc.dispose(); for (const t of H2) t.dispose(); for (const t of [...SD, ...LH, ...FL]) t.dispose(); CT?.forEach(t => t.dispose()); CP?.forEach(t => t.dispose()); ptMat?.dispose(); smMat?.dispose(); upMat.dispose(); upLight?.dispose(); cpMat.dispose(); sdMat.dispose(); lhMat.dispose(); flMat?.dispose(); ctMat?.dispose(); this.probe = false; },
  };
}

// The grade (v.grade: saturation, contrast round mid grey, shadow and highlight tints) and the sun's glare
// (v.glare: a soft disc, a halo and two ghosts across the middle of the screen), in half where the chip has
// it (half.js). The same steps as the TSL they were written from. In half a colour can be at most 65,504, and
// contrast raises it to a power, so the grade works on the colour held to 180 (far past white: tone
// mapping makes anything over about 20 white anyway); the picture itself and the glare added to it stay full.
const GRADE = halfFn('gsGrade', `(col: vec3<f32>, sat: f32, con: f32, lo: vec3<f32>, hi: vec3<f32>, on: f32, uv: vec2<f32>, su: vec2<f32>, aspect: f32, seen: f32, sunCol: vec3<f32>, glare: f32) -> vec3<f32> {
  var out = col;
  if (on > 0.0) {
    let c = hf3(min(col, vec3<f32>(180.0))); let l = dot(c, hf3(${LUM_K.join(', ')}));
    var g = max(mix(hf3(l), c, hf(sat)), hf3(0.0));
    g = pow(g / hf(0.18) + hf(1e-5), hf3(hf(con))) * hf(0.18);
    g = g * mix(hf3(lo), hf3(hi), smoothstep(hf(0.15), hf(0.85), clamp(log2(max(l, hf(0.0)) / hf(0.18) + hf(1e-4)) * hf(0.16) + hf(0.5), hf(0.0), hf(1.0))));
    out = mix(col, vec3<f32>(g), on);
  }
  if (glare <= 0.0 || seen <= 0.0) { return out; }
  let asp = hf2(hf(aspect), hf(1.0)); let s = hf2(su); let u = hf2(uv); let q = (u - s) * asp;
  let g1 = (u - (hf2(0.5) - (s - hf2(0.5)) * hf(0.55))) * asp; let g2 = (u - (hf2(0.5) - (s - hf2(0.5)) * hf(1.3))) * asp;
  let gl = exp(dot(q, q) * hf(-14.0)) * hf(0.5) + exp(length(q) * hf(-6.0)) * hf(0.22) + (hf(1.0) - smoothstep(hf(0.045), hf(0.06), length(g1))) * hf(0.05) + (hf(1.0) - smoothstep(hf(0.08), hf(0.1), length(g2))) * hf(0.035);
  return out + sunCol * f32(gl) * glare * seen;
}`);

// volumetric light's stand-in shadow map while the light has none (its numbers say so: never read)
const NO_LUT = new Data3DTexture(new Uint8Array(32).fill(255), 2, 2, 2); NO_LUT.needsUpdate = true;
const NO_SHADOW = new DepthTexture(1, 1); NO_SHADOW.compareFunction = LessEqualCompare;

// Ambient occlusion on the light that bounces only (the engines review, option 1, 2026-11-13). The chain used to
// multiply the whole lit picture by the occlusion, sunlight, lamps and highlights included, which reads as dirt in
// sunlit corners. Filament, Godot, Bevy and Unity lay it on the bounced light alone (the sky's and the room's), and
// three's lighting already does that with any occlusion a material is given: the light from around by it, the
// reflections by an amount that follows roughness and the angle (specular occlusion, Lagarde's). So each solid
// thing's own shading is handed the occlusion here, as three's GTAO example does with builtinAOContext, but without
// the extra pass that example draws first (every thing drawn twice): it reads the occlusion the chain worked out last
// frame, at the point where this one was then on screen, and keeps only what was at the same distance (four texels,
// each weighed by how near it is and dropped if it was something else then: an edge, a thing that has moved, what has
// just come out from behind). Where nothing fits (just come into view, a cut, the first frame) the point takes none
// for a frame. Bright surfaces take less (multi-bounce, Jimenez et al. 2016: light bounces inside a corner off a white
// wall more than off a black one). What the ambient occlusion picture itself is and how it is smoothed don't change.
// It is hooked into the renderer's own context once (aoInShading, from gpu.js as the renderer starts), not into the scene
// pass's: three keeps each thing's shader by the context it was built in, and a context of the pass's own made every
// material build a second shader for each view, and again whenever the chain was built anew (a quality step). What
// changes from frame to frame and view to view is in three's per-render group (sent again for every render, things that
// haven't changed included), and every view copies its last picture into one shared texture before its scene is drawn
// (GpuChain.aoScene): a texture bound to a thing stays bound until the thing or its material changes.
// AOB.k: the strength, 0 outside a view's scene pass (cube cameras, cards, other views' passes: no occlusion, no reads);
// prevV, prevP: the view's camera when its last picture was drawn (jitter and all); size: that picture's size in texels
// (the shared texture only grows); rt: the shared texture, red the occlusion and green the point's distance from the camera.
const AOB = { k: uniform(0).setGroup(TSL.renderGroup), prevV: uniform(new Matrix4()).setGroup(TSL.renderGroup), prevP: uniform(new Matrix4()).setGroup(TSL.renderGroup), size: uniform(new Vector2(1, 1)).setGroup(TSL.renderGroup), rt: null };
/** Ambient occlusion in each solid thing's own shading (see above). Once per WebGPU renderer, before anything is drawn (gpu.js). */
export function aoInShading(r) {
  AOB.rt ||= new RenderTarget(1, 1, { type: HalfFloatType, format: RGFormat, depthBuffer: false });
  AOB.rt.texture.name = 'Ambient occlusion, last frame';
  const T = texture(AOB.rt.texture), back = Fn(() => {
    const a = float(1).toVar();
    If(AOB.k.greaterThan(0), () => {
      const sz = AOB.size;
      const pv = AOB.prevV.mul(vec4(positionWorld, 1)).toConst(), pc = AOB.prevP.mul(pv).toConst(), was = pv.z.negate().toConst();
      const q = pc.xy.div(max(abs(pc.w), 1e-6)).mul(vec2(.5, -.5)).add(.5).toConst();
      const p = q.mul(sz).sub(.5).toConst(), b = floor(p).toConst(), f = p.sub(b).toConst();
      const sum = float(0).toVar(), ws = float(0).toVar(), tol = was.mul(.06).add(.05).toConst();
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const t = T.load(ivec2(clamp(b.add(vec2(i, j)), vec2(0), sz.sub(1)))).toConst();
        const w = (i ? f.x : f.x.oneMinus()).mul(j ? f.y : f.y.oneMinus()).mul(select(abs(t.g.sub(was)).lessThan(tol), float(1), float(0)));
        sum.addAssign(t.r.mul(w)); ws.addAssign(w);
      }
      const seen = pc.w.greaterThan(0).and(q.x.greaterThanEqual(0)).and(q.x.lessThanEqual(1)).and(q.y.greaterThanEqual(0)).and(q.y.lessThanEqual(1)).and(ws.greaterThan(.02));
      const o = clamp(sum.div(max(ws, 1e-4)), 0, 1).toConst();
      const alb = clamp(dot(diffuseColor.rgb, LUM), 0, 1).toConst();
      const mb = max(o, o.mul(alb.mul(2.0404).sub(.3324)).add(alb.mul(-4.7951).add(.6417)).mul(o).add(alb.mul(2.7552).add(.6903)).mul(o));
      a.assign(select(seen, mix(float(1), clamp(mb, 0, 1), AOB.k), float(1)));
    });
    return a;
  });
  // (see-through things, cut-out leaves and anything marked noAO take none, as the chain's mask leaves them out)
  r.contextNode.value.getAO = (input, builder) => {
    const m = builder.material;
    // (nor a shadow map's pass: it draws depth alone, and the occlusion only made each caster's shadow shader its own text)
    if (!m || m.isShadowPassMaterial === true || m.transparent === true || seeThrough(m) || m.mrtNode instanceof SoftMRT) return input;
    const a = back();
    return input !== null ? input.mul(a) : a;
  };
}
// One shadow shader for the casters whose look can't cut holes in their shadow. three draws a caster into a shadow map with
// one material of its own, and gives it the caster's look when the caster has a map or a colour node: the look's alpha, to
// cut out leaves and fences. Into a map that holds depth alone (SHADOW_DEPTH) that alpha is only read when the caster cuts
// holes by it (alphaTest, alpha hashing, a mask, or a look that throws pixels away and says so: m.gsShadowHoles, a car's
// holed pane); for every other caster the look's whole colour code was written into its
// shadow shader and thrown away there, and each look made a shadow shader of its own: Solis Bay compiled 31 different
// shadow shaders, most with 5 to 14 pictures read for nothing. Such a caster now draws its shadow with three's own plain
// shadow material: the same depth, and the same shader for every caster that moves its points the same way.
// HD.shadowLook = true (before the shaders are built) gives every caster its look again, to compare.
export const SHADOW_LOOK = { on: false };
export function plainShadows(r) {
  const get = r?._getShadowNodes;
  if (typeof get !== 'function' || r.gsPlainShadows) return;
  r.gsPlainShadows = true;
  const shadows = new WeakMap();
  r._getShadowNodes = function (m) {
    const c = get.call(this, m), t = this.getRenderTarget();
    if (SHADOW_LOOK.on || c.colorNode === null || this.shadowMap.transmitted === true || !t || t.textures?.length !== 0) return c;
    if (m.alphaTest > 0 || m.alphaHash === true || m.alphaToCoverage === true || m.maskNode?.isNode || m.maskShadowNode?.isNode || m.castShadowNode?.isNode || m.gsShadowHoles === true) return c;
    let p = shadows.get(c); if (!p) shadows.set(c, p = { colorNode: null, depthNode: c.depthNode, positionNode: c.positionNode });
    return p;
  };
}
/* ---------- light carried on under real skin (screen-space subsurface scattering) ---------- */
// Light goes into skin and comes out a little way off, red furthest: millimetres. FleshModel's pre-integrated term gives that at a
// light's edge, where the surface turns; what it can't give is the light carried across what is small and flat: the pores and fine
// lines lit in each pixel's own light, a shadow's edge hard where it falls across a cheek, the light under a nose or round a lip. So,
// as the films' and the big engines' skin does (Jimenez and others, "Separable Subsurface Scattering", 2015; d'Eon and Luebke's
// measured profile, GPU Gems 3 ch. 14, six Gaussians), each skin pixel's scattered light is spread over the skin round it on the
// screen, as far as millimetres are on the screen at its depth, in two passes (across, then down), each colour by its own reach.
// It follows the surface: a pixel much nearer or further (the nose's side against the cheek behind it) or not skin keeps its own.
// The shine stays where it is: only the scattered light moves (lit - its own scattered light + the spread one).
// d'Eon and Luebke's six (variance, mm^2; weight red, green, blue)
const SKIN_GAUSS = [[.0064, [.233, .455, .649]], [.0484, [.1, .336, .344]], [.187, [.118, .198, 0]], [.567, [.113, .007, .007]], [1.99, [.358, .004, 0]], [7.41, [.078, 0, 0]]];
const SKIN_TAPS = [0, .3, .7, 1.2, 1.9, 2.9, 4.2, 6];   // (mm out from the pixel, each way: closer in, where the blue and green are)
/** The spread's taps: [mm, [r, g, b] weight each way]; each colour's weights over both sides sum to 1 (pure: tests). */
export function skinKernel(taps = SKIN_TAPS) {
  const prof = r => SKIN_GAUSS.reduce((a, [v, w]) => { const g = Math.exp(-r * r / (2 * v)) / Math.sqrt(2 * Math.PI * v); return a.map((x, i) => x + w[i] * g); }, [0, 0, 0]);
  const K = taps.map((r, i) => { const lo = i ? (taps[i - 1] + r) / 2 : -taps[1] / 2, hi = i < taps.length - 1 ? (taps[i + 1] + r) / 2 : r + (r - taps[i - 1]) / 2; return [r, prof(r).map(x => x * (hi - lo))]; });
  const sum = [0, 1, 2].map(c => K.reduce((a, [r, w]) => a + w[c] * (r ? 2 : 1), 0));
  return K.map(([r, w]) => [r, w.map((x, c) => x / sum[c])]);
}
function skinStage(ch, sp, colT) {
  const D = sp.getTextureNode('gsSkin'), dT = sp.getTextureNode('depth'), C = colT, K = skinKernel();
  const U = ch.skinU ||= { mm: uniform(new Vector2()), nf: uniform(new Vector2(.1, 1000)), reach: uniform(1) };
  SKIN_SCATTER.value = 1;
  const zAt = q => perspectiveDepthToViewZ(fwdDepth(dT.sample(q).x), U.nf.x, U.nf.y).negate();
  // one way (dir: across or down): what reached this pixel from the skin either side; non-skin and other surfaces lend it its own
  // (worked out only where there is skin: the rest of the screen reads its own pixel and goes on)
  const spread = (src, dir) => Fn(() => {
    const q = uv(), c = src.sample(q).toVar(), acc = c.rgb.toVar();
    If(c.a.greaterThan(.004), () => {
      const z = zAt(q).toVar(), step = vec2(dir).mul(U.mm).mul(U.reach).div(max(z, 1e-3)).toVar();
      acc.mulAssign(vec3(...K[0][1]));
      for (const [r, w] of K.slice(1)) for (const sg of [-1, 1]) {
        const p = q.add(step.mul(r * sg)), t = src.sample(p), off = abs(zAt(p).sub(z)), keep = t.a.oneMinus().max(off.div(r * .002 + .002).saturate());
        acc.addAssign(mix(t.rgb, c.rgb, keep).mul(vec3(...w)));
      }
    });
    return vec4(acc, c.a);
  })();
  const pic = { type: HalfFloatType, depthBuffer: false };
  ch.skinA = rtt(spread(D, [1, 0]), 1, 1, pic); ch.skinA.renderTarget.gsPart = 'skin';
  const across = ch.skinA;
  const both = spread(across, [0, 1]);
  ch.skinB = rtt(Fn(() => { const c = C.sample(uv()), own = D.sample(uv()), out = both; return vec4(c.rgb.sub(own.rgb).add(out.rgb).max(0), c.a); })(), 1, 1, pic);
  ch.skinB.renderTarget.gsPart = 'skin';
  return ch.skinB;
}
const VOL_MAX = 48, MB_N = 8;   // (hd3d.js VOL_MAX and MB_N)
export class GpuChain {
  constructor(r, scene, cam, clear) {
    Object.assign(this, { r, scene, cam, clear, key: '' });
    this.pp = new RenderPipeline(r); this.pp.outputColorTransform = false;
    this.F = { tint: uniform(new Vector3(1, 1, 1)), th: uniform(.15), sp: uniform(.3), fade: uniform(20), k: uniform(1), dk: uniform(0), dirt: texture(new Texture()) };   // v.flare
    this.D = { drops: uniformArray(Array.from({ length: DROPS_N }, () => new Vector4()), 'vec4'), dropN: uniform(0), aspect: null };   // v.drops (lens-drops.js)
    this.U = {
      giK: uniform(1), t: uniform(0), hurt: uniform(0), vig: uniform(.32),
      // the screen reacting to play (hd3d.js v.hit, v.health, v.aiming; FINAL_EFFECTS react): a hit, low health and its heartbeat, aiming
      pain: uniform(0), low: uniform(0), beat: uniform(0), aimK: uniform(0), gradeOn: uniform(0), sat: uniform(1), con: uniform(1),
      lo: uniform(new Vector3(1, 1, 1)), hi: uniform(new Vector3(1, 1, 1)), glare: uniform(0), sunUV: uniform(new Vector2(.5, .5)),
      sunCol: uniform(new Color()), aspect: uniform(1), lutK: uniform(1),
      // HDR screens (gpu.js): how far past paper white the brightest highlights go (headroom - 1), and the exposure
      hdrK: uniform(0), hdrExp: uniform(1),
      // big bright areas dimmer while saving power, on OLED screens (hd3d.js FINAL_EFFECTS oled, OLED_MAX): how much, the exposure
      oled: uniform(0), oledExp: uniform(1),
      // depth of field (hd3d.js DOF): at, range, depth, blur in pixels; camera near and far; one pixel
      lens: uniform(new Vector4()), cn: uniform(.1), cf: uniform(1000), px: uniform(new Vector2(1, 1)),
      // sun shafts (hd3d.js SHAFT_*): strength x how much the sun shows, and the light's colour
      shaft: uniform(0), shaftTint: uniform(new Color(1, .9, .75)),
      // the mask's start, full and cap brightness and scale (hd3d.js ShaftsPass.bright, from v.shaftsAt)
      shThr: uniform(1.1), shHi: uniform(1.1 * 2.2), shCap: uniform(1e9), shGain: uniform(1),
      // the last touches on the game on screen: the grain's own clock and size (touches())
      gt: uniform(0), gk: uniform(1), grain: uniform(.035),
      // v.film (hd3d.js FinalPass setFilm): lens fringing, the grain's brightness, clumps and colour, flicker; halation and streaks
      fringe: uniform(.012), gLum: uniform(0), gSize: uniform(1), gCol: uniform(0), flick: uniform(0),
      hal: uniform(0), streak: uniform(0), streakLen: uniform(.2), halTint: uniform(new Vector3(1, .3, .1)), streakTint: uniform(new Vector3(.35, .55, 1)),
      // v.star (bloom.js starPlan): the spikes' strength, length (a part of the height), turn (radians), tint
      starK: uniform(0), starLen: uniform(.15), starTurn: uniform(0), starTint: uniform(new Vector3(1, 1, 1)),
    };
    // volumetric light and motion blur (hd3d.js VOL and MB: the same numbers, from beamsFrame and blurFrame)
    this.V = {
      shM: uniform(new Matrix4()), invProj: uniform(new Matrix4()), camWorld: uniform(new Matrix4()), camPos: uniform(new Vector3()),
      lDir: uniform(new Vector3(0, -1, 0)), lPos: uniform(new Vector3()), lt: uniform(new Vector4()), k: uniform(new Vector4()), steps: uniform(24), tint: uniform(new Color(0, 0, 0)),
      prevVP: uniform(new Matrix4()), mb: uniform(new Vector4()), mbObj: uniform(0),
    };
    // ambient occlusion laid on in the shading (aoInShading): the share still laid on the whole picture, this frame's
    // projection's inverse (for the distance kept with the picture), and for aoScene: the strength, the camera when the
    // last picture was drawn, whether there was one, where the world's centre was then, a cut since
    this.AO = { direct: uniform(.225).setGroup(TSL.renderGroup), invProj: uniform(new Matrix4()).setGroup(TSL.renderGroup), k: 1, lastV: new Matrix4(), lastP: new Matrix4(), had: false, ox: 0, oz: 0, cut: false };
    this.aoBack = false;
    this.bloomN = null; this.aoN = null;
    // the game on screen (live): each frame is drawn into a picture and shown by a copy that adds the last
    // touches, so a still scene can be shown again without drawing it. still: the still-picture check
    this.still = null; this.lastColor = null;
    // gs.fx3d's screen effects (hd3d-gpu-fx.js): the slots they take in the chain, and reflections (v.reflect())
    this.fxSlots = []; this.fxR = []; this.fxN = []; this.fxK = 1; this.xKey = ''; this.reflOn = false; this.tracer = null; this.lampTr = null;
  }
  build(aoOn, smooth, msaa, s2 = false, dofOn = false, shaftsOn = false, live = false, s1 = false, volOn = false, mbOn = false, mrtOn = false, tone = 'aces', lutOn = false, oitOn = false, flareOn = false, giOn = false, spreadOn = false, dropsOn = false, lensOn = false, filmOn = false, skinOn = false, starOn = null) {
    const key = `${aoOn}|${smooth}|${msaa}|${this.clear}|${s2}|${dofOn}|${shaftsOn}|${live}|${s1}|${volOn}|${mbOn}|${mrtOn}|${tone}|${lutOn}|${oitOn}|${flareOn}|${giOn}|${spreadOn}|${dropsOn}|${lensOn}|${filmOn}|${skinOn}|${halfKey()}|${this.aoBack}|${SHARE.on}|${HDR_SMALL.on}|${starOn ? starOn.key : ''}`;
    const TM = TONE[tone] ?? ACESFilmicToneMapping;
    if (key === this.key) return;
    // (for the frame lab: what changed since the chain was last built, when it is built again)
    const NAMES = ['ao', 'smooth', 'msaa', 'clear', 'sgsr2', 'depth of field', 'shafts', 'live', 'sgsr1', 'volumetric light', 'motion blur', 'motion pictures', 'tone', 'lut', 'oit', 'flare', 'bounce light', 'spread', 'lens drops', 'lens', 'film', 'skin', 'half', 'ao on bounce', 'shared pictures', 'small hdr', 'star'];
    if (this.builtKey) {
      const a = this.builtKey.split('|'), b = key.split('|'), why = NAMES.filter((n, i) => a[i] !== b[i]);
      if (this.builtX !== this.xKey) why.push('screen effects or reflections');
      built('effects chain', why.join(', '));
    }
    this.builtKey = key; this.builtX = this.xKey;
    this.key = key; this.still?.reset();
    this.releasePasses();
    // v.oit: three's weighted blended order-independent transparency (McGuire and Bavoil) in place of the plain
    // scene pass: see-through things blend right whatever order they're drawn in (glass behind glass, smoke in water)
    const sp = this.sp = (oitOn ? oitPass : pass)(this.scene, this.cam, { samples: msaa || 0 });
    // (the scene's pass goes to the chip as soon as it is encoded, with what was held before it: the chip draws the scene
    // while the code encodes the effects, submit.js)
    { const draw = sp.updateBefore; sp.updateBefore = function (frame) { try { return draw.call(this, frame); } finally { sendEarly('scene'); } }; }
    if (this.clear) {
      // AR: just the scene on a see-through background, tone mapped (bloom and the grade would tint the room behind it);
      // with SGSR 1, drawn small and upscaled (tone mapping named outright: drawn outside the pipeline's own)
      if (s1) { this.s1 = sgsr1Gpu(renderOutput(sp, TM, SRGBColorSpace)); this.pp.outputNode = this.s1.node; }
      else this.pp.outputNode = renderOutput(sp);
      this.pp.needsUpdate = true; return;
    }
    // the scene pass's pictures have to fit the chip's bytes a pixel (8 each: gpu.js asks for up to 64, a few
    // chips stop at 32): what doesn't fit is left out, reflections first, then live bounce light
    const fit = Math.floor((this.r.gsPixelBytes || 32) / 8) - 1 - (mrtOn ? 2 : mbOn ? 1 : 0) - (aoOn ? 1 : 0);
    const packed = giOn === 'packed' && !this.lampTr && !(msaa > 1);
    if (giOn && !packed && fit < 1) giOn = false;
    // (the normals picture's alpha says whether a pixel takes ambient occlusion: see-through things,
    // leaf cards and anything marked noAO write 1, as WebGL's AO leaves them out: noAO() above; and what is
    // drawn over the scene without writing depth leaves these pictures as the surface behind it wrote them)
    // (live bounce light, v.liveBounce: each pixel's own surface colour too, which the bounced light tints)
    // reflections (v.reflect()): one more picture, of which pixels are shiny things and how rough
    // (ray traced, hd3d-gpu-trace.js: each pixel's own mirror colour and smoothness, and whether the traced level holds the thing)
    const reflOn = aoOn && this.reflOn && fit >= (giOn && !packed ? 2 : 1), tr = reflOn ? this.tracer : null;
    // every lamp's light on what the camera sees (hd3d-gpu-lamps.js lampStage): the surface colour picture, as live bounce light reads it
    const lampsOn = aoOn && !!this.lampTr && (!!giOn || fit >= 1 + (reflOn ? 1 : 0));
    const albedoOn = giOn && !packed || lampsOn;
    const nrm = aoOn ? { normal: packed ? compactOut() : normalOut(false), ...(albedoOn ? { diffuse: surface(vec4(diffuseColor.rgb, 1)) } : {}) } : {};
    if (reflOn) nrm.gsRefl = tr ? new PerMaterial(m => drawnOver(m) ? vec4(0) : TR.tracedMRT(m)) : new PerMaterial(m => drawnOver(m) ? vec4(0) : reflMRT(m));
    // light carried on under real skin (skinOn: computers, high and ultra): one more picture, the light each skin pixel scatters, and
    // where there is skin (left out first when the bytes run short)
    this.skinOn = skinOn = !!skinOn && aoOn && fit >= 1 + (albedoOn ? 1 : 0) + (reflOn ? 1 : 0);
    if (skinOn) nrm.gsSkin = new PerMaterial(m => drawnOver(m) ? vec4(0) : m.gsSkin ? vec4(SKIN_DIFF, 1) : vec4(0));
    // (motion blur alone: velocity for each thing's own move; see-through things leave the motion behind them, as motionMRT's do)
    const pics = mrtOn ? motionMRT(nrm) : mbOn ? ownBlend(mrt({ output, velocity: new PerMaterial(m => seeThrough(m) ? vec4(0) : vec4(velocity, 0, 1)), ...nrm }), ['velocity']) : aoOn ? mrt({ output, ...nrm }) : null;
    if (pics) { sp.setMRT(ownBlend(pics, Object.keys(nrm))); slimPictures(sp, { normals: !!nrm.normal, motion: mrtOn || mbOn, mask: mrtOn }); }
    // (what reads the normals reads them through this: ambient occlusion and its smoothing, bounce light, reflections)
    const joined = packed && nrm.normal ? sp.getTextureNode('normal') : null;
    if (joined) joined.value.minFilter = joined.value.magFilter = NearestFilter;
    this.nrmN = joined ? sample(q => unpackSurfaceNormal(joined.sample(q))) : nrm.normal ? sceneNormals(sp) : null;
    // Only reflectance is stored here. Bound screen bounce bandwidth
    // at four bytes per pixel, preserving HDR in the colour attachment.
    // Keep the same layout when a view swaps GI paths or turns on lamps.
    if (nrm.diffuse) {
      const albedo = sp.getTexture('diffuse');
      albedo.type = UnsignedByteType; albedo.colorSpace = NoColorSpace;
    }
    const U = this.U, P3 = this.pic3 = hdrPic(this.r); this.hdrOut = n => hdrOut(n, P3);   // (the effect steps' pictures: a colour in 4 bytes where the chip can draw into one, HDR_SMALL)
    let colT = sp.getTextureNode('output');
    // (OIT: the see-through things are blended over the scene by the pass node itself, so that's what's read on)
    if (oitOn) colT = this.oitT = rtt(sp, null, null, { type: HalfFloatType, depthBuffer: false });
    // live bounce light (v.liveBounce, high and ultra): light bounced off walls and floors onto what's
    // near them, worked out each frame, so it follows a moving sun, a lamp switched on, a door opened.
    // 'screen': a low-resolution gather from visible surfaces; 'voxel': three's VXGI (the level as voxels, light
    // traced through them in cones: off-screen walls count too, the level's shape built once).
    // (its noise is the same every frame: no pass right after it averages a changing one over frames)
    // (spread over frames, HD.spread: hd3d-gpu-spread.js; the scene's motion picture where it draws one, so moving things are followed)
    // (spreadOn: true, or a list of the ones to spread, 'ao,vol,bounce': tests and the frame lab, to tell them apart)
    const SP = spreadOn ? (this.SP ||= new SpreadFrame()) : null, velN = spreadOn && (mrtOn || mbOn) ? sp.getTextureNode('velocity') : null;
    const spr = k => !!SP && (spreadOn === true || String(spreadOn).split(',').includes(k));
    let screenLight = null;
    if (giOn && aoOn) {
      const dN = sp.getTextureNode('depth'), nN = this.nrmN, C = colT;
      const dif = joined ? sample(q => unpackSurfaceDiffuse(joined.sample(q))) : sp.getTextureNode('diffuse');
      let g;
      if (String(giOn).startsWith('cache:')) {
        // the light cache for the whole world, past the traced grid (hd3d-gpu-cache.js; v.liveBounce 'traced' on computers)
        g = TR.cacheStage(this, sp, C, this.giCache, U.giK);
      } else if (giOn === 'voxel') {
        const n = this.giN = vxgi(dN, nN, this.scene, this.cam, this.giRes || 64); n.useTemporalFiltering = false; n.bounces = 1;
        if (this.giBox) n.volume.bounds.copy(this.giBox);
        n.volume.layers.enable(OCC_LAYER);   // (what the camera's occlusion culling hides this frame is still part of the level)
        n.volume.layers.enable(FAR_LAYER);   // (and so is the far world while its picture stands in for it: hd3d-gpu-far.js)
        const gi = n.getGINode(), vao = n.getAONode();
        g = Fn(() => vec4(C.sample(uv()).rgb.mul(mix(float(1), vao.sample(uv()).r, .5)).add(dif.sample(uv()).rgb.mul(gi.sample(uv()).rgb).mul(U.giK)), 1))();
      } else if (giOn === 'cascades') {
        // 'cascades': screen-space radiance cascades (hd3d-gpu-cascades.js): soft and with no noise, nothing random and no
        // history, so it costs the same every frame and nothing is spread or blended over frames (phones too)
        const n = this.giN = new CascadesNode(C, dN, nN, this.cam, { spacing: this.giSpacing, diffuse: dif });
        g = Fn(() => vec4(C.sample(uv()).rgb.add(dif.sample(uv()).rgb.mul(n.at(uv())).mul(U.giK)), 1))();
      } else if (import.meta.env?.DEV && giOn === 'reference') {
        // The former Three path, for side-by-side measurements only.
        const n = this.giN = ssgi(C, dN, nN, this.cam); n.useTemporalFiltering = false;
        n.sliceCount.value = 3; n.stepCount.value = 8; n.radius.value = 6; n.giIntensity.value = 4; n.aoIntensity.value = 0;
        let gt = n.getGINode();
        // spread: three's low setting for temporal filtering (one slice of 12 steps, against three of 8), at half the
        // size, its pattern turning each frame and the frames before filling in
        if (spr('bounce')) { ownFrames(n, SP); n.sliceCount.value = 1; n.stepCount.value = 12; this.spGI = new SpreadNode(gt, dN, SP, { vel: velN, part: 'bounce light' }); gt = this.spGI.getTextureNode(); this.spread += ' bounce'; }
        g = Fn(() => vec4(C.sample(uv()).rgb.add(dif.sample(uv()).rgb.mul(gt.sample(uv()).rgb).mul(U.giK)), 1))();
      } else {
        const temporal = spr('bounce');
        const n = this.giN = new ScreenBounce(C, dN, nN, this.cam, temporal ? SP : null, dif);
        n.packed = packed;
        if (temporal) {
          this.spGI = new SpreadNode(n.out, dN, SP, { vel: velN, part: 'bounce light', wide: true, screen: n, alpha: .16 });
          this.spread += ' bounce';
        }
        const gt = temporal ? this.spGI.getTextureNode() : n.out;
        // On a plain chain add the bounce in the existing final lighting
        // pass. Reflections and other effects that resample the lit scene
        // still receive a complete picture. Bloom continues to follow the
        // light sources, not their softer indirect light.
        const indirect = q => dif.sample(q).rgb.mul(n.at(q, gt)).mul(U.giK);
        if (!reflOn && !lampsOn && !skinOn && !mbOn && !dofOn && !lensOn && !this.fxSlots.length && !dropsOn) screenLight = indirect;
        else g = Fn(() => vec4(C.sample(uv()).rgb.add(indirect(uv())), 1))();
      }
      if (g) {
        this.giT = rtt(hdrOut(g, P3), 1, 1, P3); colT = this.giT; this.giT.renderTarget.gsPart = 'bounce light';
      }
    }
    // reflections: three's screen-space reflections on the things the game marked, added to the scene's colour
    // (after the bounce light, before the ambient occlusion and everything else the chain does to the picture)
    // (Ray Regeneration, hd3d-gpu-trace.js regenStage: the rays rebuilt at the picture's size from the frames before; it
    // follows things that move by themselves where the scene draws its motion)
    // every lamp's light (ReSTIR, hd3d-gpu-lamps.js): on the lit picture, before the reflections (so what they show of it is lit too)
    if (lampsOn) colT = TR.lampStage(this, sp, colT, this.lampTr, sp.getTextureNode('diffuse'));
    this.trRegen = tr && this.regenOn ? { vel: mrtOn || mbOn ? sp.getTextureNode('velocity') : null } : null;
    if (reflOn) colT = tr ? TR.traceStage(this, sp, colT, tr) : reflStage(this, sp, colT);
    if (skinOn) colT = skinStage(this, sp, colT);
    let lit = colT.rgb, aoF = float(1);
    if (aoOn) {
      this.aoN = ao(sp.getTextureNode('depth'), this.nrmN, this.cam);
      Object.assign(this.aoN, { resolutionScale: 1 });
      this.aoN.radius.value = .6; this.aoN.distanceExponent.value = 1.4; this.aoN.thickness.value = 1.2; this.aoN.scale.value = 1.1; this.aoN.samples.value = spr('ao') ? 8 : 12;
      let aoT;
      // spread: half the samples (3 directions of 2 steps, not 4), the directions turning each frame, and no denoise: the
      // frames before fill in, and the blend's own nine neighbours on the same surface smooth what is new
      if (spr('ao')) { ownFrames(this.aoN, SP); this.spAO = new SpreadNode(this.aoN.getTextureNode(), sp.getTextureNode('depth'), SP, { vel: velN, wide: true, one: true, part: 'ao' }); aoT = this.spAO.getTextureNode(); this.spread += ' ao'; }
      else {
      // (WebGL's GTAOPass smooths its own noise; here three's denoise does it)
      this.dnN = denoise(this.aoN.getTextureNode(), sp.getTextureNode('depth'), this.nrmN, this.cam);
      this.dnN.noiseNode = texture(denoiseNoise());   // (the same noise for every view and every run: denoiseNoise above)
      // smoothed once, at the ambient occlusion's own size (half the picture on high), into a picture of its own, as WebGL's
      // GTAOPass does. three's denoise is worked out where it is used: 16 reads each of the occlusion, the depth and the
      // normals for every pixel of the full picture in the finishing pass, and again in the bloom's first pass. On the
      // Fold the finishing pass was the chip's biggest (2.6 ms of 9.3 in the town, 2026-11-13); the picture is read
      // back with one smooth read where the occlusion is laid on
      // (laid on in the shading, aoBack: the point's distance from the camera goes with it, in green, as the spread one's does,
      // for next frame's check that a point is the same one: aoInShading)
      const dq = uv(), dAt = this.aoBack ? getViewPosition(dq, sp.getTextureNode('depth').sample(dq).r, this.AO.invProj).z.negate() : float(0);
      this.dnT = rtt(vec4(this.dnN.r, dAt, 0, 1), null, null, this.aoBack ? { depthBuffer: false, type: HalfFloatType, format: RGFormat } : { depthBuffer: false, type: UnsignedByteType, format: RedFormat });
      this.dnT.renderTarget.gsPart = 'ao'; aoT = this.dnT;
      }
      // aoBack: the scene's own shading takes last frame's occlusion (aoInShading, aoScene), on the light that bounces only; what the
      // picture is multiplied by here is only the share HD.aoDirect asks for (Unity's "direct lighting strength"), and keeps the
      // occlusion's passes in the chain. The old way: the whole lit picture, at 90%
      const mask = joined ? step(joined.a, .99) : clamp(sp.getTextureNode('normal').a, 0, 1).oneMinus();
      if (this.aoBack) {
        const ub = sp.updateBefore; sp.updateBefore = frame => this.aoScene(frame, ub);
        this.AO.had = false;
        aoF = mix(float(1), aoT.r, mask.mul(this.AO.direct));
      } else aoF = mix(float(1), aoT.r, mask.mul(.9));
      lit = lit.mul(aoF);
    }
    let src = colT, srcAo = aoF;
    const V = this.V, dT = sp.getTextureNode('depth');
    // volumetric light (v.beams; hd3d.js VOL): the lit air along each view ray at half size, softened and added on
    if (volOn) {
      const shT = this.volShadow = texture(NO_SHADOW);
      this.volT = rtt(Fn(() => {
        const q = uv(), d = dT.sample(q).r, vp = getViewPosition(q, d, V.invProj), wp = V.camWorld.mul(vec4(vp, 1)).xyz;
        const rd0 = wp.sub(V.camPos), L0 = length(rd0), rd = rd0.div(max(L0, 1e-4)).toConst();
        const L = select(noDepth(d), V.k.y, min(L0, V.k.y)).toConst(), dt = L.div(V.steps).toConst();
        const t = dt.mul(spr('vol') ? fract(interleavedGradientNoise(screenCoordinate).add(SP.turn)) : interleavedGradientNoise(screenCoordinate)).toVar(), sum = float(0).toVar(), g = V.k.z, spot = V.lt.x.greaterThan(.5);
        Loop({ start: 0, end: VOL_MAX }, ({ i }) => {
          If(float(i).greaterThanEqual(V.steps), () => { Break(); });
          const p = V.camPos.add(rd.mul(t)), s4 = V.shM.mul(vec4(p, 1)), sc = s4.xyz.div(s4.w);
          const inside = s4.w.greaterThan(0).and(sc.x.greaterThanEqual(0)).and(sc.x.lessThanEqual(1)).and(sc.y.greaterThanEqual(0)).and(sc.y.lessThanEqual(1)).and(sc.z.greaterThanEqual(0)).and(sc.z.lessThanEqual(1));
          const sh = shT.sample(vec2(sc.x, sc.y.oneMinus())).compare(sc.z).r;
          const q0 = p.sub(V.lPos), dl = length(q0), qn = q0.div(max(dl, 1e-4));
          const cone = smoothstep(V.lt.y, V.lt.z, dot(qn, V.lDir)).div(dl.mul(dl).div(V.lt.w.mul(V.lt.w)).add(1));
          const lit = select(inside.and(V.k.w.greaterThan(.5)), sh, float(1)).mul(select(spot, cone, cloudShadeAt(p.add(ORG), V.lDir.negate())));
          const c = dot(rd, select(spot, qn.negate(), V.lDir.negate()));
          sum.addAssign(lit.mul(g.mul(g).oneMinus()).div(pow(g.mul(g).add(1).sub(g.mul(2).mul(c)), 1.5)).mul(.25)); t.addAssign(dt);
        });
        // (spread: the light gathered along the ray, before it is turned into how much shows (1 - e^-x). Frames are
        // blended in that, as a few steps' guesses averaged after the turn come out darker than the full number of steps)
        const x = V.k.x.mul(L).mul(sum).div(V.steps);
        return vec4(spr('vol') ? x : exp(x.negate()).oneMinus(), 0, 0, 1);
      })(), 1, 1, hdrPic(this.r, 1));
      let volT = this.volT; const vpx = this.volPx = uniform(new Vector2(1, 1)); volT.renderTarget.gsPart = 'volumetric light';
      // spread: a third of the steps along each ray (render() below), starting a different way along each frame
      if (spr('vol')) { this.spVol = new SpreadNode(volT, dT, SP, { vel: velN, one: true, hold: false, view: true, alpha: .2, keep: 16, part: 'volumetric light' }); volT = this.spVol.getTextureNode(); this.spread += ' vol'; }
      const shows = this.spVol ? p => exp(volT.sample(p).r.negate()).oneMinus() : p => volT.sample(p).r;
      this.baseT = rtt(hdrOut(Fn(() => {
        const q = uv(), a = shows(q.add(vpx.mul(vec2(-1, -1)))).add(shows(q.add(vpx.mul(vec2(1, -1)))))
          .add(shows(q.add(vpx.mul(vec2(-1, 1))))).add(shows(q.add(vpx.mul(vec2(1, 1)))));
        return vec4(colT.sample(q).rgb.mul(aoF).add(V.tint.mul(a.mul(.25))), 1);
      })(), P3), 1, 1, P3);
      src = this.baseT; srcAo = float(1);   // (this full-size mix, which also lays the ambient occlusion on, counts as 'effects')
    }
    // a camera like a real lens (v.lens, hd3d-gpu-lens.js): bokeh from the aperture and the focus (it lets the picture
    // through while v.lens is null, as v.focus's blur below does while that is)
    if (lensOn && aoOn) { this.lensN = new LensNode(src, srcAo, dT, P3, P3 === HDR3 ? hdrFit : null); src = this.lensN.getTextureNode(); srcAo = float(1); }
    // depth of field (v.focus; the views turn it on once they use it, so focusing doesn't rebuild the
    // chain): what's in focus stays, the rest is blurred by up to lens.w pixels, into a picture of its own
    if (dofOn) {
      const cn = U.cn, cf = U.cf, L = U.lens, S = src, SA = srcAo;
      const dist = q => { const z = fwdDepth(dT.sample(q).x); return select(z.greaterThanEqual(1), float(0), cn.mul(cf).div(cf.sub(z.mul(cf.sub(cn))))); };
      const coc = z => select(z.lessThanEqual(0), float(0), clamp(abs(z.sub(L.x)).sub(L.y).div(max(L.x.mul(L.z), 1e-3)), 0, 1));
      const dof = Fn(() => {
        const q = uv(), base = S.sample(q).rgb, z = dist(q), c = coc(z), out = vec3(base).toVar();
        If(c.mul(L.w).greaterThanEqual(.5), () => {
          const sum = vec3(base).toVar(), ws = float(1).toVar();
          for (let i = 1; i < 16; i++) {
            const r = Math.sqrt(i / 15), a = i * 2.39996, o = vec2(Math.cos(a) * r, Math.sin(a) * r).mul(c.mul(L.w)).mul(U.px);
            const zs = dist(q.add(o)), w = select(zs.greaterThan(0).and(zs.lessThan(z)), coc(zs), float(1));   // a sharp thing in front doesn't smear over a soft background
            sum.addAssign(S.sample(q.add(o)).rgb.mul(w)); ws.addAssign(w);
          }
          out.assign(sum.div(ws));
        });
        return vec4(out.mul(SA), 1);
      })();
      this.dofT = rtt(hdrOut(dof, P3), 1, 1, P3); src = this.dofT; srcAo = float(1); this.dofT.renderTarget.gsPart = 'depth of field';
    }
    // motion blur (v.motionBlur; hd3d.js MB): each pixel smeared along its move on screen as the camera moved
    if (mbOn) {
      const S = src, SA = srcAo, mb = V.mb, velT = sp.getTextureNode('velocity'), MBT = this.mbTilePx = uniform(new Vector2(1, 1));
      // each thing's move on screen (three's velocity picture, in screen units), at most mb.y of the width
      const moveAt = q => { const v = velT.sample(q).xy.mul(vec2(.5, -.5)).mul(mb.x), l = length(v.mul(vec2(mb.w, 1))), mx = mb.y.mul(mb.w); return select(l.greaterThan(mx), v.mul(mx.div(max(l, 1e-6))), v); };
      // the fastest move in each 16 x 16 block (4 x 4 looks), so a fast thing smears out over what's behind it
      // (McGuire et al.'s tile max, simplified)
      this.mbTile = rtt(Fn(() => {
        const q = uv(), best = vec2(0).toVar();
        for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const v = moveAt(q.add(MBT.mul(vec2((i + .5) / 4 - .5, (j + .5) / 4 - .5)))); If(dot(v, v).greaterThan(dot(best, best)), () => { best.assign(v); }); }
        return vec4(best, 0, 1);
      })(), 1, 1, hdrPic(this.r, 2));
      const tileT = this.mbTile;
      this.mbT = rtt(hdrOut(Fn(() => {
        const q = uv(), base = S.sample(q).rgb.mul(SA), d = dT.sample(q).r, vp = getViewPosition(q, d, V.invProj);
        const near = select(noDepth(d), float(1), smoothstep(mb.z, mb.z.mul(1.5).add(.01), vp.z.negate()));   // (mb.z: things this close stay sharp)
        // the camera's move only (WebGL's way, and the frame after a cut)
        const pc = V.prevVP.mul(V.camWorld.mul(vec4(vp, 1))), pn = pc.xy.div(max(pc.w, 1e-4)), pu = vec2(pn.x.mul(.5).add(.5), pn.y.mul(-.5).add(.5));
        const v0 = q.sub(pu).mul(mb.x), l = length(v0.mul(vec2(mb.w, 1))), mx = mb.y.mul(mb.w);
        const vel = select(pc.w.lessThanEqual(0), vec2(0), select(l.greaterThan(mx), v0.mul(mx.div(max(l, 1e-6))), v0).mul(near));
        let sum = vec3(0);
        for (let i = 0; i < MB_N; i++) sum = sum.add(S.sample(q.add(vel.mul(i / (MB_N - 1) - .5))).rgb);
        const camOnly = select(length(vel.div(U.px)).lessThan(.75), base, sum.mul(SA).div(MB_N));
        // per thing (V.mbObj): smear along the fastest move nearby; samples of something moving that fast
        // count, still ones give this pixel's own colour, so a ball flying past blurs over the sky behind
        // it while the sky itself stays put
        const tq = floor(q.div(MBT)).add(.5), dom = vec2(0).toVar();
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const v = tileT.sample(tq.add(vec2(i, j)).mul(MBT)).xy; If(dot(v, v).greaterThan(dot(dom, dom)), () => { dom.assign(v); }); }
        const dv = dom.mul(near), dl2 = dot(dv, dv).mul(.25);
        let acc = vec3(0);
        for (let i = 0; i < MB_N; i++) {
          const p = q.add(dv.mul(i / (MB_N - 1) - .5)), sv = moveAt(p);
          acc = acc.add(select(dot(sv, sv).greaterThanEqual(dl2), S.sample(p).rgb.mul(SA), base));
        }
        const perThing = select(length(dv.div(U.px)).lessThan(.75), base, acc.div(MB_N));
        return vec4(select(V.mbObj.greaterThan(.5), perThing, camOnly), 1);
      })(), P3), 1, 1, P3);
      src = this.mbT; srcAo = float(1); this.mbT.renderTarget.gsPart = this.mbTile.renderTarget.gsPart = 'motion blur';
    }
    // gs.fx3d's screen effects (outline, glitch, trails, pixelate), in the order the game added them
    if (this.fxSlots.length) { src = fxStages(this, src, aoOn && srcAo === aoF ? srcAo : null, U); srcAo = float(1); }
    // sun shafts (v.shafts): the bright sky near the sun at quarter size, smeared towards the sun, added on top
    let shafts = vec3(0);
    if (shaftsOn) {
      this.shM = rtt(hdrOut(Fn(() => {
        const q = uv(), c0 = src.sample(q).rgb.mul(srcAo), l0 = dot(c0, LUM), k = q.sub(U.sunUV).mul(vec2(U.aspect, 1));
        const l = min(l0, U.shCap), c = c0.mul(l.div(max(l0, 1e-6))).mul(U.shGain);
        return vec4(c.mul(smoothstep(U.shThr, U.shHi, l)).mul(exp(dot(k, k).mul(-3))), 1);
      })(), P3), 1, 1, P3);
      const shM = this.shM;
      this.shB = rtt(hdrOut(Fn(() => {
        const q = uv(), dd = q.sub(U.sunUV).mul(.9 / 24); let sum = vec3(0), w = 1;
        for (let i = 1; i <= 24; i++) { sum = sum.add(shM.sample(q.sub(dd.mul(i))).rgb.mul(w)); w *= .955; }
        return vec4(sum.div(24).mul(2.2), 1);
      })(), P3), 1, 1, P3);
      shafts = this.shB.sample(screenUV).rgb.mul(U.shaftTint).mul(U.shaft); this.shM.renderTarget.gsPart = this.shB.renderTarget.gsPart = 'light shafts';
    }
    if (src !== colT || shaftsOn) lit = src.sample(screenUV).rgb.mul(srcAo).add(shafts);
    this.bloomN = bloomChain(src, srcAo, P3); this.bloomK = uniform(.56); this.bigN = bigChain(src, srcAo, P3);
    const uv0 = screenUV, d = uv0.sub(.5), r2 = dot(d, d), half = halfWanted();
    const graded = Fn(() => {
      const uv = uv0;
      // smooth: with FXAA on (below) no fringe; otherwise a touch of lens fringing at the edges
      let col = smooth ? lit : vec3(src.sample(uv.add(d.mul(r2).mul(U.fringe))).r.mul(srcAo).add(shafts.r), lit.g, src.sample(uv.sub(d.mul(r2).mul(U.fringe))).b.mul(srcAo).add(shafts.b));
      // the screen reacting to play (hd3d.js FINAL_EFFECTS react): a hit splits the colours at the edges; aiming softens
      // the edges round the middle (the quarter-size picture, then the sixteenth further out)
      // (a const of its own: TSL runs the If blocks' bodies when it builds, after `col` below is a new node)
      const cv = col.toVar(); col = cv;
      If(U.pain.greaterThan(0), () => { const po = d.mul(r2).mul(U.pain.mul(.06)); cv.assign(vec3(src.sample(uv.add(po)).r.mul(srcAo), cv.g, src.sample(uv.sub(po)).b.mul(srcAo))); });
      If(U.aimK.greaterThan(0), () => { cv.assign(mix(cv, mix(this.bigN.soft.sample(uv).rgb, this.bigN.wide.sample(uv).rgb, smoothstep(.12, .3, r2)), smoothstep(.04, .2, r2).mul(U.aimK).mul(.8))); });
      // bloom
      if (screenLight) col = col.add(screenLight(uv).mul(aoF));
      col = col.add(this.bloomN.out.mul(this.bloomK));
      // film halation and anamorphic streaks (v.film; hd3d.js FINAL_EFFECTS film)
      if (filmOn) {
        col = col.add(this.bloomN.out.mul(U.halTint).mul(U.hal));
        col = col.add(this.bloomN.streak(U.streakLen).sample(uv).rgb.mul(U.streakTint).mul(U.streak));
      }
      // lens starbursts (v.star): the iris's diffraction spikes round lamps and headlights (bloom.js starPlan; hd3d.js FINAL_EFFECTS star)
      if (starOn) col = col.add(this.bloomN.star(starOn, U.starLen, U.starTurn, U.aspect).sample(uv).rgb.mul(U.starTint).mul(U.starK).mul(this.bloomK));
      // lens flare (v.flare): faint soft ghosts of what blooms, and the lens dirt lit by it (bloom.js; hd3d.js FINAL_EFFECTS flare)
      if (flareOn) {
        const F = this.F, bl = this.bloomN.out.mul(this.bloomK), fl = flareGhosts(this.bloomN.wide, this.bloomK, uv, F);
        const asp = U.aspect, du = uv.sub(.5).mul(vec2(min(asp, 1), min(float(1).div(asp), 1))).add(.5);
        col = col.add(fl).add(F.dirt.sample(du).rgb.mul(bl.add(fl)).mul(F.dk));
      }
      // rain on the lens (v.drops: lens-drops.js; hd3d.js FINAL_EFFECTS drops)
      if (dropsOn) col = dropsNode(col, uv, p => src.sample(p).rgb.mul(srcAo).add(this.bloomN.out.mul(this.bloomK)), { ...this.D, aspect: U.aspect });
      // grade (v.grade) and sun glare (v.glare), only while the sun itself shows (how much: five reads round it, made
      // only while there is glare: the same for every pixel, so the chip skips them all together)
      const su = U.sunUV, tap = o => colT.sample(su.add(o)).rgb, seen = float(0).toVar();
      If(U.glare.greaterThan(0), () => {
        const s0 = tap(vec2(0, 0)).add(tap(vec2(.006, 0))).add(tap(vec2(-.006, 0))).add(tap(vec2(0, .008))).add(tap(vec2(0, -.008)));
        seen.assign(smoothstep(1.5, 6, dot(s0, LUM).mul(.2)));
      });
      const gr = GRADE({ col, sat: U.sat, con: U.con, lo: U.lo, hi: U.hi, on: U.gradeOn, uv, su, aspect: U.aspect, seen, sunCol: U.sunCol, glare: U.glare }, half);
      // hurt and low on health, the colour drains (hd3d.js FINAL_EFFECTS grade)
      return mix(gr, vec3(dot(gr, LUM)), clamp(U.pain.mul(.5).add(U.low.mul(.65)), 0, .9));
    })();
    // tone mapping (ACES, the renderer's exposure) and sRGB (named outright under SGSR 2 and 1: drawn outside the pipeline)
    let out = s2 || s1 ? renderOutput(vec4(graded, 1), TM, SRGBColorSpace) : renderOutput(vec4(graded, 1));
    // colour look (v.lut): three's 3D lookup table node, on the finished screen colours (hd3d.js FINAL_EFFECTS lut)
    this.lutN = null;
    if (lutOn) out = this.lutN = lut3D(vec4(clamp(out.rgb, 0, 1), 1), texture3D(NO_LUT), 2, this.U.lutK);
    if (smooth) out = fxaa(out);
    // HDR screens: the picture up to paper white as on any screen, and what's brighter than white in the
    // scene (the sun, glows, sparks, glints, bloom) goes past it, up to the screen's headroom (hdrRoom in
    // screenrate.js: at most 2x the light of paper white, less where the screen can show less now), instead of
    // stopping at white. A soft knee on how far past white the light is, so it eases in. All three colours
    // are scaled together, so a highlight keeps its colour
    if (this.r.gsHdr) {
      const U = this.U, over = max(dot(graded, LUM).mul(U.hdrExp).sub(1), 0);
      out = vec4(out.rgb.mul(float(1).add(U.hdrK.mul(float(1).sub(exp(over.mul(-.6)))))), 1);
    }
    // OLED screens light each pixel, so a big bright area (a sky) costs power and heat: while the phone saves power it
    // is a little dimmer, the blue most (hd3d.js FINAL_EFFECTS oled). By how bright the area round each pixel is on the
    // whole (bigChain), so a small highlight keeps its full brightness; a uniform, so nothing is rebuilt as it eases in and out
    {
      const U = this.U, big = dot(this.bigN.wide.sample(screenUV).rgb.mul(U.oledExp), vec3(.2126, .7152, .0722));
      out = vec4(out.rgb.mul(vec3(1).sub(vec3(.9, .9, 1.2).mul(U.oled.mul(smoothstep(.1, .7, big))))), 1);
    }
    // live, the last touches go on as each refresh is shown (show()), not here
    const fin = live ? vec4(out.rgb, 1) : Fn(() => vec4(touches(U, out.rgb, U.t, float(1)), 1))();
    if (s2) this.s2 = sgsr2Gpu(fin, sp.getTextureNode('depth'), mrtOn ? { vel: sp.getTextureNode('velocity'), rea: sp.getTextureNode('reactive') } : null, s2 !== 'plain', String(s2).startsWith('net:') ? this.s2Net : null, String(s2).split('#')[1] || s2Shape());
    // the full-size steps after the scene pass, two pictures between them (sharePictures)
    this.shared = SHARE.on && !lensOn && !this.fxSlots.length ? sharePictures([this.baseT, this.dofT, this.mbT, this.s2?.low].filter(Boolean)) : 0;
    if (s2) return;
    if (s1) this.s1 = sgsr1Gpu(fin);
    this.pp.outputNode = s1 ? this.s1.node : fin; this.pp.needsUpdate = true;
  }
  // What a shader built in the background is built for: a small picture laid out as the scene pass's own (how many
  // pictures, their formats, samples a pixel, a depth picture) and what the pass writes into them. three keeps a
  // material's shader and its pipeline by that layout, not by the picture itself: built for anything else (the screen,
  // as it used to be), the pass found neither and built both in the frame the thing first drew, which is the long
  // frame the build was sent to the background to avoid. (Not the pass's own picture: it is still being read.)
  // null until the pass has been built.
  buildFor() {
    const sp = this.sp, rt = sp?.renderTarget; if (!rt) return null;
    let sig = rt.samples + '|' + rt.depthBuffer + '|' + rt.stencilBuffer + '|' + (rt.depthTexture ? rt.depthTexture.format + ':' + rt.depthTexture.type : '');
    for (const t of rt.textures) sig += '|' + t.format + ':' + t.type + ':' + t.colorSpace + (t.userData.gsOut4 ? ':4' : '');
    const b = this._bf;
    if (b?.sig !== sig) {
      // (made afresh, not rt.clone(): a copy's pictures share the pass's own image sizes, and sizing the copy shrank the pass's)
      // (gsOut4 too: the motion picture's shaders keep four outputs, or a see-through thing's built here is refused: slimPictures)
      b?.rt.dispose();
      const c = new RenderTarget(4, 4, { count: rt.textures.length, samples: rt.samples, depthBuffer: rt.depthBuffer, stencilBuffer: rt.stencilBuffer });
      rt.textures.forEach((t, i) => { const q = c.textures[i]; q.format = t.format; q.type = t.type; q.colorSpace = t.colorSpace; q.name = t.name; q.generateMipmaps = false; q.userData.gsOut4 = t.userData.gsOut4; });
      if (rt.depthTexture) { const d = new DepthTexture(4, 4, rt.depthTexture.type); d.format = rt.depthTexture.format; c.depthTexture = d; }
      this._bf = { sig, rt: c, mrt: null };
    }
    this._bf.mrt = sp.getMRT?.() ?? null;
    return this._bf;
  }
  // The scene pass with ambient occlusion in its shading (aoInShading): this view's last picture of it into the shared
  // texture, and its numbers into the shared uniforms, for this pass alone. Run as the pass draws, and only then: a frame
  // that shows a held or made picture draws no scene, and the last picture is then still the one drawn with the camera kept
  // here. Last frame's fits when there was one since the chain was built, with no cut and the world's centre where it was.
  aoScene(frame, draw) {
    const A = this.AO, r = this.r, cam = this.cam, src = this.spAO ? this.spAO.hist.texture : this.dnT?.renderTarget.texture;
    const w = src?.image?.width | 0, h = src?.image?.height | 0;
    const fits = A.had && !A.cut && ORIGIN.x === A.ox && ORIGIN.z === A.oz && w > 1 && h > 1;
    if (fits) {
      const rt = AOB.rt;
      // (the shared texture only grows, in steps of 64, so views of other sizes don't make it anew each frame)
      if (rt.width < w || rt.height < h) rt.setSize(Math.max(rt.width, Math.ceil(w / 64) * 64), Math.max(rt.height, Math.ceil(h / 64) * 64));
      // (with the level's distance field on: the shade of deep streets and courtyards laid in as it is copied, field-gpu.js fieldAO)
      if (!(this.fieldK > 0 && fieldAO(r, src, rt, w, h, A.lastV, A.lastP, this.fieldK))) r.copyTextureToTexture(src, rt.texture);
      AOB.prevV.value.copy(A.lastV); AOB.prevP.value.copy(A.lastP); AOB.size.value.set(w, h);
    }
    AOB.k.value = fits ? A.k : 0;
    try { return draw.call(this.sp, frame); } finally {
      AOB.k.value = 0;
      A.lastV.copy(cam.matrixWorldInverse); A.lastP.copy(cam.projectionMatrix); A.ox = ORIGIN.x; A.oz = ORIGIN.z; A.had = true; A.cut = false;
    }
  }
  /** Sets the numbers from the view and tier, then draws. o: { ao (AO resolution, 0 = off), msaa, bloomScale, smooth, bloom, t, hurt, grade, glare, sunUV, sunCol, aspect }. */
  render(o) {
    // o.s2: SGSR 2's frame numbers (sgsr2.js SgsrFrame): the scene and effects at o.w x o.h, upscaled to o.fw x o.fh
    // (o.s2Plain: Qualcomm's shader as it was, without our changes: see sgsr2Gpu);
    // o.s1: the same sizes, upscaled by SGSR 1. o.live: the game on screen (drawn into a picture and shown);
    // o.mrt: the scene's pass also writes motion and the see-through mask (SGSR 2)
    const f = !this.clear && o.s2 ? o.s2 : null, s1 = !f && !!o.s1, live = !!o.live;
    DRAWN.n++;
    if (o.gi) { this.giRes = o.gi.res; this.giBox = o.gi.box; this.giSpacing = o.gi.spacing; this.giCache = o.gi.cache || null; }
    // gs.fx3d's screen effects and reflections have a key of their own: the chain is built again when it changes
    // (ray traced reflections: built again too when the traced level's lists on the chip are made anew, bigger)
    { const tr = o.refl?.traced || null, lt = this.clear ? null : o.lamps || null, xk = this.clear ? '' : fxPlan(this, o.fx) + (o.refl ? (tr ? '|traced' + tr.id + '.' + tr.gen + (tr.cache ? 'c' + tr.cache.id : '') + (tr.show ? 's' : '') + (o.refl.regen ? 'r' : '') + (o.refl.screen ? 'f' : '') + (o.refl.lite ? 'l' + o.refl.lite : '') : '|refl') : '') + (lt ? '|lamps' + lt.id + '.' + lt.gen : ''); this.lampTr = lt; this.reflOn = !!o.refl; this.tracer = tr; this.trScreen = !!(tr && o.refl.screen); this.trLite = tr && o.refl.lite || 0; this.regenOn = !!(tr && o.refl.regen); if (xk !== this.xKey) { this.xKey = xk; this.key = ''; } }
    const fx = !this.clear && o.ao > 0;
    this.aoBack = fx && o.aoBack !== false; this.fieldK = fx ? o.fieldShade || 0 : 0;   // (the distance field's shade laid into it: aoScene)
    this.s2Net = o.s2Net || null;
    this.build(fx, !!o.smooth && !f, o.msaa, f ? (o.s2Plain ? 'plain' : (o.s2Net ? 'net:' + o.s2Net.id : 'hand') + '#' + s2Shape(f.fsr)) : false, !this.clear && !!o.dofOn, !this.clear && !!o.shaftsOn, live, s1, !this.clear && !!o.volOn, !this.clear && !!o.mbOn, !!o.mrt, o.tone, !this.clear && !!o.lut, !this.clear && !!o.oit, !this.clear && !!o.flare, fx && o.gi ? (o.gi.packed ? 'packed' : o.gi.kind) : false, fx && o.spread ? o.spread : false, !this.clear && !!o.drops, fx && !!o.lensOn, !this.clear && !!o.film && o.bloom > 0 && o.bloomScale > 0 && (o.film.halation > 0 || o.film.streaks > 0), fx && !!o.skin && !!this.cam.isPerspectiveCamera, !this.clear && o.bloom > 0 && o.bloomScale > 0 && o.star ? o.star.plan : null);
    // (spread over frames: the camera this frame and last, before anything is drawn; stirred when a shadow map was drawn
    // again or the volumetric light's light moved, which change the picture though the camera didn't)
    if (this.spread) {
      let stir = !!o.shDrawn; const m = this.spVol && o.vol;
      if (m) { const k = this.volKey ||= new Float64Array(6), put = (i, x) => { if (k[i] !== x) { k[i] = x; stir = true; } };
        put(0, m.lDir.x); put(1, m.lDir.y); put(2, m.lDir.z); put(3, m.lPos.x); put(4, m.lPos.y); put(5, m.lPos.z);
        // (another light, its shadow map there or not yet (the first frame has none: the whole room lit), or other settings: what the
        // frames before gathered is of another light, so it starts again from this frame. Blended in at a fifth a frame, a game's first
        // frames, or a lamp turned on in place of the sun, kept the old light in the air for a dozen frames)
        const id = `${m.lt.x}|${m.map ? m.map.id : 0}|${m.density}|${m.far}|${m.g}|${m.tint.r},${m.tint.g},${m.tint.b}`;
        if (m.light !== this.volLight || id !== this.volId) { this.volLight = m.light; this.volId = id; this.spVol.fresh = true; } }
      if (this.giN?.isScreenBounce && this.spGI && o.gi) {
        const n = this.giN, sun = o.gi.sun;
        if (n.scale !== o.gi.scale || n.radius !== o.gi.radius || n.sun !== sun) stir = true;
        // Dimming the sun gradually should be smooth. A switch or a
        // changed gather radius invalidates the old irradiance entirely.
        if (n.radius !== o.gi.radius || Math.abs(sun - n.sun) > .4 * Math.max(sun, n.sun)) this.spGI.fresh = true;
        n.sun = sun;
      }
      this.SP.frame(this.cam, !!o.cut, stir, f ? f.jd : null);
    }
    // ambient occlusion in the shading (aoInShading): its share on the whole picture, and a cut since the last scene pass (aoScene)
    if (this.aoBack) { this.AO.direct.value = .9 * Math.max(0, Math.min(1, o.aoDirect ?? .25)); this.AO.invProj.value.copy(this.cam.projectionMatrixInverse); if (o.cut) this.AO.cut = true; }
    if (this.s1) this.s1.size(o.w, o.h);
    // the passes size themselves from the canvas: upscaled, the canvas is the screen's size, so scale them down
    const k = f || s1 ? (o.w + .5) / o.fw : 1;
    if (this.sp.getResolutionScale() !== k) this.sp.setResolutionScale(k);
    if (!this.clear) {
      const U = this.U;
      if (this.aoN && this.aoN.resolutionScale !== o.ao * k) { this.aoN.resolutionScale = o.ao * k; this.dnT?.setResolutionScale(o.ao * k); }
      // (three's SSGI sizes itself from the canvas, the screen's size under an upscaler: the picture's size, or half of it spread)
      if (this.giN && 'resolutionScale' in this.giN) this.giN.resolutionScale = (this.spGI ? .5 : 1) * k;
      this.bloomK.value = Math.max(0, o.bloom) * .8; this.bloomN.size(o.w, o.h, o.bloomScale || .5, o.bloom > 0 || !!o.flare, o.film?.streaks > 0);
      this.bigN.size(o.w, o.h, o.oled > 0 || o.react?.aim > 0);
      U.t.value = o.t; U.hurt.value = o.hurt; U.grain.value = o.grain ?? .035;
      const rx = o.react; U.pain.value = rx ? rx.pain : 0; U.low.value = rx ? rx.low : 0; U.beat.value = rx ? rx.beat : 0; U.aimK.value = rx ? rx.aim : 0;
      const fm = o.film; U.fringe.value = fm ? fm.fringe : .012; U.gLum.value = fm ? 1 : 0; U.gSize.value = fm ? fm.grainSize : 1; U.gCol.value = fm ? fm.grainColour : 0; U.flick.value = fm ? fm.flicker : 0;
      if (fm) { U.hal.value = fm.halation; U.streak.value = fm.streaks; U.streakLen.value = fm.streakLength; U.halTint.value.copy(fm.halationTint); U.streakTint.value.copy(fm.streakTint); }
      // (the canvas holds sRGB-encoded colours, 1 paper white, and the screen's headroom is in light: a highlight at 2x the light is
      // 1.35 encoded, not 2, which is near 5x the light and clipped to another colour wherever the screen has less room)
      if (this.r.gsHdr) { U.hdrK.value = Math.max(0, srgbEnc(o.headroom ?? 2) - 1); U.hdrExp.value = this.r.toneMappingExposure; }
      U.oled.value = o.oled || 0; U.oledExp.value = this.r.toneMappingExposure;
      const g = o.grade; U.gradeOn.value = g ? 1 : 0;
      if (g) { U.sat.value = g.sat; U.con.value = g.con; U.lo.value.copy(g.lo); U.hi.value.copy(g.hi); }
      if (this.giT) this.giT.setSize(o.w, o.h);
      SKIN_SCATTER.value = this.skinOn ? 1 : 0;
      if (this.skinOn) { const P = this.cam.projectionMatrix.elements, S = this.skinU; this.skinA.setSize(o.w, o.h); this.skinB.setSize(o.w, o.h);
        S.mm.value.set(P[0] * .0005, P[5] * .0005); S.nf.value.set(this.cam.near, this.cam.far); S.reach.value = o.skinReach ?? 1; }
      if (this.giN instanceof ScreenBounce && o.gi) {
        this.giN.scale = o.gi.scale;
        this.giN.radius = o.gi.radius;
      }
      if (o.gi) { U.giK.value = o.gi.strength; if (o.gi.rebuild && this.giN?.volume) this.giN.needsUpdate = true; if (this.giN?.isCascades) { this.giN.spacing = o.gi.spacing; this.giN.U.reach.value = o.gi.reach; } if (o.gi.cache && this.lcU) TR.cacheFrame(this, this.cam, o.gi.grid, o.gi.follow); }
      U.glare.value = o.glare; U.sunUV.value.set(o.sunUV.x, 1 - o.sunUV.y); U.sunCol.value.copy(o.sunCol); U.aspect.value = o.aspect;
      U.px.value.set(1 / o.w, 1 / o.h);
      // (o.fxK: the effects hd3d.js's ladder draws smaller by their cost, FXS; only picture sizes change)
      const fk = o.fxK || NO_FXK, rs = o.refl ? o.refl.scale * fk.reflections : 0;
      fxFrame(this, o.w, o.h, k); if (o.refl) { reflFrame(this, o.w, o.h, rs * k); if (this.tracer) TR.traceFrame(this, o.w, o.h, rs, { cut: !!o.cut, f, ref: o.refl.ref || 0 }); }
      if (this.lmG) TR.lampFrame(this, o.w, o.h, { cut: !!o.cut, f, show: o.lampShow || 0 });
      if (o.drops) { const D = this.D, v = o.drops.vecs; for (let i = 0; i < DROPS_N; i++) D.drops.array[i].copy(v[i]); D.dropN.value = o.drops.count; }
      if (o.star) { U.starK.value = o.star.strength; U.starLen.value = o.star.length; U.starTurn.value = o.star.turn; U.starTint.value.copy(o.star.tint); }
      if (o.flare) { const F = this.F, f = o.flare; F.tint.value.copy(f.tint); F.th.value = f.threshold; F.sp.value = f.spacing; F.fade.value = f.fade; F.k.value = f.strength; F.dk.value = f.dirt; F.dirt.value = f.dirtTex; }
      if (this.lutN) { this.lutN.lutNode.value = o.lut; this.lutN.size.value = o.lut.image.width; U.lutK.value = Math.min(1, o.lutK ?? 1); }
      if (this.lensN) this.lensN.set(o.lensL, o.near, o.far, o.h);
      if (this.dofT) { this.dofT.setSize(o.w, o.h); const L = o.lens; U.lens.value.set(L ? L[0] : 0, L ? L[1] : 0, L ? L[2] : 0, L ? L[3] : 0); U.cn.value = o.near; U.cf.value = o.far; }
      const V = this.V, cam = this.cam;
      if (this.volT || this.mbT) { V.invProj.value.copy(cam.projectionMatrixInverse); V.camWorld.value.copy(cam.matrixWorld); }
      if (this.volT) {
        const m = o.vol, vk = (o.fxK || NO_FXK).vol; this.volT.setSize(Math.max(8, Math.round(o.w / 2 * vk)), Math.max(8, Math.round(o.h / 2 * vk))); this.baseT.setSize(o.w, o.h);
        this.volPx.value.set(1 / this.volT.renderTarget.width, 1 / this.volT.renderTarget.height);
        if (m) {
          this.volShadow.value = m.map || NO_SHADOW; if (m.shadowM) V.shM.value = m.shadowM; cam.getWorldPosition(V.camPos.value);
          V.lDir.value.copy(m.lDir); V.lPos.value.copy(m.lPos); V.lt.value.copy(m.lt); V.k.value.set(m.density, m.far, m.g, m.map ? 1 : 0); V.steps.value = this.spVol ? Math.max(6, Math.ceil(m.steps / 3)) : m.steps; V.tint.value.copy(m.tint);
        } else { V.tint.value.setRGB(0, 0, 0); V.steps.value = 1; }
      }
      if (this.mbT) { this.mbT.setSize(o.w, o.h); { const tw = Math.max(1, Math.ceil(o.w / 16)), th = Math.max(1, Math.ceil(o.h / 16)); this.mbTile.setSize(tw, th); this.mbTilePx.value.set(1 / tw, 1 / th); } const m = o.mb; if (m) { V.prevVP.value.copy(m.prevVP); V.mb.value.copy(m.mb); V.mbObj.value = m.obj; } else V.mb.value.set(0, 0, 0, 1); }
      if (this.shM) { const sk = (o.fxK || NO_FXK).shafts, bw = Math.max(8, Math.round(o.w / 4 * sk)), bh = Math.max(8, Math.round(o.h / 4 * sk)); this.shM.setSize(bw, bh); this.shB.setSize(bw, bh); U.shaft.value = o.shaft || 0; if (o.shaftCol) U.shaftTint.value.copy(o.shaftCol);
        const t = Math.max(1.1, o.shaftAt ?? 1.1), lit = t > 1.1; U.shThr.value = t; U.shHi.value = lit ? t * 1.2 : t * 2.2; U.shCap.value = lit ? t * 1.2 : 1e9; U.shGain.value = 1.1 / t; }
    }
    // (ray traced reflections: the first frames with new lists on the chip are a trial; a chip that won't take them goes back to screen-space ones)
    { const t = this.tracer || (this.lmG ? this.lampTr : null); if (t?.trial > 0) return t.tried(() => this.present(o, f, live)); }
    return this.present(o, f, live);
  }
  present(o, f, live) {
    if (live) return this.liveFrame(o, f);
    if (this.s2) { this.s2.light = !!o.s2Light; this.s2.size(o.w, o.h, o.fw, o.fh); this.s2.set(f); this.s2.render(this.r); }
    else this.pp.render();
    if (o.sunMask && this.sp && !this.clear) sunMask(this.r, this.sp.getTextureNode('depth').value, this.cam, o.sunMask);
  }

  /* ---------- the game on screen: drawn frames, still frames ---------- */
  // Each frame is drawn into a picture (SGSR 2's own, or one of ours) and shown by a copy that adds the last
  // touches, so a still scene can be shown again without drawing it (showLast).
  liveFrame(o, f) {
    const r = this.r, sp = this.sp, cam = this.cam;
    let color;
    if (this.s2) { this.s2.light = !!o.s2Light; this.s2.size(o.w, o.h, o.fw, o.fh); this.s2.set(f); this.s2.render(r, false); color = this.s2.last(); }
    else {
      const rt = this.liveRT ||= new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
      if (rt.width !== o.fw || rt.height !== o.fh) rt.setSize(o.fw, o.fh);
      const was = r.getRenderTarget(); r.setRenderTarget(rt);
      try { this.pp.render(); } finally { r.setRenderTarget(was); }
      color = rt.texture;
    }
    // the sun mask from this frame's depth, for the next frame's sun (sunmask-gpu.js; hd3d.js sunMaskFrame says what goes in it)
    if (o.sunMask) sunMask(r, sp.getTextureNode('depth').value, cam, o.sunMask);
    this.lastColor = color;
    if (o.still) (this.still ||= new StillCheck(r)).check(color, o.fw, o.fh);
    this.show(color);
  }
  /** Shows the last frame again (a still scene that isn't drawn this refresh). */
  showLast() { if (!this.lastColor) return false; this.show(this.lastColor); return true; }
  // a picture onto the screen (already tone mapped and in sRGB), with the last touches (AR: as it is, see-through)
  show(tex) {
    if (!this.showQ) {
      const m = new NodeMaterial(), T = this.showT = texture(tex), U = this.U; m.name = 'Show frame';
      m.fragmentNode = this.clear ? T.sample(screenUV) : Fn(() => vec4(touches(U, T.sample(screenUV).rgb, U.gt, U.gk), 1))();
      this.showQ = new QuadMesh(m);
    }
    this.showT.value = tex; this.U.gt.value = (this.U.gt.value + .37) % 10;
    const r = this.r, tm = r.toneMapping, cs = r.outputColorSpace; r.toneMapping = NoToneMapping; r.outputColorSpace = LinearSRGBColorSpace;
    try { r.setRenderTarget(null); this.showQ.render(r); } finally { r.toneMapping = tm; r.outputColorSpace = cs; }
  }
  releasePasses() {
    // RTTNode owns the full-screen material as well as the render target.
    // Releasing just its texture left the shader referencing the scene
    // through its PassNode after a card switch or a quality change.
    for (const k of ['aoN', 'dnN', 'dnT', 'bloomN', 'bigN', 's2', 's1', 'dofT', 'shM', 'shB',
      'volT', 'baseT', 'mbT', 'mbTile', 'skinA', 'skinB', 'oitT', 'giN', 'giT',
      'spAO', 'spVol', 'spGI', 'lensN', 'sp']) {
      this[k]?.dispose?.();
      this[k] = null;
    }
    this.SP = this.lcU = null;
    this.spread = ''; this.skinOn = false;
    fxDispose(this); reflDispose(this); TR?.traceDispose(this); TR?.lampDispose(this);
  }
  dispose() {
    this.releasePasses();
    this.pp.dispose();
    this.still?.dispose(); this.liveRT?.dispose(); this.showQ?.material.dispose(); this.still = this.liveRT = this.showQ = null; this.lastColor = null;
    this._bf?.rt.dispose(); this._bf = null;
    this.occM?.dispose(); this.eyeM?.dispose(); this.occM = this.eyeM = null;
    this.busyM?.dispose(); this.dsM?.dispose(); this.busyM = this.dsM = null;   // (the visual masking map and the detail meter, hd3d.js)
  }
}
export { gpuSparks } from './particles-gpu.js';
