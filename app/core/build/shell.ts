// Everything between the ground and the roof: walls and openings, floors, galleries, projections, stairs.
import type { BuildContext, Mat } from '../contracts.ts';
import { cellRects } from '../geo/overhang.ts';
import { clipHalf } from '../geo/poly.ts';
import { wallTopProfile } from '../geo/roof.ts';
import type { Stair } from '../geo/stairs.ts';
import type { Pt } from '../geo/topology.ts';
import { bayRect, OUTER_FACE } from '../geo/topology.ts';
import type { Hole } from '../geo/walls.ts';
import { headPolyline } from '../geo/walls.ts';
import { makeWobble } from '../geo/wobble.ts';
import { bears } from '../ground.ts';
import type { Side } from '../model.ts';
import { FLAG, UNIT } from '../model.ts';
import { BEAM, type BuildEnv, FLOOR, mat, pickBox, pickQuads, plain, type Sink } from './env.ts';
import { Face } from './face.ts';
import { KIT, OUT, place, rotOf, sizeOf } from './kit.ts';
import type { SurfaceWriter, V3 } from './mesh.ts';
import { railRun, shutterLeaves, strut } from './simple.ts';
import type { WallEdge } from './walls.ts';
import { dress, gableFill, solidGrid, surround, timber, wallFace, wallLoops } from './walls.ts';

/** wall face between two points, front towards `side` */
export function faceTo(a: Pt, b: Pt, side: Side, y0: number, y1: number, holes: Hole[] = []): Face {
  const [nx, nz] = OUT[side],
    ok = -(b[1] - a[1]) * nx + (b[0] - a[0]) * nz > 0;
  return ok ? new Face(a, b, y0, y1, holes) : new Face(b, a, y0, y1, holes);
}
const IRON = new Set(['opn_grille_iron']);
/** nominal hole width of a shutter pair that hangs open */
const LEAVES = 0.8;

export function buildShell(e: BuildEnv, out: Sink): WallEdge[][][] {
  const { c } = e,
    { spec } = c,
    w = out.s,
    all: WallEdge[][][] = [];
  c.storeys.forEach((_t, i) => {
    all.push(wallLoops(e, i));
  });
  c.storeys.forEach((_t, i) => {
    const from = w.vertexCount,
      kit0 = out.kit.length,
      st = spec.storeys[i];
    w.stage(e.stage(i));
    for (const loop of all[i]) loop.forEach((r, k) => wall(e, out, r, loop[(k + 1) % loop.length], all[i + 1]));
    for (const s of c.layout.screens) if (s.storey === i) screen(e, out, s);
    // hand-made irregularity: walls and what sits in them move together
    if (st.wobble > 0) {
      const f = makeWobble(c.house.seed + i * 977, st.wobble);
      w.displace(f, from);
      for (let k = kit0; k < out.kit.length; k++) {
        const p = out.kit[k],
          d = f(p.x, p.z);
        p.x += d[0];
        p.y += d[1];
        p.z += d[2];
      }
    }
    floors(e, out, i);
    gallery(e, out, i);
    balconies(e, out, i);
    if (i) under(e, out, i, all[i], all[i - 1]);
  });
  for (const s of c.layout.stairs) stair(e, out, s);
  for (const s of c.layout.inner) if (c.storeys[s.storey].isOpen(s.room)) openFlight(e, out, s);
  return all;
}

