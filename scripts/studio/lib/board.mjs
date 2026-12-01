// Lays pictures out on one board (a PNG): strips one under another, each strip's pictures side by side at one height, each with a label.
// For before and after, a sheet under the reference photos it is judged against, or a review pack. Drawn in a plain browser page
// (Chromium is here for every test), so no image library is needed.
//   await board([[{ path: 'before.png', label: 'main' }, { path: 'after.png', label: 'this branch' }]], 'out.png', { height: 900 })
import { readFileSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { browser, bytesOf } from './page.mjs';

const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
export async function board(strips, outPath, { height = 0, title = '', gap = 6, bg = '#1c1c1e', width = 0 } = {}) {
  const S = strips.map(st => st.map(im => ({ label: im.label || '', url: im.url || `data:${TYPES[extname(im.path).toLowerCase()] || 'image/png'};base64,${readFileSync(im.path).toString('base64')}` })));
  const b = await browser(), p = await b.newPage();
  try {
    await p.setContent('<body style="margin:0"></body>');
    const url = await p.evaluate(async ({ S, height, title, gap, bg, width }) => {
      const load = u => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });
      const rows = []; for (const st of S) rows.push(await Promise.all(st.map(async im => ({ ...im, img: await load(im.url) }))));
      const LAB = 20, TOP = title ? 30 : 0;
      // each strip's height: given, or what fits the widest strip's width (or the first picture's own height)
      const sizes = rows.map(r => { const h = height || r[0].img.naturalHeight; let w = r.reduce((a, im) => a + im.img.naturalWidth * h / im.img.naturalHeight + gap, -gap); const k = width && w > width ? width / w : 1; return { h: h * k, w: w * k }; });
      const W = Math.max(...sizes.map(s => s.w)), H = TOP + sizes.reduce((a, s) => a + s.h + LAB + gap, 0);
      const c = document.createElement('canvas'); c.width = Math.ceil(W); c.height = Math.ceil(H); const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height);
      if (title) { x.font = 'bold 16px sans-serif'; x.fillStyle = '#eee'; x.fillText(title, 8, 20); }
      let y = TOP; rows.forEach((r, k) => { let px = 0; const h = sizes[k].h;
        for (const im of r) { const w = im.img.naturalWidth * h / im.img.naturalHeight; x.font = '13px sans-serif'; x.fillStyle = '#ddd'; x.fillText(im.label, px + 4, y + 15); x.drawImage(im.img, px, y + LAB, w, h); px += w + gap; }
        y += h + LAB + gap; });
      return c.toDataURL('image/png');
    }, { S, height, title, gap, bg, width });
    writeFileSync(outPath, bytesOf(url)); return outPath;
  } finally { await b.close(); }
}
