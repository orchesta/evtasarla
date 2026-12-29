// Publishing, reading, listing, rating, views, reports and pictures.

import { type Card, type Design, type Rated, REPORT_REASONS, type Sort } from '../app/api/types.ts';
import type { House } from '../app/core/model.ts';
import { LIMITS, STYLE_IDS } from '../app/core/model.ts';
import { fitsTheme, themeOf } from '../app/core/theme.ts';
import { checkAuthor, checkName, type Issue, validateHouse } from '../app/core/validate.ts';
import { challenge } from './challenge.ts';
import type { Queries } from './db.ts';
import {
  clientIp,
  deviceHash,
  type Env,
  Err,
  empty,
  type Fields,
  fail,
  hmac,
  json,
  limit,
  memLimit,
  NOSNIFF,
  notBanned,
  nowS,
  randomId,
  readBytes,
  readJson,
  reportNetwork,
  sha,
  tooMany,
  voteNetwork,
  weekOf,
} from './http.ts';
import { cleanImage } from './images.ts';
import { type Mark, moderate } from './moderate.ts';
import { teaName } from './raters.ts';

export const VIEW_EPOCH = 1767225600; // 2026-01-01, origin of the trend score
const PRIOR_N = 5,
  PRIOR_M = 3.5;
/** Rating count and sum pulled toward 3.5 by five imaginary votes. */
export const BAYES_SQL = `((${PRIOR_N * PRIOR_M} + rsum) * 1.0 / (${PRIOR_N} + rn))`;
const FRESH_SQL = (created: string) => `(${created} - ${VIEW_EPOCH}) / 129600.0`;
/** Time invariant "hot": 36 hours of freshness weigh as much as 10x the points. No timer needed. */
export const HOT_SQL = `(log(greatest(1.0, 1 + 3 * remixes + (rsum - 2.5 * rn) + views / 50.0)) + ${FRESH_SQL('created')})`;
/** ratings a house needs before "top" shows it */
export const TOP_MIN_RATINGS = 3;
/** votes on one house from one network: a family or a dormitory, not a script */
const PER_NET_VOTES = 8;
/** publishes and changes a minute from one address, checked before the house is read and scored */
const PER_MINUTE = 30;
export const SEED_OWNER = 'seed';
/** Cyrillic letters that look like the ones in our name */
const LATIN: Record<string, string> = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', ѕ: 's', ѵ: 'v' };
/** our own nickname, also when spelled with dots, spaces or look-alike letter forms */
export const reserved = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[аеорсѕѵ]/g, c => LATIN[c])
    .replace(/[^a-z]/g, '') === 'evtasarla';

const C_LIST = 'public, max-age=30, s-maxage=60, stale-while-revalidate=300';
export const C_ONE = 'public, max-age=15, s-maxage=30';
export const ID = /^[0-9a-z]{10}$/;

// ---------- rows ----------
/** the source of a remix is named only while everybody may see it */
const CARD = `id, name, author, province, style, usta, thumb_img, og_img, created, updated, status, listed, reviewed, rn, rsum, bayes, hot, views, remixes,
  (SELECT p.id FROM designs p WHERE p.id = designs.parent AND p.pub) AS parent`;
