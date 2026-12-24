// EVK3: one kit part in one small file, so a house downloads only the parts it uses. No glTF loader, no wasm decoder.
// 'EVK3' + deflate-raw( u32 header bytes | header JSON, padded to 4 | blocks ), all numbers little endian. Blocks are laid out so that deflate works well:
//   pos  3 x i16, 1/4096 m from the lower corner of the part, delta coded, low bytes then high bytes per axis
//   nor  2 x i8 octahedral | uv 2 x i16 (1/512 m), delta coded | col 4 x u8 (g, r-g, b-g in steps of 3, a), delta coded | dat 4 x u8, delta coded
//   idx  u16, distance below the highest index so far
// The file is compressed by itself (hosts do not compress unknown types) and unpacked with the browser's DecompressionStream.
// Kept free of three.js so that tools and tests can read kits under Node.

export const POS_SCALE = 4096,
  UV_SCALE = 512,
  COL_STEP = 3;
const MAGIC = 0x334b5645; // 'EVK3'

/** one part in the shared vertex format (see SurfaceBuffers in core/contracts.ts) */
export interface PartGeometry {
  id: string;
  position: Float32Array;
  normal: Int8Array /* x4 */;
  aUv: Float32Array;
  color: Uint8Array;
  aData: Uint8Array;
  index: Uint16Array;
  min: [number, number, number];
  max: [number, number, number];
}
export interface PartSource {
  id: string;
  position: ArrayLike<number>;
  normal: ArrayLike<number>;
  uv: ArrayLike<number>;
  color: ArrayLike<number>;
  data: ArrayLike<number>;
  index: ArrayLike<number>;
}
interface Header {
  id: string;
  v: number;
  i: number;
  min: number[];
}
const zig = (v: number) => ((v << 1) ^ (v >> 31)) & 0xffff;
const zag = (v: number) => (v >>> 1) ^ -(v & 1);

/** everything after the magic, before compression */
export function encodePart(p: PartSource): Uint8Array {
  const v = p.position.length / 3,
    n = p.index.length;
  if (v > 65535) throw new Error(`kit part ${p.id}: more than 65535 vertices`);
  const min = [Infinity, Infinity, Infinity];
  for (let i = 0; i < v * 3; i++) min[i % 3] = Math.min(min[i % 3], p.position[i]);
  const head = new TextEncoder().encode(
    JSON.stringify({ id: p.id, v, i: n, min: min.map(m => +m.toFixed(5)) } satisfies Header),
  );
  const hl = (head.length + 3) & ~3,
    out = new Uint8Array(4 + hl + v * 6 + v * 2 + v * 4 + v * 4 + v * 4 + n * 2);
  new DataView(out.buffer).setUint32(0, hl, true);
  out.fill(32, 4, 4 + hl);
  out.set(head, 4);
  let o = 4 + hl;
  const wide = (get: (i: number) => number) => {
    for (let i = 0, prev = 0; i < v; i++) {
      const x = get(i),
        z = zig(((x - prev) << 16) >> 16);
      out[o + i] = z & 255;
      out[o + v + i] = z >> 8;
      prev = x;
    }
    o += v * 2;
  };
  const narrow = (get: (i: number) => number, delta: boolean) => {
    for (let i = 0, prev = 0; i < v; i++) {
      const x = get(i) & 255;
      out[o++] = delta ? x - prev : x;
      prev = x;
    }
  };
  for (let c = 0; c < 3; c++) wide(i => Math.round((p.position[i * 3 + c] - min[c]) * POS_SCALE));
  const oct = new Int8Array(v * 2);
  for (let i = 0; i < v; i++) {
    let x = p.normal[i * 3],
      y = p.normal[i * 3 + 1];
    const z = p.normal[i * 3 + 2],
      s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
    x /= s;
    y /= s;
    if (z < 0) {
      const a = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1),
        b = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1);
      x = a;
      y = b;
    }
    oct[i * 2] = Math.round(x * 127);
    oct[i * 2 + 1] = Math.round(y * 127);
  }
  for (let c = 0; c < 2; c++) narrow(i => oct[i * 2 + c], false);
  for (let c = 0; c < 2; c++) wide(i => Math.max(-32768, Math.min(32767, Math.round(p.uv[i * 2 + c] * UV_SCALE))));
  const q = (i: number, c: number) => Math.round(p.color[i * 4 + c] / COL_STEP);
  narrow(i => q(i, 1), true);
  narrow(i => q(i, 0) - q(i, 1), true);
  narrow(i => q(i, 2) - q(i, 1), true);
  narrow(i => p.color[i * 4 + 3], true);
  for (let c = 0; c < 4; c++) narrow(i => p.data[i * 4 + c], true);
  for (let i = 0, high = 0; i < n; i++) {
    const d = high - p.index[i];
    if (d < 0) throw new Error(`kit part ${p.id}: vertices are not in order of first use`);
    if (d === 0) high++;
    out[o + i] = d & 255;
    out[o + n + i] = d >> 8;
  }
  return out;
}

