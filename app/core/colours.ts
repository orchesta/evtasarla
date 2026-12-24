// Surface colours as they look on average in neutral light. Real limewash is chalky: never pure white or neon.
import type { ColourId, WoodId } from './model.ts';

export const COLOURS: Record<ColourId, string> = {
  beyaz: '#e6e2d6', // lime white
  krem: '#d9c393', // straw lime
  asi: '#a9604b', // red ochre
  gul: '#c2938a', // faded rose
  civit: '#849fbd', // laundry-blue (indigo) lime
  yesil: '#a2b299', // sage
  toprak: '#aa8a66', // earth lime
  bal: '#cca064', // honey
};

export interface WoodColours {
  frame: string;
  joinery: string;
  shutter: string;
  rail: string;
}
export const WOODS: Record<WoodId, WoodColours> = {
  koyu: { frame: '#4a3428', joinery: '#5a3e2e', shutter: '#4e3729', rail: '#533a2b' },
  mese: { frame: '#846041', joinery: '#96714d', shutter: '#886544', rail: '#8b6846' },
  asi: { frame: '#763829', joinery: '#88422f', shutter: '#7c3a29', rail: '#7e3d2c' },
  mavi: { frame: '#47667d', joinery: '#5b829c', shutter: '#4f748e', rail: '#547890' },
  yesil: { frame: '#526952', joinery: '#677f62', shutter: '#5a7357', rail: '#5d755a' },
};

export type Rgb = [number, number, number];

const byte = (c: number) => (c <= 0 ? 0 : c >= 255 ? 255 : Math.round(c));

/** '#rrggbb' -> sRGB components 0..255 */
export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHex(r: number, g: number, b: number): string {
  return '#' + ((1 << 24) | (byte(r) << 16) | (byte(g) << 8) | byte(b)).toString(16).slice(1);
}
/** blend in sRGB: t = 0 gives a, 1 gives b */
export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a),
    y = hexToRgb(b);
  return rgbToHex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t);
}
/** multiply brightness: k < 1 darker, k > 1 lighter */
export function shade(hex: string, k: number): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r * k, g * k, b * k);
}
export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