export interface Row {
  id: string;
  name: string;
  author: string;
  province: number | null;
  style: Card['style'];
  parent: string | null;
  usta: number | null;
  thumb_img: string | null;
  og_img: string | null;
  created: number;
  updated: number;
  status: number;
  listed: boolean;
  reviewed: boolean;
  ai: Mark;
  rn: number;
  rsum: number;
  bayes: number;
  hot: number;
  views: number;
  remixes: number;
  house?: string;
  lang?: 'tr' | 'en';
  owner?: string;
  key_hash?: string;
  week?: number;
  nrep?: number;
}
export const imgUrl = (key: string | null) => (key ? `/i/${key}` : null);
export const gated = (env: Env, r: { reviewed: boolean }) => env.IMAGE_GATE === 'review' && !r.reviewed;
export function card(env: Env, r: Row): Card {
  return {
    id: r.id,
    name: r.name,
    author: r.author,
    province: r.province,
    style: r.style,
    remixOf: r.parent,
    usta: r.usta,
    rating: { count: r.rn, avg: r.rn ? Math.round((r.rsum / r.rn) * 10) / 10 : null },
    views: r.views,
    remixes: r.remixes,
    created: r.created,
    updated: r.updated,
    thumb: gated(env, r) ? null : imgUrl(r.thumb_img),
    og: gated(env, r) ? null : imgUrl(r.og_img),
  };
}
export async function getRow(env: Env, id: string): Promise<Row | null> {
  return ID.test(id) ? env.db.one<Row>('SELECT * FROM designs WHERE id = $1', [id]) : null;
}
const visible = (r: Row | null): Row => {
  if (!r) throw new Err(404, 'not_found');
  if (r.status !== 0) throw new Err(410, 'hidden');
  return r;
};
export const visibleRow = async (env: Env, id: string) => visible(await getRow(env, id));
export async function full(env: Env, r: Row): Promise<Design> {
  const chain: Design['chain'] = []; // attribution, nearest first
  if (r.parent) {
    const found = await env.db.all<{ id: string; name: string; author: string; pub: boolean }>(
      `WITH RECURSIVE c (id, parent, name, author, pub, n) AS (
         SELECT id, parent, name, author, pub, 1 FROM designs WHERE id = $1
         UNION ALL SELECT d.id, d.parent, d.name, d.author, d.pub, c.n + 1 FROM designs d JOIN c ON d.id = c.parent WHERE c.n < 5)
       SELECT id, name, author, pub FROM c ORDER BY n`,
      [r.parent],
    );
    const nobody = { id: null, name: null, author: null };
    // hidden houses and those that only people with the link know stay unnamed
    for (const p of found) chain.push(p.pub ? { id: p.id, name: p.name, author: p.author } : nobody);
    if (!found.length) chain.push(nobody);
  }
  return {
    ...card(env, r),
    remixOf: chain[0]?.id ?? null,
    lang: r.lang ?? 'tr',
    listed: r.listed,
    chain,
    house: JSON.parse(r.house!),
  };
}

// ---------- create / update ----------
export interface Meta {
  name: string;
  author: string;
  province: number | null;
  /** null: the client did not say */
  listed: boolean | null;
  lang: string;
  house: string;
  style: string;
  model: House;
}

const issueError = (errors: Issue[]): never => {
  const e = errors[0];
  const field = 'house' + (e.path ? '.' + e.path : '');
  if (e.code === 'unsupported_version') return fail(422, 'unsupported_version', { field });
  if (e.code === 'too_large' || e.code === 'too_many') return fail(413, 'house_too_large', { field });
  if (e.code === 'text_too_long' || e.code === 'link_not_allowed') return fail(422, e.code, { field: 'house.name' });
  return fail(422, 'invalid_house', { field, errors: errors.slice(0, 10) });
};
/** Slow for a hostile house, so it comes after every limit. */
export function usta(env: Env, house: House): number | null {
  try {
    const score = env.usta?.(house);
    return typeof score === 'number' && Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : null;
  } catch (e) {
    console.error('usta failed', e instanceof Error ? e.message : e);
    return null;
  }
}
/** Checks everything a client may send about a design. */
export function readMeta(b: Fields, opts: { seed?: boolean } = {}): Meta {
  const v = validateHouse(b.house);
  if (!v.ok) return issueError(v.errors);
  const h = v.house;
  const name = checkName(h.name);
  if (name.code) fail(422, name.code, { field: 'house.name' });
  const author = checkAuthor(b.author);
  if (author.code) fail(422, author.code, { field: 'author' });
  if (!opts.seed && reserved(author.name)) fail(422, 'reserved_name', { field: 'author' });
  const province = b.province === undefined ? h.province : b.province;
  if (province !== null && !(Number.isInteger(province) && province >= 1 && province <= 81))
    fail(422, 'invalid_field', { field: 'province' });
  h.province = province;
  const lang = b.lang ?? 'tr';
  if (lang !== 'tr' && lang !== 'en') fail(422, 'invalid_field', { field: 'lang' });
  return {
    name: name.name,
    author: author.name,
    province,
    listed: typeof b.listed === 'boolean' ? b.listed : null,
    lang,
    house: JSON.stringify(h),
    style: h.style,
    model: h,
  };
}

