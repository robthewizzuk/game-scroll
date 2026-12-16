// Listing validation is shared by readers and the release check. Real reader,
// IDB and network cases live in scripts/{catalogue-test,share-link}.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256, validCatalogue, validGameId } from '../../src/catalogue.js';
import { APP_ORIGINS, checkCatalogue, onPublication, readPublished, releaseCatalogue, verifyFiles, verifyGame } from '../lib/release-catalogue.mjs';
import { checkReader, firstPlayable, playStatus, projectStatus, readerOrigin } from '../release-status.mjs';

const pub = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const release = (url, mode = 'signed') => checkCatalogue({
  GS_CATALOGUE_MODE: mode, VITE_GAMES_URL: url, VITE_CATALOGUE_KEY: mode === 'signed' ? pub : '',
});
for (const base of [undefined, '', '/', '///', '/games', 'https:', 'https://', 'https:///host',
  'host.invalid', 'http://host.invalid', 'https://host.invalid/?v=1', 'https://host.invalid#games',
  'https://name:pass@host.invalid', 'https://host.invalid/ ', 'file:///games']) {
  for (const mode of ['legacy', 'signed']) assert.throws(() => release(base, mode), /VITE_GAMES_URL/);
}
for (const base of ['https://assets.game-scroll.com', 'https://host.invalid/v1/', 'http://localhost:4173',
  'http://127.0.0.1:4173', 'http://[::1]:4173/fixtures']) assert.equal(release(base).mode, 'signed');

const signedReader = release('https://host.invalid'), unsigned = release('https://host.invalid', 'legacy');
assert.match(checkReader(unsigned, unsigned), /unsigned manifest/);
assert.match(checkReader(signedReader, signedReader), new RegExp(signedReader.fingerprint));
for (const actual of [null, unsigned, { ...signedReader, host: 'https://other.invalid/' }, { ...signedReader, fingerprint: 'other' }])
  assert.throws(() => checkReader(actual, signedReader), /Packaged catalogue/);
assert.throws(() => checkReader(signedReader, unsigned), /Packaged catalogue/);
assert.throws(() => checkReader({ ...signedReader, web: '0' }, signedReader), /Packaged catalogue/);
assert.equal(readerOrigin('dist', signedReader), 'https://localhost');
assert.equal(readerOrigin('app.aab', signedReader), 'https://localhost');
assert.equal(readerOrigin('Payload/App.app/public', signedReader), 'capacitor://localhost');
let builtWeb;
releaseCatalogue({ VITE_WEB: '1', GS_CATALOGUE_MODE: 'signed', VITE_GAMES_URL: signedReader.host, VITE_CATALOGUE_KEY: pub })
  .generateBundle.call({ emitFile: asset => { builtWeb = JSON.parse(asset.source); } }, null,
    { main: { type: 'chunk', code: pub } });
