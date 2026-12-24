// Random plans after the twelve plan types of the house generator.
import type { FinishId, Floor, House, Room, RoomKind, Side, StyleId } from '../../app/core/model.ts';
import { isOpen, PLAN_IDS, STYLE_IDS } from '../../app/core/model.ts';
import { H, R } from './fixtures.ts';
import { rng } from './helpers.ts';

type Plan = (typeof PLAN_IDS)[number];

function living(t: Plan, a: number, b: number, s: number, main: RoomKind): Room[] {
  const o = (...open: Side[]) => ({ open });
  const r = (k: RoomKind, x: number, z: number, w: number, d: number, e: Partial<Room> = {}) => R(0, k, x, z, w, d, e);
  const row = (n: number) => Array.from({ length: n }, (_, i) => r(i === n - 1 ? main : 'oda', i * a, 0, a, b));
  switch (t) {
    case 'tek_oda':
      return [r('oda', 0, 0, a + 4, b), r('hayat', 0, b, a + 4, s, o(1, 2, 3))];
    case 'iki_oda':
      return [...row(2), r('hayat', 0, b, 2 * a, s, o(1, 2, 3))];
    case 'uc_oda':
      return [...row(3), r('hayat', 0, b, 3 * a, s, o(1, 2, 3))];
    case 'eyvanli':
      return [
        r('oda', 0, 0, a, b),
        r('eyvan', a, 0, a - 1, b, o(2)),
        r(main, 2 * a - 1, 0, a, b),
        r('hayat', 0, b, 3 * a - 1, s, o(1, 2, 3)),
      ];
    case 'l_sofa':
      return [
        r('kiler', 0, 0, a, b),
        r('oda', a, 0, a, b),
        r(main, 2 * a, 0, a, b),
        r('oda', 0, b, a, b),
        r('hayat', a, b, 2 * a, s, o(1, 2)),
      ];
    case 'u_sofa':
      return [
        r('kiler', 0, 0, a, b),
        r(main, a, 0, a, b),
        r('mutfak', 2 * a, 0, a, b),
        r('oda', 0, b, a, b),
        r('oda', 2 * a, b, a, b),
        r('hayat', a, b, a, b, o(2)),
      ];
    case 'ic_sofa':
      return [
        r('oda', 0, 0, a, b),
        r('merdiven', a, 0, 6, b, { g: 1 }),
        r('oda', a + 6, 0, a, b),
        r('oda', 0, b, a, b),
        r('sofa', a, b, 6, b, { g: 1 }),
        r(main, a + 6, b, a, b),
      ];
    case 'orta_sofa':
      return [
        r('oda', 0, 0, a, b, { chamfer: 4 }),
        r('merdiven', a, 0, 6, b, { g: 1 }),
        r('oda', a + 6, 0, a, b),
        r('sofa', 0, b, a, 6, { g: 1 }),
        r('sofa', a, b, 6, 6, { g: 1 }),
        r('sofa', a + 6, b, a, 6, { g: 1 }),
        r('oda', 0, b + 6, a, b),
        r('sofa', a, b + 6, 6, b, { g: 1 }),
        r(main, a + 6, b + 6, a, b),
      ];
    case 'mabeyn':
      return [
        r('oda', 0, 0, a, b + 2),
        r('sofa', a, 0, 5, b + 2),
        r(main, a + 5, 0, a + 1, b + 2),
        r('mutfak', 2 * a + 6, 0, a, b + 2),
        r('hayat', a, b + 2, 5, 3, o(1, 2, 3)),
      ];
    case 'ashaneli':
      return [
        r('mutfak', 0, 0, 2 * a, b),
        r('sofa', 0, b, 2 * a, 5),
        r('oda', 0, b + 5, a, b),
        r(main, a, b + 5, a, b),
      ];
    case 'revak':
      return [
        r('oda', 0, 0, a, b + 1),
        r('eyvan', a, 0, a, b + 1, o(2)),
        r(main, 2 * a, 0, a, b + 1),
        r('hayat', 0, b + 1, 3 * a, s, o(1, 2, 3)),
      ];
    case 'avlulu':
      return [
        r('kiler', 0, 0, a, b),
        r('oda', a, 0, a, b),
        r(main, 2 * a, 0, a, b),
        r('oda', 0, b, b, a),
        r('mutfak', 0, b + a, b, a),
      ];
  }
}

