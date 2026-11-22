// Link-preview pictures: one 1200 x 630 JPEG a game, made from the game itself, so a shared link
// (play.game-scroll.com/<id>, workers/hearts/src/sharepage.js) shows what the game looks like in a chat.
// Nothing here is a kept picture file: each game is played for a few seconds in a headless browser, a frame of
// its card is taken, and the frame is set beside the game's title, style and hint. The website's build runs
// this (.github/workflows/site.yml) and publishes the pictures at game-scroll.com/og/<id>.jpg.
//
//   npm run build:bundled && node scripts/og-images.cjs <outDir> [id ...] [--cache <dir>] [--jobs n]
//   npm run og [id ...]                 the same, into dist-og/ (--sheet <file.png>: the pictures made, in one sheet, to look at)
//
// --cache: pictures already made are kept there under <id>.<hash>.jpg, where the hash is of the game's file and
//   of this script, so a later run only plays the games that changed (bump VERSION to remake them all, as after
//   a change to the look of the app's card).
// A game that will not start in time here (a big 3D world, drawn in software on a build machine), or whose frame
// comes out empty, gets a title card with no frame. Every game gets a picture: this never fails a build over one game.
// With a cache, such a game is tried again by the next TRIES - 1 runs and then left with its title card until its
// file changes (a game that never starts here would cost every build its whole wait).
const { chromium, devices } = require('playwright');
const { createHash } = require('node:crypto');
const fs = require('node:fs'), path = require('node:path');
const { pool } = require('./lib/pool.cjs');

const VERSION = 1, TRIES = 2;
const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const take = k => { const i = argv.indexOf('--' + k); return i >= 0 ? argv.splice(i, 2)[1] : ''; };
const CACHE = take('cache'), SHEET = take('sheet'), JOBS = Math.max(1, +(take('jobs') || process.env.JOBS || 0) || Math.min(4, require('node:os').availableParallelism?.() || 2));
const OUT = path.resolve(argv.shift() || path.join(ROOT, 'dist-og')), ONLY = argv;

const b64 = f => fs.readFileSync(f).toString('base64');
const font = (pkg, file) => `data:font/woff2;base64,${b64(path.join(ROOT, 'node_modules/@fontsource', pkg, 'files', file))}`;
const ICON = `data:image/png;base64,${b64(path.join(ROOT, 'public/icons/icon-192.png'))}`;
// the styles' colours and names, as on the website's style chips (site/assets/site.css)
const STYLE = {
  casual: ['#7a4cff', 'Casual'], pocket: ['#4f7d2a', 'Pocket'], color: ['#d48a00', 'Color'], advance: ['#4b3fb8', 'Advance'],
  console: ['#1a9e7a', 'Classic Console'], nextgen: ['#2b6fe0', 'Next Gen'], ar: ['#0f8fa8', 'AR · 3D'], board: ['#a8552b', 'Board'],
};
const styleOf = g => !g.retro ? 'casual' : (g.era || 'pocket');
const HEAVY = new Set(['console', 'nextgen', 'ar', 'board']);   // 3D: drawn in software here, so slow to start
const APP_ONLY = new Set(['nextgen', 'ar']);                    // (the web version leaves these out: src/web.js)
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SELF = fs.readFileSync(__filename);
const hashOf = id => createHash('sha256').update(String(VERSION)).update(SELF).update(fs.readFileSync(path.join(ROOT, 'src/games', id + '.js'))).digest('hex').slice(0, 12);

