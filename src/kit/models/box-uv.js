// Box projected texture coordinates (props.js boxUV): plain number work with nothing from the page, so a vehicle's parts can
// be laid out in a worker (vehicle-plan.js). Kit use only.
import { BufferAttribute } from 'three';

// textures laid on by box projection in metres (every part of every prop at the same scale, no stretching)
export function boxUV(g, tile) {
  const P = g.attributes.position, N = g.attributes.normal, uv = new Float32Array(P.count * 2);
  for (let i = 0; i < P.count; i++) {
    const ax = Math.abs(N.getX(i)), ay = Math.abs(N.getY(i)), az = Math.abs(N.getZ(i)), x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const [u, v] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y];
    uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
  }
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  return g;
}