// ------------------------------------------------------------------ one wall
function wall(e: BuildEnv, out: Sink, r: WallEdge, next: WallEdge, upper: WallEdge[][] | undefined): void {
  const { c } = e,
    { spec } = c,
    w = out.s,
    f = r.face,
    i = r.storey,
    last = !c.storeys[i + 1];
  f.holes = r.holes.map(h => h.hole);
  // light: the foot of the house and everything under an eave or a gallery roof is darker
  const base = f.y0,
    top = f.y1,
    foot = i === 0 ? 0.74 : r.open ? 0.82 : 1,
    head = r.open ? 0.76 : last || !upper ? 0.8 : 0.9;
  const ao = (y: number) => {
    const a = y < base + 0.5 ? foot + ((1 - foot) * (y - base)) / 0.5 : 1,
      b = y > top - 0.7 ? 1 - ((1 - head) * (y - (top - 0.7))) / 0.7 : 1;
    return Math.min(a, b) * (r.open ? 0.92 : 1);
  };
  if (i === 0 && !r.open) {
    // the foundation: all there is in the first building stage, later inside the wall
    const deep = r.st.thickness - 0.03;
    w.stage(0)
      .paint(r.st.plinth ?? mat('rubble', '#8f8472'))
      .rand(0.23);
    for (const [a, b] of f.spans(0, 0.2))
      f.bar(
        w,
        a + (a < 0.01 && r.turn0 > 0 ? 0.02 : 0),
        b - (b > f.w - 0.01 && r.turn > 0 ? 0.02 : 0),
        -0.05,
        0.2,
        -deep,
        -0.015,
        'y',
      );
    w.stage(1);
  }
  w.rand(0.17 + i * 0.29);
  wallFace(e, w, f, r.mat, r.uo, ao);
  // gable: closed with boards on light walls, with the wall itself on heavy ones
  if (r.top.length) {
    const light = ['himis', 'goz_dolma', 'muska_dolma', 'log', 'boards'].includes(r.st.finish);
    w.paint(light ? mat('boards', spec.wood.soffit) : r.mat).rand(0.17 + i * 0.29);
    if (gableFill(w, f, r.top, r.plate, f.y1, r.uo) && light)
      timber(w, f, spec.roof.fascia, e.rng(i, r.side, 9), 0, f.w, f.y1 - 0.06, f.y1 + 0.08, 0, 0.03);
  }
  // next to the stretch that ends under its own tiles, the part with a storey on it runs up to that floor
  for (const [a, b] of r.through)
    if (f.y1 < r.plate - 0.01) {
      w.paint(r.mat).rand(0.17 + i * 0.29);
      w.quad(
        f.at(a, f.y1, 0.001),
        f.at(b, f.y1, 0.001),
        f.at(b, r.plate, 0.001),
        f.at(a, r.plate, 0.001),
        r.uo + a,
        f.y1,
        head,
      );
    }
  // the storey above leans out over this wall: its beam takes the place of the band
  const hidden =
    !!upper &&
    upper.some(l =>
      l.some(
        u =>
          u.lean &&
          u.side === r.side &&
          u.units &&
          r.units &&
          Math.abs(u.face.p0[r.side % 2 ? 0 : 1] - f.p0[r.side % 2 ? 0 : 1]) < spec.jetty + 0.02 &&
          Math.min(
            Math.max(u.face.p0[r.side % 2], u.face.p1[r.side % 2]),
            Math.max(f.p0[r.side % 2], f.p1[r.side % 2]),
          ) -
            Math.max(
              Math.min(u.face.p0[r.side % 2], u.face.p1[r.side % 2]),
              Math.min(f.p0[r.side % 2], f.p1[r.side % 2]),
            ) >
            f.w * 0.5,
      ),
    );
  dress(e, w, r, next, !hidden);

  // the floor of a leaning or projecting storey shows as a beam under the wall
  if (i && (r.lean || r.over) && !r.open) {
    const rnd = e.rng(i, r.side, f.p0[0] * 20, 13),
      deep = r.out - OUTER_FACE + 0.06,
      end = r.turn > 0 ? 0.035 : 0,
      stony = r.st.band?.kind === 'stone';
    const m: Mat = stony ? r.st.band! : mat('wood', spec.wood.frame);
    timber(w, f, m, rnd, 0, f.w + end, base - FLOOR, base + 0.03, -deep, 0.035, '', stony ? 0.9 : 3.6);
    // joist ends carry the lean
    if (r.lean && !r.over && !stony) {
      const n = Math.max(1, Math.round(f.w / 0.62)),
        d = f.w / n;
      w.paint(mat('wood', spec.wood.frame));
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) * d;
        w.paint(m, 0, 0.8 + 0.3 * rnd()).rand(rnd());
        f.bar(w, u - 0.055, u + 0.055, base - FLOOR - 0.13, base - FLOOR, -deep - 0.02, -0.02, 'zY');
      }
    }
  }

  // ---------------- openings
  const accepted = new Set(f.holes),
    rot = rotOf(f.nx, f.nz),
    stage = i ? 3 : 2;
  const shutters =
    spec.shutter.part &&
    (spec.shutter.on === 'all' || (spec.shutter.on === 'street' && r.side === 2)) &&
    e.chance(i, r.side, 31) < spec.shutter.chance &&
    !r.open;
  const grilles =
    spec.grille.part &&
    (spec.grille.on === 'all' || (spec.grille.on === 'lower' && i === 0)) &&
    !r.open &&
    e.chance(i, r.side, 47) < spec.grille.chance;
  for (const h of r.holes) {
    if (!accepted.has(h.hole)) continue;
    const { hole, o } = h,
      s = sizeOf(h.part),
      hh = hole.top - hole.sill,
      p = f.at(hole.u, hole.sill, 0),
      window = !o || o.k === 'w';
    const iron = h.part.includes('slit') || h.part.includes('vent');
    const balcony = !!o && h.index < 0;
    const put = (part: string, tint: string, sx: number, sy: number, st = stage) =>
      out.kit.push(place(part, p[0], p[1], p[2], rot, tint, st, [sx, sy, 1], r.open || balcony));
    if (!h.part) {
      // an open side: a beam over it, and a post where it is wide
      const rnd = e.rng(i, r.side, 61);
      w.stage(stage);
      timber(
        w,
        f,
        mat('wood', spec.wood.frame),
        rnd,
        Math.max(0, hole.u - hole.w / 2 - 0.15),
        Math.min(f.w, hole.u + hole.w / 2 + 0.15),
        hole.top - 0.02,
        hole.top + 0.16,
        -0.12,
        0.02,
        '',
      );
      for (let k = 1, n = Math.ceil(hole.w / 2.2); k < n; k++) {
        const u = hole.u - hole.w / 2 + (k * hole.w) / n;
        w.paint(mat('wood', spec.wood.frame), 0, 0.9).rand(rnd());
        f.bar(w, u - 0.07, u + 0.07, hole.sill, hole.top, -0.13, -0.01, 'yY');
      }
      w.stage(e.stage(i));
      continue;
    }
    put(h.part, iron ? '#ffffff' : spec.wood.joinery, hole.w / s[0], hh / s[1]);
    if (o && h.index >= 0) {
      const m = 0.1,
        q = (u: number, y: number) => f.at(u, y, 0.05);
      out.picks.push(
        pickQuads(
          o.k === 'w' ? 'window' : 'door',
          i,
          [
            [
              q(hole.u - hole.w / 2 - m, hole.sill - (window ? m : 0)),
              q(hole.u + hole.w / 2 + m, hole.sill - (window ? m : 0)),
              q(hole.u + hole.w / 2 + m, hole.top + m),
              q(hole.u - hole.w / 2 - m, hole.top + m),
            ],
          ],
          { room: r.room, side: r.side, index: h.index },
        ),
      );
    }
    const framed = h.part.includes('stone') || h.part.includes('lobed');
    if (spec.surround && o && !framed && (window || i === 0)) {
      w.stage(stage).rand(0.6);
      surround(w, f, hole, spec.surround, 0.1, spec.surround.w, spec.surround.out, window, e.hi ? 1 : 0.6);
      w.stage(e.stage(i));
    }
    if (!window && i === 0 && !r.open) {
      // a worn stone in front of the door
      const rnd = e.rng(h.index, 3);
      w.stage(stage)
        .paint(mat('flagstone', spec.stair.mat.layer === 16 ? spec.stair.mat.tint : '#9f9685'), 0, 0.95 + 0.1 * rnd())
        .rand(rnd());
      f.bar(w, hole.u - hole.w / 2 - 0.16, hole.u + hole.w / 2 + 0.16, -0.05, 0.055, 0.02, 0.42, 'zy');
      w.stage(e.stage(i));
    }
    if (window && o && r.bay >= 0 && c.storeys[i].rooms.get(r.room)!.bays![r.bay].kind === 'kafes') {
      const k = sizeOf('opn_lattice_kafes');
      put('opn_lattice_kafes', spec.wood.shutter, hole.w / k[0], (hh * 0.62) / k[1], 6);
      continue;
    }
    if (!window || !o || iron || hole.w < 0.5) continue;
    if (grilles && !shutters && i === 0) {
      const g = spec.grille.part!,
        k = sizeOf(g);
      put(g, IRON.has(g) ? '#ffffff' : spec.wood.joinery, hole.w / k[0], hh / k[1]);
    }
    if (!shutters || o.cls === 'slit' || o.cls === 'vent') continue;
    const sh = spec.shutter.part!,
      k = sizeOf(sh);
    if (sh === 'opn_lattice_kafes') {
      put(sh, spec.wood.shutter, hole.w / k[0], (hh * 0.5) / k[1], 6);
      continue;
    }
    const half = (k[0] / 2) * (hole.w / LEAVES);
    const fits =
      hole.u - half > 0.03 &&
      hole.u + half < f.w - 0.03 &&
      r.holes.every(
        q =>
          q === h ||
          Math.abs(q.hole.u - hole.u) > half + q.hole.w / 2 + 0.03 ||
          q.hole.sill > hole.top ||
          q.hole.top < hole.sill,
      );
    if (fits && hole.arch === 'flat') {
      if (e.chance(h.index, 77) < 0.12 && KIT.opn_shutter_closed)
        put('opn_shutter_closed', spec.wood.shutter, hole.w / 0.8, hh / 1.22, 6);
      else if (!e.lean || (KIT[sh]?.tris ?? 0) <= 300) put(sh, spec.wood.shutter, hole.w / LEAVES, hh / k[1], 6);
      else shutterLeaves(e, out, f, hole.u, hole.sill, hole.w, hh, 6);
    }
  }
  const quad = (a: number, b: number) => [
    f.at(a, f.y0, 0.012),
    f.at(b, f.y0, 0.012),
    f.at(b, f.y1, 0.012),
    f.at(a, f.y1, 0.012),
  ];
  out.picks.push(
    pickQuads(r.bay >= 0 ? 'cumba' : 'wall', i, [quad(0, f.w)], {
      room: r.room,
      side: r.side,
      ...(r.bay >= 0 ? { index: r.bay } : {}),
    }),
  );
}

