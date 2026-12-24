import { expect, test } from 'vitest';
import updates from '../../app/data/updates.json' with { type: 'json' };
import pack from '../../package.json' with { type: 'json' };

const number = (v: string) => v.split('.').reduce((n, part) => n * 1000 + Number(part), 0);

test('the list of updates begins with the version of the site and goes back in time', () => {
  expect(updates[0].version).toBe(pack.version);
  for (const [i, u] of updates.entries()) {
    expect(u.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(new Date(`${u.date}T12:00:00Z`).toISOString().slice(0, 10)).toBe(u.date);
    expect(u.items.length).toBeGreaterThan(0);
    for (const item of u.items) expect(item.tr.trim() && item.en.trim()).toBeTruthy();
    if (i) {
      expect(number(u.version)).toBeLessThan(number(updates[i - 1].version));
      expect(u.date <= updates[i - 1].date).toBe(true);
    }
  }
});
