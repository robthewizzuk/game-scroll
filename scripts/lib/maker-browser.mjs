// Watch and replay can run beside a maker's dev server and other checks.
// A private Vite cache keeps a neighbouring optimisation or lab page from
// replacing modules between the first tap and its replay.
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dev } from './serve.cjs';

export async function withMakerBrowser(root, run) {
  const { chromium, devices } = createRequire(import.meta.url)('playwright');
  const cacheDir = mkdtempSync(join(tmpdir(), 'gs-maker-'));
  let browser, vite;
  try {
    vite = await dev({
      root, cacheDir, mode: 'bundled',
      optimizeDeps: { entries: ['index.html'] },
      server: { hmr: false, watch: null },
    });
    browser = await chromium.launch({ headless: true });
    return await run({ browser, devices, url: vite.url });
  } finally {
    await browser?.close(); await vite?.server.close();
    rmSync(cacheDir, { recursive: true, force: true });
  }
}
