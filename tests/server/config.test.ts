import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { configure, problems, warnings } from '../../server/config.ts';

const good = {
  SECRET: 'x'.repeat(32),
  PUBLIC_ORIGIN: 'https://ev.example',
  DATABASE_URL: 'postgres://a:b@db/ev',
  S3_REGION: 'eu',
  S3_ACCESS_KEY_ID: 'id',
  S3_SECRET_ACCESS_KEY: 'secret',
  S3_BUCKET_IMAGES: 'pictures',
  S3_BUCKET_PHOTOS: 'photos',
  TURNSTILE_SITEKEY: 'site',
  TURNSTILE_SECRET: 'secret',
  ACCESS_TEAM: 'https://team.cloudflareaccess.com',
  ACCESS_AUD: 'aud',
  PROXY_IP_HEADER: 'cf-connecting-ip',
};

describe('settings of a production server', () => {
  test('complete ones start without a word', () => {
    expect([problems(good), warnings(good)]).toEqual([[], []]);
  });
  test('each missing or wrong one stops the start and is named', () => {
    for (const [name, value] of [
      ['SECRET', 'short'],
      ['PUBLIC_ORIGIN', 'ev.example'],
      ['DATABASE_URL', ''],
      ['S3_BUCKET_IMAGES', ''],
      ['S3_BUCKET_PHOTOS', 'pictures'],
      ['TURNSTILE_SITEKEY', ''],
      ['ACCESS_TEAM', 'team'],
    ]) {
      const found = problems({ ...good, [name]: value });
      expect(found, name).toHaveLength(1);
      expect(found[0]).toContain(name);
    }
  });
  test('a database is enough', () => {
    expect(problems({ DATABASE_URL: good.DATABASE_URL })).toEqual([]);
  });
  test('open doors are only warned about', () => {
    const open = { ...good, TURNSTILE_SITEKEY: '', TURNSTILE_SECRET: '', ACCESS_TEAM: '', ACCESS_AUD: '' };
    expect(problems(open)).toEqual([]);
    expect(warnings(open)).toHaveLength(2);
  });
  test('without settings pictures, photos and the key stay in the data folder, also after a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'evt-config-')),
      picture = new Uint8Array([1, 2, 3]);
    try {
      const first = await configure({ DATA_DIR: dir });
      await first.env.images.put('a.webp', picture, 'image/webp');
      expect(first.env.photos).toBeDefined();
      expect(first.env.SECRET).toMatch(/^[0-9a-f]{64}$/);
      await first.close();
      const second = await configure({ DATA_DIR: dir });
      expect(second.env.SECRET).toBe(first.env.SECRET);
      expect(await second.env.images.get('a.webp')).toBeTruthy();
      await second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });
});
