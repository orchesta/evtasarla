import { deflateSync, strToU8 } from 'fflate';
import { describe, expect, test } from 'vitest';
import { LIMITS, STYLE_IDS } from '../../app/core/model.ts';
import { decodeHouse, encodeHouse, SHARE_MAX_TEXT } from '../../app/core/share.ts';
import { checkAuthor, checkName, isRude, validateHouse } from '../../app/core/validate.ts';
import { fullHouse } from './helpers.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** seeded, so a failure can be repeated */
function rng(seed: number) {
  return (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
}
const JUNK = [
  null,
  true,
  0,
  -0,
  -1,
  1,
  2.5,
  1e9,
  NaN,
  Infinity,
  '',
  'x',
  '<script>',
  'oda',
  '#ffffff',
  '__proto__',
  'a'.repeat(100),
  [],
  [null],
  {},
  { a: 1 },
  [[[[[[[[[[[[[[1]]]]]]]]]]]]]],
];

/** every [container, key] inside a value */
function slots(v: any, out: [any, string | number][] = []): [any, string | number][] {
  if (v && typeof v === 'object')
    for (const k of Object.keys(v)) {
      out.push([v, Array.isArray(v) ? Number(k) : k]);
      slots(v[k], out);
    }
  return out;
}
function mutate(house: any, r: (n: number) => number): any {
  const h = clone(house);
  for (let i = 0, n = 1 + r(4); i < n; i++) {
    const all = slots(h);
    if (!all.length) break;
    const [box, key] = all[r(all.length)];
    const what = r(6);
    if (what === 0) delete box[key];
    else if (what === 1) box[key] = structuredClone(JUNK[r(JUNK.length)]);
    else if (what === 2) {
      const [b2, k2] = all[r(all.length)];
      try {
        box[key] = clone(b2[k2]);
      } catch {
        /* cycle */
      }
    } else if (what === 3 && typeof box[key] === 'number') box[key] += [-1000, -1, 1, 1000, 0.5][r(5)];
    else if (what === 4 && Array.isArray(box[key])) box[key] = new Array(1 + r(400)).fill(box[key][0] ?? 1);
    else if (box[key] && typeof box[key] === 'object')
      box[key][['extra', 'constructor', 'toString', 'x'][r(4)]] = structuredClone(JUNK[r(JUNK.length)]);
  }
  return h;
}

describe('validateHouse', () => {
  test('accepts a house that uses every field and returns an equal copy', () => {
    const h = fullHouse();
    const v = validateHouse(h);
    expect(v.errors).toEqual([]);
    expect(v.house).toEqual(h);
    expect(v.house).not.toBe(h);
    expect(v.house!.floors[0].rooms[0]).not.toBe(h.floors[0].rooms[0]);
  });
  test('every style, and null province', () => {
    for (const style of STYLE_IDS) expect(validateHouse(fullHouse('Ev', { style, province: null })).ok).toBe(true);
  });
  test('cleans the name; rejects links', () => {
    expect(validateHouse(fullHouse('  Nine\u202Enin \u200B  Konağı ')).house!.name).toBe('Ninenin Konağı');
    expect(validateHouse(fullHouse('gel www.spam.com')).errors).toEqual([{ path: 'name', code: 'link_not_allowed' }]);
    expect(validateHouse(fullHouse('a'.repeat(LIMITS.name + 1))).errors[0].code).toBe('text_too_long');
    for (const s of ['e\u200B\u0301', 'a\u0300\u0300\u0300\u0300b', '\u3164\u3164', 'x\uD800y']) {
      const once = validateHouse(fullHouse(s)).house!.name;
      expect(validateHouse(fullHouse(once)).house!.name).toBe(once);
    }
  });
  test.each<[string, (h: any) => void, string, string]>([
    [
      'unknown key',
      h => {
        h.note = 'x';
      },
      'note',
      'unknown_key',
    ],
    [
      'unknown nested key',
      h => {
        h.floors[0].rooms[0].note = 'free text';
      },
      'floors[0].rooms[0].note',
      'unknown_key',
    ],
    [
      'version',
      h => {
        h.v = 2;
      },
      'v',
      'unsupported_version',
    ],
    [
      'ruleset from the future',
      h => {
        h.rules = 99;
      },
      'rules',
      'unsupported_version',
    ],
    [
      'style',
      h => {
        h.style = 'gothic';
      },
      'style',
      'enum',
    ],
    [
      'seed',
      h => {
        h.seed = 1.5;
      },
      'seed',
      'integer',
    ],
    [
      'province',
      h => {
        h.province = 82;
      },
      'province',
      'range',
    ],
    [
      'no floors',
      h => {
        h.floors = [];
      },
      'floors',
      'range',
    ],
    [
      'five floors',
      h => {
        h.floors = new Array(5).fill(h.floors[0]);
      },
      'floors',
      'too_many',
    ],
    [
      'storey height',
      h => {
        h.floors[0].h = 179;
      },
      'floors[0].h',
      'range',
    ],
    [
      'finish',
      h => {
        h.floors[0].finish = 'gold';
      },
      'floors[0].finish',
      'enum',
    ],
    [
      'tint',
      h => {
        h.floors[0].tint = 'pink';
      },
      'floors[0].tint',
      'enum',
    ],
    [
      'room kind',
      h => {
        h.floors[0].rooms[0].k = 'garaj';
      },
      'floors[0].rooms[0].k',
      'enum',
    ],
    [
      'room size',
      h => {
        h.floors[0].rooms[0].w = 41;
      },
      'floors[0].rooms[0].w',
      'range',
    ],
    [
      'room id 0, which the grid reads as outside',
      h => {
        h.floors[0].rooms[0].id = 0;
      },
      'floors[0].rooms[0].id',
      'range',
    ],
    [
      'room id twice',
      h => {
        h.floors[0].rooms[1].id = 1;
      },
      'floors[0].rooms[1].id',
      'duplicate',
    ],
    [
      'open side',
      h => {
        h.floors[0].rooms[1].open = [4];
      },
      'floors[0].rooms[1].open[0]',
      'enum',
    ],
    [
      'chamfer',
      h => {
        h.floors[0].rooms[0].chamfer = 16;
      },
      'floors[0].rooms[0].chamfer',
      'range',
    ],
    [
      'five faces',
      h => {
        h.floors[0].rooms[0].faces = [null, null, null, null, null];
      },
      'floors[0].rooms[0].faces',
      'too_many',
    ],
    [
      'faces not a list',
      h => {
        h.floors[0].rooms[0].faces = 5;
      },
      'floors[0].rooms[0].faces',
      'type',
    ],
    [
      'face mode',
      h => {
        h.floors[0].rooms[0].faces[0].mode = 'x';
      },
      'floors[0].rooms[0].faces[0].mode',
      'enum',
    ],
    [
      'window id on a door',
      h => {
        h.floors[0].rooms[0].faces[2].items[1].t = 'giyotin';
      },
      'floors[0].rooms[0].faces[2].items[1].t',
      'enum',
    ],
    [
      'bay depth',
      h => {
        h.floors[1].rooms[0].bays[0].d = 4;
      },
      'floors[1].rooms[0].bays[0].d',
      'range',
    ],
    [
      'bay kind',
      h => {
        h.floors[1].rooms[0].bays[0].kind = 'x';
      },
      'floors[1].rooms[0].bays[0].kind',
      'enum',
    ],
    [
      'stair run',
      h => {
        h.floors[1].rooms[1].stair.run = 'up';
      },
      'floors[1].rooms[1].stair.run',
      'enum',
    ],
    [
      'stair dir',
      h => {
        h.floors[1].rooms[1].stair.dir = 0;
      },
      'floors[1].rooms[1].stair.dir',
      'enum',
    ],
    [
      'pitch',
      h => {
        h.roof.pitch = 36;
      },
      'roof.pitch',
      'range',
    ],
    [
      'eave',
      h => {
        h.roof.eave = 19;
      },
      'roof.eave',
      'range',
    ],
    [
      'chimneys',
      h => {
        h.roof.chimneys = 'many';
      },
      'roof.chimneys',
      'type',
    ],
    [
      'cover',
      h => {
        h.roof.cover = 'tile';
      },
      'roof.cover',
      'enum',
    ],
    [
      'yard size',
      h => {
        h.yard.w = 15;
      },
      'yard.w',
      'range',
    ],
    [
      'gate',
      h => {
        delete h.yard.gate;
      },
      'yard.gate',
      'missing',
    ],
    [
      'prop id',
      h => {
        h.props[0].k = 'free text here';
      },
      'props[0].k',
      'format',
    ],
    [
      'prop rotation',
      h => {
        h.props[0].r = 24;
      },
      'props[0].r',
      'range',
    ],
    [
      'prop colour',
      h => {
        h.props[1].t = 'red';
      },
      'props[1].t',
      'format',
    ],
    [
      'too many props',
      h => {
        h.props = new Array(LIMITS.props + 1).fill(h.props[0]);
      },
      '',
      'too_many',
    ],
    [
      'look',
      h => {
        h.look.wood = 'pine';
      },
      'look.wood',
      'enum',
    ],
    [
      'env',
      h => {
        h.env = null;
      },
      'env',
      'type',
    ],
    [
      'gen',
      h => {
        h.gen.size = 'xl';
      },
      'gen.size',
      'enum',
    ],
  ])('rejects: %s', (_name, change, path, code) => {
    const h = clone(fullHouse());
    change(h);
    const v = validateHouse(h);
    expect(v.ok).toBe(false);
    expect(v.house).toBeNull();
    expect(v.errors).toContainEqual({ path, code });
  });

  test('summed room area per floor is limited', () => {
    const h = fullHouse();
    h.floors = [
      {
        h: 280,
        finish: 'adobe',
        rooms: Array.from({ length: 7 }, (_, i) => ({ id: i, k: 'oda' as const, x: 0, z: 0, w: 40, d: 40 })),
      },
    ];
    expect(validateHouse(h).errors).toContainEqual({ path: 'floors[0].rooms', code: 'area' });
  });
  test('__proto__ keys from JSON are unknown keys and pollute nothing', () => {
    const v = validateHouse(
      JSON.parse(JSON.stringify(fullHouse()).replace('"look":{', '"look":{"__proto__":{"polluted":1},')),
    );
    expect(v.errors).toContainEqual({ path: 'look.__proto__', code: 'unknown_key' });
    expect(({} as any).polluted).toBeUndefined();
  });
  test('never throws on hostile values', () => {
    const cycle: any = fullHouse();
    cycle.floors[0].rooms[0].self = cycle;
    const getter = {
      get v(): number {
        throw new Error('boom');
      },
    };
    const proxy = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('boom');
        },
      },
    );
    const deep = JSON.parse('['.repeat(100000) + ']'.repeat(100000));
    for (const x of [
      undefined,
      null,
      1,
      'x',
      [],
      {},
      cycle,
      getter,
      proxy,
      deep,
      { v: 1, floors: deep },
      new Date(),
      () => 1,
      Symbol('x'),
      10n,
      new Array(1e7),
    ]) {
      const v = validateHouse(x);
      expect(v.ok).toBe(false);
      expect(v.errors.length).toBeGreaterThan(0);
    }
  });
  test('fuzz: never throws; whatever it returns validates again unchanged', () => {
    const r = rng(12345);
    let accepted = 0;
    for (let i = 0; i < 20000; i++) {
      const input = mutate(fullHouse(), r);
      const v = validateHouse(input);
      if (!v.ok) {
        expect(v.errors.length).toBeGreaterThan(0);
        continue;
      }
      accepted++;
      const again = validateHouse(v.house);
      expect(again.errors).toEqual([]);
      expect(again.house).toEqual(v.house);
    }
    expect(accepted).toBeGreaterThan(100);
  }, 60_000);
  test('fast: under 1 ms for a normal house', () => {
    const h = fullHouse();
    h.props = Array.from({ length: 40 }, () => ({ k: 'crt_well', x: 1, z: 1, r: 0 }));
    for (let i = 0; i < 200; i++) validateHouse(h);
    const t = performance.now();
    for (let i = 0; i < 500; i++) validateHouse(h);
    const ms = (performance.now() - t) / 500;
    console.log(`validateHouse: ${ms.toFixed(3)} ms`);
    expect(ms).toBeLessThan(1);
  });
});

