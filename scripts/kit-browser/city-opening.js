import { Scene } from 'three';
import { City, cityCrowd, prepareCityCrowd } from '/src/kit/city.js';
import { ownedBy, ownedRound, release, releasePass } from '/src/kit/cleanup.js';

// Exercise the same pose baking and materials the city uses, reusing the
// figure this test already sculpted. Restore the normal cast afterwards.
export function checkCityOpening(ok, figure) {
  const original = City.folk.splice(0, City.folk.length, { ...figure, strands: false });
  const a = {}, b = {}, view = { scene: new Scene() };
  const stage = card => ownedBy(card, () => ownedRound(card, () => prepareCityCrowd(true)));
  try {
    const first = stage(a);
    releasePass(a);
    ok(!first.group.parent && stage(a) === first, 'city opening keeps one detached crowd across retries');
    const other = stage(b);
    let discarded = 0, used = 0;
    first.tex.addEventListener('dispose', () => used++);
    other.tex.addEventListener('dispose', () => discarded++);
    release(b); release(b);
    ok(first !== other && discarded === 1 && !other.kinds.length && !used, 'leaving releases only that card’s crowd');
    const ready = ownedBy(a, () => cityCrowd(view, true));
    release(a);
    ok(ready === first && !used && ready.group.parent === view.scene && view.scene.userData.gsPosed.has(ready),
      'the city takes ownership of the prepared crowd');
    const fresh = cityCrowd({ scene: new Scene() }, true);
    const poses = ready.tex.image.data, direct = fresh.tex.image.data;
    const levels = crowd => crowd.kinds[0].levels.map(l => l.tris).join();
    ok(poses.length === direct.length && poses.every((v, i) => v === direct[i]) && levels(ready) === levels(fresh),
      'prepared and direct construction produce identical poses and detail levels');
    const unused = stage(b);
    const compact = ownedBy(b, () => cityCrowd({ scene: new Scene() }, true, 1));
    ok(!unused.kinds.length && unused !== compact, 'changing street detail discards the unused opening crowd immediately');
    const equal = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
    const ordinary = fresh.folk[0], limited = compact.folk[0];
    const sameMesh = i => {
      const a = ordinary.lods[i].geometry, b = limited.lods[i].geometry;
      return equal(a.index.array, b.index.array) && JSON.stringify(a.groups) === JSON.stringify(b.groups)
        && Object.keys(a.attributes).every(k => equal(a.attributes[k].array, b.attributes[k].array))
        && equal(a.userData.wear, b.userData.wear) && JSON.stringify(a.userData.wearOwn) === JSON.stringify(b.userData.wearOwn);
    };
    ok(compact.minLod === 1 && fresh.minLod === 0 && limited.tris[0] < ordinary.tris[0]
      && sameMesh(1) && sameMesh(2) && equal(direct, compact.tex.image.data),
      'middle-only street figures keep every visible mesh attribute, clothing colour and pose');
    compact.dispose();
    fresh.dispose(); ready.dispose();
    ok(used === 1 && !view.scene.userData.gsPosed.size && !view.scene.children.length, 'city disposal releases the handed-off crowd');
  } finally {
    release(a); release(b);
    City.folk.splice(0, City.folk.length, ...original);
  }
}
