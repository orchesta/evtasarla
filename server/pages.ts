// Server rendered pages for people without JavaScript and for link previews: /, /galeri, /e/:id, /il/:plate and the
// pages that only the app can fill (TEXT_PAGES).
// The template is the built index.html.
import { readFileSync } from 'node:fs';
import type { Lang } from '../app/api/types.ts';
import { NEW_YEAR_PICTURE, newYear } from '../app/core/newyear.ts';
import provinces from '../app/data/provinces.json' with { type: 'json' };
import en from '../app/i18n/en.json' with { type: 'json' };
import tr from '../app/i18n/tr.json' with { type: 'json' };
import { whose } from '../app/i18n/whose.ts';
import { FRAME_CSS } from '../app/pages/design/frame.ts';
import { isStarter, posterOf } from '../app/ui/starters.ts';
import { C_ONE, card, full, gated, getRow, ID, imgUrl, listSql, type Row } from './designs.ts';
import { type Env, nowS, securityHeaders } from './http.ts';

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const e = escapeHtml;

/** the app's own words, so that the app repeats what the page already says */
const WORDS: Record<Lang, Record<string, string>> = { tr, en };
const say = (lang: Lang, key: string, value = '') => WORDS[lang][key].replace(/\{\w+\}/, () => value);

const TEXT = {
  tr: {
    locale: 'tr_TR',
    site: 'evtasarla',
    homeTitle: 'evtasarla: kendi Türk evini kur',
    homeDesc: 'Köy evi ya da konak: birkaç dokunuşla kendi Türk evini kur, linkini paylaş, komşular çay versin.',
    galleryTitle: 'Galeri · evtasarla',
    galleryDesc: 'Herkesin kurduğu evler. Gez, çay ver, beğendiğini kendine göre değiştir.',
    see: (whose: string) => `${whose} evini gör, sen de tasarla`,
    desc: 'Bu evi gez, kaç çay vereceğini söyle, sonra kendi evini yap.',
    usta: (n: number) => `Usta puanı ${n}/100.`,
    alt: (n: string) => `${n} adlı evin resmi`,
    gone: 'Bu ev yayında değil',
    goneDesc: 'Kendi evini birkaç dakikada yapabilirsin.',
    start: 'Evini kur',
    gallery: 'Galeri',
    ilTitle: (il: string) => `${il} evleri · evtasarla`,
    ilDesc: (il: string, n: number) =>
      n
        ? `${il} için kurulan ${n} ev. En çok çay alanlara bak, sen de bir ev kur.`
        : `${il} için henüz ev yok. İlk evi sen kur.`,
    noPage: 'Sayfa bulunamadı',
    script: 'Bu sayfa için tarayıcında JavaScript açık olmalı.',
    other: 'English',
  },
  en: {
    locale: 'en_GB',
    site: 'evtasarla',
    homeTitle: 'evtasarla: build your own Turkish house',
    homeDesc:
      'A village house or a town mansion: build your own traditional Turkish house in a few taps, share the link, let the neighbours rate it.',
    galleryTitle: 'Gallery · evtasarla',
    galleryDesc: 'Houses built by everyone. Walk around, pour them tea, remix the one you like.',
    see: (whose: string) => `See ${whose} house, then design your own`,
    desc: 'Walk around this house, rate it in glasses of tea, then build your own.',
    usta: (n: number) => `Master builder score ${n}/100.`,
    alt: (n: string) => `Picture of the house “${n}”`,
    gone: 'This house is not available',
    goneDesc: 'You can build your own house in a few minutes.',
    start: 'Build your house',
    gallery: 'Gallery',
    ilTitle: (il: string) => `Houses of ${il} · evtasarla`,
    ilDesc: (il: string, n: number) =>
      n
        ? `${n} ${n === 1 ? 'house' : 'houses'} built for ${il}. See the best rated ones, then build your own.`
        : `No house for ${il} yet. Build the first one.`,
    noPage: 'Page not found',
    script: 'This page needs JavaScript turned on.',
    other: 'Türkçe',
  },
};

/** small, so it travels inside the page */
const STYLE = `<style>${readFileSync(new URL('pages.css', import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s*\n\s*/g, '')}</style>`;
/** app/ui/Wordmark.tsx */
const MARK =
  '<svg viewBox="2 5 28 24" width="30" height="26" aria-hidden="true"><path fill="#d39669" d="M2.500 13.500 10 6h12l7.500 7.500z"/><path fill="#ece6d9" fill-rule="evenodd" d="M7 15h18v7.500H7zM9.500 16.500v4h4v-4zm9 0v4h4v-4z"/><path fill="#999388" fill-rule="evenodd" d="M9.500 23.500h13V28h-13zM14 24.500V28h4v-3.500z"/></svg>';

