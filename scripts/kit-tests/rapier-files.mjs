// Kit test part "rapier-files": node scripts/kit-test.mjs rapier-files   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// the physics engine as real .wasm files (vite.config.js rapierWasmFiles): the built app loads the file the
// package ships, and a package whose file doesn't match its text is left as it is
{
  const { rapierWasmFiles } = await import('../../vite.config.js'), { readFileSync } = await import('node:fs'), { resolve } = await import('node:path');
  const plug = rapierWasmFiles(), warned = [], ctx = { warn: m => warned.push(m) };
  for (const pack of ['rapier2d-compat', 'rapier2d-simd-compat', 'rapier3d-compat', 'rapier3d-simd-compat']) {
    const id = resolve('node_modules/@dimforge', pack, 'dist/rapier.mjs'), code = readFileSync(id, 'utf8'), out = plug.transform.call(ctx, code, id);
    const file = `rapier_wasm${pack.slice(6, 8)}_bg.wasm`;
    assert.ok(out && out.code.includes(`module_or_path:new URL("./${file}", import.meta.url)`) && !out.code.includes('AGFzbQ') && out.code.length < code.length / 10, pack + ': loads ' + file + ' in place of the text');
  }
  const id = resolve('node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs'), code = readFileSync(id, 'utf8');
  assert.equal(plug.transform.call(ctx, code.replace('"AGFzbQEAAAAB', '"AGFzbQEAAAAC'), id), null, 'text that is not the file\'s bytes: left alone');
  assert.equal(plug.transform.call(ctx, 'export const a = 1;', resolve('src/kit/physics.js')), null, 'other files: untouched');
  assert.ok(warned.length === 1 && plug.apply === 'build', 'and it says so; build only');
  console.log('rapier as .wasm files: all four packages, left alone when the file does not match ok');
  // the games built into dev and test builds: each behind a small module that knows its own address,
  // so the app can load the file again as a fresh copy (src/main.js bootGame)
  const { bundledGames } = await import('../../vite.config.js');
  const games = bundledGames(false), ONE = 'virtual:bundled-games/stack.js';
  games.configResolved({ command: 'build' });
  const all = games.load(games.resolveId('virtual:bundled-games'));
  assert.ok(all.includes('import("' + ONE + '")') && /export const fresh = \{\};/.test(all) && all.includes('"copy=" + n'), 'bundled games: each is loaded through its own small module, and fresh() loads it again');
  assert.ok(games.resolveId(ONE) && games.load(games.resolveId(ONE)).includes('export const url = import.meta.url;') && games.load(games.resolveId(ONE)).includes(resolve('src/games/stack.js')), 'in a build the small module\'s address is the game\'s chunk');
  games.configResolved({ command: 'serve' });
  assert.ok(games.load(games.resolveId(ONE)).includes('"/src/games/stack.js"'), 'on the dev server it is the game\'s file');
  assert.equal(games.resolveId('virtual:something-else'), null);
  assert.equal(bundledGames(true).load(games.resolveId('virtual:bundled-games')), 'export default [];\nexport const fresh = {};', 'the streamed app has no games built in');
  console.log('bundled games: a fresh copy of each game file can be loaded ok');
}
