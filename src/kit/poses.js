// Poses for 3D characters made in code: a jointed figure (or your own parts hooked up as joints), a
// library of poses (idle, walk, run, sprint, crouch, aim, jump, fall, land, hang, shimmy, climb,
// swing, cover, punch, takedown, downed, wave, sit...) and smooth blending between them, with an
// upper-body layer so a hero can aim while running. Walk and run cycles follow how far the
// character really moved, so feet don't slide. Your game picks the pose each frame.
//
//   const { Rig, figure } = gs.poses;
//   reset() {
//     hero = figure({ body: '#3a6ea5', skin: '#f1c27d', legs: '#2b2b38', mat: c => toon(c) });   // a Group with .rig
//     view.add(hero);
//   }
//   update(dt) {
//     hero.rig.play(onGround ? (speed > 4 ? 'run' : speed > .2 ? 'walk' : 'idle') : vy > 0 ? 'jump' : 'fall');
//     hero.rig.upper(aiming ? 'aim' : null);                    // arms and chest only, over the legs
//     hero.rig.update(dt, { speed, aim: pitch });              // speed: metres a second (drives the steps)
//   }
//   Blend spaces (blend trees): rig.blend({ idle: 0, walk: 1.4, run: 4, sprint: 7 }, speed) mixes the two
//   poses either side of the value, every cycle in step; rig.blend2({ idle: [0, 0], walk: [0, 1], back: [0, -1],
//   strafeL: [-1, 0], strafeR: [1, 0] }, x, y) mixes by a 2D value (strafing). play() goes back to one pose.
//   Feet on uneven ground (foot IK): rig.plant((x, z) => groundHeight, character) after rig.update().
//   A smooth skinned person with a face and lip sync: person() (src/kit/skin.js), the same Rig.
//   Your own model: new Rig({ hips, spine, head, armL, foreL, armR, foreR, legL, shinL, legR, shinR }) with
//   each part a Group whose origin is its joint (shoulder, elbow, hip, knee...), arms and legs hanging down.
//
// The figure faces +z (the way Object3D.lookAt turns things). Angles are radians.

import { timed } from './prof.js';
import { Bone, BoxGeometry, CapsuleGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3 } from 'three';
import { reach } from './characters.js';
import { Stride } from './stride.js';
import { Follow } from './follow.js';
import { Lead } from './lead.js';
// the manner of the person whose poses are being mixed (manner.js): how their walk swings its arms and hips, read by gait() below
let MAN = null;
export { person, Face, shapes, visemes, FACE_SHAPES } from './skin.js';
export { MotionMatch, library as motionLibrary, springs as motionSpring } from './motion-match.js';