/** thin wall that closes one side of an open room */
function screen(e: BuildEnv, out: Sink, s: BuildContext['layout']['screens'][number]): void {
  const { c } = e,
    w = out.s,
    i = s.storey,
    y0 = c.base[i] - (i ? 0 : 0.04),
    y1 = c.base[i] + c.height[i];
  const sign = s.side === 1 || s.side === 2 ? 1 : -1,
    line = s.line * UNIT,
    o = line + sign * OUTER_FACE,
    n = line + sign * (OUTER_FACE - 0.25);
  const lo = s.from * UNIT - OUTER_FACE,
    hi = s.to * UNIT + OUTER_FACE,
    P = (u: number, d: number): Pt => (s.axis === 'x' ? [u, d] : [d, u]);
  const room = c.storeys[i].rooms.get(s.room)!,
    own = room.faces?.[s.side]?.finish ?? room.finish,
    look = e.look(i, own);
  const roof = c.roofs[i],
    front = faceTo(P(lo, o), P(hi, o), s.side, y0, y1),
    back = faceTo(P(lo, n), P(hi, n), ((s.side + 2) % 4) as Side, y0, y1);
  const prof = roof ? wallTopProfile(roof, front.p0, front.p1).map(q => ({ u: q.t * front.w, y: q.y })) : [];
  if (roof && roof.pitch > 0) front.y1 = back.y1 = y1 + Math.min(0, ...prof.map(q => q.y)) - 0.05;
  const stage = i ? 3 : 2;
  const cut = (f: Face) =>
    c.layout.openings.flatMap((q, index) => {
      if (q.storey !== i || q.axis !== s.axis || q.line !== s.line || q.c < lo || q.c > hi) return [];
      const a = s.axis === 'x' ? 0 : 1,
        sg = Math.sign(f.p1[a] - f.p0[a]);
      return [
        {
          q,
          index,
          h: {
            u: (q.c - f.p0[a]) * sg,
            w: q.w,
            sill: c.base[i] + q.sill,
            top: c.base[i] + q.top,
            arch: q.arch,
          } as Hole,
        },
      ];
    });
  const holes = cut(front);
  front.holes = holes.map(h => h.h);
  back.holes = cut(back).map(h => h.h);
  w.rand(0.17 + i * 0.29);
  wallFace(e, w, front, look.wall, 0, y => (y < y0 + 0.5 && !i ? 0.74 + 0.52 * (y - y0) : 1), 0.125, false);
  wallFace(e, w, back, look.inner, 0, () => 0.85, 0.125, false);
  w.paint(look.wall);
  front.bar(w, 0, front.w, front.y1 - 0.02, front.y1, -0.25, 0, 'zZ');
  front.bar(w, 0, 0.001 + 0.02, y0, front.y1, -0.25, 0, 'zZXyY');
  front.bar(w, front.w - 0.02, front.w, y0, front.y1, -0.25, 0, 'zZxyY');
  if (roof) gableFill(w.paint(look.wall), front, prof, y1, front.y1, 0);
  for (const { q, index, h } of holes) {
    if (!front.holes.includes(h)) continue;
    const p = front.at(h.u, h.sill, 0),
      k = sizeOf(q.part);
    out.kit.push(
      place(q.part, p[0], p[1], p[2], rotOf(front.nx, front.nz), c.spec.wood.joinery, stage, [
        h.w / k[0],
        (h.top - h.sill) / k[1],
        1,
      ]),
    );
    out.picks.push(
      pickQuads(
        q.k === 'w' ? 'window' : 'door',
        i,
        [
          [
            front.at(h.u - h.w / 2 - 0.1, h.sill, 0.05),
            front.at(h.u + h.w / 2 + 0.1, h.sill, 0.05),
            front.at(h.u + h.w / 2 + 0.1, h.top, 0.05),
            front.at(h.u - h.w / 2 - 0.1, h.top, 0.05),
          ],
        ],
        { room: s.room, side: s.side, index },
      ),
    );
  }
  out.picks.push(
    pickQuads(
      'wall',
      i,
      [
        [
          front.at(0, y0, 0.012),
          front.at(front.w, y0, 0.012),
          front.at(front.w, front.y1, 0.012),
          front.at(0, front.y1, 0.012),
        ],
      ],
      { room: s.room, side: s.side },
    ),
  );
}

// ------------------------------------------------------------------ floors and ceilings
/** cells of open rooms, grouped in rectangles; `edge` tells how far each side may grow */
function floors(e: BuildEnv, out: Sink, i: number): void {
  const { c } = e,
    { spec } = c,
    t = c.storeys[i],
    up = c.storeys[i + 1],
    w = out.s,
    y = c.base[i],
    roof = c.roofs[i];
  const free = (x: number, z: number) => t.grid.get(x, z) === 0;
  for (const room of t.rooms.values()) {
    if (!t.isOpen(room.id)) continue;
    const cells = new Set<string>();
    for (let z = room.z; z < room.z + room.d; z++)
      for (let x = room.x; x < room.x + room.w; x++) if (t.grid.get(x, z) === room.id) cells.add(`${x},${z}`);
    for (const r of cellRects(cells)) {
      const grow = (test: (k: number) => boolean, n: number) => {
        for (let k = 0; k < n; k++) if (!test(k)) return 0;
        return 1;
      };
      const g = OUTER_FACE - 0.01;
      const x0 = r.x * UNIT - g * grow(k => free(r.x - 1, r.z + k), r.d),
        x1 = (r.x + r.w) * UNIT + g * grow(k => free(r.x + r.w, r.z + k), r.d);
      const z0 = r.z * UNIT - g * grow(k => free(r.x + k, r.z - 1), r.w),
        z1 = (r.z + r.d) * UNIT + g * grow(k => free(r.x + k, r.z + r.d), r.w);
      // ---------------- floor
      let m = spec.open.floor,
        top = y;
      if (i === 0) {
        top = 0.035;
        if (m.layer === 9) m = mat('flagstone', '#a59c8d', FLAG.sheltered);
      }
      if (room.k === 'teras') m = mat('flagstone', spec.stair.mat.layer === 16 ? spec.stair.mat.tint : '#a59c8d');
      w.stage(i ? 3 : 0)
        .paint(m)
        .rand(0.43);
      plate(w, x0, z0, x1, z1, top, r.w >= r.d, 1, 0.8);
      // ---------------- ceiling
      if (room.k === 'teras') continue;
      const higher = up ? up.grid.get(r.x, r.z) !== 0 : false;
      if (higher) continue; // the floor of the next storey is drawn by under()
      const plateY = y + c.height[i] - (roof && roof.pitch > 0 ? 0.1 + roof.pitch * 0.12 : 0.02);
      w.stage(4)
        .paint(
          roof && roof.pitch === 0
            ? mat('wood', spec.wood.soffit, FLAG.sheltered)
            : mat('boards', spec.wood.soffit, FLAG.sheltered),
        )
        .rand(0.7);
      plate(w, x0, z0, x1, z1, plateY, r.w >= r.d, -1, 0.7);
      joists(e, w, x0, z0, x1, z1, plateY, r.w >= r.d, roof && roof.pitch === 0 ? 0.13 : 0.09);
    }
  }
}
/** horizontal rectangle, u along x or z; face = 1 looks up, -1 looks down */
export function plate(
  w: SurfaceWriter,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y: number,
  alongX: boolean,
  face: 1 | -1,
  ao: number,
): void {
  const up: V3[] = [
      [x0, y, z1],
      [x1, y, z1],
      [x1, y, z0],
      [x0, y, z0],
    ],
    uv = up.map(p => (alongX ? [p[0], -p[2]] : [p[2], p[0]]) as [number, number]);
  if (face < 0) {
    up.reverse();
    uv.reverse();
  }
  w.poly(up, uv, ao);
}
/** beams under a ceiling, across its long side */
function joists(
  e: BuildEnv,
  w: SurfaceWriter,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y: number,
  alongX: boolean,
  h: number,
): void {
  if (!e.hi) return;
  const L = alongX ? x1 - x0 : z1 - z0,
    n = Math.max(1, Math.round(L / 0.62)),
    d = L / n,
    rnd = e.rng(x0 * 20, z0 * 20, y * 10),
    m = mat('wood', e.c.spec.wood.frame, FLAG.sheltered);
  for (let k = 0; k <= n; k++) {
    const u = Math.min(Math.max((alongX ? x0 : z0) + k * d, (alongX ? x0 : z0) + 0.06), (alongX ? x1 : z1) - 0.06),
      t = 0.045 + 0.012 * rnd();
    w.paint(m, 0, 0.7 + 0.25 * rnd()).rand(rnd());
    if (alongX) w.box(u - t, y - h, z0 + 0.02, 2 * t, h, z1 - z0 - 0.04, 'Y');
    else w.box(x0 + 0.02, y - h, u - t, x1 - x0 - 0.04, h, 2 * t, 'Y');
  }
}

