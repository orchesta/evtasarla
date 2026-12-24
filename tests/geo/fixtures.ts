import type { Floor, House, Look, Roof, Room, RoomKind, StyleId } from '../../app/core/model.ts';

export const R = (
  id: number,
  k: RoomKind,
  x: number,
  z: number,
  w: number,
  d: number,
  extra: Partial<Room> = {},
): Room => ({ id, k, x, z, w, d, ...extra });
export const F = (...rooms: Room[]): Floor => ({ h: 300, finish: 'plaster', rooms });

/** a house round the given storeys; the yard leaves 4 m on every side */
export function H(
  floors: Floor[],
  o: { style?: StyleId; seed?: number; look?: Partial<Look>; roof?: Partial<Roof> } = {},
): House {
  const all = floors.flatMap(f => f.rooms);
  const x0 = Math.min(...all.map(r => r.x)) - 8,
    z0 = Math.min(...all.map(r => r.z)) - 8;
  const x1 = Math.max(...all.map(r => r.x + r.w)) + 8,
    z1 = Math.max(...all.map(r => r.z + r.d)) + 8;
  return {
    v: 1,
    rules: 1,
    name: 'test',
    style: o.style ?? 'ege',
    seed: o.seed ?? 1,
    province: null,
    floors,
    roof: { kind: 'hip', cover: 'alaturka', pitch: 24, eave: 80, chimneys: 'auto', ...o.roof },
    yard: {
      x: x0,
      z: z0,
      w: x1 - x0,
      d: z1 - z0,
      wall: 'tas',
      gate: { side: 2, pos: 2, kind: 'cift' },
      ground: 'toprak',
    },
    props: [],
    look: { window: 'kanatli', shutter: 'tahta', streetGround: 'small', ...o.look },
    env: { time: 'day', season: 'summer' },
  };
}
