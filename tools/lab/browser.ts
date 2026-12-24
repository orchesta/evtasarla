// Drives the real pages in a real browser, for checks by eye and by script. From a script in the project root:
//   import { open } from './tools/lab/browser.ts';
//   const s = await open({ device: 'phone', lang: 'tr' });
//   await s.goto('/tasarla'); await s.settle(); await s.shot('editor.png'); console.log(s.problems()); await s.close();
import { type Browser, type BrowserContext, chromium, firefox, type Page, webkit } from 'playwright';

export const DEVICES = {
  phone: { width: 390, height: 844, scale: 2, touch: true },
  small: { width: 360, height: 640, scale: 2, touch: true },
  landscape: { width: 844, height: 390, scale: 2, touch: true },
  tablet: { width: 820, height: 1180, scale: 1.5, touch: true },
  laptop: { width: 1280, height: 720, scale: 1, touch: false },
  desktop: { width: 1440, height: 900, scale: 1, touch: false },
} as const;
export interface OpenOptions {
  device?: keyof typeof DEVICES;
  browser?: 'chromium' | 'firefox' | 'webkit';
  lang?: 'tr' | 'en';
  reducedMotion?: boolean;
  base?: string;
  /** slow network in kbit/s and ms (Chromium only) */ slow?: {
    down: number;
    latency: number;
  };
  /** CPU slowed down n times (Chromium only) */
  cpu?: number;
  userAgent?: string;
  /** no 3D at all */
  noWebgl?: boolean;
  /** share the browser of another session, with its own storage */
  with?: Session;
}
export interface Session {
  page: Page;
  context: BrowserContext;
  browser: Browser;
  goto(path: string): Promise<void>;
  /** waits until the network is quiet and the picture has come to rest */
  settle(ms?: number): Promise<void>;
  shot(
    file: string,
    o?: { full?: boolean; clip?: { x: number; y: number; width: number; height: number } },
  ): Promise<void>;
  /** console errors, page errors, failed requests so far */
  problems(): string[];
  /** transferred files with their size on the wire, largest first */
  traffic(): { url: string; kb: number; type: string }[];
  close(): Promise<void>;
}

export async function open(o: OpenOptions = {}): Promise<Session> {
  const d = DEVICES[o.device ?? 'desktop'],
    kind = o.browser ?? 'chromium',
    base = o.base ?? process.env.APP_URL ?? 'http://localhost:5182';
  const args =
    kind !== 'chromium'
      ? []
      : o.noWebgl
        ? ['--disable-gpu', '--disable-3d-apis']
        : ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'];
  const browser = o.with?.browser ?? (await { chromium, firefox, webkit }[kind].launch({ headless: true, args }));
  const context = await browser.newContext({
    viewport: { width: d.width, height: d.height },
    deviceScaleFactor: d.scale,
    hasTouch: d.touch,
    ...(d.touch && kind !== 'firefox' ? { isMobile: true } : {}),
    locale: o.lang === 'en' ? 'en-GB' : 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    reducedMotion: o.reducedMotion ? 'reduce' : 'no-preference',
    userAgent: o.userAgent,
    baseURL: base,
  });
  const page = await context.newPage(),
    log = new Set<string>(),
    files: { url: string; kb: number; type: string }[] = [];
  page.on('console', m => {
    if (m.type() === 'error' || m.type() === 'warning') log.add(`${m.type()}: ${m.text().slice(0, 400)}`);
  });
  page.on('pageerror', e => log.add(`page error: ${(e.stack ?? e.message).slice(0, 700)}`));
  page.on('requestfailed', r => {
    const why = r.failure()?.errorText ?? '';
    if (!/abort/i.test(why)) log.add(`request failed: ${r.url()} ${why}`);
  });
  page.on('response', r => {
    if (r.status() >= 400) log.add(`${r.status()}: ${r.url()}`);
  });
  page.on('requestfinished', r => {
    void r
      .sizes()
      .then(s =>
        files.push({
          url: r.url(),
          kb: Math.round((s.responseBodySize + s.responseHeadersSize) / 102.4) / 10,
          type: r.resourceType(),
        }),
      )
      .catch(() => {});
  });
  if (kind === 'chromium' && (o.slow || o.cpu)) {
    const c = await context.newCDPSession(page);
    if (o.slow) {
      await c.send('Network.enable');
      await c.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: o.slow.latency,
        downloadThroughput: o.slow.down * 125,
        uploadThroughput: o.slow.down * 60,
      });
    }
    if (o.cpu) await c.send('Emulation.setCPUThrottlingRate', { rate: o.cpu });
  }
  return {
    page,
    context,
    browser,
    async goto(path) {
      await page.goto(path, { waitUntil: 'load' });
    },
    async settle(ms = 1200) {
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(ms);
    },
    async shot(file, s = {}) {
      await page.screenshot({ path: file, fullPage: s.full, clip: s.clip });
    },
    problems: () => [...log],
    traffic: () => files.sort((a, b) => b.kb - a.kb),
    async close() {
      await context.close();
      if (!o.with) await browser.close();
    },
  };
}
