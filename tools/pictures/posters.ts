// The ready houses as posters and link pictures, one picture per tradition, and the picture of the site itself.

import { buildModel } from '../../app/core/build/index.ts';
import type { Box3, BuiltModel, CameraPose } from '../../app/core/contracts.ts';
import type { Env, House, ReadyHouse, SeasonId, StyleId, TimeId } from '../../app/core/model.ts';
import houses from '../../app/data/houses.json';
import tr from '../../app/i18n/tr.json';
import { fit } from '../../app/render/camera.ts';
import { type Look, lookOf } from '../../app/ui/starters.ts';
import { at, file, frame, load, type Out, render, scaled } from './studio.ts';

const READY = houses as unknown as ReadyHouse[];
const FILTER = 'brightness(1.07) contrast(1.05) saturate(1.06)';

function ready(id: string, time: TimeId = 'golden', season: SeasonId = 'summer') {
  const house = structuredClone(READY.find(r => r.id === id)!.house) as House;
  house.env = { time, season };
  return { house, model: buildModel(house) };
}
/** between the house and its whole piece of land */
function between(m: BuiltModel, k: number): Box3 {
  const { house: h, plot: p } = m.bounds,
    mix = (a: number, b: number) => a + (b - a) * k;
  return {
    min: [mix(h.min[0], p.min[0]), 0, mix(h.min[2], p.min[2])],
    max: [mix(h.max[0], p.max[0]), h.max[1], mix(h.max[2], p.max[2])],
  };
}

export const houseIds = () => READY.map(r => r.id);
export async function makeHouse(id: string): Promise<Out[]> {
  const l = lookOf(id),
    { house, model } = ready(id, l.time, l.season);
  await load(model, house.env);
  const box = between(model, l.k);
  const poster = await render(1152, 1440, frame(box, l.az, l.el, 1152, 1440, 1.03), house.env);
  // dark stone and evening light need more help than a sunlit house
  const full = scaled(
    poster,
    768,
    960,
    id === 'diyarbakir_avlulu'
      ? 'brightness(1.3) contrast(1.05) saturate(1.05)'
      : l.time === 'dusk'
        ? 'brightness(1.16) contrast(1.05) saturate(1.06)'
        : FILTER,
  );
  return [
    await file(`img/ev/${id}.webp`, full, 0.72, 46),
    await file(`img/ev/${id}.jpg`, full, 0.72, 54),
    await file(`img/ev/${id}.og.jpg`, await link(model, house.env, l), 0.74, 52),
  ];
}
/** 1200x630 with the whole house inside the middle 560 px, which is what survives a square crop */
async function link(model: BuiltModel, env: Env, l: Look): Promise<HTMLCanvasElement> {
  const safe = { x: 320 / 1200, y: 24 / 630, w: 560 / 1200, h: 582 / 630 };
  const pose = fit(between(model, l.k / 2), l.az, l.el, 560, 582, 630, 1.02);
  const c = scaled(await render(1800, 945, pose, env, { safe }), 1200, 630, FILTER);
  wordmark(c.getContext('2d')!, 'evtasarla', 40, 596, 38, 'left');
  return c;
}
function wordmark(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  align: CanvasTextAlign,
  colour = '#eee7da',
) {
  g.font = `700 ${Math.round(size * 0.86)}px Sansita`;
  g.textAlign = align;
  g.fillStyle = colour;
  g.shadowColor = 'rgba(0,0,0,0.6)';
  g.shadowBlur = 12;
  g.fillText(text, x, y);
  g.shadowBlur = 0;
}

// ------------------------------------------------------------------ one picture per tradition
interface Portrait {
  house: string;
  time?: TimeId;
  season?: SeasonId;
  lift?: number;
  pose(m: BuiltModel): CameraPose;
}
const W = 720,
  H = 900;
/** a point of the house given as fractions of its width, height and depth; radius = half the width of the picture in metres */
const spot =
  (fx: number, fy: number, fz: number, radius: number, az: number, el: number) =>
  (m: BuiltModel): CameraPose => {
    const { min, max } = m.bounds.house;
    return at(
      [0, 1, 2].map(i => min[i] + (max[i] - min[i]) * [fx, fy, fz][i]) as [number, number, number],
      radius,
      az,
      el,
    );
  };
