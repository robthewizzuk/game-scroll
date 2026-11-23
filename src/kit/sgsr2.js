// Snapdragon Game Super Resolution 2 (SGSR 2), by Qualcomm: temporal upscaling. Each frame the camera
// is nudged by a fraction of a pixel (a Halton pattern), and the upscale pass blends the new small
// picture into the full-size picture of the frames before, moved to where things are now. Over a few
// frames that gives a sharper, steadier picture than one frame can (SGSR 1), with smoother edges.
// Used by Next Gen (hd3d.js) when the 3D is drawn below the screen's size; AR, screen-space
// reflections keep SGSR 1 or a plain stretch.
//
// Ported to WebGL 2 from sgsr/v2/include/glsl_2_pass_fs (sgsr2_convert.fs, sgsr2_upscale.fs) in
// github.com/SnapdragonStudios/snapdragon-gsr. Changes: textureGather (not in WebGL 2) is done with
// four texelFetch reads; there is no motion vector buffer, so every pixel's motion comes from its depth
// and the camera's move (the shader's own fallback); depth is WebGL's 0..1, turned into -1..1 for the
// reprojection; texelFetch reads are clamped to the picture; it reads three.js's vUv; the output's
// alpha is ours (below). (The WebGPU version is hd3d-gpu.js sgsr2Gpu, written in TSL from the same two
// passes, with per-pixel motion.)
//
// Two changes of ours to the upscale pass, the same as the WebGPU version's and each kept because it
// measured better (scripts/upscale-compare.cjs); S2_TUNED off is Qualcomm's shader as it was:
// - the history is read sharply (Catmull-Rom in 5 reads) where the shader read it bilinearly. It is read
//   again every frame the camera moves, and bilinear softens it a little each time
// - a pixel that stays put settles: how long it has been left alone is kept in the history's alpha and
//   makes the history count for more there, up to S2_HOLD times, so a still picture shimmers less on
//   thin things and edges. Anything that moves, or a cut, starts from the usual again
// And see-through things (glass, water, smoke, sparks, rain), which three's WebGL materials cannot write beside the
// picture as WebGPU's scene pass does: SeePass draws them once more for a mask of how much of each pixel they
// cover, the convert pass carries it, and behind them the upscale pass switches our hold off and lets the picture
// gather (the rule, and why: hd3d-gpu.js sgsr2Gpu's inputs, docs/nextgen-3d.md)
//
// ---------------------------------------------------------------------------------------------------
// Copyright (c) 2024, Qualcomm Innovation Center, Inc. All rights reserved.
//
// Redistribution and use in source and binary forms, with or without modification, are permitted
// provided that the following conditions are met:
//
// 1. Redistributions of source code must retain the above copyright notice, this list of conditions
//    and the following disclaimer.
// 2. Redistributions in binary form must reproduce the above copyright notice, this list of
//    conditions and the following disclaimer in the documentation and/or other materials provided
//    with the distribution.
// 3. Neither the name of the copyright holder nor the names of its contributors may be used to
//    endorse or promote products derived from this software without specific prior written
//    permission.
//
// THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR
// IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND
// FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR
// CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
// DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
// DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER
// IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT
// OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
//
// SPDX-License-Identifier: BSD-3-Clause
// ---------------------------------------------------------------------------------------------------

import { ShaderMaterial, WebGLRenderTarget, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Vector2, Matrix4, RedFormat, NearestFilter, Vector4, Color, DataTexture, NormalBlending, NoBlending } from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { netText } from './gssr-net.js';
import { thingsOf } from './scene-list.js';

/** How many times more the history counts for in a pixel that has settled (both versions). */
export const S2_HOLD = 4;
// FSR 3.1's tricks as switches (HD.sgsrFsr, tests): [depth clip: 0 SGSR 2's, 1 the larger of it and disocclusion,
// 2 disocclusion alone; locks 0/1; disocclusion from each pixel's own depth 1 or the nearest round it 0; settling
// undone where uncovered 0/1; shading change: how strongly (0 off); flicker hold 0/1; the flicker hold only where
// the pixel has settled 0/1; the history read sharply 1, or plainly as Qualcomm's shader reads it 0 (left out: 1);
// the cut check 0/1 (left out: 1)]. The locks are off: on the Fold they were about 0.4 ms a frame (a tenth of GSSR), and
// upscale-compare scored every run the same without them, settled or not (Rob chose to drop them, 2026-11-23)
export const FSR_X = [0, 0, 0, 0, 0, 1, 1, 1, 1];
// The cut check (both versions). A cut the game announces (v.cut()), another view or a long pause starts the history
// again. One nobody announces used to go unseen wherever nothing moved: another scene from the same camera, a light
// switched on, a flash. The history there counted as good, a settled pixel's four times over, and the old picture
// showed through the new for the frames after (a scene swapped under a still camera: 2.63 of 255 from the true
// picture over the next 8 frames against .67 with nothing changed, and 1.18 with the check). Frame generation had a
// check for this (FSR 3's scene change check: the two frames' brightness spread far apart, or the last frame
// matching nowhere once moved along the optical flow). This is its second half with the game's own motion in place
// of the flow, which is what the history is moved by: on a grid of CUT_GRID x CUT_GRID points, the history where each
// point came from against the new frame's five small pixels there, and a point misses where the history lies outside
// their range by more than CUT_GAP (in screen colour, 0..1). Where more than S2_CUT of the points that have a history
// miss, most of it is of something else, and the frame starts again as an announced cut does. (The brightness spread
// itself was tried and left out: a spread in bins jumps when a flat area moves one bin, as in any fade, and a flight
// through the forest's firs tripped it on ordinary frames.)
// What it reads (the engine test scenes flown at 30 steps a second, scripts/detail-test/cuts.html, and the made-up
// cuts of scripts/upscale-compare, on WebGPU and WebGL alike within a few hundredths): real cuts .58 to .76 (another
// scene, the camera somewhere else, the sun two and a half times as bright); ordinary flight under .15 in 99 frames of
// 100, most frames under .02; and single frames between: the camera coming out through a fir .46 to .59 (most of the
// screen new: a reset is right, and harmless where the line lets one by), an explosion lighting a yard .40 to .43, the coast's jeep leaving the road .28 on
// WebGPU and .43 on WebGL (the camera's drop over busy sand). The line is at .5, between those and the real cuts:
// at .4 the last two were called (a moment of rough edges for nothing).
// A picture that changes that much every frame (a strobe, static) would start again every frame and never gather
// anything, so the check has a budget: each cut it calls spends CUT_SPEND, a frame gives one back, and it calls none
// while CUT_SPEND or more is spent. Two close together are let by (a flash going on and off), then one in CUT_SPEND frames.
export const CUT_GRID = 48, CUT_GAP = .1, S2_CUT = .5, CUT_SPEND = 12, CUT_BLOCK = 8;
// A young history. The cut check's pixel also counts the frames since the history last started again (w; 64 at most).
// GSSR's blend trusted a history fully from its first frame: after a cut the first frame (the small picture alone,
// soft) counted four or five times what each new frame brought, so it showed for 16 frames and more and the picture
// took about half a second to sharpen. A young history now counts as part uncovered, as
// FSR's does (its depth factor at least 1 - age x S2_YOUNG: fully trusted after 33 frames). scripts/upscale-compare,
// the 8 frames after the event, WebGPU: another scene .93 to .83, a flash 1.01 to .91, and the still run (scored from
// its 24th frame after a cut) .66 to .60; .01 and .02 scored the same and shimmered more on thin things, .05 to .2 less
// gained. Only where the cut check runs (it holds the count).
export const S2_YOUNG = .03;
/** A half float's 16 bits as a number (tests read the cut check's one pixel). */
export const fromHalf = h => { const e = (h >> 10) & 31, m = h & 1023, v = e === 0 ? m * 2 ** -24 : e === 31 ? (m ? NaN : Infinity) : (1 + m / 1024) * 2 ** (e - 15); return h & 32768 ? -v : v; };

// (S2_CUT: the cut check's answer, read here once a corner and handed to every pixel as it is)
const VERT = /* glsl */`varying vec2 vUv;
  #ifdef S2_CUT
  uniform highp sampler2D CutCheck; flat varying highp float vCut, vAge;
  #endif
  void main() {
    vUv = uv;
    #ifdef S2_CUT
    vec4 cutPx = texelFetch(CutCheck, ivec2(0), 0); vCut = cutPx.r; vAge = cutPx.a;
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
// whether the history starts again: a cut announced (resetU) or one the cut check saw (vCut)
const RESET = /* glsl */`
  uniform highp float resetU;
  #ifdef S2_CUT
  flat varying highp float vCut, vAge;
  #define reset max(resetU, vCut)
  #else
  #define reset resetU
  #endif`;
