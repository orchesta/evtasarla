// Second step: the doors and windows the user has drawn. They stay where they are, or are reported when they do not fit.
import type { Opening, WindowClass } from '../contracts.ts';
import { FLUSH } from '../ground.ts';
import type { Arch, DoorId, Side, WindowId } from '../model.ts';
import { PROP_UNIT, UNIT } from '../model.ts';
import { cm, LEAF, type Plan } from './site.ts';

const WINDOW_PART: Record<WindowId, [part: string, w: number, h: number, arch: Arch]> = {
  giyotin: ['opn_window_sash_2x4', 0.7, 1.4, 'flat'],
  kanatli: ['opn_window_casement', 0.8, 1.2, 'flat'],
  kemerli: ['opn_window_round_head', 0.75, 1.5, 'round'],
  kucuk: ['opn_window_village_small', 0.6, 0.7, 'flat'],
};
const DOOR_PART: Record<DoorId, [part: string, w: number, h: number, arch: Arch]> = {
  tek: ['opn_door_plank_single', 0.85, 1.8, 'flat'],
  cift: ['opn_door_double_panel', 1.4, 2.3, 'flat'],
  kemerli: ['opn_door_stone_arch', 1.2, 2.3, 'segment'],
  tahta: ['opn_door_plank_double', 1.3, 2, 'flat'],
};

export function drawnOpenings(p: Plan): Opening[] {
  const { spec, height, storeys, walls, report, clearance, roofUnder, under, onStreet } = p;
  const custom: Opening[] = [];
  storeys.forEach((t, i) => {
    for (const room of t.rooms.values())
      for (const side of [0, 1, 2, 3] as Side[]) {
        const face = room.faces?.[side];
        if (face?.mode !== 'custom') continue;
        const along = side === 0 || side === 2;
        const start = (along ? room.x : room.z) * UNIT;
        const line = side === 0 ? room.z : side === 2 ? room.z + room.d : side === 3 ? room.x : room.x + room.w;
        for (const item of face.items ?? []) {
          const c0 = start + item.p * PROP_UNIT,
            door = item.k === 'd';
          const wall = walls[i].find(
            w =>
              w.axis === (along ? 'x' : 'z') &&
              w.line === line &&
              (w.room === room.id || w.other === room.id) &&
              c0 > w.a &&
              c0 < w.b,
          );
          const lost = () => report({ code: 'opening_rejected', storey: i, room: room.id });
          if (!wall) {
            lost();
            continue;
          }
          let part: string,
            w: number,
            h: number,
            arch: Arch,
            sill = 0,
            cls: Opening['cls'];
          if (door) {
            cls = LEAF.has(room.k) ? 'service' : 'room';
            [part, w, h, arch] = DOOR_PART[item.t as DoorId] ?? DOOR_PART.tek;
            const known = Object.values(spec.doors).find(d => d.part === part);
            if (known) ({ w, h, arch } = known);
          } else {
            const classes = spec.windows.classes;
            let [p, ww, wh, wa] = WINDOW_PART[item.t as WindowId] ?? WINDOW_PART.kanatli;
            const small = p === WINDOW_PART.kucuk[0];
            cls = small ? 'small' : 'main';
            const like: WindowClass | undefined =
              item.t === 'kemerli' && classes.main.arch !== 'flat'
                ? classes.main
                : Object.values(classes).find(k => k.part === p);
            if (like) {
              p = like.part;
              ww = like.w;
              wh = like.h;
              wa = like.arch;
            }
            [part, w, h, arch] = [p, ww, wh, wa];
            sill = like?.sill ?? (small ? classes.small : classes.main).sill;
          }
          const ca = clearance(wall.endA, i, 0.2, 0.2),
            cb = clearance(wall.endB, i, 0.2, 0.2);
          w = Math.min(w, wall.b - wall.a - ca - cb);
          const c = Math.min(Math.max(c0, wall.a + ca + w / 2), wall.b - cb - w / 2);
          let top = Math.min(sill + h, height[i] - 0.2);
          if (!door) sill = Math.min(sill, top - 0.35);
          const outside = wall.other === 0,
            tiles = i && outside ? roofUnder(wall, c - w / 2, c + w / 2) : -Infinity,
            front = outside ? under(wall, c - w / 2, c + w / 2) : -Infinity;
          // one steps over a hand of earth, but not over tiles
          if (tiles > (door ? 0.05 : sill - 0.08) || front > (door ? FLUSH : sill - 0.08)) {
            if (door || top - front - 0.08 < 0.45) {
              report({ code: front > tiles ? 'opening_rejected' : 'opening_under_roof', storey: i, room: room.id });
              continue;
            }
            sill = front + 0.08;
          }
          const clash = custom.some(
            o => o.storey === i && o.axis === wall.axis && o.line === line && Math.abs(o.c - c) < (o.w + w) / 2 + 0.05,
          );
          if (w < (door ? 0.7 : 0.2) - 1e-6 || Math.abs(c - c0) > 0.35 || clash) {
            lost();
            continue;
          }
          top = cm(top);
          custom.push({
            k: item.k,
            storey: i,
            axis: wall.axis,
            line,
            c: cm(c),
            w: cm(w),
            sill: cm(sill),
            top,
            arch,
            room: wall.room,
            other: wall.other,
            face: wall.face,
            cls,
            part,
            street: onStreet(wall, c),
            custom: true,
            t: item.t,
          });
        }
      }
  });
  return custom;
}
