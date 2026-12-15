// Kit test part "ui": node scripts/kit-test.mjs ui   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { UI, loadUI } = await import('../../src/kit/ui.js');
  let threw = null; try { new UI(100, 100, {}); } catch (e) { threw = e; } assert.ok(!threw || threw.kitLoading, 'UI before load throws StillLoading');
  await loadUI();
  const taps = [], items = Array.from({ length: 20 }, (_, i) => ({ id: 'item' + i, h: 64, tap: true }));
  const ui = new UI(360, 640, { dir: 'column', pad: 16, gap: 10, children: [{ id: 'title', h: 48 }, { id: 'list', grow: 1, scroll: 'y', gap: 8, children: items },
    { dir: 'row', gap: 8, h: 56, children: [{ id: 'buy', grow: 1, tap: true }, { id: 'back', w: 96, tap: true }] }] });
  ui.on('tap', n => taps.push(n.id));
  const b = id => ui.node(id).box;
  assert.deepEqual(b('back'), { x: 248, y: 568, w: 96, h: 56 }, 'flex layout'); assert.equal(b('list').h, 484, 'scroll list fills the space left');
  ui.down(250, 570, 1); ui.up(250, 570, 1); assert.deepEqual(taps, ['back'], 'tap');
  ui.down(180, 400, 2); for (let i = 1; i <= 10; i++) { ui.move(180, 400 - i * 20, 2); ui.update(1 / 60); } ui.up(180, 200, 2);
  for (let i = 0; i < 120; i++) ui.update(1 / 60);
  assert.ok(b('item0').y < 0 && taps.length === 1, 'drag scrolls (no tap)');
  ui.focus('item19'); ui.key('Enter', true); ui.key('Enter', false); assert.equal(taps.at(-1), 'item19', 'focus and press with keys');
  assert.ok(b('item19').y + 64 <= b('list').y + b('list').h + .5, 'focusing scrolls it into view');
  let n = 0; ui.each(() => n++); assert.ok(n > 5 && n < 26, 'only visible boxes are drawn: ' + n);
  ui.free();
  console.log('ui: flex layout, tap, scroll, focus, keys, culling ok');
}

{
  // the on-screen keyboard: typing, suggestions, shift and caps lock, the numbers page, a fat finger, held backspace, a real keyboard
  const { Keyboard } = await import('../../src/kit/ui.js');
  const names = ['binoculars', 'bagel', 'banjo', 'apple'];
  const kb = new Keyboard({ x: 0, y: 400, w: 360, h: Keyboard.height(360, true), enter: 'Make', suggest: t => { const w = t.split(' ').pop(); return w ? names.filter(n => n.startsWith(w)) : []; } });
  const key = id => kb.keys.find(k => k.id === id), tap = id => { const k = key(id); kb.down(k.x + k.w / 2, k.y + k.h / 2); kb.up(k.x + k.w / 2, k.y + k.h / 2); kb.update(.1); };
  for (const ch of 'ba') tap(ch);
  assert.equal(kb.text, 'ba'); assert.deepEqual(kb.suggestions, ['bagel', 'banjo'], 'suggestions');
  tap('s1'); assert.equal(kb.text, 'banjo ', 'a suggestion takes the last word');
  tap('back'); assert.equal(kb.text, 'banjo');
  tap('enter'); assert.equal(kb.next(), 'banjo'); assert.equal(kb.next(), null, 'each entered once');
  kb.clear(); tap('shift'); tap('a'); tap('b'); assert.equal(kb.text, 'Ab', 'shift for one letter');
  kb.update(1); tap('shift'); tap('shift'); tap('c'); tap('d'); assert.equal(kb.text, 'AbCD', 'shift twice: caps lock');
  tap('shift'); tap('page'); tap('1'); tap('2'); tap('page'); tap('e'); assert.equal(kb.text, 'AbCD12e', 'the numbers page');
  const q = key('q'); assert.equal(kb.hit(q.x + q.w + 1, q.y + q.h / 2).id, 'q', 'between keys: the nearest in its row');
  const b = key('back'); kb.down(b.x + 5, b.y + 5); for (let i = 0; i < 60; i++) kb.update(1 / 60); kb.up(b.x + 5, b.y + 5);
  assert.equal(kb.text, '', 'held backspace repeats');
  for (const k of ['h', 'i', ' ', 'x', 'Backspace', 'Enter']) kb.key(k); assert.equal(kb.next(), 'hi', "a real keyboard's keys");
  const w = key('w'), e = key('e'); kb.clear(); kb.down(w.x + 5, w.y + 5); kb.move(e.x + 5, e.y + 5); kb.up(e.x + 5, e.y + 5); assert.equal(kb.text, 'e', 'types the key let go on');
  assert.equal(kb.hit(10, 10), null, 'outside it: no key');
  const small = new Keyboard({ max: 3 }); for (const c of 'abcdef') small.key(c); assert.equal(small.text, 'abc', 'max');
  let drawn = 0; const c = new Proxy({ measureText: t => ({ width: t.length * 6 }) }, { get: (o, k) => o[k] ?? (() => { drawn++; }), set: () => true });
  kb.draw(c); assert.ok(drawn > 40, 'draws');
  kb.layout(0, 0, 720, 300); assert.ok(key('p').x + key('p').w <= 720 && key('enter').y + key('enter').h <= 300, 'laid out again in a new box');
  console.log('ui: keyboard ok');
}

{
  const { UI } = await import('../../src/kit/ui.js');
  const { ownedBy, ownedRound, release } = await import('../../src/kit/cleanup.js');
  const card = {}, panels = [];
  const permanent = ownedBy(card, () => new UI(100, 100, {}));
  let frees = 0;
  for (let i = 0; i < 50; i++) ownedRound(card, () => {
    const ui = new UI(100, 100, { children: [{ id: 'tap', h: 50, tap: true }] });
    ui.down(1, 1);
    const root = ui.root.ynode, free = root.freeRecursive.bind(root);
    root.freeRecursive = () => { frees++; free(); };
    if (i % 2) ui.set({ children: [{ id: 'new', h: 10, tap: true }] });
    panels.push(ui);
  });
  assert(permanent.root && panels.at(-1).root);
  assert(panels.slice(0, -1).every(p => !p.root && !p.list.length && !p.touches.size));
  release(card); release(card); permanent.free();
  assert.equal(frees, 50);
  assert.equal(permanent.root, null);
  assert.equal(panels.at(-1).root, null);
  console.log('ui: repeated resets, tree replacement and manual release free Yoga nodes once');
}
