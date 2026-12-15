// Geometry, material updates, energy, occlusion, moving emissive sources and release.
import assert from 'node:assert/strict';
import { Box3, BoxGeometry, Color, DirectionalLight, Mesh, MeshStandardMaterial, PlaneGeometry, Vector3 } from 'three';
import { SurfaceLight } from '../../src/kit/surface-light.js';
import { lightLinks, MAX_PATCHES, WEIGHT_SCALE } from '../../src/kit/light-links.js';

const floor = () => {
  const g = new PlaneGeometry(4,4,8,8); g.rotateX(-Math.PI/2);
  return new Mesh(g,new MeshStandardMaterial());
};
const colour = (panel, channel) => {
  let sum = 0;
  for (let i = channel; i < panel.map.image.data.length; i += 4) sum += panel.map.image.data[i];
  return sum;
};
const sun = new DirectionalLight('#ffffff', 4);
sun.position.set(0,4,0);

// Empty rows, high bits, the last address and a nearly full enclosure.
{
  const last = 3 * (MAX_PATCHES - 1);
  assert.ok(last < 1024);
  const { links, ends, bytes } = lightLinks([[], [last, .72, 3, .0021], [0, .7, last, .54]], true);
  assert.deepEqual([...ends], [0, 2, 4]); assert.equal(bytes, 28);
  assert.deepEqual([...links].map(v=>v & 1023), [last, 3, 0, last]);
  const w = [...links].map(v=>(v >>> 10) / WEIGHT_SCALE);
  assert.ok(Math.abs(w[0] - .72) <= .5 / WEIGHT_SCALE);
  assert.ok(Math.abs(w[1] - .0021) <= .5 / WEIGHT_SCALE);
  assert.ok(Math.abs(w[2] + w[3] - .98) <= 1 / WEIGHT_SCALE);
}

{
  const a = floor(), b = floor(); b.position.y = 2; b.rotation.x = Math.PI;
  a.material.color.set('#ff0000');
  const light = new SurfaceLight({ sun, ambient:0, spacing:.4, bounces:1 }).add(a).add(b);
  light.update();
  const roof = light.panels[1], red = colour(roof,0);
  assert.ok(red > 0); assert.equal(colour(roof,1),0);
  assert.equal(light.info.linkBytes, 4 * (light.info.links + light.info.patches));
  assert.equal(light.info.updates,1);
  const cached = roof.map.version;
  for (let i=0; i<120; i++) light.update();
  assert.equal(light.info.updates,1); assert.equal(roof.map.version, cached);
  a.material.color.set('#00ff00'); light.update();
  assert.equal(colour(roof,0),0); assert.equal(colour(roof,1),red);
  sun.intensity = 0; light.update();
  assert.equal(colour(roof,1),0); assert.equal(light.info.builds,1);
  sun.intensity = 4;
  light.block(new Box3(new Vector3(-4,1,-4),new Vector3(4,1.1,4))).update();
  assert.equal(colour(roof,1),0); assert.equal(light.info.links,0);
  assert.equal(light.info.builds,2); assert.equal(light.info.patches,200);
  assert.throws(() => light.add(floor()));
  let freed = 0; roof.map.addEventListener('dispose', () => freed++);
  light.remove(); light.remove();
  assert.equal(a.material.lightMap,null); assert.equal(a.material.lightMapIntensity,1); assert.equal(freed,1);
}
{
  const box = new Mesh(new BoxGeometry(2,3,4,2,3,4),new MeshStandardMaterial());
  const original = box.geometry.attributes.uv.array.slice();
  for (const face of ['+x','-x','+y','-y','+z','-z']) {
    const light = new SurfaceLight({ spacing:.02 }).add(box, {face});
    light.update();
    assert.ok(light.info.patches <= 320 && light.info.bytes <= 1400);
    const normal = light.patches[0].n;
    assert.equal(normal[face[1]], face[0] === '+' ? 1 : -1);
    assert.equal(box.material.lightMap.channel,1);
    const attrs = box.geometry.attributes;
    assert.ok(attrs.uv1.array.some(u=>u>0)); assert.ok(attrs.uv1.array.some(u=>u===0));
    assert.deepEqual(attrs.uv.array,original);
    light.remove(); assert.equal(attrs.uv1,undefined);
  }
  assert.throws(() => new SurfaceLight().add(box), /face/);
}
{
  const terrain = floor(), s = {
    ox:-2, oz:-2, h:1, P:new Float32Array([1, .25, 2, 1]), N:1, alive:1, stamp:1, drop:.1,
  };
  const fluid = { sim:s, look:{colour:new Color('#ff3100')} };
  const l = new SurfaceLight({ spacing:.4, bounces:0 }).add(terrain).fromFluid(terrain,fluid);
  const side = sign => l.patches.reduce((n,a,i) => n + (a.p.x * sign > 0 ? l.received[i*3] : 0),0);
  const original = s.P.slice(); l.update();
  assert.deepEqual(s.P,original,'lighting reads the positions and leaves the simulation intact');
  const left = side(-1), right = side(1);
  assert.ok(left > right * 3 && left > 0);
  assert.equal(l.info.linkBytes, 4 * (l.info.links + l.info.patches));
  l.update(); assert.equal(l.info.updates,1);
  s.P[0]=3; s.stamp++; l.update();
  assert.ok(side(1) > side(-1)*3); assert.ok(Math.abs(side(1)-left)<.001);
  assert.equal(l.info.builds,1);
  s.alive=0; s.stamp++; l.update();
  assert.equal(colour(l.panels[0],0),0,'no glowing trail after a clear');
  l.remove();
}