// The cut check (the numbers and the why above), in three steps. It was one pixel that went through all 2,304 points
// itself, one after another: 2.0 ms of the Fold's chip a frame (Rob's tour, 2026-11-23), about as much as the blend.
// Now each point is a pixel of its own (CUTPOINTS: x whether it missed, y whether it had a history), a 6 x 6 picture
// adds them up 8 x 8 at a time (CUTSUM, as shares of 64) and the one pixel adds those 36 (CUTCHECK). x: whether this
// frame is a cut, y: what is spent of the cuts it may call, z: the share of the history that missed, w: the frames since
// the history last started again (S2_YOUNG)
const CUTPOINTS = /* glsl */`
  precision highp float;
  precision highp int;
  uniform highp sampler2D InputColor, MotionDepthClipAlphaBuffer, PrevOutput;
  uniform vec2 renderSize;
  void main() {
    ivec2 hi = ivec2(renderSize) - 1;
    vec2 q = gl_FragCoord.xy / float(CUT_GRID);
    ivec2 P = clamp(ivec2(q * renderSize), ivec2(0), hi);
    vec2 pu = q - 0.5 * texelFetch(MotionDepthClipAlphaBuffer, P, 0).xy;
    vec3 hc = textureLod(PrevOutput, clamp(pu, 0.0, 1.0), 0.0).rgb, lo = texelFetch(InputColor, P, 0).rgb, top = lo, c;
    c = texelFetch(InputColor, clamp(P + ivec2(0, 1), ivec2(0), hi), 0).rgb; lo = min(lo, c); top = max(top, c);
    c = texelFetch(InputColor, clamp(P + ivec2(1, 0), ivec2(0), hi), 0).rgb; lo = min(lo, c); top = max(top, c);
    c = texelFetch(InputColor, clamp(P + ivec2(-1, 0), ivec2(0), hi), 0).rgb; lo = min(lo, c); top = max(top, c);
    c = texelFetch(InputColor, clamp(P + ivec2(0, -1), ivec2(0), hi), 0).rgb; lo = min(lo, c); top = max(top, c);
    vec3 gap = max(max(lo - hc, hc - top), vec3(0.0));
    bool had = all(greaterThanEqual(pu, vec2(0.0))) && all(lessThanEqual(pu, vec2(1.0)));
    gl_FragColor = vec4(had && max(max(gap.x, gap.y), gap.z) > CUT_GAP ? 1.0 : 0.0, had ? 1.0 : 0.0, 0.0, 1.0);
  }`;
const CUTSUM = /* glsl */`
  precision highp float;
  precision highp int;
  uniform highp sampler2D CutPoints;
  void main() {
    ivec2 b = ivec2(gl_FragCoord.xy) * CUT_BLOCK; vec2 s = vec2(0.0);
    for (int j = 0; j < CUT_BLOCK; j++) for (int i = 0; i < CUT_BLOCK; i++) s += texelFetch(CutPoints, b + ivec2(i, j), 0).rg;
    gl_FragColor = vec4(s / float(CUT_BLOCK * CUT_BLOCK), 0.0, 1.0);
  }`;
const CUTCHECK = /* glsl */`
  precision highp float;
  precision highp int;
  uniform highp sampler2D CutSums, CutPrev;
  uniform float resetU, cutLine;
  void main() {
    const int N = CUT_GRID / CUT_BLOCK; vec2 s = vec2(0.0);
    for (int i = 0; i < N * N; i++) s += texelFetch(CutSums, ivec2(i % N, i / N), 0).rg;
    s *= float(CUT_BLOCK * CUT_BLOCK);
    float miss = s.x, had = s.y, n = float(CUT_GRID * CUT_GRID), share = had > n * 0.1 ? miss / max(had, 1.0) : 0.0, spent = texelFetch(CutPrev, ivec2(0), 0).g;
    bool cut = share > cutLine && resetU < 0.5 && spent < CUT_SPEND;
    float age = cut || resetU > 0.5 ? 0.0 : min(texelFetch(CutPrev, ivec2(0), 0).a + 1.0, 64.0);
    gl_FragColor = vec4(cut ? 1.0 : 0.0, cut ? spent + CUT_SPEND : max(spent - 1.0, 0.0), share, age);
  }`;

// Convert: per low-res pixel, the motion back to last frame (from depth and the camera's move) and how
// much the depth jumps around it (depth clip: history is less trusted at edges in depth).
const CONVERT = /* glsl */`
  precision highp float;
  precision highp int;
  uniform highp sampler2D InputDepth, PrevDepth;
  uniform sampler2D SeeMask;
  uniform float seeOn;
  uniform mat4 clipToPrevClip;
  uniform vec2 renderSize, renderSizeRcp, cameraNF, jitterMove;
  uniform float cameraFovAngleHor, orthoCam;
  uniform vec4 fsrX;
  varying vec2 vUv;
  // a depth (0..1) as a distance from the camera
  float dist(float d) {
    float n = cameraNF.x, f = cameraNF.y;
    return orthoCam > 0.5 ? n + d * (f - n) : n * f / (f - d * (f - n));
  }

  // textureGather(InputDepth, coord, 0) with four texelFetch reads
  vec4 gatherD(vec2 coord) {
    ivec2 size = ivec2(renderSize), hi = size - 1;
    ivec2 p = ivec2(floor(coord * renderSize - 0.5));
    ivec2 p00 = clamp(p, ivec2(0), hi), p11 = clamp(p + 1, ivec2(0), hi);
    return vec4(texelFetch(InputDepth, ivec2(p00.x, p11.y), 0).r, texelFetch(InputDepth, p11, 0).r,
                texelFetch(InputDepth, ivec2(p11.x, p00.y), 0).r, texelFetch(InputDepth, p00, 0).r);
  }

  void main() {
    vec2 texCoord = vUv;
    vec2 gatherCoord = texCoord - vec2(0.5) * renderSizeRcp;
    vec4 btmLeft = gatherD(gatherCoord);
    vec4 btmRight = gatherD(gatherCoord + vec2(renderSizeRcp.x * 2.0, 0.0));
    vec4 topLeft = gatherD(gatherCoord + vec2(0.0, renderSizeRcp.y * 2.0));
    vec4 topRight = gatherD(gatherCoord + renderSizeRcp * 2.0);
    float maxC = min(min(min(btmLeft.z, btmRight.w), topLeft.y), topRight.x);
    float btmLeft4 = min(min(min(btmLeft.y, btmLeft.x), btmLeft.z), btmLeft.w);
    float btmLeftMax9 = min(topLeft.x, min(min(maxC, btmLeft4), btmRight.x));

    float depthclip = 0.0;
    if (maxC < 1.0 - 1.0e-05) {
      float btmRight4 = min(min(min(btmRight.y, btmRight.x), btmRight.z), btmRight.w);
      float topLeft4 = min(min(min(topLeft.y, topLeft.x), topLeft.z), topLeft.w);
      float topRight4 = min(min(min(topRight.y, topRight.x), topRight.z), topRight.w);
      float Wdepth = 0.0;
      float Ksep_Kfov_diagonal = 1.37e-05 * cameraFovAngleHor * length(renderSize);
      float Depthsep = Ksep_Kfov_diagonal * (1.0 - maxC);
      const float EPSILON = 1.19e-07;
      Wdepth += clamp(Depthsep / (abs(maxC - btmLeft4) + EPSILON), 0.0, 1.0);
      Wdepth += clamp(Depthsep / (abs(maxC - btmRight4) + EPSILON), 0.0, 1.0);
      Wdepth += clamp(Depthsep / (abs(maxC - topLeft4) + EPSILON), 0.0, 1.0);
      Wdepth += clamp(Depthsep / (abs(maxC - topRight4) + EPSILON), 0.0, 1.0);
      depthclip = clamp(1.0 - Wdepth * 0.25, 0.0, 1.0);
    }

    // no motion vectors: reproject the nearest depth with the camera's move
    vec2 ScreenPos = 2.0 * texCoord - 1.0;
    vec4 PreClip = clipToPrevClip * vec4(ScreenPos, btmLeftMax9 * 2.0 - 1.0, 1.0);
    vec2 motion = ScreenPos - PreClip.xy / PreClip.w;

    #ifdef S2_DIS
    // disocclusion (FSR 3.1's, as hd3d-gpu.js sgsr2Gpu: from last frame's own depth): where last frame had
    // something nearer at the place this pixel came from, this surface was hidden behind it then
    // (this pixel's own depth, or the nearest in the 3 x 3 round it)
    ivec2 P0 = ivec2(gl_FragCoord.xy), hiP = ivec2(renderSize) - 1;
    float own = texelFetch(InputDepth, P0, 0).r, nz = own;
    for (int i = 0; i < 9; i++) nz = min(nz, texelFetch(InputDepth, clamp(P0 + ivec2(i - (i / 3) * 3 - 1, i / 3 - 1), ivec2(0), hiP), 0).r);
    vec4 PreOwn = clipToPrevClip * vec4(ScreenPos, (fsrX.z > 0.5 ? own : nz) * 2.0 - 1.0, 1.0);
    float want = dist(clamp(PreOwn.z / PreOwn.w * 0.5 + 0.5, 0.0, 1.0));
    // (last frame's pixels were drawn a jitter step apart from this frame's: read them where this one's point fell)
    vec2 pp = (texCoord - 0.5 * motion) * renderSize - 0.5 + jitterMove;
    ivec2 b0 = ivec2(floor(pp)); vec2 fr = pp - floor(pp);
    float K = 1.37e-05 * length(renderSize * 0.5);
    bool nearer = true; float acc = 0.0, ws = 0.0;
    for (int i = 0; i < 4; i++) {
      ivec2 o = ivec2(i - (i / 2) * 2, i / 2), q = b0 + o;
      float w = (o.x == 1 ? fr.x : 1.0 - fr.x) * (o.y == 1 ? fr.y : 1.0 - fr.y);
      if (w <= 1.0e-3 || any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, ivec2(renderSize)))) continue;
      float was = texelFetch(PrevDepth, q, 0).r, diff = want - was;
      if (diff <= 1.0e-6) nearer = false;
      acc += clamp(K * max(want, was) / max(diff, 1.0e-6), 0.0, 1.0) * w; ws += w;
    }
    float dis = (nearer && ws > 0.0) ? clamp(1.0 - acc / ws, 0.0, 1.0) : 0.0;
    float df = fsrX.x < 0.5 ? depthclip : fsrX.x < 1.5 ? max(depthclip, dis) : dis;
    #else
    float df = depthclip;
    #endif
    // how much of the pixel see-through things cover (SeePass below), in the lower half of the number (0 .. .5), and 1
    // where it is covered whole (rain, snow, steam: marked userData.reactive, or anything thick enough). The upscale
    // pass reads this between pixels: beside a whole streak it reads as part cover, which is right (the streak has
    // just arrived there or is about to), and a pane's cover never reads as whole (as hd3d-gpu.js sgsr2Gpu)
    float see = 0.0;
    if (seeOn > 0.5) { float c = texelFetch(SeeMask, ivec2(gl_FragCoord.xy), 0).a; see = mix(c * 0.5, 1.0, smoothstep(0.85, 0.95, c)); }
    gl_FragColor = vec4(motion, df, see);
  }`;

