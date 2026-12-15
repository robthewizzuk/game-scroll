// Kit test part "lamps": node scripts/kit-test.mjs lamps   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// Scene lights and the shadow atlas's marker get IDs from different counters.
// A different module load order must not move any real light or lose the marker.
{
  const { KitLampsNode } = await import('../../src/kit/lamps-gpu.js');
  const { TEXTS } = await import('../../src/kit/texts.js');
  const lights = new KitLampsNode(), mark = lights.getBuiltinLights().at(-1);
  const a = { isNode: true, id: mark.id - 1 }, b = { isNode: true, id: mark.id + 1 };
  const builder = { getDataFromNode: () => ({}), context: { materialLightings: [b, a] } };
  assert.deepEqual(lights.setupLightsNode(builder), [a, b, mark]);
  assert.equal(lights.setupLightsNode(builder)[2], mark, 'the same marker observes atlas resizes');
  TEXTS.liveLights = false;
  assert.deepEqual(lights.setupLightsNode(builder), [a, mark, b], 'original mixed ID order');
  TEXTS.liveLights = true;
  a.id = mark.id + 1; b.id = mark.id + 2;
  assert.deepEqual(lights.setupLightsNode(builder), [a, b, mark]);
  lights.dispose();
}

// night lights (lamps.js): the lamp pool, light shapes, shadow slots
{
  const THREE = await import('three'), { LampPool, shapeAt, SHAPES, SLOTS, SLOT_DRAWS } = await import('../../src/kit/lamps.js');
  // the shapes: colours 0..1; a headlight's beam is dark above its cut-off and bright under it; a window's bars are dark, its panes light
  for (let i = 0; i < SHAPES.length; i++) for (let k = 0; k < 64; k++) { const c = shapeAt(i, (k % 8 + .5) / 8, (Math.floor(k / 8) + .5) / 8); assert.ok(c.length === 3 && c.every(x => x >= 0 && x <= (i === 0 ? 2 : 1)), `shape ${SHAPES[i]} gives colours 0..1 (the headlamp's hot spot up to 2)`); }
  assert.ok(shapeAt(0, .35, .3)[0] < .1 && shapeAt(0, .35, .62)[0] > .5, 'a headlight is dark above its cut-off and bright under it');
  assert.ok(shapeAt(1, .5, .3)[0] < .1 && shapeAt(1, .3, .3)[0] > .9, 'a window\'s bars are dark and its panes light');
  const view = () => ({ scene: new THREE.Scene(), lamps: [] }), T = { lights: 4, shadow: 1024 };
  // WebGL: round lamps only make no spot lights (each would rebuild every shader); a lamp with a dir or a shadow makes them, once
  const v1 = view(), P1 = new LampPool(v1, 10), row = [0, 10, 20, 30, 40].map(x => ({ x, y: 5, z: 0 }));
  P1.place(row, 0, 0, 0, 0, T, 2, false, false);
  assert.ok(P1.cones.length === 0 && P1.points.length === 4, 'WebGL: round lamps make four round lights and no spot lights');
  const kept = P1.used.get(row[1]); P1.place(row, 6, 0, 0, 0, T, 2, false, false);
  assert.ok(P1.used.get(row[1]) === kept, 'a lamp keeps its light while it stays among the nearest');
  const lit = [{ ...row[0], dir: [1, 0, 0], shadow: true }, ...row.slice(1)];
  P1.place(lit, 0, 0, 0, 0, T, 2, false, false); const n1 = v1.lamps.length;
  assert.ok(P1.cones.length === 2 && P1.used.get(lit[0]).isSpotLight && P1.used.get(lit[0]).castShadow, 'WebGL: a shadowed lamp with a dir gets a spot light with a shadow');
  P1.place(lit, 30, 0, 0, 0, T, 2, false, false); P1.place(row, 0, 0, 0, 0, T, 2, false, false);
  assert.ok(v1.lamps.length === n1 && v1.lamps.every(l => l.visible), 'WebGL: the pool never shrinks and its lights stay switched on');
  // WebGPU: every lamp near enough is lit; a spot, a tube and a sign get what the lights node reads
  const v2 = view(), P2 = new LampPool(v2, 10), spots = [
    ...Array.from({ length: 12 }, (_, i) => ({ x: i * 3, y: 5, z: 0, shadow: true })),
    { x: 0, y: 1, z: 2, dir: [0, 0, -1], shape: 'headlamp', shadow: true, reach: 20 },
    { x: -2, y: 3, z: 0, tube: [2, 3, 0] }, { x: 0, y: 2, z: -1, rect: { w: 2, h: 1, normal: [0, 0, 1] } }];
  P2.place(spots, 0, 2, 0, 0, T, 2, true, true);
  const L = s => P2.used.get(s).userData.gsLamp, [car, tube, sign] = spots.slice(12);
  assert.ok(spots.every(s => P2.used.get(s)?.intensity > 0), 'WebGPU: all 15 lamps are lit');
  assert.ok(P2.used.get(car).isSpotLight && L(car).shape === 0 && L(car).want && !P2.used.get(car).castShadow, 'a headlight: a spot light with its shape, wanting a shadow from the atlas (not three\'s own)');
  assert.ok(L(tube).kind === 1 && Math.abs(L(tube).ha - 2) < 1e-6 && Math.abs(L(tube).a.x - 1) < 1e-6 && !L(tube).want, 'a tube: its half length and its way');
  assert.ok(L(sign).kind === 2 && L(sign).ha === 1 && L(sign).hb === .5 && Math.abs(L(sign).a.clone().cross(L(sign).b).z - 1) < 1e-6, 'a sign: its half width and height, facing its normal');
  // the scene's world matrices, as drawing works them out, then the slots: the nearest shadowed lamps, a few drawn a frame
  v2.scene.updateMatrixWorld(true); P2.prepare(T, 2);
  const slotted = P2.slots.filter(s => s.light);
  assert.ok(P2.slots.length === SLOTS[2] && slotted.length === SLOTS[2] && slotted.every(s => s.light.userData.gsLamp.near <= Math.min(...spots.filter(x => x.shadow).map(x => L(x).near).sort((a, b) => a - b).slice(SLOTS[2] - 1, SLOTS[2]))), 'the nearest lamps that want a shadow get the slots');
  let drawn = 0; P2.finish(2, () => drawn++);
  assert.ok(drawn === SLOT_DRAWS[2] && P2.stats.waiting === SLOTS[2] - SLOT_DRAWS[2], 'only a few slots are drawn a frame, the rest wait their turn');
  for (let f = 0; f < 3; f++) { P2.prepare(T, 2); P2.finish(2, () => drawn++); }
  assert.ok(P2.slots.every(s => s.ready) && P2.stats.waiting === 0, 'every slot is drawn within a few frames');
  const before = drawn; P2.prepare(T, 2); P2.finish(2, () => drawn++);
  assert.ok(drawn === before, 'a slot nothing moved in is not drawn again');
  assert.ok(L(car).slot >= 0 && L(car).proj && L(car).texel > 0, 'a slotted lamp reads its slot through its matrix');
  console.log('night lights: shapes, a pool that keeps its lights, spot lights on WebGL only when wanted, tubes and signs, shadow slots for the nearest, a few drawn a frame ok');
}