// ------------------------------------------------------------------ open rooms: posts, beams, arches, rails
function gallery(e: BuildEnv, out: Sink, i: number): void {
  const { c } = e,
    { spec } = c,
    w = out.s,
    { posts, railings, beams } = c.edges[i],
    y0 = c.base[i],
    roof = c.roofs[i],
    stage = i ? 3 : 1;
  const top = y0 + c.height[i],
    arch = spec.open.arch,
    stone = spec.open.post === 'str_column_stone';
  /** top of the beam: below the roof or below the next floor */
  const under = (a: Pt, b: Pt, side: Side): number => {
    const o = OUT[side];
    // the lowest tile along it decides: a roof comes down towards its corners
    let low = NaN;
    if (roof)
      for (let k = 0; k <= 8; k++) {
        const t = -0.02 + (1.04 * k) / 8,
          y = roof.y(a[0] + (b[0] - a[0]) * t + o[0] * 0.1, a[1] + (b[1] - a[1]) * t + o[1] * 0.1);
        if (!Number.isNaN(y)) low = Number.isNaN(low) ? y : Math.min(low, y);
      }
    return Number.isNaN(low) || roof!.pitch === 0
      ? top - (c.storeys[i + 1] ? FLOOR : 0.02)
      : top + Math.min(0, low) - 0.07;
  };
  const sideAt = (a: Pt, b: Pt, room: number): Side => {
    const r = c.storeys[i].rooms.get(room)!,
      h = Math.abs(a[1] - b[1]) < 1e-6;
    return h ? (a[1] > (r.z + r.d / 2) * UNIT ? 2 : 0) : a[0] > (r.x + r.w / 2) * UNIT ? 1 : 3;
  };
  const beamTop = new Map<string, { y: number; h: boolean; spring: number }>(),
    key = (x: number, z: number) => `${x.toFixed(3)},${z.toFixed(3)}`;
  for (const b of beams) {
    const side = sideAt(b.a, b.b, b.room),
      f = faceTo(b.a, b.b, side, y0, top),
      ty = under(b.a, b.b, side),
      h = side === 0 || side === 2;
    const along = posts
      .filter(p => Math.abs((p.x - f.p0[0]) * f.nx + (p.z - f.p0[1]) * f.nz) < 0.02)
      .map(p => ({ p, u: (p.x - f.p0[0]) * f.rx + (p.z - f.p0[1]) * f.rz }))
      .filter(q => q.u > -0.01 && q.u < f.w + 0.01)
      .sort((p, q) => p.u - q.u);
    const stations = [0, ...along.map(q => q.u), f.w].filter((u, k, l) => !k || u - l[k - 1] > 0.05);
    let spring = ty - BEAM;
    const kind = arch !== 'none' ? arch : null;
    if (kind) {
      // arches between the posts, stone or timber
      const thick = stone ? 0.32 : 0.09,
        m = spec.open.archMat,
        cut = stone ? 0.17 : 0.1,
        crown = ty - (stone ? 0.24 : 0.12);
      const spans = stations.slice(1).map((u, k) => [stations[k], u] as const);
      const rise = Math.min(...spans.map(([a, q]) => riseOf(kind, q - a - 2 * cut)), (crown - y0) * 0.45);
      spring = crown - rise;
      w.stage(i ? 4 : 1);
      for (const [a, q] of spans) arcade(e, w, f, a, q, spring, crown, ty, thick, cut, m, kind);
    } else {
      const rnd = e.rng(i, b.a[0] * 20, b.a[1] * 20, 17),
        ends = 0.1;
      w.stage(4);
      timber(
        w,
        f,
        spec.storeys[i].frameMat.tint ? mat('wood', spec.wood.frame) : spec.open.archMat,
        rnd,
        -ends,
        f.w + ends,
        ty - BEAM,
        ty,
        -0.09,
        0.09,
        '',
        4.2,
      );
    }
    for (const u of stations) {
      const p = f.at(u, 0, 0),
        k = key(p[0], p[2]),
        old = beamTop.get(k);
      if (!old || spring < old.spring) beamTop.set(k, { y: ty, h, spring });
    }
    // boards close the gable over an open side
    if (roof && roof.pitch > 0) {
      const g = new Face(
        [f.p0[0] + f.nx * 0.06, f.p0[1] + f.nz * 0.06],
        [f.p1[0] + f.nx * 0.06, f.p1[1] + f.nz * 0.06],
        ty,
        top,
      );
      const prof = wallTopProfile(roof, g.p0, g.p1).map(q => ({ u: q.t * g.w, y: q.y }));
      w.paint(mat('boards', spec.wood.soffit)).rand(0.35);
      gableFill(w, g, prof, top, ty - 0.02, 0);
    }
  }
  // ---------------- posts
  const s = sizeOf(spec.open.post),
    radius = stone ? 0.17 : 0.07;
  for (const p of posts) {
    const b = beamTop.get(key(p.x, p.z)),
      head = b?.spring ?? top - BEAM,
      rot = b && !b.h ? Math.PI / 2 : 0;
    // a post that runs down through several storeys is made of one length per storey
    let foot = p.y0;
    for (let k = 0; k <= i; k++) {
      if (k < i && c.base[k + 1] <= p.y0 + 1e-6) continue;
      const a = Math.max(foot, c.base[k]),
        q = k === i ? head : c.base[k + 1] - (k + 1 === i ? FLOOR : 0);
      if (q - a < 0.3) continue;
      const wide = s[1] > 0 && s[0] > 0.6 && k < i ? 'str_post_square' : spec.open.post,
        z = sizeOf(wide);
      out.kit.push(place(wide, p.x, a, p.z, rot, spec.open.postTint, k ? 3 : 1, [1, (q - a) / z[1], 1], true));
      foot = q;
    }
    out.picks.push(
      pickBox(
        'post',
        i,
        p.x - radius - 0.03,
        p.y0,
        p.z - radius - 0.03,
        p.x + radius + 0.03,
        head,
        p.z + radius + 0.03,
        { side: 2 },
      ),
    );
  }
  // ---------------- rails and the edge of the floor
  const rail = spec.open.rail,
    lowWall = !rail && stone;
  for (const q of railings) {
    const f = faceTo(q.a, q.b, q.side, y0, y0 + spec.open.railH);
    if (rail) {
      railRun(e, out, f, rail, y0, stage);
    } else if (lowWall) {
      w.stage(3).paint(spec.storeys[i].wall).rand(0.2);
      f.bar(w, -0.1, f.w + 0.1, y0, y0 + 0.55, -0.12, 0.08);
    } else continue;
    out.picks.push(
      pickQuads(
        'rail',
        i,
        [
          [
            f.at(0, y0, 0.06),
            f.at(f.w, y0, 0.06),
            f.at(f.w, y0 + spec.open.railH, 0.06),
            f.at(0, y0 + spec.open.railH, 0.06),
          ],
        ],
        { side: q.side },
      ),
    );
  }
  if (!i) return;
  for (const g of c.storeys[i].segments) {
    const id = g.neg || g.pos;
    if ((g.neg && g.pos) || !c.storeys[i].isOpen(id)) continue;
    const side: Side = g.axis === 'x' ? (g.neg ? 2 : 0) : g.neg ? 1 : 3,
      P = (u: number): Pt => (g.axis === 'x' ? [u * UNIT, g.line * UNIT] : [g.line * UNIT, u * UNIT]);
    const f = faceTo(P(g.from), P(g.to), side, y0 - FLOOR, y0),
      rnd = e.rng(i, g.line, g.from, side, 23),
      m = spec.open.floor.layer === 16 ? mat('ashlar', spec.open.floor.tint) : mat('wood', spec.wood.frame);
    w.stage(3);
    timber(w, f, m, rnd, -0.14, f.w + 0.14, y0 - FLOOR, y0 + 0.012, -0.02, 0.155, 'z', 4);
  }
}
const riseOf = (kind: string, span: number): number =>
  (({ flat: 0, segment: 0.18, round: 0.5, pointed: 0.62, lobed: 0.45 }) as Record<string, number>)[kind] *
  Math.max(0.1, span);

