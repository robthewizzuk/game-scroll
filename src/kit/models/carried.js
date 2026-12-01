// What a person carries in a hand (gs.models.human: person.carry): a phone, a takeaway cup, a tote bag or a paper shopping bag, drawn
// in code. Each is a little group made to sit in the palm of a right hand (the hand bone's own frame: the fingers along -y, the palm
// facing +x, the thumb +z) and mirrored for the left; the fingers close round it by themselves (human.js closeOnThing). A bag hangs
// from its handles, so it is turned each frame to hang straight down whatever the arm does (hang()). Kit use: games reach it as
// person.carry('phone'), with the colours their own.
import { BoxGeometry, CylinderGeometry, Group, Mesh, Quaternion, TorusGeometry, Vector3 } from 'three';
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
// a bag held by its handles: the handles through the closed hand, the bag hanging under it (hang() keeps it hanging straight down), a
// little out from the back of the hand so it hangs beside the leg and not in it
function bag(c, paper) {
  const g = new Group(), pivot = new Group(), W = paper ? .26 : .34, H = paper ? .3 : .36, D = paper ? .13 : .07;
  const body = geo('bag' + paper, () => new BoxGeometry(D, H, W)), handle = geo('handle' + paper, () => new TorusGeometry(paper ? .06 : .09, paper ? .005 : .0075, 5, 14, Math.PI));
  const m = mat(c.colour || (paper ? '#b48a5c' : '#d9d2c0'), { rough: paper ? .85 : .9 });
  const L = paper ? .1 : .16;   // (how far the handles' tops stand over the bag's mouth)
  pivot.add(part(body, m, 0, -L - H / 2, 0));
  for (const z of [-W * .22, W * .22]) { const h = part(handle, m, 0, -L, z * .25); h.rotation.set(0, Math.PI / 2, 0); h.scale.set(1, L / (paper ? .06 : .09), 1); pivot.add(h); }
  pivot.children.forEach(o => { o.position.x -= .02; }); g.add(pivot); g.userData.hang = pivot; g.position.set(.012, -.085, .01);
  return g;
}

/**
 * A thing to carry, by name ('phone' | 'cup' | 'tote' | 'shopping'), for the left or the right hand (side: 'L' | 'R').
 * o: { colour, lid, sleeve, lit (a phone's screen, 0..1) }.
 */
export function carried(name, side = 'R', o = {}) {
  const t = name === 'phone' ? phone(o) : name === 'cup' ? cup(o) : name === 'tote' ? bag(o, false) : name === 'shopping' ? bag(o, true) : null;
  if (!t) throw new Error(`person.carry: nothing called '${name}' (try ${CARRIED.join(', ')})`);
  t.name = name; t.userData.carried = name;
  if (side === 'L') { t.position.x *= -1; t.userData.hang?.children.forEach(o => { o.position.x *= -1; }); }   // (each is the same either side of its middle: only where it sits is mirrored)
  return t;
}
const _q = new Quaternion(), _up = new Vector3(0, 1, 0), _d = new Vector3();
/** Each frame: a bag turned on its handles to hang straight down, a cup turned about its middle to stand upright, as the arm moves. */
export function hang(t) {
  const p = t.userData.hang; if (!p) return;
  t.updateWorldMatrix(true, false); t.getWorldQuaternion(_q);
  _d.set(0, 1, 0).applyQuaternion(_q.invert());   // (the world's up, in the thing's own frame)
  p.quaternion.setFromUnitVectors(_up, _d.normalize());
}