const JOINTS = ['hips', 'spine', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'];
// a full skeleton (gs.models.human's) has joints between those: the rig works most of them out by itself (fill())
const FULL = [...JOINTS, 'waist', 'neck', 'collarL', 'collarR', 'twistL', 'twistR', 'toeL', 'toeR'];
const FILLED = new Set(['waist', 'neck', 'collarL', 'collarR', 'twistL', 'twistR']), TOES = new Set(['toeL', 'toeR']);   // (set by fill(); and the two that are mostly at rest)
const UPPER = new Set(['spine', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'collarL', 'collarR']);
// (the length of two to four numbers: Math.hypot makes a list for its numbers on every call, and this runs for every person every frame)
const hyp = (a, b, c = 0, d = 0) => Math.sqrt(a * a + b * b + c * c + d * d);
const S = Math.sin, TAU = Math.PI * 2, SPACES = new WeakMap();
const HINGES = [['shinL', 1], ['shinR', 1], ['foreL', -1], ['foreR', -1]];   // joints that bend one way only: a knee (+x), an elbow (-x)
const _q = new Quaternion(), _q2 = new Quaternion(), _v = new Vector3(), Z3 = [0, 0, 0];
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// A share of a turn q, into out: `sw` of its bend and `tw` of its twist about the bone's own length (y).
function shareOf(q, sw, tw, out) {
  let x = q.x, y = q.y, z = q.z, w = q.w; if (w < 0) { x = -x; y = -y; z = -z; w = -w; }
  const tl = hyp(y, w), ty = tl > 1e-9 ? y / tl : 0, t0 = tl > 1e-9 ? w / tl : 1;   // the twist (0, ty, 0, t0); what is left is the bend
  const bx = x * t0 + z * ty, bz = z * t0 - x * ty, bl = hyp(bx, bz), hb = Math.atan2(bl, tl) * sw, k = bl > 1e-9 ? Math.sin(hb) / bl : 0, ax = bx * k, az = bz * k, aw = Math.cos(hb);
  const ht = Math.atan2(ty, t0) * tw, by = Math.sin(ht), bw = Math.cos(ht);
  return out.set(ax * bw - az * by, aw * by, az * bw + ax * by, aw * bw);
}

/**
 * A joint in between (gs.models.human's shoulders, elbows, hips and knees): a bone at a joint's own place that takes
 * half of that joint's turn, by itself, every time the skeleton is worked out, whoever turned the joint (a pose, a
 * hand brought onto a rifle, a ragdoll, a game's own code). Skin shared between only the two bones either side of
 * a joint pinches in as it bends, the more the further it bends; skin that goes round the joint with this bone
 * keeps its girth, and what lies either side of it has only half the bend to bridge. `out`: where the outside of
 * the bend is, from the joint (metres, in the bone's own space): the bone moves that way as the joint closes, all
 * of it once the joint is folded right over (the point of an elbow and a kneecap stand out of a bent limb).
 * Kit use: nothing poses these, and a pose never names them.
 */
export class Between extends Bone {
  constructor() { super(); this.of = null; this.out = null; this.home = null; }
  updateMatrix() {
    const of = this.of;
    if (of) {
      const q = of.quaternion, s = q.w < 0 ? -1 : 1, w = q.w * s + 1, l = 1 / hyp(q.x, q.y, q.z, w), o = this.out;
      this.quaternion.set(q.x * s * l, q.y * s * l, q.z * s * l, w * l);   // (half a turn q is q + 1, made a turn again)
      if (o) { const k = 1 - q.w * q.w; _v.set(o[0] * k, o[1] * k, o[2] * k).applyQuaternion(this.quaternion); this.position.copy(this.home).add(_v); }
    }
    super.updateMatrix();
  }
}

// A muscle that bulges as a joint bends (gs.models.human's biceps, as the elbow bends): it takes none of the joint's turn, and stands out from
// where it is (home) by out (in its parent's terms) times how far its joint is bent (1 folded right over); size scales it (how muscled)
export class Bulge extends Bone {
  constructor() { super(); this.of = null; this.out = null; this.home = null; this.size = 1; }
  updateMatrix() {
    const of = this.of, o = this.out;
    if (of && o) { const k = (1 - of.quaternion.w * of.quaternion.w) * this.size; this.position.set(this.home.x + o[0] * k, this.home.y + o[1] * k, this.home.z + o[2] * k); }
    super.updateMatrix();
  }
}

// A pose: { joint: [rx, ry, rz] } plus drop (hips lower, in body heights) and shift ([x, y, z]: the hips
// moved, in metres on a 1.8 m figure). Forward swing of an arm or leg is negative x; knees bend positive
// x; elbows bend negative x; a foot's toes point down with positive x. Hands and feet (handL, footL...)
// are joints too where the figure has them.
const P = (o, drop = 0) => ({ j: o, drop });
const NO_POSE = Object.freeze({ j: Object.freeze({}), drop: 0 });   // (a pose a rig has not got: nothing)
const cyc = (fn, rate) => ({ cycle: fn, rate });   // rate: cycles per metre
export const POSES = {
  idle: cyc(p => P({ spine: [.03 + S(p * TAU) * .015, 0, 0], armL: [0, 0, -.08], armR: [0, 0, .08], foreL: [-.15, 0, 0], foreR: [-.15, 0, 0] }), 0),
  walk: cyc(p => { const s = S(p * TAU); return P({ spine: [.05, 0, 0], legL: [-.45 * s, 0, 0], legR: [.45 * s, 0, 0], shinL: [Math.max(0, .7 * S(p * TAU + 1.2)), 0, 0], shinR: [Math.max(0, -.7 * S(p * TAU + 1.2)), 0, 0], armL: [.4 * s, 0, -.06], armR: [-.4 * s, 0, .06], foreL: [-.3, 0, 0], foreR: [-.3, 0, 0] }, .015 * Math.abs(S(p * TAU * 2))); }, .55),
  run: cyc(p => { const s = S(p * TAU); return P({ spine: [.22, 0, 0], head: [-.12, 0, 0], legL: [-.9 * s - .1, 0, 0], legR: [.9 * s - .1, 0, 0], shinL: [.3 + Math.max(0, 1.3 * S(p * TAU + 1.4)), 0, 0], shinR: [.3 + Math.max(0, -1.3 * S(p * TAU + 1.4)), 0, 0], armL: [.8 * s, 0, -.1], armR: [-.8 * s, 0, .1], foreL: [-1.3, 0, 0], foreR: [-1.3, 0, 0] }, .04 + .03 * S(p * TAU * 2)); }, .32),
  sprint: cyc(p => { const s = S(p * TAU); return P({ spine: [.38, 0, 0], head: [-.25, 0, 0], legL: [-1.1 * s - .2, 0, 0], legR: [1.1 * s - .2, 0, 0], shinL: [.4 + Math.max(0, 1.6 * S(p * TAU + 1.4)), 0, 0], shinR: [.4 + Math.max(0, -1.6 * S(p * TAU + 1.4)), 0, 0], armL: [1 * s, 0, -.1], armR: [-1 * s, 0, .1], foreL: [-1.5, 0, 0], foreR: [-1.5, 0, 0] }, .06); }, .26),
  back: cyc(p => POSES.walk.cycle(1 - p), .55),   // walking backwards: the walk run in reverse
  strafeL: cyc(p => { const s = S(p * TAU); return P({ spine: [.05, 0, .04], legL: [-.1, 0, -.12 - .3 * Math.max(0, s)], legR: [-.1, 0, -.12 + .3 * Math.max(0, -s)], shinL: [.2 + .5 * Math.max(0, s), 0, 0], shinR: [.2 + .5 * Math.max(0, -s), 0, 0], armL: [0, 0, -.12], armR: [0, 0, .12], foreL: [-.3, 0, 0], foreR: [-.3, 0, 0] }, .02); }, .7),
  strafeR: cyc(p => { const s = S(p * TAU); return P({ spine: [.05, 0, -.04], legL: [-.1, 0, .12 - .3 * Math.max(0, -s)], legR: [-.1, 0, .12 + .3 * Math.max(0, s)], shinL: [.2 + .5 * Math.max(0, -s), 0, 0], shinR: [.2 + .5 * Math.max(0, s), 0, 0], armL: [0, 0, -.12], armR: [0, 0, .12], foreL: [-.3, 0, 0], foreR: [-.3, 0, 0] }, .02); }, .7),
  crouch: cyc(p => P({ spine: [.35, 0, 0], head: [-.3, 0, 0], legL: [-1.2, 0, -.1], legR: [-1.0, 0, .1], shinL: [1.9, 0, 0], shinR: [1.7, 0, 0], footL: [-.35, 0, 0], footR: [-.35, 0, 0], armL: [-.4, 0, -.1], armR: [-.4, 0, .1], foreL: [-.9, 0, 0], foreR: [-.9, 0, 0] }, .136 + S(p * TAU) * .005), 0),
  sneak: cyc(p => { const s = S(p * TAU), lL = -1.0 - .35 * s, lR = -1.0 + .35 * s, sL = 1.6 + .3 * Math.max(0, S(p * TAU + 1.2)), sR = 1.6 + .3 * Math.max(0, -S(p * TAU + 1.2)); return P({ spine: [.4, 0, 0], head: [-.35, 0, 0], legL: [lL, 0, 0], legR: [lR, 0, 0], shinL: [sL, 0, 0], shinR: [sR, 0, 0], footL: [.3 - lL - sL, 0, 0], footR: [.3 - lR - sR, 0, 0], armL: [-.3 + .2 * s, 0, -.1], armR: [-.3 - .2 * s, 0, .1], foreL: [-1, 0, 0], foreR: [-1, 0, 0] }, .136); }, .7),
  aim: cyc(() => P({ spine: [.05, .25, 0], head: [0, -.2, 0], armR: [-1.45, -.15, .1], foreR: [-.15, 0, 0], armL: [-1.35, .55, -.1], foreL: [-.55, 0, 0] }), 0),
  jump: cyc(() => P({ spine: [-.05, 0, 0], legL: [-.9, 0, 0], shinL: [1.3, 0, 0], legR: [.1, 0, 0], shinR: [.4, 0, 0], armL: [-2.5, 0, -.3], armR: [-2.5, 0, .3], foreL: [-.2, 0, 0], foreR: [-.2, 0, 0] }), 0),
  fall: cyc(p => P({ spine: [.1, 0, 0], legL: [-.4, 0, -.15], legR: [-.1, 0, .15], shinL: [.7, 0, 0], shinR: [.5, 0, 0], armL: [-.4 + S(p * TAU) * .3, 0, -1.2], armR: [-.4 - S(p * TAU) * .3, 0, 1.2], foreL: [-.4, 0, 0], foreR: [-.4, 0, 0] }), 0),
  land: cyc(() => P({ spine: [.45, 0, 0], legL: [-1, 0, -.1], legR: [-1, 0, .1], shinL: [1.6, 0, 0], shinR: [1.6, 0, 0], footL: [-.6, 0, 0], footR: [-.6, 0, 0], armL: [-.6, 0, -.5], armR: [-.6, 0, .5] }, .159), 0),
  hang: cyc(p => P({ spine: [-.05, 0, 0], armL: [-3.0, 0, -.25], armR: [-3.0, 0, .25], foreL: [-.15, 0, 0], foreR: [-.15, 0, 0], legL: [-.1 + S(p * TAU) * .05, 0, 0], legR: [.05 - S(p * TAU) * .05, 0, 0], shinL: [.3, 0, 0], shinR: [.2, 0, 0] }), 0),
  shimmy: cyc(p => { const s = S(p * TAU); return P({ armL: [-3.0, 0, -.25 - .25 * Math.max(0, s)], armR: [-3.0, 0, .25 + .25 * Math.max(0, -s)], foreL: [-.2, 0, 0], foreR: [-.2, 0, 0], legL: [0, 0, -.15 * s], legR: [0, 0, -.15 * s], shinL: [.3, 0, 0], shinR: [.3, 0, 0] }); }, 1.2),
  climb: cyc(() => P({ spine: [.8, 0, 0], head: [-.4, 0, 0], armL: [-1.2, 0, -.2], armR: [-1.2, 0, .2], foreL: [-1.6, 0, 0], foreR: [-1.6, 0, 0], legL: [-1.5, 0, 0], shinL: [2, 0, 0], legR: [-.2, 0, 0], shinR: [.6, 0, 0] }), 0),
  swing: cyc(p => P({ armL: [-3.0, 0, -.1], armR: [-3.0, 0, .1], foreL: [0, 0, 0], foreR: [0, 0, 0], legL: [-.5 + S(p * TAU) * .2, 0, 0], legR: [-.3 + S(p * TAU) * .2, 0, 0], shinL: [.6, 0, 0], shinR: [.4, 0, 0] }), 0),
  cover: cyc(p => P({ spine: [.3, 0, -.12], head: [-.2, .4, 0], legL: [-1.1, 0, -.15], legR: [-.8, 0, .15], shinL: [1.8, 0, 0], shinR: [1.5, 0, 0], footL: [-.35, 0, 0], footR: [-.35, 0, 0], armL: [-.7, 0, -.2], armR: [-1.1, -.3, .3], foreL: [-1.2, 0, 0], foreR: [-.6, 0, 0] }, .101 + S(p * TAU) * .004), 0),
  punch: cyc(() => P({ spine: [.15, -.35, 0], armR: [-1.55, -.1, .05], foreR: [-.05, 0, 0], armL: [-.6, .3, -.2], foreL: [-1.9, 0, 0], legL: [-.4, 0, 0], shinL: [.3, 0, 0], legR: [.2, 0, 0] }, 0), 0),
  takedown: cyc(() => P({ spine: [.5, 0, 0], head: [-.3, 0, 0], armL: [-1.4, .5, -.2], armR: [-1.6, -.4, .2], foreL: [-1.6, 0, 0], foreR: [-1.3, 0, 0], legL: [-.8, 0, 0], shinL: [1.0, 0, 0], legR: [.3, 0, 0], shinR: [.5, 0, 0] }, .029), 0),
  downed: cyc(p => P({ hips: [-1.45, 0, 0], spine: [.15, 0, 0], head: [.35, 0, 0], armL: [.4, 0, -.3], armR: [-1.6 + S(p * TAU) * .1, 0, .3], foreL: [-1.4, 0, 0], foreR: [-.4, 0, 0], legL: [-.15, 0, -.1], legR: [-.7, 0, .15], shinL: [.22, 0, 0], shinR: [1.35, 0, 0], footR: [.4, 0, 0] }, .47), 0),   // on its back, up on one elbow, a knee up, a hand raised
  wave: cyc(p => P({ armR: [0, 0, 2.6], foreR: [0, 0, .5 + S(p * TAU) * .5], armL: [0, 0, -.08], foreL: [-.15, 0, 0] }), 0),
  sit: cyc(() => P({ spine: [-.05, 0, 0], legL: [-1.57, 0, -.08], legR: [-1.57, 0, .08], shinL: [1.57, 0, 0], shinR: [1.57, 0, 0], armL: [-.4, 0, -.1], armR: [-.4, 0, .1], foreL: [-.6, 0, 0], foreR: [-.6, 0, 0] }, .245), 0),
  // In cover (gs.tactics TakeCover), with the back to the wall, the gun held up ready and the head turned to the end of the
  // wall the person will lean out of (L: their left as they face out from the wall, R: their right); low cover crouched.
  coverHighL: cyc(p => P({ spine: [-.06, .3, .05], head: [.05, .85, 0], legL: [-.12, 0, .1], legR: [.05, 0, -.08], shinL: [.25, 0, 0], shinR: [.15, 0, 0], footL: [-.1, 0, 0], footR: [-.08, 0, 0], armR: [-.6, .2, .2], foreR: [-1.7, 0, 0], armL: [-.7, -.2, -.28], foreL: [-1.55, 0, 0] }, .02 + S(p * TAU) * .003), 0),
  coverLowL: cyc(p => P({ spine: [.32, .35, .06], head: [-.15, .8, 0], legL: [-1.25, 0, .18], legR: [-.95, 0, -.12], shinL: [2.0, 0, 0], shinR: [1.75, 0, 0], footL: [-.6, 0, 0], footR: [-.55, 0, 0], armR: [-.8, .2, .2], foreR: [-1.65, 0, 0], armL: [-.9, -.2, -.28], foreL: [-1.45, 0, 0] }, .146 + S(p * TAU) * .004), 0),
  // stepped out round the end of high cover, side on to the wall, leaning out over the outer foot (the arms: upper('aim'))
  peekHighL: cyc(() => P({ spine: [.08, 0, .14], head: [0, 0, -.1], legL: [-.25, 0, .22], legR: [.25, 0, -.06], shinL: [.35, 0, 0], shinR: [.2, 0, 0], footL: [.1, 0, 0], footR: [-.2, 0, 0], armR: [-.4, 0, 0], armL: [-.4, 0, 0] }, .035), 0),
  // firing blind (upper body): the gun held up over the top of low cover, or out round the end of high cover, head kept down
  blindOver: cyc(p => P({ spine: [.2, 0, 0], head: [.55, 0, 0], armR: [-3.2 + S(p * TAU * 3) * .04, -.1, .15], foreR: [-.3, 0, 0], armL: [-3.05, .2, -.15], foreL: [-.55, 0, 0] }), 0),
  blindSideL: cyc(p => P({ spine: [.1, -.25, -.1], head: [.35, -.6, 0], armL: [-.1, 0, 1.35 + S(p * TAU * 3) * .04], foreL: [-.15, 0, 0], armR: [-.9, .6, .1], foreR: [-1.5, 0, 0] }), 0),
  // shooting out of a car's side window (seated: the legs are the seat's), and through the windscreen
  carAimL: cyc(() => P({ spine: [0, .95, .12], head: [0, .35, 0], armR: [-1.45, 0, .3], foreR: [-.1, 0, 0], armL: [-1.3, 0, -.5], foreL: [-.5, 0, 0] }), 0),
  carAimF: cyc(() => P({ spine: [.1, .1, 0], head: [-.05, -.1, 0], armR: [-1.4, 0, .3], foreR: [-.2, 0, 0], armL: [-1.3, 0, -.5], foreL: [-.55, 0, 0] }), 0),
  // at the wheel of a car: leaning back in the seat, the legs out to the pedals, both hands forward (gs.models vehicles put them on the wheel)
  drive: cyc(p => P({ spine: [-.34, 0, 0], head: [.26 + S(p * TAU) * .01, 0, 0], legL: [-1.58, 0, -.08], legR: [-1.56, 0, .07], shinL: [.38, 0, 0], shinR: [.36, 0, 0], footL: [-.55, 0, 0], footR: [-.55, 0, 0], armL: [-1.02, .1, -.18], armR: [-1.02, -.1, .18], foreL: [-.62, 0, 0], foreR: [-.62, 0, 0] }, .245), 0),
  // astride a motorbike: leaning forward, the knees out and bent to the pegs, the arms out to the bars
  ride: cyc(p => P({ spine: [.42 + S(p * TAU) * .008, 0, 0], head: [-.38, 0, 0], legL: [-1.15, 0, -.32], legR: [-1.15, 0, .32], shinL: [1.75, 0, 0], shinR: [1.75, 0, 0], footL: [-.45, 0, 0], footR: [-.45, 0, 0], armL: [-1.2, .15, -.2], armR: [-1.2, -.15, .2], foreL: [-.4, 0, 0], foreR: [-.4, 0, 0] }, .17), 0),
};
// the other side of a pose: left and right swapped, as in a mirror (turns about y and z change sign)
const SWAP = { armL: 'armR', armR: 'armL', foreL: 'foreR', foreR: 'foreL', handL: 'handR', handR: 'handL', legL: 'legR', legR: 'legL', shinL: 'shinR', shinR: 'shinL', footL: 'footR', footR: 'footL' };
/** A pose function mirrored: left for right. For your own poses: rig.add('waveL', mirror(rig.poses.wave.cycle)). */
export function mirror(fn) {
  return ph => { const s = fn(ph), j = {}; for (const k in s.j) { const a = s.j[k]; j[SWAP[k] || k] = [a[0], -a[1], -a[2]]; } return { ...s, j, shift: s.shift ? [-s.shift[0], s.shift[1], s.shift[2]] : s.shift }; };
}
for (const n of ['coverHigh', 'coverLow', 'peekHigh', 'blindSide']) POSES[n + 'R'] = cyc(mirror(POSES[n + 'L'].cycle), 0);
POSES.carAimR = cyc(mirror(POSES.carAimL.cycle), 0);
// Melee (gs.fight Melee): each blow from the guard, out and back, played by how far through the move it is: rig.play(m.pose, { at: m.at, fade: .06 }).
// The guard: fists up by the chin, the left foot forward. A blow's keys are spaced as FISTS' frames (start, active, recover).
const GUARD = { spine: [.12, -.15, 0], head: [-.08, .12, 0], armL: [-.95, 0, -.3], foreL: [-2.05, 0, 0], armR: [-.75, 0, .35], foreR: [-2.2, 0, 0], legL: [-.3, 0, .06], shinL: [.3, 0, 0], footL: [.0, 0, 0], legR: [.18, 0, -.06], shinR: [.32, 0, 0], footR: [-.1, 0, 0], drop: .03 };
const blow = (keysAt, extended, wind = {}) => keys([[0, GUARD], [keysAt[0] * .6, wind], [keysAt[0], extended], [keysAt[1], extended], [1, GUARD]]);
const fr = (s, a, r) => [s / (s + a + r), (s + a) / (s + a + r)];
Object.assign(POSES, {
  guard: cyc(p => { const k = S(p * TAU) * .012, { drop, ...j } = GUARD; return P({ ...j, spine: [.12 + k, -.15, 0] }, drop + k); }, 0),
  jab: cyc(blow(fr(5, 3, 9), { spine: [.15, -.35, 0], armL: [-1.55, 0, -.12], foreL: [-.12, 0, 0], legL: [-.4, 0, .06], shinL: [.35, 0, 0] }), 0),
  cross: cyc(blow(fr(6, 3, 11), { spine: [.18, .45, 0], head: [-.05, -.2, 0], armR: [-1.55, 0, .15], foreR: [-.1, 0, 0], armL: [-1.0, 0, -.35], foreL: [-2.1, 0, 0], legR: [.3, 0, -.06], shinR: [.25, 0, 0], footR: [.35, 0, 0] }, { spine: [.1, -.25, 0] }), 0),
  hook: cyc(blow(fr(8, 4, 14), { spine: [.16, .7, 0], head: [-.05, -.35, 0], armR: [-.55, 0, -1.35], foreR: [-1.55, 0, 0], legR: [.25, -.3, -.06], footR: [.3, 0, 0] }, { spine: [.12, -.4, 0], armR: [-.4, 0, -.9], foreR: [-1.8, 0, 0] }), 0),
  uppercut: cyc(blow(fr(10, 4, 20), { spine: [-.12, .35, 0], head: [-.2, -.1, 0], armR: [-1.35, 0, .25], foreR: [-1.75, 0, 0], drop: 0 }, { spine: [.42, -.2, 0], armR: [-.3, 0, .3], foreR: [-2.3, 0, 0], legL: [-.6, 0, .06], shinL: [.9, 0, 0], legR: [-.1, 0, -.06], shinR: [.8, 0, 0], drop: .1 }), 0),
  kick: cyc(blow(fr(11, 4, 18), { spine: [-.25, 0, 0], legR: [-1.45, 0, -.05], shinR: [.15, 0, 0], footR: [-.3, 0, 0], legL: [.05, 0, .06], shinL: [.2, 0, 0], drop: 0 }, { spine: [.05, 0, 0], legR: [-1.4, 0, -.05], shinR: [1.9, 0, 0] }), 0),
  knee: cyc(blow(fr(7, 3, 14), { spine: [.35, 0, 0], head: [.1, 0, 0], legR: [-1.45, 0, -.05], shinR: [2.1, 0, 0], armL: [-1.25, 0, -.25], foreL: [-.9, 0, 0], armR: [-1.2, 0, .25], foreR: [-.9, 0, 0] }, { armL: [-1.4, 0, -.2], foreL: [-.4, 0, 0], armR: [-1.4, 0, .2], foreR: [-.4, 0, 0] }), 0),
  sweep: cyc(blow(fr(9, 4, 20), { spine: [.5, .6, 0], head: [-.3, -.3, 0], legL: [-1.3, 0, .1], shinL: [2.1, 0, 0], footL: [-.6, 0, 0], legR: [-.25, 0, -1.25], shinR: [.1, 0, 0], armL: [-.4, 0, .5], foreL: [-.3, 0, 0], armR: [-.6, 0, -.5], foreR: [-.3, 0, 0], drop: .3 }, { spine: [.45, -.2, 0], legL: [-1.2, 0, .1], shinL: [2.0, 0, 0], legR: [-.9, 0, -.4], shinR: [1.6, 0, 0], drop: .28 }), 0),
  shove: cyc(blow(fr(6, 4, 14), { spine: [.28, 0, 0], armL: [-1.5, 0, -.25], foreL: [-.15, 0, 0], armR: [-1.5, 0, .25], foreR: [-.15, 0, 0], legL: [-.55, 0, .06], shinL: [.45, 0, 0], legR: [.35, 0, -.06], shinR: [.15, 0, 0] }, { armL: [-1.2, 0, -.3], foreL: [-1.6, 0, 0], armR: [-1.2, 0, .3], foreR: [-1.6, 0, 0] }), 0),
  // with something held in both hands (a bat): across from the right, back from the left, down from overhead
  swing: cyc(blow(fr(12, 5, 16), { spine: [.15, 1.0, 0], head: [0, -.6, 0], armR: [-1.35, 0, .3], foreR: [-.5, 0, 0], armL: [-1.4, 0, -.15], foreL: [-.35, 0, 0], legR: [.3, -.4, -.06] }, { spine: [.05, -1.05, 0], head: [0, .7, 0], armR: [-1.9, 0, -.6], foreR: [-1.6, 0, 0], armL: [-1.7, 0, -.9], foreL: [-1.3, 0, 0] }), 0),
  backhand: cyc(blow(fr(10, 5, 18), { spine: [.15, -1.0, 0], head: [0, .6, 0], armR: [-1.45, 0, .2], foreR: [-.4, 0, 0], armL: [-1.3, 0, -.4], foreL: [-.5, 0, 0], legL: [-.2, .4, .06] }, { spine: [.05, .95, 0], head: [0, -.6, 0], armR: [-1.6, 0, .9], foreR: [-1.4, 0, 0], armL: [-1.8, 0, .4], foreL: [-1.5, 0, 0] }), 0),
  overhead: cyc(blow(fr(18, 4, 24), { spine: [.55, 0, 0], head: [-.3, 0, 0], armR: [-1.2, 0, .2], foreR: [-.2, 0, 0], armL: [-1.2, 0, -.2], foreL: [-.25, 0, 0], legL: [-.6, 0, .06], shinL: [.6, 0, 0], drop: .08 }, { spine: [-.2, 0, 0], armR: [-3.0, 0, .15], foreR: [-.9, 0, 0], armL: [-3.0, 0, -.15], foreL: [-.9, 0, 0] }), 0),
  // hit and still on its feet (Reactions takes over when it is knocked off them), and out of the way
  stagger: cyc(keys([[0, { spine: [-.3, .2, .08], head: [-.35, .3, 0], armL: [-.5, 0, .4], foreL: [-.9, 0, 0], armR: [-.3, 0, -.45], foreR: [-.8, 0, 0], legL: [-.3, 0, .1], shinL: [.4, 0, 0], legR: [.25, 0, -.1], shinR: [.2, 0, 0] }], [1, GUARD]]), 0),
  dodgeL: cyc(keys([[0, GUARD], [.3, { spine: [.25, .2, .35], head: [-.1, 0, -.2], legL: [-.2, 0, .55], shinL: [.7, 0, 0], legR: [0, 0, .1], shinR: [.2, 0, 0], drop: .12 }], [.75, { spine: [.2, .1, .2], legL: [-.25, 0, .25], shinL: [.5, 0, 0], drop: .08 }], [1, GUARD]]), 0),
  dodgeBack: cyc(keys([[0, GUARD], [.3, { spine: [-.25, 0, 0], head: [-.15, 0, 0], legL: [.1, 0, .06], shinL: [.5, 0, 0], legR: [.5, 0, -.06], shinR: [.6, 0, 0], drop: .1 }], [1, GUARD]]), 0),
});
POSES.dodgeR = cyc(mirror(POSES.dodgeL.cycle), 0);
// Grabs (gs.fight Melee, attack('grab')): the reach for them, the hold (both hands on their shoulders), a knee while
// holding them, the throw (the hips turned through and let go), and the one held: bent over, hands up on the holder's
// arms, rocking as they struggle, doubled up by a knee. Played by how far through each is: rig.play(m.pose, { at: m.at }).
const CLINCH = { spine: [.28, 0, 0], head: [-.08, 0, 0], armL: [-1.25, 0, -.38], foreL: [-1.15, 0, 0], armR: [-1.25, 0, .38], foreR: [-1.15, 0, 0], legL: [-.3, 0, .07], shinL: [.32, 0, 0], legR: [.18, 0, -.07], shinR: [.22, 0, 0] };
const HELD = { spine: [.62, 0, 0], head: [-.45, 0, 0], armL: [-1.1, 0, -.28], foreL: [-1.5, 0, 0], armR: [-1.1, 0, .28], foreR: [-1.5, 0, 0], legL: [-.18, 0, .08], shinL: [.4, 0, 0], legR: [-.12, 0, -.08], shinR: [.38, 0, 0] };
Object.assign(POSES, {
  grab: cyc(blow(fr(6, 3, 16), { spine: [.32, 0, 0], armL: [-1.5, 0, -.22], foreL: [-.35, 0, 0], armR: [-1.5, 0, .22], foreR: [-.35, 0, 0], legL: [-.45, 0, .06], shinL: [.4, 0, 0] }), 0),
  clinch: cyc(p => P({ ...CLINCH, spine: [.28 + S(p * TAU) * .02, 0, 0] }), 0),
  clinchKnee: cyc(keys([[0, CLINCH], [.35, { spine: [.42, 0, 0], legR: [-1.5, 0, -.05], shinR: [2.1, 0, 0] }], [.55, { legR: [-1.45, 0, -.05], shinR: [2.0, 0, 0] }], [1, CLINCH]]), 0),
  throw: cyc(keys([[0, CLINCH], [.3, { spine: [.2, -.6, 0] }], [.6, { spine: [.35, 1.3, 0], head: [0, -.6, 0], armL: [-1.2, 0, .5], foreL: [-.6, 0, 0], armR: [-.8, 0, 1.1], foreR: [-.4, 0, 0], legL: [-.45, 0, .1], legR: [.3, -.4, -.08] }], [1, GUARD]]), 0),
  held: cyc(p => { const k = S(p * TAU * 2) * .03; return P({ ...HELD, spine: [.62 + k, k * 2, 0] }, .08); }, 0),
  // a finish (gs.fight Finishes): walked to the thing holding them, then both arms driving them down and into it; and the one held, pushed along bent over
  slam: cyc(keys([[0, CLINCH], [.45, { spine: [.2, 0, 0], armL: [-1.5, 0, -.35], foreL: [-.9, 0, 0], armR: [-1.5, 0, .35], foreR: [-.9, 0, 0], legL: [-.35, 0, .08], shinL: [.4, 0, 0] }], [.6, { spine: [.75, 0, 0], head: [-.2, 0, 0], armL: [-1.1, 0, -.25], foreL: [-.2, 0, 0], armR: [-1.1, 0, .25], foreR: [-.2, 0, 0], legL: [-.7, 0, .08], shinL: [.8, 0, 0], legR: [.45, 0, -.08], drop: .12 }], [.8, { spine: [.6, 0, 0] }], [1, GUARD]]), 0),
  heldFinish: cyc(keys([[0, { ...HELD, drop: .08 }], [.5, { spine: [.85, 0, 0], head: [-.55, 0, 0], armL: [-.6, 0, -.5], armR: [-.6, 0, .5], legL: [-.35, 0, .08], shinL: [.6, 0, 0], drop: .14 }], [1, { spine: [.95, 0, 0], drop: .2 }]]), 0),
  heldHit: cyc(keys([[0, { ...HELD, drop: .08 }], [.3, { spine: [.95, 0, 0], head: [-.2, 0, 0], legL: [-.4, 0, .08], shinL: [.7, 0, 0], drop: .16 }], [1, { ...HELD, drop: .08 }]]), 0),
});
// Free running (gs.climb Runner), each driven through by the move's own `at` (0..1): over a low thing on one hand, the legs
// tucked to the side; across a car's bonnet on a hip; up a wall and over it; under a barrier feet first; a roll on landing
// from a drop. The body's height and where it is are the Runner's (its pos): these are only the limbs.
const RUN_FROM = { spine: [.38, 0, 0], head: [-.25, 0, 0], legL: [-.7, 0, 0], shinL: [.9, 0, 0], legR: [.4, 0, 0], shinR: [.6, 0, 0], armL: [.5, 0, -.1], foreL: [-1.4, 0, 0], armR: [-.6, 0, .1], foreR: [-1.4, 0, 0] };
Object.assign(POSES, {
  vault: cyc(keys([[0, RUN_FROM],
    [.3, { spine: [.45, 0, .35], head: [-.3, 0, -.2], armL: [-1.1, 0, -.35], foreL: [-.15, 0, 0], armR: [-1.6, 0, .6], foreR: [-.6, 0, 0], legL: [-1.5, 0, .55], shinL: [1.7, 0, 0], legR: [-1.3, 0, .7], shinR: [1.9, 0, 0] }],
    [.6, { spine: [.2, 0, .3], armL: [-.7, 0, -.5], foreL: [-.1, 0, 0], legL: [-1.2, 0, .3], shinL: [1.0, 0, 0], legR: [-.9, 0, .5], shinR: [1.2, 0, 0] }],
    [.85, { spine: [.4, 0, 0], head: [-.25, 0, 0], legL: [-.5, 0, -.05], shinL: [.9, 0, 0], legR: [.1, 0, .05], shinR: [.7, 0, 0], armL: [-.5, 0, -.4], foreL: [-1, 0, 0], armR: [-.3, 0, .4], drop: .12 }],
    [1, RUN_FROM]]), 0),
  hoodSlide: cyc(keys([[0, RUN_FROM],
    [.25, { spine: [.15, -.9, .9], head: [-.1, .5, -.4], armL: [-.9, 0, -1.1], foreL: [-.2, 0, 0], armR: [-1.2, 0, .5], foreR: [-1.2, 0, 0], legL: [-1.25, 0, .15], shinL: [.25, 0, 0], legR: [-1.15, 0, .3], shinR: [.4, 0, 0] }],
    [.7, { spine: [.1, -.7, .7], armL: [-.6, 0, -1.2], legL: [-1.1, 0, .1], legR: [-1.0, 0, .2] }],
    [.9, { spine: [.45, 0, 0], legL: [-.6, 0, -.05], shinL: [1.1, 0, 0], legR: [-.1, 0, .05], shinR: [.9, 0, 0], armL: [-.5, 0, -.3], foreL: [-1, 0, 0], armR: [-.4, 0, .3], drop: .14 }],
    [1, RUN_FROM]]), 0),
  mantle: cyc(keys([[0, RUN_FROM],
    [.2, { spine: [-.05, 0, 0], head: [-.2, 0, 0], armL: [-2.9, 0, -.2], foreL: [-.2, 0, 0], armR: [-2.9, 0, .2], foreR: [-.2, 0, 0], legL: [-.3, 0, 0], shinL: [.5, 0, 0], legR: [.1, 0, 0], shinR: [.4, 0, 0] }],
    [.45, { spine: [.85, 0, 0], head: [-.45, 0, 0], armL: [-1.3, 0, -.25], foreL: [-1.7, 0, 0], armR: [-1.3, 0, .25], foreR: [-1.7, 0, 0], legL: [-1.6, 0, 0], shinL: [2.1, 0, 0], legR: [-.3, 0, 0], shinR: [.9, 0, 0] }],
    [.7, { spine: [.6, 0, .25], armL: [-.5, 0, -.3], foreL: [-.2, 0, 0], armR: [-.6, 0, .3], foreR: [-.2, 0, 0], legL: [-1.4, 0, .4], shinL: [1.5, 0, 0], legR: [-1.2, 0, .5], shinR: [1.7, 0, 0] }],
    [.9, { spine: [.45, 0, 0], legL: [-1, 0, -.1], legR: [-1, 0, .1], shinL: [1.6, 0, 0], shinR: [1.6, 0, 0], footL: [-.5, 0, 0], footR: [-.5, 0, 0], armL: [-.6, 0, -.5], armR: [-.6, 0, .5], drop: .16 }],
    [1, RUN_FROM]]), 0),
  slideUnder: cyc(keys([[0, RUN_FROM],
    [.25, { hips: [-1.05, 0, 0], spine: [.55, 0, 0], head: [-.25, 0, 0], legL: [-.15, 0, 0], shinL: [.1, 0, 0], legR: [-.6, 0, .1], shinR: [1.4, 0, 0], armL: [.6, 0, -.4], foreL: [-.4, 0, 0], armR: [-.6, 0, .5], foreR: [-1, 0, 0], drop: .62 }],
    [.7, { hips: [-1.0, 0, 0], drop: .6 }],
    [.9, { hips: [-.2, 0, 0], spine: [.5, 0, 0], legL: [-1, 0, 0], shinL: [1.6, 0, 0], legR: [-.2, 0, 0], shinR: [1.2, 0, 0], drop: .3 }],
    [1, { ...RUN_FROM, hips: [0, 0, 0], drop: 0 }]]), 0),
  // between cars (gs.city Hijack): the leap across, arms out for the other car's roof; lying on its roof holding on
  // (at goes round as it is shaken); feet first in through its window
  carLeap: cyc(keys([[0, { spine: [.3, 0, 0], legL: [-1.2, 0, 0], shinL: [1.6, 0, 0], legR: [-1.0, 0, 0], shinR: [1.5, 0, 0], armL: [-.4, 0, -.3], armR: [-.4, 0, .3], drop: .35 }],
    [.35, { spine: [.2, 0, 0], head: [-.3, 0, 0], armL: [-2.6, 0, -.5], foreL: [-.1, 0, 0], armR: [-2.6, 0, .5], foreR: [-.1, 0, 0], legL: [.3, 0, 0], shinL: [.5, 0, 0], legR: [.5, 0, 0], shinR: [.7, 0, 0], drop: 0 }],
    [.8, { spine: [.7, 0, 0], armL: [-1.8, 0, -.7], armR: [-1.8, 0, .7], legL: [-.6, 0, .1], shinL: [1.2, 0, 0], legR: [-.4, 0, -.1], shinR: [1.0, 0, 0] }],
    [1, { hips: [-1.45, 0, 0], spine: [-.1, 0, 0], head: [.3, 0, 0], armL: [-2.8, 0, -.6], foreL: [-.3, 0, 0], armR: [-2.8, 0, .6], foreR: [-.3, 0, 0], legL: [.1, 0, .1], legR: [.1, 0, -.1], shinL: [.2, 0, 0], shinR: [.2, 0, 0], drop: .55 }]]), 0),
  roofHold: cyc(keys([[0, { hips: [-1.45, 0, 0], spine: [-.1, 0, 0], head: [.35, 0, 0], armL: [-2.8, 0, -.6], foreL: [-.3, 0, 0], armR: [-2.8, 0, .6], foreR: [-.3, 0, 0], legL: [.1, 0, .15], legR: [.1, 0, -.15], shinL: [.2, 0, 0], shinR: [.2, 0, 0], drop: .55 }],
    [.5, { spine: [-.1, .2, .15], armL: [-2.6, 0, -.8], armR: [-2.9, 0, .4], legL: [.15, 0, .45], legR: [.05, 0, -.4] }],
    [1, { spine: [-.1, 0, 0], armL: [-2.8, 0, -.6], armR: [-2.8, 0, .6], legL: [.1, 0, .15], legR: [.1, 0, -.15] }]], { loop: true }), 0),
  swingIn: cyc(keys([[0, { hips: [-1.45, 0, 0], spine: [-.1, 0, 0], armL: [-2.8, 0, -.6], armR: [-2.8, 0, .6], legL: [.1, 0, .15], legR: [.1, 0, -.15], drop: .55 }],
    [.4, { hips: [-.6, 0, .4], spine: [.2, 0, 0], armL: [-2.4, 0, -.4], foreL: [-.6, 0, 0], armR: [-2.4, 0, .4], foreR: [-.6, 0, 0], legL: [-1.4, 0, .2], shinL: [.3, 0, 0], legR: [-1.3, 0, -.2], shinR: [.4, 0, 0], drop: .4 }],
    [1, { hips: [0, 0, 0], spine: [-.15, 0, 0], head: [0, 0, 0], armL: [-1.0, 0, -.1], foreL: [-.9, 0, 0], armR: [-1.0, 0, .1], foreR: [-.9, 0, 0], legL: [-1.5, 0, .1], shinL: [1.5, 0, 0], legR: [-1.5, 0, -.1], shinR: [1.5, 0, 0], drop: .5 }]]), 0),
  roll: cyc(keys([[0, { spine: [.45, 0, 0], legL: [-1, 0, -.1], legR: [-1, 0, .1], shinL: [1.6, 0, 0], shinR: [1.6, 0, 0], armL: [-.6, 0, -.5], armR: [-.6, 0, .5], drop: .2 }],
    [.25, { hips: [1.6, 0, 0], spine: [.9, 0, 0], head: [-.6, 0, 0], legL: [-2, 0, 0], shinL: [2.3, 0, 0], legR: [-2, 0, 0], shinR: [2.3, 0, 0], armL: [-1.2, 0, -.3], foreL: [-1.6, 0, 0], armR: [-1.2, 0, .3], foreR: [-1.6, 0, 0], drop: .75 }],
    [.5, { hips: [3.14, 0, 0], drop: .9 }], [.75, { hips: [4.7, 0, 0], drop: .6 }],
    [1, { ...RUN_FROM, hips: [6.283, 0, 0], drop: 0 }]]), 0),
});
// Armed (gs.fight BLADES, AXES, SPEARS, STAVES; a sword, an axe or a mace in the right hand, a shield on the left arm, or
// nothing in it). The guard: the blade up and forward, the shield (or the empty hand) out in front, side on, the left foot forward.
const LEGS = { legL: [-.32, 0, .08], shinL: [.32, 0, 0], footL: [0, 0, 0], legR: [.22, 0, -.08], shinR: [.34, 0, 0], footR: [-.1, 0, 0] };
const ARMED = { spine: [.1, -.3, 0], head: [-.05, .25, 0], armR: [-.4, 0, .25], foreR: [-1.25, 0, 0], handR: [.75, 0, 0], armL: [-.75, 0, -.15], foreL: [-1.0, 0, 0], handL: [0, 0, 0], ...LEGS, drop: .04 };
// a blow: from the guard to the wind-up, through the strike (from at the active frames' start to the end of them) and back
const cut = (f, wind, from, to, rec = null) => keys([[0, ARMED], [f[0] * .62, wind], [f[0], from], [f[1], to], ...(rec ? [[f[1] + (1 - f[1]) * .45, rec]] : []), [1, ARMED]]);
const SPEAR = { spine: [.12, -.55, 0], head: [-.05, .5, 0], armR: [-.05, .4, .8], foreR: [-1.4, 0, 0], handR: [1.05, 0, 0], armL: [-.85, 0, -.1], foreL: [-.55, 0, 0], handL: [0, 0, 0], ...LEGS, drop: .05 };
const jab = (f, wind, from, to) => keys([[0, SPEAR], [f[0] * .62, wind], [f[0], from], [f[1], to], [1, SPEAR]]);
Object.assign(POSES, {
  armed: cyc(p => { const k = S(p * TAU) * .012, { drop, ...j } = ARMED; return P({ ...j, spine: [.1 + k, -.3, 0] }, drop + k); }, 0),
  // the shield up in front, the blade back over it ready to come round
  shieldUp: cyc(p => { const k = S(p * TAU) * .01, { drop, ...j } = ARMED; return P({ ...j, spine: [.16 + k, -.35, 0], head: [.02, .3, 0], armL: [-1.15, 0, -.05], foreL: [-.75, 0, 0], armR: [-.6, 0, .45], foreR: [-1.6, 0, 0], handR: [.55, 0, 0] }, drop + .02 + k); }, 0),
  // one-handed: across from the right, back from the left, down from overhead, a thrust, a cut at the legs. The blade runs on
  // from the forearm (the wrist cocked), its edge leading (the forearm turned), and the arm sweeps it round with the body.
  slash: cyc(cut(fr(8, 4, 12), { spine: [.05, -.7, 0], head: [0, .6, 0], armR: [-1.4, 0, -1.0], foreR: [-.7, 1.5, 0], handR: [1.0, 0, 0] },
    { spine: [.12, -.15, 0], head: [0, .2, 0], armR: [-1.45, 0, -.45], foreR: [-.15, 1.5, 0], handR: [1.4, 0, 0], legR: [.32, 0, -.08] },
    { spine: [.18, .5, 0], head: [0, -.35, 0], armR: [-1.4, 0, .7], foreR: [-.2, 1.5, 0], handR: [1.4, 0, 0], legR: [.3, -.3, -.08] },
    { spine: [.14, .3, 0], armR: [-1.0, 0, .6], foreR: [-.9, .8, 0], handR: [1.0, 0, 0] }), 0),
  cutBack: cyc(cut(fr(7, 4, 14), { spine: [.15, .55, 0], head: [0, -.35, 0], armR: [-1.5, 0, .9], foreR: [-1.1, 1.5, 0], handR: [1.0, 0, 0] },
    { spine: [.14, .3, 0], head: [0, -.1, 0], armR: [-1.45, 0, .5], foreR: [-.2, 1.5, 0], handR: [1.4, 0, 0] },
    { spine: [.1, -.45, 0], head: [0, .45, 0], armR: [-1.4, 0, -.8], foreR: [-.2, 1.5, 0], handR: [1.4, 0, 0] },
    { spine: [.1, -.35, 0], armR: [-.9, 0, -.4], foreR: [-1.0, .8, 0], handR: [1.0, 0, 0] }), 0),
  chop: cyc(cut(fr(13, 4, 20), { spine: [-.12, -.2, 0], head: [-.15, .2, 0], armR: [-2.9, 0, .2], foreR: [-1.4, 0, 0], handR: [.6, 0, 0], drop: .02 },
    { spine: [.25, -.2, 0], armR: [-2.0, 0, .1], foreR: [-.2, 0, 0], handR: [1.2, 0, 0], legL: [-.5, 0, .08], shinL: [.55, 0, 0] },
    { spine: [.45, -.2, 0], head: [.1, .2, 0], armR: [-1.15, 0, .1], foreR: [-.1, 0, 0], handR: [.9, 0, 0], legL: [-.55, 0, .08], shinL: [.7, 0, 0], drop: .09 }), 0),
  thrust: cyc(cut(fr(10, 3, 16), { spine: [.05, -.55, 0], head: [0, .5, 0], armR: [.2, 0, .3], foreR: [-1.55, 0, 0], handR: [1.5, 0, 0], legR: [.35, 0, -.08] },
    { spine: [.2, .15, 0], head: [-.05, -.1, 0], armR: [-1.4, 0, .05], foreR: [-.1, 0, 0], handR: [.95, 0, 0], legL: [-.7, 0, .08], shinL: [.75, 0, 0], legR: [.4, 0, -.08], shinR: [.1, 0, 0], drop: .1 },
    { spine: [.24, .2, 0], armR: [-1.5, 0, 0], foreR: [-.05, 0, 0], handR: [.95, 0, 0], legL: [-.75, 0, .08], shinL: [.8, 0, 0], drop: .12 }), 0),
  lowCut: cyc(cut(fr(9, 4, 16), { spine: [.3, -.7, 0], armR: [-.9, 0, -1.0], foreR: [-.9, 1.5, 0], handR: [1.0, 0, 0], drop: .08 },
    { spine: [.55, -.1, 0], head: [-.3, .1, 0], armR: [-.7, 0, -.55], foreR: [-.2, 1.5, 0], handR: [1.4, 0, 0], legL: [-.8, 0, .1], shinL: [1.0, 0, 0], drop: .16 },
    { spine: [.6, .55, 0], head: [-.3, -.3, 0], armR: [-.75, 0, .6], foreR: [-.2, 1.5, 0], handR: [1.4, 0, 0], legL: [-.85, 0, .1], shinL: [1.1, 0, 0], drop: .18 }), 0),
  // the shield driven forward into them, the shoulder behind it
  bash: cyc(cut(fr(6, 4, 14), { spine: [.05, -.6, 0], armL: [-.9, 0, -.15], foreL: [-1.3, 0, 0] },
    { spine: [.3, .25, 0], armL: [-1.45, 0, -.1], foreL: [-.35, 0, 0], legL: [-.7, 0, .08], shinL: [.7, 0, 0], drop: .1 },
    { spine: [.32, .3, 0], armL: [-1.5, 0, -.1], foreL: [-.25, 0, 0], legL: [-.72, 0, .08], shinL: [.72, 0, 0], drop: .1 }), 0),
  // an axe's beard hooked over the guard and pulled down and back
  axeHook: cyc(cut(fr(9, 4, 16), { spine: [.1, -.4, 0], armR: [-2.2, 0, .4], foreR: [-1.0, 0, 0], handR: [.3, 0, 0] },
    { spine: [.2, .1, 0], armR: [-1.7, 0, .1], foreR: [-.5, 0, 0], handR: [.6, 0, 0] },
    { spine: [.05, -.5, 0], armR: [-.6, 0, .3], foreR: [-1.3, 0, 0], handR: [.6, 0, 0], legR: [.45, 0, -.08], legL: [-.15, 0, .08] }), 0),
  // a spear (or a staff's end) in both hands: the right hand back by the hip, the left forward along the shaft
  spearGuard: cyc(p => { const k = S(p * TAU) * .012, { drop, ...j } = SPEAR; return P({ ...j, spine: [.12 + k, -.55, 0] }, drop + k); }, 0),
  spearThrust: cyc(jab(fr(7, 3, 12), { spine: [.05, -.75, 0], armR: [.4, .4, .9], foreR: [-1.3, 0, 0], legR: [.35, 0, -.08] },
    { spine: [.2, -.35, 0], armR: [-.6, .35, .6], foreR: [-.8, 0, 0], handR: [.7, 0, 0], legL: [-.6, 0, .08], shinL: [.6, 0, 0], drop: .09 },
    { spine: [.22, -.3, 0], armR: [-.75, .3, .55], foreR: [-.6, 0, 0], handR: [.6, 0, 0], legL: [-.65, 0, .08], shinL: [.65, 0, 0], drop: .1 }), 0),
  spearLunge: cyc(jab(fr(13, 4, 20), { spine: [-.05, -.85, 0], armR: [.5, .4, 1.0], foreR: [-1.5, 0, 0], legR: [.4, 0, -.08], drop: .02 },
    { spine: [.3, -.2, 0], head: [-.15, .2, 0], armR: [-1.0, .3, .45], foreR: [-.35, 0, 0], legL: [-1.0, 0, .1], shinL: [1.0, 0, 0], legR: [.55, 0, -.08], shinR: [.1, 0, 0], drop: .18 },
    { spine: [.32, -.15, 0], armR: [-1.1, .3, .4], foreR: [-.25, 0, 0], legL: [-1.05, 0, .1], shinL: [1.05, 0, 0], legR: [.58, 0, -.08], shinR: [.1, 0, 0], drop: .2 }), 0),
  spearSweep: cyc(jab(fr(10, 4, 20), { spine: [.3, -1.0, 0], armR: [.2, 0, .2], foreR: [-1.0, 1.5, 0], handR: [1.2, 0, 0], drop: .1 },
    { spine: [.5, -.4, 0], head: [-.3, .3, 0], armR: [-.5, 0, -.4], foreR: [-.4, 1.5, 0], handR: [1.4, 0, 0], legL: [-.8, 0, .1], shinL: [1.0, 0, 0], drop: .2 },
    { spine: [.5, .4, 0], head: [-.3, -.3, 0], armR: [-.6, 0, .6], foreR: [-.4, 1.5, 0], handR: [1.4, 0, 0], legL: [-.85, 0, .1], shinL: [1.05, 0, 0], drop: .2 }), 0),
  // a bow in the left hand: held low and ready, then drawn (at: how far, 0..1): side on, the bow arm out towards the mark (the
  // body's forward), the right hand drawing the string back to the jaw, the head turned to look along the arrow
  bowReady: cyc(p => P({ spine: [.06 + S(p * TAU) * .01, -.2, 0], head: [0, .2, 0], armL: [-.45, 0, -.15], foreL: [-.45, 0, 0], handL: [0, 0, 0], armR: [-.55, 0, .25], foreR: [-1.2, 0, 0], handR: [0, 0, 0], legL: [-.15, 0, .1], legR: [.12, 0, -.06], shinL: [.1, 0, 0], shinR: [.12, 0, 0] }), 0),
  bowDraw: cyc(keys([[0, { hips: [0, -1.2, 0], spine: [.04, -.37, 0], head: [0, 1.45, 0], armL: [-1.57, 0, 1.57], foreL: [0, 0, 0], handL: [0, 0, 0], armR: [-1.4, 0, 1.15], foreR: [-.35, 0, 0], handR: [0, 0, 0], legL: [-.1, 0, .14], legR: [.1, 0, -.12], shinL: [.1, 0, 0], shinR: [.1, 0, 0] }],
    [.5, { armR: [-.8, 0, -.4], foreR: [-1.9, 0, 0] }],
    [1, { armR: [0, 0, -1.57], foreR: [-2.6, 0, 0] }]]), 0),
});
// In the water (gs.climb Swimmer): treading water upright (arms sculling out to the sides, legs turning), the front crawl lying
// face down at the surface (hips turned through a quarter, the body rolling with each stroke, legs fluttering), swimming under
// (a breaststroke, level, head down or head up) and pulling out onto an edge (rig.play('climbOut', { at })). Wading is a walk
// with the arms up out of the water.
const crawl = p => {
  const a = p * TAU, s = S(a), fl = S(a * 3), arm = b => { const c = Math.cos(b), up = Math.max(0, -S(b)); return [[-1.6 - 1.45 * c, 0, -.45 * up], [-.25 - 1.3 * up, 0, 0]]; };
  const [aL, fL] = arm(a), [aR, fR] = arm(a + Math.PI);
  return P({ hips: [1.45, 0, 0], spine: [-.08, .3 * s, 0], head: [-.75, -.25 * s, 0], armL: aL, foreL: fL, armR: [aR[0], 0, -aR[2]], foreR: fR,
    legL: [.14 * fl - .05, 0, -.04], shinL: [.1 + .18 * Math.max(0, S(a * 3 + 1)), 0, 0], footL: [.9, 0, 0], legR: [-.14 * fl - .05, 0, .04], shinR: [.1 + .18 * Math.max(0, -S(a * 3 + 1)), 0, 0], footR: [.9, 0, 0] });
};
const breast = tilt => keys([
  [0, { hips: [tilt, 0, 0], spine: [-.1, 0, 0], head: [-.35 + (tilt - 1.45) * .3, 0, 0], armL: [-3.05, 0, -.1], foreL: [0, 0, 0], armR: [-3.05, 0, .1], foreR: [0, 0, 0], legL: [0, 0, -.06], shinL: [.05, 0, 0], footL: [.9, 0, 0], legR: [0, 0, .06], shinR: [.05, 0, 0], footR: [.9, 0, 0] }],
  [.3, { armL: [-2.3, -.3, -.9], foreL: [-.6, 0, 0], armR: [-2.3, .3, .9], foreR: [-.6, 0, 0] }],
  [.45, { armL: [-1.3, 0, -.25], foreL: [-1.9, 0, 0], armR: [-1.3, 0, .25], foreR: [-1.9, 0, 0], legL: [-.55, 0, -.35], shinL: [2.0, 0, 0], legR: [-.55, 0, .35], shinR: [2.0, 0, 0], footL: [-.2, 0, 0], footR: [-.2, 0, 0] }],
  [.65, { armL: [-2.7, 0, -.1], foreL: [-.5, 0, 0], armR: [-2.7, 0, .1], foreR: [-.5, 0, 0], legL: [-.1, 0, -.25], shinL: [.4, 0, 0], legR: [-.1, 0, .25], shinR: [.4, 0, 0], footL: [.6, 0, 0], footR: [.6, 0, 0] }],
  [1, { armL: [-3.05, 0, -.1], foreL: [0, 0, 0], armR: [-3.05, 0, .1], foreR: [0, 0, 0], legL: [0, 0, -.06], shinL: [.05, 0, 0], legR: [0, 0, .06], shinR: [.05, 0, 0], footL: [.9, 0, 0], footR: [.9, 0, 0] }],
], { loop: true });
Object.assign(POSES, {
  tread: cyc(p => { const s = S(p * TAU), c = Math.cos(p * TAU); return P({ spine: [.12, 0, 0], head: [-.12, 0, 0], armL: [-.45, .35 * s, -1.05], foreL: [-.55, 0, 0], armR: [-.45, -.35 * s, 1.05], foreR: [-.55, 0, 0],
    legL: [-.75 + .3 * s, 0, -.18], shinL: [1.35 + .35 * c, 0, 0], footL: [.35, 0, 0], legR: [-.75 - .3 * s, 0, .18], shinR: [1.35 - .35 * c, 0, 0], footR: [.35, 0, 0] }); }, 0),
  swim: cyc(crawl, .7),
  dive: cyc(breast(1.45), 0), diveDown: cyc(breast(2.25), 0), diveUp: cyc(breast(.75), 0),
  wade: cyc(p => { const s = S(p * TAU); return P({ spine: [.15, 0, 0], legL: [-.5 * s - .15, 0, 0], legR: [.5 * s - .15, 0, 0], shinL: [.25 + Math.max(0, .9 * S(p * TAU + 1.2)), 0, 0], shinR: [.25 + Math.max(0, -.9 * S(p * TAU + 1.2)), 0, 0],
    armL: [-.25 + .3 * s, 0, -.55], foreL: [-.7, 0, 0], armR: [-.25 - .3 * s, 0, .55], foreR: [-.7, 0, 0] }, .02); }, .6),
  climbOut: cyc(keys([
    [0, { spine: [.15, 0, 0], head: [-.2, 0, 0], armL: [-2.45, 0, .2], foreL: [-.35, 0, 0], armR: [-2.45, 0, -.2], foreR: [-.35, 0, 0], legL: [.15, 0, 0], shinL: [.4, 0, 0], legR: [.05, 0, 0], shinR: [.3, 0, 0], footL: [.5, 0, 0], footR: [.5, 0, 0] }],
    [.45, { spine: [.55, 0, 0], head: [-.4, 0, 0], armL: [-.35, 0, -.2], foreL: [-.15, 0, 0], armR: [-.35, 0, .2], foreR: [-.15, 0, 0], legL: [.1, 0, 0], shinL: [.2, 0, 0], legR: [.1, 0, 0], shinR: [.2, 0, 0] }],
    [.72, { spine: [.65, 0, 0], head: [-.45, 0, 0], armL: [-.6, 0, -.2], foreL: [-.3, 0, 0], armR: [-.6, 0, .2], foreR: [-.3, 0, 0], legR: [-1.75, 0, .05], shinR: [2.1, 0, 0], footR: [-.3, 0, 0], legL: [.1, 0, 0], shinL: [.3, 0, 0] }],
    [1, { spine: [.04, 0, 0], head: [0, 0, 0], armL: [0, 0, -.08], foreL: [-.15, 0, 0], armR: [0, 0, .08], foreR: [-.15, 0, 0], legL: [0, 0, 0], shinL: [0, 0, 0], legR: [0, 0, 0], shinR: [0, 0, 0], footL: [0, 0, 0], footR: [0, 0, 0] }],
  ]), 0),
});
const AIMED = new Set(['aim', 'carAimL', 'carAimR', 'carAimF']);   // upper poses the aim (up and down) and aimYaw turn
const TIMED = { tread: .7, dive: .55, diveDown: .55, diveUp: .55, guard: .6, armed: .6, shieldUp: .6, spearGuard: .6, bowReady: .25, idle: .25, aim: 0, wave: .8, hang: .35, swing: .3, cover: .2, downed: .25, fall: 2, coverHighL: .2, coverHighR: .2, coverLowL: .2, coverLowR: .2, blindOver: 1.2, blindSideL: 1.2, blindSideR: 1.2, drive: .2, ride: .25 };
// Gestures for conversations and cutscenes (Rob's RPG pick 1, 2026-11-15): each plays once and ends where it
// began, standing at ease (rig.play('nod'); rig.done when it is over). Upper body and head only move; the legs
// stand as at ease. Signs: a head's +x looks down, +y turns it to its own left, +z tips it to its left; arms as above.
const EASED = { hips: [0, 0, 0], spine: [.03, 0, 0], head: [0, 0, 0], armL: [0, 0, .06], foreL: [-.2, 0, 0], armR: [0, 0, -.06], foreR: [-.2, 0, 0], legL: [0, 0, 0], shinL: [.05, 0, 0], legR: [0, 0, 0], shinR: [.05, 0, 0] };
const once = (time, list) => ({ cycle: keys(list), rate: 0, time, once: true });
export const GESTURES = {
  // yes: the head down and up, twice, the second smaller
  nod: once(.9, [[0, EASED], [.2, { head: [.28, 0, 0] }], [.42, { head: [-.04, 0, 0] }], [.62, { head: [.2, 0, 0] }], [.82, { head: [0, 0, 0] }], [1, EASED]]),
  // no: the head turned from side to side, each turn smaller
  shake: once(1.1, [[0, EASED], [.16, { head: [.05, .34, 0] }], [.36, { head: [.05, -.3, 0] }], [.56, { head: [.05, .22, 0] }], [.76, { head: [.03, -.12, 0] }], [1, EASED]]),
  // a bow from the waist, a hand to the chest, held a moment (an upper arm turned in, +y on the right and -y on the left, brings the forearm across the body)
  bow: once(1.8, [[0, EASED], [.3, { spine: [.62, 0, 0], head: [.3, 0, 0], armR: [-.35, 1.0, .1], foreR: [-2.05, 0, 0], armL: [.05, 0, .1], foreL: [-.25, 0, 0] }], [.55, { spine: [.66, 0, 0], head: [.32, 0, 0] }], [.85, { spine: [.1, 0, 0], head: [.02, 0, 0], armR: [-.1, 0, -.02], foreR: [-.4, 0, 0] }], [1, EASED]]),
  // who knows: the shoulders up, the forearms out with the palms up, the head tipped
  shrug: once(1.3, [[0, EASED], [.3, { spine: [-.02, 0, 0], head: [.04, 0, .16], armL: [-.15, .2, .32], foreL: [-1.25, -.9, 0], armR: [-.15, -.2, -.32], foreR: [-1.25, .9, 0] }], [.6, { head: [.06, 0, .18] }], [1, EASED]]),
  // that way: the right arm out ahead and a little across, the head after it
  point: once(1.8, [[0, EASED], [.25, { spine: [.02, -.18, 0], head: [-.05, -.12, 0], armR: [-1.45, -.15, -.05], foreR: [-.08, 0, 0] }], [.7, { armR: [-1.42, -.15, -.05] }], [1, EASED]]),
  // hooray: both arms flung up, a pump, and down
  cheer: once(1.5, [[0, EASED], [.22, { spine: [-.14, 0, 0], head: [-.25, 0, 0], armL: [-2.75, 0, .45], foreL: [-.35, 0, 0], armR: [-2.75, 0, -.45], foreR: [-.35, 0, 0], drop: -.01 }], [.42, { armL: [-2.55, 0, .4], foreL: [-.9, 0, 0], armR: [-2.55, 0, -.4], foreR: [-.9, 0, 0], drop: .015 }], [.62, { armL: [-2.85, 0, .45], foreL: [-.25, 0, 0], armR: [-2.85, 0, -.45], foreR: [-.25, 0, 0], drop: -.01 }], [1, { ...EASED, drop: 0 }]]),
  // a laugh: thrown back, then doubled up a little with a hand to the belly, the shoulders shaking
  laugh: once(1.6, [[0, EASED], [.18, { spine: [-.16, 0, 0], head: [-.3, 0, 0] }], [.4, { spine: [.24, 0, 0], head: [.12, 0, 0], armL: [-.2, -1.1, -.1], foreL: [-1.65, 0, 0] }], [.5, { spine: [.18, 0, 0] }], [.6, { spine: [.26, 0, 0] }], [.7, { spine: [.17, 0, 0] }], [1, EASED]]),
  // thinking: a hand to the chin, the head down a touch, the other arm across the waist
  think: once(2.4, [[0, EASED], [.25, { head: [.14, .1, 0], armR: [-.65, .55, .15], foreR: [-2.45, 0, 0], armL: [-.15, -1.2, -.1], foreL: [-1.75, 0, 0] }], [.75, { head: [.18, .14, 0] }], [1, EASED]]),
  // come here: the right forearm up and the hand drawn in, twice
  beckon: once(1.4, [[0, EASED], [.2, { armR: [-1.0, 0, -.12], foreR: [-.5, 0, 0], head: [.04, 0, -.05] }], [.38, { foreR: [-1.7, 0, 0] }], [.55, { foreR: [-.6, 0, 0] }], [.72, { foreR: [-1.7, 0, 0] }], [1, EASED]]),
};

// ---- smooth curves and key poses
// A curve through [when, value] points that never swings past a point (so a knee can't bend backwards
// between two keys). loop: the end joins the start (when runs 0..1). Otherwise it eases out of the first
// point and into the last.
function spline(pts, loop = false) {
  if (pts.every(q => q[1] === pts[0][1])) { const v = pts[0][1]; return () => v; }
  let P = pts.slice().sort((a, b) => a[0] - b[0]);
  if (loop) { const n = P.length; P = [[P[n - 2 < 0 ? 0 : n - 2][0] - 1, P[n - 2 < 0 ? 0 : n - 2][1]], [P[n - 1][0] - 1, P[n - 1][1]], ...P, [P[0][0] + 1, P[0][1]], [P[1 % n][0] + 1, P[1 % n][1]]]; }
  const n = P.length, T = P.map(q => q[0]), V = P.map(q => q[1]), M = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const h0 = T[i] - T[i - 1], h1 = T[i + 1] - T[i]; if (h0 <= 0 || h1 <= 0) continue;
    const d0 = (V[i] - V[i - 1]) / h0, d1 = (V[i + 1] - V[i]) / h1;
    if (d0 * d1 > 0) { const w1 = 2 * h1 + h0, w2 = h1 + 2 * h0; M[i] = (w1 + w2) / (w1 / d0 + w2 / d1); }
  }
  return x => {
    if (loop) x -= Math.floor(x);
    if (x <= T[0]) return V[0]; if (x >= T[n - 1]) return V[n - 1];
    let i = 0; while (T[i + 1] < x) i++;
    const h = T[i + 1] - T[i], t = (x - T[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * V[i] + (t3 - 2 * t2 + t) * h * M[i] + (-2 * t3 + 3 * t2) * V[i + 1] + (t3 - t2) * h * M[i + 1];
  };
}
/**
 * A pose that moves through key poses, for rig.add(): keys([[0, { spine: [.2, 0, 0] }], [.4, { spine: [.6, 0, 0],
 * armL: [-1, 0, 0], drop: .1 }], [1, { ... }]]). Each key is [when (0..1), { joint: [x, y, z], drop, shift }]; a key
 * names only what changes (a joint it leaves out stays where the key before left it). Joints glide through
 * the keys on smooth curves that never overshoot. loop: true joins the end to the start (a cycle).
 *   rig.add('vault', keys([...]), { time: 1.2, once: true }); rig.play('vault');   // by the clock, then holds
 *   rig.add('climb', keys([...], { loop: true })); rig.play('climb', { at: rungs % 1 });   // driven by the game
 */
export function keys(list, { loop = false } = {}) {
  const Z = [0, 0, 0], K = [], held = {}; let drop = 0, shift = Z;
  for (const [t, p] of list.slice().sort((a, b) => a[0] - b[0])) {
    const src = p.j || p; for (const k in src) if (k !== 'drop' && k !== 'shift' && k !== 'j') held[k] = src[k];
    if (p.drop != null) drop = p.drop; if (p.shift) shift = p.shift;
    K.push({ t, j: { ...held }, drop, shift });
  }
  const names = Object.keys(held), ch = names.map(n => [0, 1, 2].map(i => spline(K.map(k => [k.t, (k.j[n] || Z)[i]]), loop)));
  const dr = spline(K.map(k => [k.t, k.drop]), loop), moved = K.some(k => k.shift !== Z), sh = moved ? [0, 1, 2].map(i => spline(K.map(k => [k.t, k.shift[i]]), loop)) : null;
  return ph => {
    const j = {}; for (let n = 0; n < names.length; n++) j[names[n]] = [ch[n][0](ph), ch[n][1](ph), ch[n][2](ph)];
    return { j, drop: dr(ph), shift: sh ? [sh[0](ph), sh[1](ph), sh[2](ph)] : undefined };
  };
}
const table = (f, n = 72) => { const T = new Float32Array(n + 1); for (let i = 0; i <= n; i++) T[i] = f(i / n); return p => { const x = (p - Math.floor(p)) * n, i = x | 0; return T[i] + (T[i + 1] - T[i]) * (x - i); }; };

// ---- lifelike gaits: how a person really walks and runs, from a few numbers
// A gait is drawn by where the feet go, and the legs are bent to put them there (so a planted foot
// never slides): one leg's cycle starts as its heel strikes the ground `reach` metres ahead of the hips (0),
// the ground carries the foot back under the body for the `stance` share of the cycle (`stride` metres
// to a whole cycle), it pushes off from the toes and swings forward, lifted `lift`, to strike again (1).
// The other leg is half a cycle behind. foot: the way the foot points through the cycle (0 flat, positive
// toes down): it lands on the heel, lies flat, rolls onto the ball. The pelvis turns with the leading leg
// (yaw) and dips on the swinging side (list), the shoulders turn the other way (twist), the arms swing
// against the legs, and the body rises and falls twice a stride (drop, bob, bobAt). In a run the knee
// drives the foot through high (carry, carryAt) and the legs fling less far out behind and in front (trail, pull).
const LEG = [.435, .435, .955, .085, .06, .13, .094];   // thigh, shin, the hip joint's height, the ankle's, heel and ball from the ankle, the hip joint out from the middle
const put = (o, x, y, z) => { o[0] = x; o[1] = y; o[2] = z; return o; };
function gait(g) {
  const { stride, stance, reach, lift = .1, liftAt = .5, carry = 0, carryAt = .72, pull = 1, trail = 1, yaw = 0, list = 0, lean = 0, twist = 1, arm = 0, armMid = 0, elbow = .3, elbowSwing = 0, armIn = 0, armOut = 0, drop = 0, bob = 0, bobAt = 0, side = 0, nod = 0, crouch = 0, head = .7, wrist = .7 } = g;
  const [L1, L2, HJ, AH, HEEL, BALL, HX] = LEG, footW = spline(g.foot, true);
  // the ankle of a foot whose heel would lie at heelZ, pointing th: it stands on its heel (toes up) or on the ball of the foot (heel up)
  const plant = (heelZ, th) => th <= 0 ? [heelZ + HEEL * Math.cos(th) + AH * Math.sin(th), AH * Math.cos(th) - HEEL * Math.sin(th)] : [heelZ + HEEL + BALL - BALL * Math.cos(th) + AH * Math.sin(th), AH * Math.cos(th) + BALL * Math.sin(th)];
  const off = plant(reach - stride * stance, footW(stance)), on = plant(reach, footW(0)), m = -stride * (1 - stance);
  const ankle = ph => {
    ph -= Math.floor(ph);
    if (ph < stance) return plant(reach - stride * ph, footW(ph));
    const u = (ph - stance) / (1 - stance), u2 = u * u, u3 = u2 * u, e = u2 * (3 - 2 * u), c0 = 2 * carryAt - 1, kd = carry && u > c0 ? S(Math.PI * (u - c0) / (1 - c0)) : 0;
    // (the lift peaks liftAt of the way through the swing; a runner's foot then comes through high under a driven knee,
    // carry; it leaves the ground and reaches it again moving back with it, or a share of that, trail and pull: less
    // of a leg flung out behind and of a reach out in front)
    return [(2 * u3 - 3 * u2 + 1) * off[0] + (u3 - 2 * u2 + u) * m * trail + (3 * u2 - 2 * u3) * on[0] + (u3 - u2) * m * pull, off[1] + (on[1] - off[1]) * e + lift * S(Math.PI * Math.pow(u, Math.log(.5) / Math.log(liftAt))) + carry * kd * kd];
  };
  // the leg bent to reach it: the thigh's and the knee's angles through the cycle, worked out once
  const leg = k => table(p => {
    const a = p * TAU, [z, y] = ankle(p), hipY = HJ - (drop + bob * Math.cos(2 * a - bobAt)) * 1.8 + HX * list * S(a + .6), hipZ = HX * yaw * Math.cos(a);
    const dz = z - hipZ, dy = hipY - y, d = Math.min(L1 + L2 - .003, hyp(dz, dy)), al = Math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)), kn = Math.PI - Math.acos((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2));
    return k ? kn : -(Math.atan2(dz, dy) + al);
  });
  const thigh = leg(0), knee = leg(1), foot = table(footW);
  // the toes lie flat while the heel comes up off them, and straighten once the foot is in the air
  const toes = table(p => Math.min(1.1, Math.max(0, footW(p))) * (p < stance ? 1 : 1 - sstep(0, .3, (p - stance) / (1 - stance))));
  // (one answer, written over each time: Rig.update reads a sample straight into its own mix before it asks for another,
  // so a walk or a run makes no new lists a frame for each person who is walking. The pose's cycle() is a copy of it,
  // yours to keep: gaitOf)
  const R = { j: {}, drop: 0, shift: undefined }, J = R.j, SH = [0, 0, 0];
  for (const k of ['hips', 'spine', 'head', 'legL', 'shinL', 'footL', 'toeL', 'legR', 'shinR', 'footR', 'toeR', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR']) J[k] = [0, 0, 0];
  return p => {
    // (a person's own walk: how much the arms swing, each side's, how far the hips turn and sway and the shoulders against them, the rise
    // and fall, the arms out and bent, the toes out and the feet apart: manner.js)
    const M = MAN?.g, kA = M ? M.arm : 1, kH = M ? M.hips : 1, kT = M ? M.twist : 1, kB = M ? M.bob : 1, aO = M ? M.out : 0, eB = M ? M.elbow : 0, toe = M ? M.toe : 0, wd = M ? M.wide : 0, aL = M ? M.armL * kA : 1, aR = M ? M.armR * kA : 1;
    const a = p * TAU, c = Math.cos(a), hy = -yaw * kH * c, hz = list * kH * S(a + .6), pr = p + .5;
    const tl = thigh(p), tr = thigh(pr), kl = knee(p), kr = knee(pr), sw = Math.cos(a + .25);   // the arms trail the legs a touch
    put(J.hips, crouch, hy, hz);
    put(J.spine, lean, -hy * (1 + twist * kT), -hz * .8);
    put(J.head, -(lean + crouch) * head + nod * S(a * 2), hy * twist * kT * .8, -hz * .2);
    put(J.legL, tl - crouch, -hy + toe, -hz + wd); put(J.shinL, kl, 0, 0); put(J.footL, Math.max(-.7, Math.min(1.2, foot(p) - tl - kl)), 0, 0); put(J.toeL, -toes(p), 0, 0);
    put(J.legR, tr - crouch, -hy - toe, -hz - wd); put(J.shinR, kr, 0, 0); put(J.footR, Math.max(-.7, Math.min(1.2, foot(pr) - tr - kr)), 0, 0); put(J.toeR, -toes(pr), 0, 0);
    put(J.armL, armMid + arm * aL * sw, -armIn, armOut + aO); put(J.foreL, -(elbow + eB - elbowSwing * aL * sw), -wrist * .5, 0); put(J.handL, -.12, -wrist * .5, 0);
    put(J.armR, armMid - arm * aR * sw, armIn, -armOut - aO); put(J.foreR, -(elbow + eB + elbowSwing * aR * sw), wrist * .5, 0); put(J.handR, -.12, wrist * .5, 0);
    R.drop = drop + bob * kB * Math.cos(2 * a - bobAt); R.shift = side ? put(SH, side * kH * S(a + .6), 0, 0) : undefined;
    return R;
  };
}
// standing easy: breathing, the weight on one leg and then the other, a look about
const IDLE = { j: {}, drop: 0, shift: [0, 0, 0] };   // (one answer, written over each time, as gait()'s; LIFELIKE.idle.cycle copies it)
for (const k of ['hips', 'spine', 'head', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR', 'armL', 'armR', 'foreL', 'foreR', 'handL', 'handR']) IDLE.j[k] = [0, 0, 0];
const idleInto = p => {
  const a = p * TAU, br = S(a * 3), w = S(a), look = S(a + 1.1) * .5 + S(a * 2 + .4) * .5, J = IDLE.j;
  put(J.hips, 0, .04 * w, .035 * w); put(J.spine, .03 + .012 * br, -.03 * w, -.03 * w); put(J.head, -.02 - .008 * br, .16 * look, -.01 * w);
  // (the toes a little out; the arms hang close, out only by what the body's Manner adds for heavy or muscled builds, and the
  //  elbows bend a little, so the hands rest beside the thighs: held further out, people stood like shop dummies)
  put(J.legL, -.03 - .04 * Math.max(0, -w), .1, -.035 * w + .03); put(J.shinL, .06 + .16 * Math.max(0, -w), 0, 0); put(J.footL, -.03 - .12 * Math.max(0, -w), 0, 0);
  put(J.legR, -.03 - .04 * Math.max(0, w), -.1, -.035 * w - .03); put(J.shinR, .06 + .16 * Math.max(0, w), 0, 0); put(J.footR, -.03 - .12 * Math.max(0, w), 0, 0);
  put(J.armL, .03 + .01 * br, 0, .025); put(J.armR, .03 + .01 * br, 0, -.025); put(J.foreL, -.3, -.35, 0); put(J.foreR, -.3, .35, 0); put(J.handL, -.15, -.35, 0); put(J.handR, -.15, .35, 0);
  IDLE.drop = .004 + .003 * Math.abs(w); put(IDLE.shift, .022 * w, 0, 0);
  return IDLE;
};
/**
 * Lifelike motion for a figure with feet and hands (gs.models.human people move with it): idle, walk, jog,
 * run, sprint and sneak with a turning pelvis, shoulders that counter it, arms that swing from the
 * shoulder and feet that land on the heel and push off from the toes. For your own rig:
 * new Rig(parts, { poses: LIFELIKE, weight: 1 }). Speeds they suit (m/s): walk 1.4, jog 3.4, run 5.6, sprint 7.5,
 * sneak 1: rig.blend({ idle: 0, walk: 1.4, jog: 3.4, run: 5.6 }, speed) moves between them in step.
 */
// a pose's answer copied out of the one a reused sampler writes over (sample: what Rig.update asks, nothing made)
const kept = s => { const j = {}; for (const k in s.j) j[k] = s.j[k].slice(); return { j, drop: s.drop, shift: s.shift ? s.shift.slice() : undefined }; };
const gaitOf = g => { const into = gait(g); return { ...cyc(p => kept(into(p)), 1 / g.stride), sample: into, stance: g.stance, ground: true }; };
const idleLife = p => kept(idleInto(p));   // (ground: the feet stand on the ground, so they can be kept where they are put down: stride.js)
export const LIFELIKE = {
  idle: { cycle: idleLife, sample: idleInto, rate: 0, time: 9, ground: true },
  walk: gaitOf({ stride: 1.36, stance: .62, reach: .3, lift: .075, liftAt: .4,
    foot: [[0, -.3], [.1, 0], [.42, 0], [.52, .3], [.62, .8], [.72, .5], [.84, -.05], [.94, -.3]],
    yaw: .075, list: .05, lean: .045, twist: 1, arm: .36, armMid: .02, elbow: .26, elbowSwing: .13, armOut: .045, drop: .015, bob: .012, bobAt: 0, side: .02, nod: .01 }),
  jog: gaitOf({ stride: 2.35, stance: .36, reach: .2, lift: .15, liftAt: .35, carry: .03, pull: .6, trail: .6,
    foot: [[0, -.1], [.07, .03], [.23, .05], [.36, .95], [.48, 1], [.7, .4], [.9, -.08]],
    yaw: .1, list: .05, lean: .17, twist: 1.15, arm: .42, armMid: .16, elbow: 1.5, elbowSwing: .25, armIn: .1, armOut: .1, drop: .04, bob: .018, bobAt: 2.3, nod: .012 }),
  // (a runner's foot is on the ground for under a metre: a longer reach than the leg has is a leg flung out straight)
  run: gaitOf({ stride: 3.4, stance: .25, reach: .19, lift: .28, liftAt: .3, carry: .06, pull: .5, trail: .45,
    foot: [[0, 0], [.05, .05], [.16, .1], [.25, 1], [.36, 1.2], [.65, .45], [.9, 0]],
    yaw: .13, list: .055, lean: .24, twist: 1.2, arm: .55, armMid: .25, elbow: 1.65, elbowSwing: .3, armIn: .12, armOut: .12, drop: .03, bob: .02, bobAt: 1.9, nod: .015 }),
  sprint: gaitOf({ stride: 4.3, stance: .21, reach: .2, lift: .34, liftAt: .28, carry: .1, pull: .45, trail: .45,
    foot: [[0, .15], [.05, .15], [.14, .2], [.21, 1.05], [.36, 1.2], [.65, .5], [.9, .15]],
    yaw: .15, list: .06, lean: .36, twist: 1.25, arm: .8, armMid: .2, elbow: 1.7, elbowSwing: .35, armIn: .12, armOut: .13, drop: .034, bob: .022, bobAt: 1.8, nod: .016 }),
  sneak: gaitOf({ stride: 1.0, stance: .66, reach: .26, lift: .09, liftAt: .45,
    foot: [[0, .05], [.1, 0], [.5, 0], [.58, .35], [.66, .7], [.78, .4], [.9, .12]],
    yaw: .06, list: .04, lean: .34, crouch: .1, twist: .8, arm: .16, armMid: -.25, elbow: 1.0, elbowSwing: .08, armOut: .08, drop: .17, bob: .006, bobAt: 0, side: .02, head: .8 }),
};

// how much of a pose stands on the ground (for the feet that keep their place: stride.js), added up over the layers and a blend
const GROUND = { g: 0, gw: 0, st: 0, len: 0, ph: 0, best: 0 };
const grounded = (d, w, phase) => { if (!d?.ground || w <= 0) return; const G = GROUND; G.g += w; if (d.rate) { G.gw += w; G.st += w * (d.stance ?? .6); G.len += w / d.rate; if (w > G.best) { G.best = w; G.ph = phase; } } };
/**
 * Joints hooked up to a character. parts: { hips, spine, head, armL, foreL, armR, foreR, legL, shinL,
 * legR, shinR } (any can be left out). fade: seconds to blend to a new pose. height: of the figure,
 * for how far the hips drop when crouching. joints: the names the poses turn, for a skeleton with other
 * joints than a person's (a creature's wings, tail and four legs: gs.models.creature). A pose may also say
 * how fast it runs when it doesn't follow the ground: { cycle, rate: 0, per: cycles a second }.
 * body: the object the game moves and turns (the character itself). With it, steps are really taken: in poses
 * that stand on the ground (the lifelike walks and runs and standing easy; your own with rig.add(name, fn,
 * { ground: true })) a foot stays where it was put down while the body goes on over it, footfalls follow the
 * way the body really goes, and a person turned or shifted while standing steps round to stand under himself
 * again (stride.js). rig.steps = false turns that off; rig.stride.feet[0 | 1].landed is true on the update a
 * foot touches down (left, right).
 * momentum: true: a new move begins at once and takes up what the body was doing, where other rigs cross-fade
 * (carried(), below). follow: true (with body): what the body carries goes on a moment and settles when the
 * game starts, stops, turns or drops it (follow.js); rig.follow.amount = 0 turns that off. lead (as follow unless
 * given): the eyes and the head go first into a turn (lead.js); rig.lead.amount = 0 turns that off. rig.manner
 * (gs.models.human sets it): a walk of one's own, moods, no two steps alike, footfalls felt, slopes (manner.js).
 */
export class Rig {
  constructor(parts, { fade = .18, height = 1.8, poses = {}, weight = 0, size = 1, full = false, joints = full ? FULL : JOINTS, body = null, momentum = false, follow = false, lead = follow } = {}) {
    this.parts = parts; this.fade = fade; this.height = height; this.poses = { ...POSES, ...(parts.armL && parts.armR && parts.head ? GESTURES : {}), ...poses }; this.weight = weight; this.size = size; this.done = false;   // (gestures for figures with arms and a head: not a cat)
    this.base = new Map(); for (const k of joints) if (parts[k]) this.base.set(k, [parts[k].rotation.x, parts[k].rotation.y, parts[k].rotation.z]);
    // a full skeleton: the joints in between, which fill() works out (the waist under the rib cage, the neck under the head, each a
    // share of the bend and of the twist; a collar bone to each arm; the turn along each forearm)
    if (full) {
      const chain = (lo, up, sw, tw) => parts[lo] && parts[up]?.parent === parts[lo] ? { lo: parts[lo], up: parts[up], sw, tw, c: new Vector3(...(parts[up].userData.pivot || Z3)), at: parts[up].position.clone() } : null;
      this.chains = [chain('waist', 'spine', .5, .25), chain('neck', 'head', .5, .45)].filter(Boolean);
      this.girdle = [['L', 1], ['R', -1]].map(([sd, s]) => parts['collar' + sd] && parts['arm' + sd]?.parent === parts['collar' + sd] ? { c: parts['collar' + sd], a: parts['arm' + sd], s, name: 'collar' + sd } : null).filter(Boolean);
      this.rolls = ['L', 'R'].map(sd => parts['twist' + sd] && parts['hand' + sd] ? { t: parts['twist' + sd], h: parts['hand' + sd] } : null).filter(Boolean);
      this.still = new Set(); this.fine = true;   // (fine = false: seen from further off, where the turn of a forearm and the toes show nothing and are left alone)
    }
    this.hip0 = parts.hips ? parts.hips.position.y : 0; this.hipX = parts.hips ? parts.hips.position.x : 0; this.hipZ = parts.hips ? parts.hips.position.z : 0;
    this.layers = [{ name: 'idle', w: 1, phase: 0 }]; this.top = null; this.topW = 0; this.phase = 0; this.state = 'idle'; this.cur = {};
    this.stride = body ? new Stride(this, body) : null; this.steps = true;
    this.momentum = momentum; this.mom = null; this.cutT = null;
    this.follow = body && follow ? new Follow(this, body) : null;
    this.lead = body && lead ? new Lead(this, body) : null;
    /** A walk of one's own (manner.js; gs.models.human makes one), or null. */
    this.manner = null;
  }
  /**
   * Blends to a pose by name. at: where in the pose (0..1) it stands, for a pose the game drives itself
   * (a climb in step with the rungs, an action in step with a cutscene): call each frame with the new
   * value. from: where it starts (a crowd out of step). again: true starts a pose over that is already playing.
   */
  play(name, { fade = this.fade, at = null, from = null, again = false } = {}) {
    const blending = this.blendOn; this.blendOn = false;
    const top = this.layers[this.layers.length - 1];
    if (name === this.state && !again) {
      if (at != null) { top.phase = at; top.pin = true; this.cues?.seek(Math.max(0, at * this.cues.length)); }
      return this;
    }
    this.cues?.stop();
    this.cues = this.poses[name]?.cues;
    this.state = name; this.fadeT = fade; this.done = false;
    // (a move begun with no fade is a cut: nothing is carried over it, whatever is asked for before the next update; out of a blend of walks it takes the rig's own fade at least, as it always did)
    if (this.momentum) this.cutT = this.cutT === 0 || !(fade > 0) ? 0 : blending ? Math.max(fade, this.fade) : fade;
    this.layers.push({ name, w: 0, phase: at ?? from ?? (this.poses[name]?.once || again ? 0 : this.phase), pin: at != null });
    if (this.cues) {
      const d = this.poses[name], length = d.time || 1;
      const start = Math.max(0, this.layers[this.layers.length - 1].phase * length);
      this.cues.reset({ length, loop: !d.once, from: start });
      if (at != null) this.cues.seek(start);
    }
    return this;
  }
  /** How a pose moves on: { rate: cycles a metre (walks and runs; 0 for the rest), per: cycles a second (0: it stands still), once }. null: no such pose. */
  pace(name) { const d = this.poses[name]; return d ? { rate: d.rate || 0, per: d.rate ? 0 : d.time ? 1 / d.time : d.per ?? TIMED[name] ?? .2, once: !!d.once } : null; }
  /** An upper-body pose over the legs (aim, wave, punch), or null to let go. */
  upper(name) { if (name) this.top = name; this.topOn = !!name; return this; }
  /**
   * Adds your own pose: rig.add('dance', p => ({ j: { armL: [...] }, drop: 0 }), cyclesPerMetre). For a
   * pose that runs by the clock give { time: seconds, once: true } instead of a rate: once plays it
   * through and holds its end (rig.done turns true), without it the pose repeats. keys() makes the function
   * from key poses. ground: true for a pose that stands on its feet on the ground (they are then kept where
   * they are put down); a walk of your own also says the share of a stride a foot is down, stance: .6.
   */
  add(name, fn, rate = 0) {
    const d = this.poses[name] = cyc(typeof fn === 'function' ? fn : () => fn, typeof rate === 'number' ? rate : rate.rate || 0);
    if (typeof rate === 'object') { d.time = rate.time; d.once = !!rate.once; d.cues = rate.cues; if (rate.ground) { d.ground = true; d.stance = rate.stance; } }
    return this;
  }
  /** A 1D blend space: { pose: value }; mixes the two poses either side of v (speed, say), in step. Call each frame. */
  blend(space, v) {
    let e = SPACES.get(space); if (!e) SPACES.set(space, e = Object.entries(space).sort((a, b) => a[1] - b[1]));   // (sorted once a space: this runs every frame for every figure)
    const w = this.bw = {};
    if (!e.length) return this;
    if (v <= e[0][1]) w[e[0][0]] = 1; else if (v >= e[e.length - 1][1]) w[e[e.length - 1][0]] = 1;
    else for (let i = 0; i < e.length - 1; i++) if (v >= e[i][1] && v <= e[i + 1][1]) { const t = (v - e[i][1]) / Math.max(1e-6, e[i + 1][1] - e[i][1]); w[e[i][0]] = 1 - t; w[e[i + 1][0]] = (w[e[i + 1][0]] || 0) + t; break; }
    return this.startBlend();
  }
  /** A 2D blend space: { pose: [x, y] }; mixes the poses nearest (x, y) (move direction: strafe, back...). */
  blend2(space, x, y) {
    const w = this.bw = {}; let sum = 0;
    for (const [n, [px, py]] of Object.entries(space)) {
      const d2 = (x - px) ** 2 + (y - py) ** 2; if (d2 < 1e-6) { for (const k in w) delete w[k]; w[n] = 1; sum = 1; break; }
      sum += w[n] = 1 / (d2 * d2);
    }
    for (const k in w) w[k] /= sum;
    return this.startBlend();
  }
  startBlend() {
    if (this.cues) { this.cues.stop(); this.cues = null; }
    if (!this.blendOn) { this.blendOn = true; this.blendPhase ??= this.phase; this.blendClock ??= this.phase; if (this.momentum) this.cutT = this.cutT === 0 ? 0 : this.fade; }
    this.state = 'blend'; return this;
  }
  /**
   * Something that hangs from the body and swings as it moves (a pack, a bag at the hip, a slung rifle): thing is
   * an Object3D on one of the joints. { pivot: the point it hangs from in its parent's space, swing: radians for
   * each metre a second a second (.02 a bag on a strap, .004 a pack), bounce: metres up and down, stiff, damp,
   * most, away: [x, y, z] the way out from the body there, apply: false to only work it out }. Returns
   * { x, z, y }: the swing about its pivot now (radians forward-and-back and side to side, metres up and down).
   */
  hang(thing, o) { return (this.follow ||= new Follow(this, null)).hang(thing, o); }
  /**
   * Feet on the ground (foot IK), after update(): ground(x, z) is the floor height there; body the
   * character (its y is where flat ground is). The hips drop for the lower foot and the other knee bends.
   */
  plant(ground, body, { most = .45 } = {}) {
    const P = this.parts; if (!P.hips || !P.legL || !P.shinL || !P.legR || !P.shinR) return this;
    body.updateMatrixWorld(true);
    const legs = [[P.legL, P.shinL, this.feet?.[0]], [P.legR, P.shinR, this.feet?.[1]]], st = this.stride?.on && this.stride.a > .5 ? this.stride.feet : null;
    const base = body.getWorldPosition(new Vector3()).y, sc = body.getWorldScale(new Vector3()).y, fs = this.feet?.[0]?.parent ? 1 : 0;
    // what each foot stands on: a foot with a sole (gs.models.human's) on its heel or the ball of its foot, as it stands (the point kept on
    // the ground while it is down: stride.js), else the lower of the two; a plain figure's on its ankle
    const sole = (e, i, f) => { const h = e.localToWorld(new Vector3(0, -LEG[3], -LEG[4])), b = e.localToWorld(new Vector3(0, -LEG[3], LEG[5])); return f?.down ? (f.on ? b : h) : b.y < h.y ? b : h; };
    const tip = (shin, end) => end ? end.getWorldPosition(new Vector3()) : shin.localToWorld(new Vector3(0, -(shin.userData.ikLength ?? .43), 0));
    const off = legs.map(([, s, e], i) => { const t = e && fs ? sole(e, i, st?.[i]) : tip(s, e); return Math.max(-most * sc, Math.min(most * sc, (ground(t.x, t.z) ?? base) - base)); });
    const drop = Math.max(0, -Math.min(off[0], off[1]));
    this.plantDrop = (this.plantDrop ?? drop) + (drop - (this.plantDrop ?? drop)) * Math.min(1, (this.lastDt || .016) * 14);
    const ps = P.hips.parent.getWorldScale(new Vector3()).y || 1;
    P.hips.position.y -= this.plantDrop / ps; P.hips.updateMatrixWorld(true);
    const fwd = new Vector3(0, 0, 1).transformDirection(body.matrixWorld);
    legs.forEach(([l, s, e], i) => {
      const knee = s.getWorldPosition(new Vector3()).addScaledVector(fwd, 1);
      if (!e || !fs) { const t = tip(s, e).add(new Vector3(0, off[i] + this.plantDrop, 0)); reach(l, s, t, { pole: knee, end: e, length: e ? undefined : s.userData.ikLength ?? .43 }); return; }
      // on a slope the foot lies along the ground (as far as an ankle tilts): turned about the point it stands on, which stays where it is
      // on the ground, and the leg bent to the ankle where that puts it (it was put down level, and slid as the leg bent to it)
      const c = sole(e, i, st?.[i]), a = e.getWorldPosition(new Vector3()), q = e.getWorldQuaternion(new Quaternion()), lift = c.y + this.plantDrop - base;
      const g0 = ground(c.x, c.z) ?? base, h = .06 * sc, sl = (d0, d1) => Math.abs(d0) < Math.abs(d1) ? d0 : Math.abs(d1) < Math.abs(d0) ? d1 : d0;   // (the gentler side's slope: no tilt over the edge of a step)
      const gx = sl(((ground(c.x + h, c.z) ?? g0) - g0) / h, (g0 - (ground(c.x - h, c.z) ?? g0)) / h), gz = sl(((ground(c.x, c.z + h) ?? g0) - g0) / h, (g0 - (ground(c.x, c.z - h) ?? g0)) / h);
      const n = new Vector3(-gx, 1, -gz).normalize(), k = Math.max(0, Math.min(1, 1 - lift / (.08 * sc))), R = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), n);
      const ang = 2 * Math.acos(Math.min(1, R.w)); if (ang > .45) R.slerp(new Quaternion(), 1 - .45 / ang); R.slerp(new Quaternion(), 1 - k);
      const c2 = c.clone().add(new Vector3(0, off[i] + this.plantDrop, 0)), t = a.sub(c).applyQuaternion(R).add(c2);
      reach(l, s, t, { pole: knee, end: e });
      s.updateWorldMatrix(true, false); e.quaternion.copy(s.getWorldQuaternion(new Quaternion()).invert().multiply(R.multiply(q))); e.updateMatrixWorld(true);
    });
    return this;
  }
  // (a pose with a sample of its own gives an answer written over each time, read into the mix before the next is asked: LIFELIKE)
  sample(name, phase) { const def = this.poses[name]; if (!def) return NO_POSE; return def.sample ? def.sample(phase) : def.cycle(phase); }
  /**
   * speed: metres a second (the walk and run cycles follow it); aim: up/down aim (radians) for the upper layer (aim, carAimL/R/F);
   * aimYaw: turn at the waist for it (radians, to the left +: aiming from a seat); turn: how fast
   * the body turns (rad/s, to its left +; the body banks into it); toward: where the person means to go next, a point { x, z }
   * or a heading (radians, as rotation.y), so the eyes and head turn there first (lead.js; read from the body's own turning without it).
   */
  update(dt, { speed = 0, aim = 0, aimYaw = 0, turn = 0, toward = null } = {}) {
    this.lastDt = dt;
    // a blend space: its walks and runs share one phase. The stride of a mix is the mix of the strides, and a pose that
    // stands still has none: mixed with standing, a walk takes shorter steps at its own beat (its feet slid when it
    // took longer ones more slowly, as the mix of the rates had it). Poses that go by the clock keep their own time
    // in the mix (blendClock), so standing easy does not hurry a walk along, nor a walk it.
    const man = this.manner; if (man) man.begin(dt, speed); const pace = man ? man.pace : 1, wp = man ? p => man.warp(p) : p => p;   // (a person's own: strides quicker or slower, and with a limp less time on the leg that hurts)
    const inst = this.momentum;   // with momentum a new move begins at once, and what the body was doing is carried over into it (carried(), below)
    this.blendK = inst ? (this.blendOn ? 1 : 0) : Math.max(0, Math.min(1, (this.blendK || 0) + (this.blendOn ? 1 : -1) * dt / Math.max(.01, this.fade)));
    if (this.blendK > 0 && this.bw) {
      let len = 0, timed = 0, tw = 0;
      for (const n in this.bw) { const def = this.poses[n], w = this.bw[n]; if (!def) continue; if (def.rate) len += w / def.rate; else { timed += (def.time ? 1 / def.time : def.per ?? TIMED[n] ?? .2) * w; tw += w; } }
      const beat = len > 0 ? Math.max(-2.6, Math.min(2.6, speed / (len * this.size) * pace)) : 0;   // (strides a second: never faster than legs go)
      this.blendClock = ((this.blendClock ?? this.blendPhase ?? 0) + (tw > 0 ? timed / tw : 0) * dt) % 1;
      this.blendPhase = len > 0 ? ((((this.blendPhase ?? 0) + beat * dt) % 1) + 1) % 1 : this.blendClock;
    } else if (!this.blendOn) this.blendPhase = this.blendClock = null;
    // advance phases: cycles by distance, still poses by time
    let cueStep = 0;
    for (const l of this.layers) {
      const def = this.poses[l.name]; if (!def || l.pin) continue;
      const step = def.rate ? speed * def.rate / this.size * pace * dt : def.time ? dt / def.time : (def.per ?? TIMED[l.name] ?? .2) * dt;
      l.phase = def.once ? Math.min(1, l.phase + step) : (l.phase + step) % 1;
      if (this.cues && l === this.layers[this.layers.length - 1]) cueStep = step;
    }
    const k = !inst && this.fadeT > 0 ? Math.min(1, dt / this.fadeT) : 1;
    const last = this.layers[this.layers.length - 1]; last.w = Math.min(1, last.w + k);
    this.done = !!this.poses[last.name]?.once && last.phase >= 1;
    let rest = 1 - last.w; for (let i = this.layers.length - 2; i >= 0; i--) { this.layers[i].w = Math.min(this.layers[i].w, rest); rest -= this.layers[i].w; }
    for (let i = this.layers.length - 2; i >= 0; i--) if (!(this.layers[i].w > .001)) { this.layers = this.layers.filter((l, i) => l.w > .001 || i === this.layers.length - 1); break; }   // (a new list only when a layer has faded out)
    this.topW += ((this.topOn ? 1 : 0) - this.topW) * Math.min(1, dt / Math.max(.01, this.fade));
    // mix the layers
    const out = {}, shift = [0, 0, 0]; let drop = 0, gw = 0, gph = null, gb = 0;
    MAN = man;
    for (const l of this.layers) {
      const rated = this.poses[l.name]?.rate; if (rated && !l.pin) { gw += l.w; if (l.w > gb) { gb = l.w; gph = l.phase; } }
      const s = this.sample(l.name, rated && !l.pin ? wp(l.phase) : l.phase); drop += (s.drop || 0) * l.w;
      if (s.shift) { shift[0] += s.shift[0] * l.w; shift[1] += s.shift[1] * l.w; shift[2] += s.shift[2] * l.w; }
      for (const j in s.j) { const a = s.j[j], o = out[j] ||= [0, 0, 0]; o[0] += a[0] * l.w; o[1] += a[1] * l.w; o[2] += a[2] * l.w; }
    }
    if (this.blendK > 0 && this.bw) {   // over the layers, the blend space by how far it has faded in
      const k2 = this.blendK, mixd = {}; let bd = 0, bg = 0;
      const bs = [0, 0, 0];
      for (const n in this.bw) {
        const w = this.bw[n], rated = this.poses[n]?.rate, s = this.sample(n, (rated ? wp(this.blendPhase ?? 0) : this.blendClock) ?? 0); bd += (s.drop || 0) * w; if (rated) bg += w;
        if (s.shift) { bs[0] += s.shift[0] * w; bs[1] += s.shift[1] * w; bs[2] += s.shift[2] * w; }
        for (const j in s.j) { const a = s.j[j], o = mixd[j] ||= [0, 0, 0]; o[0] += a[0] * w; o[1] += a[1] * w; o[2] += a[2] * w; }
      }
      this.base.forEach((b, j) => { const a = mixd[j]; if (!a && !out[j]) return; const o = out[j] ||= [0, 0, 0]; for (let i = 0; i < 3; i++) o[i] += ((a ? a[i] : 0) - o[i]) * k2; });
      drop += (bd - drop) * k2; for (let i = 0; i < 3; i++) shift[i] += (bs[i] - shift[i]) * k2;
      gw += (bg - gw) * k2; if (bg > 0 && k2 >= .5) gph = this.blendPhase;
      if (this.blendOn && k2 >= 1) {   // the layers underneath: just its strongest pose, in step with it (what a later play() fades from)
        let top = 'idle', tw = -1; for (const n in this.bw) if (this.bw[n] > tw) { tw = this.bw[n]; top = n; }
        const l = this.layers[0], ph = (this.poses[top]?.rate ? this.blendPhase : this.blendClock) ?? 0; if (this.layers.length !== 1 || l.name !== top) this.layers = [{ name: top, w: 1, phase: ph }]; else l.phase = ph;
      }
    }
    MAN = null;
    if (inst) drop = this.carried(dt, out, drop, shift); else this.cutT = null;
    if (this.top && this.topW > .001) {
      const s = this.sample(this.top, this.phase), tw = inst ? this.topW * this.topW * (3 - 2 * this.topW) : this.topW;   // (with momentum it comes in and goes out gently; topW itself still counts evenly, for a game that reads it)
      for (const j of UPPER) { const a = s.j[j] || [0, 0, 0], o = out[j] ||= [0, 0, 0]; for (let i = 0; i < 3; i++) o[i] += (a[i] - o[i]) * tw; }
      if (AIMED.has(this.top)) {
        (out.armR ||= [0, 0, 0])[0] -= aim * tw; (out.armL ||= [0, 0, 0])[0] -= aim * tw; (out.head ||= [0, 0, 0])[0] -= aim * .5 * tw;
        if (aimYaw) { (out.spine ||= [0, 0, 0])[1] += aimYaw * .7 * tw; out.head[1] += aimYaw * .3 * tw; }   // (turned at the waist: aiming from a seat, or round without moving the feet)
      }
      if (!this.topOn && this.topW < .01) this.top = null;
    }
    if (man) drop += man.pose(dt, out, speed, gph, gw);   // a person's own bearing and mood, a footfall felt, the slope
    if (this.weight) this.sway(dt, speed, turn, out);
    else if (turn) (out.spine ||= [0, 0, 0])[2] -= turn * .1;
    if (this.follow?.body) { if (this.near === false) this.follow.on = false; else this.follow.pose(dt, out); }   // follow-through: what the body carries goes on a moment and settles
    if (this.idle) this.idle.pose(dt, out, speed, this.fine !== false, this.near !== false);   // a person standing about (gs.models.human's person.idle): fidgets close up, the head after the eyes, glances, gestures
    if (this.act) this.act.pose(dt, out, this.near !== false && this.fine !== false);   // acting a line as it is said, and listening (gs.models.human's person.act), close up only
    if (this.lead) this.lead.pose(dt, out, toward);   // the eyes and the head go first into a turn
    this.phase = last.phase;
    // (forEach: a for...of over a Map's entries makes a list for each joint, each frame)
    if (!this.chains) this.base.forEach((b, j) => { const a = out[j] || Z3, p = this.parts[j]; p.rotation.set(b[0] + a[0], b[1] + a[1], b[2] + a[2]); });
    else this.base.forEach((b, j) => {   // (a full skeleton: fill() sets the joints in between, and toes at rest are left there)
      if (FILLED.has(j) || !this.fine && TOES.has(j)) return; const a = out[j];
      if (!a && TOES.has(j)) { if (this.still.has(j)) return; this.still.add(j); } else if (a) this.still.delete(j);
      const p = this.parts[j]; if (a) p.rotation.set(b[0] + a[0], b[1] + a[1], b[2] + a[2]); else p.rotation.set(b[0], b[1], b[2]);
    });
    if (this.parts.hips) { const k = this.height / 1.8; this.parts.hips.position.set(this.hipX + shift[0] * k, this.hip0 - drop * this.height + shift[1] * k, this.hipZ + shift[2] * k); }
    this.cur = out; if (this.chains) this.fill(out);
    if (this.stride) {   // steps that are really taken: how much of the pose stands on the ground, how much of it walks, and where in its stride it is
      if (!this.steps || this.near === false) this.stride.off();
      else {
        const k2 = this.blendK > 0 && this.bw ? this.blendK : 0, G = GROUND; G.g = G.gw = G.st = G.len = G.ph = G.best = 0;
        for (const l of this.layers) if (!l.pin) grounded(this.poses[l.name], l.w * (1 - k2), this.poses[l.name]?.rate ? wp(l.phase) : l.phase);
        if (k2) for (const n in this.bw) grounded(this.poses[n], this.bw[n] * k2, wp(this.blendPhase ?? 0));
        this.stride.apply(dt, speed, G.g, G.gw, G.gw ? G.st / G.gw : 1, G.ph, G.len > 0 ? Math.min(2.6, Math.abs(speed) / (G.len * this.size) * pace) : 0);
      }
    }
    if (this.follow?.things.length) {
      // The chase camera still sees coat and hem bones at the middle level.
      // Hair and other small attachments are only simulated at close range.
      if (this.fine !== false) this.follow.swing(dt);
      else if (this.near && this.follow.clothAtDistance) this.follow.swing(dt, true);
      else this.follow.still();
    }
    if (this.breath) this.breath.step(dt, speed, this.fine !== false);   // breathing and soft flesh (gs.models.human's chest and belly)
    if (this.grime) this.grime.step(dt);   // how wet, muddy and dusty, and the bends its clothes crease at (gs.models.human's)
    if (this.face && this.fine !== false) this.face.step(dt, true);   // a live face (gs.models.human's): blinks, eyes, brows and mouth, close up only
    if (this.hands && this.fine !== false) this.hands.step(dt, speed);   // hands that hold (gs.models.human's): fingers round what they hold, relaxed otherwise, close up only
    else if (this.hands?.far) this.hands.far();   // (and from further off, as they are drawn there: a hand made smaller in a pocket, its own size again)
    // A cue handler may start another pose. Finish sampling this one before calling out.
    if (this.cues && cueStep) {
      if (cueStep < 0) this.cues.seek(((last.phase + 1) % 1) * this.cues.length);
      else this.cues.update(cueStep * this.cues.length);
    }
    return this;
  }
  // Momentum between moves. A new move begins at once, and what the body was doing is carried over into it: how far each
  // joint was from where the new move has it, and how fast it was turning, die away smoothly (in about the fade asked
  // for; three springs in a row, so neither the speed nor the push changes at a stroke). So a move starts with the
  // speed the body had, a limb in mid swing swings on a little and comes back, and a person is never half in one
  // pose and half in another, as a cross-fade has them.
  carried(dt, out, drop, shift) {
    let M = this.mom;
    if (!M) {
      const names = [...this.base.keys()], N = names.length * 3 + 4, F = () => new Float32Array(N);
      M = this.mom = { names, N, raw: F(), was: F(), x: F(), v: F(), a: F(), prev: F(), vel: F(), has: false, live: false, fix: false, y: 30, hinges: HINGES.map(([j, sg]) => [j, sg, names.indexOf(j) * 3]).filter(h => h[2] >= 0) };
    }
    const { names, N, raw, was, x, v, a, prev, vel } = M, e = N - 4;
    for (let i = 0, o = 0; o < e; i++, o += 3) { const r = out[names[i]]; if (r) { raw[o] = r[0]; raw[o + 1] = r[1]; raw[o + 2] = r[2]; } else raw[o] = raw[o + 1] = raw[o + 2] = 0; }
    raw[e] = drop; raw[e + 1] = shift[0]; raw[e + 2] = shift[1]; raw[e + 3] = shift[2];
    if (this.cutT != null) {
      const T = this.cutT; this.cutT = null;
      if (!M.has || !(T > 0)) { x.fill(0); v.fill(0); a.fill(0); M.live = M.fix = false; if (!(T > 0)) M.has = false; }   // (no fade: a cut, and nothing of before it is remembered)
      else { for (let i = 0; i < N; i++) { x[i] = prev[i] + vel[i] * dt - raw[i]; v[i] = vel[i]; a[i] = 0; } was.set(raw); M.y = 4.5 / T; M.live = M.fix = true; }
    } else if (M.live && dt > 0) {
      if (M.fix) {   // the new move's own speed, known one update on: what is carried is the body's speed less that
        for (let i = 0; i < N; i++) { const lim = i < e ? 10 : 3; v[i] = Math.max(-lim, Math.min(lim, v[i] - (raw[i] - was[i]) / dt)); }
        M.fix = false;
      }
      const y = M.y, E = Math.exp(-y * dt), y2 = y * y; let most = 0;
      for (let i = 0; i < N; i++) {
        const x0 = x[i], c1 = v[i] + y * x0, c2 = (a[i] + 2 * y * v[i] + y2 * x0) / 2, p = x0 + c1 * dt + c2 * dt * dt, dp = c1 + 2 * c2 * dt;
        x[i] = p * E; v[i] = (dp - y * p) * E; a[i] = (2 * c2 - 2 * y * dp + y2 * p) * E;
        if (i >= e && x[i] * x0 < 0) x[i] = v[i] = a[i] = 0;   // (the hips come to their new height and stop there: they do not dip through the floor and come back)
        const m = Math.abs(x[i]) + Math.abs(v[i]) * .05; if (m > most) most = m;
      }
      if (most < 2e-4) { x.fill(0); v.fill(0); a.fill(0); M.live = false; }
    }
    if (M.live) {
      for (let i = 0, o = 0; o < e; i++, o += 3) { if (!x[o] && !x[o + 1] && !x[o + 2]) continue; const r = out[names[i]] ||= [0, 0, 0]; r[0] += x[o]; r[1] += x[o + 1]; r[2] += x[o + 2]; }
      drop += x[e]; shift[0] += x[e + 1]; shift[1] += x[e + 2]; shift[2] += x[e + 3];
      // (a knee or an elbow carried past straight would bend the wrong way: it stops at straight, or where the move itself has it)
      for (const [j, sg, o] of M.hinges) { const r = out[j]; if (!r) continue; const lim = sg > 0 ? Math.min(raw[o], 0) : Math.max(raw[o], 0); if (sg > 0 ? r[0] < lim : r[0] > lim) r[0] = lim; }
    }
    if (dt > 0) {   // where each joint is now and how fast it is turning, for the next move to take up
      const live = M.live;
      if (M.has) for (let i = 0; i < N; i++) { const s = live ? raw[i] + x[i] : raw[i]; vel[i] = (s - prev[i]) / dt; prev[i] = s; }
      else { for (let i = 0; i < N; i++) prev[i] = live ? raw[i] + x[i] : raw[i]; vel.fill(0); M.has = true; }
    }
    return drop;
  }
  /**
   * A full skeleton's joints in between, brought into line with the ones poses turn: the waist takes its share
   * of the rib cage's turn (the back bends as a curve), the neck its share of the head's, each collar bone goes
   * up and forward with its arm, and the forearm's skin turns with the hand. update() does this itself; call it
   * after turning joints yourself (an arm bent to reach something), as human.hold() and touch() do. Nothing
   * that rides the old joints moves: the rib cage, the head and the arms end up turned exactly as they were.
   * pose: only when every joint has just been set straight from a pose's values ({ joint: [x, y, z] }: those), which
   * are then read as the pose meant them (the rib cage's turn on the hips, an arm's on the rib cage, a shrug for a collar bone).
   */
  fill(pose = null) {
    if (!this.chains) return this;
    const fresh = !!pose;
    for (const k of this.chains) {
      const up = k.up.quaternion, lo = k.lo.quaternion;
      if (fresh) _q.copy(up); else _q.copy(lo).multiply(up);   // the whole turn, as the pose gave it
      shareOf(_q, k.sw, k.tw, lo); up.copy(_q2.copy(lo).invert().multiply(_q));
      _v.copy(k.c).applyQuaternion(up); k.up.position.set(k.at.x + k.c.x - _v.x, k.at.y + k.c.y - _v.y, k.at.z + k.c.z - _v.z);   // (it turns about a point above its own place)
    }
    for (const g of this.girdle) {
      const a = g.a.quaternion, r = g.c.rotation, b = this.base.get(g.name) || Z3;
      if (fresh) { _q.copy(a); g.x = pose[g.name] || Z3; } else _q.copy(g.c.quaternion).multiply(a);   // the arm's turn in the rib cage's own terms (x: a shrug the pose asked for itself)
      const x = g.x || Z3;
      _v.set(0, -1, 0).applyQuaternion(_q);              // the way the upper arm points: the shoulder rises as it goes up past the level, and goes forward and back with it
      const e = Math.acos(Math.max(-1, Math.min(1, -_v.y))), lift = .42 * sstep(.5, 2.7, e), fwd = (_v.z > 0 ? .25 : .2) * _v.z;
      r.set(b[0] + x[0], b[1] + x[1] - g.s * fwd, b[2] + x[2] + g.s * lift);
      a.copy(_q2.copy(g.c.quaternion).invert().multiply(_q));
    }
    if (this.fine) for (const r of this.rolls) { const q = r.h.quaternion, s = q.w < 0 ? -1 : 1; r.t.rotation.set(0, 1.4 * Math.atan2(q.y * s, q.w * s), 0); }   // (seven tenths of the hand's turn about the forearm's length)
    return this;
  }
  // A body with weight (the weight option): it leans into a change of speed and rocks back as it stops,
  // banks into a turn, and the head stays level through it. Two springs, so it settles rather than snaps.
  sway(dt, speed, turn, out) {
    const w = this.weight, q = this.sw ||= { v: speed, lean: 0, leanV: 0, bank: 0, bankV: 0 };
    const acc = dt > 0 ? (speed - q.v) / dt : 0; q.v = speed;
    const tl = Math.max(-.3, Math.min(.3, acc * .03)) * w, tb = Math.max(-.28, Math.min(.28, -turn * .07 * Math.min(1, speed / 2.5))) * w;
    const n = Math.max(1, Math.ceil(dt / .012)), h = dt / n;
    for (let i = 0; i < n; i++) {
      q.leanV += ((tl - q.lean) * 60 - q.leanV * 9) * h; q.lean += q.leanV * h;
      q.bankV += ((tb - q.bank) * 90 - q.bankV * 13) * h; q.bank += q.bankV * h;
    }
    const hips = out.hips ||= [0, 0, 0], spine = out.spine ||= [0, 0, 0], head = out.head ||= [0, 0, 0];
    hips[0] += q.lean * .35; spine[0] += q.lean * .65; head[0] -= q.lean * .6;
    hips[2] += q.bank * .6; spine[2] += q.bank * .4; head[2] -= q.bank * .7;
    const ll = out.legL ||= [0, 0, 0], lr = out.legR ||= [0, 0, 0]; ll[0] -= q.lean * .35; ll[2] -= q.bank * .6; lr[0] -= q.lean * .35; lr[2] -= q.bank * .6;   // the feet stay where they are
    return this;
  }
}

/**
 * A ready jointed figure (about 1.8 m, feet at y = 0, facing +z) built from capsules and boxes, with
 * a .rig. Colours: body, skin, legs, shoes, hair (null for none); mat(colour) makes the materials
 * (toon() for Console, pbr() for Next Gen); scale for bigger or smaller people.
 */
export function figure({ body = '#3a6ea5', skin = '#f1c27d', legs = '#2b2b38', shoes = '#1a1a1a', hair = '#3b2a1a', mat = c => new MeshStandardMaterial({ color: c, roughness: .7 }), scale = 1, shadows = true } = {}) {
  const part = (geo, col, x = 0, y = 0, z = 0) => { const m = new Mesh(geo, mat(col)); m.position.set(x, y, z); m.castShadow = shadows; return m; };
  const joint = (x, y, z, ...kids) => { const g = new Group(); g.position.set(x, y, z); for (const k of kids) g.add(k); return g; };
  const limb = (r, l) => new CapsuleGeometry(r, l, 4, 8);
  // lower leg and foot hang from the knee; thigh from the hip
  const shin = side => joint(0, -.42, 0, part(limb(.065, .32), legs, 0, -.2, 0), part(new BoxGeometry(.12, .07, .24), shoes, 0, -.43, .05));
  const leg = side => { const s = shin(side), g = joint(side * .1, 0, 0, part(limb(.08, .3), legs, 0, -.21, 0), s); g.userData.shin = s; return g; };
  const fore = () => joint(0, -.3, 0, part(limb(.05, .22), skin, 0, -.15, 0), part(new SphereGeometry(.055, 8, 6), skin, 0, -.32, 0));
  const arm = side => { const f = fore(), g = joint(side * .22, .3, 0, part(limb(.06, .22), body, 0, -.14, 0), f); g.userData.fore = f; return g; };
  const head = joint(0, .42, 0, part(new SphereGeometry(.13, 12, 10), skin, 0, .12, 0));
  if (hair) head.add(part(new SphereGeometry(.135, 12, 8, 0, Math.PI * 2, 0, Math.PI * .5), hair, 0, .14, -.01));
  const armL = arm(1), armR = arm(-1), legL = leg(1), legR = leg(-1);
  const spine = joint(0, .05, 0, part(limb(.17, .26), body, 0, .22, 0), head, armL, armR);
  const hips = joint(0, .97, 0, part(new BoxGeometry(.3, .16, .18), legs, 0, -.02, 0), spine, legL, legR);
  const root = new Group(); root.add(hips); root.scale.setScalar(scale);
  root.rig = new Rig({ hips, spine, head, armL, foreL: armL.userData.fore, armR, foreR: armR.userData.fore, legL, shinL: legL.userData.shin, legR, shinR: legR.userData.shin }, { height: 1.8 });
  return root;
}

// per-frame work, timed while the frame lab is open (prof.js)
timed(Rig.prototype, 'update', 'poses');
