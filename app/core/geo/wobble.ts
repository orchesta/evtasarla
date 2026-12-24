// Seeded hand-made irregularity. A displacement field that depends on (x, z) only and is bilinear between
// lattice nodes. Consequences (the no-crack proof):
//  - a vertical line moves rigidly, so faces with different row heights never separate at a corner;
//  - along an axis-aligned line between two nodes the displacement is affine, so a straight edge stays
//    straight and extra vertices on it (T-junctions) are harmless;
//  - only diagonal roof edges need identical vertices on both sides (the roof pieces guarantee that).
export const WOBBLE_STEP = 2; // m, node spacing; every wall face and roof piece is split at multiples of it

function hash(seed: number, i: number, j: number, k: number): number {
  let h = (seed ^ Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(k + 1, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (((h ^ (h >>> 16)) >>> 0) / 4294967295) * 2 - 1;
}

export function makeWobble(seed: number, amp: number, step = WOBBLE_STEP) {
  // node values of the last visited cell: consecutive vertices almost always share it
  const c = new Float64Array(12);
  let ci = NaN,
    cj = NaN;
  const out: [number, number, number] = [0, 0, 0];
  return (x: number, z: number): [number, number, number] => {
    const gx = x / step,
      gz = z / step,
      i = Math.floor(gx),
      j = Math.floor(gz),
      u = gx - i,
      v = gz - j;
    if (i !== ci || j !== cj) {
      ci = i;
      cj = j;
      for (let k = 0; k < 3; k++) {
        c[4 * k] = hash(seed, i, j, k);
        c[4 * k + 1] = hash(seed, i + 1, j, k);
        c[4 * k + 2] = hash(seed, i, j + 1, k);
        c[4 * k + 3] = hash(seed, i + 1, j + 1, k);
      }
    }
    const w0 = (1 - u) * (1 - v),
      w1 = u * (1 - v),
      w2 = (1 - u) * v,
      w3 = u * v;
    out[0] = (c[0] * w0 + c[1] * w1 + c[2] * w2 + c[3] * w3) * amp;
    out[1] = (c[4] * w0 + c[5] * w1 + c[6] * w2 + c[7] * w3) * amp * 0.5;
    out[2] = (c[8] * w0 + c[9] * w1 + c[10] * w2 + c[11] * w3) * amp;
    return out; // reused object: copy if you keep it
  };
}
/** In place, on a finished position buffer (xyz). */
export function applyWobble(pos: Float32Array, w: ReturnType<typeof makeWobble>): void {
  for (let i = 0; i < pos.length; i += 3) {
    const d = w(pos[i], pos[i + 2]);
    pos[i] += d[0];
    pos[i + 1] += d[1];
    pos[i + 2] += d[2];
  }
}