export async function insertDesign(
  q: Queries,
  row: { id: string; keyHash: string; owner: string; parent: string | null; at: number; ai?: Mark },
  m: Meta,
  score: number | null,
): Promise<void> {
  const week = weekOf(row.at);
  await q.run(
    `INSERT INTO designs (id, key_hash, owner, parent, created, updated, week, ai, name, author, province, style, lang, house, usta, listed, themed, hot)
     VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, ${FRESH_SQL('$5::bigint')})`,
    [
      row.id,
      row.keyHash,
      row.owner,
      row.parent,
      row.at,
      week,
      row.ai ?? 0,
      m.name,
      m.author,
      m.province,
      m.style,
      m.lang,
      m.house,
      score,
      m.listed ?? true,
      fitsTheme(m.model, themeOf(week)),
    ],
  );
}
/** a remix more or less; an own copy does not count */
async function countRemix(q: Queries, parent: string, by: string, step: 1 | -1): Promise<void> {
  const counted = await q.run(
    'UPDATE designs SET remixes = greatest(0, remixes + $3::int) WHERE id = $1 AND owner <> $2',
    [parent, by, step],
  );
  if (counted) await q.run(`UPDATE designs SET hot = ${HOT_SQL} WHERE id = $1`, [parent]);
}

export async function create(req: Request, env: Env): Promise<Response> {
  const dev = await deviceHash(req, env);
  if (!memLimit(env, 'write:' + clientIp(req), PER_MINUTE)) tooMany(60);
  const b = await readJson(req, LIMITS.bodyBytes);
  const m = readMeta(b);
  await notBanned(env, dev);
  await challenge(req, env);
  await limit(req, env, 'create', dev);
  const ai = await moderate(req, env, dev, m.name, m.author);
  let parent: string | null = null;
  if (b.remixOf != null) {
    if (typeof b.remixOf !== 'string' || !ID.test(b.remixOf)) fail(422, 'invalid_field', { field: 'remixOf' });
    const p = await getRow(env, b.remixOf);
    if (p && p.status === 0) parent = p.id; // a vanished source must not block publishing
  }
  const id = randomId(10),
    editKey = randomId(32),
    keyHash = await sha(editKey);
  const score = usta(env, m.model);
  await env.db.tx(async q => {
    await insertDesign(q, { id, keyHash, owner: dev, parent, at: nowS(env), ai }, m, score);
    if (parent) await countRemix(q, parent, dev, 1);
  });
  const row = (await getRow(env, id))!;
  return json(
    { id, editKey, url: `${env.PUBLIC_ORIGIN ?? new URL(req.url).origin}/e/${id}`, design: await full(env, row) },
    201,
  );
}

async function owned(req: Request, env: Env, id: string): Promise<Row> {
  const m = /^Bearer ([0-9a-z]{32})$/.exec(req.headers.get('authorization') ?? '');
  if (!m) fail(401, 'edit_key_required');
  const r = await getRow(env, id);
  if (!r) fail(404, 'not_found');
  if ((await sha(m![1])) !== r!.key_hash) fail(403, 'wrong_edit_key');
  return r!;
}

export async function update(req: Request, env: Env, id: string): Promise<Response> {
  const r = await owned(req, env, id);
  if (r.status === 2) fail(410, 'hidden');
  await notBanned(env, r.owner!);
  if (!memLimit(env, 'write:' + clientIp(req), PER_MINUTE)) tooMany(60);
  const m = readMeta(await readJson(req, LIMITS.bodyBytes));
  await limit(req, env, 'update', r.owner!);
  const renamed = m.name !== r.name || m.author !== r.author;
  const ai = renamed ? await moderate(req, env, r.owner!, m.name, m.author) : r.ai;
  const found = await env.db.run(
    // compared with the row as it is now: an admin may have approved another version while this request was on its way
    `UPDATE designs SET name = $2, author = $3, province = $4, style = $5, lang = $6, house = $7, usta = $8, listed = $9,
       reviewed = reviewed AND name = $2 AND author = $3 AND house = $7, updated = $10, ai = $11, themed = $12 WHERE id = $1`,
    [
      id,
      m.name,
      m.author,
      m.province,
      m.style,
      m.lang,
      m.house,
      usta(env, m.model),
      m.listed ?? r.listed,
      nowS(env),
      ai,
      fitsTheme(m.model, themeOf(r.week!)),
    ],
  );
  const after = found ? await getRow(env, id) : null;
  if (!after) throw new Err(404, 'not_found'); // deleted while this request was running
  return json({ design: await full(env, after) });
}