assert.equal(readerOrigin('dist', builtWeb), 'https://robthewizzuk.github.io');
const originalFetch = globalThis.fetch;
try {
  let headers = () => ({}), body = () => 'abc';
  const calls = [];
  globalThis.fetch = async (url, request) => {
    const origin = new Headers(request.headers).get('origin');
    calls.push(origin);
    return new Response(body(origin), { headers: headers(origin) });
  };
  // Browsers don't need CORS on the same origin. A cross-origin native
  // release and the public games host must both check the actual response.
  assert.equal(await readPublished(signedReader, 'abc', 'https://host.invalid'), 'abc');
  assert.deepEqual(calls.splice(0), [null]);
  const game = { file: 'games/fixture.js', sha256: await sha256('abc') };
  await assert.rejects(readPublished(signedReader, 'catalogue.json', APP_ORIGINS.ios), /CORS.*capacitor/);
  await assert.rejects(verifyGame(signedReader, game), /CORS.*fixture/);
  headers = () => ({ 'Access-Control-Allow-Origin': APP_ORIGINS.native });
  await verifyGame(signedReader, game, APP_ORIGINS.native);
  await assert.rejects(verifyGame(signedReader, game), /CORS.*capacitor/);
  headers = origin => ({ 'Access-Control-Allow-Origin': origin });
  calls.length = 0;
  await verifyGame(signedReader, game);
  assert.deepEqual(calls.splice(0), Object.values(APP_ORIGINS));
  body = origin => origin === APP_ORIGINS.web ? 'different' : 'abc';
  await assert.rejects(verifyGame(signedReader, game), /Different game content/);
  body = () => 'abc';
  headers = origin => origin === APP_ORIGINS.web ? {} : { 'Access-Control-Allow-Origin': '*', Vary: 'Accept-Encoding, Origin' };
  await assert.rejects(verifyGame(signedReader, game), /CORS.*github/);
  headers = origin => origin === APP_ORIGINS.web ? {} : { 'Access-Control-Allow-Origin': origin === APP_ORIGINS.ios ? '*' : origin };
  await assert.rejects(verifyGame(signedReader, game), /CORS.*github/);
  headers = () => ({ 'Access-Control-Allow-Origin': '*' });
  calls.length = 0;
  await verifyGame(signedReader, game);
  assert.equal(calls.length, 1);

  // Reproduce a rate limit partway through publication without making live
  // requests or sleeping. The queue must finish every file at its full hash.
  const games = Array.from({ length: 259 }, (_, i) => ({ ...game, file: 'games/game-' + i + '.js' }));
  const start = Date.UTC(2026, 11, 15);
  let time = start;
  const clock = { now: () => time, sleep: async ms => { time += ms; } };
  const requests = [];
  const reply = (status = 200, after) => new Response('abc', { status, headers: {
    'Access-Control-Allow-Origin': '*', ...(after && { 'Retry-After': after }),
  } });
  let respond = () => reply();
  globalThis.fetch = async url => {
    requests.push({ file: url.pathname.slice(1), time });
    return respond(requests.length);
  };
  const resume = start + 115000;
  respond = n => n === 100 ? reply(429, '60') : n === 101 ? reply(429, new Date(resume).toUTCString()) : reply();
  await verifyFiles(signedReader, games, clock);
  assert.deepEqual(requests.map(r => r.file), [...games.slice(0, 100), games[99], ...games.slice(99)].map(g => g.file));
  assert.equal(requests[100].time - requests[99].time, 60000);
  assert.equal(requests[101].time, resume);
  const gaps = requests.slice(1).map((r, i) => r.time - requests[i].time);
  assert(gaps.slice(0, 99).every(ms => ms === 125), 'pace public GETs even before the first 429');
  assert(gaps.slice(101, 117).every(ms => ms === 500), 'restart slowly after a 429');
  assert(gaps.slice(117).every(ms => ms === 250), 'maintain the reduced rate after recovery');
  assert(time - start < 6 * 60 * 1000);
  // A permanent per-request slowdown after consecutive limits used to
  // exhaust the six minutes before even one Origin per game had been read.
  requests.length = 0;
  const limitedAt = time;
  respond = n => n <= 2 ? reply(429, '60') :
    new Response('abc', { headers: { 'Access-Control-Allow-Origin': '*', Vary: 'Origin' } });
  await verifyFiles(signedReader, games, clock);
  assert.equal(requests.length, 2 + games.length * Object.keys(APP_ORIGINS).length);
  assert(time - limitedAt < 6 * 60 * 1000);
  requests.length = 0;
  respond = n => n === 1 ? reply(429) : n === 2 ? reply(429, 'invalid') : reply();
  await verifyFiles(unsigned, [game], clock);
  assert.equal(requests.length, 3);
  assert(requests[2].time - requests[1].time > requests[1].time - requests[0].time, 'increase backoff without a valid header');
  requests.length = 0;
  respond = () => reply(429);
  await assert.rejects(verifyFiles(signedReader, games, { ...clock, once: true }), /429/);
  assert.equal(requests.length, 1);
  requests.length = 0;
  await assert.rejects(verifyFiles(signedReader, games, clock), /429/);
  assert.equal(requests.length, 5, 'repeated rate limits must stop publication');
  for (const [response, error] of [
    [reply(429, '99999999'), /429/], [reply(403), /403/], [new Response('abc'), /CORS/],
    [new Response('wrong', { headers: { 'Access-Control-Allow-Origin': '*' } }), /does not match/],
  ]) {
    requests.length = 0;
    respond = () => response;
    await assert.rejects(verifyFiles(signedReader, games, clock), error);
    assert.equal(requests.length, 1, 'fail closed on ' + error);
  }
  requests.length = 0;
  respond = () => reply(429, '100');
  await assert.rejects(verifyFiles(signedReader, games, clock), /429/);
  assert.equal(requests.length, 4, 'do not exceed the overall preflight budget or shorten Retry-After');
} finally { globalThis.fetch = originalFetch; }
let retries = 0;
assert.equal(await onPublication(() => { if (++retries < 3) throw Error('not ready'); return 1; }, 3, 0), 1);
retries = 0;
await assert.rejects(onPublication(() => { retries++; throw Error('unavailable'); }, 3, 0), /unavailable/);
assert.equal(retries, 3);
for (const failure of [{ mismatch: true }, { status: 429, retryAfter: '120' }]) {
  retries = 0;
  const error = Object.assign(Error('publication failed'), failure);
  await assert.rejects(onPublication(() => { retries++; throw error; }, 3, 0), /publication failed/);
  assert.equal(retries, 1, 'a hash mismatch or exhausted wait budget stops the live check');
}

