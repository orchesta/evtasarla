// The community server: (Request, Env) -> Response. main.ts puts it behind a port.

import { type Config, PHOTO_RULES } from '../app/api/types.ts';
import { match } from '../app/paths.ts';
import { adminApi, adminPage } from './admin.ts';
import { cleanupSessions } from './auth.ts';
import {
  create,
  ID,
  IMAGE_FILE,
  image,
  list,
  mine,
  rate,
  readOne,
  removeOwn,
  report,
  update,
  upload,
  view,
} from './designs.ts';
import { countEvent } from './events.ts';
import { type Env, Err, fail, isReadOnly, json, nowS } from './http.ts';
import { league } from './league.ts';
import { designPage, homePage, isTextPage, missingPage, provincePage, sitemap, textPage } from './pages.ts';
import { cleanupPhotos, createPhotoSet, putPhoto, removePhotoSet } from './photos.ts';
import { cleanupNames, putName, teas } from './raters.ts';

const PHOTO_NUMBER = new RegExp(`^[1-${PHOTO_RULES.photos}]$`);

/** an address the app does not know either; with an ending it is a file, which the static files answer */
const isMissing = (p: string) => match(p).page === 'missing' && !p.slice(p.lastIndexOf('/')).includes('.');
const OURS = /^\/(?:$|galeri\/?$|(?:api|e|il|i|yonetim)(?:\/|$)|sitemap\.xml$)/;
/** true for the paths this handler answers; everything else is a static file of the app */
export const isServerPath = (p: string) => OURS.test(p) || isTextPage(p) || isMissing(p);

async function route(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url),
    p = url.pathname,
    q = url.searchParams;
  const method = req.method === 'HEAD' ? 'GET' : req.method;
  const seg = p.split('/').filter(Boolean);
  const only = (...ms: string[]) => {
    if (!ms.includes(method)) fail(405, 'method_not_allowed', undefined, { Allow: ms.join(', ') });
  };
  if (method !== 'GET') {
    const origin = req.headers.get('origin');
    // without PUBLIC_ORIGIN only the host counts: a proxy in front may speak https while we hear http
    const ours = env.PUBLIC_ORIGIN ? origin === env.PUBLIC_ORIGIN : URL.parse(origin ?? '')?.host === url.host;
    if (origin && !ours) fail(403, 'bad_origin');
    // Counters and names check the switch themselves (a beacon must not fail, a name can be taken away at any time).
    // Moderation always works, and so does taking back what is one's own.
    const free = method === 'DELETE' || ['admin', 'mine', 'e', 'me'].includes(seg[1]);
    if (seg[0] === 'api' && !free && (await isReadOnly(env))) fail(503, 'read_only');
  }
  if (p === '/') {
    only('GET');
    return homePage(req, env, 'home');
  }
  if (p === '/galeri' || p === '/galeri/') {
    only('GET');
    return homePage(req, env, 'gallery');
  }
  if (isTextPage(p)) {
    only('GET');
    return textPage(req, env);
  }
  if (!OURS.test(p) && isMissing(p)) {
    only('GET');
    return missingPage(req, env);
  }
  if (seg[0] === 'e' && seg.length === 2) {
    only('GET');
    return designPage(req, env, seg[1]);
  }
  if (seg[0] === 'il' && seg.length === 2) {
    only('GET');
    return provincePage(req, env, seg[1]);
  }
  if (seg[0] === 'i' && seg.length === 3 && ID.test(seg[1]) && IMAGE_FILE.test(seg[2])) {
    only('GET');
    return image(env, seg[1], seg[2]);
  }
  if (p === '/sitemap.xml') {
    only('GET');
    return sitemap(req, env);
  }
  if (seg[0] === 'yonetim' && seg.length <= 2) {
    only('GET');
    return adminPage(req, env, seg[1] ?? 'index.html');
  }
  if (seg[0] !== 'api') fail(404, 'not_found');
  const [, a, id, sub, kind] = seg;
  if (a === 'health' && seg.length === 2) {
    only('GET');
    return json({ ok: true, time: nowS(env), readOnly: await isReadOnly(env) }); // asks the database
  }
  if (a === 'config' && seg.length === 2) {
    only('GET');
    return json({ readOnly: await isReadOnly(env), photos: !!env.photos } satisfies Config, 200, 'public, max-age=60');
  }
  if (a === 'league' && seg.length === 2) {
    only('GET');
    return league(env, q);
  }
  if (a === 'e' && seg.length === 2) {
    only('POST');
    return countEvent(req, env);
  }
  if (a === 'mine' && seg.length === 2) {
    only('POST');
    return mine(req, env);
  }
  if (a === 'me' && seg.length === 2) {
    only('PUT');
    return putName(req, env);
  }
  if (a === 'photos') {
    if (seg.length === 2) {
      only('POST');
      return createPhotoSet(req, env);
    }
    if (seg.length === 3 && ID.test(id)) {
      only('DELETE');
      return removePhotoSet(req, env, id);
    }
    if (seg.length === 4 && ID.test(id) && PHOTO_NUMBER.test(sub)) {
      only('PUT');
      return putPhoto(req, env, id, Number(sub));
    }
    fail(404, 'not_found');
  }
  if (a === 'admin') return adminApi(req, env, seg.slice(2), q);
  if (a !== 'designs') fail(404, 'not_found');
  if (seg.length === 2) {
    only('GET', 'POST');
    return method === 'POST' ? create(req, env) : list(env, q);
  }
  if (!ID.test(id)) fail(404, 'not_found');
  if (seg.length === 3) {
    only('GET', 'PUT', 'DELETE');
    if (method === 'PUT') return update(req, env, id);
    if (method === 'DELETE') return removeOwn(req, env, id);
    return readOne(env, id);
  }
  if (seg.length === 4 && sub === 'rating') {
    only('PUT');
    return rate(req, env, id);
  }
  if (seg.length === 4 && sub === 'ratings') {
    only('GET');
    return teas(env, id, q);
  }
  if (seg.length === 4 && sub === 'view') {
    only('POST');
    return view(req, env, id);
  }
  if (seg.length === 4 && sub === 'report') {
    only('POST');
    return report(req, env, id);
  }
  if (seg.length === 5 && sub === 'image' && (kind === 'og' || kind === 'thumb')) {
    only('PUT');
    return upload(req, env, id, kind);
  }
  return fail(404, 'not_found');
}

