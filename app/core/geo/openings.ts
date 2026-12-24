// Wall pieces of a storey and the two rules that place things in them: a door position and a rhythm of windows.
// An opening lives on a wall line; `c` is a coordinate along it, so both faces of the wall cut the same hole.

import type { Rect, Room, Side } from '../model.ts';
import { UNIT } from '../model.ts';
import { sideOpen } from './overhang.ts';
import type { StoreyTopology } from './topology.ts';

/** what stops a wall piece: an outer corner, an inner one (another wall juts out), a partition, or nothing */
export type End = 'corner' | 'nook' | 'joint' | 'flow';
export interface Wall {
  storey: number;
  axis: 'x' | 'z';
  line: number /* units */;
  a: number;
  b: number /* m */;
  room: number;
  other: number;
  /** side of `room` */
  face: Side;
  endA: End;
  endB: End;
  /** part of a cumba */
  bay: boolean;
}

/**
 * Every wall that can carry openings, seen from `room`: walls of closed rooms (partitions once, from the lower id)
 * and the screen walls on the outside of open rooms whose side is not built as posts.
 */
export function wallPieces(t: StoreyTopology, storey: number): Wall[] {
  const out: Wall[] = [];
  const closed = (id: number) => id !== 0 && !t.isOpen(id);
  for (const s of t.segments) {
    const nc = closed(s.neg),
      pc = closed(s.pos);
    let fromNeg = nc && (!pc || s.neg < s.pos);
    if (!nc && !pc) {
      if (s.neg && s.pos) continue;
      fromNeg = !!s.neg;
    }
    const room = fromNeg ? s.neg : s.pos,
      other = fromNeg ? s.pos : s.neg;
    const face: Side = s.axis === 'x' ? (fromNeg ? 2 : 0) : fromNeg ? 1 : 3;
    const r = t.rooms.get(room)!;
    if (!nc && !pc && sideOpen(r, face)) continue;
    const inRow = fromNeg ? s.line - 1 : s.line,
      outRow = fromNeg ? s.line : s.line - 1;
    const cell = (u: number, row: number) => (s.axis === 'x' ? t.grid.get(u, row) : t.grid.get(row, u));
    const end = (u: number): End => {
      const beyondIn = cell(u, inRow);
      if (closed(cell(u, outRow)) && !closed(other)) return 'nook';
      if (!beyondIn || t.isOpen(beyondIn) !== t.isOpen(room)) return 'corner';
      return t.group(beyondIn) === t.group(room) || closed(other) ? (closed(other) ? 'joint' : 'flow') : 'joint';
    };
    const bay =
      (s.axis === 'x' ? inRow < r.z || inRow >= r.z + r.d : inRow < r.x || inRow >= r.x + r.w) ||
      (s.axis === 'x' ? s.to <= r.x || s.from >= r.x + r.w : s.to <= r.z || s.from >= r.z + r.d);
    out.push({
      storey,
      axis: s.axis,
      line: s.line,
      a: s.from * UNIT,
      b: s.to * UNIT,
      room,
      other,
      face,
      endA: end(s.from - 1),
      endB: end(s.to),
      bay,
    });
  }
  return out;
}

/**
 * Positions for up to `n` equal openings of width w in [lo, hi]: evenly spaced, so the piece reads as a rhythm.
 * `above` are centres of the storey over this one; a symmetric choice among them wins, so windows line up.
 */
export function rhythm(lo: number, hi: number, w: number, pier: number, n: number, above: number[]): number[] {
  const U = hi - lo;
  if (U < w - 1e-6 || n < 1) return [];
  n = Math.min(n, Math.max(1, Math.floor((U + pier) / (w + pier) + 1e-6)));
  // equal bays; when that would thin the piers below their minimum, keep the pier and close up towards the middle
  const step = n > 1 ? Math.min(Math.max(U / n, w + pier), (U - w) / (n - 1)) : 0;
  const own = Array.from({ length: n }, (_, i) => (lo + hi) / 2 + (i - (n - 1) / 2) * step);
  const axes = [...new Set(above.map(c => Math.round(c * 1000) / 1000))]
    .filter(c => c >= lo + w / 2 - 1e-6 && c <= hi - w / 2 + 1e-6)
    .sort((a, b) => a - b)
    .slice(0, 8);
  const mid = (lo + hi) / 2;
  let best: number[] | null = null,
    score = Infinity;
  for (let mask = 1; mask < 1 << axes.length; mask++) {
    const pick = axes.filter((_, i) => mask & (1 << i));
    if (pick.length > n || pick.some((c, i) => i && c - pick[i - 1] < w + Math.min(pier, 0.3) - 1e-6)) continue;
    const skew = Math.max(...pick.map((c, i) => Math.abs(c + pick[pick.length - 1 - i] - 2 * mid)));
    const s =
      (n - pick.length) * 10 +
      skew +
      Math.abs(pick.reduce((a, c, i) => a + Math.abs(c - own[Math.min(i, n - 1)]), 0)) / pick.length / 10;
    if (skew < 0.45 && s < score) {
      best = pick;
      score = s;
    }
  }
  return best && best.length === n ? best : own;
}

/** Positions to try for one door in [lo, hi] (centres), the preferred one first. */
export const doorSpots = (lo: number, hi: number, prefer: number): number[] =>
  [prefer, (lo + hi) / 2, lo, hi].map(c => Math.min(Math.max(c, lo), hi));

/**
 * Edit-time rule for a moved or resized room: custom openings and bays keep their world position.
 * Nothing is clamped or deleted; what no longer fits is hidden at build time and returns when it fits again.
 * `move` = true (dragging the whole room) keeps them attached to the room instead.
 */
export function resizeRoom(r: Room, next: Rect, move = false): Room {
  const dx = move ? 0 : next.x - r.x,
    dz = move ? 0 : next.z - r.z;
  const d = (side: Side) => (side === 0 || side === 2 ? dx : dz);
  return {
    ...r,
    ...next,
    bays: r.bays?.map(b => ({ ...b, pos: b.pos - d(b.side) })),
    faces: r.faces?.map((f, i) =>
      f?.items ? { ...f, items: f.items.map(it => ({ ...it, p: it.p - 2 * d(i as Side) })) } : f,
    ),
  };
}