// Compiled AAPT2 dumps. A proto APK from an AAB names the resource, while
// binary APKs use the numeric resource ID. A different meta-data tag cannot
// supply the missing link, and a translated project ID cannot be trusted.
const project = 'string/game_services_project_id';
const resources = value => '    resource 0x7f010000 ' + project + '\n      () "' + value + '" src=res/values/strings.xml:1';
const manifest = value => `E: meta-data (line=2)
  A: http://schemas.android.com/apk/res/android:name(0x01010003)="com.google.android.gms.games.APP_ID"
  A: http://schemas.android.com/apk/res/android:value(0x01010024)=@${value}
E: meta-data (line=3)
  A: android:value(0x01010024)=@string/game_services_project_id`;
const link = manifest('0x7f010000');
for (const attr of [link, manifest(project)])
  assert.equal(projectStatus(resources('123456'), attr), 'configured');
for (const id of ['0', '000000000', '12345', '123456A', '123456 '])
  assert.notEqual(projectStatus(resources(id), link), 'configured');
assert.notEqual(projectStatus(resources('123456'), manifest('0x7f010001')), 'configured');
assert.notEqual(projectStatus(resources('123456') + '\n     (fr) "654321"', link), 'configured');
assert.notEqual(projectStatus('', link), 'configured');
const storeRows = id => [{ kind: 'achievement', android: 'test-a' }, { kind: 'leaderboard', android: id }];
assert.equal(playStatus('configured', storeRows('test-b')).ready, true);
assert.equal(playStatus('configured', storeRows('test-a')).ready, false);
assert.equal(playStatus('configured', storeRows('')).ready, false);
assert.equal(playStatus('unconfigured', storeRows('test-b')).ready, false);

for (const file of readdirSync(new URL('../../src/games/', import.meta.url))) {
  if (file.endsWith('.js')) assert.ok(validGameId(file.slice(0, -3)), file);
}
assert.equal(validGameId('a'.repeat(64)), true);
for (const name of ['constructor', '__proto__', 'toString', 'bad--id', '', 1, 'a'.repeat(65)]) assert.equal(validGameId(name), false);
const work = mkdtempSync(join(tmpdir(), 'gs-id-'));
try {
  mkdirSync(join(work, 'scripts/templates'), { recursive: true });
  mkdirSync(join(work, 'src/games'), { recursive: true });
  writeFileSync(join(work, 'package.json'), '{"type":"module"}');
  for (const path of ['src/catalogue.js', 'scripts/new-game.mjs', 'scripts/templates/phone.js'])
    copyFileSync(new URL('../../' + path, import.meta.url), join(work, path));
  const make = name => spawnSync(process.execPath, ['scripts/new-game.mjs', name, '--style', 'phone', '--creator', 'Test'],
    { cwd: work, encoding: 'utf8' });
  const bad = make('Constructor');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /reserved game id/);
  assert.ok(!existsSync(join(work, 'src/games/constructor.js')));
  const long = make('a'.repeat(65));
  assert.equal(long.status, 1);
  assert.match(long.stderr, /up to 64/);
  assert.equal(make('a'.repeat(64)).status, 0);
  const good = make('constructor-kit');
  assert.equal(good.status, 0, good.stderr);
  assert.ok(existsSync(join(work, 'src/games/constructor-kit.js')));
} finally { rmSync(work, { recursive: true, force: true }); }