interface PageData {
  lang: Lang;
  status: number;
  title: string;
  ogTitle: string;
  desc: string;
  /** path without query; null = no canonical, not indexed */
  path: string | null;
  /** language shown when the address has no ?lang */
  plain: Lang;
  image: { url: string; w: number; h: number; alt: string };
  body: string;
  data?: string;
  /** leave what the built page already shows: the home screen's first paint (index.html); body is for a page without it */
  keep?: boolean;
  noindex?: boolean;
  cache: string;
  /** body is the frame of a design or province page (app/pages/design/frame.ts), not a plain column */
  house?: boolean;
}

const origin = (req: Request, env: Env) => env.PUBLIC_ORIGIN ?? new URL(req.url).origin;
const absolute = (base: string, u: string) => (u.startsWith('/') ? base + u : u);
function langOf(req: Request, fallback: Lang): Lang {
  const q = new URL(req.url).searchParams.get('lang');
  return q === 'en' || q === 'tr' ? q : fallback;
}
const defaultImage = (base: string, alt: string) => ({ url: `${base}/og-default.jpg`, w: 1200, h: 630, alt });
const FALLBACK =
  '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><!--og:start--><!--og:end--></head><body><div id="app"><!--page:start--><!--page:end--></div></body></html>';

async function render(req: Request, env: Env, p: PageData): Promise<Response> {
  const t = TEXT[p.lang],
    base = origin(req, env);
  const meta = (attr: string, k: string, v: string) => `<meta ${attr}="${k}" content="${e(v)}">`;
  const href = (l: Lang) => `${base}${p.path}${l === p.plain ? '' : '?lang=' + l}`;
  let head =
    `<title>${e(p.title)}</title>` +
    meta('name', 'description', p.desc) +
    meta('property', 'og:type', 'website') +
    meta('property', 'og:site_name', t.site) +
    meta('property', 'og:locale', t.locale) +
    meta('property', 'og:title', p.ogTitle) +
    meta('property', 'og:description', p.desc) +
    meta('property', 'og:image', p.image.url) +
    meta('property', 'og:image:width', String(p.image.w)) +
    meta('property', 'og:image:height', String(p.image.h)) +
    meta('property', 'og:image:alt', p.image.alt) +
    meta('name', 'twitter:card', 'summary_large_image') +
    meta('name', 'twitter:title', p.ogTitle) +
    meta('name', 'twitter:description', p.desc) +
    meta('name', 'twitter:image', p.image.url) +
    meta('name', 'twitter:image:alt', p.image.alt);
  if (p.path !== null) {
    head += meta('property', 'og:url', href(p.lang)) + `<link rel="canonical" href="${e(href(p.lang))}">`;
    for (const l of ['tr', 'en'] as const) head += `<link rel="alternate" hreflang="${l}" href="${e(href(l))}">`;
    head += `<link rel="alternate" hreflang="x-default" href="${e(href(p.plain))}">`;
  }
  if (p.noindex || p.path === null) head += '<meta name="robots" content="noindex">';
  if (p.data) head += `<script type="application/json" id="design">${p.data}</script>`;
  const other: Lang = p.lang === 'tr' ? 'en' : 'tr';
  const swap =
    p.path !== null
      ? `<p><a href="${e(p.path)}?lang=${other}" hreflang="${other}" lang="${other}">${TEXT[p.lang].other}</a></p>`
      : '';
  const body = p.house
    ? `${STYLE}<style>${FRAME_CSS}</style><div class="srv-house"><a class="srv-brand" href="/${p.lang === 'en' ? '?lang=en' : ''}">${MARK}<span>evtasarla</span></a>${swap.replace('<p>', '<p class="srv-lang">')}${p.body}</div>`
    : `${STYLE}<main class="srv-page">${p.body}${swap}</main>`;

  let html = FALLBACK;
  if (env.assets) {
    const a = await env.assets.fetch(new Request(new URL('/', req.url)));
    if (a.ok) html = await a.text();
  }
  // function replacers: "$&" inside a name must stay text
  const og = /<!--og:start-->[\s\S]*?<!--og:end-->/,
    page = /<!--page:start-->[\s\S]*?<!--page:end-->/;
  html = og.test(html)
    ? html.replace(og, () => head)
    : html.replace(/<title>[\s\S]*?<\/title>/i, '').replace('</head>', () => head + '</head>');
  if (!(p.keep && page.test(html)))
    html = page.test(html) ? html.replace(page, () => body) : html.replace(/(<div id="app"[^>]*>)/, m => m + body);
  if (p.keep && newYear(nowS(env))) html = html.replaceAll('/img/hero/', `/img/hero/${NEW_YEAR_PICTURE}`);
  html = html.replace(/<html lang="[a-zA-Z-]*"/, `<html lang="${p.lang}"`);
  return new Response(html, {
    status: p.status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': p.status === 200 ? p.cache : 'no-store',
      ...securityHeaders(),
    },
  });
}

