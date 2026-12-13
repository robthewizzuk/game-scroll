// My games. Only assemble recommendations and request cached pictures when the sheet opens.
import { rating, setRating, stats } from './qa.js';
import { store, fmt, hash } from './util.js';
import { history } from './history.js';
import { progress } from './kit/progress.js';
import { covers } from './covers.js';
import { today, TARGET, hearts, chooseHeart } from './daily.js';
import { rankQueue } from './recommend.js';
import { live } from './feedsignals.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const last = g => history.get(g.id)?.lastPlay || 0;

// Use the same tastes and recent mood as For you. Keep the draw stable across
// tab changes and don't train the feed brain on impressions in this sheet.
const PAGE = 3;
function discover(games, pool, day) {
  let seed = hash(day.date);
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) + 1) / 4294967297;
  return rankQueue(pool, games, { ...live, brain: null }, rand);
}

function challenge(day) {
  const n = day.wins.length, done = n === TARGET;
  const next = hearts.find(h => h.days > day.days);
  const reward = next ? `Unlock ${next.name} at ${next.days} completed ${next.days === 1 ? 'day' : 'days'}` : 'Every heart unlocked';
  return `<section class="mine-daily">
    <div class="mine-kicker">Daily challenge <b>${n} / ${TARGET}</b></div>
    <strong>${done ? 'Challenge complete!' : 'Win three different games'}</strong>
    <div class="mine-meter" aria-hidden="true">${Array.from({ length: TARGET }, (_, i) => `<i class="${i < n ? 'filled' : ''}"></i>`).join('')}</div>
    <p>${day.days} ${day.days === 1 ? 'day' : 'days'} completed · Resets at midnight</p>
    <div class="mine-rewards"><span>My heart<small>${reward}</small></span>
    ${hearts.map(h => `<button style="color:${h.colour}" aria-label="${h.name} heart${h.days > day.days ? ', locked' : ''}" data-heart="${h.name}" aria-pressed="${day.heart === h}"${h.days > day.days ? ' disabled' : ''}>♥</button>`).join('')}</div>
  </section>`;
}

