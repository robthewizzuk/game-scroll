import assert from 'node:assert/strict';
const { keepAttachmentFormats } = await import('../../src/kit/gpu.js');

// A view switch disposes the old targets during an asynchronous pipeline build.
const live = new Map();
const backend = {
  get(texture) { return live.get(texture) || {}; },
  destroyTexture(texture) { live.delete(texture); },
  utils: { getTextureFormatGPU(texture) { return live.get(texture)?.format; } },
};
keepAttachmentFormats(backend);
for (const [texture, format] of [[{ isDepthTexture: true }, 'depth24plus'], [{ isRenderTargetTexture: true }, 'rgba16float']]) {
  live.set(texture, { format });
  backend.destroyTexture(texture);
  assert.equal(live.has(texture), false);
  assert.equal(backend.utils.getTextureFormatGPU(texture), format);
  live.set(texture, { format: 'replacement' });
  assert.equal(backend.utils.getTextureFormatGPU(texture), 'replacement');
}
assert.equal(backend.utils.getTextureFormatGPU({}), undefined);
