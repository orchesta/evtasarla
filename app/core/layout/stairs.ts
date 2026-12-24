// First step: how people get upstairs. Inside where a stairwell or a floor above allows it, else outside to the gallery.

import { sideOpen } from '../geo/overhang.ts';
import type { Box, InteriorStair } from '../geo/stairs.ts';
import { interiorStair, placeStair } from '../geo/stairs.ts';
import { flush, openGround } from '../ground.ts';
import type { Rect, Room, RoomKind, Side } from '../model.ts';
import { PROP_UNIT, UNIT } from '../model.ts';
import { area, faceMode, outSign, type Plan } from './site.ts';

/** where a stair inside arrives: storey and room, and the room below it starts in */
export interface Arrival {
  storey: number;
  room: number;
  from: number;
}

/** which rooms a stair starts from first */
const RANK: Partial<Record<RoomKind, number>> = { merdiven: 0, sofa: 1, taslik: 2, tandir: 5, hela: 6 };

/** Largest rectangle (units) of the cells of `r` that satisfy `ok`, or null when it is too small for a stair (1 x 1.5 m). */
function largestRect(r: Rect, ok: (x: number, z: number) => boolean): Rect | null {
  const h = new Int32Array(r.w);
  let best: Rect | null = null,
    area = 0;
  for (let z = r.z; z < r.z + r.d; z++) {
    for (let i = 0; i < r.w; i++) h[i] = ok(r.x + i, z) ? h[i] + 1 : 0;
    for (let i = 0; i < r.w; i++)
      for (let j = i, d = h[i]; j < r.w && (d = Math.min(d, h[j])); j++) {
        const w = j - i + 1;
        if (w * d > area && w >= 2 && d >= 2 && Math.max(w, d) >= 3) {
          area = w * d;
          best = { x: r.x + i, z: z - d + 1, w, d };
        }
      }
  }
  return best;
}