/** wall piece over an arch from u0 to u1, seen from both sides */
export function arcade(
  e: BuildEnv,
  w: SurfaceWriter,
  f: Face,
  u0: number,
  u1: number,
  spring: number,
  crown: number,
  top: number,
  thick: number,
  cut: number,
  m: Mat,
  kind: string,
): void {
  const width = u1 - u0 - 2 * cut;
  if (width < 0.3) return;
  const rise = crown - spring,
    nominal = riseOf(kind, width),
    hole: Hole = { u: (u0 + u1) / 2, w: width, sill: crown - 50, top: crown, arch: kind as Hole['arch'] };
  // a low storey flattens the arch: squeeze the curve between spring and crown
  const line = headPolyline(hole, e.hi ? 1.3 : 0.7).map(
    ([u, v]) => [u, crown - (crown - v) * (nominal > 0 ? rise / nominal : 0)] as const,
  );
  const a = -thick / 2,
    b = thick / 2;
  w.paint(m).rand(0.52);
  const pts = [[u0, spring] as const, ...line, [u1, spring] as const];
  for (let k = 0; k + 1 < pts.length; k++) {
    const p = pts[k],
      q = pts[k + 1];
    if (q[0] - p[0] > 1e-4) {
      w.poly(
        [f.at(p[0], p[1], b), f.at(q[0], q[1], b), f.at(q[0], top, b), f.at(p[0], top, b)],
        [
          [p[0], p[1]],
          [q[0], q[1]],
          [q[0], top],
          [p[0], top],
        ],
        0.95,
      );
      w.poly(
        [f.at(q[0], q[1], a), f.at(p[0], p[1], a), f.at(p[0], top, a), f.at(q[0], top, a)],
        [
          [-q[0], q[1]],
          [-p[0], p[1]],
          [-p[0], top],
          [-q[0], top],
        ],
        0.75,
      );
    }
    w.quad(f.at(q[0], q[1], a), f.at(q[0], q[1], b), f.at(p[0], p[1], b), f.at(p[0], p[1], a), 0, k * 0.2, 0.7);
  }
}

// ------------------------------------------------------------------ open balconies
/** floor, edge beam, railing and posts of every bay of kind 'balkon'; its door hangs in the wall behind (walls.ts) */
function balconies(e: BuildEnv, out: Sink, i: number): void {
  const { c } = e,
    { spec } = c,
    t = c.storeys[i],
    w = out.s,
    y = c.base[i],
    roof = c.roofs[i],
    top = y + c.height[i],
    g = t.grid,
    up = c.storeys[i + 1];
  if (solidGrid(t) === g) return;
  const jetty = i && spec.jetty ? spec.jetty : 0;
  for (const room of t.rooms.values())
    (room.bays ?? []).forEach((b, index) => {
      if (b.kind !== 'balkon' || t.isOpen(room.id)) return;
      const q = bayRect(room, b);
      if (g.get(q.x, q.z) !== room.id) return;
      const side = b.side,
        [nx, nz] = OUT[side],
        o = OUTER_FACE + jetty,
        horiz = !!nz,
        rnd = e.rng(i, room.id, index, 41);
      // across: u0..u1 along the wall; out: d0 at the face of that wall, d1 at the front edge
      const u0 = (horiz ? q.x : q.z) * UNIT,
        u1 = u0 + b.w * UNIT;
      const d0 = (side === 0 ? q.z + q.d : side === 2 ? q.z : side === 3 ? q.x + q.w : q.x) * UNIT,
        sg = nx + nz,
        d1 = d0 + sg * (b.d * UNIT + o);
      const P = (u: number, d: number): Pt => (horiz ? [u, d] : [d, u]);
      // a side is open air unless a wall of the house goes on there
      const openAt = (u: number) => {
        for (let k = 0; k < b.d; k++) {
          const d = side === 0 || side === 3 ? d0 / UNIT - 1 - k : d0 / UNIT + k;
          if (horiz ? g.get(u, d) : g.get(d, u)) return false;
        }
        return true;
      };
      const left = openAt(u0 / UNIT - 1),
        right = openAt(u1 / UNIT);
      const a0 = u0 - (left ? OUTER_FACE : -0.15),
        a1 = u1 + (right ? OUTER_FACE : -0.15);
      const [x0, z0] = P(a0, Math.min(d0, d1)),
        [x1, z1] = P(a1, Math.max(d0, d1));
      w.stage(3).paint(mat('boards', spec.wood.deck)).rand(0.43);
      plate(w, x0, z0, x1, z1, y + 0.012, horiz, 1, 0.85);
      const edge = mat('wood', spec.wood.frame),
        outward = (v: number) => (sg > 0 ? v : -v);
      const sides: [Pt, Pt, Side][] = [[P(a0, d1), P(a1, d1), side]];
      if (left) sides.push([P(a0, d0 + outward(jetty)), P(a0, d1), horiz ? 3 : 0]);
      if (right) sides.push([P(a1, d0 + outward(jetty)), P(a1, d1), horiz ? 1 : 2]);
      const rail = spec.open.rail ?? 'str_rail_plank_1m',
        tris: V3[][] = [];
      for (const [a, z, s] of sides) {
        const f = faceTo(a, z, s, y, y + spec.open.railH);
        w.stage(3);
        timber(w, f, edge, rnd, 0, f.w, y - FLOOR, y + 0.035, -0.12, 0.02, '', 4);
        const inner = new Face(
          [f.p0[0] - f.nx * 0.07, f.p0[1] - f.nz * 0.07],
          [f.p1[0] - f.nx * 0.07, f.p1[1] - f.nz * 0.07],
          y,
          y + spec.open.railH,
        );
        railRun(e, out, inner, rail, y, 3);
        tris.push([
          f.at(0, y - FLOOR, 0),
          f.at(f.w, y - FLOOR, 0),
          f.at(f.w, y + spec.open.railH, 0),
          f.at(0, y + spec.open.railH, 0),
        ]);
      }
      out.picks.push(pickQuads('cumba', i, tris, { room: room.id, side, index }));
      // posts up to what covers it: the floor above, or the eaves
      const under = !!up && up.grid.get(q.x, q.z) !== 0;
      // a shallow balcony hides under the main eave, which comes down well below the wall plate out here
      let dip = 0;
      if (!under && roof && roof.pitch > 0)
        for (let k = 0; k <= 4; k++) {
          const v = roof.y(...P(a0 + ((a1 - a0) * k) / 4, d1));
          if (!Number.isNaN(v)) dip = Math.min(dip, v);
        }
      const beam = under ? top - FLOOR : top + dip - (roof && roof.pitch > 0 ? 0.1 : 0.04) - 0.16;
      if (!under && !roof) return;
      const k = sizeOf('str_post_square'),
        h = beam - y;
      const posts = [P(a0 + 0.08, d1 - outward(0.08)), P(a1 - 0.08, d1 - outward(0.08))];
      for (let j = 1, n = Math.ceil((a1 - a0) / 2.6); j < n; j++)
        posts.push(P(a0 + ((a1 - a0) * j) / n, d1 - outward(0.08)));
      for (const [px, pz] of posts)
        out.kit.push(
          place(
            'str_post_square',
            px,
            y,
            pz,
            horiz ? 0 : Math.PI / 2,
            spec.open.postTint,
            3,
            [0.8, h / k[1], 0.8],
            true,
          ),
        );
      for (const [a, z, s] of sides) {
        const f = faceTo(a, z, s, beam, beam + 0.16);
        w.stage(4);
        timber(w, f, edge, rnd, -0.04, f.w + 0.04, beam, beam + 0.16, -0.13, -0.02, '', 4);
        // boards close what is left between the beam and the tiles
        if (roof && roof.pitch > 0 && !under) {
          const gf = new Face(
            [f.p0[0] - f.nx * 0.06, f.p0[1] - f.nz * 0.06],
            [f.p1[0] - f.nx * 0.06, f.p1[1] - f.nz * 0.06],
            beam,
            top,
          );
          const prof = wallTopProfile(roof, gf.p0, gf.p1).map(v => ({ u: v.t * gf.w, y: v.y }));
          w.paint(mat('boards', spec.wood.soffit)).rand(0.35);
          gableFill(w, gf, prof, top, beam + 0.15, 0);
        }
      }
      // flat roofs and floors above: a ceiling, the roof itself has no underside here
      if (!under && roof && roof.pitch === 0) {
        w.stage(4)
          .paint(mat('wood', spec.wood.soffit, FLAG.sheltered))
          .rand(0.7);
        plate(w, x0, z0, x1, z1, top - 0.03, horiz, -1, 0.7);
      }
    });
}

