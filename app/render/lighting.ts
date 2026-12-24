// Lighting recipe: 5 times of day x 4 seasons. Colours are sRGB hex; the sun's azimuth is 0 from the street (south), + from the east.
import type { SeasonId, TimeId } from '../core/model.ts';

export interface Light {
  az: number;
  el: number;
  sun: string;
  sunI: number;
  hemiSky: string;
  hemiGround: string;
  hemiI: number;
  exposure: number;
  /** backdrop */
  skyTop: string;
  skyHorizon: string;
  skyBottom: string;
  halo: string;
  /** what windows and water mirror */
  mirrorTop: string;
  mirrorHorizon: string;
  /** 0 day .. 1 night: lamps, windows, stars */
  night: number;
}
const BASE: Record<TimeId, Light> = {
  dawn: {
    az: 58,
    el: 17,
    sun: '#ffd8c0',
    sunI: 3.3,
    hemiSky: '#bcc9ec',
    hemiGround: '#80705f',
    hemiI: 2.1,
    exposure: 1.12,
    skyTop: '#1a2233',
    skyHorizon: '#3a3540',
    skyBottom: '#15161b',
    halo: '#4a3130',
    mirrorTop: '#7288b8',
    mirrorHorizon: '#f0c2ac',
    night: 0.18,
  },
  day: {
    az: 34,
    el: 46,
    sun: '#fff3e2',
    sunI: 3.6,
    hemiSky: '#d2e1f6',
    hemiGround: '#9a8a74',
    hemiI: 2.0,
    exposure: 1.04,
    skyTop: '#26353f',
    skyHorizon: '#3d4a51',
    skyBottom: '#1b2125',
    halo: '#2f393c',
    mirrorTop: '#5f8fc4',
    mirrorHorizon: '#d9e4e6',
    night: 0,
  },
  golden: {
    az: -46,
    el: 27,
    sun: '#ffdbb0',
    sunI: 4.0,
    hemiSky: '#c2cbe2',
    hemiGround: '#8f7a62',
    hemiI: 1.9,
    exposure: 1.06,
    skyTop: '#151b21',
    skyHorizon: '#23282c',
    skyBottom: '#101316',
    halo: '#33271e',
    mirrorTop: '#6d82b2',
    mirrorHorizon: '#f6cf9c',
    night: 0.06,
  },
  dusk: {
    az: -66,
    el: 12,
    sun: '#ffa67c',
    sunI: 2.3,
    hemiSky: '#a0abdc',
    hemiGround: '#5e5058',
    hemiI: 2.1,
    exposure: 1.12,
    skyTop: '#131830',
    skyHorizon: '#33283a',
    skyBottom: '#0f0f16',
    halo: '#46261f',
    mirrorTop: '#3c4478',
    mirrorHorizon: '#d58c74',
    night: 0.7,
  },
  night: {
    az: -34,
    el: 44,
    sun: '#a9c0ff',
    sunI: 1.15,
    hemiSky: '#5870b0',
    hemiGround: '#2b2934',
    hemiI: 1.5,
    exposure: 1.15,
    skyTop: '#070b18',
    skyHorizon: '#121b33',
    skyBottom: '#07080d',
    halo: '#101830',
    mirrorTop: '#141d3a',
    mirrorHorizon: '#32436e',
    night: 1,
  },
};
export interface SeasonMod {
  elev: number;
  sunMul: string;
  sunIMul: number;
  skyMix: string;
  skyAmount: number;
  ground: string;
  /** two colours deciduous leaves vary between (linear multipliers); leaves = false: bare */
  leafA: [number, number, number];
  leafB: [number, number, number];
  leaves: boolean;
  bloom: boolean;
  grass: [number, number, number];
  snow: number;
  wet: number;
}
export const SEASON: Record<SeasonId, SeasonMod> = {
  spring: {
    elev: 0,
    sunMul: '#ffffff',
    sunIMul: 1,
    skyMix: '#bfe0e8',
    skyAmount: 0.06,
    ground: '#85764f',
    leafA: [1.1, 1.2, 0.8],
    leafB: [1.35, 1.35, 0.75],
    leaves: true,
    bloom: true,
    grass: [0.95, 1.18, 0.8],
    snow: 0,
    wet: 0,
  },
  summer: {
    elev: 8,
    sunMul: '#fff6e6',
    sunIMul: 1.05,
    skyMix: '#ffffff',
    skyAmount: 0,
    ground: '#94795a',
    leafA: [0.95, 1, 0.9],
    leafB: [1.15, 1.08, 0.8],
    leaves: true,
    bloom: false,
    grass: [1.12, 1.02, 0.8],
    snow: 0,
    wet: 0,
  },
  autumn: {
    elev: -6,
    sunMul: '#ffe8c8',
    sunIMul: 0.97,
    skyMix: '#d6b48c',
    skyAmount: 0.12,
    ground: '#8a6440',
    leafA: [3.1, 1.75, 0.35],
    leafB: [2.9, 0.62, 0.22],
    leaves: true,
    bloom: false,
    grass: [1.4, 1.02, 0.62],
    snow: 0,
    wet: 0.22,
  },
  winter: {
    elev: -12,
    sunMul: '#eef1ff',
    sunIMul: 0.86,
    skyMix: '#c9d2de',
    skyAmount: 0.18,
    ground: '#c4c9d1',
    leafA: [1, 1, 1],
    leafB: [1, 1, 1],
    leaves: false,
    bloom: false,
    grass: [1.1, 0.95, 0.75],
    snow: 0.95,
    wet: 0,
  },
};
function mixHex(a: string, b: string, t: number, multiply = false): string {
  const p = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)),
    x = p(a),
    y = p(b);
  return (
    '#' +
    x
      .map((v, i) =>
        Math.round(multiply ? (v * y[i]) / 255 : v + (y[i] - v) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
export function recipe(time: TimeId, season: SeasonId): { light: Light; season: SeasonMod } {
  const b = BASE[time],
    s = SEASON[season],
    k = s.skyAmount * (1 - b.night);
  return {
    season: s,
    light: {
      ...b,
      el: Math.max(7, b.el + (time === 'night' ? 0 : s.elev * (b.el / 46))),
      sun: mixHex(b.sun, s.sunMul, 0, true),
      sunI: b.sunI * s.sunIMul,
      hemiGround: mixHex(b.hemiGround, s.ground, 0.5 * (1 - b.night)),
      skyTop: mixHex(b.skyTop, s.skyMix, k),
      skyHorizon: mixHex(b.skyHorizon, s.skyMix, k),
    },
  };
}
