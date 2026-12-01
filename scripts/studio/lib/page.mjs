// The studio's one way to run a test page (scripts/<lab>/index.html) in a headless browser and get back what it made:
// a dev server on a free port with its own optimiser cache (two runs at once had shared node_modules/.vite and hung
// on "504 Outdated Optimize Dep"), Chromium on WebGL or on WebGPU (SwiftShader's Vulkan driver), the page's errors
// collected, and the page's window.result handed back. Every studio tool opens its pages through here.
//   const res = await runPage('scripts/face-lab/', 'who=0&cols=sun:face', { gpu: true, timeout: 30 * 60e3 });
import { createRequire } from 'node:module';
import { createServer as netServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/** A free port to listen on (asked of the system, so runs started together never meet). */
export const freePort = () => new Promise((res, rej) => { const s = netServer(); s.unref(); s.on('error', rej); s.listen(0, () => { const { port } = s.address(); s.close(() => res(port)); }); });

/** Chromium on WebGPU (gpu: true) or WebGL, both drawn in software here as on the PR check's machines. */
export async function browser({ gpu = false } = {}) {
  const { chromium } = require('playwright');
  const icd = join(dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  return chromium.launch(gpu
    ? { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan'], env: { ...process.env, VK_ICD_FILENAMES: icd } }
    : { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
}

/** The dev server (mode bundled, as the checks use), on a port of its own with a cache of its own. */
export async function server(port) {
  port ||= +process.env.PORT || await freePort();
  const { createServer } = await import('vite');
  const s = await createServer({ root: ROOT, mode: 'bundled', cacheDir: join(ROOT, 'node_modules/.vite-studio', String(port % 8)), server: { port, strictPort: true, hmr: false }, logLevel: 'error' });
  await s.listen(); return { s, port, url: `http://localhost:${port}/` };
}

/**
 * Opens one page with a query and waits for its window.result ({ error } fails). opts: gpu, timeout (ms), log (print the page's
 * console errors as they come), onPage (page => ... before it loads: to listen for more).
 */
export async function runPage(path, query = '', { gpu = false, timeout = 30 * 60e3, log = true, onPage } = {}) {
  const sv = await server(), b = await browser({ gpu }), p = await b.newPage(), errs = [];
  p.on('pageerror', e => errs.push(String(e.message || e)));
  p.on('console', m => { if (log && (m.type() === 'error' || process.env.ALLWARN)) console.log('page:', m.text().slice(0, 400)); });
  try {
    await onPage?.(p);
    await p.goto(sv.url + path.replace(/^\//, '') + '?' + (gpu ? 'gpu&' : '') + query);
    await p.waitForFunction(() => window.result, null, { timeout, polling: 500 });
    const res = await p.evaluate(() => window.result);
    if (res.error || errs.length) throw new Error(res.error || errs.join('\n'));
    return res;
  } finally { await b.close().catch(() => {}); await sv.s.close().catch(() => {}); }
}

/** A data: URL's bytes (what the pages hand back for a picture). */
export const bytesOf = dataUrl => Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
