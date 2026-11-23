// HDR check: a button in the QA panel that shows, on the phone in your hand, whether a WebGPU picture can be
// brighter than white (src/kit/gpu.js turns HDR output on where the screen says it has a high dynamic range).
// No test machine can say this: what reaches the eye depends on the browser or web view, the app's window
// (Android shows nothing past white from an app that doesn't ask: src/kit/screenrate.js) and the screen.
//
// It draws, on its own small WebGPU canvas set up as the Next Gen view's is on an HDR screen (half floats,
// extended tone mapping), a row of white tiles at 1x (paper white, the panel's own white), 1.5x, 2x, 3x and 4x
// the light, an orange and a blue at 1x and 2x (they should stay orange and blue, only brighter) and a ramp.
// While it shows, the window is held in HDR mode with room for 4x. You say which is the last tile that still
// looks brighter than the one before, and it gives one report to copy, with what the browser, the window and
// the screen said.
import { perf, BUILD } from './perf.js';
import { hdrFacts } from './kit/gpu.js';
import { screen as scr, holdHdr, askHdr, readScreen } from './kit/screenrate.js';

const LIGHT = [1, 1.5, 2, 3, 4];   // the tiles, in times the light of paper white
const enc = l => l <= .0031308 ? 12.92 * l : 1.055 * Math.pow(l, 1 / 2.4) - .055;   // (the canvas holds sRGB-encoded colours)

const WGSL = /* wgsl */`
struct U { tiles: vec4f, last: f32, two: f32, pad: vec2f };
@group(0) @binding(0) var<uniform> u: U;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = array<vec2f, 3>(vec2f(-1, -3), vec2f(-1, 1), vec2f(3, 1));
  return vec4f(p[i], 0, 1);
}
fn enc(l: f32) -> f32 { return select(12.92 * l, 1.055 * pow(l, 1.0 / 2.4) - .055, l > .0031308); }
@fragment fn fs(@builtin(position) q: vec4f) -> @location(0) vec4f {
  let sz = vec2f(textureDims());
  let uv = q.xy / sz;
  var c = vec3f(0);
  if (uv.y < .46) {
    // five tiles with a black gap between them
    let k = uv.x * 5.0; let i = u32(floor(k)); let f = fract(k);
    if (f > .06 && f < .94 && uv.y > .04 && uv.y < .42) {
      var e = 1.0;
      if (i == 1u) { e = u.tiles.x; } else if (i == 2u) { e = u.tiles.y; } else if (i == 3u) { e = u.tiles.z; } else if (i == 4u) { e = u.tiles.w; }
      if (i >= 5u) { e = u.last; }
      c = vec3f(e);
    }
  } else if (uv.y < .74) {
    // orange and blue, each at 1x then 2x the light: the same colour, brighter
    let k = uv.x * 4.0; let i = u32(floor(k)); let f = fract(k);
    if (f > .06 && f < .94 && uv.y > .5 && uv.y < .7) {
      var col = vec3f(1, .55, .12);
      if (i >= 2u) { col = vec3f(.2, .55, 1); }
      var m = 1.0; if (i == 1u || i == 3u) { m = u.two; }
      c = col * m;
    }
  } else if (uv.y > .78 && uv.y < .96) {
    // a ramp from half to four times paper white, in light
    c = vec3f(enc(mix(.5, 4.0, clamp((uv.x - .03) / .94, 0.0, 1.0))));
  }
  return vec4f(c, 1);
}
@group(0) @binding(1) var<uniform> dims: vec2u;
fn textureDims() -> vec2u { return dims; }
`;