// this frame's depth as distances, kept for the next frame's disocclusion
const DEPTHLIN = /* glsl */`
  precision highp float;
  uniform highp sampler2D InputDepth;
  uniform vec2 cameraNF;
  uniform float orthoCam;
  // a depth (0..1) as a distance from the camera
  float dist(float d) {
    float n = cameraNF.x, f = cameraNF.y;
    return orthoCam > 0.5 ? n + d * (f - n) : n * f / (f - d * (f - n));
  }
  void main() { gl_FragColor = vec4(dist(texelFetch(InputDepth, ivec2(gl_FragCoord.xy), 0).r), 0.0, 0.0, 1.0); }`;

// FSR 3.1's shading change and luma instability (ffx_fsr3upscaler_shading_change_pyramid.h,
// ffx_fsr3upscaler_luma_instability.h), as hd3d-gpu.js sgsr2Gpu, at the render size from the finished small
// picture. Where each small pixel came from last frame (its motion, and last frame's pixels a jitter step apart),
// whether it is on the picture, and how fast it moves (in pixels of a 4K screen)
const CAMEFROM = /* glsl */`
  precision highp float;
  precision highp int;
  uniform highp sampler2D InputColor, MotionDepthClipAlphaBuffer, LumHist;
  uniform vec2 renderSize, jitterMove;
  ${RESET}
  float lumOf(vec3 c) { return max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1.0e-4); }
  vec4 cameFrom(ivec2 P, vec2 M) {
    vec2 pu = (vec2(P) + 0.5) / renderSize - 0.5 * M;
    bool on = all(greaterThanEqual(pu, vec2(0.0))) && all(lessThanEqual(pu, vec2(1.0))) && reset < 0.5;
    return vec4(pu * renderSize + jitterMove, on ? 1.0 : 0.0, length(M * 0.5 * vec2(3840.0, 2160.0)));
  }`;
// this frame's brightness, then last frame's three (read where this pixel came from)
const LUMHIST = CAMEFROM + /* glsl */`
  void main() {
    ivec2 P = ivec2(gl_FragCoord.xy);
    vec4 cf = cameFrom(P, texelFetch(MotionDepthClipAlphaBuffer, P, 0).xy);
    vec4 h = texture(LumHist, cf.xy / renderSize) * cf.z;
    gl_FragColor = vec4(lumOf(texelFetch(InputColor, P, 0).rgb), h.xyz);
  }`;
// the change in brightness (the smallest difference between this frame's five pixels round here and last frame's
// five round where it came from: a pixel stepping by a jitter step matches a neighbour, so no change) and its sign,
// read as a patch's average from the smaller copies; and whether it flickers (brighter, then darker, then brighter
// again: it matches one of the three frames before last better than last frame's, on the same side)
const CHANGES = CAMEFROM + /* glsl */`
  float rd(float a, float b) { return sign(a - b) * (1.0 - min(a, b) / max(a, b)); }
  float mdm(float a, float b) { return min(a, b) / max(max(a, b), 1.0e-6); }
  void main() {
    ivec2 P = ivec2(gl_FragCoord.xy), hi = ivec2(renderSize) - 1;
    vec4 m = texelFetch(MotionDepthClipAlphaBuffer, P, 0), cf = cameFrom(P, m.xy);
    ivec2 Q = ivec2(floor(cf.xy));
    ivec2 X[5] = ivec2[5](ivec2(0, 0), ivec2(-1, 0), ivec2(1, 0), ivec2(0, -1), ivec2(0, 1));
    float cur[5], was[5];
    for (int i = 0; i < 5; i++) {
      cur[i] = lumOf(texelFetch(InputColor, clamp(P + X[i], ivec2(0), hi), 0).rgb);
      was[i] = max(texelFetch(LumHist, clamp(Q + X[i], ivec2(0), hi), 0).x, 1.0e-4);
    }
    float best = rd(cur[0], was[0]);
    for (int i = 0; i < 5; i++) for (int j = 0; j < 5; j++) { float d = rd(cur[i], was[j]); if (abs(d) < abs(best)) best = d; }
    float diff = best * cf.z;
    // the flicker hold
    vec4 h = texture(LumHist, cf.xy / renderSize);
    float Lc = cur[0], s0 = mdm(Lc, h.x), d0 = Lc - h.x, ms = s0;
    if (sign(d0) == sign(Lc - h.y)) ms = max(ms, mdm(Lc, h.y));
    if (sign(d0) == sign(Lc - h.z)) ms = max(ms, mdm(Lc, h.z));
    if (sign(d0) == sign(Lc - h.w)) ms = max(ms, mdm(Lc, h.w));
    float inst = (ms > s0 && s0 < 1.0 && h.w > 0.0) ? 1.0 : 0.0;
    inst *= cf.z * (1.0 - clamp(cf.w / 20.0, 0.0, 1.0)) * (1.0 - m.z);
    gl_FragColor = vec4(diff, diff == 0.0 ? 0.0 : sign(diff), inst, 0.0);
  }`;

// The flicker hold alone (the shape GSSR ships in: no disocclusion, no shading change): the two passes above as
// one that draws two pictures, the brightness history and beside it whether the pixel flickers, with none of the
// change in brightness (ten reads and twenty-five comparisons a pixel that only the shading change reads)
const FLICKER = CAMEFROM + /* glsl */`
  layout(location = 1) out highp vec4 gsFlicker;
  float mdm(float a, float b) { return min(a, b) / max(max(a, b), 1.0e-6); }
  void main() {
    ivec2 P = ivec2(gl_FragCoord.xy);
    vec4 m = texelFetch(MotionDepthClipAlphaBuffer, P, 0), cf = cameFrom(P, m.xy);
    vec4 h = texture(LumHist, cf.xy / renderSize);
    float Lc = lumOf(texelFetch(InputColor, P, 0).rgb), s0 = mdm(Lc, h.x), d0 = Lc - h.x, ms = s0;
    if (sign(d0) == sign(Lc - h.y)) ms = max(ms, mdm(Lc, h.y));
    if (sign(d0) == sign(Lc - h.z)) ms = max(ms, mdm(Lc, h.z));
    if (sign(d0) == sign(Lc - h.w)) ms = max(ms, mdm(Lc, h.w));
    float inst = (ms > s0 && s0 < 1.0 && h.w > 0.0) ? 1.0 : 0.0;
    inst *= cf.z * (1.0 - clamp(cf.w / 20.0, 0.0, 1.0)) * (1.0 - m.z);
    gl_FragColor = vec4(Lc, h.xyz * cf.z);
    gsFlicker = vec4(inst, 0.0, 0.0, 1.0);
  }`;

