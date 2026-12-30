// What moves by itself in the garden, and how. The parts are plain meshes without bones: this table says which region of a
// part turns about which point. The angles are small and fall off softly, so necks and tails bend instead of breaking.
import { FLAG, LAYER } from '../core/model.ts';
import type { PartGeometry } from './kitfile.ts';

/** in the order of the branches in SWING (material.ts) */
const WAYS = ['wag', 'look', 'peck', 'sway', 'cloth', 'step'] as const;
type Way = (typeof WAYS)[number];
type V3 = readonly [number, number, number];
interface Joint {
  /** the point that stays where it is, in the part's own metres (heads are at +z) */
  at: V3;
  axis: V3;
  degrees: number;
  way: Way;
  /** movements per second; a leg: 1, or 2 when it swings against the first */
  rate: number;
  /** 0 = stands still .. 1 = moves all the way */
  where(x: number, y: number, z: number, layer: number): number;
}

const X: V3 = [1, 0, 0],
  Y: V3 = [0, 1, 0],
  Z: V3 = [0, 0, 1];
/** 0 at a, 1 at b, also when b is the smaller one */
const ramp = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const tail = (at: V3, degrees: number, rate: number, where: Joint['where']): Joint => ({
  at,
  axis: Z,
  degrees,
  way: 'wag',
  rate,
  where,
});

/** a leg from the hip down; opposite legs swing against each other */
const leg = (x: 1 | -1, z: number, hip: number, degrees: number, front: 1 | -1 | 0 = 0): Joint => ({
  at: [x * 0.05, hip, z],
  axis: X,
  degrees,
  way: 'step',
  rate: (front || 1) * x > 0 ? 1 : 2,
  where: (px, y, pz) => (px * x > 0 && (!front || pz * front > 0) ? ramp(hip, hip * 0.72, y) : 0),
});
const four = (z0: number, z1: number, hip: number, degrees: number): Joint[] => [
  leg(1, z1, hip, degrees, 1),
  leg(-1, z1, hip, degrees, 1),
  leg(1, z0, hip, degrees, -1),
  leg(-1, z0, hip, degrees, -1),
];