// ------------------------------------------------------------------ what hangs under an upper storey
function under(e: BuildEnv, out: Sink, i: number, loops: WallEdge[][], below: WallEdge[][]): void {
  const { c } = e,
    { spec } = c,
    t = c.storeys[i],
    low = c.storeys[i - 1],
    w = out.s,
    y = c.base[i] - FLOOR,
    g = t.grid,
    ground = solidGrid(low);
  // the outer face of the wall over each free cell side, taken from the walls themselves
  const reach = (x: number, z: number, side: Side): number => {
    for (const l of loops)
      for (const r of l)
        if (r.units && r.side === side) {
          const u = r.units,
            h = side === 0 || side === 2,
            lo = Math.min(h ? u.a[0] : u.a[1], h ? u.b[0] : u.b[1]),
            hi = Math.max(h ? u.a[0] : u.a[1], h ? u.b[0] : u.b[1]);
          const line = h ? u.a[1] : u.a[0],
            at = h ? x : z,
            own = side === 0 ? z : side === 2 ? z + 1 : side === 3 ? x : x + 1;
          if (line === own && at >= lo && at < hi) return r.out;
        }
    return OUTER_FACE;
  };
  const slants = loops.flatMap(l =>
    l
      .filter(r => !r.units && r.bay >= 0 && Math.abs(r.face.nx) > 0.1 && Math.abs(r.face.nz) > 0.1)
      .map(q => {
        const room = t.rooms.get(q.room)!;
        return { f: q.face, r: bayRect(room, room.bays![q.bay]), cut: q.face.w * Math.SQRT1_2 };
      }),
  );
  w.stage(3).rand(0.8);
  const stony = spec.bracket === 'prj_bracket_stone_corbel',
    boards = stony
      ? mat('flagstone', spec.open.archMat.tint, FLAG.sheltered)
      : mat('boards', spec.wood.soffit, FLAG.sheltered);
  for (let z = g.z0; z < g.z0 + g.nz; z++)
    for (let x = g.x0; x < g.x0 + g.nx; x++) {
      const id = g.get(x, z),
        b = ground.get(x, z);
      if (!id || (b && !low.isOpen(b)) || (!b && bears(c.land, x, z, c.base[i]))) continue;
      const ext = (side: Side) => (g.get(x + OUT[side][0], z + OUT[side][1]) ? 0 : reach(x, z, side));
      w.paint(boards);
      const cut = slants.filter(q => x >= q.r.x && x < q.r.x + q.r.w && z >= q.r.z && z < q.r.z + q.r.d);
      if (cut.length) {
        // floor of a many-sided bay
        const X0 = x * UNIT - ext(3),
          Z0 = z * UNIT - ext(0),
          X1 = (x + 1) * UNIT + ext(1),
          Z1 = (z + 1) * UNIT + ext(2);
        let p: Pt[] = [
          [X0, Z0],
          [X1, Z0],
          [X1, Z1],
          [X0, Z1],
        ];
        for (const { f } of cut) p = clipHalf(p, -f.nx, -f.nz, f.nx * f.p0[0] + f.nz * f.p0[1]);
        if (p.length > 2)
          w.poly(
            p.map(([a, b]): V3 => [a, y, b]),
            p,
            0.72,
          );
        continue;
      }
      plate(
        w,
        x * UNIT - ext(3),
        z * UNIT - ext(0),
        (x + 1) * UNIT + ext(1),
        (z + 1) * UNIT + ext(2),
        y,
        true,
        -1,
        0.72,
      );
    }
  // joists of the floor over an open ground storey
  const cells = new Set<string>();
  for (let z = g.z0; z < g.z0 + g.nz; z++)
    for (let x = g.x0; x < g.x0 + g.nx; x++) {
      const b = low.grid.get(x, z);
      if (g.get(x, z) && b && low.isOpen(b)) cells.add(`${x},${z}`);
    }
  for (const r of cellRects(cells))
    joists(e, w, r.x * UNIT, r.z * UNIT, (r.x + r.w) * UNIT, (r.z + r.d) * UNIT, y, r.w >= r.d, 0.13);
  // ---------------- brackets and posts
  const k = sizeOf(spec.bracket),
    tint = stony ? '#ffffff' : spec.wood.frame,
    set: Pt[] = [];
  for (const b of [...c.over[i].brackets, ...(i === 1 ? underLean(loops, spec.jetty) : [])]) {
    const diag = Math.abs(b.dir[0]) > 0.1 && Math.abs(b.dir[1]) > 0.1,
      o = diag ? OUTER_FACE * Math.SQRT2 : OUTER_FACE;
    const depth = b.depth + (diag ? 0 : reachOf(loops, b)) - 0.04,
      sz = depth / k[2];
    // the wall above does not lean out here after all
    if (depth < 0.15) continue;
    const h = Math.min(k[1] * Math.min(1.15, Math.max(0.7, sz)), c.height[i - 1] * 0.42);
    let { x, z } = b;
    if (!diag) {
      // never in front of a door or a window: it moves to the side of the opening, or stays away
      // under a cut corner it would stick out: closer to the middle of the bay
      const tip: Pt = [b.x + b.dir[0] * (b.depth - 0.1), b.z + b.dir[1] * (b.depth - 0.1)],
        sl = slants.find(
          q =>
            tip[0] > q.r.x * UNIT - 0.3 &&
            tip[0] < (q.r.x + q.r.w) * UNIT + 0.3 &&
            tip[1] > q.r.z * UNIT - 0.3 &&
            tip[1] < (q.r.z + q.r.d) * UNIT + 0.3,
        ),
        v = b.dir[0] ? 1 : 0;
      const at: Pt = [b.x, b.z];
      if (sl) {
        const lo = (v ? sl.r.z : sl.r.x) * UNIT + sl.cut,
          hi = (v ? sl.r.z + sl.r.d : sl.r.x + sl.r.w) * UNIT - sl.cut;
        at[v] = Math.min(Math.max(at[v], lo), Math.max(lo, hi));
      }
      const free = besideHoles(below, at[0], at[1], b.dir, k[0] / 2 + 0.14, y - h);
      if (!free || set.some(q => Math.hypot(q[0] - free[0], q[1] - free[1]) < 0.4)) continue;
      [x, z] = free;
    }
    set.push([x, z]);
    if (e.lean && !stony && (KIT[spec.bracket]?.tris ?? 0) > 200)
      strut(e, out, [x + b.dir[0] * o, y - h, z + b.dir[1] * o], b.dir[0], b.dir[1], h, depth);
    else
      out.kit.push(
        place(
          spec.bracket,
          x + b.dir[0] * o,
          y - h,
          z + b.dir[1] * o,
          rotOf(b.dir[0], b.dir[1]),
          tint,
          6,
          [1, h / k[1], sz],
          true,
        ),
      );
  }
  const ps = sizeOf('str_post_square');
  for (const p of c.over[i].posts) {
    let s = i;
    while (s > 0 && !c.storeys[s - 1].grid.get(Math.floor(p.x / UNIT), Math.floor(p.z / UNIT))) s--;
    const a = Math.max(c.base[s], c.land.at(p.x, p.z));
    if (y - a < 0.3) continue;
    out.kit.push(
      place(
        spec.open.post === 'str_column_stone' ? 'str_column_stone' : 'str_post_square',
        p.x,
        a,
        p.z,
        0,
        spec.open.postTint,
        6,
        [1.1, (y - a) / (spec.open.post === 'str_column_stone' ? sizeOf('str_column_stone')[1] : ps[1]), 1.1],
        true,
      ),
    );
  }
}
/** joist ends carry a hand's width; a wall that stands out further rests on brackets */
const LEAN_ALONE = 0.3;
function underLean(loops: WallEdge[][], jetty: number): { x: number; z: number; dir: Pt; depth: number }[] {
  if (jetty <= LEAN_ALONE) return [];
  return loops.flat().flatMap(r => {
    const f = r.face;
    if (!r.lean || r.over || r.open || !r.units) return [];
    const n = Math.max(2, Math.round(f.w / 1.6) + 1),
      out = r.out;
    return Array.from({ length: n }, (_, k) => {
      const u = 0.55 + ((f.w - 1.1) * k) / (n - 1);
      return {
        x: f.p0[0] + f.rx * u - f.nx * out,
        z: f.p0[1] + f.rz * u - f.nz * out,
        dir: [f.nx, f.nz] as Pt,
        depth: 0,
      };
    });
  });
}
/** a place on the lower wall where a bracket of half width `half` that hangs down to `bottom` covers no opening; null = none near */
function besideHoles(walls: WallEdge[][], x: number, z: number, dir: Pt, half: number, bottom: number): Pt | null {
  for (const l of walls)
    for (const { face: f } of l) {
      if (f.nx * dir[0] + f.nz * dir[1] < 0.9) continue;
      const dx = x - f.p0[0],
        dz = z - f.p0[1],
        u = dx * f.rx + dz * f.rz;
      if (Math.abs(dx * f.nx + dz * f.nz) > 0.4 || u < -0.05 || u > f.w + 0.05) continue;
      for (const h of f.holes) {
        if (h.top + 0.1 < bottom || Math.abs(u - h.u) >= h.w / 2 + half) continue;
        const to = h.u + Math.sign(u - h.u || 1) * (h.w / 2 + half),
          d = to - u;
        return Math.abs(d) > 0.45 ||
          to < 0.1 ||
          to > f.w - 0.1 ||
          f.holes.some(q => q !== h && q.top + 0.1 > bottom && Math.abs(to - q.u) < q.w / 2 + half)
          ? null
          : [x + f.rx * d, z + f.rz * d];
      }
      break;
    }
  return [x, z];
}
/** how much further than the grid line the storey above leans at this bracket */
function reachOf(loops: WallEdge[][], b: { x: number; z: number; dir: Pt; depth: number }): number {
  const x = b.x + b.dir[0] * b.depth,
    z = b.z + b.dir[1] * b.depth;
  for (const l of loops)
    for (const r of l)
      if (r.units && r.face.nx * b.dir[0] + r.face.nz * b.dir[1] > 0.9) {
        const d = (r.face.p0[0] - x) * b.dir[0] + (r.face.p0[1] - z) * b.dir[1],
          u = (x - r.face.p0[0]) * r.face.rx + (z - r.face.p0[1]) * r.face.rz;
        if (Math.abs(d) < 0.9 && u > -0.2 && u < r.face.w + 0.2) return r.out - OUTER_FACE;
      }
  return 0;
}