export function decodePart(data: Uint8Array): PartGeometry {
  const hl = new DataView(data.buffer, data.byteOffset).getUint32(0, true),
    h = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + hl))) as Header,
    { v, i: n } = h;
  let o = 4 + hl;
  const position = new Float32Array(v * 3),
    normal = new Int8Array(v * 4),
    aUv = new Float32Array(v * 2),
    color = new Uint8Array(v * 4),
    aData = new Uint8Array(v * 4),
    index = new Uint16Array(n);
  const max = [...h.min];
  const wide = (put: (i: number, x: number) => void) => {
    for (let i = 0, x = 0; i < v; i++) {
      x = ((x + zag(data[o + i] | (data[o + v + i] << 8))) << 16) >> 16;
      put(i, x);
    }
    o += v * 2;
  };
  const narrow = (a: Uint8Array, stride: number, c: number, delta: boolean) => {
    for (let i = 0, x = 0; i < v; i++) {
      x = delta ? (x + data[o + i]) & 255 : data[o + i];
      a[i * stride + c] = x;
    }
    o += v;
  };
  for (let c = 0; c < 3; c++)
    wide((i, x) => {
      const y = h.min[c] + (x & 0xffff) / POS_SCALE;
      position[i * 3 + c] = y;
      if (y > max[c]) max[c] = y;
    });
  const oct = new Uint8Array(v * 2);
  for (let c = 0; c < 2; c++) narrow(oct, 2, c, false);
  for (let i = 0; i < v; i++) {
    let x = ((oct[i * 2] << 24) >> 24) / 127,
      y = ((oct[i * 2 + 1] << 24) >> 24) / 127;
    const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) {
      const a = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1),
        b = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1);
      x = a;
      y = b;
    }
    const s = 127 / Math.hypot(x, y, z);
    normal[i * 4] = Math.round(x * s);
    normal[i * 4 + 1] = Math.round(y * s);
    normal[i * 4 + 2] = Math.round(z * s);
  }
  for (let c = 0; c < 2; c++)
    wide((i, x) => {
      aUv[i * 2 + c] = x / UV_SCALE;
    });
  narrow(color, 4, 1, true);
  narrow(color, 4, 0, true);
  narrow(color, 4, 2, true);
  narrow(color, 4, 3, true);
  for (let i = 0; i < v * 4; i += 4) {
    const g = color[i + 1];
    color[i] = Math.min(255, ((color[i] + g) & 255) * COL_STEP);
    color[i + 2] = Math.min(255, ((color[i + 2] + g) & 255) * COL_STEP);
    color[i + 1] = Math.min(255, g * COL_STEP);
  }
  for (let c = 0; c < 4; c++) narrow(aData, 4, c, true);
  for (let i = 0, high = 0; i < n; i++) {
    const d = data[o + i] | (data[o + n + i] << 8);
    index[i] = high - d;
    if (d === 0) high++;
  }
  return {
    id: h.id,
    position,
    normal,
    aUv,
    color,
    aData,
    index,
    min: h.min as [number, number, number],
    max: max as [number, number, number],
  };
}

export const EVK_MAGIC = new Uint8Array(new Uint32Array([MAGIC]).buffer);
/** browser side: file bytes -> part */
export async function readPart(file: ArrayBuffer): Promise<PartGeometry> {
  if (file.byteLength < 8 || new DataView(file).getUint32(0, true) !== MAGIC) throw new Error('not an EVK3 part');
  const raw = new Blob([new Uint8Array(file, 4)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return decodePart(new Uint8Array(await new Response(raw).arrayBuffer()));
}
