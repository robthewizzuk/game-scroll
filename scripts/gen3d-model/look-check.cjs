// The picture check for gs.models.generate (the PR check's "generated" job): draws a fixed set of prompts and drawings
// on WebGL and WebGPU (sheet.cjs), and fails when one of them comes out wrong or worse:
//   - what it made: each prompt the thing it should be (police car: a car in the police style), each drawing its shape
//     (half an outline spun round, a fat one puffed up), a named colour in that colour (a yellow taxi is yellow)
//   - that it shows: each thing covers some of its picture and has shading and texture in it (not flat, not black)
//   - the same on both: WebGL and WebGPU draw it about the same size
//   - no worse than before (--base <git ref>: the same set drawn from that commit too): no thing smaller or bigger by
//     half, flatter by more than a third (its texture or shading gone), or a half again as many triangles (each one the
//     base made into the same thing: one it made into another is judged only by what it must be)
// Every picture (this commit's, the base's and where they differ) is saved in --out for a person to look at.
//   node scripts/gen3d-model/look-check.cjs [--base origin/main] [--out dir] [--webgl-only]
const { spawnSync, execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const ROOT = path.resolve(__dirname, '..', '..');
const argv = process.argv.slice(2), opt = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const OUT = path.resolve(opt('--out') || path.join(os.tmpdir(), 'gen3d-look')), BASE = opt('--base');
const BACKENDS = argv.includes('--webgl-only') ? ['webgl'] : ['webgl', 'webgpu'];

// (a colour is judged on a thing's most coloured fifth: its paint, not its tyres, glass and shadow)
// the set: [prompt or drawing, what it must be]
const PROMPTS = [
  ['wooden crate', { is: 'prop:crate' }], ['rusty barrel', { is: 'prop:barrel' }], ['golden pistol', { is: 'weapon:pistol', metal: true, colour: 'yellow' }],
  ['police car', { is: 'vehicle:car', style: 'police' }], ['yellow taxi', { is: 'vehicle:car', style: 'taxi', colour: 'yellow' }],
  ['red sports car', { is: 'vehicle:car', style: 'sports', colour: 'red' }], ['fire engine', { is: 'vehicle:truck', style: 'fire' }],
  ['red brick house', { is: 'building:brick' }], ['mossy stone castle tower', { is: 'fort:tower' }], ['snowy pine tree', { is: 'tree:pine' }],
  ['blue dragon', { is: 'creature:dragon' }], ['glowing cyan rune sword', { is: 'sculpt' }], ['magic staff', { is: 'sculpt' }],
  ['golden crown', { is: 'sculpt', colour: 'yellow' }], ['mushroom', { is: 'sculpt' }], ['dragonscale shield', { is: 'sculpt' }],
  // everyday things, a word it never learned, two things in one, made of something, changed by words
  ['a red apple', { is: 'sculpt:apple', colour: 'red' }], ['a teapot', { is: 'sculpt:teapot' }], ['a kayak', { is: 'vehicle:boat' }],
  ['a cat on a table', { is: 'creature:cat' }], ['a car made of ice', { is: 'vehicle:car' }], ['a giant spiky donut', { is: 'sculpt:donut' }],
  ['a hippo', { is: 'creature:hippo' }], ['a pirate ship', { is: 'sculpt:pirate ship' }], ['a shield with a lion on it', { is: 'sculpt' }],
  // animals on the creature builder (fur, skin), and a toy one kept a figure
  ['a lion', { is: 'creature:lion' }], ['a grey wolf', { is: 'creature:wolf' }], ['a toy elephant', { is: 'sculpt:elephant' }],
  // a thing named wins over what its last word or the words before it say
  ['a rocking horse', { is: 'sculpt:rocking horse' }], ['a picnic table', { is: 'sculpt:bench seat' }], ['a log cabin', { is: 'building:timber' }],
  ['a ruby', { is: 'sculpt:cut gem' }], ['a glowing spikes', { is: 'sculpt:spikes' }],
];
const DRAWINGS = [['vase', { shape: 'lathe' }], ['blob', { shape: 'puff' }], ['star', { shape: 'extrude' }], ['sword', { shape: 'extrude' }]];
const COLOUR = { yellow: ([r, g, b]) => r > b + 30 && g > b + 20, red: ([r, g, b]) => r > g + 30 && r > b + 30, blue: ([r, g, b]) => b > r + 15 };

function sheet(cwd, backend, tag, port) {
  const png = path.join(OUT, `${tag}-${backend}.png`), json = path.join(OUT, `${tag}-${backend}.json`);
  const args = [path.join(cwd, 'scripts/gen3d-model/sheet.cjs'), png, 'prompts=' + PROMPTS.map(p => p[0]).join('|'), 'sketch=' + DRAWINGS.map(d => d[0]).join(','),
    'mode=freeform', 'metrics', 'cols=5', 'cell=240x220', 'seed=3', ...(backend === 'webgpu' ? ['--webgpu'] : [])];
  const r = spawnSync('node', args, { cwd, env: { ...process.env, PORT: String(port), SHEET_JSON: json }, encoding: 'utf8', timeout: 20 * 60000 });
  const tail = (r.stdout + r.stderr).split('\n').filter(l => l && !/deprecat|require\(|trace-dep/i.test(l));
  if (r.status !== 0 || !fs.existsSync(json)) return { error: tail.slice(-12).join('\n') || 'sheet.cjs failed' };
  return { png, ...JSON.parse(fs.readFileSync(json, 'utf8')) };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const fails = [], notes = [], say = (bad, s) => (bad ? fails : notes).push(s);
  const mine = {};
  for (const [i, be] of BACKENDS.entries()) {
    mine[be] = sheet(ROOT, be, 'this', 4301 + i);
    if (mine[be].error) { console.log(`FAIL drawing the set on ${be}:\n${mine[be].error}`); process.exit(1); }
  }
  // 1. what each one is, and that it shows
  const all = [...PROMPTS.map(([p, want]) => [p, want]), ...DRAWINGS.map(([d, want]) => ['sketch: ' + d, want])];
  for (const be of BACKENDS) {
    mine[be].cells.forEach((c, i) => {
      const [label, want] = all[i], is = c.domain + (c.kind ? ':' + c.kind : '');
      if (be === 'webgl') {
        if (want.is && is !== want.is) say(true, `"${label}" made ${is}, not ${want.is}`);
        if (want.style && c.style !== want.style) say(true, `"${label}" has the style ${c.style}, not ${want.style}`);
        if (want.metal && !c.metal) say(true, `"${label}": its metal parts are not in the metal named`);
        if (want.shape && !(c.freeform && c.shapes.includes(want.shape))) say(true, `the ${label} drawing made [${c.shapes}], no ${want.shape}`);
      }
      if (want.colour && !COLOUR[want.colour](c.vivid)) say(true, `"${label}" on ${be}: its most coloured part is rgb(${c.vivid}), not ${want.colour}`);
      if (!(c.cover >= .01)) say(true, `"${label}" on ${be} hardly shows (${(c.cover * 100).toFixed(1)}% of its picture)`);
      if (!(c.detail >= 4)) say(true, `"${label}" on ${be} is flat: no shading or texture (detail ${c.detail})`);
    });
  }
  // 2. the same on both
  if (mine.webgpu) mine.webgl.cells.forEach((c, i) => {
    const g = mine.webgpu.cells[i], k = g.cover / (c.cover || 1e-6);
    if (k < .6 || k > 1.6) say(true, `"${all[i][0]}" is ${(c.cover * 100).toFixed(1)}% of its picture on WebGL and ${(g.cover * 100).toFixed(1)}% on WebGPU`);
  });
  // 3. no worse than the base
  let base = null;
  if (BASE) {
    const dir = path.join(os.tmpdir(), 'gen3d-look-base-' + process.pid);
    try {
      execFileSync('git', ['worktree', 'add', '--detach', dir, BASE], { cwd: ROOT, stdio: 'ignore' });
      fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
      const page = path.join(dir, 'scripts/gen3d-model/sheet/index.html');
      if (!fs.existsSync(page) || !fs.readFileSync(page, 'utf8').includes("Q.has('metrics')")) notes.push(`${BASE} has no sheet that measures its pictures: nothing to compare with`);
      else {
        base = {};
        for (const [i, be] of BACKENDS.entries()) { base[be] = sheet(dir, be, 'base', 4311 + i); if (base[be].error) { notes.push(`${BASE} did not draw on ${be}: ${base[be].error.split('\n').pop()}`); delete base[be]; } }
      }
    } finally { try { execFileSync('git', ['worktree', 'remove', '--force', dir], { cwd: ROOT, stdio: 'ignore' }); } catch (e) { /* (gone) */ } }
  }
  if (base) for (const be of Object.keys(base)) {
    const old = base[be].cells, cur = mine[be].cells;
    cur.forEach((c, i) => {
      const o = old.find(x => x.label === c.label); if (!o) return;
      // (a prompt the base made into another thing, 'a car made of ice' a staff before this could read it: what it is now is
      // judged above, by what it must be; its size and detail are not comparable with a different thing's)
      if (o.domain + o.kind !== c.domain + c.kind) { notes.push(`"${c.label}" was ${o.domain}:${o.kind}, now ${c.domain}:${c.kind}: not compared`); return; }
      const k = c.cover / (o.cover || 1e-6), label = c.label;
      if (k < .5 || k > 2) say(true, `"${label}" on ${be}: ${(o.cover * 100).toFixed(1)}% of its picture before, ${(c.cover * 100).toFixed(1)}% now`);
      if (c.detail < o.detail * .67) say(true, `"${label}" on ${be} is flatter than before (detail ${o.detail} -> ${c.detail}): texture or shading lost`);
      if (c.tris > o.tris * 1.5 && c.tris > 2000) say(true, `"${label}": ${o.tris} triangles before, ${c.tris} now`);
    });
  }
  // the pictures side by side, and where they differ (a page does the pixels: no image package needed)
  if (base) {
    const { chromium } = require('playwright'), b = await chromium.launch(), p = await b.newPage();
    for (const be of Object.keys(base)) {
      const url = f => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
      const r = await p.evaluate(async ([A, B, cw, ch, n, cols]) => {
        const load = u => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.src = u; });
        const [a, bb] = await Promise.all([load(A), load(B)]), w = a.width, h = a.height;
        const c = document.createElement('canvas'); c.width = w * 3; c.height = h; const x = c.getContext('2d');
        x.drawImage(bb, 0, 0); x.drawImage(a, w, 0);
        const get = img => { const t = document.createElement('canvas'); t.width = w; t.height = h; const tx = t.getContext('2d'); tx.drawImage(img, 0, 0); return tx.getImageData(0, 0, w, h); };
        const da = get(a), db = get(bb), out = x.createImageData(w, h), per = new Array(n).fill(0);
        for (let i = 0; i < da.data.length; i += 4) {
          const d = (Math.abs(da.data[i] - db.data[i]) + Math.abs(da.data[i + 1] - db.data[i + 1]) + Math.abs(da.data[i + 2] - db.data[i + 2])) / 3;
          out.data[i] = Math.min(255, d * 4); out.data[i + 1] = out.data[i + 2] = Math.min(255, d); out.data[i + 3] = 255;
          const px = (i / 4) % w, py = Math.floor(i / 4 / w), cell = Math.floor(py / ch) * cols + Math.floor(px / cw);
          if (cell < n) per[cell] += d / (cw * ch);
        }
        x.putImageData(out, w * 2, 0);
        return { png: c.toDataURL(), per };
      }, [url(mine[be].png), url(base[be].png), mine[be].cw, mine[be].ch, mine[be].cells.length, mine[be].cols]);
      const f = path.join(OUT, `before-now-diff-${be}.png`); fs.writeFileSync(f, Buffer.from(r.png.split(',')[1], 'base64'));
      const changed = r.per.map((d, i) => [mine[be].cells[i].label, d]).filter(([, d]) => d > 1.5);
      notes.push(changed.length ? `${be}: changed from ${BASE}: ${changed.map(([l, d]) => `${l} (${d.toFixed(1)})`).join(', ')} (look: ${f})` : `${be}: the same as ${BASE}`);
    }
    await b.close();
  }
  for (const n of notes) console.log('  ' + n);
  for (const be of BACKENDS) console.log(`  pictures: ${mine[be].png}`);
  if (fails.length) { console.log(`FAIL generated things (${fails.length}):\n` + fails.map(f => '  ' + f).join('\n')); process.exit(1); }
  console.log(`ok   ${all.length} generated things on ${BACKENDS.join(' and ')}${base ? ', no worse than ' + BASE : ''}`);
  process.exit(0);
})();
