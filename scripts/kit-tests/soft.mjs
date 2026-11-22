// Kit test part "soft": node scripts/kit-test.mjs soft   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { Soft, Liquid } = await import('../../src/kit/soft.js');
  const s = new Soft({ bounds: [0, 0, 360, 640] });
  const cl = s.cloth(80, 50, 200, 150, 10, 8);
  for (let i = 0; i < 120; i++) s.update(1 / 60);
  const bottom = cl.at(5, 7); assert.ok(bottom.y > 150 && bottom.y < 260, 'cloth hangs: ' + bottom.y);
  assert.ok(s.cut(0, 120, 360, 120) >= 8, 'a swipe cuts the cloth');
  for (let i = 0; i < 120; i++) s.update(1 / 60); assert.ok(cl.at(5, 7).y > 400, 'cut cloth falls');
  const s2 = new Soft({ bounds: [0, 0, 360, 640] }); const j = s2.jelly(180, 300, 50, 16);
  const area = pts => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; } return Math.abs(a / 2); };
  const a0 = area(j.points); for (let i = 0; i < 240; i++) s2.update(1 / 60);
  assert.ok(area(j.points) / a0 > .7, 'jelly keeps its shape after landing');
  const gr = s2.grab(j.points[0].x, j.points[0].y); assert.ok(gr, 'grab a point'); gr.move(200, 100); gr.drop();
  const lq = new Liquid({ bounds: [0, 0, 200, 300] }); lq.pour(100, 50, 60);
  for (let i = 0; i < 240; i++) lq.update(1 / 60);
  assert.ok(lq.list.every(p => Number.isFinite(p.x) && p.y <= 300.5 && p.y > 150), 'liquid settles in the bottom');
  console.log('soft: cloth hangs and cuts, jelly holds, grab, liquid ok');
}