/** The house, its votes, its reports and its pictures. Remixes of it stay. */
export async function destroy(env: Env, id: string): Promise<void> {
  // The row goes first and hands back what it held: of two parallel deletes only one gets it, and a picture uploaded
  // a moment ago is not left behind. Votes and reports go with the row.
  const gone = await env.db.tx(async q => {
    const row = await q.one<Pick<Row, 'parent' | 'og_img' | 'thumb_img'> & { owner: string }>(
      'DELETE FROM designs WHERE id = $1 RETURNING parent, owner, og_img, thumb_img',
      [id],
    );
    if (row?.parent) await countRemix(q, row.parent, row.owner, -1);
    return row;
  });
  for (const key of [gone?.og_img, gone?.thumb_img]) if (key) await env.images.delete(key);
}
export async function removeOwn(req: Request, env: Env, id: string): Promise<Response> {
  const r = await owned(req, env, id);
  await limit(req, env, 'update');
  await destroy(env, r.id);
  return empty();
}
export async function readOne(env: Env, id: string): Promise<Response> {
  return json({ design: await full(env, await visibleRow(env, id)) }, 200, C_ONE);
}

// ---------- lists ----------
const SORT_COL = {
  trend: 'hot',
  new: 'created',
  week: 'bayes',
  theme: 'bayes',
  top: 'bayes',
} as const satisfies Record<Sort, keyof Row>;
const weekly = (sort: Sort) => sort === 'week' || sort === 'theme';
const b64 = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** whole = the list is sorted by a column of integers */
export function cursor(q: URLSearchParams, whole: boolean): [number, string] | null {
  const c = q.get('cursor');
  if (!c) return null;
  try {
    const v = JSON.parse(atob(c.replace(/-/g, '+').replace(/_/g, '/')));
    const good = whole ? Number.isSafeInteger(v?.[0]) : Number.isFinite(v?.[0]);
    if (Array.isArray(v) && good && typeof v[1] === 'string' && ID.test(v[1])) return [v[0], v[1]];
  } catch {
    /* fall through */
  }
  return fail(400, 'bad_cursor');
}
export const nextCursor = (key: number, id: string) => b64(JSON.stringify([key, id]));
/** Builds the list SQL; exported so the tests can check every query plan. */
export function listSql(sort: Sort, filter: 'province' | 'style' | 'remixOf' | null, after: boolean): string {
  const col = SORT_COL[sort],
    where = ['pub'];
  if (sort === 'top') where.push(`rn >= ${TOP_MIN_RATINGS}`);
  if (sort === 'theme') where.push('themed');
  let p = 1;
  if (filter) {
    const c = filter === 'remixOf' ? 'parent' : filter;
    where.push(`${c} = $${p++}`);
  }
  if (weekly(sort)) where.push(`week = $${p++}`);
  if (after) {
    where.push(`(${col}, id) < ($${p}, $${p + 1})`);
    p += 2;
  }
  return `SELECT ${CARD} FROM designs WHERE ${where.join(' AND ')} ORDER BY ${col} DESC, id DESC LIMIT $${p}`;
}
export async function list(env: Env, q: URLSearchParams): Promise<Response> {
  const given = (['province', 'style', 'remixOf'] as const).filter(k => q.has(k));
  if (given.length > 1) fail(400, 'one_filter_only');
  const filter = given[0] ?? null;
  const sort = (q.get('sort') ?? (filter ? 'new' : 'trend')) as Sort;
  const allowed: Sort[] =
    filter === 'remixOf' ? ['new'] : filter ? ['new', 'top'] : ['trend', 'new', 'week', 'theme', 'top'];
  if (!allowed.includes(sort)) fail(400, 'bad_sort', { allowed });
  const limitN = Number(q.get('limit') ?? 24);
  if (!Number.isInteger(limitN) || limitN < 1 || limitN > 48) fail(400, 'bad_limit');
  const args: unknown[] = [];
  if (filter) {
    const v = q.get(filter)!;
    const ok =
      filter === 'province'
        ? /^\d{1,2}$/.test(v) && +v >= 1 && +v <= 81
        : filter === 'style'
          ? (STYLE_IDS as readonly string[]).includes(v)
          : ID.test(v);
    if (!ok) fail(400, 'bad_filter', { field: filter });
    args.push(filter === 'province' ? +v : v);
  }
  if (weekly(sort)) args.push(weekOf(nowS(env)) - (q.get('week') === 'prev' ? 1 : 0));
  const after = cursor(q, SORT_COL[sort] === 'created');
  if (after) args.push(...after);
  args.push(limitN + 1);
  const rows = await env.db.all<Row>(listSql(sort, filter, !!after), args);
  const more = rows.length > limitN,
    page = rows.slice(0, limitN);
  const last = page[page.length - 1];
  return json(
    { items: page.map(r => card(env, r)), next: more ? nextCursor(last[SORT_COL[sort]], last.id) : null },
    200,
    C_LIST,
  );
}

