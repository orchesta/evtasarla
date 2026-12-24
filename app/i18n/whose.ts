// "Ayşe'nin", "Can'ın", "Ali61'in": a nickname with the ending that says whose it is.
import type { Lang } from './index.ts';

/** how the last digits are read, only the end of the word counts */
const ONES = ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'],
  TENS = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
function read(digits: string): string {
  const n = digits.replace(/^0+(?=.)/, '');
  if (!n.endsWith('0')) return ONES[Number(n.at(-1))];
  if (n === '0') return ONES[0];
  if (!n.endsWith('00')) return TENS[Number(n.at(-2))];
  return n.endsWith('000') ? 'bin' : 'yüz';
}
const ENDING: Record<string, string> = { a: 'ın', ı: 'ın', e: 'in', i: 'in', o: 'un', u: 'un', ö: 'ün', ü: 'ün' };

export function whose(name: string, lang: Lang): string {
  if (lang === 'en') return `${name}'s`;
  const heard = name
    .toLocaleLowerCase('tr')
    .replace(/[^\p{L}\d]+$/u, '') // smileys and dots at the end are not read
    .replace(/\d+$/, read)
    .replace(/[âàá]/g, 'a')
    .replace(/[îíì]/g, 'i')
    .replace(/[ûúù]/g, 'u')
    .replace(/[éèê]/g, 'e');
  const vowel = heard.match(/[aıeioöuü](?=[^aıeioöuü]*$)/)?.[0];
  // letters without a vowel are spelled out, and their names end in e: "TRT'nin"
  if (!vowel) return `${name}'nin`;
  return `${name}'${heard.endsWith(vowel) ? 'n' : ''}${ENDING[vowel]}`;
}
