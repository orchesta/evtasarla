import { expect, it } from 'vitest';
import { whose } from '../../app/i18n/whose.ts';

it('puts the right ending on a Turkish nickname', () => {
  for (const [name, end] of [
    ['Ayşe', 'nin'],
    ['Ali', 'nin'],
    ['ALİ', 'nin'],
    ['Can', 'ın'],
    ['Fatma', 'nın'],
    ['Oğuz', 'un'],
    ['Banu', 'nun'],
    ['Gül', 'ün'],
    ['Köylü', 'nün'],
    ['Mehmet', 'in'],
    ['Komşu Işık', 'ın'],
    ['Kâmil', 'in'],
    ['Ali61', 'in'],
    ['Memo 34', 'ün'],
    ['Usta 06', 'nın'],
    ['Efe10', 'un'],
    ['Efe 100', 'ün'],
    ['Efe2000', 'in'],
    ['Efe0', 'ın'],
    ['Zeynep :)', 'in'],
    ['TRT', 'nin'],
    ['🏠', 'nin'],
  ])
    expect(whose(name, 'tr')).toBe(`${name}'${end}`);
  expect(whose('Ayşe', 'en')).toBe("Ayşe's");
});