/** State of the caller's own houses, hidden ones included. */
export async function mine(req: Request, env: Env): Promise<Response> {
  const b = await readJson(req, 8192);
  if (!Array.isArray(b.items) || b.items.length > 24) fail(422, 'invalid_field', { field: 'items' });
  if (!memLimit(env, 'mine:' + clientIp(req), 30)) tooMany(60);
  const rows = await env.db.all<Row>('SELECT * FROM designs WHERE id = ANY($1::text[])', [
    b.items.flatMap((it: { id?: unknown } | null) => (typeof it?.id === 'string' && ID.test(it.id) ? [it.id] : [])),
  ]);
  const found = new Map(rows.map(r => [r.id, r]));
  const items = [];
  for (const it of b.items) {
    const r = found.get(it?.id);
    if (!r || typeof it.key !== 'string' || (await sha(it.key)) !== r.key_hash) {
      items.push({ id: typeof it?.id === 'string' ? it.id.slice(0, 10) : '', ok: false });
      continue;
    }
    items.push({
      id: r.id,
      ok: true,
      hidden: r.status !== 0,
      listed: r.listed,
      design: card({ ...env, IMAGE_GATE: 'open' }, r),
    });
  }
  return json({ items });
}

// ---------- rating, view, report ----------
export async function rate(req: Request, env: Env, id: string): Promise<Response> {
  const dev = await deviceHash(req, env);
  const b = await readJson(req, 256);
  const stars = b.stars;
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) fail(422, 'invalid_field', { field: 'stars' });
  await notBanned(env, dev);
  // A device id is only a word the visitor sends, and a new one is a new voter. So a device nobody has seen yet, neither
  // rating nor publishing, first shows that there is a person; afterwards it is not asked again.
  if (
    env.TURNSTILE_SECRET &&
    !(await env.db.one(
      'SELECT 1 FROM ratings WHERE voter = $1 UNION ALL SELECT 1 FROM designs WHERE owner = $1 LIMIT 1',
      [dev],
    ))
  )
    await challenge(req, env);
  await limit(req, env, 'rate', dev);
  const net = await hmac(env.SECRET, `net:${id}:${voteNetwork(req)}`);
  const row = await env.db.tx(async q => {
    // the lock on the house puts parallel votes for it in a line, so none slips past the cap and no sum is lost
    const r = visible(await q.one<Row>('SELECT * FROM designs WHERE id = $1 FOR UPDATE', [id]));
    if (r.owner === dev) fail(403, 'own_design');
    const old = await q.one<{ stars: number }>('SELECT stars FROM ratings WHERE design = $1 AND voter = $2', [id, dev]);
    if (!old) {
      const same = await q.one<{ n: number }>('SELECT count(*)::int AS n FROM ratings WHERE design = $1 AND net = $2', [
        id,
        net,
      ]);
      if (same!.n >= PER_NET_VOTES) fail(429, 'network_vote_limit');
    }
    await q.run(
      `INSERT INTO ratings (design, voter, net, stars, at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (design, voter) DO UPDATE SET stars = excluded.stars, at = excluded.at`,
      [id, dev, net, stars, nowS(env)],
    );
    await q.run('UPDATE designs SET rn = $2, rsum = $3 WHERE id = $1', [
      id,
      r.rn + (old ? 0 : 1),
      r.rsum + stars - (old?.stars ?? 0),
    ]);
    return q.one<Row>(`UPDATE designs SET bayes = ${BAYES_SQL}, hot = ${HOT_SQL} WHERE id = $1 RETURNING *`, [id]);
  });
  return json({ stars, rating: card(env, row!).rating, me: await teaName(env.db, dev) } satisfies Rated);
}

