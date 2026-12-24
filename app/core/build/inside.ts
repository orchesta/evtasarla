// The inside of closed rooms: floor, wall faces with their openings, and the cut top of the walls. The ceilings go with the roof.
// Only on screen while the roof is off, one storey is shown alone, or somebody walks through the house.
import type { Mat } from '../contracts.ts';
import { cellRects } from '../geo/overhang.ts';
import { bayRect, OUTER_FACE, wallSegments } from '../geo/topology.ts';
import type { Hole } from '../geo/walls.ts';
import { FLAG, type RoomKind, type Side, UNIT } from '../model.ts';
import { type BuildEnv, MASONRY, mat, pickQuads, type Sink } from './env.ts';
import type { Face } from './face.ts';
import { place, rotOf, sizeOf } from './kit.ts';
import type { SurfaceWriter } from './mesh.ts';
import { faceTo, openFlight, plate } from './shell.ts';
import { REVEAL, solidGrid, wallFace } from './walls.ts';

const EARTH = new Set<RoomKind>(['ahir', 'samanlik', 'tandir']),
  STONE = new Set<RoomKind>(['taslik', 'mutfak', 'kiler', 'hela']);
/** rough stone is plastered where people live */
const WHITEWASH: Mat = mat('lime', '#e8dfcc', FLAG.sheltered);
const CUT: Mat = mat('flat', '#5a4c3f');

export function buildInside(e: BuildEnv, out: Sink): void {
  const { c } = e,
    w = out.s,
    wood = c.spec.wood;
  c.storeys.forEach((t, i) => {
    const y = c.base[i],
      top = y + c.height[i],
      alone = !c.storeys[i + 1],
      floorY = i ? y + 0.012 : 0.04,
      st = c.spec.storeys[i];
    // open balconies are outside
    const grid = solidGrid(t),
      segments = grid === t.grid ? t.segments : wallSegments(grid, (a, b) => t.group(a) === t.group(b));
    w.stage(i ? 3 : 1);
    // the flight that comes up from below leaves a hole in this floor
    const holes = c.layout.inner.filter(s => s.storey === i - 1).map(s => s.hole);
    for (const room of t.rooms.values()) {
      if (t.isOpen(room.id)) continue;
      const cells = new Set<string>(),
        g = grid;
      for (let z = g.z0; z < g.z0 + g.nz; z++)
        for (let x = g.x0; x < g.x0 + g.nx; x++) {
          if (g.get(x, z) !== room.id) continue;
          const cx = (x + 0.5) * UNIT,
            cz = (z + 0.5) * UNIT;
          if (!holes.some(h => cx > h.x0 && cx < h.x1 && cz > h.z0 && cz < h.z1)) cells.add(`${x},${z}`);
        }
      w.paint(
        i || !(EARTH.has(room.k) || STONE.has(room.k))
          ? mat('boards', wood.deck, FLAG.sheltered)
          : EARTH.has(room.k)
            ? mat('soil', '#8d7760', FLAG.sheltered)
            : mat('flagstone', '#a89f90', FLAG.sheltered),
      ).rand(0.37);
      for (const r of cellRects(cells))
        plate(w, r.x * UNIT, r.z * UNIT, (r.x + r.w) * UNIT, (r.z + r.d) * UNIT, floorY, room.w >= room.d, 1, 0.86);
    }
    for (const s of segments)
      for (const front of [false, true]) {
        // front = the room lies south (east) of the wall and sees its south (east) face
        const id = front ? s.pos : s.neg,
          other = front ? s.neg : s.pos;
        if (!id || t.isOpen(id)) continue;
        const X = s.axis === 'x',
          dir = front ? 1 : -1,
          outer = !other || t.isOpen(other),
          deep = outer ? st.thickness - OUTER_FACE : 0.1;
        const room = t.rooms.get(id)!,
          side = (X ? (front ? 2 : 0) : front ? 1 : 3) as Side,
          away = ((side + 2) % 4) as Side,
          line = s.line * UNIT,
          at = line + dir * deep;
        // where the wall turns back into the room (beside a bay) its face goes on to the next one
        const cell = front ? s.line : s.line - 1,
          same = (u: number) => (X ? grid.get(u, cell) : grid.get(cell, u)) === id;
        const a = s.from * UNIT - (same(s.from - 1) ? deep : 0),
          b = s.to * UNIT + (same(s.to) ? deep : 0);
        const f = faceTo(X ? [a, at] : [at, a], X ? [b, at] : [at, b], side, floorY - 0.02, top),
          p0 = X ? f.p0[0] : f.p0[1];
        const mine = c.layout.openings.flatMap((o, index) =>
          o.storey === i && o.axis === s.axis && o.line === s.line && o.c > s.from * UNIT && o.c < s.to * UNIT
            ? [{ o, index }]
            : [],
        );
        f.holes = mine.map(
          ({ o }): Hole => ({
            u: Math.abs(o.c - p0),
            w: o.w,
            sill: Math.max(y + o.sill, f.y0 + 0.001),
            top: y + o.top,
            arch: o.arch,
          }),
        );
        for (const b of room.bays ?? [])
          if (b.kind === 'balkon' && b.side === away) {
            // the way out to the balcony, as wide as in the outer face (walls.ts)
            const q = bayRect(room, b),
              a0 = (X ? q.x : q.z) * UNIT,
              a1 = a0 + b.w * UNIT,
              own = [q.z + q.d, q.x, q.z, q.x + q.w][b.side],
              d = c.spec.doors.room,
              dw = Math.min(d.w, a1 - a0 - 0.2),
              dh = Math.min(d.h, c.height[i] - 0.28);
            if (own === s.line && a0 >= s.from * UNIT - 0.01 && a1 <= s.to * UNIT + 0.01 && dw >= 0.55 && dh >= 1.4)
              f.holes.push({
                u: Math.abs((a0 + a1) / 2 - p0),
                w: dw,
                sill: f.y0 + 0.001,
                top: y + dh,
                arch: dw < d.w * 0.8 ? 'flat' : d.arch,
              });
          }
        if (outer && !f.holes.length && room.open?.includes(away) && f.w > 0.9)
          f.holes = [{ u: f.w / 2, w: f.w - 0.44, sill: f.y0 + 0.001, top: top - 0.32, arch: 'flat' }];
        const look = e.look(i, room.finish);
        w.rand(0.21 + i * 0.2);
        wallFace(
          e,
          w,
          f,
          MASONRY.has(look.inner.layer) && !EARTH.has(room.k) ? WHITEWASH : look.inner,
          a,
          q => 0.94 - 0.22 * Math.max(0, 1 - (q - y) / 0.6),
          outer ? Math.max(0.02, deep + OUTER_FACE - REVEAL) : 0.1,
          false,
        );
        const quad = (u0: number, u1: number, y0: number, y1: number, n: number) => [
          f.at(u0, y0, n),
          f.at(u1, y0, n),
          f.at(u1, y1, n),
          f.at(u0, y1, n),
        ];
        out.picks.push(pickQuads('wall', i, [quad(0, f.w, f.y0, f.y1, 0.01)], { room: id, side: away, inside: true }));
        for (const { o, index } of mine) {
          const u = Math.abs(o.c - p0);
          if (o.k === 'd')
            out.picks.push(
              pickQuads('door', i, [quad(u - o.w / 2, u + o.w / 2, y + o.sill, y + o.top, 0.04)], {
                room: o.room,
                side: o.face,
                index,
                inside: true,
              }),
            );
          // door parts have no rear side
          if (o.k === 'd' && (outer || !front))
            doorBack(
              w,
              f,
              mat('wood', wood.joinery, FLAG.sheltered),
              { u, w: o.w, y0: y + o.sill, y1: y + o.top },
              outer ? LEAF - deep - OUTER_FACE : LEAF - 0.19,
            );
          // a door between two rooms hangs in the middle of their wall
          if (outer || !front || o.k !== 'd') continue;
          const size = sizeOf(o.part),
            p = f.at(u, y + o.sill, -0.01);
          out.kit.push(
            place(
              o.part,
              p[0],
              p[1],
              p[2],
              rotOf(f.nx, f.nz),
              wood.joinery,
              i ? 3 : 2,
              [o.w / size[0], (o.top - o.sill) / size[1], 1],
              true,
            ),
          );
        }
        // seen from above, the wall is cut
        if (!alone && c.storeys[i + 1].grid.get(X ? s.from : cell, X ? cell : s.from)) continue;
        const o = OUTER_FACE - 0.005,
          to = outer ? line - dir * o : line,
          m0 = Math.min(at, to),
          m1 = Math.max(at, to),
          u0 = s.from * UNIT - o,
          u1 = s.to * UNIT + o;
        w.paint(CUT);
        if (X) plate(w, u0, m0, u1, m1, top - 0.004, true, 1, 1);
        else plate(w, m0, u0, m1, u1, top - 0.004, true, 1, 1);
      }
  });
  for (const s of c.layout.inner) if (!c.storeys[s.storey].isOpen(s.room)) openFlight(e, out, s);
}

