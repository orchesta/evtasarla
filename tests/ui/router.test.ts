import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** a history with entries and an asynchronous popstate, as browsers have it */
function browser(start: string) {
  const entries = [{ url: new URL(start, 'http://ev.test'), state: null as unknown }];
  let at = 0;
  const pops: (() => void)[] = [];
  const to = (u: string) => new URL(u || entries[at].url.href, entries[at].url);
  const history = {
    scrollRestoration: 'auto',
    get state() {
      return entries[at].state;
    },
    get length() {
      return entries.length;
    },
    pushState(state: unknown, _: string, u: string) {
      const url = to(u);
      entries.splice(++at, entries.length, { url, state });
    },
    replaceState(state: unknown, _: string, u: string) {
      entries[at] = { url: to(u), state };
    },
    go(n: number) {
      setTimeout(() => {
        if (entries[at + n]) {
          at += n;
          pops.forEach(f => f());
        }
      });
    },
  };
  vi.stubGlobal('history', history);
  vi.stubGlobal('location', {
    get href() {
      return entries[at].url.href;
    },
    get origin() {
      return entries[at].url.origin;
    },
    assign: vi.fn(),
  });
  vi.stubGlobal('window', { scrollTo: vi.fn() });
  vi.stubGlobal('addEventListener', (type: string, f: () => void) => {
    if (type === 'popstate') pops.push(f);
  });
  vi.stubGlobal('document', {
    title: '',
    documentElement: { setAttribute() {}, removeAttribute() {} },
    querySelector: () => null,
    getElementById: () => null,
  });
  return { history, back: () => history.go(-1), here: () => entries[at].url.pathname + entries[at].url.search };
}
const wait = () => new Promise(r => setTimeout(r, 40));
async function load(start = '/') {
  const b = browser(start),
    r = await import('../../app/router.tsx');
  for (const p of [
    'home',
    'editor',
    'design',
    'gallery',
    'league',
    'province',
    'my',
    'about',
    'sources',
    'privacy',
    'missing',
  ] as const)
    r.pages[p] = () => null;
  return { ...b, r };
}

beforeEach(() => vi.resetModules());
afterEach(async () => {
  await new Promise(r => setTimeout(r, 5)); // the last navigation still scrolls one task later
  vi.unstubAllGlobals();
});

describe('addresses', () => {
  it('match and build', async () => {
    const { r } = await load();
    expect(r.match('/')).toEqual({ page: 'home', params: {} });
    expect(r.match('/tasarla/')).toEqual({ page: 'editor', params: {} });
    expect(r.match('/e/abc123')).toEqual({ page: 'design', params: { id: 'abc123' } });
    expect(r.match('/il/81')).toEqual({ page: 'province', params: { plate: '81' } });
    for (const bad of ['/il/82', '/il/0', '/il/07', '/e/', '/nothing']) expect(r.match(bad).page).toBe('missing');
    expect(r.url('design', { id: 'x1' })).toBe('/e/x1');
    expect(r.url('gallery', {}, { il: 37, yore: null, sirala: '' })).toBe('/galeri?il=37');
  });

  it('keeps ?lang only when it was there', async () => {
    const { r } = await load('/?lang=en');
    expect(r.url('gallery')).toBe('/galeri?lang=en');
    expect(r.url('gallery', {}, { lang: 'tr' })).toBe('/galeri?lang=tr');
  });
});

describe('history', () => {
  it('goes, replaces and comes back', async () => {
    const { r, back, here, history } = await load();
    r.go(r.url('gallery'));
    await wait();
    expect(r.route.value.page).toBe('gallery');
    r.setQuery({ il: '37' });
    expect(here()).toBe('/galeri?il=37');
    expect(r.route.value.query.get('il')).toBe('37');
    expect(history.length).toBe(2);
    back();
    await wait();
    expect(r.route.value.page).toBe('home');
  });

  it('gives each open sheet one entry that "back" closes', async () => {
    const { r, back, here } = await load();
    const closed: string[] = [];
    const offs: Record<string, () => void> = {};
    for (const name of ['a', 'b'])
      offs[name] = r.overlay(() => {
        closed.push(name);
        offs[name]();
      });
    await wait();
    back();
    await wait();
    expect(closed).toEqual(['b']);
    offs.a();
    await wait();
    expect(closed).toEqual(['b']);
    expect(here()).toBe('/');
  });

  it('closes sheets before it goes to another page, leaving no entry behind', async () => {
    const { r, back, here, history } = await load();
    let off = () => {};
    const close = vi.fn(() => off());
    off = r.overlay(close);
    await wait();
    r.go('/galeri');
    await wait();
    expect(close).toHaveBeenCalled();
    expect(here()).toBe('/galeri');
    expect(history.length).toBe(2);
    back();
    await wait();
    expect(here()).toBe('/');
  });
});
