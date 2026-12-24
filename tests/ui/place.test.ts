import { describe, expect, it } from 'vitest';
import { findProvinces, PROVINCES, place, provinceName, setPlace } from '../../app/state/place.ts';

const names = (text: string) => findProvinces(text).map(p => p.name);

describe('provinces', () => {
  it('finds without Turkish marks or case', () => {
    expect(names('sanli')).toEqual(['Şanlıurfa']);
    expect(names('ŞANLI')).toEqual(['Şanlıurfa']);
    expect(names('igdir')).toEqual(['Iğdır']);
    expect(names(' istanbul ')).toEqual(['İstanbul']);
    expect(names('zzz')).toEqual([]);
  });

  it('lists all 81 in the order of the Turkish alphabet', () => {
    const all = names('');
    expect(all.length).toBe(81);
    expect(PROVINCES.length).toBe(81);
    expect(all.indexOf('Çanakkale')).toBeLessThan(all.indexOf('Denizli'));
    expect(all.indexOf('Iğdır')).toBeLessThan(all.indexOf('İstanbul'));
    expect(all.indexOf('Sivas')).toBeLessThan(all.indexOf('Şanlıurfa'));
  });

  it('names a plate and takes only real ones', () => {
    expect(provinceName(37)).toBe('Kastamonu');
    expect(provinceName(null)).toBe('');
    setPlace(34);
    expect(place.value).toBe(34);
    setPlace(null);
    expect(place.value).toBeNull();
  });
});
