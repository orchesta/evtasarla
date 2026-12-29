// The whole round with a production build and its own community server: build, publish, rate, remix, league,
// edit, delete, moderate, and the link that carries the house. Everything lives in a temporary folder.
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Design } from '../../app/api/types.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const ADMIN = { name: 'e2e', password: 'e2e-password-0123456789' };
const folder = mkdtempSync(join(tmpdir(), 'evtasarla-e2e-'));
let base = '',
  server: ChildProcess,
  browser: Browser;
const errors: string[] = [];

const freePort = () =>
  new Promise<number>(done => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as { port: number };
      s.close(() => done(port));
    });
  });

beforeAll(async () => {
  await build({ root, logLevel: 'error', build: { outDir: join(folder, 'dist'), emptyOutDir: true } });
  const port = await freePort();
  base = `http://localhost:${port}`;
  server = spawn(process.execPath, ['server/main.ts'], {
    cwd: root,
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: join(folder, 'data'),
      STATIC_DIR: join(folder, 'dist'),
      SECRET: 'e2e-secret-0123456789abcdef',
      DEV_ADMIN: `${ADMIN.name}:${ADMIN.password}`,
      ANTHROPIC_API_KEY: '',
    },
  });
  for (
    let i = 0;
    !(await fetch(base + '/api/health').then(
      r => r.ok,
      () => false,
    ));
    i++
  ) {
    if (i > 100) throw new Error('the server did not start');
    await new Promise(r => setTimeout(r, 200));
  }
  browser = await chromium.launch({
    args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])],
  });
});

afterAll(async () => {
  await browser?.close();
  if (server && server.exitCode === null) {
    const gone = new Promise(done => server.once('exit', done));
    server.kill();
    await gone;
  }
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/** a phone with its own storage, so its own device */
async function visitor(): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width: 360, height: 640 },
    isMobile: true,
    hasTouch: true,
    locale: 'tr-TR',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (/Content Security Policy/i.test(m.text())) errors.push(m.text());
  });
  return { page, context };
}

const api = async (id: string) =>
  ((await (await fetch(`${base}/api/designs/${id}`)).json()) as { design: Design }).design;
