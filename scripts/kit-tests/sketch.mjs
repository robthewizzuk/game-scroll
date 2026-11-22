// Kit test part "sketch": node scripts/kit-test.mjs sketch   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// gs.sketch: sketchy shapes that stay put, ink strokes
{
  const { Sketch, Ink, ink, inkOutline } = await import('../../src/kit/sketch.js');
  const fake = () => { const calls = []; const c = { calls, save() {}, restore() {}, setLineDash(d) { calls.push('dash ' + d.join(',')); }, beginPath() { calls.push('begin'); }, translate(x, y) { calls.push(`at ${x},${y}`); },
    moveTo(x, y) { calls.push(`M${x.toFixed(2)},${y.toFixed(2)}`); }, lineTo(x, y) { calls.push(`L${x.toFixed(2)},${y.toFixed(2)}`); }, bezierCurveTo(...a) { calls.push('C' + a.map(v => v.toFixed(2))); }, quadraticCurveTo(...a) { calls.push('Q' + a.map(v => v.toFixed(2))); },
    closePath() { calls.push('Z'); }, stroke() { calls.push('stroke ' + c.strokeStyle + ' ' + c.lineWidth); }, fill(r) { calls.push('fill ' + c.fillStyle + (r ? ' ' + r : '')); } }; return c; };
  const shape = calls => calls.filter(s => !s.startsWith('at ')).join('|');
  const pen = new Sketch({ stroke: '#123456', strokeWidth: 3 });
  const a = fake(), b = fake(); pen.rect(a, 10, 20, 80, 40, { fill: '#ff0000' }); pen.rect(b, 200, 300, 80, 40, { fill: '#ff0000' });
  assert.ok(a.calls.includes('at 10,20') && b.calls.includes('at 200,300'), 'a shape is drawn where it is asked for');
  assert.equal(shape(a.calls), shape(b.calls), 'and it is the same drawing wherever it is: its wobble stays put');
  assert.equal(pen.remembered, 1, 'worked out once, however often and wherever it is drawn');
  assert.ok(a.calls.some(s => s === 'stroke #123456 3') && a.calls.some(s => s.startsWith('stroke #ff0000')), 'outline in the stroke colour, hatching in the fill colour');
  const solid = fake(); pen.circle(solid, 0, 0, 20, { fill: '#00ff00', fillStyle: 'solid' }); assert.ok(solid.calls.some(s => s.startsWith('fill #00ff00')), 'fillStyle solid fills');
  const none = fake(); pen.rect(none, 0, 0, 30, 30, { stroke: 'none', fill: '#00f', fillStyle: 'solid' }); assert.ok(!none.calls.some(s => s.startsWith('stroke')), 'stroke none draws no outline');
  const other = fake(); new Sketch({ stroke: '#123456', strokeWidth: 3, seed: 2 }).rect(other, 10, 20, 80, 40, { fill: '#ff0000' });
  assert.notEqual(shape(other.calls), shape(a.calls), 'another seed is another hand');
  const again = fake(); new Sketch({ stroke: '#123456', strokeWidth: 3 }).rect(again, 10, 20, 80, 40, { fill: '#ff0000' });
  assert.equal(shape(again.calls), shape(a.calls), 'the same seed draws the same lines every time (a replay looks the same)');
  const ruler = fake(); new Sketch({ roughness: 0, bowing: 0 }).line(ruler, 0, 0, 100, 0); assert.ok(ruler.calls.filter(s => s[0] === 'C').every(s => s.slice(1).split(',').every((v, k) => k % 2 === 0 || Math.abs(+v) < 1e-6)), 'roughness 0 is a ruler');
  const boil = new Sketch({ boil: 8 }), f0 = fake(), f1 = fake(), f2 = fake();
  boil.circle(f0, 0, 0, 20); boil.update(.05); boil.circle(f1, 0, 0, 20); boil.update(.1); boil.circle(f2, 0, 0, 20);
  assert.equal(shape(f0.calls), shape(f1.calls), 'boil: the wobble holds between changes'); assert.notEqual(shape(f0.calls), shape(f2.calls), 'and changes 8 times a second');
  for (let k = 0; k < 40; k++) { boil.update(.13); boil.circle(fake(), 0, 0, 20); } assert.equal(boil.remembered, 3, 'boil goes round three drawings, not a new one every time');
  const all = fake(); pen.ellipse(all, 0, 0, 30, 20); pen.line(all, 0, 0, 50, 10); pen.poly(all, [[0, 0], [40, 0], [20, 30]], { fill: '#abc' }); pen.lines(all, [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }], { dash: [4, 4] });
  pen.curve(all, [[0, 0], [10, 20], [20, 0], [30, 20]]); pen.arc(all, 0, 0, 20, 0, Math.PI, { closed: true, fill: '#abc' }); pen.path(all, 5, 5, 'M0 0 L30 0 L30 30 Z', { fill: '#def' });
  assert.ok(all.calls.includes('dash 4,4') && all.calls.filter(s => s.startsWith('stroke')).length >= 7, 'ellipse, line, poly, lines, curve, arc and path all draw');
  const grow = new Sketch(); for (let k = 0; k < 500; k++) grow.rect(fake(), 0, 0, 10 + k, 10); assert.ok(grow.remembered <= 300, 'shapes remembered are capped');
  // ink
  const pts = Array.from({ length: 30 }, (_, k) => ({ x: k * 10, y: 100 }));
  const out = inkOutline(pts, { size: 12, thinning: 0 }); const ys = out.map(p => p[1]), xs = out.map(p => p[0]);
  assert.ok(Math.abs(Math.max(...ys) - 106) < 1.5 && Math.abs(Math.min(...ys) - 94) < 1.5, 'an even stroke of size 12 is 12 wide: ' + Math.min(...ys).toFixed(1) + '..' + Math.max(...ys).toFixed(1));
  assert.ok(Math.min(...xs) < 0 && Math.max(...xs) > 290, 'with round ends past its first and last points');
  const mids = o => { const q = inkOutline(pts, o), w = x => { const near = q.filter(p => Math.abs(p[0] - x) < 6).map(p => p[1]); return Math.max(...near) - Math.min(...near); }; return [w(15), w(150)]; };
  const [end, mid] = mids({ size: 12, thinning: 0, taper: 60 }); assert.ok(end < mid * .6, 'taper thins the ends: ' + end.toFixed(1) + ' against ' + mid.toFixed(1));
  const line = new Ink({ size: 10 }); assert.equal(line.draw(fake()), false, 'no points, nothing drawn');
  for (const p of pts) line.add(p.x, p.y); line.add(290, 100); assert.equal(line.length, 30, 'the same point twice is added once');
  const o1 = line.outline(); assert.equal(line.outline(), o1, 'the outline is remembered between frames'); line.add(300, 100); assert.notEqual(line.outline(), o1, 'and worked out again when a point is added');
  const drawn = fake(); assert.equal(line.end().draw(drawn), true); assert.ok(drawn.calls.filter(s => s[0] === 'Q').length > 20 && drawn.calls.at(-1).startsWith('fill #111111'), 'drawn as one smooth filled shape');
  assert.ok(line.hit(150, 103) && line.hit(150, 110, 6) && !line.hit(150, 120) && !line.hit(400, 100), 'hit(x, y, r) says whether a point is on the ink');
  const once = fake(); assert.equal(ink(once, [[0, 0], [20, 10], [40, 0]], { color: '#00f', size: 6 }), true); assert.ok(once.calls.at(-1) === 'fill #00f');
  const far = inkOutline([[0, 0], [100, 0]], { size: 10, thinning: 0, spacing: 5 }), sparse = inkOutline([[0, 0], [100, 0]], { size: 10, thinning: 0 });
  assert.ok(far.length > sparse.length && far.filter(p => p[0] > 20 && p[0] < 80).length >= 10, 'spacing adds points along a line through far-apart points');
  assert.equal(inkOutline({ points: [{ x: 0, y: 0, pressure: .2 }, { x: 30, y: 0, pressure: 1 }, { x: 60, y: 0, pressure: .2 }] }, { pressure: true, size: 20 }).length > 8, true, 'a gs.strokes Stroke and its own pressure work');
  console.log('gs.sketch: shapes that stay put, seeds, boil, every shape; ink width, taper, hit and memory ok');
}