export const JOINTS: Readonly<Record<string, readonly Joint[]>> = {
  anm_dog: [
    {
      at: [0, 0.6, 0.28],
      axis: Y,
      degrees: 30,
      way: 'look',
      rate: 0.42,
      where: (_, y, z) => ramp(0.58, 0.72, y * 0.64 + z * 0.77),
    },
    tail([0, 0.6, -0.36], 30, 2.6, (_, y, z) => ramp(0, 0.09, -z - 0.3 + (y - 0.66) * 1.2)),
    ...four(-0.26, 0.19, 0.36, 24),
  ],
  anm_cat: [
    { at: [0, 0.2, 0.03], axis: Y, degrees: 48, way: 'look', rate: 0.34, where: (_, y) => ramp(0.19, 0.24, y) },
  ],
  anm_hen: [
    {
      at: [0, 0.2, 0],
      axis: X,
      degrees: 72,
      way: 'peck',
      rate: 0.42,
      where: (_, y, z) => ramp(0.04, 0.18, (y - 0.2 + z) * 0.7),
    },
    leg(1, 0, 0.13, 32),
    leg(-1, 0, 0.13, 32),
  ],
  anm_rooster: [
    {
      at: [0, 0.26, 0],
      axis: X,
      degrees: 62,
      way: 'peck',
      rate: 0.3,
      where: (_, y, z) => ramp(0.07, 0.21, (y - 0.26 + z) * 0.7) * ramp(-0.05, 0.07, z),
    },
    leg(1, 0, 0.15, 30),
    leg(-1, 0, 0.15, 30),
  ],
  anm_donkey: [
    {
      at: [0, 0.95, 0.35],
      axis: X,
      degrees: 15,
      way: 'sway',
      rate: 0.2,
      where: (_, y, z) => ramp(0.95, 1.3, y * 0.75 + z * 0.66),
    },
    tail([0, 0.95, -0.55], 26, 1, (_, y, z) => ramp(-0.52, -0.57, z) * ramp(0.93, 0.68, y)),
  ],
  anm_cow: [
    {
      at: [0, 1.05, 0.5],
      axis: X,
      degrees: 13,
      way: 'sway',
      rate: 0.17,
      where: (_, y, z) => ramp(0.9, 1.25, y * 0.45 + z * 0.89),
    },
    tail([0, 1.2, -0.82], 24, 0.8, (_, y, z) => ramp(-0.84, -0.89, z) * ramp(1.15, 0.8, y)),
  ],
  anm_sheep: [
    {
      at: [0, 0.58, 0.28],
      axis: Y,
      degrees: 28,
      way: 'look',
      rate: 0.3,
      where: (_, y, z) => ramp(0.52, 0.62, y * 0.4 + z * 0.92),
    },
    ...four(-0.31, 0.21, 0.28, 20),
  ],
  anm_goat_kid: [
    {
      at: [0, 0.36, 0.1],
      axis: Y,
      degrees: 26,
      way: 'look',
      rate: 0.36,
      where: (_, y, z) => ramp(0.3, 0.39, y * 0.6 + z * 0.8),
    },
    tail([0, 0.345, -0.185], 26, 3, (_, y, z) => ramp(-0.185, -0.205, z) * ramp(0.34, 0.38, y)),
    ...four(-0.15, 0.09, 0.19, 26),
  ],
  // the stork stands turned by 68 degrees: along its bill is x * 0.93 + z * 0.37
  roof_stork_nest: [
    {
      at: [0.12, 0, 0.03],
      axis: Y,
      degrees: 46,
      way: 'look',
      rate: 0.28,
      where: (x, y, z) => (y < 0.92 ? 0 : Math.max(ramp(0.94, 1.04, y), ramp(0.2, 0.26, x * 0.93 + z * 0.37))),
    },
  ],
  crt_flag_tr: [{ at: [-0.42, 0, 0], axis: Y, degrees: 24, way: 'cloth', rate: 0.75, where: x => ramp(-0.42, 0.1, x) }],
  crt_laundry_line: [
    {
      at: [0, 1.78, 0],
      axis: X,
      degrees: 15,
      way: 'cloth',
      rate: 0.42,
      where: (_, y, _z, layer) => (layer === LAYER.cloth ? ramp(1.76, 1.4, y) : 0),
    },
  ],
  crt_swing: [
    // the seat and its ropes; the frame stands still
    {
      at: [0, 2.16, 0],
      axis: X,
      degrees: 13,
      way: 'sway',
      rate: 0.33,
      where: (x, y) => (Math.abs(x) < 0.45 && y < 2.13 ? 1 : 0),
    },
  ],
};

/** water moves too, in its waves */
function wet(p: PartGeometry): boolean {
  for (let i = 1; i < p.aData.length; i += 4) if (p.aData[i] & FLAG.water) return true;
  return false;
}

/** the joint of every vertex: aPivot = point and largest angle, aSwing = axis (its length is the rate) and way */
export function jointsOf(p: PartGeometry): { pivot: Float32Array; swing: Float32Array } | null {
  const list = JOINTS[p.id] ?? (wet(p) ? [] : null);
  if (!list) return null;
  const n = p.position.length / 3,
    pivot = new Float32Array(n * 4),
    swing = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const [x, y, z] = p.position.subarray(i * 3, i * 3 + 3);
    let best = 0;
    for (const j of list) {
      const w = j.where(x, y, z, p.aData[i * 4]);
      if (w <= best) continue;
      best = w;
      pivot.set([...j.at, (w * j.degrees * Math.PI) / 180], i * 4);
      swing.set([...j.axis.map(v => v * j.rate), WAYS.indexOf(j.way)], i * 4);
    }
  }
  return { pivot, swing };
}
