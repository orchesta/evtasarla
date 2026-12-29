import { expect, it } from 'vitest';
import { setLang } from '../../app/i18n/index.ts';
import { averageText } from '../../app/ui/rating.ts';

it('counts the first teas and gives an average from the third on', async () => {
  await setLang('tr', false);
  expect(averageText({ count: 0, avg: null })).toBe('Henüz çay bekliyor');
  expect(averageText({ count: 1, avg: 5 })).toBe('1 kişi çay verdi');
  expect(averageText({ count: 2, avg: 4.5 })).toBe('2 kişi çay verdi');
  expect(averageText({ count: 3, avg: 4.3 })).toBe('4,3 çay · 3 kişi');
});