// Upscale: a Lanczos filter of the 5 nearest low-res pixels, a colour box from them, history clamped
// to that box, then blended.
const UPSCALE = /* glsl */`
  precision mediump float;
  precision highp int;
  uniform mediump sampler2D PrevOutput, MotionDepthClipAlphaBuffer, InputColor, LockHist;
  uniform highp sampler2D Changes;
  uniform highp vec2 renderSize, outputSize, renderSizeRcp, jitterOffset, scaleRatio;
  uniform highp float minLerpContribution, lockDec;
  ${RESET}
  uniform highp vec4 fsrX, fsrY;
  varying highp vec2 vUv;
  // the second picture: each pixel's lock (FSR 3.1's: a thin thing found here stays held)
  layout(location = 1) out highp vec4 gsLock;
  float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

  float FastLanczos(float base) { float y = base - 1.0; float y2 = y * y; float y_temp = 0.75 * y + y2; return y_temp * y2; }
  #ifdef S2_TUNED
  // FIRST: the first frame after a cut (announced, or seen by the cut check) has no history to gather from, and the
  // pass's own five small pixels round each screen pixel drew it blocky, stair-stepped along every edge (Rob on his Fold,
  // 2026-11-22: "much more pixelated than the true picture"). Drawn instead with Catmull-Rom over the small picture's
  // 4 x 4 pixels round the place, held inside its middle four so edges ring no further than they are
  // (as hd3d-gpu.js firstFrame). The frames after gather from it as from any other.
  const vec3 FIRST_LUMA = vec3(0.299, 0.587, 0.114);
  vec3 firstFrame(highp vec2 uv) {
    highp vec2 p = uv * renderSize - 0.5, b = floor(p), f = p - b;
    vec4 wx = vec4(f.x * (f.x * (-0.5 * f.x + 1.0) - 0.5), f.x * f.x * (1.5 * f.x - 2.5) + 1.0, f.x * (f.x * (-1.5 * f.x + 2.0) + 0.5), f.x * f.x * (0.5 * f.x - 0.5));
    vec4 wy = vec4(f.y * (f.y * (-0.5 * f.y + 1.0) - 0.5), f.y * f.y * (1.5 * f.y - 2.5) + 1.0, f.y * (f.y * (-1.5 * f.y + 2.0) + 0.5), f.y * f.y * (0.5 * f.y - 0.5));
    ivec2 B = ivec2(b), hi = ivec2(renderSize) - 1; vec3 sum = vec3(0.0), lo = vec3(1e9), top = vec3(-1e9);
    for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
      vec3 v = texelFetch(InputColor, clamp(B + ivec2(i - 1, j - 1), ivec2(0), hi), 0).rgb;
      sum += v * wx[i] * wy[j];
      if (i > 0 && i < 3 && j > 0 && j < 3) { lo = min(lo, v); top = max(top, v); }
    }
    vec3 cr = clamp(sum, lo, top);
    // (and the stairs along its edges smoothed: the small picture has none of its own smoothing, so an edge, or a thin
    // pole, is a stair of small pixels. Across the edge the brightness changes; along it, it should not. The edge's way
    // from the structure tensor of the brightness slope over the 7 x 7 small pixels round the place (wide enough to see a
    // stair's real slant, not its single steps, and to keep a thin wire crossing a pole from turning the way), and the
    // picture averaged along it 1.5 and 3 small pixels each way, as much as the slope agrees with itself (coherence,
    // cubed: where two edges cross it is left alone). Scored offline on the chip's own small picture of the cut-swap run
    // against the true picture, blurred a little so softness counts less than stairs: the fence 3.19 with Catmull-Rom
    // alone, 3.35 with the first version (a 3 x 3 Sobel, 1.5 pixels each way), 3.02 with this; 5 x 5 3.08, every other
    // pixel of 7 x 7 3.28)
    ivec2 C = ivec2(floor(p + 0.5)); highp float jxx = 0.0, jyy = 0.0, jxy = 0.0;
    for (int dy = -3; dy <= 3; dy++) for (int dx = -3; dx <= 3; dx++) {
      ivec2 c = C + ivec2(dx, dy);
      float gx = 0.5 * (dot(texelFetch(InputColor, clamp(c + ivec2(1, 0), ivec2(0), hi), 0).rgb, FIRST_LUMA) - dot(texelFetch(InputColor, clamp(c - ivec2(1, 0), ivec2(0), hi), 0).rgb, FIRST_LUMA));
      float gy = 0.5 * (dot(texelFetch(InputColor, clamp(c + ivec2(0, 1), ivec2(0), hi), 0).rgb, FIRST_LUMA) - dot(texelFetch(InputColor, clamp(c - ivec2(0, 1), ivec2(0), hi), 0).rgb, FIRST_LUMA));
      float wgt = exp(-float(dx * dx + dy * dy) / 10.58);   // (sigma 2.3 small pixels)
      jxx += wgt * gx * gx; jyy += wgt * gy * gy; jxy += wgt * gx * gy;
    }
    highp float tr = jxx + jyy, d = sqrt((jxx - jyy) * (jxx - jyy) + 4.0 * jxy * jxy);
    if (tr < 2.0e-4 || d < 1.0e-9) return cr;
    // (across the edge: the tensor's main axis, from its double angle; along it at right angles)
    highp float c2 = (jxx - jyy) / d; vec2 across = vec2(sqrt(max(0.5 * (1.0 + c2), 0.0)), sign(jxy) * sqrt(max(0.5 * (1.0 - c2), 0.0)));
    vec2 t = vec2(-across.y, across.x); float coh = d / tr;
    vec3 acc = cr;
    for (int k = 1; k <= 2; k++) for (int sgn = -1; sgn <= 1; sgn += 2) {
      highp vec2 q = p + t * (float(k) * 1.5 * float(sgn)); ivec2 Q = ivec2(floor(q)); vec2 fq = q - floor(q);
      vec3 a = texelFetch(InputColor, clamp(Q, ivec2(0), hi), 0).rgb, b2 = texelFetch(InputColor, clamp(Q + ivec2(1, 0), ivec2(0), hi), 0).rgb;
      vec3 c3 = texelFetch(InputColor, clamp(Q + ivec2(0, 1), ivec2(0), hi), 0).rgb, e = texelFetch(InputColor, clamp(Q + ivec2(1, 1), ivec2(0), hi), 0).rgb;
      acc += mix(mix(a, b2, fq.x), mix(c3, e, fq.x), fq.y);
    }
    return mix(cr, acc / 5.0, coh * coh * coh * smoothstep(2.0e-4, 2.0e-3, tr));
  }
  // the history read sharply: Catmull-Rom in 5 reads (the middle 2 x 2 in one, and the four edges)
  vec4 sharpHistory(highp vec2 uv) {
    highp vec2 ts = outputSize, P = uv * ts, c = floor(P - 0.5) + 0.5, f = P - c, f2 = f * f, f3 = f2 * f;
    highp vec2 w0 = -0.5 * f3 + f2 - 0.5 * f, w1 = 1.5 * f3 - 2.5 * f2 + 1.0, w2 = -1.5 * f3 + 2.0 * f2 + 0.5 * f, w3 = 0.5 * f3 - 0.5 * f2;
    highp vec2 w12 = w1 + w2, t12 = (c + w2 / w12) / ts, t0 = (c - 1.0) / ts, t3 = (c + 2.0) / ts;
    highp float a = w12.x * w0.y, b = w0.x * w12.y, m = w12.x * w12.y, d = w3.x * w12.y, e = w12.x * w3.y;
    highp vec4 sum = textureLod(PrevOutput, vec2(t12.x, t0.y), 0.0) * a + textureLod(PrevOutput, vec2(t0.x, t12.y), 0.0) * b
      + textureLod(PrevOutput, t12, 0.0) * m + textureLod(PrevOutput, vec2(t3.x, t12.y), 0.0) * d + textureLod(PrevOutput, vec2(t12.x, t3.y), 0.0) * e;
    return max(sum / (a + b + m + d + e), vec4(0.0));
  }
  #endif
  vec3 fetch(ivec2 p) { return texelFetch(InputColor, clamp(p, ivec2(0), ivec2(renderSize) - 1), 0).xyz; }

  vec4 Upsampledcw; vec3 rectboxcenter, rectboxvar, rectboxmin, rectboxmax; float rectboxweight;
  void tap(vec3 samplecolor, vec2 baseoffset, float kernelbias2, float curvebias, bool first) {
    float baseoffset_dot = dot(baseoffset, baseoffset);
    float base = clamp(baseoffset_dot * kernelbias2, 0.0, 1.0);
    float weight = FastLanczos(base);
    Upsampledcw += vec4(samplecolor * weight, weight);
    float boxweight = exp(baseoffset_dot * curvebias);
    if (first) { rectboxmin = samplecolor; rectboxmax = samplecolor; }
    else { rectboxmin = min(rectboxmin, samplecolor); rectboxmax = max(rectboxmax, samplecolor); }
    vec3 wsample = samplecolor * boxweight;
    rectboxcenter += wsample;
    rectboxvar += samplecolor * wsample;
    rectboxweight += boxweight;
  }

  void main() {
    float Biasmax_viewportXScale = scaleRatio.x;
    float scalefactor = scaleRatio.y;
    highp vec2 Hruv = vUv;
    highp vec2 Jitteruv = clamp(Hruv + jitterOffset * renderSizeRcp, 0.0, 1.0);
    highp ivec2 InputPos = ivec2(Jitteruv * renderSize);

    highp vec4 mdaw = textureLod(MotionDepthClipAlphaBuffer, Jitteruv, 0.0);
    highp vec3 mda = mdaw.xyz;
    highp vec2 Motion = mda.xy;
    // see-through things (glass, water, smoke, sparks: the mask's coverage, SeePass), as in hd3d-gpu.js sgsr2Gpu:
    // behind them our hold, locks and settling are off (seeOff), and the new frame counts for most only where they
    // are whole (see: rain and steam, the convert pass's 1) or have just arrived (below)
    float seeOff = smoothstep(0.05, 0.3, mdaw.w);
    float see = smoothstep(0.5, 0.7, mdaw.w) * 0.9;
    highp vec2 PrevUV = clamp(-0.5 * Motion + Hruv, 0.0, 1.0);
    // shading change (FSR 3.1's): where a patch of the picture as a whole grew brighter or darker since last frame
    // (a shadow or a light moving over it), the most of three patch sizes; counted as somewhere uncovered
    #ifdef S2_SHADE
    float shc = 0.0;
    for (int k = 1; k <= 3; k++) { vec2 v = textureLod(Changes, Jitteruv, float(k)).xy; shc = max(shc, abs(v.x * v.y)); }
    float depthfactor = max(mda.z, clamp(shc * fsrY.x, 0.0, 1.0));
    #else
    float depthfactor = mda.z;
    #endif
    #if defined(S2_CUT) && defined(S2_TUNED)
    depthfactor = max(depthfactor, clamp(1.0 - vAge * S2_YOUNG, 0.0, 1.0));   // (a young history: S2_YOUNG)
    #endif
    // (whether the pixel flickers: the changes picture's z, or the flicker picture's one number: S2_INST)
    #ifdef S2_INST
    float inst = textureLod(Changes, Jitteruv, 0.0).S2_INST * fsrY.y * (1.0 - depthfactor);
    #else
    float inst = 0.0;
    #endif
    #if defined(S2_TUNED) && defined(S2_SHARP)
    vec4 History = sharpHistory(PrevUV);
    #else
    vec4 History = textureLod(PrevOutput, PrevUV, 0.0);
    #endif
    vec3 HistoryColor = History.xyz, hc0 = History.xyz;
    // (the frame a see-through thing arrives: the new frame at once, then it gathers as anywhere. Arrived: the history
    // is more settled than it could be had the thing been there last frame, its settled count cut to 1 - seeOff at most)
    see = max(see, smoothstep(0.05, 0.5, seeOff) * smoothstep(0.0, 0.2, History.w - (1.0 - seeOff)) * 0.9);
    // locks (FSR 3.1's, as hd3d-gpu.js sgsr2Gpu): last frame's, worn off where something uncovered the place
    float lockc = 0.0, lockOut = 0.0, lheld = 0.0;
    #ifdef S2_TUNED
    #ifdef S2_LOCKS
    highp vec2 pu = -0.5 * Motion + Hruv;
    bool inside = all(greaterThanEqual(pu, vec2(0.0))) && all(lessThanEqual(pu, vec2(1.0)));
    float lwas = (inside && reset < 0.5) ? textureLod(LockHist, PrevUV, 0.0).r : 0.0;
    lheld = max(lwas - max(seeOff, depthfactor) * 2.0, 0.0);
    #endif
    // (the flicker hold only where the pixel has settled, as FSR's only where it has gathered a few frames)
    lockc = max(clamp(lheld - 1.0, 0.0, 1.0) * fsrX.y, inst * (fsrY.z > 0.5 ? smoothstep(0.25, 0.5, History.w) : 1.0));
    #endif

    Upsampledcw = vec4(0.0);
    float biasmax = Biasmax_viewportXScale;
    float biasmin = max(1.0, 0.3 + 0.3 * biasmax);
    float biasfactor = 0.25 * depthfactor;
    float kernelbias = mix(biasmax, biasmin, biasfactor);
    float motion_viewport_len = length(Motion * outputSize);
    float curvebias = mix(-2.0, -3.0, clamp(motion_viewport_len * 0.02, 0.0, 1.0));

    rectboxcenter = vec3(0.0); rectboxvar = vec3(0.0); rectboxweight = 0.0;
    highp vec2 srcpos = vec2(InputPos) + vec2(0.5) - jitterOffset;
    kernelbias *= 0.5;
    float kernelbias2 = kernelbias * kernelbias;
    vec2 srcpos_srcOutputPos = srcpos - Hruv * renderSize;
    tap(fetch(InputPos + ivec2(0, 1)), srcpos_srcOutputPos + vec2(0.0, 1.0), kernelbias2, curvebias, true);
    tap(fetch(InputPos + ivec2(1, 0)), srcpos_srcOutputPos + vec2(1.0, 0.0), kernelbias2, curvebias, false);
    tap(fetch(InputPos + ivec2(-1, 0)), srcpos_srcOutputPos + vec2(-1.0, 0.0), kernelbias2, curvebias, false);
    tap(fetch(InputPos), srcpos_srcOutputPos, kernelbias2, curvebias, false);
    tap(fetch(InputPos + ivec2(0, -1)), srcpos_srcOutputPos + vec2(0.0, -1.0), kernelbias2, curvebias, false);

    #if defined(S2_TUNED) && defined(S2_LOCKS)
    {
      // a thin thing (a ridge in brightness one small pixel wide: FSR 3.1's ComputeThinFeatureConfidence) gains a
      // lock on the screen pixel this frame's small pixel landed in
      float Y[9];
      Y[0] = lum(fetch(InputPos)); Y[1] = lum(fetch(InputPos + ivec2(-1, -1))); Y[2] = lum(fetch(InputPos + ivec2(0, -1)));
      Y[3] = lum(fetch(InputPos + ivec2(1, -1))); Y[4] = lum(fetch(InputPos + ivec2(-1, 0))); Y[5] = lum(fetch(InputPos + ivec2(1, 0)));
      Y[6] = lum(fetch(InputPos + ivec2(-1, 1))); Y[7] = lum(fetch(InputPos + ivec2(0, 1))); Y[8] = lum(fetch(InputPos + ivec2(1, 1)));
      float lo = Y[0], hi = Y[0];
      for (int i = 1; i < 9; i++) { lo = min(lo, Y[i]); hi = max(hi, Y[i]); }
      float rng = max(hi - lo, 1.0e-6), dLo = 1.0e9, dHi = 0.0;
      bool sim[9]; sim[0] = true;
      for (int i = 1; i < 9; i++) { sim[i] = abs(Y[i] - Y[0]) / rng < 0.9; if (!sim[i]) { dLo = min(dLo, Y[i]); dHi = max(dHi, Y[i]); } }
      bool ridge = Y[0] > dHi || Y[0] < dLo;
      bool blob = (sim[1] && sim[2] && sim[4]) || (sim[2] && sim[3] && sim[5]) || (sim[4] && sim[6] && sim[7]) || (sim[5] && sim[7] && sim[8]);
      float thin = (ridge && !blob) ? 1.0 - lo / max(hi, 1.0e-6) : 0.0;
      bool here = all(lessThanEqual(abs(srcpos_srcOutputPos), 0.5 * renderSize / outputSize));
      lockOut = max(min(lheld + (here ? thin * (1.0 - seeOff) : 0.0), 2.0) - lockDec * (1.0 - max(seeOff, depthfactor)), 0.0) * fsrX.y;
    }
    #endif
    rectboxweight = 1.0 / rectboxweight;
    rectboxcenter *= rectboxweight;
    rectboxvar *= rectboxweight;
    rectboxvar = sqrt(abs(rectboxvar - rectboxcenter * rectboxcenter));

    Upsampledcw.xyz = clamp(Upsampledcw.xyz / Upsampledcw.w, rectboxmin - vec3(0.075), rectboxmax + vec3(0.075));
    Upsampledcw.w = Upsampledcw.w * (1.0 / 3.0);

    // how much more the history counts for where the pixel has settled (its alpha: 0 the usual .. 1 S2_HOLD
    // times); a pixel that moves (a tenth of a pixel is enough) is back to the usual
    #ifdef S2_TUNED
    float held = min(clamp(History.w, 0.0, 1.0) * (S2_HOLD - 1.0) + 1.0, mix(S2_HOLD, 1.0, max(seeOff, clamp(motion_viewport_len * 10.0, 0.0, 1.0))));
    #else
    float held = 1.0;
    #endif
    float baseupdate = held * (1.0 - depthfactor);
    baseupdate = min(baseupdate, mix(baseupdate, Upsampledcw.w * 10.0, clamp(10.0 * motion_viewport_len, 0.0, 1.0)));
    baseupdate = min(baseupdate, mix(baseupdate, Upsampledcw.w, clamp(motion_viewport_len * 0.05, 0.0, 1.0)));
    float basealpha = baseupdate;

    const float EPSILON = 1.192e-07;
    float boxscale = max(depthfactor, clamp(motion_viewport_len * 0.05, 0.0, 1.0));
    float boxsize = mix(scalefactor, 1.0, boxscale);
    vec3 sboxvar = rectboxvar * boxsize;
    vec3 boxmin = rectboxcenter - sboxvar;
    vec3 boxmax = rectboxcenter + sboxvar;
    vec3 tapmin = rectboxmin, tapmax = rectboxmax;
    rectboxmax = min(rectboxmax, boxmax);
    rectboxmin = max(rectboxmin, boxmin);

    vec3 clampedcolor = clamp(HistoryColor, rectboxmin, rectboxmax);
    float startLerpValue = minLerpContribution;
    if ((abs(mda.x) + abs(mda.y)) > 0.000001) startLerpValue = 0.0;
    float lerpcontribution = (any(greaterThan(rectboxmin, HistoryColor)) || any(greaterThan(HistoryColor, rectboxmax))) ? max(startLerpValue, lockc) : 1.0;

    HistoryColor = mix(clampedcolor, HistoryColor, clamp(lerpcontribution, 0.0, 1.0));
    float basemin = min(basealpha, 0.1);
    basealpha = mix(basemin, basealpha, clamp(lerpcontribution, 0.0, 1.0));

    float alphasum = max(EPSILON, basealpha + Upsampledcw.w);
    float own = Upsampledcw.w / alphasum;
    float alpha = max(clamp(own + reset, 0.0, 1.0), see);
    // settles a little more each frame (by the new frame's weight, so only as fast as the picture gathers),
    // and starts again where the new frame was put in over the history (a cut)
    #ifdef S2_TUNED
    float settled = alpha > own + 1.0e-4 ? 0.0 : clamp((held + Upsampledcw.w - 1.0) / (S2_HOLD - 1.0), 0.0, 1.0);
    settled *= (1.0 - depthfactor * fsrX.w) * (1.0 - seeOff);   // (nothing settles behind a see-through thing)
    #else
    float settled = 1.0 - seeOff;
    #endif
    #ifdef S2_NET
    // GSSR's learned blend (gssr-net.js): the network's seventeen inputs, the network, and its three corrections
    // (as hd3d-gpu.js s2Net)
    float spr = max(max(rectboxvar.x, rectboxvar.y), rectboxvar.z);
    vec3 gap = max(max(rectboxmin - hc0, hc0 - rectboxmax), vec3(0.0)); float outd = max(max(gap.x, gap.y), gap.z);
    vec3 dif = abs(hc0 - Upsampledcw.xyz); float difm = max(max(dif.x, dif.y), dif.z);
    float r6 = outd / (spr + 0.01), r7 = difm / (spr + 0.01);
    float x0 = log2(1.0 + min(motion_viewport_len, 1.0e4)) * 0.25, x1 = depthfactor, x2 = Upsampledcw.w, x3 = clamp(History.w, 0.0, 1.0), x4 = seeOff * 0.9;
    float x5 = spr / (spr + 0.03), x6 = r6 / (1.0 + r6), x7 = r7 / (1.0 + r7), x8 = dot(Upsampledcw.xyz, vec3(0.2126, 0.7152, 0.0722));
    float x9 = scaleRatio.x - 1.0, x10 = clamp(own, 0.0, 1.0), x11 = startLerpValue;
    vec3 lk = vec3(0.2126, 0.7152, 0.0722); float cl = dot(rectboxcenter, lk);
    float r12 = (x8 - cl) / (spr + 0.01), r13 = (dot(hc0, lk) - cl) / (spr + 0.01), r15 = dot(tapmax - tapmin, lk) / (spr + 0.01);
    float x12 = r12 / (1.0 + abs(r12)), x13 = r13 / (1.0 + abs(r13)), x14 = dot(srcpos_srcOutputPos, srcpos_srcOutputPos), x15 = r15 / (1.0 + r15);
    float x16 = clamp(lockc, 0.0, 1.0);
S2_NET_BODY
    float kc = clamp(z2, -0.5, 1.0); vec3 cur = max(Upsampledcw.xyz + (rectboxcenter - Upsampledcw.xyz) * kc, vec3(0.0));
    float ownc = clamp(own, 0.001, 0.999), lc = clamp(lerpcontribution, 0.01, 0.99);
    float an = ownc / (ownc + (1.0 - ownc) * exp(-z0)), tn = lc / (lc + (1.0 - lc) * exp(-z1));
    float sv = clamp((held + Upsampledcw.w - 1.0) / (S2_HOLD - 1.0), 0.0, 1.0);
    settled = (alpha > own + 1.0e-4 || an > own + (1.0 - own) * 0.5 ? 0.0 : sv) * (1.0 - depthfactor * fsrX.w) * (1.0 - seeOff);
    // (behind see-through things the hand-written blend stands, as hd3d-gpu.js s2Net)
    gl_FragColor = vec4(mix(mix(mix(clampedcolor, hc0, tn), cur, max(clamp(an + reset, 0.0, 1.0), see)), mix(HistoryColor, Upsampledcw.xyz, alpha), seeOff * (1.0 - see * 1.1111)), settled);
    #else
    gl_FragColor = vec4(mix(HistoryColor, Upsampledcw.xyz, alpha), settled);
    #endif
    #ifdef S2_TUNED
    if (reset > 0.5) gl_FragColor.rgb = firstFrame(Jitteruv);
    #endif
    gsLock = vec4(lockOut, 0.0, 0.0, 1.0);
  }`;

