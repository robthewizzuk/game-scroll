// Used by scripts/three-groups.mjs --clouds. Browser-only helpers run in
// an isolated streamed test page. They never become part of the app.
export function prepareCloudScene() {
  let hd, seed = 913;
  Object.defineProperty(window, '__hd', {
    configurable: true,
    get() { return hd; },
    set(x) {
      hd = x;
      if (x) Object.assign(x, { force: 2, still: false, grain: 0, hold: false, spread: false, upscale: false });
    },
  });
  Math.random = () => ((seed = Math.imul(seed, 16807) >>> 0) / 4294967296);
}

export async function compareCloudScene() {
  const view = window.__hdView, sky = view._sky.gpu, original = sky.clouds;
  const game = window.__gs.active.game, { draw, update } = game;
  const rotation = view.cam.quaternion.clone(), t = view.t;
  const w = 352, h = 616, ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  ctx.canvas.width = w; ctx.canvas.height = h;
  const cloud = flags => new original.constructor(sky.sky, sky.noise2, flags);
  const modes = { full: cloud({ cloudBounds: false }), bounded: cloud({}), reuse: cloud({ cloudSunReuse: true }) };
  function diff(a, b) {
    let peak = 0, sum = 0, over3 = 0;
    for (let i = 0; i < a.length; i += 4) {
      let m = 0;
      for (let j = 0; j < 3; j++) {
        const delta = Math.abs(a[i + j] - b[i + j]);
        sum += delta; m = Math.max(m, delta);
      }
      if (m > 3) over3++;
      peak = Math.max(peak, m);
    }
    return { mae: +(sum / (w * h * 3)).toFixed(6), peak, over3 };
  }
  // Three can reuse a scene pass within a refresh. Stop simulation, keep
  // the clock fixed and give every comparison its own animation frame.
  async function paint(c) {
    await new Promise(ok => requestAnimationFrame(ok));
    sky.clouds = c; view.t = t; view.cut();
    ctx.clearRect(0, 0, w, h);
    view.render(ctx, w, h, true);
  }
  const result = { id: window.__gs.active.def.id, cover: sky.sky.clouds, frames: [] };
  try {
    game.draw = game.update = () => {};
    for (const c of Object.values(modes)) { await paint(c); await paint(c); }
    if (!modes.bounded.safe?.value || !modes.reuse.reuse) throw Error('Cloud modes unavailable');
    let first;
    for (const pitch of [0, .35]) {
      view.cam.quaternion.copy(rotation); view.cam.rotateX(pitch); view.cam.updateMatrixWorld(true);
      let full, raw;
      const row = { pitch };
      for (const [name, c] of Object.entries({ ...modes, repeat: modes.full })) {
        await paint(c);
        const pixels = ctx.getImageData(0, 0, w, h).data;
        const target = c.cur, data = await view._drawR.readRenderTargetPixelsAsync(target, 0, 0, target.width, target.height);
        if (!(data instanceof Uint16Array)) throw Error('Expected RGBA16F');
        if (!full) {
          if (first && !diff(first, pixels).peak) throw Error('Stale view after camera turn');
          first ||= pixels;
          full = pixels; raw = data;
          if (!data.some((v, i) => i % 4 === 3 && v < 0x3c00)) throw Error('No cloud pixels');
          continue;
        }
        let opacity = 0, rgb = 0;
        for (let i = 0; i < data.length; i++) if (raw[i] !== data[i]) {
          if ((i & 3) === 3) opacity++;
          else rgb++;
        }
        const cmp = row[name] = { ...diff(full, pixels), rgb, opacity };
        if (opacity || (name === 'reuse' ? cmp.mae >= 1 : rgb || cmp.peak)) {
          throw Error(name + ' at pitch ' + pitch + ' ' + JSON.stringify(cmp));
        }
      }
      result.frames.push(row);
    }
  } finally {
    game.draw = draw; game.update = update;
    view.cam.quaternion.copy(rotation); view.cam.updateMatrixWorld(true);
    view.t = t; view.cut(); sky.clouds = original;
    for (const c of Object.values(modes)) c.dispose();
  }
  return result;
}