let open = false;
/** The QA panel's "HDR check" button. */
export async function openHdrCheck() {
  if (open) return; open = true;
  const el = document.createElement('dialog'); el.className = 'qa-panel hdr-check';
  el.innerHTML = `<div class="qa-head"><b>HDR CHECK</b><span></span><button class="qa-x" aria-label="Close">✕</button></div>
    <p class="qa-help">Turn the screen's brightness to about half, out of bright sun. The first tile is the panel's own white; each one after it asks for more light. On an HDR screen they step up in brightness; where HDR doesn't reach the screen they all look the same white.</p>
    <div class="hdr-pic" style="position:relative;margin:0 16px"><canvas style="width:100%;aspect-ratio:4/3;display:block;border-radius:8px;background:#000"></canvas>
      <div style="display:flex;font-size:12px;opacity:.8;margin-top:4px">${LIGHT.map(l => `<span style="flex:1;text-align:center">${l}x</span>`).join('')}</div>
      <div style="font-size:12px;opacity:.7;margin-top:2px">Orange and blue: 1x then 2x, the same colour only brighter. Below: half to 4x.</div></div>
    <pre class="hdr-facts" style="margin:8px 16px;font-size:12px;white-space:pre-wrap;opacity:.85"></pre>
    <p class="qa-help">Which is the last tile that still looks brighter than the one before it?</p>
    <div class="qa-actions hdr-seen">${['None', ...LIGHT.slice(1).map(l => l + 'x')].map(t => `<button class="qa-lab">${t}</button>`).join('')}</div>
    <div class="qa-actions"><button class="qa-copy">Copy report</button></div>`;
  document.body.appendChild(el);
  const cv = el.querySelector('canvas'), facts = el.querySelector('.hdr-facts');
  let seen = '', maxRatio = 0, gpu = null, raf = 0, why = '';
  holdHdr(4);
  const stop = () => { cancelAnimationFrame(raf); holdHdr(0); askHdr(); try { gpu?.dev.destroy(); } catch (_) { /* gone */ } open = false; };
  el.querySelector('.qa-x').onclick = () => el.close();
  el.addEventListener('close', () => { stop(); el.remove(); });

  try { gpu = await start(cv); } catch (e) { why = String(e?.message || e); }
  const text = () => {
    const f = hdrFacts(), i = perf.info(), mode = gpu ? gpu.mode : '';
    if (scr.ratio > maxRatio) maxRatio = scr.ratio;
    return [
      `HDR CHECK · build ${BUILD} · ${i.model || ''} · ${i.os || i.platform || ''}`,
      `Screen says HDR (dynamic-range: high): ${f.screen ? 'yes' : 'no'}${scr.hdr ? ` · Android: the screen can show HDR${f.phone ? ' (taken as HDR)' : ''}` : ''}`,
      `This canvas: ${gpu ? `rgba16float, tone mapping ${mode || 'not said'}` : 'no WebGPU' + (why ? ` (${why})` : '')}`,
      `Window asked for HDR: ${scr.hdrOn ? 'yes' : 'no'} · screen headroom now: ${scr.ratio ? scr.ratio.toFixed(2) + 'x' : 'not said'}${maxRatio > 1 ? ` (most seen ${maxRatio.toFixed(2)}x)` : ''}`,
      ...heldLines(),
      `Next Gen views: HDR ${f.on ? 'on' : 'off'}${f.why ? ` (${f.why})` : ''}`,
      `Seen: ${seen || 'not answered yet'}`,
    ].join('\n');
  };
  for (const b of el.querySelectorAll('.hdr-seen button')) b.onclick = () => {
    seen = b.textContent === 'None' ? 'all tiles the same white (no HDR reaches the screen)' : `tiles step up to ${b.textContent}`;
    for (const o of el.querySelectorAll('.hdr-seen button')) { o.style.background = o === b ? '#f5c542' : ''; o.style.color = o === b ? '#111' : ''; }
    facts.textContent = text();
  };
  el.querySelector('.qa-copy').onclick = async e => {
    const t = text();
    try { await navigator.clipboard.writeText(t); e.target.textContent = 'Copied ✓'; } catch { e.target.textContent = 'Select the text above, then copy'; }
  };
  el.showModal();
  let last = 0, reads = 0;
  const frame = now => {
    raf = requestAnimationFrame(frame);
    askHdr(now);
    if (gpu) gpu.draw();
    if (now - last > 500) { last = now; facts.textContent = text(); if (++reads % 2 === 0) readScreen(); }
  };
  raf = requestAnimationFrame(frame);
}

// Android: what can hold the headroom down, as the phone says it (an app older than this says nothing)
const THERMAL = ['none', 'light', 'moderate', 'severe', 'critical', 'emergency', 'shutdown'];
function heldLines() {
  const h = scr.held;
  if (!h) return [];
  const pct = h.brightness >= 0 ? Math.round(h.brightness * 100) + '%' : 'not said';
  return [
    `Window really: colour mode ${h.colorMode}${h.desired >= 0 ? ` · asks for ${h.desired.toFixed(2)}x` : ''} · asked ${scr.asks} times${h.highest > 0 ? ` · screen's most: ${h.highest.toFixed(2)}x` : ''}`,
    `Brightness ${pct}${h.auto ? ' (adaptive)' : ''} · battery saver ${h.powerSave ? 'ON' : 'off'} · heat: ${THERMAL[h.thermal] || 'not said'}`,
  ];
}

// Its own WebGPU device and canvas, set up as gpu.js sets up the Next Gen view's on an HDR screen
async function start(cv) {
  if (!navigator.gpu) throw new Error('this browser has no WebGPU');
  const ad = await navigator.gpu.requestAdapter(); if (!ad) throw new Error('no graphics adapter');
  const dev = await ad.requestDevice(), ctx = cv.getContext('webgpu');
  const size = () => { const w = Math.max(1, Math.round(cv.clientWidth * devicePixelRatio)), h = Math.max(1, Math.round(cv.clientHeight * devicePixelRatio)); if (cv.width !== w) cv.width = w; if (cv.height !== h) cv.height = h; };
  size();
  ctx.configure({ device: dev, format: 'rgba16float', alphaMode: 'opaque', toneMapping: { mode: 'extended' } });
  let mode = ''; try { const c = ctx.getConfiguration?.(); mode = c ? c.toneMapping?.mode || 'standard (the browser has no HDR canvas)' : ''; } catch (_) { mode = ''; }
  const mod = dev.createShaderModule({ code: WGSL });
  const pipe = dev.createRenderPipeline({ layout: 'auto', vertex: { module: mod, entryPoint: 'vs' }, fragment: { module: mod, entryPoint: 'fs', targets: [{ format: 'rgba16float' }] }, primitive: { topology: 'triangle-list' } });
  const ub = dev.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const db = dev.createBuffer({ size: 8, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  dev.queue.writeBuffer(ub, 0, new Float32Array([enc(LIGHT[1]), enc(LIGHT[2]), enc(LIGHT[3]), enc(LIGHT[4]), enc(LIGHT[4]), enc(2), 0, 0]));
  const bg = dev.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: ub } }, { binding: 1, resource: { buffer: db } }] });
  return {
    dev, mode,
    draw() {
      size();
      dev.queue.writeBuffer(db, 0, new Uint32Array([cv.width, cv.height]));
      const enc2 = dev.createCommandEncoder();
      const p = enc2.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
      p.setPipeline(pipe); p.setBindGroup(0, bg); p.draw(3); p.end();
      dev.queue.submit([enc2.finish()]);
    },
  };
}
