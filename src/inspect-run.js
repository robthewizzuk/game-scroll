// Interactive input for the same seeded, blank-player session as the CLI.
// Physical pointer IDs never enter exported cases. Queue taps until the next
// simulation tick so changing display rate cannot change the recorded clock.
import { captureInputs, runReplay } from './replay-session.js';
import { gameVersion } from './game-version.js';
import { replayHeader } from './replay-tape.js';
import { tickRate } from './kit/tick.js';

export const recordingKeys = ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown',' ','Enter'];

function bindInput(canvas, signal, game) {
  const fingers = new Map(), pointers = new Set(), keys = new Map(), pending = [];
  const point = e => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) * canvas.width / r.width, (e.clientY - r.top) * canvas.height / r.height];
  };
  function pointer(e) {
    const k = e.pointerId;
    if (e.type === 'pointerdown') {
      if (fingers.has(k) || fingers.size >= 16) return;
      let id = 0;
      while (pointers.has(id)) id++;
      canvas.setPointerCapture(k);
      fingers.set(k, id); pointers.add(id);
      pending.push(['down', ...point(e), id]);
    } else if (fingers.has(k)) {
      const id = fingers.get(k);
      if (e.type === 'pointermove') pending.push(['move', ...point(e), true, id]);
      else {
        pending.push(e.type === 'pointerup' ? ['up', ...point(e), id] : ['cancel', id]);
        fingers.delete(k); pointers.delete(id);
      }
    }
  }
  for (const name of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture']) {
    canvas.addEventListener(name, pointer, { signal });
  }
  function key(e) {
    if (!recordingKeys.includes(e.key)) return;
    if (e.target.closest?.('input,select,textarea,button,summary,[contenteditable]') && (e.type === 'keydown' || !keys.has(e.key))) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.repeat) return;
    const down = e.type === 'keydown';
    if (down) keys.set(e.key, ['keyboard']);
    else if (!keys.delete(e.key)) return;
    pending.push(['key', e.key, down]);
  }
  addEventListener('keydown', key, { capture: true, signal });
  addEventListener('keyup', key, { capture: true, signal });
  addEventListener('blur', () => {
    if (!fingers.size && !keys.size) return;
    // Match playInput.cancel: legacy games hold their own keys, newer
    // games may treat key-up as a commit and should only receive cancel.
    if (!game.cancel && game.key) for (const k of keys.keys()) pending.push(['key', k, false]);
    fingers.clear(); keys.clear(); pointers.clear(); pending.push(['cancel']);
  }, { signal });
  return { pointers, keys, pending };
}

export async function recordCase({ card, canvas, debug, signal, seed, initial, ready }) {
  const { def } = card, rate = tickRate(def) || 60;
  const hash = gameVersion(def), width = def.w, height = def.h;
  await runReplay(def, { seed, hash, width, height, rate, ticks: 1, knobs: initial, ctx: canvas.getContext('2d'), signal,
    async drive(player) {
      const { owner, game, knobs, setKnobs, sample } = player;
      const capture = captureInputs({ seed, checks: true, knobs });
      const input = owner.input = bindInput(canvas, signal, game);
      owner.game = game; owner.state = 'recording'; owner.makerTicks = 0; owner.score = player.score;
      let raf, busy = false, last = 0, seconds = 0;
      function tape() {
        if (!owner.makerTicks) throw Error('Advance one tick before exporting.');
        const data = capture.data();
        return { ...replayHeader(def, { ...data, width, height, hash }), checks: data.checks };
      }
      async function replay(overrides) {
        if (busy) throw Error('Already checking a recording.');
        const recorded = tape();
        debug.pause(true);
        busy = true;
        try {
          return await runReplay(def, { hash, tape: recorded, overrides, signal,
            yieldTurn: () => new Promise(resolve => requestAnimationFrame(resolve)) });
        } finally { busy = false; if (!signal.aborted) player.draw(); }
      }
      async function advance() {
        const events = input.pending.splice(0);
        for (const [kind, ...args] of events) capture.event(kind, ...args);
        const dt = player.update(events);
        if (def.era === 'board') { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
        player.captureFrame(capture, dt);
        owner.makerTicks++; owner.score = player.score;
        if (player.over || owner.makerTicks >= 18000) {
          owner.state = player.over ? 'finished' : 'limit';
          debug.pause(true);
        }
      }
      await new Promise((resolve, reject) => {
        const stop = () => { cancelAnimationFrame(raf); resolve(); };
        signal.addEventListener('abort', stop, { once: true });
        if (signal.aborted) return stop();
        async function frame(now) {
          try {
            const dt = last ? Math.min(.1, (now - last) / 1000) : 0;
            last = now;
            if (owner.state === 'recording' && !busy) {
              const single = debug.paused && debug.steps > 0;
              if (single) debug.steps--;
              seconds = debug.paused ? 0 : seconds + dt * debug.speedOf();
              const n = single ? 1 : Math.min(8, Math.floor(seconds * rate));
              if (!single) seconds = Math.min(1 / rate, seconds - n / rate);
              for (let i = 0; i < n && !signal.aborted && owner.state === 'recording'; i++) await advance();
              if (n && !signal.aborted) {
                player.draw();
                if (debug.on && debug.boxes && game.debug) {
                  const ctx = canvas.getContext('2d'); ctx.save();
                  try { sample(() => game.debug(ctx)); } finally { ctx.restore(); }
                }
              }
            }
            if (!signal.aborted) raf = requestAnimationFrame(frame);
          } catch (e) { reject(e); }
        }
        ready({ owner, tape, replay, knobs, setKnobs, sample });
        raf = requestAnimationFrame(frame);
      });
    },
  });
}