const id = 'tiny-game', hash = 'a'.repeat(12), sum = 'a'.repeat(64);
const meta = { id, title: 'Tiny Game', w: 240, h: 320 };
const old = { id, file: 'games/' + id + '.' + hash + '.js', hash, meta };
const signed = { ...old, sha256: sum, needs: { 'gamescroll.js': ['util'], '@api': ['draw'] } };
const gs = { util: { clamp() {} }, palettes: { PAL: { green: [] } } };
const playable = { ...old, sha256: sum, needs: { 'gamescroll.js': ['util.clamp'], '@api': ['save'] } };
const unavailable = [signed, { ...old, needs: { 'future.js': [] } }, { ...old, needs: { 'gamescroll.js': ['util.future'] } },
  { ...old, meta: { ...meta, location: 'future' } }, { ...old, meta: { ...meta, retro: true, pal: 'future' } },
  { ...old, id: 'ar-lab' }, { ...old, meta: { ...meta, ar: 'world' } }];
const native = ['nextgen', 'ar'].map(era => ({ ...playable, meta: { ...meta, era } }));
assert.throws(() => firstPlayable(unavailable, gs), /no compatible feed game/);
assert.throws(() => firstPlayable([...unavailable, ...native], gs, true), /no compatible feed game/);
assert.equal(firstPlayable([...unavailable, ...native, playable], gs, true), playable);
assert.equal(firstPlayable([...unavailable, ...native, playable], gs), native[0]);
assert.equal(firstPlayable([{ ...old, meta: { ...meta, retro: true, pal: 'green' } }], gs).id, id);
const list = { v: 1, built: 100, games: [signed] };
assert.equal(await sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
assert.equal(validCatalogue({ v: 1, games: [old] }, false), true, 'old unsigned listing');
assert.equal(validCatalogue({ ...list, games: [old] }, true), false, 'signed needs full digest');
assert.equal(validCatalogue({ ...list, built: undefined }, true), false, 'signed needs build time');
for (const mode of [false, true]) {
  const game = patch => validCatalogue({ ...list, games: [{ ...signed, ...patch }] }, mode);
  assert.equal(game({}), true, 'old signed listing without a source hash');
  assert.equal(game({ id: 'constructor', file: 'games/constructor.' + hash + '.js', meta: { ...meta, id: 'constructor' } }), false);
  assert.equal(game({ sourceHash: 'b'.repeat(64) }), true);
  assert.equal(game({ needs: { 'future.js': ['new.member'], '@api': ['newName'] } }), true, 'unknown capabilities are per-game');
  assert.equal(game({ meta: { ...meta, location: 'future' } }), true);
  for (const m of [null, { ...list, v: 3 }, { ...list, built: -1 }, { ...list, built: 1.5 },
    { ...list, steer: 1 }, { ...list, steer: [null] }, { ...list, app: [] }, { ...list, app: { android: { min: 'huge' } } },
    { ...list, games: [] }, { ...list, games: [signed, null] },
    { ...list, games: [signed, signed] }]) assert.equal(validCatalogue(m, mode), false, JSON.stringify(m));
  for (const patch of [{ id: '../bad' }, { hash: 0 }, { sha256: 'b'.repeat(64) }, { sha256: hash },
    { sourceHash: 'Z'.repeat(64) }, { file: '../' + old.file }, { file: old.file + '?b' }, { file: old.file.replace(id, 'wrong') },
    { meta: null }, { meta: { ...meta, id: 'other' } }, { meta: { ...meta, w: 0 } }, { meta: { ...meta, h: '1' } },
    { meta: { ...meta, uses: {} } }, { meta: { ...meta, traits: [1] } }, { meta: { ...meta, pal: [] } },
    { needs: [] }, { needs: { foo: null } }, { needs: { foo: [5] } }, { needs: { foo: [''] } }])
    assert.equal(game(patch), false, JSON.stringify(patch));
}
