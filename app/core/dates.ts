// What the date in Turkey changes: snow on the home page through the winter; around New Year also a tree, more snow on new
// houses and a greeting on the picture. Pure and small: the first screen, the editor and the server ask it.

/** in the calendar of Turkey, UTC+3 all year: 20 December is 1220 */
const dayOf = (s: number): [year: number, day: number] => {
  const d = new Date((s + 3 * 3600) * 1000);
  return [d.getUTCFullYear(), (d.getUTCMonth() + 1) * 100 + d.getUTCDate()];
};

/** the year that is greeted, from 20 December to 6 January; otherwise null */
export function newYear(s = Date.now() / 1000): number | null {
  const [year, day] = dayOf(s);
  return day >= 1220 ? year + 1 : day <= 106 ? year : null;
}

/** how the first screen is dressed; its photographs (public/img/hero) begin with this */
export type Dress = 'yilbasi-' | 'kis-' | '';
export function dressOf(s = Date.now() / 1000): Dress {
  if (newYear(s)) return 'yilbasi-';
  const [, day] = dayOf(s);
  return day >= 1201 || day < 301 ? 'kis-' : '';
}
