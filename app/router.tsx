// Clean paths with the History API. Pages load on demand; open sheets own history entries, so "back" closes them first.

import { effect, type ReadonlySignal, signal } from '@preact/signals';
import type { ComponentType, PartialAnchorHTMLAttributes } from 'preact';
import { lang, t, texts } from './i18n/index.ts';
import { lessMotion } from './state/settings.ts';

export type PageName =
  | 'home'
  | 'editor'
  | 'design'
  | 'gallery'
  | 'league'
  | 'province'
  | 'my'
  | 'photos'
  | 'about'
  | 'sources'
  | 'privacy'
  | 'missing';
export interface Route {
  page: PageName;
  params: Record<string, string>;
  query: URLSearchParams;
  hash: string;
  path: string;
}

const PATHS: Record<Exclude<PageName, 'missing'>, string> = {
  home: '/',
  editor: '/tasarla',
  design: '/e/:id',
  gallery: '/galeri',
  league: '/iller',
  province: '/il/:plate',
  my: '/evlerim',
  photos: '/koy-evim',
  about: '/hakkinda',
  sources: '/kaynaklar',
  privacy: '/gizlilik',
};

export function match(pathname: string): Pick<Route, 'page' | 'params'> {
  const path = pathname.replace(/(.)\/+$/, '$1');
  const design = /^\/e\/([0-9A-Za-z_-]+)$/.exec(path);
  if (design) return { page: 'design', params: { id: design[1] } };
  const province = /^\/il\/([1-9]|[1-7]\d|8[01])$/.exec(path);
  if (province) return { page: 'province', params: { plate: province[1] } };
  const page = (Object.keys(PATHS) as (keyof typeof PATHS)[]).find(p => PATHS[p] === path);
  return { page: page ?? 'missing', params: {} };
}

const here = () => new URL(globalThis.location?.href ?? 'http://localhost/');
function read(u = here()): Route {
  return { ...match(u.pathname), query: u.searchParams, hash: u.hash, path: u.pathname };
}
const state = signal<Route>(read());
export const route: ReadonlySignal<Route> = state;

/** `?lang` stays in an address only when it was there */
function keepLang(u: URL): URL {
  const l = here().searchParams.get('lang');
  if (l && !u.searchParams.has('lang')) u.searchParams.set('lang', l);
  return u;
}
const relative = (u: URL) => u.pathname + u.search + u.hash;

export function url(
  page: PageName,
  params: Record<string, string | number> = {},
  query: Record<string, string | number | null | undefined> = {},
): string {
  const path =
    page === 'missing' ? '/404' : PATHS[page].replace(/:(\w+)/g, (_, k: string) => encodeURIComponent(params[k]));
  const u = new URL(path, here());
  for (const [k, v] of Object.entries(query))
    if (v !== null && v !== undefined && v !== '') u.searchParams.set(k, String(v));
  return relative(keepLang(u));
}

// ------------------------------------------------------------------ pages
type Module = { default: ComponentType };
const LOADERS: Record<PageName, () => Promise<Module>> = {
  home: () => import('./pages/home/Home.tsx'),
  editor: () => import('./pages/editor/Editor.tsx'),
  design: () => import('./pages/design/Design.tsx'),
  gallery: () => import('./pages/gallery/Gallery.tsx'),
  league: () => import('./pages/league/League.tsx'),
  province: () => import('./pages/province/Province.tsx'),
  my: () => import('./pages/my/My.tsx'),
  photos: () => import('./pages/photos/Photos.tsx'),
  about: () => import('./pages/info/About.tsx'),
  sources: () => import('./pages/info/Sources.tsx'),
  privacy: () => import('./pages/info/Privacy.tsx'),
  missing: () => import('./pages/Missing.tsx'),
};
export const pages: Partial<Record<PageName, ComponentType>> = {};
export async function loadPage(name: PageName): Promise<void> {
  pages[name] ??= (await LOADERS[name]()).default;
}
/** a page's code did not arrive: the connection, or a new release that replaced the files */
export const loadFailed = signal(false);

const TITLES: Partial<Record<PageName, Parameters<typeof t>[0]>> = {
  editor: 'nav.design',
  design: 'nav.design',
  gallery: 'nav.gallery',
  league: 'league.title',
  province: 'nav.league',
  my: 'my.title',
  photos: 'photos.title',
  about: 'nav.about',
  sources: 'nav.sources',
  privacy: 'nav.privacy',
  missing: 'state.notFound',
};
export function title(page: PageName): string {
  const key = TITLES[page];
  return key ? `${t(key).replace(/\.$/, '')} · evtasarla` : t('og.title.home');
}

// a page with its own title sets it again after this, when it renders in the new language
effect(() => {
  if (texts.value && lang.value && typeof document !== 'undefined') document.title = title(state.peek().page);
});

// ------------------------------------------------------------------ history
interface Entry {
  k?: number;
  /** sheets open above the page */
  o?: number;
}
const entry = (): Entry => (globalThis.history?.state as Entry) ?? {};
const depth = () => entry().o ?? 0;
const scrolls = new Map<number, number>();
let key = entry().k ?? 0,
  turn = 0,
  onScreen = relative(here());

