// WebKit reads Blob.stream() through an internal blob URL. During a visibility
// change on navigation it can already be inaccessible. Feed UTF-8 bytes directly
// to the compressor instead, including when flushing a save on the way out.
export function compressedText(text, format) {
  const bytes = new Response(text).body;
  return new Response(bytes.pipeThrough(new CompressionStream(format)));
}

// Shader caches accept both the original string and a gzip blob.
export async function gzipText(text) {
  if (typeof CompressionStream !== 'function') return text;
  try { return await compressedText(text, 'gzip').blob(); }
  catch { return text; }
}
export async function readGzipText(data) {
  if (typeof data === 'string') return data;
  return new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