// ------------------------------------------------------------------ stairs
/** a flight that the layout put inside an open room (hayat, eyvan) is seen from the yard, so it has to be there */
export function openFlight(e: BuildEnv, out: Sink, s: BuildContext['layout']['inner'][number]): void {
  const { c } = e,
    w = out.s,
    B = s.hole,
    i = s.storey,
    y0 = i ? c.base[i] : 0.035,
    y1 = c.base[i] + c.height[i];
  const X = s.axis === 'x',
    len = X ? B.x1 - B.x0 : B.z1 - B.z0,
    width = Math.min(1, X ? B.z1 - B.z0 : B.x1 - B.x0),
    rnd = e.rng(s.room, i, 57);
  const N = Math.max(3, Math.ceil((y1 - y0) / 0.21)),
    R = (y1 - y0) / N,
    T = (len - 0.1) / N,
    up = i % 2 ? -1 : 1;
  const start = up > 0 ? (X ? B.x0 : B.z0) + 0.05 : (X ? B.x1 : B.z1) - 0.05,
    c0 = X ? B.z0 : B.x0;
  const P = (a: number, y: number, b: number): V3 => (X ? [start + up * a, y, c0 + b] : [c0 + b, y, start + up * a]);
  w.stage(3);
  for (let k = 0; k < N; k++) {
    const a = P(k * T, y0 + (k + 1) * R - 0.05, 0),
      b = P((k + 1) * T + 0.03, y0 + (k + 1) * R, width);
    w.paint(c.spec.stair.mat, 0, 0.82 + 0.34 * rnd())
      .rand(rnd())
      .box(Math.min(a[0], b[0]), a[1], Math.min(a[2], b[2]), Math.abs(b[0] - a[0]), 0.05, Math.abs(b[2] - a[2]));
  }
  const run = N * T,
    dir: V3 = X ? [up * run, y1 - y0, 0] : [0, y1 - y0, up * run];
  w.paint(mat('wood', c.spec.wood.frame), 0, 0.95).rand(rnd());
  for (const b of [0, width - 0.06]) {
    const o = P(0, y0 - 0.02, b),
      side: V3 = X ? [0, 0, 0.06 * up] : [-0.06 * up, 0, 0];
    w.beam(
      X ? (up > 0 ? o : P(0, y0 - 0.02, b + 0.06)) : up > 0 ? P(0, y0 - 0.02, b + 0.06) : o,
      dir,
      [0, 0.22, 0],
      side,
    );
    w.beam(P(0, y0 + 0.9, b), dir, [0, 0.05, 0], side);
    for (let k = 1; k < N; k += 2) {
      const p = P(k * T, y0 + k * R, b);
      w.box(p[0], p[1], p[2], X ? 0.04 : 0.06, 0.92, X ? 0.06 : 0.04, 'y');
    }
  }
  out.picks.push(pickBox('stair', i + 1, B.x0, y0, B.z0, B.x1, y1, B.z1, { room: s.room }));
}

