// What a person carries in a hand (gs.models.human: person.carry): a phone, a takeaway cup, a tote bag or a paper shopping bag, drawn
// in code. Each is a little group made to sit in the palm of a right hand (the hand bone's own frame: the fingers along -y, the palm
// facing +x, the thumb +z) and mirrored for the left; the fingers close round it by themselves (human.js closeOnThing). A bag hangs
// from its handles, so it is turned each frame to hang straight down whatever the arm does (hang()). Kit use: games reach it as
// person.carry('phone'), with the colours their own.
import { BoxGeometry, CylinderGeometry, Group, Matrix4, Mesh, Quaternion, TorusGeometry, Vector3 } from 'three';
import { pbr } from '../hd3d.js';

/** The things a person can carry by name. */
export const CARRIED = ['phone', 'cup', 'tote', 'shopping'];
const geos = {};   // (shared by everybody: made once each)
const geo = (key, make) => geos[key] ||= make();
const mats = new Map();
const mat = (col, o = {}) => { const k = col + JSON.stringify(o); if (!mats.has(k)) mats.set(k, pbr(col, o)); return mats.get(k); };
const part = (g, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const p = new Mesh(g, m); p.position.set(x, y, z); p.rotation.set(rx, ry, rz); p.castShadow = true; return p; };

// a phone: lying in the palm, its back on it and its screen facing where the palm faces, its length along the fingers
function phone(c) {
  const g = new Group(), body = geo('phone', () => new BoxGeometry(.0085, .148, .071)), glass = geo('phoneGlass', () => new BoxGeometry(.001, .138, .064));
  g.add(part(body, mat(c.colour || '#1c1d22', { rough: .35, metal: .4 })));
  // (the screen: black glass, lit a little (lit: 0..1); brighter, it showed across a street as a blue card)
  g.add(part(glass, mat('#07090d', { rough: .06, glow: c.lit ?? .06, glowCol: '#9fb4d8' }), .0045, 0, 0));
  g.position.set(.0105, -.035, .004);
  return g;
}
// a takeaway cup: tapered, its lid and a card sleeve; held round its middle and kept upright, as anyone holding a drink keeps it
// (hang(): turned about its middle so its lid is up whatever the wrist does)
function cup(c) {
  const g = new Group(), body = geo('cup', () => new CylinderGeometry(.043, .033, .13, 18, 1)), lid = geo('cupLid', () => new CylinderGeometry(.045, .045, .012, 18, 1)), sleeve = geo('cupSleeve', () => new CylinderGeometry(.0415, .036, .055, 18, 1));
  const up = new Group();
  up.add(part(body, mat(c.colour || '#f1eee6', { rough: .7 })), part(lid, mat(c.lid || '#26262a', { rough: .5 }), 0, .068, 0), part(sleeve, mat(c.sleeve || '#9c7b55', { rough: .9 }), 0, -.004, 0));
  g.add(up); g.userData.hang = up; g.position.set(.046, -.03, .005);
  return g;
}
// a bag held by its handles: both handles through the closed hand, the bag hanging under it, its broad sides facing out and in, so it
// hangs beside the leg along the way the person faces (hang() keeps it hanging straight down and turned that way whatever the arm does)
// and a little out from the hand so it clears the thigh. A tote is soft: thinner at its mouth and its sides than in its middle
function bag(c, paper) {
  const g = new Group(), pivot = new Group(), W = paper ? .26 : .34, H = paper ? .3 : .36, D = paper ? .13 : .07;
  const L = paper ? .1 : .16, a = W * .22;   // (how far the handles' tops stand over the bag's mouth; half the gap between a handle's two ends)
  const body = geo('bag' + paper, () => {
    const b = new BoxGeometry(D, H, W, 1, paper ? 1 : 6, paper ? 1 : 8);
    if (!paper) { const P = b.attributes.position; for (let i = 0; i < P.count; i++) { const y = P.getY(i) / H + .5, z = P.getZ(i) / (W / 2); P.setX(i, P.getX(i) * (1 - .55 * z * z) * (.35 + .65 * Math.sin(Math.PI / 2 * Math.min(1, (1 - y) * 1.6)))); } b.computeVertexNormals(); }
    return b;
  });
  const handle = geo('handle' + paper, () => new TorusGeometry(a, paper ? .005 : .0075, 5, 14, Math.PI));
  const m = mat(c.colour || (paper ? '#b48a5c' : '#d9d2c0'), { rough: paper ? .85 : .9 });
  pivot.add(part(body, m, 0, -L - H / 2, 0));
  // (a handle on each side of the mouth, its ends at the mouth and its top in the hand: an arc across the bag's width, leaning in to the hand)
  const x = D * .4, lean = Math.atan2(x, L);
  for (const sx of [-1, 1]) { const h = new Group(), arc = part(handle, m, 0, 0, 0, 0, Math.PI / 2, 0); arc.scale.set(1, L / a, 1); h.add(arc); h.position.set(sx * x, -L, 0); h.rotation.z = sx * lean; pivot.add(h); }
  g.add(pivot); g.userData.hang = pivot; g.userData.out = D / 2 + .012; g.position.set(.012, -.085, .01);
  return g;
}

