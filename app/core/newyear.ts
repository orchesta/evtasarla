// The days around New Year, by the date in Turkey: snow on the home page and on new houses, a greeting on the picture.
// Pure and small: the first screen, the editor and the server ask it.

/** the year that is greeted, from 20 December to 6 January; otherwise null */
export function newYear(s = Date.now() / 1000): number | null {
  const d = new Date((s + 3 * 3600) * 1000),
    on = (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  return on >= 1220 ? d.getUTCFullYear() + 1 : on <= 106 ? d.getUTCFullYear() : null;
}
/** the first screen's photographs of these days begin with this */
export const NEW_YEAR_PICTURE = 'yilbasi-';
