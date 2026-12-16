// Shared by functional checks that support both browser engines. Chromium keeps
// its existing launch flags. WebKit takes no Chromium-only arguments or channel.
const { chromium, webkit, devices } = require('playwright');
const isWebKit = process.argv.includes('--webkit');
const engine = isWebKit ? webkit : chromium;
const launch = chromiumArgs => engine.launch(isWebKit ? {} : { args: chromiumArgs });

// Opt into the installed browser and its GPU for local game checks (CHANNEL=chrome).
// Keep Playwright's headless shell and the caller's software flags by default and in CI.
const localGPU = (defaults, extra = []) => process.env.CHANNEL
  ? { channel: process.env.CHANNEL, args: ['--enable-gpu', ...extra] }
  : defaults;
const launchChromium = softwareArgs => chromium.launch(localGPU({ args: softwareArgs }));

module.exports = { devices, engine, isWebKit, launch, launchChromium, localGPU };
