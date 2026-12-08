// A scene's light following the real sun (gs.sky.keysAt, dayPart, wmoWeather, lateness): the sums under a room or a
// street lit as it is outside right now. The look is the game's own: it gives a few keys, its light at a few heights
// of the sun, and the kit mixes the two either side of where the sun is (gs.real.sun().height, or a time asked for).
//
//   const KEYS = [[-12, { sun: '#b9c8ea', sunI: .4, lamp: 2.5 }], [0, { sun: '#ffd8bc', sunI: .9, lamp: 2.3 }], [26, { sun: '#fff2e2', sunI: 3, lamp: 1.2 }]];
//   const sun = gs.real.sun(), k = keysAt(KEYS, sun?.height ?? 30);   // { sun: THREE.Color, sunI, lamp }
//   const { label, night, stars } = dayPart(sun.height, morning);       // 'golden hour', and how much it is night
//   const w = wmoWeather(63);                                          // { cloud, rain, snow, fog, storm } from a forecast's code
// Pure apart from THREE.Color; nothing is fetched (a forecast is the app's to get: games can't).
import { Color } from 'three';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/**
 * The light at the sun's height h (degrees) from keys [[height, { name: value }], ...] in rising order: the two keys
 * either side, mixed. A value written as a colour ('#fff2e2') comes back as a THREE.Color, a number mixed, anything
 * else taken from the nearer key. Below the first key or above the last, that key. into: an object to write into.
 */
export function keysAt(keys, h, into = {}) {
  if (!keys?.length) return into;
  let i = 0; while (i < keys.length - 1 && h > keys[i + 1][0]) i++;
  const [h0, a] = keys[i], [h1, b] = keys[Math.min(keys.length - 1, i + 1)];
  const k = h1 === h0 ? 0 : clamp((h - h0) / (h1 - h0), 0, 1);
  for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[n] ?? b[n], y = b[n] ?? a[n];
    if (typeof x === 'number' && typeof y === 'number') into[n] = x + (y - x) * k;
    else if (typeof x === 'string' && /^#/.test(x)) (into[n]?.isColor ? into[n] : (into[n] = new Color())).set(x).lerp(new Color(y), k);
    else into[n] = k < .5 ? x : y;
  }
  return into;
}

/**
 * What part of the day the sun's height h (degrees) makes it: { label ('night', 'dawn', 'evening', 'sunrise',
 * 'sunset', 'early morning', 'golden hour', 'day'), night (0..1: how much it is night), stars (0..1: how many show) }.
 * morning: before noon (the sun's own noon: gs.real.sun().noon), which sunrise and sunset need.
 */
export function dayPart(h, morning = true) {
  const label = h <= -9 ? 'night' : h <= -2 ? (morning ? 'dawn' : 'evening') : h <= 3 ? (morning ? 'sunrise' : 'sunset') : h <= 12 ? (morning ? 'early morning' : 'golden hour') : 'day';
  return { label, night: clamp((-h - 2) / 8, 0, 1), stars: clamp((-h - 4) / 6, 0, 1) };
}

/**
 * The weather from a WMO weather code (what forecasts such as Open-Meteo give): { cloud, rain, snow, fog (each 0..1),
 * storm }. cloud: the forecast's cloud cover (0..1), for a dry day's clouds.
 */
export function wmoWeather(code, cloud = null) {
  const c = code ?? 0, w = { cloud: 0, rain: 0, snow: 0, fog: 0, storm: false };
  if (c === 1) w.cloud = .2; else if (c === 2) w.cloud = .45; else if (c === 3) w.cloud = .85;
  else if (c === 45 || c === 48) { w.cloud = .7; w.fog = 1; }
  else if (c >= 51 && c <= 57) { w.cloud = .8; w.rain = .35; }
  else if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) { w.cloud = .9; w.rain = c === 61 || c === 80 ? .6 : c === 65 || c === 82 ? 1 : .8; }
  else if ((c >= 71 && c <= 77) || c === 85 || c === 86) { w.cloud = .85; w.snow = c === 71 || c === 85 ? .6 : 1; }
  else if (c >= 95) { w.cloud = 1; w.rain = 1; w.storm = true; }
  if (cloud != null && !w.rain && !w.snow && !w.fog) w.cloud = Math.max(w.cloud, cloud * .9);
  return w;
}

/** How late it is for a cosy evening, 0..1, from the hour (0..24, the device's own clock): 0 by day, rising from 9:30 pm
 * to 1 by 11:30 pm, and easing off between 5 and 7 am. */
export function lateness(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 21.5) return clamp((h - 21.5) / 2, 0, 1);
  if (h < 5) return 1;
  if (h < 7) return 1 - (h - 5) / 2;
  return 0;
}