/** shows the page of the current address; scroll = null keeps the position */
async function show(scroll: number | null): Promise<void> {
  const next = read(),
    mine = ++turn;
  try {
    await loadPage(next.page);
  } catch {
    if (mine === turn) loadFailed.value = true;
    return;
  }
  if (mine !== turn) return;
  const from = state.value,
    newPage = next.path !== from.path;
  const apply = async () => {
    document.title = title(next.page);
    loadFailed.value = false;
    state.value = next;
    onScreen = relative(here());
    // Preact renders in a microtask
    await new Promise(r => setTimeout(r));
    if (scroll !== null) window.scrollTo(0, scroll);
    if (newPage) {
      const to = document.querySelector<HTMLElement>('#main h1') ?? document.getElementById('main');
      if (to) {
        to.tabIndex = -1;
        to.focus({ preventScroll: true });
      }
    }
  };
  if (newPage && 'startViewTransition' in document && !lessMotion.value)
    await document.startViewTransition(apply).updateCallbackDone;
  else await apply();
}

interface Layer {
  close(): void;
}
const layers: Layer[] = [];
/** we asked the browser to go back and wait for it */
let unwinding = false,
  after: (() => void) | null = null,
  carried: string | null = null,
  settling = false;

/** brings the history in line with the number of open sheets */
function settle(): void {
  if (settling) return;
  settling = true;
  queueMicrotask(() => {
    settling = false;
    if (unwinding) return;
    let d = depth();
    while (d < layers.length) history.pushState({ ...entry(), o: ++d }, '');
    if (d > layers.length) {
      unwinding = true;
      history.go(layers.length - d);
    }
  });
}

/** For sheets: "back" calls close(). The returned function takes the sheet off again. */
export function overlay(close: () => void): () => void {
  const layer = { close };
  layers.push(layer);
  settle();
  return () => {
    const i = layers.indexOf(layer);
    if (i >= 0) {
      layers.splice(i, 1);
      settle();
    }
  };
}

function onPop(): void {
  const d = depth();
  // a filter changed while a sheet was open belongs to the page underneath too
  if (carried) {
    history.replaceState(history.state, '', carried);
    if (!d) carried = null;
  }
  if (unwinding) {
    unwinding = false;
    const run = after;
    after = null;
    if (run) return run();
    settle();
  } else {
    while (layers.length > d) layers.pop()!.close();
    // forward into a closed sheet
    if (d > layers.length) settle();
  }
  if (relative(here()) === onScreen) return;
  scrolls.set(key, globalThis.scrollY ?? 0);
  key = entry().k ?? 0;
  void show(scrolls.get(key) ?? 0);
}

export function go(to: string, o: { replace?: boolean } = {}): void {
  const next = new URL(to, here());
  if (next.origin !== here().origin) {
    location.assign(next);
    return;
  }
  if (depth() || unwinding) {
    for (const l of layers.splice(0)) l.close();
    after = () => go(to, o);
    carried = null;
    if (!unwinding) {
      unwinding = true;
      history.go(-depth());
    }
    return;
  }
  scrolls.set(key, globalThis.scrollY ?? 0);
  if (!o.replace) key = Date.now();
  history[o.replace ? 'replaceState' : 'pushState']({ k: key }, '', relative(keepLang(next)));
  void show(o.replace && next.pathname === state.value.path ? null : 0);
}

/** for filters: changes the query of this entry, null takes a name out */
export function setQuery(change: Record<string, string | null>): void {
  const u = here();
  for (const [k, v] of Object.entries(change))
    if (v === null) u.searchParams.delete(k);
    else u.searchParams.set(k, v);
  history.replaceState(history.state, '', relative(u));
  if (depth()) carried = relative(u);
  ++turn;
  state.value = read(u);
  onScreen = relative(u);
}

if (typeof window !== 'undefined') {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  addEventListener('popstate', onPop);
}

export function Link(props: Omit<PartialAnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href: string }) {
  const { href, onClick, ...rest } = props;
  const target = new URL(href, here());
  const prefetch = () => {
    void loadPage(match(target.pathname).page).catch(() => {});
  };
  // reading both keeps the link right after a navigation or a language change
  const current = lang.value && target.pathname === route.value.path;
  return (
    <a
      aria-current={current ? 'page' : undefined}
      {...(rest as object)}
      href={href}
      onPointerDown={prefetch}
      onFocus={prefetch}
      onClick={e => {
        onClick?.(e);
        if (
          e.defaultPrevented ||
          e.button ||
          e.metaKey ||
          e.ctrlKey ||
          e.shiftKey ||
          e.altKey ||
          rest.target ||
          rest.download
        )
          return;
        if (target.origin !== here().origin) return;
        e.preventDefault();
        if (relative(target) === relative(here())) window.scrollTo(0, 0);
        else go(href);
      }}
    />
  );
}
