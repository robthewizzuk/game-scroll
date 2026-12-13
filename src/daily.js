// A device-local challenge. Keep only today's three ids and a count of completed
// days. No new service achievements, cloud counters or currency transactions.
import { store } from './util.js';

const KEY = 'gs_daily';
export const TARGET = 3;
export const hearts = [
  { days: 0, name: 'Rose', colour: '#ff5470' },
  { days: 1, name: 'Mint', colour: '#62e6be' },
  { days: 3, name: 'Sky', colour: '#72caff' },
  { days: 7, name: 'Gold', colour: '#ffd363' },
];
const saved = store.get(KEY, null);
const state = {
  days: Number.isSafeInteger(saved?.days) && saved.days > 0 ? saved.days : 0,
  date: saved?.date,
  wins: Array.isArray(saved?.wins) ? [...new Set(saved.wins.filter(id => typeof id === 'string'))].slice(0, TARGET) : [],
  heart: saved?.heart,
};
export function today(now = new Date()) {
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('-');
  if (date !== state.date) {
    state.date = date;
    state.wins = [];
    store.set(KEY, state);
  }
  const heart = hearts.find(h => h.name === state.heart && h.days <= state.days) || hearts[0];
  return { date, wins: state.wins.slice(), days: state.days, heart };
}

export function dailyWin(id, now) {
  const { wins } = today(now);
  if (wins.length >= TARGET || wins.includes(id)) return false;
  state.wins.push(id);
  const complete = state.wins.length === TARGET;
  if (complete) state.days++;
  store.set(KEY, state);
  return complete;
}

export function chooseHeart(name) {
  if (!hearts.some(h => h.name === name && h.days <= state.days)) return false;
  state.heart = name;
  store.set(KEY, state);
  return true;
}
