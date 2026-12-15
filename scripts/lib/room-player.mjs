import assert from 'node:assert/strict';

// The same check after an editor save or an ordinary text change. Both
// fixtures set the standard Echo Loop speed and eight-second loop.
export async function verifyIntro(page, live = false) {
  const result = await page.evaluate(async live => {
    const { loadParts } = await import('/src/gamescroll.js');
    await loadParts(['effects', 'rounds', 'pixel', 'sound', 'device', 'tiles', 'replay', 'util', 'tick']);
    const def = live ? window.__gs.active.def : (await import('/src/games/echo-loop.js?fixture')).default;
    const { previewRoom } = await import('/src/room-grid.js');
    const { runReplay } = await import('/src/replay-session.js');
    const data = await (await fetch('/__gs/room', { headers: { 'x-gs-editor': 'room' } })).json();
    const route = previewRoom(data.rows, data), inputs = [];
    if (route.errors.length) throw Error(route.errors.join(' '));
    if (live) {
      const { x, y } = __gs.active.game.inspect(), start = route.plate[0];
      if (x !== 16 * start.x + 8 || y !== 16 * start.y + 8) throw Error('The live card has a stale spawn');
    }
    let tick = 0;
    function tap(x, y) { inputs.push([tick, 'down', x, y, 0], [tick, 'up', x, y, 0]); }
    function walk(path) {
      for (const { x, y } of path.slice(1)) { tap(16 * x + 8, 16 * y + 24); tick += 20; }
    }
    walk(route.plate); tick += 4;
    tap(154, 165); tick += 30 + Math.ceil(route.wait * 60);
    walk(route.exit);
    const reports = [];
    for (const daily of [false, true]) {
      const hash = data.revision;
      const run = await runReplay(def, { hash, hz: 0, inputs, ticks: tick, route: daily ? { room: 0, rules: def.dailyRoute.rules } : null });
      const replay = await runReplay(def, { hash, hz: 30, tape: run.tape });
      reports.push({ daily, final: run.final, replayed: replay.ok, draws: replay.draws });
    }
    return reports;
  }, live);
  for (const { daily, final, replayed, draws } of result) {
    assert.ok(replayed && draws > 30);
    assert.equal(final.simulation.room, 0);
    assert.equal(final.simulation.solved, true);
    assert.equal(final.simulation.echoes, 1);
    assert.equal(final.score, daily ? 0 : 20);
  }
}
