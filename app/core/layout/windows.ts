// Last step: the windows of every wall that was left to the planner. Top storey first, so that lower ones can line up.
import type { Opening, WindowClassId } from '../contracts.ts';
import { rhythm } from '../geo/openings.ts';
import type { House, Side } from '../model.ts';
import { cm, faceMode, type Plan } from './site.ts';

const NORTH_MAX: Partial<Record<House['style'], number>> = { konya: 1, mardin: 1, diyarbakir: 1, dogu: 0 };
/** wanted distance between window axes, m */
const SPACING: Record<WindowClassId, number> = { main: 1.35, lower: 2.4, small: 2.2, slit: 2, vent: 2.5 };

/** @param placed doors and drawn windows, which the new ones keep clear of */
export function planWindows(p: Plan, placed: readonly Opening[]): Opening[] {
  const { house, spec, height, storeys, walls, report } = p,
    { onPlotEdge, onStreet, stairBlocks, bracketsOver, roofUnder, under, clearance } = p,
    n = storeys.length;
  const openings: Opening[] = [...placed];
  const axes: { side: Side; line: number; c: number; storey: number }[] = [];
  const lowerHouse = n > 1;
  for (let i = n - 1; i >= 0; i--) {
    const t = storeys[i];
    for (const wall of walls[i]) {
      const r = t.rooms.get(wall.room)!;
      const onto = wall.other !== 0;
      if (onto && !t.isOpen(wall.other)) continue;
      // a bay has windows of its own, whatever is drawn on the wall it grows from
      const mode = faceMode(r, wall.face);
      if (
        (wall.bay ? mode === 'blind' : mode !== 'auto') ||
        (onto && faceMode(t.rooms.get(wall.other), ((wall.face + 2) % 4) as Side) !== 'auto')
      )
        continue;
      if (!t.isOpen(r.id) && r.open?.includes(wall.face)) continue;
      // a wall on the plot edge belongs to the neighbour as much as to us, except on the street
      if (wall.face !== 2 && onPlotEdge(wall)) continue;
      const rule = spec.windows.byRoom[r.k];
      if (rule.cls === 'none' || !rule.max || house.floors[i].finish === 'goat_hair') continue;
      let id: WindowClassId = rule.cls;
      const ground = i === 0 && lowerHouse;
      if (ground && id === 'main') id = spec.windows.lower;
      const street = i === 0 && onStreet(wall, (wall.a + wall.b) / 2);
      if (street && spec.windows.streetGround === 'blind') continue;
      if (street && lowerHouse && spec.windows.streetGround === 'small' && id === 'main') id = 'lower';
      const cls = spec.windows.classes[id];
      let max = rule.max;
      if (onto) max = Math.min(max, 2);
      if (id === 'lower') max = Math.min(max, 2);
      if (wall.face === 0) max = Math.min(max, NORTH_MAX[house.style] ?? max);
      if (!max) continue;

      const H = height[i],
        top = Math.min(cls.sill + cls.h, H - 0.2);
      let sill = Math.min(cls.sill, top - 0.35),
        width = cls.w;
      const len = wall.b - wall.a;
      // a cumba is mostly window: narrow piers and hardly any corner
      const pier = wall.bay ? 0.14 : cls.pier;
      const corner = wall.bay ? 0.16 : cls.margin;
      let ca = clearance(wall.endA, i, corner, pier),
        cb = clearance(wall.endB, i, corner, pier);
      if (len - 2 * Math.max(ca, cb) < width) {
        ca = clearance(wall.endA, i, wall.bay ? 0.12 : 0.32, pier);
        cb = clearance(wall.endB, i, wall.bay ? 0.12 : 0.32, pier);
      }
      let lo = wall.a + ca,
        hi = wall.b - cb;
      // equal margins keep the row centred on the wall
      const m = Math.max(ca, cb);
      if (len - 2 * m >= width) {
        lo = wall.a + m;
        hi = wall.b - m;
      }
      if (hi - lo < width) {
        if (hi - lo < width * (wall.bay ? 0.65 : 0.8) - 1e-6) continue;
        width = hi - lo;
      }
      // doors (and whatever the user drew from the other side) split the wall into stretches
      let parts: [number, number][] = [[lo, hi]];
      for (const d of openings)
        if ((d.k === 'd' || d.custom) && d.storey === i && d.axis === wall.axis && d.line === wall.line) {
          const gap = Math.max(0.22, Math.min(0.45, pier));
          const x = d.c - d.w / 2 - gap,
            y = d.c + d.w / 2 + gap;
          parts = parts
            .flatMap(([a, b]): [number, number][] => [
              [a, Math.min(b, x)],
              [Math.max(a, y), b],
            ])
            .filter(([a, b]) => b - a >= width - 1e-6);
        }
      parts.sort((p, q) => q[1] - q[0] - (p[1] - p[0]) || p[0] - q[0]);
      const above = axes
        .filter(a => a.storey > i && a.side === wall.face && Math.abs(a.line - wall.line) <= 3)
        .map(a => a.c);
      const spacing = wall.bay ? width + pier : Math.max(SPACING[id], width + pier);
      let left = Math.min(max, Math.max(1, Math.round(len / spacing)));
      const found: number[] = [];
      for (const [a, b] of parts) {
        const count = Math.min(left, Math.max(1, Math.round((b - a) / spacing)));
        for (const c0 of rhythm(a, b, width, pier, count, above)) {
          // step aside for a bracket or a stair
          for (let k = 0; k <= 24; k++) {
            const c = c0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.05,
              x = c - width / 2,
              y = c + width / 2;
            if (x < a - 1e-6 || y > b + 1e-6 || found.some(f => Math.abs(f - c) < width + 0.1)) continue;
            if (bracketsOver(wall, x, y, top).length || stairBlocks(wall, x, y, sill, top, false)) continue;
            found.push(c);
            left--;
            break;
          }
        }
        if (left <= 0) break;
      }
      if (!found.length) continue;
      // one sill per row: lift it above a lower roof, or give the row up
      if (!onto && (i || !p.land.flat)) {
        const front = Math.max(...found.map(c => under(wall, c - width / 2, c + width / 2)));
        if (front + 0.08 > sill) {
          if (top - front - 0.08 < 0.45) {
            // a wall in the hillside has no windows, and nobody expects any
            if (i && found.some(c => roofUnder(wall, c - width / 2, c + width / 2) >= front))
              report({ code: 'opening_under_roof', storey: i, room: r.id });
            continue;
          }
          sill = front + 0.08;
        }
      }
      for (const c of found) {
        axes.push({ side: wall.face, line: wall.line, c, storey: i });
        openings.push({
          k: 'w',
          storey: i,
          axis: wall.axis,
          line: wall.line,
          c: cm(c),
          w: cm(width),
          sill: cm(sill),
          top: cm(top),
          arch: cls.arch,
          room: wall.room,
          other: wall.other,
          face: wall.face,
          cls: id,
          part: cls.part,
          street: onStreet(wall, c),
        });
      }
    }
  }
  return openings.sort((a, b) => a.storey - b.storey || a.face - b.face || a.line - b.line || a.c - b.c);
}