const COPY = /* glsl */`uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb, 1.0); }`;

const mat = (fragmentShader, uniforms, defines = {}) => new ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false });
const rt = () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
// a history picture with a second one beside it, each pixel's lock
const histRT = () => { const t = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, count: 2 }); t.textures[1].format = RedFormat; return t; };
// last frame's depth, as distances
const depthRT = () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, format: RedFormat, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
// how each small pixel changed since last frame, with smaller copies to read a patch's average
const changesRT = () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
// the cut check's one pixel (kept as it is: no smoothing between two frames' answers)
const cutRT = (n = 1) => new WebGLRenderTarget(n, n, { type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
// the flicker hold alone: the brightness history with whether the pixel flickers beside it (one number)
const flickRT = () => { const t = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, count: 2 }); t.textures[1].format = RedFormat; return t; };
/** Which of GSSR's parts the passes are built with (x: FSR_X's digits): 'dis shade flicker locks sharp cut' as 0s and 1s. A part that is off is left out of the shaders. */
export const s2Shape = x => { const v = x || FSR_X; return (v[0] > 0 ? '1' : '0') + (v[4] > 0 ? '1' : '0') + (v[5] > 0 ? '1' : '0') + (v[1] > 0 ? '1' : '0') + (v[7] === 0 ? '0' : '1') + (v[8] === 0 ? '0' : '1'); };
// (what the mask's sampler holds while no mask is drawn)
const NO_SEE = new DataTexture(new Uint8Array(4), 1, 1); NO_SEE.needsUpdate = true;
const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
const VP = new Matrix4(), INV = new Matrix4();

