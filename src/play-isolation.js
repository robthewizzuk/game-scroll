// The maker bot and replay runner always start with a new blank player. Never spread the
// app's API into a test. A future API that reaches a real save would otherwise leak into it.
function slot(limit) {
  let stored;
  return {
    save(value) {
      try {
        const text = JSON.stringify(value);
        if (text === undefined || new TextEncoder().encode(text).length > limit) return false;
        stored = text;
        return true;
      } catch { return false; }
    },
    load: fallback => stored === undefined ? fallback : JSON.parse(stored),
    clear: () => { stored = undefined; },
  };
}

export function isolatedApi(width, { score, win, over }) {
  const normal = slot(8192), local = slot(524288), brains = new Map();
  let profile = {};
  const place = () => ({ lat: 0, lon: 0, accuracy: null, real: false, precision: null, reason: 'unavailable' });
  return {
    score, win, over, has: () => false, ahead: () => null, away: () => 0,
    scoreArea: () => ({ x: width / 2 - 30, y: 4, w: 60, h: 36, bottom: 40 }),
    save: normal.save, load: normal.load, clearSave: normal.clear,
    saveLocal: local.save, loadLocal: local.load, clearLocal: local.clear,
    location: async () => place(), watchLocation(cb) { cb(place()); return () => {}; },
    brains: {
      load: name => brains.get(name) ?? null, save: (name, text) => { brains.set(name, text); return true; },
      player: {
        read: () => JSON.parse(JSON.stringify(profile)),
        write: (key, v, n) => { profile[key] = { v, n }; return true; },
        clear: () => { profile = {}; },
      },
    },
  };
}
