// Kit test part "gen": node scripts/kit-test.mjs gen   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { dungeon, cave, maze, islands, pattern, fov, loadGen, proven, reach } = await import('../../src/kit/gen.js');
  await loadGen();
  const a = dungeon(40, 30, { seed: 7 }), b2 = dungeon(40, 30, { seed: 7 });
  assert.equal(a.text, b2.text, 'same seed, same dungeon'); assert.ok(a.text.includes('S') && a.text.includes('E') && a.rooms.length > 1);
  assert.ok(cave(40, 30, { seed: 1 }).text.includes('.')); assert.ok(maze(21, 21, { seed: 1 }).grid.length === 21); assert.ok(/[~.^]/.test(islands(32, 32, { seed: 3 }).text));
  const pt = pattern('..#..\n.###.\n..#..\n.....', 16, 16, { seed: 2 }); assert.ok(pt && pt.grid.length === 16);
  const seen = fov('#####\n#...#\n#...#\n#####', 2, 1, 5); assert.ok(seen.has('3,2') && seen.has('0,0'));
  // proven levels: keeps making until one passes; reach() measures the walk
  assert.equal(reach('S..#\n.#.E\n....', 'S', 'E'), 4, 'reach counts steps round walls');
  assert.equal(reach('S#E', 'S', 'E'), -1, "reach: can't get through");
  let made = 0;
  const pv = proven(sd => { made++; return cave(30, 20, { seed: sd }); }, l => { const n = reach(l.text, 'S', 'E'); return n > 0 && n; }, { seed: 4, tries: 6 });
  assert.ok(pv.level && pv.score > 0 && made === 6, 'proven keeps the best of its tries');
  const pv2 = proven(sd => cave(30, 20, { seed: sd }), l => { const n = reach(l.text, 'S', 'E'); return n > 0 && n; }, { seed: 4, tries: 6 });
  assert.equal(pv2.level.text, pv.level.text, 'proven is seeded');
  const early = proven(sd => sd, () => true, { seed: 1, good: 1 });
  assert.equal(early.tried, 1, 'stops at the first good one');
  assert.equal(proven(sd => sd, () => false, { tries: 3 }).level, null, 'null when nothing passes');
  console.log('gen: dungeon (seeded), cave, maze, islands, pattern, fov, proven, reach ok');
}