// Reads the depth of the composer's buffer straight after the scene is drawn (before any pass clears it).
class ConvertPass extends Pass {
  constructor(s) { super(); this.s = s; this.needsSwap = false; }
  render(r, writeBuffer, readBuffer) {
    const s = this.s; s.cu.InputDepth.value = readBuffer.depthTexture; s.cu.PrevDepth.value = s.pd.length ? s.pd[1 - s.pc].texture : null;
    s.quad.material = s.convert; r.setRenderTarget(s.mdc); s.quad.render(r);
    if (s.pd.length) { s.quad.material = s.depthLin; r.setRenderTarget(s.pd[s.pc]); s.quad.render(r); s.pc = 1 - s.pc; }   // (kept for the next frame's disocclusion, when it is on)
  }
}
/** True for a material drawn see-through or with added light (glass, water, smoke, sparks, glows): hd3d-gpu-motion.js seeThrough, for WebGL. */
const seeMat = m => !!m && !Array.isArray(m) && m.visible !== false && (m.transparent === true || (m.blending !== NormalBlending && m.blending !== NoBlending));
const shown = (o, root) => { for (;;) { if (!o.visible) return false; if (o === root) return true; o = o.parent; if (!o) return false; } };
/** The layer the see-through things are on while the mask is drawn (hd3d.js and its kits use 23 to 30). */
export const SEE_LAYER = 22, SEE_BIT = 1 << SEE_LAYER;
// The see-through mask on WebGL: straight after the scene, the see-through things alone are drawn once more, with their
// own materials and blending, into a picture of bytes that shares the scene's depth (so what is behind a wall stays
// out). What they leave in its alpha is how much of each pixel they cover, which is what WebGPU's scene pass writes
// beside the picture (hd3d-gpu-motion.js motionMRT's reactive): three's WebGL materials write one picture only. The
// convert pass carries it to the upscale pass. Without it nothing tells the shader that what shows through a pane,
// water or smoke has changed, and a settled pixel's history showed the change a frame or two late: the moving pane
// of scripts/upscale-compare.cjs scored .84 against the shader as it was at .78 (.78 with the mask), and rain was
// averaged away (rain-falls: a third of the reference's change from frame to frame was left; nine tenths with it).
// They are picked by layer (the camera sees only SEE_LAYER for this draw, and the lights are put on it too so each
// material draws with the shader it already has); a thing with several materials is left out (its solid parts would
// mark themselves). Nothing see-through in view: nothing is drawn and the mask is off for the frame.
export class SeePass extends Pass {
  constructor(s) { super(); this.s = s; this.needsSwap = false; this.scene = null; this.camera = null; this.rts = new Map(); this.list = []; this.lights = []; this.whole = []; this.drawn = 0; this.col = new Color(); }
  render(r, writeBuffer, readBuffer) {
    const s = this.s, scene = this.scene, cam = this.camera, list = this.list, lights = this.lights, dt = readBuffer.depthTexture;
    list.length = lights.length = 0; this.drawn = 0;
    if (!scene || !cam || !dt) return;
    // (the scene's list of what draws, the material asked first: most frames of most scenes this is the pass's whole cost)
    const cm = cam.layers.mask, T = thingsOf(scene);
    for (let i = 0; i < T.length; i++) { const o = T[i]; if (!o.isLight && seeMat(o.material) && (o.layers.mask & cm) && shown(o, scene)) list.push(o); }
    if (!list.length) return;
    for (let i = 0; i < T.length; i++) { const o = T[i]; if (o.isLight && (o.layers.mask & cm) && shown(o, scene)) lights.push(o); }
    // (one picture for each of the composer's two buffers, whichever the scene was drawn into this frame: each has its own depth)
    const w = readBuffer.width, h = readBuffer.height, key = `${w}x${h}x${readBuffer.samples}`;
    let t = this.rts.get(dt);
    if (!t || t.gsKey !== key) { t?.dispose(); t = new WebGLRenderTarget(w, h, { depthTexture: dt, minFilter: NearestFilter, magFilter: NearestFilter }); t.gsKey = key; this.rts.set(dt, t); }
    const bg = scene.background, auto = r.autoClear, alpha = r.getClearAlpha(), rt0 = r.getRenderTarget(); r.getClearColor(this.col);
    for (let i = 0; i < list.length; i++) list[i].layers.mask |= SEE_BIT;
    for (let i = 0; i < lights.length; i++) lights[i].layers.mask |= SEE_BIT;
    // (things marked whole, userData.reactive: rain, snow, a train's steam, faint and somewhere new every frame. They
    // cover their pixels entirely for this draw, as WebGPU's mask has them: our own point shader by its seeWhole, any
    // other material by its opacity)
    const whole = this.whole; whole.length = 0;
    for (let i = 0; i < list.length; i++) {
      const m = list[i].material; if (!m.userData.reactive || whole.includes(m)) continue;
      whole.push(m, m.opacity); if (m.uniforms?.seeWhole) m.uniforms.seeWhole.value = 1; else m.opacity = 1;
    }
    // (no background: three clears the depth with a coloured one, and the depth is the scene's own)
    cam.layers.mask = SEE_BIT; scene.background = null; r.autoClear = false;
    try { r.setRenderTarget(t); r.setClearColor(0x000000, 0); r.clear(true, false, false); r.render(scene, cam); }
    finally {
      cam.layers.mask = cm; scene.background = bg; r.autoClear = auto; r.setClearColor(this.col, alpha); r.setRenderTarget(rt0);
      for (let i = 0; i < list.length; i++) list[i].layers.mask &= ~SEE_BIT;
      for (let i = 0; i < lights.length; i++) lights[i].layers.mask &= ~SEE_BIT;
      for (let i = 0; i < whole.length; i += 2) { const m = whole[i]; if (m.uniforms?.seeWhole) m.uniforms.seeWhole.value = 0; else m.opacity = whole[i + 1]; }
      whole.length = 0;
    }
    s.cu.SeeMask.value = t.texture; s.cu.seeOn.value = 1; this.drawn = list.length;
    list.length = lights.length = 0;
  }
  dispose() { for (const t of this.rts.values()) t.dispose(); this.rts.clear(); }
}
// Upscales the finished small picture into the history, then shows it.
class UpscalePass extends Pass {
  constructor(s) { super(); this.s = s; this.needsSwap = false; }
  render(r, writeBuffer, readBuffer) {
    const s = this.s, u = s.uu, out = s.hist[s.cur];
    s.lu.InputColor.value = readBuffer.texture;
    // (the cut check first: the passes after it go by its answer)
    if (s.ct.length) {
      const x = s.xu; x.InputColor.value = readBuffer.texture; x.PrevOutput.value = s.hist[1 - s.cur].texture; x.CutPrev.value = s.ct[1 - s.cc].texture;
      s.quad.material = s.cutPoints; r.setRenderTarget(s.cp[0]); s.quad.render(r);
      s.quad.material = s.cutSum; r.setRenderTarget(s.cp[1]); s.quad.render(r);
      s.quad.material = s.cutCheck; r.setRenderTarget(s.ct[s.cc]); s.quad.render(r);
      s.cutT.value = s.ct[s.cc].texture; s.cc = 1 - s.cc;
    }
    if (s.sd) {
      s.lu.LumHist.value = s.lh[1 - s.lc].texture;
      s.quad.material = s.changes; r.setRenderTarget(s.sd); s.quad.render(r);
      s.quad.material = s.lumHist; r.setRenderTarget(s.lh[s.lc]); s.quad.render(r); s.lc = 1 - s.lc;
      u.Changes.value = s.sd.texture;
    } else if (s.fl.length) {
      s.lu.LumHist.value = s.fl[1 - s.lc].texture;
      s.quad.material = s.flicker; r.setRenderTarget(s.fl[s.lc]); s.quad.render(r);
      u.Changes.value = s.fl[s.lc].textures[1]; s.lc = 1 - s.lc;
    }
    u.InputColor.value = readBuffer.texture; u.PrevOutput.value = s.hist[1 - s.cur].texture; u.LockHist.value = s.hist[1 - s.cur].textures[1]; u.MotionDepthClipAlphaBuffer.value = s.mdc.texture;
    s.quad.material = s.upscale; r.setRenderTarget(out); s.quad.render(r);
    s.copy.uniforms.tDiffuse.value = out.texture; s.quad.material = s.copy; r.setRenderTarget(null); s.quad.render(r);
    s.cur = 1 - s.cur;
  }
}

