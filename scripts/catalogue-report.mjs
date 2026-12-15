// node scripts/catalogue-report.mjs /tmp/review [/tmp/retest] > /tmp/review.html
// Use screenshots only in this local report. No pictures ship in a game.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load, compare, TWIN } from './unique.mjs';
const [dir, retest] = process.argv.slice(2);
if (!dir || (retest && !existsSync(retest))) throw Error('Give a review directory and optionally a retest directory');
const prints = load(), nearest = new Map();
import limit from './lib/start-limit.cjs';
const limitLabel = limit / 1000 + ' s or longer';
const slow = g => g?.ms >= limit;
const seconds = ms => Number.isFinite(ms) ? (ms / 1000).toFixed(3) + ' s' : 'no time';
function sample(folder, id) {
  const g = JSON.parse(readFileSync(join(folder, id + '.json')));
  if (g.id !== id) throw Error('Wrong sample for ' + id);
  return g;
}
for (const { a, b, twin } of compare(prints).pairs()) {
  if (!nearest.has(a)) nearest.set(a, { id: b, twin });
  if (!nearest.has(b)) nearest.set(b, { id: a, twin });
}
const esc = v => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const picture = file => existsSync(file) ? '<img loading="lazy" alt="Gameplay sample" src="data:image/jpeg;base64,' + readFileSync(file, 'base64') + '">' : '';
function phases(g, label) {
  const rows = (g.parts || []).slice().sort((a, b) => b[1] - a[1]);
  const context = [g.backend, g.previous === null ? 'fresh page' : g.previous && 'after ' + g.previous,
    Number.isFinite(g.engineMs) && 'engine ' + seconds(g.engineMs)].filter(Boolean);
  const status = g.ms === limit ? ' · at limit' : slow(g) ? ' · ' + seconds(g.ms - limit) + ' over budget' : '';
  return `<details${slow(g) ? ' open class="slow"' : ''}>
    <summary>${label} · ${seconds(g.ms)}${status}</summary>
    ${context.length ? `<p>${esc(context.join(' · '))}</p>` : ''}
    ${rows.length ? `<table><thead><tr><th>Phase</th><th>Total</th><th>Frames</th><th>Longest</th></tr></thead>
    <tbody>${rows.map(([name, ms, frames, longest]) => `<tr><th scope="row">${esc(name)}</th><td>${esc(ms)}</td><td>${esc(frames)}</td><td>${esc(longest)}</td></tr>`).join('')}</tbody></table>
    <p>Times in ms, sorted by total duration.</p>` : '<p>No phase timings recorded for this start.</p>'}
  </details>`;
}
const games = prints.map(({ id, era }) => {
  const g = sample(dir, id);
  const repeat = retest && existsSync(join(retest, id + '.json')) ? sample(retest, id) : null;
  const src = readFileSync(new URL('../src/games/' + id + '.js', import.meta.url), 'utf8');
  const save = /\bapi\.save\s*\(/.test(src), other = nearest.get(id);
  const flags = [];
  if ([g, repeat].some(row => row && (row.errors.length || row.failed || !(row.goal > 0) || row.ms == null))) flags.push('Check play');
  if (slow(g) || slow(repeat)) flags.push(limitLabel);
  if (other.twin >= TWIN) flags.push('Compare');
  return { ...g, era: g.era || era, save, other, flags, repeat };
}).sort((a, b) => b.flags.length - a.flags.length || b.ms - a.ms);
const worst = g => Math.max(g.ms || 0, g.repeat?.ms || 0);
const overdue = games.filter(g => slow(g) || slow(g.repeat)).sort((a, b) => worst(b) - worst(a));
console.log(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Game Scroll • First play review</title>
<style>
*{box-sizing:border-box}body{background:#101416;color:#f6f4eb;font:16px/1.55 system-ui;margin:4vw auto;padding:0 4vw;max-width:1420px}
h1{letter-spacing:-.05em;font-size:clamp(34px,5vw,68px);line-height:1.05;margin:.4em 0}p{max-width:75ch;color:#c6d2d2}small,b{color:#fdd370}h2{margin:.3em 0;line-height:1.2}
nav{display:flex;gap:.6em;background:#101416;position:sticky;top:0;padding:.6em 0;flex-wrap:wrap;align-items:center}
input,select,button{border-radius:10px;border:1px solid #465762;background:#1d272d;color:white;padding:.7em;font:inherit;max-width:100%}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:1em}article{background:#1a2327;padding:18px;border-radius:16px;min-width:0}
section{display:flex;gap:2%;margin:.8em 0}img{width:49%;height:auto;border-radius:10px;aspect-ratio:390/664;object-fit:contain;background:black}article p{font-size:.92em;margin:.5em 0}a{color:#8adcca}
details{margin:.5em 0;padding:.55em .8em;background:#111a1e;border-radius:.65em}
summary{cursor:pointer;font-weight:bold}.slow summary,.slowline{color:#ffad94}
table{width:100%;font-size:.82em;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{text-align:right;padding:.25em;border-bottom:1px solid #3b464c}th:first-child{text-align:left;overflow-wrap:anywhere}tbody th{font-weight:400}
[hidden]{display:none}article:target{outline:2px solid #fdd370;scroll-margin-top:150px}
</style><small>GAME SCROLL &nbsp; / &nbsp; CATALOGUE</small>
<h1>${games.length} games at first touch</h1>
<p><b class="slowline">${overdue.length} of ${games.length} games reached or exceeded ${limit / 1000} seconds.</b>
${overdue.slice(0, 5).map(g => `<a href="#${esc(g.id)}">${esc(g.title)} ${seconds(worst(g))}</a>`).join(' · ')}</p>
<p>Each pair shows the opening screen and the screen after one tap. The sample uses a local bundled build, an iPhone 13 viewport and a shared browser session. Times run from the Play handler to the first observed playing state. Phase times come from the engine’s startup log. A repeat preserves the original result. Recheck slow games in isolation.</p>
<p>Compare flags use the repository’s similarity threshold for code, controls and instructions. Review the pair before considering retirement. The save indicator checks for a direct save call. A quick round can be replayable without one. A tap cannot establish difficulty, visual quality in motion or long-term appeal.</p>
<nav><input type=search placeholder="Find a game" aria-label="Find a game"><select aria-label="Review filter"><option value="">All games</option><option>Check play</option><option>${limitLabel}</option><option>Compare</option><option>No direct save</option></select><button>Reset</button><output></output></nav><main>`);
for (const g of games) {
  const path = join(dir, g.id);
  const save = g.save ? 'Direct save' : 'No direct save';
  const pair = g.other;
  console.log(`<article id="${esc(g.id)}" data-filter="${esc([...g.flags, save].join(' '))}" data-name="${esc(g.id + ' ' + g.title + ' ' + g.era)}">
  <small>${esc(g.era.toUpperCase())} · ${seconds(g.ms)} · ${esc(g.state || 'error')}</small>
  <h2>${esc(g.title)}</h2><b>${g.flags.join(' · ')}</b>
  ${slow(g) || g.parts?.length || g.repeat ? phases(g, 'Start') : ''}
  ${g.repeat ? phases(g.repeat, 'Repeat') : ''}
  ${g.repeat?.errors.length ? `<b>Repeat · ${esc(g.repeat.errors.join(' '))}</b>` : ''}
  <section>${picture(path + '-start.jpg')}${picture(path + '.jpg')}</section>
  <p>${esc(g.hint)}</p><p>Goal ${esc(g.goal)} · ${save}<br>Nearest <a href="#${esc(pair.id)}">${esc(pair.id)}</a> · ${Math.round(pair.twin * 100)}%</p>
  <b>${esc(g.errors.join(' '))}</b></article>`);
}
console.log(`</main><script>
const input=document.querySelector('input'),select=document.querySelector('select'),cards=[...document.querySelectorAll('article')];
function update(){let n=0;for(const c of cards){c.hidden=!c.dataset.name.toLowerCase().includes(input.value.trim().toLowerCase())||!c.dataset.filter.includes(select.value);if(!c.hidden)n++}document.querySelector('output').value=n+' shown'}
function reset(){input.value=select.value='';update()}
input.oninput=select.onchange=update;document.querySelector('button').onclick=reset;
document.querySelectorAll('a').forEach(a=>a.onclick=reset);update();
</script>`);
