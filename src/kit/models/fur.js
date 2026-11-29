// gs.models.fur(mesh, options): fur or hair on a mesh, in layers. A coat of strands is drawn as "shells": copies of
// the surface, each a little further out along its normals, each cut by one picture of strands seen from their
// tips (a strand's height is the picture's alpha), so less of every strand shows the further out a shell is and
// the eye joins the dots into strands standing in the coat.
// Everything is three.js's own: a map with an alpha cut, vertex colours, and two morph targets that every shell
// shares (out along the normal; over toward where the strands lie), so WebGL and WebGPU draw it alike, skinned
// or not, and a coat is one geometry however many layers it has. The strand pictures are made in code.
// A coat thins out by itself with distance (half its layers, then none), so a herd far away costs nothing.
// Kit use: creatures (creature.js) and people's hair (human.js); games reach it as gs.models.fur.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, RepeatWrapping, RGBAFormat, SkinnedMesh, UnsignedByteType, Vector3 } from 'three';
import { pbr, HD } from '../hd3d.js';
import { shell } from './fur-shell.js';

const PI = Math.PI, TAU = PI * 2, mn = Math.min, mx = Math.max;
const rng = s => { let a = (s | 0) || 1; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

// ================================================================= the pictures of strands
const PICS = new Map(), SIZE = 256;
/** How many strands across one picture: what `tile` is divided by to space them. */
export const ACROSS = { fur: 32, hair: 36 };
/**
 * The picture a coat is cut by, made once: alpha is how high the strand at each point stands (0 none .. 1 the
 * longest), the colour is that strand's own shade (a multiplier). 'fur': strands on end, a thick short undercoat
 * with longer guard hairs through it; 'hair': long strands lying side by side, running along v.
 */
export function strands(kind = 'fur', seed = 1) {
  const key = kind + ':' + seed, had = PICS.get(key); if (had) return had;
  const S = SIZE, Hh = new Float32Array(S * S), Tt = new Float32Array(S * S).fill(.72), r = rng(seed * 7919 + (kind === 'hair' ? 31 : 17));
  const put = (x, y, a, tint) => { const j = ((y % S + S) % S) * S + (x % S + S) % S; if (a > Hh[j]) { Hh[j] = a; Tt[j] = tint; } };
  if (kind === 'hair') {
    // each strand: a wavering line down the picture, tallest along its middle, a little higher and lower along its length
    const lay = (G, w0, w1, h0, h1, t0, t1) => {
      const c = S / G;
      for (let j = 0; j < G; j++) {
        const w = c * (w0 + (w1 - w0) * r()), hh = h0 + (h1 - h0) * r(), tint = t0 + (t1 - t0) * r(), k1 = 1 + Math.floor(r() * 2), p1 = r() * TAU, k2 = 1 + Math.floor(r() * 3), p2 = r() * TAU, off = (r() - .5) * .5 * c;
        for (let y = 0; y < S; y++) {
          const cx = (j + .5) * c + off + c * .3 * Math.sin(y / S * TAU * k1 + p1), h = hh * (.74 + .26 * Math.sin(y / S * TAU * k2 + p2));
          for (let x = Math.floor(cx - w); x <= Math.ceil(cx + w); x++) { const dx = x + .5 - cx, k = 1 - dx * dx / (w * w); if (k > 0) put(x, y, h * k, tint); }
        }
      }
    };
    lay(ACROSS.hair * 2, .75, 1, .22, .55, .58, .78); lay(ACROSS.hair, .5, .8, .55, 1, .78, 1);
  } else {
    // each strand seen from its tip: round, tallest in the middle, so it is thinner the higher up it is cut. Real fur grows in locks: the strands
    // near each other gather to a point at their tips (oil, and lying against each other), so a coat shows tufts with dark partings between
    // them, not an even pile like a toy's plush. Here the strands of a lock lean to its middle the further up they are (put in again higher
    // up, nearer the middle; the short undercoat stays even, so the skin is covered at the roots), the middle of a lock is tallest and
    // each lock is its own length and a little its own shade
    const LG = Math.round(ACROSS.fur / 2.6), lc = S / LG, locks = [];
    for (let gy = 0; gy < LG; gy++) for (let gx = 0; gx < LG; gx++) locks.push([(gx + .2 + .6 * r()) * lc, (gy + .2 + .6 * r()) * lc, .72 + .4 * r(), .9 + .2 * r()]);
    const lockOf = (x, y) => { let best = null, bd = 1e9; const gx = Math.floor(x / lc), gy = Math.floor(y / lc);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const L = locks[((gy + j + LG) % LG) * LG + (gx + i + LG) % LG], dx = ((L[0] - x + S * 1.5) % S) - S / 2, dy = ((L[1] - y + S * 1.5) % S) - S / 2, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = [L, dx, dy, Math.sqrt(d)]; } }
      return best; };
    const coat = (G, r0, r1, h0, h1, t0, t1) => {
      const c = S / G;
      for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
        const x0 = (gx + .15 + .7 * r()) * c, y0 = (gy + .15 + .7 * r()) * c, [L, ldx, ldy, ld] = lockOf(x0, y0), edge = Math.min(1, ld / (lc * .75));
        const pull = h0 > .4 ? .38 : 0, cx = x0 + ldx * pull, cy = y0 + ldy * pull;
        const rad = c * (r0 + (r1 - r0) * r()), h = (h0 + (h1 - h0) * r()) * L[2] * (1 - .38 * edge * edge), tint = (t0 + (t1 - t0) * r()) * L[3] * (1 - .12 * edge);
        for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++) for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++) { const dx = x + .5 - cx, dy = y + .5 - cy, k = 1 - (dx * dx + dy * dy) / (rad * rad); if (k > 0) put(x, y, h * k, tint); }
      }
    };
    coat(ACROSS.fur * 2, .78, .98, .24, .52, .6, .78); coat(ACROSS.fur, .44, .62, .6, 1, .8, 1);
  }
  const D = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { const t = Math.round(mn(1, Tt[i]) * 255); D[i * 4] = D[i * 4 + 1] = D[i * 4 + 2] = t; D[i * 4 + 3] = Math.round(mn(1, Hh[i]) * 255); }
  const tex = new DataTexture(D, S, S, RGBAFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = RepeatWrapping; tex.magFilter = LinearFilter; tex.minFilter = LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.colorSpace = NoColorSpace; tex.anisotropy = 4;
  tex.name = 'gs-strands:' + key; tex.needsUpdate = true;
  PICS.set(key, tex); return tex;
}