/**
 * What SGSR 2 needs from the frame, the same on WebGL and WebGPU (hd3d-gpu.js): sizes, the camera's
 * move since last frame (without the jitter), whether to start over, and this frame's jitter, which
 * begin() puts on the camera and end() takes off. yDown: the renderer's pictures count rows from the
 * top (WebGPU), so the jitter's y is turned round to stay in picture pixels.
 */
export class SgsrFrame {
  /** A pause this long (ms) between frames starts the history again. (Training and test pages that read the GPU between frames set it longer.) */
  static pause = 1000;
  constructor() {
    this.renderSize = new Vector2(); this.outputSize = new Vector2(); this.jitter = new Vector2(); this.scaleRatio = new Vector2();
    this.jitterMove = new Vector2();   // last frame's jitter less this one's (picture pixels): where last frame's pixels sampled, from this one's
    this.clipToPrevClip = new Matrix4(); this.fovH = 1; this.minLerp = 0; this.reset = 1;
    this.prevVP = new Matrix4(); this.saved = new Matrix4(); this.savedInv = new Matrix4();
    this.frame = 0; this.still = 0; this.view = null; this.lastT = 0; this.key = '';
    this.jitters = 8; this.near = .1; this.far = 1000; this.ortho = false;
  }
  begin(cam, pw, ph, ow, oh, view, now, cut = false, yDown = false) {
    // (the history is the final picture's size: it starts again when that changes, and carries on when only the 3D's
    // own size does, a quality step or the picture's own detail (hd3d.js): the same pixels of the same picture, drawn
    // from fewer small ones. Restarted there, every step showed: a still picture's error against the full-size one went
    // from .67 to 1.14 of 255 for the frames after a step of a tenth, and thin things shimmered seven times as much)
    const key = `${ow}x${oh}`, resized = key !== this.key; this.key = key;
    const reset = cut || resized || this.view !== view || now - this.lastT > SgsrFrame.pause;   // a cut: another view drew in between, or a long pause
    this.view = view; this.lastT = now;
    this.renderSize.set(pw, ph); this.outputSize.set(ow, oh);
    const k = ow / pw;
    this.scaleRatio.set(k, Math.min(20, Math.pow((ow * oh) / (pw * ph), 3)));
    this.fovH = cam.isPerspectiveCamera ? Math.tan(cam.fov * Math.PI / 360) * pw / ph : 1;
    // the camera's move: this frame's clip space to last frame's (without the jitter)
    cam.updateMatrixWorld();
    VP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    let d = 0; for (let i = 0; i < 16; i++) d += Math.abs(VP.elements[i] - this.prevVP.elements[i]);
    this.still = !reset && d < 1e-5 ? this.still + 1 : 0;
    this.clipToPrevClip.multiplyMatrices(reset ? VP : this.prevVP, INV.copy(VP).invert());
    this.prevVP.copy(VP);
    this.minLerp = this.still ? .3 : 0;
    this.reset = reset ? 1 : 0;
    // jitter: a Halton (2, 3) point inside the pixel, more of them the bigger the upscale
    const n = Math.min(32, Math.max(8, Math.ceil(8 * k * k)));
    // (a new history starts the sequence again: its first points are the ones spread widest over the pixel, and what
    // a cut is followed by does not hang on how many frames were drawn before it)
    if (reset) this.frame = 0;
    this.frame = (this.frame % n) + 1; this.jitters = n;
    this.near = cam.near; this.far = cam.far; this.ortho = !cam.isPerspectiveCamera;
    const jx = halton(this.frame, 2) - .5, jy = halton(this.frame, 3) - .5;
    this.jitterMove.set(reset ? 0 : this.jitter.x - jx, reset ? 0 : this.jitter.y - jy);
    this.jitter.set(jx, jy);
    // move the picture by (jx, jy) picture pixels: clip x += 2 jx / pw * w (works for both camera kinds)
    this.saved.copy(cam.projectionMatrix); this.savedInv.copy(cam.projectionMatrixInverse);
    const e = cam.projectionMatrix.elements, tx = 2 * jx / pw, ty = (yDown ? -2 : 2) * jy / ph;
    for (let c = 0; c < 4; c++) { e[c * 4] += tx * e[c * 4 + 3]; e[c * 4 + 1] += ty * e[c * 4 + 3]; }
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }
  /** After drawing: the camera without jitter again. */
  end(cam) { cam.projectionMatrix.copy(this.saved); cam.projectionMatrixInverse.copy(this.savedInv); }
}