// light from effects (lamps.js): flashes go before the lamps round them, a pool for flashes alone keeps to one light on WebGL, and what is lit lights particles
{
  const THREE = await import('three'), { LampPool, lampLightAt } = await import('../../src/kit/lamps.js');
  const view = () => ({ scene: new THREE.Scene(), lamps: [] }), T = { lights: 4, shadow: 1024 };
  const v = view(), P = new LampPool(v, 10), row = [0, 2, 4, 6, 8, 10].map(x => ({ x, y: 4, z: 0, i: 10 })), flash = { x: 15, y: 1, z: 0, i: 50, reach: 8, rank: .05, col: '#ff8000' };
  P.place([...row, flash], 0, 2, 0, 0, T, 2, false, false);
  assert.ok(P.used.get(flash)?.intensity === 50 && !P.used.get(row[3]) && P.used.get(row[2]), 'WebGL: a flash 15 m off takes one of the four lights before a lamp 6 m off');
  assert.ok(P.lit.n === 4 && [...Array(P.lit.n)].some((_, i) => P.lit.a[i * 8] === 15), 'the lit list holds what was lit, the flash too');
  const out = lampLightAt(P.lit, 15, 1.5, 0, []), none = lampLightAt(P.lit, 15, 1.5, 9, []), weak = lampLightAt(P.lit, 15, 1.5, 4, []);
  assert.ok(out[0] > out[2] && out[0] > 5 && none.every(c => c === 0) && weak[0] > 0 && weak[0] < out[0] / 4, 'its light on a point: its colour, strongest near it, none past its reach');
  assert.ok(lampLightAt(null, 0, 0, 0, [1, 1, 1]).every(c => c === 0), 'no lights, no light');
  // (a pool made for flashes alone, HDView.wantFlashes: one light on WebGL, so a game with no lamps pays for one, not four)
  const v2 = view(), P2 = new LampPool(v2, 7); P2.only = 1;
  P2.place([flash, { ...flash, x: 16 }], 15, 1, 0, 0, T, 2, false, false);
  assert.ok(P2.points.length === 1 && v2.lamps.length === 1, 'WebGL: a pool for flashes alone keeps to one light');
  P2.place([flash, { ...flash, x: 16 }], 15, 1, 0, 0, T, 2, true, true);
  assert.ok(v2.lamps.filter(l => l.intensity > 0).length === 2, 'WebGPU: every flash is lit (clustered lights)');
  console.log('light from effects: flashes before the lamps round them, one light for flashes alone on WebGL, their light on particles ok');
  // The dark lights rest as place() leaves them from the first frame (HDView.lampLights makes four whatever the tier:
  // on a tier of three the first lamp or flash of a round took one away, and three built every lit shader again)
  const seen = v => v.lamps.filter(l => l.visible).length, T3L = { lights: 3, shadow: 512 };
  const v5 = view(), P5 = new LampPool(v5, 26);
  for (let i = 0; i < 4; i++) { const l = new THREE.PointLight('#ffd8a0', 0, 26, 1.6); v5.scene.add(l); v5.lamps.push(l); P5.adopt(l); }
  assert.equal(seen(v5), 4, 'as made: four lights');
  P5.rest(T3L, 1, false, false);
  assert.equal(seen(v5), 3, 'WebGL on a tier of three lights: three shown before any lamp is placed');
  P5.place([flash], 15, 1, 0, 0, T3L, 1, false, false);
  assert.ok(seen(v5) === 3 && v5.lamps.filter(l => l.intensity > 0).length === 1, 'the first flash placed changes no light count');
  P5.place([], 15, 1, 0, 1, T3L, 1, false, false); P5.rest(T3L, 1, false, false);
  assert.ok(seen(v5) === 3 && !v5.lamps.some(l => l.intensity > 0), 'nor does the flash going out');
  P5.rest(T, 2, false, false); assert.equal(seen(v5), 4, 'a tier of four (between rounds): the fourth shows again');
  P5.rest({ lights: 2, shadow: 0 }, 0, false, false); assert.equal(seen(v5), 2, 'a tier of two: two');
  P5.rest(T, 2, true, true); assert.equal(seen(v5), 0, 'WebGPU: dark lights are hidden (clustered lights build nothing)');
  const v6 = view(), P6 = new LampPool(v6, 7); P6.only = 1; { const l = new THREE.PointLight('#ffb060', 0, 8, 1.6); v6.scene.add(l); v6.lamps.push(l); P6.adopt(l); }
  P6.rest(T, 2, false, false); assert.ok(seen(v6) === 1 && v6.lamps.length === 1, 'a pool for flashes alone rests with its one light');
  // (a game that hides its lamps by day, to pay for no lights: the pool at rest leaves them hidden, whatever the tier)
  const v7 = view(), P7 = new LampPool(v7, 6.5);
  for (let i = 0; i < 4; i++) { const l = new THREE.PointLight('#ffd8a0', 0, 6.5, 1.6); l.visible = false; v7.scene.add(l); v7.lamps.push(l); P7.adopt(l); }
  P7.rest(T3L, 1, false, false); P7.rest(T, 2, false, false);
  assert.equal(seen(v7), 0, 'lamps a game hid stay hidden');
  console.log('lamp pool at rest: the tier\'s number of lights from the first frame, none coming or going with the first lamp ok');
  // lamps that swap which is lit ease in and out instead of popping (Parcel Dash's car lights flickered on a Galaxy Z Fold)
  const v3 = view(), P3 = new LampPool(v3, 10), T3 = { lights: 1, shadow: 0 }, row3 = [0, 10, 20, 30, 40, 50, 60, 70, 80].map(x => ({ x, y: 2, z: 0, i: 6 }));
  P3.place(row3, 0, 2, 0, 0, T3, 0, true, true);
  const lit3 = s => P3.used.get(s)?.intensity ?? 0;
  assert.ok(lit3(row3[0]) === 6 && lit3(row3[7]) === 6 && !P3.used.get(row3[8]), 'WebGPU: the first placing puts the nearest eight straight in');
  const comer = { x: 5, y: 2, z: 0, i: 6 }, row4 = [comer, ...row3];
  P3.place(row4, 0, 2, 0, 1 / 30, T3, 0, true, true);
  assert.ok(lit3(comer) > 0 && lit3(comer) < 1.5 && lit3(row3[7]) > 4 && lit3(row3[7]) < 6, 'a lamp that comes in nearer eases in, and the one it pushes out keeps its light while it eases out');
  for (let k = 2; k < 20; k++) P3.place(row4, 0, 2, 0, k / 30, T3, 0, true, true);
  assert.ok(lit3(comer) === 6 && !P3.used.get(row3[7]) && v3.lamps.filter(l => l.intensity > 0).length === 8, 'a moment later: the new one full, the one pushed out dark and its light given back');
  const lamp6 = row4[6]; P3.place(row4.filter(s => s !== row3[3]), 0, 2, 0, 21 / 30, T3, 0, true, true);
  assert.ok(lit3(row3[7]) > 0 && lit3(row3[7]) < 1.5 && lit3(lamp6) > 0, 'one taken away: the next comes in from dark');
  console.log('lamps that swap ease in and out: pushed out lights keep their light while they fade on WebGPU ok');
}