export async function view(req: Request, env: Env, id: string): Promise<Response> {
  // memory only: views are cheap decoration, not worth a rate limit write. A few a day from one address, because phones
  // share addresses, but not so many that somebody could push a house up the trending list.
  const ip = clientIp(req);
  if (
    ID.test(id) &&
    memLimit(env, `va:${ip}`, 60) &&
    memLimit(env, `v:${ip}:${id}`, 2) &&
    memLimit(env, `vd:${ip}:${id}`, 6, 86400)
  ) {
    const r = await env.db.one<{ views: number }>(
      'UPDATE designs SET views = views + 1 WHERE id = $1 AND status = 0 RETURNING views',
      [id],
    );
    if (r && r.views % 50 === 0) await env.db.run(`UPDATE designs SET hot = ${HOT_SQL} WHERE id = $1`, [id]);
  }
  return empty();
}

/** reports from this many different networks hide a house until a person has looked; the bar rises with popularity */
export const hideThreshold = (ratings: number) => 5 + Math.floor(ratings / 5);
export async function report(req: Request, env: Env, id: string): Promise<Response> {
  const dev = await deviceHash(req, env);
  const b = await readJson(req, 2048);
  if (!(REPORT_REASONS as readonly string[]).includes(b.reason)) fail(422, 'invalid_field', { field: 'reason' });
  if (b.note !== undefined && typeof b.note !== 'string') fail(422, 'invalid_field', { field: 'note' });
  const note = [...(b.note ?? '').replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, ' ')].slice(0, 200).join('');
  await notBanned(env, dev);
  await challenge(req, env);
  await limit(req, env, 'report', dev);
  const net = await hmac(env.SECRET, `net:${id}:${reportNetwork(req)}`);
  await env.db.tx(async q => {
    const r = visible(await q.one<Row>('SELECT * FROM designs WHERE id = $1 FOR UPDATE', [id]));
    await q.run(
      'INSERT INTO reports (design, voter, net, reason, note, at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING',
      [id, dev, net, b.reason, note, nowS(env)],
    );
    const { n, nets } = (await q.one<{ n: number; nets: number }>(
      'SELECT count(*)::int AS n, count(DISTINCT net)::int AS nets FROM reports WHERE design = $1',
      [id],
    ))!;
    // approved or well loved houses are never hidden by the crowd, they only show up in the admin queue
    const safe = r.reviewed || (r.rn >= 10 && r.bayes >= 4);
    const hide = !safe && nets >= hideThreshold(r.rn);
    await q.run('UPDATE designs SET nrep = $2, status = $3, updated = $4 WHERE id = $1', [
      id,
      n,
      hide ? 1 : 0,
      hide ? nowS(env) : r.updated,
    ]);
  });
  return json({ ok: true }, 202);
}

// ---------- pictures ----------
const IMG_RULES = {
  og: { types: ['image/jpeg'], bytes: 300 * 1024, size: (w: number, h: number) => w === 1200 && h === 630 },
  // the poster: 4:5 (one pixel of rounding), 480x600 to 960x1200
  thumb: {
    types: ['image/jpeg', 'image/webp'],
    bytes: 150 * 1024,
    size: (w: number, h: number) => w >= 480 && w <= 960 && Math.abs(w * 5 - h * 4) <= 4,
  },
} as const;
export type ImageKind = keyof typeof IMG_RULES;

