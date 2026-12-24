// A small two-storey house of a style, for tools and tests (not a generator).

import type { House, StyleId } from '../../app/core/model.ts';
import { MODEL_VERSION, RULESET } from '../../app/core/model.ts';
import { STYLES } from '../../app/core/spec.ts';

export function sampleHouse(style: StyleId, seed = 1): House {
  const s = STYLES[style];
  return {
    v: MODEL_VERSION,
    rules: RULESET,
    name: 'Örnek',
    style,
    seed,
    province: null,
    floors: [
      {
        h: s.heights.ground,
        finish: s.finish[0],
        rooms: [
          { id: 1, k: 'kiler', x: 0, z: 0, w: 8, d: 8 },
          { id: 2, k: 'ahir', x: 8, z: 0, w: 8, d: 8 },
        ],
      },
      {
        h: s.heights.upper,
        finish: s.finish[1],
        rooms: [
          { id: 3, k: 'basoda', x: 0, z: 0, w: 8, d: 8 },
          { id: 4, k: 'oda', x: 8, z: 0, w: 8, d: 8 },
          { id: 5, k: 'hayat', x: 0, z: 8, w: 16, d: 5 },
        ],
      },
    ],
    roof: { kind: s.roof.kind, cover: s.roof.cover, pitch: s.roof.pitch, eave: s.roof.eave, chimneys: 'auto' },
    yard: {
      x: -6,
      z: -4,
      w: 28,
      d: 24,
      wall: s.yard.wall === 'none' ? 'cit' : (s.yard.wall as House['yard']['wall']),
      gate: { side: 2, pos: 14, kind: 'sacakli' },
      ground: 'toprak',
    },
    props: [],
    look: {
      window: s.fam as House['look']['window'],
      shutter: 'tahta',
      streetGround: s.street[0] as House['look']['streetGround'],
    },
    env: { time: 'golden', season: 'summer' },
  };
}
