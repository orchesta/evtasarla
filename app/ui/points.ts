import type { LeagueRow } from '../api/types.ts';

const rounded = (score: number, digits: number) => Math.round(score * 10 ** digits) / 10 ** digits;
/** as few decimals as keep provinces with different points apart; the server gives two */
export function pointDigits(rows: LeagueRow[]): number {
  const same = (digits: number) =>
    rows.some((r, i) => {
      const next = rows[i + 1];
      return next && next.score !== r.score && rounded(next.score, digits) === rounded(r.score, digits);
    });
  return [0, 1].find(digits => !same(digits)) ?? 2;
}
export const pointsOf = (row: LeagueRow, rows: LeagueRow[]): number => rounded(row.score, pointDigits(rows));
/** how many more houses pass the province above, 0 = not with houses alone: a fresh one brings one point and only 20 count */
export function housesToPass(mine: LeagueRow, above: LeagueRow): number {
  const more = Math.floor((Math.round(above.score * 100) - Math.round(mine.score * 100)) / 100) + 1;
  return mine.designs + more <= 20 ? more : 0;
}
