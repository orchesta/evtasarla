import { beforeAll, describe, expect, it } from 'vitest';
import { setLang } from '../../app/i18n/index.ts';
import { message, shortAddress, sourced, targets } from '../../app/share/links.ts';

const design = 'https://evtasarla.example/e/abcde12345';
beforeAll(() => setLang('tr', false));

describe('share links', () => {
  it('marks the source and the revision only on design pages', () => {
    expect(sourced(design, 'wa', 17)).toBe(design + '?s=wa&v=17');
    expect(sourced(design + '?lang=en&s=cp', 'x')).toBe(design + '?lang=en&s=x');
    expect(sourced('https://evtasarla.example/il/35', 'wa', 17)).toBe('https://evtasarla.example/il/35');
  });
  it('picks the message that fits', () => {
    const say = (d: Partial<Parameters<typeof message>[0]>) => message({ url: design, name: 'Dutlu Ev', ...d }, 'L');
    expect(say({ author: 'Ayşe' })).toBe("Ayşe'nin evini gör, sen de tasarla: L");
    expect(say({ author: 'Oğuz' })).toBe("Oğuz'un evini gör, sen de tasarla: L");
    expect(say({ author: '' })).toBe('Bu evi gör, sen de tasarla: “Dutlu Ev” L');
    expect(say({ url: 'https://evtasarla.example/tasarla#d=1.abc' })).toContain('Daha bitmedi');
    expect(say({ url: 'https://evtasarla.example/galeri' })).toContain('yer buldum');
    expect(say({ text: 'Lige bak: {url}' })).toBe('Lige bak: L');
  });
  it('keeps the address apart from the words where the service wants that', () => {
    const t = targets({ url: design, name: 'Dutlu Ev', author: 'Can $&' }, 3);
    expect(decodeURIComponent(t.tg.split('&text=')[1])).toBe("Can $&'ın evini gör, sen de tasarla");
    expect(decodeURIComponent(t.wa)).toContain(design + '?s=wa&v=3');
  });
  it('writes a short address', () => {
    expect(shortAddress(design)).toBe('evtasarla.example/e/abcde12345');
    expect(shortAddress('https://evtasarla.example/tasarla#d=1.abc')).toBe('evtasarla.example');
  });
});