/** The picture's page: text on the left, the game's frame ({ src: a PNG data URL, w, h }, or null for a title card) on the right. */
function card(g, shot) {
  const [colour, style] = STYLE[styleOf(g)] || STYLE.casual, pixel = !!g.retro && !['nextgen', 'ar', 'board'].includes(g.era);
  // the frame fills its side whatever the game's shape: tall phone games by height, square and wide pixel games by width
  const k = shot ? Math.min(500 / shot.w, 518 / shot.h) : 1, fw = shot ? Math.round(shot.w * k) : 0, fh = shot ? Math.round(shot.h * k) : 0;
  const title = String(g.title || g.id), size = title.length <= 9 ? 104 : title.length <= 13 ? 88 : title.length <= 18 ? 72 : 58;
  const where = APP_ONLY.has(g.era) ? 'In the Game Scroll app' : 'Play in your browser';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:R;font-weight:800;src:url(${font('rubik', 'rubik-latin-800-normal.woff2')})}
@font-face{font-family:R;font-weight:500;src:url(${font('rubik', 'rubik-latin-500-normal.woff2')})}
@font-face{font-family:P;src:url(${font('press-start-2p', 'press-start-2p-latin-400-normal.woff2')})}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;color:#eef0ea;font:500 28px/1.4 R,sans-serif;
  background:radial-gradient(70% 90% at 0% 0%,${colour}66,transparent 62%),radial-gradient(60% 80% at 100% 100%,#ff2d8738,transparent 60%),#0c0e12;
  display:flex;align-items:center;gap:48px;padding:56px 64px}
