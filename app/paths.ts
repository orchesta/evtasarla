// The addresses of the app. Without any interface code, because the server reads them too: what is not here is a 404.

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

export const PATHS: Record<Exclude<PageName, 'missing'>, string> = {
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

export function match(pathname: string): { page: PageName; params: Record<string, string> } {
  // counted by hand: /\/+$/ keeps the server busy for a quarter of a second when the address is full of slashes
  let end = pathname.length;
  while (end > 1 && pathname[end - 1] === '/') end--;
  const path = pathname.slice(0, end);
  const design = /^\/e\/([0-9A-Za-z_-]+)$/.exec(path);
  if (design) return { page: 'design', params: { id: design[1] } };
  const province = /^\/il\/([1-9]|[1-7]\d|8[01])$/.exec(path);
  if (province) return { page: 'province', params: { plate: province[1] } };
  const page = (Object.keys(PATHS) as (keyof typeof PATHS)[]).find(p => PATHS[p] === path);
  return { page: page ?? 'missing', params: {} };
}