/** a complete house; the same seed always gives the same one */
export function randomHouse(seed: number): House {
  const rnd = rng(seed * 2654435761),
    int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1)),
    pick = <T>(a: readonly T[]) => a[int(0, a.length - 1)];
  const style: StyleId = pick(STYLE_IDS),
    t = PLAN_IDS[seed % PLAN_IDS.length];
  const a = int(7, 10),
    b = int(7, 9),
    s = int(4, 6),
    main: RoomKind = rnd() < 0.5 ? 'basoda' : 'oda';
  const rooms = living(t, a, b, s, main);
  const town = t === 'ic_sofa' || t === 'orta_sofa';
  const floors = town ? int(2, 3) : t === 'tek_oda' ? 1 : int(1, 2);
  const ground: FinishId = pick(['rubble', 'ashlar', 'mud', 'adobe']),
    upper: FinishId = pick(['plaster', 'himis', 'mud', 'ashlar', 'boards', 'log']);
  let fl: Floor[];
  if (floors === 1)
    fl = [
      { h: int(25, 34) * 10, finish: upper, rooms: rooms.map(q => ({ ...q, k: q.k === 'merdiven' ? 'sofa' : q.k })) },
    ];
  else {
    const stores: RoomKind[] = ['kiler', 'ahir', 'mutfak', 'samanlik'];
    let si = int(0, 3);
    const low = rooms
      .filter(q => !isOpen(q) || (t === 'revak' && q.k === 'eyvan'))
      .map(q => {
        const k: RoomKind =
          q.k === 'merdiven' ? 'merdiven' : q.k === 'sofa' ? 'taslik' : q.k === 'eyvan' ? 'eyvan' : stores[si++ % 4];
        return R(0, k, q.x, q.z, q.w, q.d, { g: q.g, open: q.open });
      });
    if (t === 'revak') low.push(R(0, 'hayat', 0, b + 1, 3 * a, s, { open: [1, 2, 3] }));
    fl = [{ h: int(24, 30) * 10, finish: ground, rooms: low }];
    for (let f = 1; f < floors; f++) {
      let up = rooms.map(q => ({ ...q }));
      if (t === 'revak') up = up.map(q => (q.k === 'hayat' ? { ...q, k: 'teras', open: undefined } : q));
      if (t === 'avlulu') up = [...up.filter(q => q.z === 0), R(0, 'hayat', b, b, 3 * a - b, 4, { open: [1, 2] })];
      const g = up.filter(q => q.k === 'hayat' || q.k === 'teras').sort((p, q) => q.z - p.z || q.w - p.w)[0];
      if (!town && t !== 'mabeyn' && g && g.w >= 7 && rnd() < 0.6)
        g.stair = { side: 2, pos: int(0, g.w - 7), run: 'along', mat: 'stone' };
      fl.push({ h: int(27, 34) * 10, finish: upper, rooms: up });
    }
    // cumba on upper storeys
    if (rnd() < 0.5)
      for (const q of fl[1].rooms)
        if (!isOpen(q) && q.w >= 6 && !fl[1].rooms.some(o => o.z >= q.z + q.d && o.x < q.x + q.w && o.x + o.w > q.x)) {
          const w = Math.min(q.w - 2, int(4, 6)),
            d = int(1, 2);
          for (let f = 1; f < floors; f++) {
            const m = fl[f].rooms.find(o => o.x === q.x && o.z === q.z && o.k === q.k);
            if (m) (m.bays ??= []).push({ side: 2, pos: Math.floor((q.w - w) / 2), w, d, kind: 'kutu' });
          }
        }
  }
  for (const f of fl)
    f.rooms.forEach((q, i) => {
      q.id = i + 1;
    });
  const h = H(fl, {
    style,
    seed,
    roof: { kind: pick(['hip', 'hip', 'gable', 'uc_omuz', 'flat']), pitch: int(16, 30), eave: int(10, 24) * 5 },
    look: {
      window: pick(['giyotin', 'kanatli', 'kemerli', 'kucuk']),
      streetGround: pick(['blind', 'small', 'windows']),
    },
  });
  return h;
}