/** connection errors, and the classes 08 (connection), 53 (resources) and 57 (stopped, timeout) of PostgreSQL */
const databaseAway = (e: unknown) => {
  const code = String((e as { code?: unknown })?.code ?? '');
  return (
    /^(ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|08|53|57)/.test(code) || /connection t/i.test((e as Error)?.message ?? '')
  );
};

export async function handle(req: Request, env: Env): Promise<Response> {
  try {
    if (!env.SECRET || env.SECRET.length < 16) fail(500, 'misconfigured');
    // The Origin header is compared as text: "https://Site.com/" must mean the same as "https://site.com".
    if (env.PUBLIC_ORIGIN) {
      const origin = URL.parse(env.PUBLIC_ORIGIN)?.origin;
      if (!origin?.startsWith('http')) fail(500, 'misconfigured');
      if (origin !== env.PUBLIC_ORIGIN) env = { ...env, PUBLIC_ORIGIN: origin };
    }
    const res = await route(req, env);
    return req.method === 'HEAD' ? new Response(null, res) : res;
  } catch (e) {
    if (e instanceof Err) return json({ error: { code: e.code, ...e.extra } }, e.status, 'no-store', e.headers);
    // only method, path and message: no addresses, headers or bodies in the log
    console.error('unhandled', req.method, new URL(req.url).pathname, e instanceof Error ? e.message : e);
    // the database is away, restarting or too slow: the client offers the link that carries the house itself
    if (databaseAway(e)) return json({ error: { code: 'busy' } }, 503, 'no-store', { 'Retry-After': '120' });
    return json({ error: { code: 'server_error' } }, 500);
  }
}

/** Every hour: old limits, reports, event counts, sessions and photos. */
export async function cleanup(env: Env): Promise<void> {
  const t = nowS(env);
  await env.db.run('DELETE FROM limits WHERE win < $1', [t - 86400]);
  if (await env.db.run('DELETE FROM reports WHERE at < $1', [t - 180 * 86400]))
    await env.db.run(
      'UPDATE designs SET nrep = (SELECT count(*) FROM reports WHERE design = designs.id) WHERE nrep > 0',
    );
  await env.db.run('DELETE FROM counters WHERE day < $1', [
    new Date((t - 400 * 86400) * 1000).toISOString().slice(0, 10),
  ]);
  await cleanupSessions(env);
  await cleanupPhotos(env);
  await cleanupNames(env);
}