/** Checks a picture, draws it anew, stores it and puts it in the place of the old one. */
export async function storeImage(env: Env, id: string, kind: ImageKind, bytes: Uint8Array): Promise<Response> {
  const rule = IMG_RULES[kind];
  const img = cleanImage(bytes);
  if (!img || !(rule.types as readonly string[]).includes(img.type)) throw new Err(415, 'bad_image');
  if (!rule.size(img.w, img.h)) fail(422, 'bad_image_size', { width: img.w, height: img.h });
  const card = kind === 'thumb',
    drawn = await env.redraw(img, card);
  if (!drawn) throw new Err(415, 'bad_image');
  const key = `${id}/${kind}-${randomId(8)}.${card ? 'webp' : 'jpg'}`;
  await env.images.put(key, drawn, card ? 'image/webp' : 'image/jpeg');
  const col = kind === 'og' ? 'og_img' : 'thumb_img';
  const before = await env.db.tx(async q => {
    const row = await q.one<{ old: string | null }>(`SELECT ${col} AS old FROM designs WHERE id = $1 FOR UPDATE`, [id]);
    if (row)
      await q.run(`UPDATE designs SET ${col} = $2, reviewed = false, updated = $3 WHERE id = $1`, [id, key, nowS(env)]);
    return row;
  });
  // the house was deleted meanwhile: the new file goes; otherwise the old one
  const useless = before ? before.old : key;
  if (useless) await env.images.delete(useless);
  if (!before) fail(404, 'not_found');
  const url = env.IMAGE_GATE === 'review' ? null : imgUrl(key); // after approval everybody gets it from the design
  return json({ url, width: img.w, height: img.h }, 201);
}
/** Card pictures from before 1.0.2 were stored as large as they came. The picture stays the same, so its approval does too. */
export async function lightenCards(env: Env): Promise<void> {
  const rows = await env.db.all<{ id: string; old: string }>(
    "SELECT id, thumb_img AS old FROM designs WHERE thumb_img LIKE '%.jpg'",
  );
  for (const { id, old } of rows) {
    const bytes = await env.images.get(old),
      img = bytes && cleanImage(bytes),
      drawn = img && (await env.redraw(img, true));
    if (!drawn) continue;
    const key = `${id}/thumb-${randomId(8)}.webp`;
    await env.images.put(key, drawn, 'image/webp');
    const done = await env.db.run('UPDATE designs SET thumb_img = $2 WHERE id = $1 AND thumb_img = $3', [id, key, old]);
    await env.images.delete(done ? old : key); // somebody has sent a new one or deleted the house meanwhile
  }
}
/** raised when the score counts differently; the stored ones are then worked out again, once */
const COUNTED = '2';
/** The scores and themes of the houses that were published under older rules. */
export async function recount(env: Env): Promise<void> {
  if (!env.usta) return;
  const seen = await env.db.one<{ v: string }>("SELECT v FROM settings WHERE k = 'counted'");
  if (seen?.v === COUNTED) return;
  for (let after = ''; ; ) {
    const rows = await env.db.all<Pick<Row, 'id' | 'usta'> & { house: string; week: number }>(
      'SELECT id, usta, house, week FROM designs WHERE id > $1 ORDER BY id LIMIT 100',
      [after],
    );
    if (!rows.length) break;
    for (const { id, usta: old, house, week } of rows) {
      const v = validateHouse(JSON.parse(house));
      if (v.ok)
        // not when the owner has changed the house meanwhile
        await env.db.run('UPDATE designs SET usta = $2, themed = $3 WHERE id = $1 AND house = $4', [
          id,
          usta(env, v.house) ?? old,
          fitsTheme(v.house, themeOf(week)),
          house,
        ]);
    }
    after = rows[rows.length - 1].id;
  }
  await env.db.run("INSERT INTO settings (k, v) VALUES ('counted', $1) ON CONFLICT (k) DO UPDATE SET v = excluded.v", [
    COUNTED,
  ]);
}
export async function upload(req: Request, env: Env, id: string, kind: ImageKind): Promise<Response> {
  const r = await owned(req, env, id);
  if (r.status === 2) fail(410, 'hidden');
  await notBanned(env, r.owner!);
  await limit(req, env, 'upload', r.owner!);
  return storeImage(env, id, kind, await readBytes(req, IMG_RULES[kind].bytes));
}
export const IMAGE_FILE = /^(og|thumb)-[0-9a-z]{8}\.(jpg|webp)$/;
export function imageResponse(body: Uint8Array, file: string, cache: string): Response {
  return new Response(body as BodyInit, {
    headers: {
      'Content-Type': file.endsWith('.jpg') ? 'image/jpeg' : 'image/webp',
      'Cache-Control': cache,
      ...NOSNIFF,
      'Content-Disposition': 'inline',
      'Content-Security-Policy': "default-src 'none'",
      'Cross-Origin-Resource-Policy': 'cross-origin',
    },
  });
}
export async function image(env: Env, id: string, file: string): Promise<Response> {
  const key = `${id}/${file}`;
  const r = await getRow(env, id);
  if (r?.status !== 0 || gated(env, r) || (r.og_img !== key && r.thumb_img !== key)) fail(404, 'not_found');
  const bytes = await env.images.get(key);
  if (!bytes) throw new Err(404, 'not_found');
  // a new picture has a new name; the short time in the shared cache is for pictures that were taken down
  return imageResponse(bytes, file, 'public, max-age=86400, s-maxage=600');
}