// the shell, one geometry every layer shares: fur-shell.js
// ================================================================= the layers' materials (shared by every coat of one kind)
const MATS = new Map();
function layer(o, i, L) {
  const key = [o.kind, o.seed, L, i, o.rough, o.root, o.tip, o.colour, o.aniso, o.sheen].join('|'); let m = MATS.get(key);
  if (!m) {
    const t = i / L, sh = o.sheen > 0 && t > .45 ? o.sheen * (t - .3) / .7 : 0;
    // (aniso: a shine stretched across the strands, as off real hair: three's own anisotropy, along the picture's u, which runs across them;
    // sheen: the pale rim the tips of a coat catch against the light, on its outer half only, where the tips are)
    m = pbr(o.colour, { rough: o.rough, vertexColors: true, map: strands(o.kind, o.seed), alphaTest: (i - .5) / L, aniso: o.aniso || 0, ...(sh ? { sheen: sh, sheenColor: '#c4beb2', sheenRoughness: .5 } : {}) });
    m.color.multiplyScalar(o.root + (o.tip - o.root) * Math.pow(t, .8));   // (dark at the roots, where little light gets in)
    m.name = `fur:${o.kind}:${i}/${L}`; MATS.set(key, m);
  }
  return m;
}

const LAYERS = [0, 5, 7, 10], NEAR = 260, FAR = 120, wp = new Vector3();
/** How many layers a coat gets on this phone unless it is told: none on the slowest, 5, 7 and 10 as phones get faster. */
const layersHere = () => LAYERS[HD.tier] ?? 7;
/**
 * Fur or hair on a mesh, in layers (see the top of this file). mesh: a Mesh or a SkinnedMesh; its vertex colours
 * colour the coat. Options:
 * length (how long the strands are, in the mesh's own units: .03), where (how much of that at each point: a
 * Float32Array of 0..1 a point, or (i, x, y, z) => 0..1; 0 where none grow), index (the triangles to cover, as
 * indices: the mesh's own otherwise), kind ('fur' strands on end | 'hair' long strands lying together), tile (how
 * wide the strand picture is on the surface, mesh units: .1; fur has 32 strands across it), uv ('box', or for hair
 * { centre, crown, around, droop }: strands streaming from the crown of a head whose middle is centre), lean (0..1.5:
 * how far the strands lie over: .5), flow ([x, y, z] or (x, y, z, nx, ny, nz) => [x, y, z]: the way they lie: down
 * and back along -z otherwise), thin (no strand longer than this much of how thick the mesh is where it grows: .45;
 * 0: any length), layers (how many: by the phone's quality unless given: 0 on the slowest, where a coat is then
 * only the mesh itself, 5, 7 and 10 on faster ones), rough, root and tip
 * (how dark the roots and how light the tips: .65, 1.5), colour (a tint over the vertex colours), seed (which
 * picture of strands), auto (false: don't thin out with distance), size (how big
 * the furry thing is, mesh units, for that: twice its bounding sphere's radius otherwise), colors (the strands'
 * colours where they differ from the mesh's: a Float32Array, three a point), cover (how thick the coat is at each point
 * besides its length, 0..1: a Float32Array), aniso (0..1: a shine stretched across the strands, as off hair), sheen (0..1: a pale
 * rim on the outer layers, the light the tips of a coat catch: gs.models.creature's fur has .8), shell
 * (another coat's `shell`, to share its geometry: twins).
 * Returns the coat: shells (its meshes, outermost first, children of the mesh), layers, shell, tris (drawn at
 * full), length and lean (set them any time: a cat's fur standing up, a coat flattened by wind or water), level
 * (0, .5 or 1: how much of it is showing), see(camera, screenHeight) (sets level for a camera, as auto does),
 * dispose().
 */
