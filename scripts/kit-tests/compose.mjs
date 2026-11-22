// Kit test part "compose": node scripts/kit-test.mjs compose   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// music composer: seeded, every part the same length, every note a real note
{
  const { compose, MOODS, STYLES } = await import('../../src/kit/compose.js'), { freq } = await import('../../src/kit/sound.js'), { VOICES, KITS } = await import('../../src/kit/instruments.js');
  const PARTS = ['lead', 'bass', 'pad', 'pad2', 'pad3', 'arp', 'drums', 'drums2', 'lead2'];
  const check = (t, what, bars) => {
    const B = t.info.steps;
    for (const k of PARTS) {
      const toks = t[k].split(' '); assert.equal(toks.length, bars * B, `${what} ${k} is ${bars} bars of ${B}`);
      for (const x of toks) if (k.startsWith('drums')) assert.ok(/^([kshcortpbg]+|\.)$/.test(x), `${what} drum ${x}`); else assert.ok(x === '.' || x === '-' || freq(x) > 30, `${what} ${k} note ${x}`);
    }
    assert.ok(t.info.bpm >= 60 && t.info.bpm <= 180 && t.tempo === Math.round(t.info.bpm * t.info.beat / 2), `${what} tempo ${t.info.bpm}`);
    assert.equal(t.info.chords.length, bars);
    assert.equal(t.accent.length, B, `${what} accent is a bar`);
    // the bass sits low, the tune above it, the chords between
    const midi = k => t[k].split(' ').map(freq).filter(Boolean).map(f => 69 + 12 * Math.log2(f / 440));
    const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
    if (midi('bass').length && midi('lead').length) assert.ok(avg(midi('bass')) + 12 < avg(midi('lead')), `${what} bass under the tune`);
  };
  for (const mood of Object.keys(MOODS)) for (const bars of [4, 8]) {
    const t = compose({ mood, seed: 'kit-test', bars });
    assert.equal(JSON.stringify(t), JSON.stringify(compose({ mood, seed: 'kit-test', bars })), 'same seed, same tune');
    check(t, `${mood} ${bars}`, bars);
    assert.equal(t.loopFrom, 0, 'a loop goes round from the top');
  }
  // songs: every style, sections, going round from the first verse, and the style's own band named in the kit
  for (const style of Object.keys(STYLES)) for (const mood of ['happy', 'sad']) {
    const t = compose({ mood, style, seed: 'kit-test' }), I = t.info, what = `${mood} ${style}`;
    assert.equal(I.style, style);
    assert.equal(JSON.stringify(t), JSON.stringify(compose({ mood, style, seed: 'kit-test' })), `${what}: same seed, same song`);
    check(t, what, I.bars);
    const kinds = I.sections.map(s => s.kind);
    assert.ok(kinds[0] === 'intro' && kinds.includes('verse') && kinds.includes('chorus') && kinds.includes('bridge'), `${what} sections ${kinds}`);
    assert.equal(t.loopFrom, I.sections[1].bar * I.steps, `${what} goes round from the first verse`);
    assert.equal(I.sections.reduce((s, x) => s + x.bars, 0), I.bars);
    const secs = I.bars * I.steps * 60 / t.tempo / 2; assert.ok(secs > 50 && secs < 200, `${what} lasts ${secs.toFixed(0)} s`);
    for (const [part, v] of Object.entries(t.sound.voices)) assert.ok(part === 'drums' ? KITS[v] : VOICES[v], `${what} ${part}: ${v} is an instrument`);
    // the intro is quieter than a chorus (fewer notes)
    const at = k => I.sections.find(s => s.kind === k), notes = (k, part) => { const s = at(k); return t[part].split(' ').slice(s.bar * I.steps, (s.bar + s.bars) * I.steps).filter(x => x !== '.' && x !== '-').length / s.bars; };
    assert.ok(notes('intro', 'lead') === 0 && notes('chorus', 'lead') > 0, `${what}: the tune comes in after the intro`);
    // a chorus says its hook again: its first two bars come back in the last chorus (moved up when the key lifts)
    const ch = at('chorus'), last = I.sections.find(s => s.kind === 'last'), bar2 = s => t.lead.split(' ').slice(s.bar * I.steps, (s.bar + 2) * I.steps).map(x => freq(x) ? Math.round(12 * Math.log2(freq(x) / 440)) : x);
    if (last) assert.deepEqual(bar2(last).map(x => typeof x === 'number' ? x - I.lift : x), bar2(ch), `${what}: the last chorus has the chorus's hook`);
  }
  assert.notEqual(compose({ seed: 1 }).lead, compose({ seed: 2 }).lead, 'different seeds, different tunes');
  const styles = new Set(); for (let i = 0; i < 40; i++) styles.add(compose({ mood: 'happy', seed: 'g' + i }).info.style);
  assert.ok(styles.size >= 4, `a mood's games get several styles (${[...styles]})`);
  console.log('gs.sound.compose ok');
}
