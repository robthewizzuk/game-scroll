// Camera shots for two people talking, as a film crew frames them (gs.story Talk and gs.cutscene talk() use it): where the camera
// goes and what it looks at, for the one speaking (S, the head's place) and the one listening (L, or null), keeping to one side of
// the line between them (the 180 degree rule: side 1 or -1, kept for the whole talk, so cutting back and forth never flips them).
//   'over': over the listener's shoulder onto the speaker; 'close': on the speaker; 'two': both, from the side; 'wide': both and
//   the place around them. fromSpeaker: true when the line runs from the one speaking (the hero, or the first of the pair, is
//   speaking), so a side is the same side whichever of them speaks.
export const SHOTS = ['over', 'close', 'two', 'wide', 'none'];

export function shotFor(kind, S, L, side = 1, fromSpeaker = false) {
  const base = L || { x: S.x, y: S.y, z: S.z + 2 };
  const a = fromSpeaker ? S : base, b = fromSpeaker ? base : S;
  let dx = b.x - a.x, dz = b.z - a.z; const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
  const sx = -dz * side, sz = dx * side, mid = { x: (S.x + base.x) / 2, y: (S.y + base.y) / 2, z: (S.z + base.z) / 2 };
  const toS = { x: (S.x - base.x) / len, z: (S.z - base.z) / len };   // from the listener towards the speaker
  let at, look;
  if (kind === 'over') { at = { x: base.x - toS.x * .7 + sx * .38, y: base.y + .08, z: base.z - toS.z * .7 + sz * .38 }; look = { x: S.x, y: S.y - .04, z: S.z }; }
  else if (kind === 'close') { at = { x: S.x - toS.x * .95 + sx * .22, y: S.y + .02, z: S.z - toS.z * .95 + sz * .22 }; look = { x: S.x, y: S.y - .03, z: S.z }; }
  else if (kind === 'two') { const d = Math.max(1.6, len * 1.35); at = { x: mid.x + sx * d, y: mid.y + .05, z: mid.z + sz * d }; look = { x: mid.x, y: mid.y - .15, z: mid.z }; }
  else { const d = Math.max(3.5, len * 2.6); at = { x: mid.x + sx * d - toS.x * 1.2, y: mid.y + 1.1, z: mid.z + sz * d - toS.z * 1.2 }; look = { x: mid.x, y: mid.y - .5, z: mid.z }; }
  return { ...at, look };
}
