// Kit test part "cleanup": node scripts/kit-test.mjs cleanup   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// one clean-up registry: every kit's stop runs, and one failing doesn't stop the rest
{
  const { register, stopAll, pauseAll, resumeAll } = await import('../../src/kit/cleanup.js');
  const log = [];
  register('test-a', { stop: () => { log.push('a'); throw new Error('boom'); }, pause: () => log.push('pa'), resume: () => log.push('ra') });
  register('test-b', { stop: () => log.push('b') });
  stopAll(); pauseAll(); resumeAll();
  assert.ok(log.includes('a') && log.includes('b') && log.includes('pa') && log.includes('ra'), 'cleanup hooks all run ' + log);
  console.log('cleanup ok');
}

// a card's subscriptions end when it leaves the feed; a failed lazy load can be tried again
{
  const { ownedBy, onRelease, release } = await import('../../src/kit/cleanup.js');
  const card = {}, log = [];
  ownedBy(card, () => onRelease(() => log.push('off')));
  assert.equal(onRelease(() => log.push('stray')), null, 'nothing to tie to outside make() / reset()');
  release(card); release(card);
  assert.deepEqual(log, ['off'], 'onRelease runs once when the card goes');
  const { lazy } = await import('../../src/kit/lazy.js');
  let tries = 0;
  const lib = lazy('flaky', () => { if (++tries === 1) throw new Error('offline'); return 'lib'; });
  let e1 = null; try { lib.get(); } catch (e) { e1 = e; }
  assert.ok(e1?.kitLoading, 'first get starts the load');
  await e1.kitLoading.then(() => assert.fail('should fail'), () => {});
  let e2 = null; try { lib.get(); } catch (e) { e2 = e; }
  assert.ok(e2?.kitLoading, 'after a failure, the next get loads again (not the old error)');
  assert.equal(await e2.kitLoading, 'lib'); assert.equal(lib.get(), 'lib', 'second try works');
  console.log('release + lazy retry ok');
}