/** @param garden steps of stone in front of a set, without a rail: height of their head, stone of the treads and of the body */
export function stair(
  e: BuildEnv,
  out: Sink,
  s: Stair,
  garden?: { y1: number; mat: Mat; side: Mat; set: number },
): void {
  const { c } = e,
    { spec } = c,
    w = out.s,
    B = s.boxes,
    y1 = garden?.y1 ?? c.base[s.storey],
    y0 = y1 - s.height,
    rnd = e.rng(s.room, s.side, 41);
  const stone = !!garden || spec.stair.mat.layer !== 10,
    h = s.side === 0 || s.side === 2,
    sign = s.side === 1 || s.side === 2 ? 1 : -1;
  // stair coordinates: a = along the run going DOWN from the landing, b = across, both in metres from the landing's start
  const along = s.mode === 'along',
    face = h ? (sign > 0 ? B.z0 : B.z1) : sign > 0 ? B.x0 : B.x1,
    wide = h ? B.z1 - B.z0 : B.x1 - B.x0;
  let P: (a: number, y: number, b: number) => V3, width: number, landing: number;
  if (along) {
    const start = s.dir > 0 ? s.landing[0] : s.landing[1];
    width = wide;
    landing = s.landing[1] - s.landing[0];
    P = (a, y, b) => {
      const u = start + s.dir * a,
        v = face + sign * b;
      return h ? [u, y, v] : [v, y, u];
    };
  } else {
    const mid0 = s.landing[0];
    width = s.landing[1] - s.landing[0];
    // steps in a garden start right at the edge
    landing = garden ? s.tread : 1;
    P = (a, y, b) => {
      const u = mid0 + b,
        v = face + sign * a;
      return h ? [u, y, v] : [v, y, u];
    };
  }
  // axis vectors; make them right handed for beam()
  const A = sub(P(1, 0, 0), P(0, 0, 0)),
    Bv = sub(P(0, 0, 1), P(0, 0, 0)),
    hand = A[2] * Bv[0] - A[0] * Bv[2] > 0;
  /** box from a0..a1, y..y, b0..b1 */
  const box = (a0: number, a1: number, ya: number, yb: number, b0: number, b1: number, skip = '') => {
    if (a1 - a0 < 1e-3 || yb - ya < 1e-3 || b1 - b0 < 1e-3) return;
    // A x up must point along +-B
    if (hand) w.beam(P(a0, ya, b1), scale(A, a1 - a0), [0, yb - ya, 0], scale(Bv, b0 - b1), skip);
    else w.beam(P(a0, ya, b0), scale(A, a1 - a0), [0, yb - ya, 0], scale(Bv, b1 - b0), skip);
  };
  const N = s.steps,
    T = s.tread,
    R = s.riser,
    m = garden?.mat ?? spec.stair.mat;
  w.stage(garden ? 0 : 3);
  if (stone) {
    // solid masonry with an arched passage under a high landing, steps of worn slabs
    const side: Mat = garden?.side ?? { ...spec.storeys[0].wall, flags: 0 },
      foot = y0 - 0.03,
      head = y1 - 0.06,
      end = landing + (N - 1) * T;
    /** upright face along the flight at depth b; its stones run on from step to step */
    const flank = (a0: number, a1: number, top: number, b: number) => {
      const flip = hand === b > width / 2,
        [p, q] = flip ? [a1, a0] : [a0, a1],
        u = flip ? 50 - a1 : a0,
        mid = Math.min(top, y0 + 0.5),
        k = 0.72 + 0.28 * Math.min(1, (mid - foot) / 0.53);
      w.quad(P(p, foot, b), P(q, foot, b), P(q, mid, b), P(p, mid, b), u, foot, [0.72, 0.72, k, k]);
      if (top > mid + 1e-3) w.quad(P(p, mid, b), P(q, mid, b), P(q, top, b), P(p, top, b), u, mid, 1);
    };
    /** upright face across the flight; dir = 1 looks down the stairs */
    const cross = (a: number, ya: number, yb: number, dir: number, ao: number) => {
      const [p, q] = hand === dir > 0 ? [0, width] : [width, 0];
      w.quad(P(a, ya, p), P(a, ya, q), P(a, yb, q), P(a, yb, p), 0, ya, ao);
    };
    w.paint(side).rand(0.4);
    for (let k = 1; k < N; k++)
      for (const b of [0, width]) flank(landing + (k - 1) * T, landing + k * T, y1 - k * R - 0.06, b);
    for (let k = 1; k < N; k++)
      cross(landing + k * T, k < N - 1 ? y1 - (k + 1) * R - 0.06 : foot, y1 - k * R - 0.06, 1, 0.85);
    cross(landing, head - R, head, 1, 0.85);
    const pier = 0.26,
      kind = spec.open.arch === 'none' ? 'round' : spec.open.arch,
      gap = landing - pier;
    if (!garden && along && y1 - y0 > 2.1 && gap > 0.45) {
      box(0, pier, foot, head, 0, width, 'yY');
      cross(landing, foot, head, -1, 0.55);
      const [ax, , az] = P(0, 0, width / 2),
        [bx, , bz] = P(landing, 0, width / 2),
        f = faceTo([ax, az], [bx, bz], s.side, foot, head),
        first = Math.hypot(f.p0[0] - ax, f.p0[1] - az) < 1e-3,
        crown = head - 0.2;
      arcade(
        e,
        w,
        f,
        first ? pier : 0,
        first ? landing : gap,
        crown - Math.min(0.75, riseOf(kind, gap)),
        crown,
        head,
        width,
        0,
        side,
        kind,
      );
    } else {
      for (const b of [0, width]) flank(0, landing, head, b);
      cross(0, foot, head, -1, 0.9);
    }
    if (end)
      for (let k = 0; k < N; k++) {
        const top = y1 - k * R,
          a0 = k ? landing + (k - 1) * T : 0,
          a1 = k ? landing + k * T : landing;
        w.paint(plain(m), 0, 0.9 + 0.2 * rnd()).rand(rnd());
        box(a0, a1 + 0.03, top - 0.07, top, -0.0, width + 0.03);
      }
  } else {
    const S = 0.05,
      H = 0.26,
      L = (N - 1) * T,
      dy = -(N - 1) * R;
    const beamM = mat('wood', spec.wood.frame);
    // landing: boards on a frame, carried by posts
    for (let k = 0, n = Math.max(3, Math.round(landing / 0.17)); k < n; k++) {
      w.paint(m, 0, 0.82 + 0.34 * rnd()).rand(rnd());
      box((k * landing) / n + 0.004, ((k + 1) * landing) / n - 0.004, y1 - 0.045, y1, 0, width);
    }
    w.paint(beamM, 0, 0.95).rand(rnd());
    box(0, landing, y1 - 0.2, y1 - 0.045, width - 0.09, width - 0.01);
    box(0, landing, y1 - 0.2, y1 - 0.045, 0.01, 0.09);
    box(0, 0.09, y1 - 0.2, y1 - 0.045, 0.09, width - 0.09);
    box(landing - 0.09, landing, y1 - 0.2, y1 - 0.045, 0.09, width - 0.09);
    for (const [a, b] of [
      [0.05, width - 0.06],
      [landing - 0.05, width - 0.06],
    ]) {
      w.paint(beamM, 0, 0.9 + 0.2 * rnd()).rand(rnd());
      box(a - 0.05, a + 0.05, y0 - 0.02, y1 - 0.2, b - 0.05, b + 0.05);
    }
    // stringers follow the slope
    for (const b of [0.02, width - 0.02 - S]) {
      const o = P(landing, y1 - H - 0.02, hand ? b + S : b),
        dir: V3 = [A[0] * L, dy + 0.0, A[2] * L];
      w.paint(beamM, 0, 0.9 + 0.2 * rnd()).rand(rnd());
      w.beam(o, dir, [0, H, 0], scale(Bv, hand ? -S : S));
    }
    for (let k = 1; k < N; k++) {
      w.paint(m, 0, 0.8 + 0.36 * rnd()).rand(rnd());
      box(landing + (k - 1) * T - 0.015, landing + k * T + 0.02, y1 - k * R - 0.04, y1 - k * R, 0.0, width);
    }
  }
  // ---------------- handrail
  if (!garden && (spec.stair.rail || !stone)) {
    const iron = spec.stair.rail === 'str_rail_iron_1m',
      rm = iron ? mat('metal', '#3a3b3d') : mat('wood', spec.wood.rail),
      t = iron ? 0.018 : 0.04,
      H = 0.86,
      sides = along ? [width - 0.05] : [0.05, width - 0.05],
      L = (N - 1) * T;
    for (const b of sides) {
      w.paint(rm, 0, 0.95 + 0.1 * rnd()).rand(rnd());
      const d = iron ? 0.03 : 0.065,
        o = P(landing, y1 + H - d, hand ? b + d / 2 : b - d / 2);
      w.beam(o, [A[0] * L, -(N - 1) * R, A[2] * L], [0, d, 0], scale(Bv, hand ? -d : d));
      for (let k = 1; k < N; k++) {
        const a = landing + (k - 0.5) * T,
          foot = y1 - k * R,
          head = y1 + H - d - ((a - landing) / L) * (N - 1) * R;
        w.paint(rm, 0, 0.85 + 0.25 * rnd()).rand(rnd());
        box(a - t / 2, a + t / 2, foot, head, b - t / 2, b + t / 2, 'yY');
      }
      // landing: outer edge and the far end
      const post = (a: number, bb: number, foot: number) => {
        w.paint(rm, 0, 0.9 + 0.2 * rnd()).rand(rnd());
        box(a - 0.04, a + 0.04, foot, foot + H + 0.06, bb - 0.04, bb + 0.04, 'y');
      };
      post(landing, b, y1);
      post(landing + L - 0.03, b, y0);
      if (along) {
        w.paint(rm, 0, 1).rand(rnd());
        box(0, landing, y1 + H - d, y1 + H, b - d / 2, b + d / 2);
        post(0.04, b, y1);
        for (let a = 0.16; a < landing - 0.08; a += 0.14) {
          w.paint(rm, 0, 0.85 + 0.25 * rnd()).rand(rnd());
          box(a - t / 2, a + t / 2, y1, y1 + H - d, b - t / 2, b + t / 2, 'yY');
        }
        w.paint(rm, 0, 1).rand(rnd());
        box(0.02, 0.02 + d, y1 + H - d, y1 + H, 0.02, b);
        for (let q = 0.14; q < b - 0.06; q += 0.14) {
          w.paint(rm, 0, 0.85 + 0.25 * rnd()).rand(rnd());
          box(0.02, 0.02 + t, y1, y1 + H - d, q - t / 2, q + t / 2, 'yY');
        }
      }
    }
  }
  if (garden) {
    out.picks.push(pickBox('set', 0, B.x0, y0, B.z0, B.x1, y0 + s.height * 0.75, B.z1, { index: garden.set }));
    return;
  }
  out.picks.push(
    pickBox('stair', s.storey, B.x0, y0, B.z0, B.x1, y0 + s.height * 0.75, B.z1, { room: s.room, side: s.side }),
  );
}
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
