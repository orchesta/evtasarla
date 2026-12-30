import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { ReadyHouse } from '../../app/core/model.ts';
import houses from '../../app/data/houses.json' with { type: 'json' };
import { posterOf } from '../../app/ui/starters.ts';
import { seed, seedId } from '../../server/seed.ts';
import { admin, call, fullHouse, jpeg, mk, publish, webp } from './helpers.ts';

const meta = (html: string, key: string) =>
  new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`).exec(html)?.[1];

describe('server rendered pages', () => {
  test('design page: tags, poster, name, author, province, embedded design, escaping, TR and EN', async () => {
    const env = await mk();
    const evil = `"><img src=x onerror=a()> & 'x' $& </script>`.slice(0, 40);
    const p = await publish(env, { house: fullHouse(evil), author: "<b>Ali</b> $' $`", lang: 'en' });
    const r = await call(env, 'GET', `/e/${p.id}`);
    expect(r.status).toBe(200);
    expect(r.text).not.toMatch(/<img src=x|<b>Ali/);
    expect(meta(r.text, 'og:title')).toMatch(/^See &lt;b&gt;Ali.* house, then design your own$/);
    expect(r.text).toContain('<html lang="en"');
    expect(meta(r.text, 'og:description')).toMatch(/^“&quot;&gt;&lt;img src=x.*, Karabük\./);
    expect(meta(r.text, 'twitter:card')).toBe('summary_large_image');
    expect(meta(r.text, 'og:image')).toBe('https://ev.example/og-default.jpg');
    expect([meta(r.text, 'og:image:width'), meta(r.text, 'og:image:height')]).toEqual(['1200', '630']);
    expect(meta(r.text, 'og:image:alt')).toBeTruthy();
    expect(r.text).toMatch(/<h1 class="ds-name">&quot;&gt;&lt;img/);
    // no poster yet: an empty frame of the same size, not another picture
    expect(r.text).toContain('<div class="ds-view"></div>');
    expect(r.text).toContain('<span>Built by &lt;b&gt;Ali');
    expect(r.text).toContain('<a href="/il/78?lang=en">Karabük</a>');
    expect(r.text).toContain(`href="/tasarla?remix=${p.id}&amp;lang=en"`);
    expect(r.text).toContain(`<link rel="canonical" href="https://ev.example/e/${p.id}">`);
    expect(r.text).toContain(`hreflang="tr" href="https://ev.example/e/${p.id}?lang=tr"`);
    expect(r.text.match(/<title>/g)).toHaveLength(1);
    expect(r.text.match(/<\/script>/g)).toHaveLength(1);
    const data = JSON.parse(/id="design">(.*?)<\/script>/s.exec(r.text)![1]);
    expect(data).toMatchObject({ id: p.id, name: evil.trim(), house: { name: evil.trim() } });
    expect(r.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(r.headers.get('set-cookie')).toBeNull();
    const tr = await call(env, 'GET', `/e/${p.id}?lang=tr&s=wa`);
    expect(meta(tr.text, 'og:title')).toMatch(/evini gör, sen de tasarla$/);
    expect(tr.text).toContain('<html lang="tr"');
    expect(tr.text).toContain(`<link rel="canonical" href="https://ev.example/e/${p.id}?lang=tr">`);
    await call(env, 'PUT', `/api/designs/${p.id}/image/thumb`, {
      key: p.editKey,
      raw: webp(768, 960),
      type: 'image/webp',
    });
    await call(env, 'PUT', `/api/designs/${p.id}/image/og`, { key: p.editKey, raw: jpeg() });
    const pics = await call(env, 'GET', `/e/${p.id}`);
    expect(pics.text).toMatch(
      new RegExp(`<div class="ds-view"><img src="/i/${p.id}/thumb-\\w+\\.webp" width="768" height="960" alt="`),
    );
    expect(meta(pics.text, 'og:image')).toMatch(new RegExp(`^https://ev.example/i/${p.id}/og-`));
  });

  test('missing and hidden designs', async () => {
    const env = await mk();
    const p = await publish(env, { house: fullHouse('Gizli Ev') });
    const nf = await call(env, 'GET', '/e/aaaaaaaaaa');
    expect(nf.status).toBe(404);
    expect(nf.text).toContain('noindex');
    expect((await call(env, 'GET', '/e/%3Cscript%3E')).status).toBe(404);
    await admin(env, 'POST', 'act', { action: 'hide', ids: [p.id] });
    const h = await call(env, 'GET', `/e/${p.id}`);
    expect(h.status).toBe(410);
    expect(h.text).not.toMatch(/Gizli Ev|Ayşe|id="design"/);
    expect(h.headers.get('cache-control')).toBe('no-store');
  });

  test('province pages', async () => {
    const env = await mk();
    const empty = await call(env, 'GET', '/il/35');
    expect(empty.status).toBe(200);
    expect(empty.text).toContain('<h1 class="ds-name">İzmir evleri</h1>');
    expect(empty.text).toContain(
      '<a class="btn btn-primary btn-big srv-btn" href="/tasarla?il=35">İzmir için ev kur</a>',
    );
    const p = await publish(env, { house: fullHouse('<Taş> Ev'), province: 35 });
    await call(env, 'PUT', `/api/designs/${p.id}/image/thumb`, {
      key: p.editKey,
      raw: webp(768, 960),
      type: 'image/webp',
    });
    await call(env, 'PUT', `/api/designs/${p.id}/image/og`, { key: p.editKey, raw: jpeg() });
    const r = await call(env, 'GET', '/il/35?lang=en');
    expect(r.text).toContain('<span>Aegean style</span>');
    expect(r.text).toContain(`<a href="/e/${p.id}?lang=en"><img src="/i/${p.id}/thumb-`);
    expect(r.text).toContain('alt="Picture of the house “&lt;Taş&gt; Ev”"');
    expect(r.text).not.toContain('<Taş>');
    expect(meta(r.text, 'og:image')).toContain(`/i/${p.id}/og-`);
    expect(r.text).toContain('<link rel="canonical" href="https://ev.example/il/35?lang=en">');
    for (const bad of ['0', '82', '035', 'x', '1e1'])
      expect((await call(env, 'GET', '/il/' + bad)).status, bad).toBe(404);
  });

  test('home and gallery in both languages; template without markers', async () => {
    const env = await mk();
    for (const path of ['/', '/galeri']) {
      const tr = await call(env, 'GET', path),
        en = await call(env, 'GET', path + '?lang=en');
      expect(tr.text).toContain('<html lang="tr"');
      expect(en.text).toContain('<html lang="en"');
      expect(meta(tr.text, 'og:title')).not.toBe(meta(en.text, 'og:title'));
      expect(meta(tr.text, 'og:locale')).toBe('tr_TR');
      expect(tr.text).toContain(`hreflang="en" href="https://ev.example${path}?lang=en"`);
    }
    const bare = await mk({
      assets: {
        fetch: async () =>
          new Response(
            '<!doctype html><html lang="tr"><head><title>evtasarla</title></head><body><div id="app"></div></body></html>',
          ),
      },
    });
    const r = await call(bare, 'GET', '/');
    expect(r.text.match(/<title>/g)).toHaveLength(1);
    expect(r.text).toMatch(/<div id="app"><style>[\s\S]*<main class="srv-page">/);
    expect((await call(await mk({ assets: undefined }), 'GET', '/')).text).toContain('og:title');
  });

  test('the first picture of the home page is another one in winter and around New Year, and all of them are there', async () => {
    const page = readFileSync('index.html', 'utf8'),
      pictures = async (date: string) => {
        const env = await mk({ assets: { fetch: async () => new Response(page) }, now: () => Date.parse(date) });
        return (await call(env, 'GET', '/')).text.match(/\/img\/hero\/[\w.-]+/g)!;
      };
    const plain = await pictures('2027-04-01T12:00:00Z'),
      winter = await pictures('2027-02-01T12:00:00Z'),
      festive = await pictures('2026-12-31T12:00:00Z');
    expect(plain).toHaveLength(4);
    expect(winter).toEqual(plain.map(x => x.replace('hero/', 'hero/kis-')));
    expect(festive).toEqual(plain.map(x => x.replace('hero/', 'hero/yilbasi-')));
    expect([...plain, ...winter, ...festive].filter(x => !existsSync('public' + x))).toEqual([]);
  });

  test('the pages that the app fills have a head of their own', async () => {
    const env = await mk(),
      seen = new Set<string>();
    for (const path of ['/tasarla', '/iller', '/koy-evim', '/hakkinda', '/kaynaklar', '/gizlilik'])
      for (const q of ['', '?lang=en']) {
        const r = await call(env, 'GET', path + q),
          title = /<title>(.*?)<\/title>/.exec(r.text)![1],
          desc = meta(r.text, 'description')!;
        expect(r.status, path + q).toBe(200);
        expect(title).toMatch(/^.{3,} · evtasarla$/);
        expect(desc.length).toBeGreaterThan(50);
        for (const text of [title, desc]) {
          expect(seen.has(text), text).toBe(false);
          seen.add(text);
        }
        expect(meta(r.text, 'og:title')).toBeTruthy();
        expect(meta(r.text, 'og:description')).toBe(desc);
        expect(meta(r.text, 'og:image')).toBe('https://ev.example/og-default.jpg');
        expect(meta(r.text, 'og:url')).toBe(`https://ev.example${path}${q}`);
        expect(r.text).toContain(`<link rel="canonical" href="https://ev.example${path}${q}">`);
        for (const [l, end] of [
          ['tr', ''],
          ['en', '?lang=en'],
          ['x-default', ''],
        ])
          expect(r.text).toContain(`hreflang="${l}" href="https://ev.example${path}${end}"`);
        expect(r.text).toContain(`<html lang="${q ? 'en' : 'tr'}"`);
        expect(r.text).not.toContain('noindex');
        expect(r.text).toMatch(/<main class="srv-text"><h1>[^<]+<\/h1><p>[^<]+<\/p>/);
        expect(r.headers.get('set-cookie')).toBeNull();
      }
  });

  test('what the app reads from the address of the editor does not make another page of it', async () => {
    const env = await mk(),
      plain = (await call(env, 'GET', '/tasarla')).text;
    for (const q of ['/', '?il=53', '?remix=aaaaaaaaaa', '?bos=1', '?il=999&x=%22%3E%3Cscript%3E'])
      expect((await call(env, 'GET', '/tasarla' + q)).text, q).toBe(plain);
    expect((await call(env, 'HEAD', '/tasarla')).status).toBe(200);
    expect((await call(env, 'POST', '/tasarla', { body: {} })).status).toBe(405);
  });

  test('an address that leads nowhere is a 404 in the words of the app', async () => {
    const env = await mk();
    for (const [path, title] of [
      ['/yok-boyle', 'Böyle bir sayfa yok · evtasarla'],
      ['/tasarla/x', 'Böyle bir sayfa yok · evtasarla'],
      ['/yok-boyle?lang=en', 'There&#39;s no such page · evtasarla'],
    ]) {
      const r = await call(env, 'GET', path);
      expect([r.status, /<title>(.*?)<\/title>/.exec(r.text)?.[1]], path).toEqual([404, title]);
      expect(r.text).toContain('<meta name="robots" content="noindex">');
      expect(r.text).not.toContain('rel="canonical"');
      expect(r.headers.get('cache-control')).toBe('no-store');
    }
    expect((await call(env, 'POST', '/yok-boyle', { body: {} })).status).toBe(405);
  });

  test('a starter house shows its shipped picture and is labelled as one', async () => {
    const env = await mk();
    const ready = (houses as unknown as ReadyHouse[])[0],
      id = seedId(ready.id);
    expect((await seed(env, [ready])).failed).toEqual([]);
    const r = await call(env, 'GET', `/e/${id}`);
    expect(r.text).toContain(`<img src="/img/ev/${ready.id}.webp"`);
    expect(r.text).toContain('<span>Başlangıç evi</span>');
    for (const h of houses) expect(posterOf({ id: seedId(h.id), thumb: null }), h.id).toBe(`/img/ev/${h.id}.webp`);
  });

  test('sitemap', async () => {
    const env = await mk();
    const p = await publish(env);
    const s = await call(env, 'GET', '/sitemap.xml');
    expect(s.text).toContain(`<loc>https://ev.example/e/${p.id}</loc>`);
    expect(s.text).toContain('<loc>https://ev.example/il/81</loc>');
  });
});
