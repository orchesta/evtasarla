// The gates of the yard: where one can stand, adding, moving and removing them.
// Number 0 is yard.gate, where the path to the house starts; number n is yard.more[n - 1].

import kitFile from '../data/kit.json' with { type: 'json' };
import type { Gate, GateKind, House, Side, Yard } from './model.ts';
import { isOpen, LIMITS, UNIT } from './model.ts';
import { GATE_PART } from './spec.ts';

const SIZES = (kitFile as unknown as { parts: Record<string, { size: number[] }> }).parts;
const alongX = (side: Side) => side === 0 || side === 2;
export const sideLength = (y: Yard, side: Side) => (alongX(side) ? y.w : y.d);
/** half the width of a gate in half metres, rounded up */
export const gateHalf = (kind: GateKind) =>
  kind === 'none' ? 1 : Math.ceil(SIZES[GATE_PART[kind]].size[0] / UNIT / 2);
export const gatesOf = (h: House): Gate[] => [h.yard.gate, ...(h.yard.more ?? [])];

/** the free place nearest to `want` on one side of the plot: clear of the corners, other gates and house walls on the edge */
export function gateNear(h: House, kind: GateKind, side: Side, want: number, ignore = -1): number | null {
  const Y = h.yard,
    half = gateHalf(kind),
    len = sideLength(Y, side),
    X = alongX(side),
    taken: [number, number][] = [];
  gatesOf(h).forEach((g, i) => {
    if (i !== ignore && g.kind !== 'none' && g.side === side)
      taken.push([g.pos - gateHalf(g.kind), g.pos + gateHalf(g.kind)]);
  });
  for (const r of h.floors[0].rooms) {
    const edge = [r.z === Y.z, r.x + r.w === Y.x + Y.w, r.z + r.d === Y.z + Y.d, r.x === Y.x][side];
    if (edge && !isOpen(r)) taken.push(X ? [r.x - Y.x, r.x + r.w - Y.x] : [r.z - Y.z, r.z + r.d - Y.z]);
  }
  let best: number | null = null;
  for (let p = half; p <= len - half; p++) {
    if (taken.some(([a, b]) => p - half < b && p + half > a)) continue;
    if (best === null || Math.abs(p - want) < Math.abs(best - want)) best = p;
  }
  return best;
}
/** the place on the edge of the plot nearest to a point, metres; d = how far the point is from that edge */
export function gateAt(
  h: House,
  kind: GateKind,
  x: number,
  z: number,
  ignore = -1,
): { gate: Gate | null; side: Side; d: number } {
  const Y = h.yard,
    u = x / UNIT - Y.x,
    v = z / UNIT - Y.z;
  const off = [Math.abs(v), Math.abs(u - Y.w), Math.abs(v - Y.d), Math.abs(u)].map(
    (d, i) => d + (i % 2 ? Math.max(0, -v, v - Y.d) : Math.max(0, -u, u - Y.w)),
  );
  const side = off.indexOf(Math.min(...off)) as Side,
    pos = gateNear(h, kind, side, Math.round(alongX(side) ? u : v), ignore);
  return { gate: pos === null ? null : { side, pos, kind }, side, d: off[side] * UNIT };
}
/** one more gate without saying where: opposite the ones that are there first */
export function autoGate(h: House, kind: GateKind): Gate | null {
  const has = (side: Side) => gatesOf(h).filter(g => g.kind !== 'none' && g.side === side).length;
  for (const side of ([2, 1, 3, 0] as Side[]).sort((a, b) => has(a) - has(b))) {
    const pos = gateNear(h, kind, side, Math.round(sideLength(h.yard, side) / 2));
    if (pos !== null) return { side, pos, kind };
  }
  return null;
}

const withGates = (h: House, all: Gate[]): House => {
  const [gate, ...more] = all,
    yard: Yard = { ...h.yard, gate };
  if (more.length) yard.more = more;
  else delete yard.more;
  return { ...h, yard };
};
export function addGate(h: House, g: Gate): House | null {
  const all = gatesOf(h);
  if (all[0].kind === 'none') return withGates(h, [g, ...all.slice(1)]);
  return all.length > LIMITS.gates ? null : withGates(h, [...all, g]);
}
export const setGateAt = (h: House, index: number, g: Gate): House =>
  withGates(
    h,
    gatesOf(h).map((q, i) => (i === index ? g : q)),
  );
export function removeGate(h: House, index: number): House {
  const rest = gatesOf(h).filter((_, i) => i !== index);
  return withGates(h, rest.length ? rest : [{ ...h.yard.gate, kind: 'none' }]);
}
/** where the gates of a side go when that side changes its length; edits the yard */
export function gatesFollow(y: Yard, side: (s: Side) => boolean, to: (pos: number) => number): void {
  for (const g of [y.gate, ...(y.more ?? [])])
    if (side(g.side)) g.pos = Math.min(Math.max(Math.round(to(g.pos)), 0), sideLength(y, g.side) - 6);
}
/** further gates that no longer fit slide along or go */
export function fixGates(h: House): House {
  if (!h.yard.more) return h;
  let c = h,
    changed = false;
  for (let i = 1; i < gatesOf(c).length; i++) {
    const g = gatesOf(c)[i],
      pos = g.kind === 'none' ? null : gateNear(c, g.kind, g.side, g.pos, i);
    if (pos === g.pos) continue;
    changed = true;
    if (pos === null) {
      c = removeGate(c, i);
      i--;
    } else c = setGateAt(c, i, { ...g, pos });
  }
  return changed ? c : h;
}