/** the most telling thing of each tradition, from close and low */
const PORTRAITS: Record<StyleId, Portrait> = {
  ege: { house: 'birgi_hayatli', lift: 1.18, pose: spot(0.6, 0.55, 0.8, 4.6, -12, 9) },
  safranbolu: { house: 'safranbolu_konagi', time: 'dusk', lift: 1.2, pose: spot(0.22, 0.5, 0.8, 4.6, -40, 5) },
  marmara: { house: 'osmaneli_ipekci', pose: spot(0.55, 0.52, 0.9, 4.8, -30, 6) },
  karadeniz: { house: 'rize_goz_dolma', season: 'autumn', pose: spot(0.8, 0.48, 0.8, 5, 30, 9) },
  konya: { house: 'konya_konak', pose: spot(0.5, 0.45, 0.8, 5.2, -36, 12) },
  kapadokya: { house: 'nevsehir_kemerli', pose: spot(0.42, 0.55, 0.8, 4.6, -24, 7) },
  dogu: {
    house: 'erzurum_tandir',
    time: 'dusk',
    season: 'winter',
    lift: 1.2,
    pose: spot(0.55, 0.55, 0.6, 5.4, -36, 18),
  },
  mardin: { house: 'mardin_terasli', pose: spot(0.4, 0.5, 0.75, 4.8, -30, 10) },
  diyarbakir: { house: 'diyarbakir_avlulu', time: 'day', lift: 1.32, pose: spot(0.6, 0.5, 0.5, 5.6, -20, 22) },
  akdeniz: { house: 'akseki_dugmeli', pose: spot(0.3, 0.5, 0.85, 4.2, -38, 7) },
  antep: { house: 'antep_evi', pose: spot(0.45, 0.55, 0.6, 5, -32, 14) },
};

export const styleIds = () => Object.keys(PORTRAITS);
export async function makeStyle(id: string): Promise<Out[]> {
  const p = PORTRAITS[id as StyleId],
    { house, model } = ready(p.house, p.time, p.season);
  await load(model, house.env);
  const c = scaled(
    await render(W * 1.5, H * 1.5, p.pose(model), house.env),
    480,
    600,
    p.lift ? `brightness(${p.lift}) contrast(1.05) saturate(1.05)` : FILTER,
  );
  return [await file(`img/yore/${id}.webp`, c, 0.74, 32)];
}

// ------------------------------------------------------------------ the picture of the site
const OG = { house: 'safranbolu_konagi', az: -34, el: 17, time: 'dusk' as TimeId };
export async function makeOg(): Promise<Out[]> {
  const { house, model } = ready(OG.house, OG.time);
  await load(model, house.env);
  const safe = { x: 300 / 1200, y: 14 / 630, w: 600 / 1200, h: 470 / 630 };
  const pose = fit(between(model, 0.06), OG.az, OG.el, 600, 470, 630, 1);
  const c = scaled(await render(1800, 945, pose, house.env, { safe }), 1200, 630, FILTER);
  const g = c.getContext('2d')!;
  const shade = g.createLinearGradient(0, 430, 0, 630);
  shade.addColorStop(0, 'rgba(14,15,17,0)');
  shade.addColorStop(0.55, 'rgba(14,15,17,0.86)');
  g.fillStyle = shade;
  g.fillRect(0, 430, 1200, 200);
  wordmark(g, 'evtasarla', 600, 556, 84, 'center');
  g.font = "500 27px Asap, 'Segoe UI', sans-serif";
  g.fillStyle = '#cfc8bc';
  g.fillText((tr as Record<string, string>)['app.tagline'], 600, 601);
  return [await file('og-default.jpg', c, 0.86, 110), await emptyPlot()];
}
/** the not-found page: a walled plot with its gate, trees and well, and no house on it */
async function emptyPlot(): Promise<Out> {
  const { house } = ready('yoruk_evi', 'golden', 'spring');
  house.floors = [{ ...house.floors[0], rooms: [] }];
  const model = buildModel(house);
  await load(model, house.env);
  const pose = fit(model.bounds.plot, -30, 30, 960, 600, 600, 1.04);
  return file(
    'img/empty.webp',
    scaled(await render(960, 600, pose, house.env, { cutout: true }), 640, 400, FILTER),
    0.8,
    60,
  );
}
