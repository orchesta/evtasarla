import { afterEach, describe, expect, it, vi } from 'vitest';
import { findProvinces, homeSeed, PROVINCES, place, provinceName, setPlace } from '../../app/state/place.ts';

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

describe('the house of the first screen', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('stays the same until it is asked for anew', () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => stored.set(k, v),
    });
    const first = homeSeed();
    expect(first).toBeGreaterThan(0);
    expect(homeSeed()).toBe(first);
    const second = homeSeed(true);
    expect(second).not.toBe(first);
    expect(homeSeed()).toBe(second);
  });

  it('is not the same for everybody whose browser blocks storage', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    const first = homeSeed(true);
    expect(homeSeed()).toBe(first);
    expect(homeSeed(true)).not.toBe(first);
  });
});
