// node scripts/studio.mjs inspect echo-loop [--no-open]
import { existsSync } from 'node:fs';
import { dev } from '../lib/serve.cjs';

const [id, flag, ...rest] = process.argv.slice(2);
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id || '') || !existsSync(new URL('../../src/games/' + id + '.js', import.meta.url))
    || (flag && flag !== '--no-open') || rest.length) {
  console.log('node scripts/studio.mjs inspect <game-id> [--no-open]');
  process.exit(id === '--help' ? 0 : 2);
}
const path = '?only=' + id + '&inspect';
const { server, url } = await dev({ mode: 'bundled', server: { host: 'localhost' } });
console.log('Maker inspector  ' + url + path);
if (!flag) {
  server.config.server.open = '/' + path;
  server.openBrowser();
}
