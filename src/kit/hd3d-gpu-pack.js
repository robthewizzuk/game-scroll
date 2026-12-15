// The high-cost part of tiny screen-space GI can be a full-resolution
// reflectance attachment. Reuse the existing RGBA8 normal target instead.
// RG holds an octahedral view normal. BA holds diffuse RGB in sqrt space at
// 32 × 63 × 32 levels. One fewer green level reserves alpha 255 for the
// existing water/glass/noAO layout. A cleared texel remains the zero vector.
// Only for nearest, single-sample reads. Resolving packed values would
// interpolate bits across silhouettes.
import { Fn, vec2, vec3, vec4, abs, dot, max, floor, clamp, normalize, select, sign, unpackRGBToNormal } from 'three/tsl';

const reflect = xy => xy.yx.abs().oneMinus().mul(sign(xy.add(.0000001)));

export const packSurface = Fn(([n,c]) => {
  const p = n.xy.div(max(.00001, dot(abs(n),vec3(1)))).toConst();
  const uv = select(n.z.lessThan(0), reflect(p), p).mul(127).add(128);
  const rgb = floor(clamp(c,0,1).sqrt().mul(vec3(31,62,31)).add(.5)).toConst();
  const code = dot(rgb, vec3(32,1024,1)).toConst();
  const high = floor(code.div(256)).toConst();
  return vec4(uv,code.sub(high.mul(256)),high).div(255);
});

export const unpackSurfaceNormal = Fn(([texel]) => {
  const xy = texel.xy.mul(255).sub(128).div(127).toConst();
  const z = dot(abs(xy),vec2(1)).oneMinus().toConst();
  const n = normalize(vec3(select(z.lessThan(0),reflect(xy),xy),z));
  const covered = select(texel.a.greaterThan(.99),unpackRGBToNormal(texel.rgb),n);
  return select(texel.x.add(texel.y).lessThan(.001),vec3(0),covered);
});

export const unpackSurfaceDiffuse = Fn(([texel]) => {
  const code = floor(dot(texel.ba,vec2(255,65280)).add(.5)).toConst();
  const g = floor(code.div(1024)).toConst(), rb = code.sub(g.mul(1024)).toConst();
  const r = floor(rb.div(32)).toConst();
  const rgb = vec3(r,g,rb.sub(r.mul(32))).div(vec3(31,62,31)).toConst();
  return select(texel.a.greaterThan(.99),vec3(0),rgb.mul(rgb));
});