export function fur(mesh, o = {}) {
  if (!mesh?.isMesh) throw new Error('gs.models.fur: give it a mesh');
  const L = mx(0, Math.round(o.layers ?? layersHere()));
  if (!L) return { shells: [], layers: 0, shell: null, tris: 0, length: 1, lean: o.lean ?? .5, level: 0, see: () => 0, dispose() {} };   // (a phone that draws no fur: the mesh as it was)
  const g = o.shell || shell(mesh.geometry, o), skinned = !!mesh.isSkinnedMesh && !!mesh.skeleton;
  const look = { kind: o.kind === 'hair' ? 'hair' : 'fur', seed: o.seed ?? 1, rough: o.rough ?? .86, root: o.root ?? .65, tip: o.tip ?? 1.5, colour: o.colour ?? o.color ?? '#ffffff', aniso: o.aniso || 0, sheen: o.sheen || 0 };
  const shells = [], info = g.userData.fur;
  for (let i = L; i >= 1; i--) {   // the outermost first: what it covers of the ones below is then not drawn at all
    const mat = layer(look, i, L), m = skinned ? new SkinnedMesh(g, mat) : new Mesh(g, mat);
    m.name = 'fur' + i; m.castShadow = false; m.receiveShadow = mesh.receiveShadow; m.renderOrder = (mesh.renderOrder || 0) + 1 + (L - i) * .001;
    m.userData.noLod = m.userData.noBatch = m.userData.noOcclude = true; m.userData.fur = i / L; m.raycast = () => {};
    if (skinned) { m.bind(mesh.skeleton, mesh.bindMatrix); m.boundingSphere = (mesh.boundingSphere || g.boundingSphere).clone(); m.boundingSphere.radius += info.longest * 1.6; }
    mesh.add(m); shells.push(m);
  }
  let lean = o.lean ?? .5, length = 1, level = 1, top = 0, since = 0;
  // how big it is on screen, in pixels, for a camera
  const big = o.size ?? (mesh.boundingSphere || g.boundingSphere).radius * 2;
  const pixels = (cam, h) => { const e = mesh.matrixWorld.elements; return big * Math.hypot(e[0], e[1], e[2]) / (2 * mx(.05, wp.setFromMatrixPosition(cam.matrixWorld).distanceTo(_at.setFromMatrixPosition(mesh.matrixWorld))) * Math.tan((cam.fov || 50) * PI / 360)) * h; };
  const pick = px => { coat.level = px > (level >= 1 ? NEAR * .9 : NEAR) ? 1 : px > (level > 0 ? FAR * .9 : FAR) ? .5 : 0; };
  // a strand is an arc: straight out of the skin, bending over the way it lies by `lean` at its tip
  const set = () => { const b = lean * 1.3; for (const m of shells) { const t = m.userData.fur; m.morphTargetInfluences[0] = length * (b > 1e-3 ? Math.sin(b * t) / b : t); m.morphTargetInfluences[1] = length * (b > 1e-3 ? (1 - Math.cos(b * t)) / b : 0); } };
  const show = () => { shells.forEach((m, k) => { m.visible = level >= 1 || (level > 0 && (L - k) % 2 === 0); }); };
  set();
  const coat = {
    shells, layers: L, shell: g, tris: info.tris * L,
    get lean() { return lean; }, set lean(v) { lean = mx(0, +v || 0); set(); },
    get length() { return length; }, set length(v) { length = mx(0, +v || 0); set(); },
    get level() { return level; }, set level(v) { const l = v >= 1 ? 1 : v > 0 ? .5 : 0; if (l !== level) { level = l; show(); } },
    /** Shows all, half or none of the layers by how big the mesh is on screen for this camera. */
    see(cam, screenH = 800) { if (cam?.isPerspectiveCamera) pick(pixels(cam, screenH)); return level; },
    dispose() { for (const m of shells) m.removeFromParent(); shells.length = 0; if (mesh.onBeforeRender === watch) mesh.onBeforeRender = before; if (!o.shell) g.dispose(); },
  };
  // by itself: the biggest any camera saw the mesh in the last tenth of a second decides (a shadow or mirror camera
  // far off can't strip a coat the player is looking at)
  const before = mesh.onBeforeRender, clock = typeof performance !== 'undefined' ? performance : Date;
  function watch(r, scene, cam, ...rest) {
    before.call(this, r, scene, cam, ...rest);
    if (!cam?.isPerspectiveCamera || scene?.overrideMaterial) return;
    const px = pixels(cam, r.getRenderTarget?.()?.height || r.domElement?.height || 800); if (px > top) top = px;
    const now = clock.now(); if (now - since > 100) { pick(top); top = 0; since = now; }
  }
  if (o.auto !== false) mesh.onBeforeRender = watch;
  return coat;
}
const _at = new Vector3();
fur.layers = layersHere;
/** The shell geometry by itself (to make once and hand to several coats as `shell`). */
fur.shell = shell;
/** The picture of strands for a kind and seed (a DataTexture: alpha is each strand's height). */
fur.strands = strands;
