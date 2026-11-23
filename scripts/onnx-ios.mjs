#!/usr/bin/env node
// Fetches ONNX Runtime for the iOS app (plugins/npu): the onnxruntime.xcframework from Microsoft's official
// NuGet package Microsoft.ML.OnnxRuntime, into plugins/npu/ios/Frameworks (not in git, 50 MB unpacked).
// Run it once before building the iOS app (the iOS workflows do): `npm run onnx-ios`.
//
// Why NuGet: ONNX Runtime's Swift package (github.com/microsoft/onnxruntime-swift-package-manager) can no
// longer be cloned, and its CocoaPods download host is gone. NuGet keeps every release; both the package
// and the framework inside it must have the SHA-256 below, so a changed file is never built into the app.
// A new version: change VERSION and both sums (the script prints what it got when they differ).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '1.24.2';
const NUPKG_SHA = '782564d3d68e87269ea1812cc94710ad06fe014faf093f01a6f89d0bd58719d3';
const XCF_SHA = 'a161fe8628ed3bf8d97915bd34063fe115f58a1b9b0f4f0baec78c62487ac3ee';
const URL = `https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/${VERSION}/microsoft.ml.onnxruntime.${VERSION}.nupkg`;
const INNER = 'runtimes/ios/native/onnxruntime.xcframework.zip';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'plugins/npu/ios/Frameworks');
const FW = join(OUT, 'onnxruntime.xcframework');
const MARK = join(FW, '.gamescroll-version');
const want = `${VERSION} ${XCF_SHA}\n`;

const sha = (b) => createHash('sha256').update(b).digest('hex');
const fail = (m) => { console.error(`onnx-ios: ${m}`); process.exit(1); };

if (existsSync(MARK) && readFileSync(MARK, 'utf8') === want) {
  console.log(`onnx-ios: ONNX Runtime ${VERSION} is already in plugins/npu/ios/Frameworks`);
  process.exit(0);
}

console.log(`onnx-ios: fetching ONNX Runtime ${VERSION} from NuGet`);
let pkg;
for (let i = 1; ; i++) {
  try {
    const r = await fetch(URL);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    pkg = Buffer.from(await r.arrayBuffer());
    break;
  } catch (e) {
    if (i === 4) fail(`could not download ${URL}: ${e.message}`);
    await new Promise((ok) => setTimeout(ok, 2000 * i));
  }
}
if (sha(pkg) !== NUPKG_SHA) fail(`the NuGet package is not the one this app expects (got ${sha(pkg)})`);

const tmp = mkdtempSync(join(tmpdir(), 'onnx-ios-'));
try {
  const nupkg = join(tmp, 'ort.nupkg'), inner = join(tmp, 'xcframework.zip');
  writeFileSync(nupkg, pkg);
  writeFileSync(inner, execFileSync('unzip', ['-p', nupkg, INNER], { maxBuffer: 256 << 20 }));
  const got = sha(readFileSync(inner));
  if (got !== XCF_SHA) fail(`the framework inside the package is not the one this app expects (got ${got})`);
  rmSync(FW, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  execFileSync('unzip', ['-q', inner, '-d', OUT]);
  if (!existsSync(join(FW, 'Info.plist'))) fail('the package had no onnxruntime.xcframework');
  writeFileSync(MARK, want);
  console.log('onnx-ios: ONNX Runtime is in plugins/npu/ios/Frameworks/onnxruntime.xcframework');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
