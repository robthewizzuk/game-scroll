// Shared by functional checks that support both browser engines. Chromium keeps
// its existing launch flags. WebKit takes no Chromium-only arguments or channel.
const { chromium, webkit, devices } = require('playwright');
const isWebKit = process.argv.includes('--webkit');
const engine = isWebKit ? webkit : chromium;
const launch = chromiumArgs => engine.launch(isWebKit ? {} : { args: chromiumArgs });

module.exports = { devices, engine, isWebKit, launch };
