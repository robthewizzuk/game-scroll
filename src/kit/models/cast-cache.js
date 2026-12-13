// Lossless transport for the sculptor's nested plain records and numeric arrays.
// Each view starts at an eight-byte boundary so the decoder needn't copy it.
const types = { Float32Array, Float64Array, Uint8Array, Uint8ClampedArray, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array };
const align = n => Math.ceil(n / 8) * 8;
export function packPiece(key, piece) {
  if (piece?.strands) piece = { ...piece, strands: compactRibbon(piece.strands) };
  const chunks = [];
  let bytes = 0;
  const header = new TextEncoder().encode(JSON.stringify({ key, piece }, (_, v) => {
    if (!ArrayBuffer.isView(v)) return v;
    const type = v.constructor.name;
    if (!Object.hasOwn(types, type)) throw new Error('Unknown sculpt array ' + type);
    const offset = bytes;
    chunks.push(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    bytes += align(v.byteLength);
    return { $array: type, offset, length: v.length };
  }));
  const base = align(header.length + 4);
  const out = new Uint8Array(base + bytes);
  new DataView(out.buffer).setUint32(0, header.length, true);
  out.set(header, 4);
  let pos = base;
  for (const chunk of chunks) { out.set(chunk, pos); pos += align(chunk.length); }
  return out;
}
export function unpackPiece(key, buffer) {
  const n = new DataView(buffer).getUint32(0, true), base = align(n + 4);
  const header = new TextDecoder().decode(new Uint8Array(buffer, 4, n));
  const data = JSON.parse(header, (_, v) => {
    if (!v?.$array) return v;
    if (!Object.hasOwn(types, v.$array)) throw new Error('Unknown sculpt array');
    return new types[v.$array](buffer, base + v.offset, v.length);
  });
  if (data.key !== key) throw new Error('Stale cast cache');
  if (data.piece?.strands?.$ribbon) {
    expandRibbon(data.piece.strands);
    // Head attributes still point into the transport buffer. Move just those
    // views so the packed ribbon can be collected after expansion.
    releasePacked(data.piece, buffer);
  }
  return data.piece;
}

function releasePacked(record, buffer) {
  for (const key of Object.keys(record)) {
    const value = record[key];
    if (ArrayBuffer.isView(value)) {
      if (value.buffer === buffer) record[key] = value.slice();
    } else if (value && typeof value === 'object') releasePacked(value, buffer);
  }
}

// The sculptor emits a ribbon with two corners per sample. Store one corner
// and a bit of topology per sample. Keep the ordinary format if that layout
// ever changes. All comparisons happen at build time.
const widths = { P: 3, N: 3, T: 4, U: 2, at: 1, dim: 1, pig: 1, face: 1 };
function compactRibbon(st) {
  const n = st?.at?.length / 2, index = st?.I;
  if (!Number.isInteger(n) || !n || !(index instanceof Uint32Array || index instanceof Uint16Array)) return st;
  const links = new Uint8Array(n);
  for (let i = 0; i < index.length; i += 6) {
    const v = index[i];
    if (v % 2 || v >= 2 * n - 2 || (i && v <= index[i - 6]) ||
        index[i+1] !== v+1 || index[i+2] !== v+2 || index[i+3] !== v+1 ||
        index[i+4] !== v+3 || index[i+5] !== v+2) return st;
    links[v / 2] = 1;
  }
  const out = { ...st, I: links, $ribbon: index.BYTES_PER_ELEMENT };
  for (const [name, width] of Object.entries(widths)) {
    const a = st[name];
    if (!ArrayBuffer.isView(a) || a.length !== n * 2 * width) return st;
    const b = out[name] = new a.constructor(n * width);
    for (let i = 0, j = 0; i < a.length; i += width * 2) {
      for (let k = 0; k < width; k++) {
        const x = a[i + k];
        if (!Object.is(a[i + width + k], width === 4 && k === 3 ? -x : x)) return st;
        b[j++] = x;
      }
    }
  }
  return out;
}

function expandRibbon(st) {
  const links = st.I;
  let count = 0;
  for (let i = 0; i < links.length; i++) count += links[i];
  const index = st.I = new (st.$ribbon === 4 ? Uint32Array : Uint16Array)(count * 6);
  delete st.$ribbon;
  for (let i = 0, j = 0; i < links.length; i++) {
    if (!links[i]) continue;
    const v = i * 2;
    index[j++] = v; index[j++] = v+1; index[j++] = v+2;
    index[j++] = v+1; index[j++] = v+3; index[j++] = v+2;
  }
  for (const [name, width] of Object.entries(widths)) {
    const a = st[name], b = st[name] = new a.constructor(a.length * 2);
    for (let i = 0, j = 0; i < a.length; j += width * 2) {
      for (let k = 0; k < width; k++) b[j+k] = b[j+width+k] = a[i++];
      if (width === 4) b[j+7] = -b[j+7];
    }
  }
}