let session = '';
const send = (path: string, body: unknown) =>
  fetch(`${base}/api/admin/${path}`, {
    method: 'POST',
    headers: { origin: base, cookie: session, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
async function admin(path: string, body: unknown = {}): Promise<Response> {
  if (!session) {
    const cookies = (await send('login', ADMIN)).headers.getSetCookie();
    expect(cookies.map(c => c.split('=')[0])).toEqual(['yonetim', 'yonetim-known']); // each in a header of its own
    session = cookies[0].split(';')[0];
  }
  return send(path, body);
}
const submit = (p: Page) => p.locator('dialog[open] .sh-submit button').click();
const newest = (p: Page) =>
  p.evaluate(() => (JSON.parse(localStorage.getItem('evtasarla.mine')!) as { id: string }[])[0].id);
const pageWidth = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth);

/** the house in the editor as this browser keeps it */
const kept = (p: Page) =>
  p.evaluate(() =>
    Object.keys(localStorage)
      .filter(k => k.startsWith('evtasarla.draft.'))
      .map(k => JSON.stringify(JSON.parse(localStorage.getItem(k)!).house)),
  );
/** another colour, the first thing the editor offers */
const recolour = (p: Page) => p.locator('.ed-card-colour[aria-checked=false]').first().click();

/** from the editor to the sheet that says the house is out */
async function publish(p: Page, nickname: string): Promise<string> {
  await p.locator('.ed-publish').click();
  await p.locator('dialog[open] input[autocomplete=nickname]').fill(nickname);
  await submit(p);
  await p.locator('.sh-success').waitFor({ timeout: 40_000 });
  return newest(p);
}

describe('the round', () => {
  let owner: Awaited<ReturnType<typeof visitor>>, friend: Awaited<ReturnType<typeof visitor>>;
  let first = '',
    remix = '';

  it('asks for a change before a ready house is published, and leaves it as it is', async () => {
    const { page: p, context } = await visitor();
    await p.goto('/tasarla?ev=kula_hayatli');
    await p.locator('.ed-publish').click();
    const back = p.locator('.sh-need button');
    await back.click({ trial: true });
    const before = await kept(p);
    await p.locator('dialog[open] input[autocomplete=nickname]').fill('Komşu');
    await submit(p);
    expect(await back.evaluate(b => b === document.activeElement)).toBe(true);
    await back.click();
    await p.locator('dialog[open]').waitFor({ state: 'detached' });
    expect(await kept(p)).toEqual(before);
    await recolour(p);
    await p.locator('.ed-publish').click();
    expect(await p.locator('dialog[open] input[autocomplete=nickname]').inputValue()).toBe('Komşu');
    expect(await back.count()).toBe(0);
    await context.close();
  });

  it('publishes the random house of a province as it came, with its pictures', async () => {
    owner = await visitor();
    const p = owner.page;
    await p.goto('/tasarla?il=35');
    await p.locator('.ed-publish').click();
    await p.locator('dialog[open] .sh-submit button').click({ trial: true });
    expect(await p.locator('.sh-need').count()).toBe(0);
    await p.keyboard.press('Escape');
    await p.locator('dialog[open]').waitFor({ state: 'detached' });
    first = await publish(p, 'Hatice Teyze');
    const share = await p.locator('.sh-row a').first().getAttribute('href');
    expect(decodeURIComponent(share!)).toContain(`${base}/e/${first}?s=wa`);
    expect(decodeURIComponent(share!)).toContain("Hatice Teyze'nin evini gör, sen de tasarla");
    // the plain photo, in both file types
    await p.locator('.sh-media button').first().click();
    const save = p.locator('.sh-view[open] a[download]');
    await save.nth(1).waitFor({ timeout: 40_000 });
    for (const [i, end] of ['jpg', 'png'].entries()) {
      const [file] = await Promise.all([p.waitForEvent('download'), save.nth(i).click()]);
      expect(file.suggestedFilename()).toMatch(new RegExp(`^evtasarla-[a-z0-9-]+\\.${end}$`));
    }
    expect(await p.locator('.sh-view[open] .sheet-body').evaluate(b => b.scrollWidth - b.clientWidth)).toBe(0);
    const d = await api(first);
    expect(d).toMatchObject({ author: 'Hatice Teyze', province: 35 });
    expect(d.thumb).toBeTruthy();
    expect(d.og).toBeTruthy();
  });

  it('publishes the house of the first screen as it is, and shows another one there afterwards', async () => {
    const { page: p, context } = await visitor();
    const seed = () => p.evaluate(() => localStorage.getItem('evtasarla.home-seed'));
    await p.addInitScript(() => localStorage.setItem('evtasarla.province', '25'));
    await p.goto('/');
    await expect.poll(seed).toBeTruthy();
    const before = await seed();
    await p.locator('.hm-start').click();
    await p.waitForURL(/\/tasarla$/);
    const id = await publish(p, 'Dadaş');
    expect((await api(id)).province).toBe(25);
    expect(await seed()).not.toBe(before);
    await context.close();
  });

  it('lets a second visitor rate it and publish a remix', async () => {
    friend = await visitor();
    const p = friend.page;
    await p.goto(`/e/${first}?s=wa`);
    await p.getByRole('radio').nth(3).click({ force: true });
    await expect.poll(async () => (await api(first)).rating, { timeout: 10_000 }).toEqual({ count: 1, avg: 4 });
    // the name next to the tea: asked after it, with a region instead of a province
    await p.locator('.ds-name-form input').fill('Komşu Ali');
    await p.locator('.ds-name-form .ui-pick').click();
    await p.locator('dialog[open] .ui-regions button', { hasText: 'Karadeniz' }).click();
    await p.locator('.ds-name-form [type=submit]').click();
    await p.locator('.ds-teas li', { hasText: 'Komşu Ali (Karadeniz)' }).waitFor();
    await p.locator('.ds-named').waitFor();
    expect(await pageWidth(p)).toBe(360);
    await p.locator('.ds-remix').click();
    await p.waitForURL(/\/tasarla$/);
    // somebody else's house as it is would be a copy
    await p.locator('.ed-publish').click();
    await p.locator('.sh-need button').click();
    await p.locator('dialog[open]').waitFor({ state: 'detached' });
    await recolour(p);
    remix = await publish(p, 'Komşu Ali');
    const d = await api(remix);
    expect(d.remixOf).toBe(first);
    expect(d.name).not.toBe((await api(first)).name);
  });

  it('shows whoever has published a house next to their tea without asking', async () => {
    const p = owner.page;
    await p.goto(`/e/${remix}`);
    await p.getByRole('radio').nth(4).click({ force: true });
    await p.locator('.ds-teas li', { hasText: 'Hatice Teyze (İzmir)' }).waitFor();
    expect(await p.locator('.ds-name-form').count()).toBe(0);
    // taken away once, it is not put back by the next tea
    await p.locator('.ds-named button').click();
    await p.locator('.ds-name-form .btn-quiet').click();
    await p.locator('.ds-teas').waitFor({ state: 'detached' });
    await p.getByRole('radio').nth(3).click({ force: true });
    await expect.poll(async () => (await api(remix)).rating.avg, { timeout: 10_000 }).toBe(4);
    await p.waitForTimeout(500);
    expect(await p.locator('.ds-teas, .ds-name-form').count()).toBe(0);
  });

  it('counts the first teas on the card in the gallery', async () => {
    const p = friend.page;
    await p.goto('/galeri');
    const line = p.locator(`a.house-card[href="/e/${remix}"] .ui-card-tea`);
    await line.waitFor();
    expect(await line.innerText()).toBe('1 kişi çay verdi');
  });

  it('shows both on the province page and in the league', async () => {
    const p = friend.page;
    expect((await admin('league')).ok).toBe(true);
    await p.goto('/il/35');
    for (const name of ['Hatice Teyze', 'Komşu Ali']) await p.getByText(name).first().waitFor();
    await p.goto('/iller');
    await p.getByRole('table').getByText('İzmir').waitFor();
  });

  it('shows the result of the last month while the new one is nearly empty', async () => {
    const { page: p, context } = await visitor();
    const row = (province: number, score: number) => ({ province, designs: 1, score, best: null });
    await p.route('**/api/league', r =>
      r.fulfill({
        json: {
          month: '2027-01',
          updated: null,
          rows: [],
          previous: { month: '2026-12', rows: [row(34, 4.06), row(48, 3.93), row(16, 3.91), row(45, 1)] },
        },
      }),
    );
    await p.goto('/iller');
    await p.getByText('Ocak 2027 yarışı başladı').waitFor();
    await p.getByRole('heading', { name: 'Geçen ayın sonucu: Aralık 2026' }).waitFor();
    expect(await p.locator('.lg-points').allInnerTexts()).toEqual(['4,06', '3,93', '3,91', '1,00']);
    await p.getByRole('button', { name: 'Tabloyu paylaş' }).waitFor();
    expect(await pageWidth(p)).toBe(360);
    await context.close();
  });

  it('counts what came from an advertisement on its own', async () => {
    const { page: p, context } = await visitor();
    await p.goto('/tasarla?il=53&utm_source=google');
    await p.waitForURL(/\/tasarla$/);
    await recolour(p);
    await publish(p, 'Laz Emine');
    const stats = async () =>
      (await (await fetch(`${base}/api/admin/stats`, { headers: { cookie: session } })).json()) as {
        days: { from: unknown }[];
      };
    await expect
      .poll(async () => (await stats()).days[0].from, { timeout: 10_000 })
      .toEqual([{ source: 'google', counts: { land: 1, first_change: 1, publish_ok: 1 } }]);
    await context.close();
  });

  it('answers 404 for an address that leads nowhere, and shows the page that says so', async () => {
    for (const path of ['/', '/tasarla', '/galeri', '/iller', '/evlerim', '/evlerim/', '/koy-evim', '/hakkinda'])
      expect((await fetch(base + path)).status, path).toBe(200);
    for (const path of ['/kaynaklar', '/gizlilik', '/il/53', `/e/${first}`, '/yonetim'])
      expect((await fetch(base + path)).status, path).toBe(200);
    const { page: p, context } = await visitor();
    expect((await p.goto('/yok-boyle'))!.status()).toBe(404);
    await p.locator('.ms-plot').waitFor();
    expect(await p.title()).toBe('Böyle bir sayfa yok · evtasarla');
    await context.close();
  });

  it('never cuts the name of the site in the bar of a narrow phone', async () => {
    const p = owner.page;
    /** what of the bar is only partly visible */
    const cut = () =>
      p.evaluate(() => {
        const box = document.querySelector('.ed-brand')!.getBoundingClientRect();
        return [...document.querySelectorAll('.ed-brand > *')].filter(x => {
          const r = x.getBoundingClientRect(),
            seen = r.width > 0 && r.top < box.bottom - 1;
          return seen && (r.right > box.right + 0.5 || r.bottom > box.bottom + 1);
        }).length;
      });
    for (const lang of ['en', 'tr'])
      for (const width of [320, 360]) {
        await p.setViewportSize({ width, height: 640 });
        await p.goto(`/e/${first}?lang=${lang}`);
        await p.locator('.ds-actions button', { hasText: /düzenle|edit/i }).click();
        await p.locator('.ed-publish', { hasText: /^(Güncelle|Update)$/ }).waitFor();
        expect(await cut(), `${lang} ${width}`).toBe(0);
        expect(await pageWidth(p)).toBe(width);
      }
  });

  it('lets the owner change it and take it down', async () => {
    const p = owner.page,
      before = await api(first);
    await p.goto(`/e/${first}`);
    await p.getByRole('button', { name: 'Evini düzenle' }).click();
    await p.locator('.ed-publish').click();
    await p.locator('dialog[open] input').first().fill('Yeni Adlı Ev');
    await submit(p);
    await p.locator('.sh-success').waitFor({ timeout: 40_000 });
    expect(await api(first)).toMatchObject({ name: 'Yeni Adlı Ev', created: before.created });
    await p.goto(`/e/${first}`);
    await p.getByRole('button', { name: 'Evi sil' }).click();
    await p.locator('.ds-confirm .btn-danger').click();
    await p.waitForURL(/\/galeri/);
    // somebody who has not seen it (the friend's browser may still hold the answer for a few seconds)
    const later = await visitor();
    await later.page.goto(`/e/${first}`);
    await later.page.getByRole('heading', { name: /bulunamadı/ }).waitFor();
    await later.context.close();
  });

  it('takes a report, and a hidden house is gone for visitors', async () => {
    const p = owner.page;
    await p.goto(`/e/${remix}`);
    await p.locator('.ds-report').click();
    await p.locator('dialog[open] label').first().click();
    await p.locator('dialog[open] button[type=submit]').click();
    await p.getByText('Sağ ol, bakacağız.').waitFor();
    expect((await admin('act', { action: 'hide', ids: [remix] })).ok).toBe(true);
    await p.goto(`/e/${remix}?again`);
    await p.getByRole('heading', { name: /incelemeye/ }).waitFor();
  });

  it('takes a picture quality in the menu of the home page, whose bar lets presses through', async () => {
    const { page, context } = await visitor(),
      chosen = () => page.evaluate(() => JSON.parse(localStorage.getItem('evtasarla.settings')!).quality);
    await page.goto('/');
    await page.locator('.ui-header-menu').click();
    const level = (n: number) => page.locator('dialog[open] .ui-segment label').nth(n);
    await level(0).click();
    expect(await chosen()).toBe('low');
    await page.locator('dialog[open] .ui-settings .ui-check').last().click();
    expect(await chosen()).toBe('auto');
    // the level the device guessed is lit already: a press on it still makes it a choice
    await page.locator('dialog[open] .ui-segment label:has(input:checked)').click();
    expect(await chosen()).not.toBe('auto');
    await context.close();
  });

  it('raises the ground by hand and publishes the house with it', async () => {
    const { page: p, context } = await visitor();
    await p.goto('/tasarla?il=25');
    await p.getByRole('tab', { name: 'Kur' }).click();
    await p.getByRole('button', { name: 'Arazi' }).click();
    await p.locator('.ed-card', { hasText: 'Toprak set' }).click();
    // the new set is chosen: arrows on it, its height in the panel
    await p.locator('.ed-grips').waitFor();
    await p.locator('.ed-form input[type=range]').first().fill('150');
    const id = await publish(p, 'Dadaş');
    // a house that came with a hillside has earth of its own before it
    expect((await api(id)).house.yard.sets?.at(-1)).toMatchObject({ h: 150 });
    expect(await pageWidth(p)).toBe(360);
    await context.close();
  });

  it('says that it is loading until the first picture is there', async () => {
    const { page: p, context } = await visitor();
    // the models and textures late, as on a slow connection
    await p.route(/\/(kit|tex)\//, async r => {
      await new Promise(done => setTimeout(done, 700));
      await r.continue().catch(() => {});
    });
    await p.addInitScript(() => {
      const seen = { empty: 0, texts: [] as string[], drawn: false };
      Object.assign(window, { seen });
      const look = () => {
        const box = document.querySelector('.sg-stage'),
          text = box?.querySelector('.sg-message')?.textContent ?? '';
        seen.drawn ||= !!box?.querySelector('.sg-on');
        if (text && !seen.texts.includes(text)) seen.texts.push(text);
        if (box && !text && !seen.drawn) seen.empty++;
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    const seen = () => p.evaluate(() => (window as unknown as { seen: Record<string, unknown> }).seen);
    await p.goto('/tasarla?il=53');
    await expect.poll(async () => (await seen()).drawn, { timeout: 40_000 }).toBe(true);
    expect(await seen()).toMatchObject({ empty: 0 });
    // a change rebuilds the house behind the old picture: no words over it
    await recolour(p);
    await p.waitForTimeout(300);
    expect(await p.locator('.sg-message').count()).toBe(0);
    await context.close();
  });

  it('tells what is new once, behind the bell', async () => {
    const { page: p, context } = await visitor();
    await p.goto('/');
    await p.locator('.ui-bell-new').click();
    await p.locator('dialog[open] .ui-update').first().waitFor();
    await p.keyboard.press('Escape');
    await p.reload();
    await p.locator('.ui-bell').waitFor();
    expect(await p.locator('.ui-bell-new').count()).toBe(0);
    expect(await pageWidth(p)).toBe(360);
    await context.close();
  });

  it('refuses a rude name, and offers the link that carries the house when the server cannot take it', async () => {
    const { page: p, context } = await visitor();
    await p.goto('/tasarla?il=37');
    await recolour(p);
    await p.locator('.ed-publish').click();
    const name = p.locator('dialog[open] input').first();
    await name.fill('orospu evi');
    await p.locator('dialog[open] input[autocomplete=nickname]').fill('Komşu');
    await submit(p);
    await p.locator('dialog[open] [aria-invalid=true]').waitFor();
    await name.fill('Bizim Ev');
    await p.route('**/api/designs', r =>
      r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":{"code":"read_only"}}' }),
    );
    await submit(p);
    const carried = p.locator('.sh-carried a').first();
    await carried.waitFor();
    const link = decodeURIComponent((await carried.getAttribute('href'))!).match(/http\S+#d=\S+/)![0];
    await context.close();

    const other = await visitor();
    await other.page.goto(link);
    await other.page.locator('.ed-publish').waitFor();
    await other.page.goto('about:blank');
    await other.page.goto('/tasarla#d=1.broken');
    await other.page.getByText(/eksik ya da bozuk/).waitFor();
    await other.context.close();
    expect(errors).toEqual([]);
  });
});