const C_STATIC = 'public, max-age=60, s-maxage=300';

const picture = (src: string, alt: string) =>
  `<img src="${e(src)}" width="768" height="960" alt="${e(alt)}" fetchpriority="high">`;

/** a list entry: the poster, if there is one, and the name */
function entry(env: Env, row: Row, q: string, lang: Lang, eager: boolean, lines = false): string {
  const c = card(env, row),
    poster = posterOf(c);
  // the two lines the app's card has under the name, so that the rows keep their height
  const by = [
    isStarter(c.id) ? say(lang, 'gallery.starter') : c.author || say(lang, 'publish.nicknameDefault'),
    c.province !== null ? env.provinces?.get(c.province) : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const more = lines ? `<small>${e(by)}</small><small>&nbsp;</small>` : '';
  return `<li><a href="/e/${c.id}${q}">${poster ? `<img src="${e(poster)}" width="768" height="960" alt="${e(TEXT[lang].alt(c.name))}"${eager ? '' : ' loading="lazy"'}>` : '<span class="srv-blank"></span>'}${e(c.name)}${more}</a></li>`;
}

export async function homePage(req: Request, env: Env, kind: 'home' | 'gallery'): Promise<Response> {
  const lang = langOf(req, 'tr'),
    t = TEXT[lang];
  const title = kind === 'home' ? t.homeTitle : t.galleryTitle,
    desc = kind === 'home' ? t.homeDesc : t.galleryDesc;
  const q = lang === 'en' ? '?lang=en' : '';
  let houses = '';
  if (kind === 'gallery') {
    const rows = await env.db.all<Row>(listSql('trend', null, false), [10]);
    houses = rows.map((r, i) => entry(env, r, q, lang, i < 4, true)).join('');
  }
  return render(req, env, {
    lang,
    status: 200,
    title,
    ogTitle: title,
    desc,
    path: kind === 'home' ? '/' : '/galeri',
    plain: 'tr',
    cache: C_STATIC,
    image: defaultImage(origin(req, env), t.site),
    house: kind === 'gallery',
    keep: kind === 'home',
    body:
      kind === 'home'
        ? `<h1>${e(t.homeTitle)}</h1><p>${e(desc)}</p><a class="srv-btn" href="/tasarla${q}">${e(t.start)}</a><p><a href="/galeri${q}">${e(t.gallery)}</a></p>`
        : `<main class="srv-gallery"><h1>${e(t.gallery)}</h1><p>${e(desc)}</p><div><a href="/tasarla${q}">${e(t.start)}</a></div><ul>${houses}</ul></main>`,
  });
}

/** What a link to one of these pages says about it, in the app's own words. title: also the app's title of the tab;
 *  head: what the page is about, where that says more; the first line of desc stands under the heading. */
const TEXT_PAGES: Record<string, { title: string; head?: string; desc: string[] }> = {
  '/tasarla': { title: 'nav.design', head: 'home.title', desc: ['home.subtitle', 'home.startHint'] },
  '/iller': { title: 'league.title', desc: ['league.subtitle', 'league.how'] },
  '/koy-evim': { title: 'photos.title', desc: ['photos.lead'] },
  '/hakkinda': { title: 'nav.about', head: 'about.title', desc: ['about.body'] },
  '/kaynaklar': { title: 'nav.sources', desc: ['sources.intro'] },
  '/gizlilik': { title: 'nav.privacy', desc: ['privacy.noAccount', 'privacy.stats'] },
};
const withoutSlash = (path: string) => path.replace(/(.)\/$/, '$1');
export const isTextPage = (path: string) => Object.hasOwn(TEXT_PAGES, withoutSlash(path));

/** The app says the same words when an address leads nowhere; the status tells it to search engines and link checkers. */
export function missingPage(req: Request, env: Env): Promise<Response> {
  const lang = langOf(req, 'tr'),
    t = TEXT[lang];
  const head = say(lang, 'state.notFound'),
    hint = say(lang, 'state.notFoundHint'),
    q = lang === 'en' ? '?lang=en' : '';
  return render(req, env, {
    lang,
    status: 404,
    title: `${head.replace(/\.$/, '')} · ${t.site}`,
    ogTitle: head,
    desc: hint,
    path: null,
    plain: 'tr',
    cache: 'no-store',
    image: defaultImage(origin(req, env), t.site),
    house: true,
    body: `<main class="srv-text"><h1>${e(head)}</h1><p>${e(hint)}</p><p><a href="/tasarla${q}">${e(t.start)}</a></p></main>`,
  });
}

/** the query (?il, ?remix, ?bos) is for the app alone: every such address is the same page */
export async function textPage(req: Request, env: Env): Promise<Response> {
  const path = withoutSlash(new URL(req.url).pathname),
    p = TEXT_PAGES[path];
  const lang = langOf(req, 'tr'),
    t = TEXT[lang];
  const head = say(lang, p.head ?? p.title);
  return render(req, env, {
    lang,
    status: 200,
    title: `${say(lang, p.title)} · ${t.site}`,
    ogTitle: head,
    desc: p.desc.map(key => say(lang, key)).join(' '),
    path,
    plain: 'tr',
    cache: C_STATIC,
    image: defaultImage(origin(req, env), t.site),
    house: true,
    body: `<main class="srv-text"><h1>${e(head)}</h1><p>${e(say(lang, p.desc[0]))}</p><noscript><p>${e(t.script)}</p></noscript></main>`,
  });
}

export async function designPage(req: Request, env: Env, id: string): Promise<Response> {
  const base = origin(req, env);
  const r = ID.test(id) ? await getRow(env, id) : null;
  const ok = !!r && r.status === 0;
  const plain: Lang = ok && r!.lang === 'en' ? 'en' : 'tr';
  const lang = langOf(req, plain),
    t = TEXT[lang];
  const q = lang === 'en' ? '?lang=en' : '';
  if (!ok) {
    return render(req, env, {
      lang,
      plain,
      status: r ? 410 : 404,
      title: `${t.gone} · ${t.site}`,
      ogTitle: t.gone,
      desc: t.goneDesc,
      path: null,
      cache: 'no-store',
      image: defaultImage(base, t.site),
      body: `<h1>${e(t.gone)}</h1><p>${e(t.goneDesc)}</p><a class="srv-btn" href="/tasarla${q}">${e(t.start)}</a>`,
    });
  }
  const d = await full(env, r!);
  const province = r!.province !== null ? env.provinces?.get(r!.province) : undefined;
  // the words above the picture in a chat; the ready houses belong to nobody
  const named = !!r!.author && !isStarter(id);
  const desc = [
    named ? `“${r!.name}”${province ? `, ${province}` : ''}.` : province ? province + '.' : '',
    r!.usta != null ? t.usta(r!.usta) : '',
    t.desc,
  ]
    .filter(Boolean)
    .join(' ');
  const og = d.og ? { url: absolute(base, d.og), w: 1200, h: 630, alt: t.alt(r!.name) } : defaultImage(base, t.site);
  const author = isStarter(id)
    ? say(lang, 'gallery.starter')
    : say(lang, 'design.by', r!.author || say(lang, 'publish.nicknameDefault'));
  const by = [
    e(author),
    province ? `<a href="/il/${r!.province}${q}">${e(province)}</a>` : '',
    e(say(lang, 'design.style', say(lang, 'style.' + d.style))),
  ]
    .filter(Boolean)
    .map(x => `<span>${x}</span>`)
    .join('');
  const poster = posterOf(d);
  return render(req, env, {
    lang,
    plain,
    status: 200,
    title: `${r!.name} · ${t.site}`,
    ogTitle: named ? t.see(whose(r!.author, lang)) : r!.name,
    desc,
    path: `/e/${id}`,
    noindex: !r!.listed,
    cache: C_ONE,
    image: og,
    house: true,
    body:
      `<main class="ds-page"><div class="ds-view">${poster ? picture(poster, t.alt(r!.name)) : ''}</div>` +
      `<div class="ds-col"><div class="ds-head"><h1 class="ds-name">${e(r!.name)}</h1><p class="ds-by">${by}</p></div>` +
      `<div class="ds-actions"><a class="btn btn-primary btn-big srv-btn ds-remix" href="/tasarla?remix=${id}${lang === 'en' ? '&amp;lang=en' : ''}">${e(say(lang, 'design.remix'))}</a><a class="btn btn-big" href="/tasarla${q}">${e(say(lang, 'design.own'))}</a></div></div></main>`,
    // The design travels inside the page, so opening a shared link costs one request, not two.
    data: JSON.stringify(d).replace(/</g, '\\u003c'),
  });
}

export async function provincePage(req: Request, env: Env, plate: string): Promise<Response> {
  const base = origin(req, env),
    lang = langOf(req, 'tr'),
    t = TEXT[lang];
  const q = lang === 'en' ? '?lang=en' : '';
  const n = /^([1-9]|[1-7]\d|8[01])$/.test(plate) ? Number(plate) : 0;
  if (!n) {
    return render(req, env, {
      lang,
      plain: 'tr',
      status: 404,
      title: `${t.noPage} · ${t.site}`,
      ogTitle: t.noPage,
      desc: t.homeDesc,
      path: null,
      cache: 'no-store',
      image: defaultImage(base, t.site),
      body: `<h1>${e(t.noPage)}</h1><a class="srv-btn" href="/tasarla${q}">${e(t.start)}</a>`,
    });
  }
  const name = env.provinces?.get(n) ?? String(n);
  const count = (await env.db.one<{ n: number }>('SELECT count(*)::int AS n FROM designs WHERE pub AND province = $1', [
    n,
  ]))!.n;
  // the best rated ones, filled up with the newest
  const [top, fresh] = await Promise.all(
    (['top', 'new'] as const).map(sort => env.db.all<Row>(listSql(sort, 'province', false), [n, 6])),
  );
  const results = [...top, ...fresh.filter(r => !top.some(x => x.id === r.id))].slice(0, 6);
  const items = results.map(r => entry(env, r, q, lang, false)).join('');
  const best = results.find(r => r.og_img && !gated(env, r));
  const pictured = results.map(r => card(env, r)).find(c => posterOf(c));
  const desc = t.ilDesc(name, count);
  return render(req, env, {
    lang,
    plain: 'tr',
    status: 200,
    title: t.ilTitle(name),
    ogTitle: say(lang, 'province.heading', name),
    desc,
    path: `/il/${n}`,
    cache: C_STATIC,
    image: best
      ? { url: absolute(base, imgUrl(best.og_img)!), w: 1200, h: 630, alt: t.alt(best.name) }
      : defaultImage(base, t.site),
    house: true,
    body:
      `<main class="ds-page pv-page"><div class="ds-view">${pictured ? picture(posterOf(pictured)!, t.alt(pictured.name)) : ''}</div>` +
      `<div class="ds-col"><div class="ds-head"><h1 class="ds-name">${e(say(lang, 'province.heading', name))}</h1><p class="ds-by"><span>${e(say(lang, 'design.style', say(lang, 'style.' + provinces[n - 1].style)))}</span></p><p class="dim">${e(say(lang, 'province.' + provinces[n - 1].evidence))}</p></div>` +
      `<div class="ds-actions"><a class="btn btn-primary btn-big srv-btn" href="/tasarla?il=${n}${lang === 'en' ? '&amp;lang=en' : ''}">${e(say(lang, 'league.buildFor', name))}</a></div>` +
      // the room the app needs for its caption and buttons, so that the houses do not move when it arrives
      `<p class="pv-caption"></p><div class="pv-links"></div></div></main>${items ? `<ul class="srv-houses">${items}</ul>` : ''}`,
  });
}

export async function sitemap(req: Request, env: Env): Promise<Response> {
  const base = escapeHtml(origin(req, env));
  const rows = await env.db.all<{ id: string; updated: number }>(
    'SELECT id, updated FROM designs WHERE pub ORDER BY created DESC, id DESC LIMIT 2000',
  );
  const u = (loc: string, mod?: number) =>
    `<url><loc>${base}${loc}</loc>${mod ? `<lastmod>${new Date(mod * 1000).toISOString().slice(0, 10)}</lastmod>` : ''}</url>`;
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    ['/', '/tasarla', '/galeri', '/iller', '/koy-evim', '/hakkinda', '/kaynaklar', '/gizlilik']
      .map(p => u(p))
      .join('') +
    Array.from({ length: 81 }, (_, i) => u('/il/' + (i + 1))).join('') +
    rows.map(r => u('/e/' + r.id, r.updated)).join('') +
    '</urlset>';
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
