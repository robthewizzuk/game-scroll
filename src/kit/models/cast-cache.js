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
    if (!Object.hasOwn(types, v.$array) || !Number.isSafeInteger(v.offset) || v.offset < 0 ||
        v.offset % 8 || !Number.isSafeInteger(v.length) || v.length < 0) throw new Error('Invalid sculpt array');
    return new types[v.$array](buffer, base + v.offset, v.length);
  });
  if (data.key !== key) throw new Error('Stale cast cache');
  if (data.piece?.strands && Object.hasOwn(data.piece.strands, '$ribbon')) {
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
  if (predictable(out)) {
    out.$ribbon = { bytes: index.BYTES_PER_ELEMENT, check: tangentDeltas(out, links, true) };
    // Nearby positions tend to have similar high bytes. Put each component's
    // bytes in separate runs before gzip without reducing precision.
    for (const name of ['P', 'T', 'U', 'at']) {
      const a = out[name], src = new Uint8Array(a.buffer), planes = new Uint8Array(src.length);
      const stride = 4 * widths[name];
      for (let k = 0; k < stride; k++) {
        for (let i = 0; i < n; i++) planes[k*n+i] = src[i*stride+k];
      }
      out[name] = new a.constructor(planes.buffer);
    }
  }
  return out;
}

function predictable(st) {
  return st.P instanceof Float32Array && st.T instanceof Float32Array && st.U instanceof Float32Array &&
    st.at instanceof Uint32Array && st.N instanceof Int16Array &&
    st.dim instanceof Uint8Array && st.pig instanceof Uint8Array && st.face instanceof Uint8Array;
}

// The sculptor takes the direction between adjacent points and tapers
// the root width along the strand. Rounded positions only approximate it.
// Keep the signed difference of the original and predicted IEEE 754 words.
// Reversing it restores every bit. Check the original words on both sides,
// so any arithmetic difference falls back to the on-device sculptor.
function tangentDeltas({ P, T, U }, links, encode) {
  const words = new Uint32Array(T.buffer, T.byteOffset, T.length);
  const prediction = new Float32Array(4), bits = new Uint32Array(prediction.buffer);
  const stride = encode ? 1 : 2;   // decoding has already expanded both corners
  let root = 0, check = 0x811c9dc5;
  for (let i = 0; i < links.length; i++) {
    const k = i * stride, j = 4 * k, prev = links[i-1];
    const a = (prev ? k-stride : k) * 3, b = (links[i] ? k+stride : k) * 3;
    const x = P[b] - P[a], y = P[b+1] - P[a+1], z = P[b+2] - P[a+2];
    const length = Math.sqrt(x*x+y*y+z*z) || 1;
    const f = U[k*2+1], taper = 1 - .7 * f * f, radius = T[j+3];
    prediction[0] = x / length; prediction[1] = y / length; prediction[2] = z / length;
    prediction[3] = prev ? root * taper : 0;
    for (let c = 0; c < 4; c++) {
      let v = words[j+c];
      if (encode) {
        const d = (v - bits[c]) | 0;
        words[j+c] = (d << 1) ^ (d >> 31);   // zigzag keeps small differences small
      } else {
        v = words[j+c] = bits[c] + ((v >>> 1) ^ -(v & 1));
        words[j+c+4] = c === 3 ? v ^ 0x80000000 : v;
      }
      check = Math.imul(check ^ v, 0x01000193);
    }
    if (!prev) root = (encode ? radius : T[j+3]) / taper;
  }
  return check >>> 0;
}

// Restore both corners directly, without an intermediate deinterleaved mesh.
function unfoldWords(a, width) {
  const src = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const data = new Uint32Array(a.length * 2), n = a.length / width, step = n * 4;
  const word = i => src[i] | src[i+n] << 8 | src[i+n*2] << 16 | src[i+n*3] << 24;
  for (let i = 0, j = 0; i < n; i++, j += width * 2) {
    data[j] = data[j+width] = word(i);
    if (width > 1) data[j+1] = data[j+width+1] = word(i+step);
    if (width > 2) data[j+2] = data[j+width+2] = word(i+step*2);
    if (width > 3) data[j+3] = word(i+step*3);   // tangentDeltas fills the opposite sign
  }
  return new a.constructor(data.buffer);
}

function expandRibbon(st) {
  const links = st.I, format = st.$ribbon, bytes = format?.bytes ?? format;
  const packed = typeof format === 'object';
  if ((bytes !== 2 && bytes !== 4) || !(links instanceof Uint8Array) || !links.length ||
      links[links.length-1] || (packed && (!predictable(st) || !Number.isSafeInteger(format.check)))) {
    throw new Error('Invalid ribbon header');
  }
  for (const [name, width] of Object.entries(widths)) {
    if (!ArrayBuffer.isView(st[name]) || st[name].length !== width * links.length) throw new Error('Invalid ribbon field');
  }
  let count = 0;
  for (let i = 0; i < links.length; i++) {
    if (links[i] > 1 || (bytes === 2 && links[i] && i * 2 + 3 > 65535)) throw new Error('Invalid ribbon links');
    count += links[i];
  }
  const index = st.I = new (bytes === 4 ? Uint32Array : Uint16Array)(count * 6);
  delete st.$ribbon;
  for (let i = 0, j = 0; i < links.length; i++) {
    if (!links[i]) continue;
    const v = i * 2;
    index[j++] = v; index[j++] = v+1; index[j++] = v+2;
    index[j++] = v+1; index[j++] = v+3; index[j++] = v+2;
  }
  for (const [name, width] of Object.entries(widths)) {
    const a = st[name];
    if (packed && a.BYTES_PER_ELEMENT === 4) { st[name] = unfoldWords(a, width); continue; }
    const b = st[name] = new a.constructor(a.length * 2);
    if (width === 1 && a instanceof Uint8Array) {
      const pairs = new Uint16Array(b.buffer);
      for (let i = 0; i < a.length; i++) pairs[i] = a[i] * 257;
    } else for (let i = 0, j = 0; i < a.length; j += width * 2) {
      for (let k = 0; k < width; k++) b[j+k] = b[j+width+k] = a[i++];
      if (width === 4) b[j+7] = -b[j+7];
    }
  }
  if (packed && tangentDeltas(st, links, false) !== format.check) throw new Error('Ribbon tangent mismatch');
}

// A real head can ship its camera-facing hair as a second lossless layer.
// Keep the beard flag for the skin beneath it, and the ordinary hair strips
// for WebGL. Body and layer keys are distinct from a complete sculpt's key.
export function splitHead(piece) {
  const { strands, ...body } = piece;
  if (!strands) throw new Error('Missing strand sculpt');
  body.strands = { layered: true, beard: strands.beard, count: strands.at.length };
  return { body, detail: { points: piece.n, strands } };
}
export function readLayer(key, buffer, points, count) {
  const data = unpackPiece(key + ':strands', buffer), sd = data.strands;
  if (data.points !== points || !count || sd?.at?.length !== count ||
      sd.P.length !== count * 3 || sd.N.length !== count * 3 || sd.U.length !== count * 2 ||
      sd.T.length !== count * 4 || !sd.I.length || sd.I.length % 6 ||
      sd.dim.length !== count || sd.pig.length !== count || sd.face.length !== count) throw new Error('Mismatched strand sculpt');
  return sd;
}