/** how far behind the outer face the rear of a door leaf lies */
const LEAF = 0.125;
/** the side of a door that looks into the room: upright boards on two ledges */
function doorBack(
  w: SurfaceWriter,
  f: Face,
  m: Mat,
  d: { u: number; w: number; y0: number; y1: number },
  n: number,
): void {
  const boards = Math.max(3, Math.round(d.w / 0.2)),
    step = d.w / boards,
    left = d.u - d.w / 2;
  for (let k = 0; k < boards; k++) {
    w.paint(m, 0, 0.82 + 0.09 * ((k * 2) % 3)).rand((k * 0.37 + 0.1) % 1);
    f.bar(w, left + k * step + 0.004, left + (k + 1) * step - 0.004, d.y0, d.y1, n - 0.012, n, 'yYz');
  }
  w.paint(m, 0, 0.72).rand(0.5);
  f.bar(w, left, left + d.w, d.y0, d.y1, n - 0.02, n - 0.01, 'xXyYz');
  w.paint(m, 0, 0.95);
  const h = d.y1 - d.y0;
  for (const y of [d.y0 + h * 0.16, d.y0 + h * 0.74])
    f.bar(w, left + 0.09, left + d.w - 0.09, y, y + 0.11, n, n + 0.03, 'z');
}

/** they shut out the light, so they are only there while the roof is */
export function ceilings(e: BuildEnv, out: Sink): void {
  const { c } = e,
    w = out.s;
  c.storeys.forEach((t, i) => {
    w.stage(4)
      .paint(mat('boards', c.spec.wood.soffit, FLAG.sheltered))
      .rand(0.7);
    for (const r of t.rooms.values())
      if (!t.isOpen(r.id))
        plate(
          w,
          r.x * UNIT,
          r.z * UNIT,
          (r.x + r.w) * UNIT,
          (r.z + r.d) * UNIT,
          c.base[i] + c.height[i] - 0.06,
          r.w >= r.d,
          -1,
          0.7,
        );
  });
}