describe('names', () => {
  test('publish rules', () => {
    expect(checkName('')).toMatchObject({ code: 'name_required' });
    expect(checkName('a')).toMatchObject({ code: 'name_required' });
    expect(checkName('ara 0532 123 45 67')).toMatchObject({ code: 'link_not_allowed' });
    expect(checkName('s1kt1r evi')).toMatchObject({ code: 'rude_text' });
    expect(checkName(5)).toMatchObject({ code: 'invalid_text' });
    expect(checkName('Cumbalı Konak')).toEqual({ name: 'Cumbalı Konak', code: null });
    expect(checkAuthor(undefined)).toEqual({ name: '', code: null });
  });
  test('profanity: catches variants, spares places and everyday words', () => {
    for (const s of [
      'orospu',
      'OROSPU',
      '0r0spu',
      'o r o s p u',
      'o.r.o.s.p.u',
      'oroooospu',
      'siktir git',
      'SİKTİR',
      'SIKTIR',
      's1kt1r',
      'Amk evi',
      'göt',
      'GÖT evi',
      'piç',
      'yarrak',
      'fuck',
      'FuCk1ng',
      'sh1t house',
      'amına',
      'ibne',
      'pezevenk',
      'fuuuck',
    ])
      expect(isRude(s), s).toBe(true);
    const provinces =
      'Adana Adıyaman Afyonkarahisar Ağrı Amasya Ankara Antalya Artvin Aydın Balıkesir Bilecik Bingöl Bitlis Bolu Burdur Bursa Çanakkale Çankırı Çorum Denizli Diyarbakır Edirne Elazığ Erzincan Erzurum Eskişehir Gaziantep Giresun Gümüşhane Hakkâri Hatay Isparta Mersin İstanbul İzmir Kars Kastamonu Kayseri Kırklareli Kırşehir Kocaeli Konya Kütahya Malatya Manisa Kahramanmaraş Mardin Muğla Muş Nevşehir Niğde Ordu Rize Sakarya Samsun Siirt Sinop Sivas Tekirdağ Tokat Trabzon Tunceli Şanlıurfa Uşak Van Yozgat Zonguldak Aksaray Bayburt Karaman Kırıkkale Batman Şırnak Bartın Ardahan Iğdır Yalova Karabük Kilis Osmaniye Düzce'.split(
        ' ',
      );
    const ok = [
      ...provinces,
      ...provinces.map(p => p.toLocaleUpperCase('tr')),
      'Sık ağaçlı ev',
      'SIK BAHÇE',
      'Götür beni köye',
      'Amcamın evi',
      'Ana evi',
      'As konağı',
      'Sikke Sokak',
      'Pazar evi',
      'Yarık taş',
      'Picasso evi',
      'Dedemin yazlığı',
      'Sıla yurdu',
      'Kahve ocağı',
      'Taşlık ev',
      'Göl evi',
      'Sinem Hanım',
      'Scunthorpe',
      'Assos taş evi',
      'Sussex cottage',
      'Cumbalı konak',
      'Ev 1453',
      'Analık',
      'Mehmet Ağa',
      'Sağlık Sokak',
      'Döşeme altı',
      'Bostan',
      'Kıbrıs',
      'Am I home',
    ];
    for (const s of ok) expect(isRude(s), s).toBe(false);
  });
});

