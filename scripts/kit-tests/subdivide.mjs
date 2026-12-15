// Both versions load Three themselves. Use separate Node processes so the
// legacy UMD module cannot contaminate the ES module or its warnings.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const shapeTest = `
  import * as T from 'three';
  import { createHash } from 'node:crypto';
  const { LoopSubdivision } = await import(process.argv[1]);
  const shapes = [new T.BoxGeometry(1, 2, 3), new T.CylinderGeometry(.5, .7, 1.5, 12),
    new T.IcosahedronGeometry(), new T.TorusGeometry(2, .3, 8, 12), new T.SphereGeometry(2, 16, 10).toNonIndexed()];
  const result = shapes.map(g => {
    const n = (g.index || g.attributes.position).count / 3;
    const mesh = LoopSubdivision.modify(g, n < 100 ? 2 : 1,
      { split: true, flatOnly: true, preserveEdges: true, maxTriangles: 3000 });
    const digest = createHash('sha256').update(JSON.stringify(mesh.groups));
    for (const [key, a] of Object.entries({ index: mesh.index, ...mesh.attributes })) {
      if (!a) continue;
      digest.update(JSON.stringify([key, a.itemSize, a.normalized, a.array.constructor.name, a.count])).update(a.array);
    }
    if (mesh.attributes.position.count <= n * 3 || !mesh.attributes.uv || !mesh.attributes.normal)
      throw new Error('no usable subdivision of ' + g.type);
    return [mesh.attributes.position.count, digest.digest('hex')];
  });
  console.log(JSON.stringify(result));
`;

function run(path) {
  const test = spawnSync(process.execPath, ['--input-type=module', '--eval', shapeTest, path],
    { cwd: fileURLToPath(new URL('../../', import.meta.url)), encoding: 'utf8' });
  assert.equal(test.status, 0, test.stderr);
  if (path.endsWith('.js')) assert.doesNotMatch(test.stderr, /DeprecationWarning|require\(['"]three['"]\)/);
  return JSON.parse(test.stdout);
}

const actual = run('three-subdivide/src/index.js');
assert.deepEqual(actual, run('three-subdivide'), 'the shipped ESM adapter matches the CommonJS path');
console.log('subdivision matches for five meshes, ' + actual.reduce((n, a) => n + a[0], 0) + ' positions');