/**
 * A thing to carry, by name ('phone' | 'cup' | 'tote' | 'shopping'), for the left or the right hand (side: 'L' | 'R').
 * o: { colour, lid, sleeve, lit (a phone's screen, 0..1) }.
 */
export function carried(name, side = 'R', o = {}) {
  const t = name === 'phone' ? phone(o) : name === 'cup' ? cup(o) : name === 'tote' ? bag(o, false) : name === 'shopping' ? bag(o, true) : null;
  if (!t) throw new Error(`person.carry: nothing called '${name}' (try ${CARRIED.join(', ')})`);
  t.name = name; t.userData.carried = name; t.userData.side = side === 'L' ? 'L' : 'R';
  if (side === 'L') t.position.x *= -1;   // (each is the same either side of its middle: only where it sits is mirrored)
  return t;
}
const _q = new Quaternion(), _b = new Quaternion(), _m = new Matrix4(), _y = new Vector3(), _z = new Vector3(), _x = new Vector3(), _o = new Vector3();
/**
 * Each frame: a bag turned on its handles to hang straight down, its width along the way the person faces (t.userData.body, the person:
 * person.carry sets it; else the way the hand's knuckles run) and moved out from the hand, away from the body, to clear the leg; a cup turned
 * about its middle to stand upright, as the arm moves.
 */
export function hang(t) {
  const p = t.userData.hang; if (!p) return;
  t.updateWorldMatrix(true, false); t.getWorldQuaternion(_q).invert();
  _y.set(0, 1, 0).applyQuaternion(_q);   // (the world's up, in the thing's own frame)
  const body = t.userData.body; if (body) body.getWorldQuaternion(_b); else _b.identity();
  // (the way the person faces, laid level: the bag's width along it)
  if (body) _z.set(0, 0, 1).applyQuaternion(_b).applyQuaternion(_q); else _z.set(0, 0, 1);
  _z.addScaledVector(_y, -_z.dot(_y)); if (_z.lengthSq() < 1e-6) _z.set(1, 0, 0).addScaledVector(_y, -_y.x);
  _z.normalize(); _x.crossVectors(_y, _z).normalize(); _z.crossVectors(_x, _y);
  p.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
  // (out to the person's side: the left hand's bag further left, the right's further right)
  const out = t.userData.out; if (out) { const s = t.userData.side === 'L' ? 1 : -1; if (body) _o.set(s, 0, 0).applyQuaternion(_b).applyQuaternion(_q); else _o.set(s, 0, 0); _o.addScaledVector(_y, -_o.dot(_y)); if (_o.lengthSq() > 1e-6) p.position.copy(_o.normalize().multiplyScalar(out)); }
}