export function planStairs(p: Plan) {
  const { spec, base, height, storeys, walls, yard, stairs, inner, holes, land, report } = p,
    n = storeys.length;
  /** per storey: open rooms from which one walks straight out onto raised ground */
  const gardens = storeys.map((t, i) => {
    const out = new Set<number>();
    if (i && !land.flat)
      for (const g of openGround(land, t, base[i]))
        for (const s of t.segments) {
          const id = s.neg || s.pos,
            side = s.axis === 'x' ? (s.neg ? 2 : 0) : s.neg ? 1 : 3;
          if (
            !(s.neg && s.pos) &&
            t.isOpen(id) &&
            side === g.side &&
            s.line === g.line &&
            s.from * UNIT < g.to &&
            s.to * UNIT > g.from &&
            sideOpen(t.rooms.get(id)!, side)
          )
            out.add(id);
        }
    return out;
  });
  /** does this storey lie on a hillside, so that people walk in from there? */
  const onHill = (i: number) =>
    !land.flat &&
    (gardens[i].size > 0 ||
      walls[i].some(w => {
        if (w.other || storeys[i].isOpen(w.room)) return false;
        const v = outSign(w.face) > 0 ? w.line : w.line - 1;
        let run = 0;
        for (let u = Math.round(w.a / UNIT); u < Math.round(w.b / UNIT); u++) {
          run = (w.axis === 'x' ? flush(land, u, v, base[i]) : flush(land, v, u, base[i])) ? run + 1 : 0;
          if (run > 3) return true;
        }
        return false;
      }));
  /** where a flight inside can go from storey i-1 to i: a floor below and a floor above the same cells */
  const wells = (i: number, lows: Iterable<Room>) => {
    const low = storeys[i - 1],
      up = storeys[i],
      out: { low: Room; up: Room; rect: Rect }[] = [];
    for (const room of lows) {
      // one stair per room is all it can hold
      if (inner.some(s => s.storey === i - 1 && s.room === room.id)) continue;
      const above = new Set<number>();
      for (let z = room.z; z < room.z + room.d; z++)
        for (let x = room.x; x < room.x + room.w; x++)
          if (low.grid.get(x, z) === room.id) above.add(up.group(up.grid.get(x, z)));
      above.delete(0);
      for (const id of above) {
        const rect = largestRect(room, (x, z) => low.grid.get(x, z) === room.id && up.group(up.grid.get(x, z)) === id);
        if (rect) out.push({ low: room, up: up.rooms.get(up.grid.get(rect.x, rect.z))!, rect });
      }
    }
    return out;
  };
  const hit = (a: Box, b: Box) => a.x0 < b.x1 - 0.05 && a.x1 > b.x0 + 0.05 && a.z0 < b.z1 - 0.05 && a.z1 > b.z0 + 0.05;
  /** A stair from storey i-1 to storey i inside the house. `to` restricts the arrival spaces. */
  const addInner = (i: number, to: Room[], want?: Room): Arrival | null => {
    let best: ReturnType<typeof wells>[number] | null = null,
      score = Infinity;
    const spaces = new Set(to.map(r => storeys[i].group(r.id)));
    for (const w of wells(i, storeys[i - 1].rooms.values())) {
      if (!spaces.has(storeys[i].group(w.up.id))) continue;
      const rank = RANK[w.low.k] ?? (storeys[i - 1].isOpen(w.low.id) ? 4 : 3);
      const sc =
        rank * 1e6 - (want && storeys[i].group(w.up.id) === storeys[i].group(want.id) ? 5e5 : 0) - w.rect.w * w.rect.d;
      if (sc < score) {
        best = w;
        score = sc;
      }
    }
    if (!best) return null;
    const { low, up, rect } = best;
    // a stairwell is used whole unless it is wide; elsewhere the flight hugs one wall
    const well = low.k === 'merdiven',
      asked = up.stair?.side;
    const free = (side: Side) =>
      !walls[i - 1]
        .concat(walls[i])
        .some(
          w =>
            w.other !== 0 &&
            ((w.face === side && w.room === low.id) || (w.face === (side + 2) % 4 && w.other === low.id)),
        );
    const long: Side[] = rect.w >= rect.d ? [0, 2, 3, 1] : [3, 1, 0, 2];
    const usual: Side[] = well ? [...long.filter(free), ...long] : [0, 2, 3, 1];
    const sides = asked !== undefined ? [asked, ...usual] : usual;
    const pos =
      up.stair?.pos === undefined
        ? undefined
        : up.stair.pos - (asked === 0 || asked === 2 ? rect.x - up.x : rect.z - up.z);
    const whole = well && Math.min(rect.w, rect.d) < 5;
    let s: InteriorStair | null = null;
    for (const side of sides) {
      const next = interiorStair(
        rect,
        height[i - 1],
        whole ? undefined : { side, pos: side === asked ? pos : undefined, width: spec.stair.width },
      );
      // the flight should not start on the hole of the stair below
      const clash = inner.some(q => q.storey === i - 2 && hit(q.hole, next.hole));
      if (!s || !clash) s = next;
      if (!clash) break;
    }
    inner.push({ ...s!, storey: i - 1, room: low.id });
    if (!whole) holes.push({ storey: i - 1, hole: s!.hole });
    return { storey: i, room: up.id, from: low.id };
  };

  /** A clean outside stair to room r (null when there is none, unless `anyway`). */
  const addOuter = (i: number, r: Room, anyway = false): boolean => {
    const t = storeys[i],
      closed = !t.isOpen(r.id);
    let room = r;
    let door: { blind: Side[] } | undefined;
    if (closed) {
      door = { blind: ([0, 1, 2, 3] as Side[]).filter(s => faceMode(r, s) === 'blind') };
      // a door the user drew decides where the landing goes
      const side = r.stair?.side;
      const item = side === undefined ? undefined : r.faces?.[side]?.items?.find(k => k.k === 'd');
      if (r.stair && item && r.stair.pos === undefined)
        room = { ...r, stair: { ...r.stair, pos: (item.p * PROP_UNIT) / UNIT - 1 } };
    }
    const s = placeStair(room, i, base[i], {
      width: spec.stair.width,
      yard,
      storeys: storeys.slice(0, i + 1),
      door,
      raised: land.flat ? undefined : (x, z) => land.cell(x, z) !== 0,
    });
    if (!s || (s.problems.length && !anyway)) return false;
    stairs.push(s);
    for (const code of s.problems) report({ code, storey: i, room: r.id });
    return true;
  };

  /** storey i needs a way up into `rooms`: inside if asked for or possible, outside to an open room if not */
  const addStair = (i: number, rooms: Room[], inside: boolean): Arrival | boolean => {
    const t = storeys[i];
    const open = rooms
      .filter(r => t.isOpen(r.id))
      .sort((a, b) => Number(a.k === 'teras') - Number(b.k === 'teras') || area(b) - area(a));
    const specd = rooms.filter(r => r.stair);
    if (!inside && i === 1) for (const r of open) if (addOuter(i, r)) return true;
    const a = addInner(i, rooms.filter(r => !t.isOpen(r.id)).concat(open), specd[0]);
    if (a) return a;
    const closed = rooms
      .filter(r => !t.isOpen(r.id))
      .sort((a, b) => (RANK[a.k] ?? 3) - (RANK[b.k] ?? 3) || area(b) - area(a));
    const list = [...specd, ...open, ...closed];
    for (const r of list) if (addOuter(i, r)) return true;
    return list.length > 0 && addOuter(i, list[0], true);
  };

  const arrivals: Arrival[] = [];
  for (let i = 1; i < n; i++) {
    const t = storeys[i],
      rooms = [...t.rooms.values()];
    let done = false;
    for (const low of storeys[i - 1].rooms.values())
      if (low.k === 'merdiven') {
        const up = wells(i, [low]).sort((a, b) => b.rect.w * b.rect.d - a.rect.w * a.rect.d)[0]?.up;
        const a = up && addInner(i, [up]);
        if (a) {
          arrivals.push(a);
          done = true;
        }
      }
    for (const r of rooms)
      if (r.stair) {
        if (r.stair.run !== 'in' && addOuter(i, r)) {
          done = true;
          continue;
        }
        if (r.stair.run === 'in' && done) continue;
        if (r.stair.run === 'in' || !done) {
          const a = addInner(i, [r]) ?? addInner(i, rooms, r);
          if (a) {
            arrivals.push(a);
            done = true;
          } else done = addOuter(i, r, true) || done;
        }
      }
    if (!done && onHill(i)) {
      const a = addInner(i, rooms);
      if (a) arrivals.push(a);
    } else if (!done) {
      // no open room at all means the stair was always meant to be inside
      const a = addStair(i, rooms, !rooms.some(r => t.isOpen(r.id)));
      if (typeof a === 'object') arrivals.push(a);
      else if (!a) report({ code: 'no_stair', storey: i });
    }
  }
  return { arrivals, addStair, gardens };
}
