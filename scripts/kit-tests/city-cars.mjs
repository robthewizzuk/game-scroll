// Kit test part "city-cars": node scripts/kit-test.mjs city-cars   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// the city's cars up close (city-cars.js): seats behind see-through glass close by and none in the shapes further off, the
// paint look on the cars drawn whole only, and the parked cars' glass drawn for those within the props' first distance
{
  const THREE = await import('three'), { carKit, Fleet, ParkedGlass } = await import('../../src/kit/city-cars.js'), { vehicle } = await import('../../src/kit/models/vehicles.js');
  const { lookOf } = await import('../../src/kit/models/vehicle-looks.js'), { looksOf } = await import('../../src/kit/looks.js');
  const tri = g => (g.index ? g.index.count : g.attributes.position.count) / 3, IN = new Set(['lining', 'liner', 'carpet', 'dash', 'dials', 'seat']);
  const k = carKit('saloon'), v = vehicle('car', { style: 'saloon', seed: 3, colour: '#ffffff', finish: 'gloss' });
  const all = []; v.shell.traverse(m => { if (m.isMesh) all.push(m); });   // (its doors' cards and its steering wheel are parts of their own)
  const inner = all.filter(m => IN.has(m.name)).reduce((t, m) => t + tri(m.geometry), 0);
  assert.ok(inner > 1000 && k.glass && tri(k.whole) - tri(k.closed) === inner - tri(k.glass), 'a parked car close by has its inside (' + inner + ' triangles), further off dark glass and none');
  const grp = new THREE.Group(), F = new Fleet(grp, ['saloon', 'hatch'], 4), list = [{ style: 0, x: 0, z: 3, heading: 0, v: 0, colour: '#aa2222' }, { style: 1, x: 200, z: 0, heading: 0, v: 0, colour: '#2244aa' }];
  F.assign(list); F.focus = { x: 0, z: 0 }; F.draw(list, 0, 0);
  const mats = F.close.get(list[0]).body.children.map(m => m.material);
  assert.ok(F.close.size === 1 && mats.some(m => lookOf(m)?.gsCpA) && mats.some(m => m.transparent && lookOf(m)?.gsCgA.value.z > 0) && !looksOf(F.far[0].paint.material).length, 'a car drawn whole wears the paint look and see-through glass; far off, plain paint');
  const pk = [{ style: 0, x: 4, y: 0, z: 0, heading: 0 }, { style: 0, x: 11, y: 0, z: 0, heading: 1 }, { style: 0, x: 30, y: 0, z: 0, heading: 0 }, { style: 1, x: 2, y: 0, z: 2, heading: 0 }];
  const PG = new ParkedGlass(grp, ['saloon', 'hatch'], pk); PG.update(new THREE.Vector3(0, 1.6, 0));
  assert.deepEqual(PG.meshes.map(m => m && m.count), [2, 1], 'the parked cars within 12 m have their glass');
  const initial = F.kits;
  F.dispose(); PG.dispose();
  await (await import('../../src/kit/props.js')).simplifyReady;
  assert.equal(F.kits, initial, 'an early disposal cannot trigger a fresh batch of cars when the simplifier loads');
  console.log('city cars up close: seats behind see-through glass close by, dark glass further off, the paint look on cars drawn whole, the parked cars\' glass ok');
}

// Each style has three ways to use the same shell. The moving and
// parked meshes own separate GPU attributes over the same CPU lists.
{
  const { CITY_CARS, carKit, parkKit } = await import('../../src/kit/city-cars.js');
  const styles = new Set([...Object.values(CITY_CARS).flat(), 'police']);
  for (const style of styles) {
    const { rest, whole, closed, glass, head, tail, wheel, wheels } = carKit(style);
    const moving = rest.index.array, parked = whole.index.array, dark = closed.index.array;
    const mounted = wheel.index.count * wheels.length + head.index.count + tail.index.count;
    const shell = dark.length - glass.index.count - mounted;
    assert.ok(shell > 0 && shell < moving.length, style + ' cabin');
    assert.equal(parked.length, moving.length + mounted);
    assert.deepEqual(moving, parked.subarray(0, moving.length));
    assert.deepEqual(dark.subarray(0, shell), moving.subarray(0, shell));
    assert.deepEqual(dark.subarray(shell + glass.index.count), parked.subarray(moving.length));
    const at = whole.attributes.position.count;
    assert.deepEqual(dark.subarray(shell, shell + glass.index.count), glass.index.array.map(i => i + at));
    for (const name of ['position', 'normal', 'color', 'uv']) {
      const a = rest.attributes[name], b = whole.attributes[name], c = closed.attributes[name];
      assert.notEqual(a, b);
      assert.equal(a.array.buffer, b.array.buffer);
      assert.equal(b.array.buffer, c.array.buffer);
      assert.deepEqual(a.array, b.array.subarray(0, a.array.length));
      if (glass.attributes[name]) assert.deepEqual(c.array.subarray(b.array.length), glass.attributes[name].array);
    }
    assert.equal(parkKit(style).rest[0], whole);
  }
}

// Compare the numeric seam lookup to Three's original string-key weld.
// The closed body includes both paint boundaries and palette UVs.
{
  const { MeshoptSimplifier } = await import('three/examples/jsm/libs/meshopt_simplifier.module.js');
  const { mergeVertices } = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
  const { simplifyReady } = await import('../../src/kit/props.js');
  const { carKit, parkKit } = await import('../../src/kit/city-cars.js');
  await simplifyReady;
  const car = carKit('estate'), parked = parkKit('estate');
  const driving = car.closed.clone();
  const n = driving.index.count - car.head.index.count - car.tail.index.count;
  driving.setIndex(Array.from(driving.index.array.subarray(0, n)));
  for (const [input, keep, actual] of [
    [car.paint, .30, parked.paint[1]], [car.closed, .25, parked.rest[1]],
    [car.paint, .12, car.far.paint], [driving, .10, car.far.rest],
  ]) {
    const g = mergeVertices(input.clone().deleteAttribute('normal'), 1e-4);
    const idx = new Uint32Array(g.index.array), p = g.attributes.position.array;
    const target = Math.max(3, Math.floor(idx.length * keep * .65 / 3) * 3);
    let [out] = MeshoptSimplifier.simplify(idx, p, 3, target, .05, []);
    if (out.length > target * 1.5) out = MeshoptSimplifier.simplifySloppy(idx, p, 3, null, target, .05)[0];
    const ref = g.setIndex(Array.from(out)).toNonIndexed();
    ref.computeVertexNormals();
    assert.deepEqual(Object.keys(actual.attributes), Object.keys(ref.attributes));
    for (const [name, attr] of Object.entries(ref.attributes)) assert.deepEqual(actual.attributes[name].array, attr.array, name);
  }
}
