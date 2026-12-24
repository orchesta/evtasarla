// Dependency free image checks: type, dimensions, metadata removal (EXIF/GPS/XMP/comments/trailing data).
export interface Img {
  type: 'image/jpeg' | 'image/webp';
  w: number;
  h: number;
  bytes: Uint8Array;
}

export function cleanImage(b: Uint8Array): Img | null {
  try {
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpeg(b);
    if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return webp(b);
  } catch {
    /* truncated or malformed */
  }
  return null;
}
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function jpeg(b: Uint8Array): Img | null {
  const keep: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2,
    w = 0,
    h = 0,
    scan = false,
    sof = false;
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) {
      i++;
      continue;
    }
    if (m === 0xd9) {
      // end of image: anything after it is dropped
      if (!w || !h || !scan) return null;
      keep.push(b.subarray(i, i + 2));
      return { type: 'image/jpeg', w, h, bytes: join(keep) };
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    let end = i + 2 + len;
    if (len < 2 || end > b.length) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (sof || len < 8) return null;
      sof = true;
      h = (b[i + 5] << 8) | b[i + 6];
      w = (b[i + 7] << 8) | b[i + 8];
    }
    if (m === 0xda) {
      // start of scan: copy entropy coded data too
      scan = true;
      while (
        end + 1 < b.length &&
        !(b[end] === 0xff && b[end + 1] !== 0x00 && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7))
      )
        end++;
      if (end + 1 >= b.length) return null;
    }
    // Application and comment segments are dropped, except the two small fixed size ones decoders rely on.
    const app = m >= 0xe0 && m <= 0xef;
    const needed =
      (m === 0xe0 && len === 16 && ascii(b, i + 4, 5) === 'JFIF\0') ||
      (m === 0xee && len === 14 && ascii(b, i + 4, 5) === 'Adobe');
    if (m !== 0xfe && (!app || needed)) keep.push(b.subarray(i, end));
    i = end;
  }
  return null;
}

function webp(b: Uint8Array): Img | null {
  const le = (o: number, n: number) => {
    let v = 0;
    for (let k = n - 1; k >= 0; k--) v = v * 256 + b[o + k];
    return v;
  };
  const total = le(4, 4) + 8;
  if (total > b.length) return null;
  const keep: Uint8Array[] = [];
  let i = 12,
    w = 0,
    h = 0,
    pixels = false;
  while (i + 8 <= total) {
    const id = ascii(b, i, 4),
      len = le(i + 4, 4),
      next = i + 8 + len + (len & 1);
    if (i + 8 + len > total) return null;
    if (id === 'ANIM' || id === 'ANMF') return null;
    if (id === 'VP8X') {
      // Only valid as the first chunk. Decoders ignore a later one, so its size would hide the real size of the picture.
      if (i !== 12 || len < 10 || b[i + 8] & 0x02) return null; // 0x02 = animation
      w = le(i + 12, 3) + 1;
      h = le(i + 15, 3) + 1;
    } else if (id === 'VP8 ') {
      if (len < 10 || b[i + 11] !== 0x9d || b[i + 12] !== 0x01 || b[i + 13] !== 0x2a) return null;
      const fw = le(i + 14, 2) & 0x3fff,
        fh = le(i + 16, 2) & 0x3fff;
      if (w && (w !== fw || h !== fh)) return null;
      w = fw;
      h = fh;
      pixels = true;
    } else if (id === 'VP8L') {
      if (len < 5 || b[i + 8] !== 0x2f) return null;
      const bits = le(i + 9, 4);
      const fw = (bits % 16384) + 1,
        fh = (Math.floor(bits / 16384) % 16384) + 1;
      if (w && (w !== fw || h !== fh)) return null;
      w = fw;
      h = fh;
      pixels = true;
    }
    if (id === 'VP8 ' || id === 'VP8L' || id === 'ALPH' || id === 'VP8X') {
      const part = b.slice(i, Math.min(next, total));
      if (id === 'VP8X') part[8] &= 0x10; // keep only the alpha flag (no ICC / EXIF / XMP)
      keep.push(part.length & 1 ? join([part, new Uint8Array(1)]) : part);
    }
    i = next;
  }
  if (!pixels || !w || !h) return null;
  const body = join(keep),
    head = new Uint8Array(12);
  head.set(b.subarray(0, 12));
  new DataView(head.buffer).setUint32(4, body.length + 4, true);
  return { type: 'image/webp', w, h, bytes: join([head, body]) };
}