export class SGSR2 {
  constructor() {
    this.cu = { InputDepth: { value: null }, PrevDepth: { value: null }, clipToPrevClip: { value: new Matrix4() }, renderSize: { value: new Vector2() }, renderSizeRcp: { value: new Vector2() }, cameraFovAngleHor: { value: 1 },
      cameraNF: { value: new Vector2(.1, 1000) }, jitterMove: { value: new Vector2() }, orthoCam: { value: 0 }, fsrX: { value: new Vector4(FSR_X[0], FSR_X[1], FSR_X[2], FSR_X[3]) },
      SeeMask: { value: NO_SEE }, seeOn: { value: 0 } };
    this.uu = { PrevOutput: { value: null }, MotionDepthClipAlphaBuffer: { value: null }, InputColor: { value: null }, renderSize: this.cu.renderSize, renderSizeRcp: this.cu.renderSizeRcp,
      outputSize: { value: new Vector2() }, jitterOffset: { value: new Vector2() }, scaleRatio: { value: new Vector2() }, minLerpContribution: { value: 0 }, resetU: { value: 1 }, CutCheck: { value: null },
      LockHist: { value: null }, lockDec: { value: .005 }, fsrX: this.cu.fsrX, Changes: { value: null }, fsrY: { value: new Vector4(FSR_X[4], FSR_X[5], FSR_X[6], 0) } };
    this.cutT = this.uu.CutCheck;   // (the cut check's answer for this frame: UpscalePass sets it)
    this.lu = { InputColor: { value: null }, MotionDepthClipAlphaBuffer: { value: null }, LumHist: { value: null }, renderSize: this.cu.renderSize, jitterMove: this.cu.jitterMove, resetU: this.uu.resetU, CutCheck: this.cutT };
    this.xu = { InputColor: { value: null }, MotionDepthClipAlphaBuffer: { value: null }, PrevOutput: { value: null }, CutPrev: { value: null }, renderSize: this.cu.renderSize, resetU: this.uu.resetU, cutLine: { value: S2_CUT } };
    this.convert = mat(CONVERT, this.cu); this.upscale = mat(UPSCALE.replace('S2_NET_BODY', ''), this.uu, { S2_TUNED: 1, S2_HOLD: S2_HOLD.toFixed(1), S2_YOUNG: S2_YOUNG.toFixed(3) }); this._net = null; this.copy = mat(COPY, { tDiffuse: { value: null } });
    this.depthLin = mat(DEPTHLIN, { InputDepth: this.cu.InputDepth, cameraNF: this.cu.cameraNF, orthoCam: this.cu.orthoCam });
    this.changes = mat(CHANGES, this.lu); this.lumHist = mat(LUMHIST, this.lu); this.flicker = mat(FLICKER, this.lu);
    const cd = { CUT_GRID, CUT_BLOCK, CUT_GAP: CUT_GAP.toFixed(3), CUT_SPEND: CUT_SPEND.toFixed(1) };
    this.cp = []; this.cutPoints = mat(CUTPOINTS, this.xu, cd); this.cutSum = mat(CUTSUM, { CutPoints: { value: null } }, cd);
    this.cutCheck = mat(CUTCHECK, { ...this.xu, CutSums: { value: null } }, cd); this.ct = []; this.cc = 0;
    this.quad = new FullScreenQuad(null);
    this.mdc = rt(); this.hist = [histRT(), histRT()]; this.cur = 0; this.pc = 0; this.fsr = null;
    // the pictures of FSR 3.1's tricks, made for the shape in use (shaped()): last frame's depth (pd), the changes
    // (sd) and the brightness history (lh), or the flicker hold's one pair (fl)
    this.pd = []; this.sd = null; this.lh = []; this.fl = []; this.lc = 0; this.shape = ''; this.lu.MotionDepthClipAlphaBuffer.value = this.xu.MotionDepthClipAlphaBuffer.value = this.mdc.texture;
    this.convertPass = new ConvertPass(this); this.upscalePass = new UpscalePass(this);
    /** The see-through mask's pass (WebGL has no second picture from the scene's pass): put before convertPass with its scene and camera set, or left out. */
    this.seePass = new SeePass(this);
    this.f = new SgsrFrame();
  }
  /** Our two changes to the upscale pass on (the usual) or off: Qualcomm's shader as it was. A change builds the shader again and starts the history again. */
  get tuned() { return 'S2_TUNED' in this.upscale.defines; }
  set tuned(on) {
    if (!!on === this.tuned) return;
    if (on) this.upscale.defines.S2_TUNED = 1; else delete this.upscale.defines.S2_TUNED;
    this.upscale.needsUpdate = true; this.f.key = '';
  }
  /** GSSR's learned blend (gssr-net.js netFor) or null: the hand-written one. Needs tuned. A change builds the shader again and starts the history again. */
  get net() { return this._net; }
  set net(n) {
    n = this.tuned ? n || null : null;
    if ((n?.id || null) === (this._net?.id || null)) return;
    this._net = n;
    const d = this.upscale.defines; if (n) d.S2_NET = 1; else delete d.S2_NET;
    this.upscale.fragmentShader = UPSCALE.replace('S2_NET_BODY', n ? netText(n, 'glsl') : '');
    this.upscale.needsUpdate = true; this.f.key = '';
  }
  // The passes built for the tricks in use (s2Shape): one that is off is left out of the shaders, not multiplied by
  // nothing. As shipped (the flicker hold and the locks): the changes and the brightness history are one pass that
  // draws two pictures where they were two passes, the motion pass reads last frame's depth nowhere, the upscale
  // reads no patch averages and no smaller copies are made. The picture is the same; a new shape starts the history again.
  shaped(x) {
    const k = this.tuned ? s2Shape(x) : '000000'; if (k === this.shape) return;
    this.shape = k;
    const dis = k[0] === '1', shade = k[1] === '1', flick = k[2] === '1', full = dis || shade;
    for (const t of [...this.pd, this.sd, ...this.lh, ...this.fl]) t?.dispose();
    this.pd = dis ? [depthRT(), depthRT()] : []; this.sd = full ? changesRT() : null; this.lh = full ? [rt(), rt()] : []; this.fl = !full && flick ? [flickRT(), flickRT()] : [];
    if (this.sd) this.sd.texture.generateMipmaps = shade;   // (the smaller copies: only for the shading change)
    const set = (m, key, v) => { if (v == null) delete m.defines[key]; else m.defines[key] = v; m.needsUpdate = true; };
    set(this.convert, 'S2_DIS', dis ? 1 : null); set(this.upscale, 'S2_SHADE', shade ? 1 : null); set(this.upscale, 'S2_INST', full && flick ? 'z' : flick ? 'x' : null);
    // (the locks and the sharp history read: on unless a test or the tour's GSSR runs switch one off, to see what it costs)
    set(this.upscale, 'S2_LOCKS', k[3] === '1' ? 1 : null); set(this.upscale, 'S2_SHARP', k[4] === '1' ? 1 : null);
    // the cut check: its two pictures of a pixel each, and its answer read by every pass that asks whether the history starts again
    const cut = k[5] === '1'; for (const t of [...this.ct, ...this.cp]) t.dispose(); this.ct = cut ? [cutRT(), cutRT()] : [];
    this.cp = cut ? [cutRT(CUT_GRID), cutRT(CUT_GRID / CUT_BLOCK)] : []; this.cutSum.uniforms.CutPoints.value = this.cp[0]?.texture || null; this.cutCheck.uniforms.CutSums.value = this.cp[1]?.texture || null;
    for (const m of [this.upscale, this.changes, this.lumHist, this.flicker]) set(m, 'S2_CUT', cut ? 1 : null);
    const w = this.mdc.width, h = this.mdc.height; for (const t of [...this.pd, this.sd, ...this.lh, ...this.fl]) t?.setSize(w, h);
    this.f.key = '';
  }
  /** Before drawing: sizes, the camera's move since last frame, and this frame's jitter on cam. */
  begin(cam, pw, ph, ow, oh, view, now, cut = false) {
    const cu = this.cu, uu = this.uu, f = this.f;
    this.shaped(this.fsr); cu.seeOn.value = 0;   // (the mask: on for the frame when seePass draws one)
    if (this.mdc.width !== pw || this.mdc.height !== ph || this.hist[0].width !== ow || this.hist[0].height !== oh) { this.mdc.setSize(pw, ph); for (const d of [...this.pd, this.sd, ...this.lh, ...this.fl]) d?.setSize(pw, ph); for (const h of this.hist) h.setSize(ow, oh); }
    f.begin(cam, pw, ph, ow, oh, view, now, cut);
    cu.renderSize.value.copy(f.renderSize); cu.renderSizeRcp.value.set(1 / pw, 1 / ph); uu.outputSize.value.copy(f.outputSize);
    uu.scaleRatio.value.copy(f.scaleRatio); cu.cameraFovAngleHor.value = f.fovH; cu.clipToPrevClip.value.copy(f.clipToPrevClip);
    uu.minLerpContribution.value = f.minLerp; uu.resetU.value = f.reset; uu.jitterOffset.value.copy(f.jitter);
    cu.cameraNF.value.set(f.near, f.far); cu.jitterMove.value.copy(f.jitterMove); cu.orthoCam.value = f.ortho ? 1 : 0; uu.lockDec.value = .1 / f.jitters;
    const x = this.tuned ? this.fsr || FSR_X : [0, 0, 0, 0, 0, 0, 0]; cu.fsrX.value.set(x[0], x[1], x[2] || 0, x[3] || 0); uu.fsrY.value.set(x[4] || 0, x[5] || 0, x[6] || 0, 0);
  }
  /** After drawing: the camera without jitter again. */
  end(cam) { this.f.end(cam); }
  /** Tests: the cut check's last answer: { share: how much of the history missed the new frame (0..1), cut: whether the frame started again for it }, or null with the check off. */
  cutRead(r) {
    if (!this.ct.length) return null;
    const a = new Uint16Array(4); r.readRenderTargetPixels(this.ct[1 - this.cc], 0, 0, 1, 1, a);
    return { share: fromHalf(a[2]), cut: fromHalf(a[0]) > .5 };
  }
  dispose() { for (const t of [this.mdc, ...this.hist, ...this.pd, this.sd, ...this.lh, ...this.fl, ...this.ct, ...this.cp]) t?.dispose(); for (const m of [this.convert, this.upscale, this.copy, this.depthLin, this.changes, this.lumHist, this.flicker, this.cutPoints, this.cutSum, this.cutCheck]) m.dispose(); this.quad.dispose(); this.seePass.dispose(); }
}