describe('hash link', () => {
  test('round trip', () => {
    const h = fullHouse('Şirin Ev “ğüşiöç”');
    const text = encodeHouse(h);
    expect(text).toMatch(/^1\.[A-Za-z0-9_-]+$/);
    expect(decodeHouse(text)).toEqual(h);
    expect(decodeHouse('#d=' + text)).toEqual(h);
    console.log(`hash link: ${JSON.stringify(h).length} JSON characters -> ${text.length}`);
  });
  test('hostile input gives null, quickly', () => {
    const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
    const bomb = '1.' + b64(deflateSync(new Uint8Array(30_000_000), { level: 9 }));
    expect(bomb.length).toBeLessThan(SHARE_MAX_TEXT);
    const t = performance.now();
    for (const x of [
      '',
      '1.',
      '2.abc',
      '1.abc',
      '1.!!!!',
      'x'.repeat(1e6),
      bomb,
      '1.' + b64(deflateSync(strToU8('{"v":1}'))),
      '1.' + b64(deflateSync(strToU8('not json'))),
      '1.' + b64(deflateSync(strToU8('['.repeat(90000)))),
      encodeHouse(fullHouse()).slice(0, -20),
      null as any,
      5 as any,
    ])
      expect(decodeHouse(x)).toBeNull();
    expect(performance.now() - t).toBeLessThan(2000);
    const r = rng(99);
    const good = encodeHouse(fullHouse());
    for (let i = 0; i < 3000; i++) {
      const at = 2 + r(good.length - 2);
      const out = decodeHouse(good.slice(0, at) + 'ABCxyz019-_'[r(11)] + good.slice(at + 1));
      if (out) expect(validateHouse(out).ok).toBe(true);
    }
  });
});