export function openMyGames({ games, best, play, changed, qa, available, current, heartChanged, haptic }, tab = 'today') {
  const el = document.createElement('dialog'); el.className = 'qa-panel mine';
  el.setAttribute('aria-label', 'My games');
  document.body.appendChild(el);
  let deck, deckDate, offset = 0;
  // A paused game also listens to Enter, Escape and the arrow keys on window.
  // The dialog owns them until it closes, including default button activation.
  el.addEventListener('keydown', e => {
    e.stopPropagation();
    const tabs = [...el.querySelectorAll('[role=tab]')], i = tabs.indexOf(e.target);
    if (i < 0) return;
    const index = { Home: 0, End: tabs.length - 1, ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length }[e.key];
    if (!tabs[index]) return;
    e.preventDefault(); tabs[index].click();
  });
  el.addEventListener('keyup', e => e.stopPropagation());
  el.addEventListener('click', e => {
    const row = e.target.closest('.mine-play');
    if (!row) return;
    haptic(); el.close(); play(row.closest('li').dataset.id);
  });
  const render = () => {
    const liked = games.filter(g => rating(g.id) > 0), meh = games.filter(g => rating(g.id) < 0);
    const day = today(), home = tab === 'today';
    const rows = (list, section = '') => `<ul>${list.map(g => {
      const resume = g.id === current;
      const score = best(g.id), close = section === 'close';
      const note = close ? `Best ${score} · Goal ${g.goal}` : home && day.wins.includes(g.id) ? '✓ Won today' :
        resume ? 'Current round' : section === 'new' ? `Goal ${fmt(g.goal)}` : `Best ${fmt(score)}`;
      return `<li data-id="${esc(g.id)}">
        <button class="mine-play" aria-label="${resume ? 'Resume' : 'Play'} ${esc(g.title)}, ${note}">
        ${section === 'recent' && ['nextgen','board','ar'].includes(g.era) ? '<canvas hidden width="96" height="96" aria-hidden="true"></canvas>' : ''}
        <span class="qa-t">${esc(g.title)}<small>${esc(g.tag)} · ${note}${!home && stats(g.id).plays ? ` · ${stats(g.id).plays} plays` : ''}</small>
          ${close ? `<progress value="${score}" max="${g.goal}" aria-hidden="true"></progress>` : ''}</span>
        <span class="mine-go${resume ? ' mine-resume' : ''}">${resume ? 'Resume' : '▶'}</span></button>
        ${home ? '' : `<button class="qa-un" aria-label="Remove ${esc(g.title)} from ${tab === 'liked' ? 'favourites' : 'Meh'}">${tab === 'liked' ? 'Un-heart' : 'Un-Meh'}</button>`}</li>`;
    }).join('')}</ul>`;
    let body;
    if (home) {
      const pool = games.filter(g => g.id !== current && available(g)), won = progress.wonIds();
      // Use the fraction of each game's own goal. Scores from different games
      // have different scales and explicit wins can precede the score target.
      const ratio = g => best(g.id) / g.goal;
      const close = pool.filter(g => g.goal > 0 && !won.has(g.id) && ratio(g) >= .5 && ratio(g) < 1)
        .sort((a, b) => ratio(b) - ratio(a) || last(b) - last(a)).slice(0, 2);
      const recent = pool.filter(g => last(g) && !close.includes(g)).sort((a, b) => last(b) - last(a)).slice(0, 5);
      if (!deck || deckDate !== day.date) {
        const unseen = pool.filter(g => g.goal && !won.has(g.id) && !best(g.id) && !last(g) &&
          !stats(g.id).plays && !history.get(g.id)?.p && !rating(g.id));
        deck = discover(games, unseen, day); deckDate = day.date; offset = 0;
      }
      const active = current && games.find(g => g.id === current);
      body = `${active ? `<div class="mine-active">${rows([active])}</div>` : ''}
        ${challenge(day)}
        ${close.length ? `<section class="mine-close"><h3>First win in reach</h3>${rows(close, 'close')}</section>` : ''}
        ${recent.length ? `<h3>Recently played</h3>${rows(recent, 'recent')}` : ''}
        ${deck.length ? `<div class="mine-discover"><h3>New for you</h3>
        ${deck.length > PAGE ? '<button class="mine-more">More picks</button>' : ''}</div>
        <div class="mine-picks" aria-live="polite" aria-atomic="true">${rows(deck.slice(offset, offset + PAGE), 'new')}</div>` : ''}`;
    } else {
      const list = (tab === 'liked' ? liked : meh).sort((a, b) => stats(b.id).secs - stats(a.id).secs || a.title.localeCompare(b.title));
      body = list.length ? rows(list) : `<p class="qa-help">${tab === 'liked' ? 'Tap ♥ on a game in the feed and it shows up here.' : 'Games you Meh are hidden from your feed and listed here, so you can bring them back.'}</p>`;
    }
    el.innerHTML = `<div class="qa-head"><b>MY GAMES</b><span></span><button class="qa-un mine-qa">QA report</button><button class="qa-x" aria-label="Close">✕</button></div>
      <div class="mine-tabs" role="tablist" aria-label="My games">
        ${[['today', 'Today'], ['liked', '♥ ' + liked.length], ['meh', 'Meh · ' + meh.length]].map(([id, title]) =>
          `<button role="tab" id="mine-${id}" data-t="${id}" aria-controls="mine-panel" aria-selected="${tab === id}" tabindex="${tab === id ? 0 : -1}"${tab === id ? ' autofocus' : ''}${id === 'liked' ? ` aria-label="Favourites, ${liked.length}"` : ''}>${title}</button>`).join('')}
      </div><div class="mine-content${home ? ' mine-home' : ''}" role="tabpanel" id="mine-panel" aria-labelledby="mine-${tab}">${body}</div>`;
    const more = el.querySelector('.mine-more');
    if (more) more.onclick = () => {
      offset = offset + PAGE < deck.length ? offset + PAGE : 0;
      haptic(); el.querySelector('.mine-picks').innerHTML = rows(deck.slice(offset, offset + PAGE), 'new');
    };
    el.querySelector('.qa-x').onclick = () => el.close();
    el.querySelector('.mine-qa').onclick = () => { el.close(); qa(); };
    el.querySelectorAll('[role=tab]').forEach(b => b.onclick = () => {
      if (tab === b.dataset.t) return;
      tab = b.dataset.t; haptic(); render(); el.querySelector('[aria-selected=true]').focus();
    });
    el.querySelectorAll('li .qa-un').forEach(b => b.onclick = () => {
      const id = b.closest('li').dataset.id; setRating(id, 0); store.set('gs_like_' + id, false); changed?.(id, 0); deck = null; render(); el.querySelector('[aria-selected=true]').focus();
    });
    el.querySelectorAll('[data-heart]').forEach(b => b.onclick = () => {
      if (!chooseHeart(b.dataset.heart)) return;
      haptic(); heartChanged();
      el.querySelectorAll('[data-heart]').forEach(other => other.setAttribute('aria-pressed', String(other === b)));
    });
    el.querySelectorAll('canvas').forEach(async cv => {
      const img = await covers.get(cv.closest('li').dataset.id);
      if (!img || !cv.isConnected) return;
      const size = Math.min(img.width, img.height);
      cv.getContext('2d')?.drawImage(img, (img.width-size)/2, (img.height-size)/2, size, size, 0, 0, cv.width, cv.height);
      cv.hidden = false;
    });
  };
  el.addEventListener('close', () => el.remove());
  render(); el.showModal();
  return el;
}