.text{flex:1;min-width:0;height:100%;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:16px;font:22px/1.35 P;letter-spacing:.02em}
.brand img{width:64px;height:64px;border-radius:15px}.brand b{color:#f4c247;font-weight:400}
.mid{flex:1;display:flex;flex-direction:column;justify-content:center;gap:18px;padding:8px 0}
.chip{align-self:flex-start;font:800 20px/1 R;letter-spacing:.08em;text-transform:uppercase;padding:10px 14px;border-radius:9px;background:${colour};color:#fff}
h1{font:800 ${size}px/1.02 R;letter-spacing:-.02em;overflow-wrap:break-word}
p{color:#c4c9d2;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
.go{display:flex;align-items:center;gap:16px;font:800 27px/1.2 R;white-space:nowrap}
.go div{min-width:0;display:flex;flex-direction:column;gap:3px}
.go i{width:54px;height:54px;border-radius:50%;background:#f4c247;display:grid;place-items:center}
.go i::after{content:"";border-left:16px solid #1a0f00;border-block:10px solid transparent;margin-left:5px}
.go i{flex:none}
.go span{color:#9aa1ae;font:500 21px/1.2 R;overflow:hidden;text-overflow:ellipsis}
.shot{flex:none;display:grid;place-items:center}
.shot img{display:block;width:${fw}px;height:${fh}px;border-radius:26px;border:6px solid #ffffff1f;box-shadow:0 30px 80px #000b,0 0 0 1px #0008;background:#0b0f14;${pixel ? 'image-rendering:pixelated;' : ''}}
.none .text{padding-right:260px}
.blob{position:absolute;right:-120px;top:50%;width:560px;height:560px;margin-top:-280px;border-radius:50%;background:radial-gradient(closest-side,${colour},${colour}00 72%);opacity:.8}
.blob::after{content:"${esc(style.toUpperCase())}";position:absolute;inset:0;display:grid;place-items:center;font:30px/1.5 P;color:#ffffffd9;text-align:center;padding:0 150px 0 60px}
</style></head><body class="${shot ? '' : 'none'}">
<div class="text">
  <div class="brand"><img src="${ICON}" alt=""><span>GAME<br><b>SCROLL</b></span></div>
  <div class="mid"><span class="chip">${esc(style)}</span><h1>${esc(title)}</h1><p>${esc(g.hint || '')}</p></div>
  <div class="go"><i></i><div>${where}<span>play.game-scroll.com/${esc(g.id)}</span></div></div>
</div>
${shot ? `<div class="shot"><img src="${shot.src}" alt=""></div>` : '<div class="blob"></div>'}
</body></html>`;
}

(async () => {
  if (!fs.existsSync(path.join(ROOT, 'dist/index.html'))) { console.error('og-images: build the app first (npm run build:bundled)'); process.exit(1); }
  fs.mkdirSync(OUT, { recursive: true });
  if (CACHE) fs.mkdirSync(CACHE, { recursive: true });
  const { server, url } = await require('./lib/serve.cjs').preview();
  const open = async () => {
    const b = await chromium.launch();
    const w = { b, pages: {}, draw: null };
    // the game's page: a phone, at twice the size for 2D games (their frames are shown large) and once for 3D (software 3D is slow)
    w.page = async dpr => {
      if (w.pages[dpr]) return w.pages[dpr];
      const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: dpr });
      const p = await ctx.newPage();
      await p.goto(url); await p.waitForFunction(() => window.__gs, null, { timeout: 60000 }); await p.waitForTimeout(400);
      return w.pages[dpr] = p;
    };
    w.drop = async dpr => { const p = w.pages[dpr]; delete w.pages[dpr]; await p?.context().close().catch(() => {}); };
    const dctx = await b.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    w.draw = await dctx.newPage();
    return w;
  };
  const first = await open();
  const all = await (await first.page(1)).evaluate(() => __gs.GAMES.map(g => ({ id: g.id, title: g.title, tag: g.tag, hint: g.hint, retro: !!g.retro, era: g.era || '' })));
  const games = all.filter(g => g.title && (!ONLY.length || ONLY.includes(g.id)) && fs.existsSync(path.join(ROOT, 'src/games', g.id + '.js')));
  const missing = ONLY.filter(id => !games.some(g => g.id === id));
  if (missing.length) console.log('og-images: no such game: ' + missing.join(', '));

  // a frame of the game in play ({ src: a PNG data URL, w, h }), or null when it will not start here
  async function shoot(w, g) {
    const heavy = HEAVY.has(g.era), dpr = heavy ? 1 : 2;
    try {
      const p = await w.page(dpr);
      await p.evaluate(id => __gs.only(id), g.id); await p.waitForTimeout(200);
      await p.waitForFunction(() => __gs.active && !__gs.active.loading, null, { timeout: heavy ? 90000 : 30000 });
      await p.evaluate(() => __gs.start());
      // a 3D game is made under its loading screen after Play: wait for the round itself
      await p.waitForFunction(() => __gs.active.state === 'playing', null, { timeout: heavy ? 120000 : 15000 });
      const r = await p.evaluate(() => { const c = __gs.active.canvas.getBoundingClientRect(); return { x: c.x, y: c.y, width: c.width, height: c.height }; });
      const clip = { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
      // play it as a thumb would for a few seconds, and keep the last frame taken while a round was on
      const ends = Date.now() + (heavy ? 5000 : 3600); let shot = null, next = Date.now() + (heavy ? 2500 : 1100);
      while (Date.now() < ends) {
        const x = r.x + r.width * (.2 + .6 * Math.random()), y = r.y + r.height * (.3 + .5 * Math.random());
        await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + (Math.random() - .5) * 60, y + (Math.random() - .5) * 60, { steps: 2 });
        await p.waitForTimeout(60 + Math.random() * 120); await p.mouse.up(); await p.waitForTimeout(heavy ? 500 : 260);
        const playing = await p.evaluate(() => __gs.active.state === 'playing');
        if (!playing) { await p.evaluate(() => __gs.start()); await p.waitForTimeout(heavy ? 1500 : 500); continue; }
        if (Date.now() >= next) { shot = await p.screenshot({ clip, timeout: 60000 }); next = Date.now() + 1100; }
      }
      if (!shot && await p.evaluate(() => __gs.active.state === 'playing')) shot = await p.screenshot({ clip, timeout: 60000 });
      return shot ? { src: 'data:image/png;base64,' + shot.toString('base64'), w: clip.width, h: clip.height } : null;
    } catch (e) {
      await w.drop(dpr);   // (a page stuck on a game that will not start: the next game gets a fresh one)
      return null;
    }
  }
  // is the frame worth showing? (an empty one: nearly one flat colour)
  const flat = (w, shot) => w.draw.evaluate(async src => {
    const im = new Image(); await new Promise((res, rej) => { im.onload = res; im.onerror = rej; im.src = src; });
    const c = document.createElement('canvas'); c.width = 48; c.height = 48; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 48, 48);
    const d = x.getImageData(0, 0, 48, 48).data; let s = 0, s2 = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { const l = .3 * d[i] + .6 * d[i + 1] + .1 * d[i + 2]; s += l; s2 += l * l; n++; }
    const m = s / n; return Math.sqrt(Math.max(0, s2 / n - m * m)) < 2.5;
  }, shot).catch(() => true);

  const made = [], kept = [], bare = [], t0 = Date.now();
  let spare = first;
  // the slow 3D games first, so they are spread over the workers and not all left to the end
  const order = [...games].sort((a, b) => HEAVY.has(b.era) - HEAVY.has(a.era));
  await pool(order, JOBS, async () => { const w = spare || await open(); spare = null; return w; }, async (w, g) => {
    const out = path.join(OUT, g.id + '.jpg'), cached = CACHE && path.join(CACHE, `${g.id}.${hashOf(g.id)}.jpg`);
    if (cached && fs.existsSync(cached)) { fs.copyFileSync(cached, out); kept.push(g.id); return; }
    // how many runs have already failed to get a frame of this version of the game
    const mark = cached && cached.replace(/\.jpg$/, '.tries'), tried = mark && fs.existsSync(mark) ? +fs.readFileSync(mark, 'utf8') || 0 : 0;
    let shot = tried >= TRIES ? null : await shoot(w, g);
    if (shot && await flat(w, shot.src)) shot = null;
    await w.draw.setContent(card(g, shot), { waitUntil: 'load' });
    await w.draw.evaluate(() => document.fonts.ready);
    fs.writeFileSync(out, await w.draw.screenshot({ type: 'jpeg', quality: 84 }));
    // a title card is not kept, only how often the game has been tried
    if (shot) { made.push(g.id); if (cached) { fs.copyFileSync(out, cached); fs.rmSync(mark, { force: true }); } }
    else { bare.push(g.id); if (mark && tried < TRIES) fs.writeFileSync(mark, String(tried + 1)); }
  }, w => w.b.close());

  // the cache keeps only what this run of every game used
  if (CACHE && !ONLY.length) {
    const want = new Set(games.flatMap(g => [`${g.id}.${hashOf(g.id)}.jpg`, `${g.id}.${hashOf(g.id)}.tries`]));
    for (const f of fs.readdirSync(CACHE)) if (!want.has(f)) fs.rmSync(path.join(CACHE, f), { force: true });
  }
  if (SHEET) {
    const ids = [...made, ...bare].slice(0, 24), b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1840, height: 100 } });
    await p.setContent(`<body style="margin:0;background:#222;display:grid;grid-template-columns:repeat(3,600px);gap:12px;padding:12px">${ids.map(id => `<img width="600" src="data:image/jpeg;base64,${b64(path.join(OUT, id + '.jpg'))}">`).join('')}</body>`);
    await p.screenshot({ path: SHEET, fullPage: true }); await b.close();
  }
  server.httpServer.close();
  console.log(`link-preview pictures: ${made.length} made, ${kept.length} kept from before, ${bare.length} title cards${bare.length ? ' (' + bare.slice(0, 30).join(', ') + (bare.length > 30 ? '…' : '') + ')' : ''} in ${Math.round((Date.now() - t0) / 1000)} s -> ${path.relative(ROOT, OUT) || OUT}`);
  process.exit(0);
})().catch(e => { console.error('og-images: ' + (e && e.stack || e)); process.exit(1); });
