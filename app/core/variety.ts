// What people notice about a house at first sight, and how far two houses are apart in it.

import type { House } from './model.ts';
import { isOpen } from './model.ts';
import { paletteOf } from './spec.ts';

export interface Traits {
  plan: string;
  storeys: number;
  plot: string;
  roof: string;
  cover: string;
  lower: string;
  upper: string;
  colour: string;
  bays: string;
  jetty: string;
  /** share of the upper storey that is open, 0..1 */
  open: number;
  /** width of the house by its depth */
  form: number;
}

export function traits(h: House): Traits {
  const top = h.floors[h.floors.length - 1],
    rooms = h.floors.flatMap(f => f.rooms),
    area = (list: typeof rooms) => list.reduce((s, r) => s + r.w * r.d, 0),
    span = (lo: number[], hi: number[]) => Math.max(1, Math.max(...hi) - Math.min(...lo));
  return {
    plan: h.gen?.plan ?? '',
    storeys: h.floors.length,
    plot: h.gen?.plot ?? 'duz',
    roof: h.roof.kind,
    cover: h.roof.cover,
    lower: h.floors[0].finish,
    upper: top.finish,
    colour: `${paletteOf(h).id}/${top.tint ?? ''}`,
    bays: [...new Set(rooms.flatMap(r => (r.bays ?? []).map(b => b.kind)))].sort().join(),
    jetty: h.look.jetty ?? '',
    open: area(top.rooms.filter(isOpen)) / Math.max(1, area(top.rooms)),
    form: rooms.length
      ? span(
          rooms.map(r => r.x),
          rooms.map(r => r.x + r.w),
        ) /
        span(
          rooms.map(r => r.z),
          rooms.map(r => r.z + r.d),
        )
      : 1,
  };
}

const WEIGHT: Partial<Record<keyof Traits, number>> = {
  plan: 3,
  storeys: 3,
  plot: 3,
  roof: 2,
  upper: 2,
  colour: 2,
  bays: 1.5,
  cover: 1,
  lower: 1,
  jetty: 0.5,
};
/** 0 = the same at first sight */
export function difference(a: Traits, b: Traits): number {
  let d = 2 * Math.abs(a.open - b.open) + 2 * Math.min(1, Math.abs(Math.log(a.form / b.form)));
  for (const [k, w] of Object.entries(WEIGHT) as [keyof Traits, number][]) if (a[k] !== b[k]) d += w;
  return d;
}
