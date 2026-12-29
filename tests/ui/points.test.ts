import { describe, expect, it } from 'vitest';
import type { LeagueRow } from '../../app/api/types.ts';
import { housesToPass, pointDigits, pointsOf } from '../../app/ui/points.ts';

const rows = (...scores: number[]): LeagueRow[] =>
  scores.map((score, i) => ({ province: i + 1, designs: 1, score, best: null }));
const shown = (...scores: number[]) => rows(...scores).map((r, _, all) => pointsOf(r, all));

describe('points of the league', () => {
  it('writes as few decimals as keep different points apart', () => {
    expect(shown(20, 7.94, 3)).toEqual([20, 8, 3]);
    expect(shown(4.1, 3.9, 1)).toEqual([4.1, 3.9, 1]);
    // December 2026: six provinces that all read "4"
    expect(shown(4.06, 4.06, 3.95, 3.93, 3.79, 3.75, 1)).toEqual([4.06, 4.06, 3.95, 3.93, 3.79, 3.75, 1]);
    expect([pointDigits([]), pointDigits(rows(4.06)), pointDigits(rows(4.06, 4.06))]).toEqual([0, 0, 0]);
  });

  it('says how many houses are missing for the next place', () => {
    const need = (mine: number, above: number, designs = 1) => {
      const [a, m] = rows(above, mine);
      return housesToPass({ ...m, designs }, a);
    };
    expect([need(3.93, 3.95), need(3, 4), need(3.32, 4.32), need(1, 4.06)]).toEqual([1, 2, 2, 4]);
    expect(need(5, 9, 18)).toBe(0);
  });
});
