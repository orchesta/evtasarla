import type { SeasonId, TimeId } from '../core/model.ts';

// The ready houses the server publishes under "evtasarla" have fixed ids (server/seed.ts seedId), and their pictures ship with the app.
const READY: Record<string, string> = {
  dhz6nslxr6: 'birgi_hayatli',
  d2kdr4ei2b: 'kula_hayatli',
  '07rq29r0dq': 'mugla_evi',
  '7da6n0low4': 'safranbolu_konagi',
  m4km7y8sos: 'bartin_evi',
  wle76hzyh8: 'osmaneli_ipekci',
  ubi666oa2n: 'duzce_mavi',
  idgx0idupu: 'akseki_dugmeli',
  '09dodjia8x': 'rize_goz_dolma',
  '6v77ug1ea2': 'rize_konak',
  '4ut219v68q': 'uzungol_ashaneli',
  er012e16ia: 'konya_mabeynli',
  mhy45zofej: 'konya_konak',
  uk7np2ydvx: 'tahtali_tas',
  '4r84o4qx0h': 'erzurum_tandir',
  '68h4npfcbs': 'bayburt_tas',
  bbgkic5v6i: 'mardin_terasli',
  gg6oizk0aj: 'midyat_evi',
  oeybmyq0ps: 'diyarbakir_avlulu',
  '3dememoiwy': 'antep_evi',
  yl5nx56v5x: 'yoruk_evi',
  iyxrwlcmro: 'nevsehir_kemerli',
  '6eqd6pcgz7': 'kayseri_boz_tas',
  '1et6pehrfs': 'nigde_terasli',
};

/** the side and the hour a shipped picture was taken from; k = how much of the plot belongs to it (0 = the house only) */
export interface Look {
  az: number;
  el: number;
  time: TimeId;
  season: SeasonId;
  k: number;
}
const LOOKS: Record<string, Partial<Look>> = {
  birgi_hayatli: { az: -22, el: 19, k: 0.08 },
  kula_hayatli: { az: 24, el: 19 },
  mugla_evi: { season: 'spring', el: 22 },
  safranbolu_konagi: { time: 'dusk', el: 17, k: 0.08 },
  bartin_evi: { season: 'autumn', el: 17 },
  osmaneli_ipekci: { az: -26, el: 17 },
  duzce_mavi: { az: -30, el: 22, season: 'spring' },
  akseki_dugmeli: { az: -28, el: 20 },
  rize_goz_dolma: { season: 'autumn', el: 19 },
  rize_konak: { az: -28, el: 14, k: 0.05 },
  uzungol_ashaneli: { time: 'day', season: 'winter', el: 20 },
  konya_konak: { el: 22 },
  konya_mabeynli: { time: 'day', el: 30 },
  tahtali_tas: { time: 'dawn', el: 28 },
  erzurum_tandir: { time: 'dusk', season: 'winter', el: 22 },
  bayburt_tas: { season: 'autumn', el: 28 },
  mardin_terasli: { az: -28, el: 30 },
  midyat_evi: { az: -40, el: 27, time: 'dusk' },
  diyarbakir_avlulu: { az: -30, el: 36, time: 'day' },
  antep_evi: { az: -38, el: 30 },
  yoruk_evi: { season: 'spring', az: -28, el: 20 },
  nevsehir_kemerli: { el: 28, time: 'dusk' },
  nigde_terasli: { az: -26, el: 28, season: 'spring' },
  kayseri_boz_tas: { az: -22, el: 26, time: 'day' },
};
export const lookOf = (readyId: string): Look => ({
  az: -34,
  el: 25,
  k: 0.1,
  time: 'golden',
  season: 'summer',
  ...LOOKS[readyId],
});
export const starterLook = (id: string): Look | null => (id in READY ? lookOf(READY[id]) : null);

/** the poster of a house: the uploaded one, or the shipped picture of a starter house */
export const posterOf = (d: { id: string; thumb: string | null }): string | null =>
  d.thumb ?? (d.id in READY ? `/img/ev/${READY[d.id]}.webp` : null);
export const isStarter = (id: string) => id in READY;
