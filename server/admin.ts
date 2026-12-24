// The moderation API (/api/admin, behind auth.ts) and the static page at /yonetim.
import { login, logout, note, signedIn } from './auth.ts';
import {
  card,
  cursor,
  destroy,
  getRow,
  ID,
  IMAGE_FILE,
  imageResponse,
  nextCursor,
  type Row,
  SEED_OWNER,
} from './designs.ts';
import { counterTable } from './events.ts';
import { type Env, Err, fail, isReadOnly, json, nowS, readJson, securityHeaders } from './http.ts';
import { updateLeague } from './league.ts';
import { PHOTOS_WAIT, photoAct, photoFile, photoQueue } from './photos.ts';
import { forgetName, nameAct, nameQueue } from './raters.ts';

const PAGE_SIZE = 30;
const MAX_IDS = 30;

/** a mark of everything an admin judges; it changes with the name, the house and each picture */
const CONTENT = `encode(sha256(convert_to(concat_ws(E'\\n', name, author, house, og_img, thumb_img), 'UTF8')), 'hex')`;
const ADMIN_ROW = `SELECT *, ${CONTENT} AS content, (SELECT count(*)::int FROM designs x WHERE x.owner = designs.owner) AS by_device,
  EXISTS (SELECT 1 FROM bans b WHERE b.device = designs.owner) AS banned FROM designs`;
interface AdminRow extends Row {
  by_device: number;
  content: string;
  banned: boolean;
}

async function adminItems(env: Env, rows: AdminRow[]) {
  const reported = rows.filter(r => r.nrep).map(r => r.id);
  const reports = reported.length
    ? await env.db.all<{ design: string; reason: string; note: string; at: number }>(
        'SELECT design, reason, note, at FROM reports WHERE design = ANY($1) ORDER BY at DESC LIMIT 300',
        [reported],
      )
    : [];
  return rows.map(r => ({
    ...card({ ...env, IMAGE_GATE: 'open' }, r),
    provinceName: env.provinces?.get(r.province ?? 0),
    content: r.content,
    status: r.status,
    reviewed: r.reviewed,
    listed: r.listed,
    ai: r.ai,
    reportCount: r.nrep ?? 0,
    reports: reports.filter(x => x.design === r.id).map(({ reason, note, at }) => ({ reason, note, at })),
    device: r.owner,
    byDevice: r.by_device,
    banned: r.banned,
  }));
}

/** without capitals and Turkish marks, so "ayse" finds "Ayşe" and "IŞIK" finds "ışık", whatever language the database has */
const folded = (v: string) => `lower(translate(${v}, 'ÇĞIİÖŞÜÂÎÛçğıöşüâîû', 'cgiiosuaiucgiosuaiu') COLLATE "C")`;
const has = (column: string) => `position(${folded('$1::text')} in ${folded(column)}) > 0`;
/** each list: the column it is sorted by, largest first, and what belongs in it; $1 is the device or the text asked for */
const LISTS: Record<string, [column: 'created' | 'updated' | 'nrep', where: string]> = {
  new: ['created', 'NOT reviewed'],
  reported: ['nrep', 'nrep > 0 AND status <> 2'],
  flagged: ['updated', 'ai = 2 AND NOT reviewed'],
  hidden: ['updated', 'status > 0'],
  all: ['created', 'true'],
  device: ['created', 'owner = $1'],
  // an id, a link that ends in one, or a part of the house's or the maker's name
  search: [
    'created',
    `(id = substring($1::text from '([0-9a-z]{10})/?([?#].*)?$') OR ${has('name')} OR ${has('author')})`,
  ],
};
const MAX_SEARCH = 200;

async function queue(env: Env, q: URLSearchParams): Promise<Response> {
  const kind = q.get('kind') ?? 'reported';
  if (!Object.hasOwn(LISTS, kind)) fail(400, 'bad_sort');
  const [col, where] = LISTS[kind],
    after = cursor(q, true),
    params: unknown[] = [];
  if (kind === 'device' || kind === 'search') {
    const text = (q.get('q') ?? '').trim();
    if (!text || text.length > MAX_SEARCH) fail(422, 'invalid_field', { field: 'q' });
    params.push(text);
  }
  const n = params.length;
  const rows = await env.db.all<AdminRow>(
    `${ADMIN_ROW} WHERE ${where}${after ? ` AND (${col}, id) < ($${n + 1}, $${n + 2})` : ''}
     ORDER BY ${col} DESC, id DESC LIMIT ${PAGE_SIZE + 1}`,
    [...params, ...(after ?? [])],
  );
  const page = rows.slice(0, PAGE_SIZE),
    last = page[page.length - 1];
  return json({
    items: await adminItems(env, page),
    next: rows.length > PAGE_SIZE ? nextCursor(last[col] ?? 0, last.id) : null,
  });
}

/** how much waits in each tab that needs an admin */
async function waiting(env: Env): Promise<Response> {
  const from = {
    new: `designs WHERE ${LISTS.new[1]}`,
    reported: `designs WHERE ${LISTS.reported[1]}`,
    flagged: `designs WHERE ${LISTS.flagged[1]}`,
    names: 'raters WHERE NOT reviewed',
    photos: `photo_sets s WHERE ${PHOTOS_WAIT}`,
  };
  const counts = Object.entries(from).map(([tab, rows]) => `(SELECT count(*)::int FROM ${rows}) AS ${tab}`);
  return json(await env.db.one(`SELECT ${counts.join(', ')}`));
}

const ACTIONS = ['approve', 'hide', 'unhide', 'delete', 'drop_images', 'ban', 'unban'];
async function act(req: Request, env: Env, admin: string): Promise<Response> {
  const b = await readJson(req, 8192);
  if (!ACTIONS.includes(b.action)) fail(422, 'invalid_field', { field: 'action' });
  if (b.action === 'unban' && Array.isArray(b.devices)) {
    if (!b.devices.length || b.devices.length > MAX_IDS) fail(422, 'invalid_field', { field: 'devices' });
    await env.db.run('DELETE FROM bans WHERE device = ANY($1)', [b.devices.map(String)]);
    await note(env, admin, 'unban', b.devices.map((d: unknown) => String(d).slice(0, 12)).join(' '));
    return json({ done: b.devices });
  }
  if (!Array.isArray(b.ids) || !b.ids.length || b.ids.length > MAX_IDS) fail(422, 'invalid_field', { field: 'ids' });
  const done: string[] = [];
  for (const id of b.ids) {
    const r = typeof id === 'string' ? await getRow(env, id) : null;
    if (!r) continue;
    const t = nowS(env);
    if (b.action === 'delete') await destroy(env, r.id);
    else if (b.action === 'drop_images') {
      // bad picture, fine house
      await env.db.run('UPDATE designs SET og_img = NULL, thumb_img = NULL WHERE id = $1', [r.id]);
      for (const k of [r.og_img, r.thumb_img]) if (k) await env.images.delete(k);
    } else if (b.action === 'hide')
      await env.db.run('UPDATE designs SET status = 2, reviewed = true, updated = $2 WHERE id = $1', [r.id, t]);
    else if (b.action === 'unhide' || b.action === 'approve') {
      // both also mark it as checked, but only what the admin has seen: the owner may have changed it since
      const same = await env.db.tx(async q => {
        const n = await q.run(
          `UPDATE designs SET status = 0, reviewed = true, nrep = 0 WHERE id = $1 AND ${CONTENT} = $2`,
          [r.id, String(b.content?.[r.id])],
        );
        if (n) await q.run('DELETE FROM reports WHERE design = $1', [r.id]);
        return n > 0;
      });
      if (!same) continue;
    } else if (r.owner === SEED_OWNER) continue;
    else if (b.action === 'unban') await env.db.run('DELETE FROM bans WHERE device = $1', [r.owner]);
    else {
      await env.db.run('INSERT INTO bans (device, at) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r.owner, t]);
      await forgetName(env.db, r.owner!);
      if (b.hide === true)
        await env.db.run('UPDATE designs SET status = 2, reviewed = true, updated = $2 WHERE owner = $1', [r.owner, t]);
    }
    await note(env, admin, b.action, r.id);
    done.push(r.id);
  }
  return json({ done });
}

/** /api/admin/<...>; seg is the path after "admin". */
export async function adminApi(req: Request, env: Env, seg: string[], q: URLSearchParams): Promise<Response> {
  if (!(await env.access?.(req))) fail(404, 'not_found');
  const get = req.method === 'GET',
    post = req.method === 'POST';
  // the cookie travels by itself, so only our own page may send anything that changes something
  if (!get && !req.headers.get('origin')) fail(403, 'bad_origin');
  const [a, b, c] = seg,
    alone = seg.length === 1;
  if (alone && a === 'login' && post) return login(req, env);
  const admin = await signedIn(req, env);
  if (alone && a === 'logout' && post) return logout(req, env);
  if (alone && a === 'queue' && get) return queue(env, q);
  if (alone && a === 'waiting' && get) return waiting(env);
  if (alone && a === 'act' && post) return act(req, env, admin);
  if (alone && a === 'names' && get) return nameQueue(env);
  if (alone && a === 'names' && post) {
    const { action, done } = await nameAct(req, env);
    if (done.length) await note(env, admin, 'name ' + action, done.join(' '));
    return json({ done });
  }
  if (alone && a === 'photos' && get) return photoQueue(env, q);
  if (alone && a === 'photos' && post) return photoAct(req, env, admin);
  if (seg.length === 3 && a === 'photo' && get && ID.test(b) && /^\d$/.test(c)) return photoFile(env, b, Number(c));
  if (alone && a === 'stats' && get) return json(await counterTable(env));
  if (alone && a === 'log' && get)
    return json({
      items: await env.db.all('SELECT at, admin, action, target FROM admin_log ORDER BY id DESC LIMIT 200'),
    });
  if (alone && a === 'banned' && get) {
    const items = await env.db.all(
      'SELECT device, at, (SELECT count(*)::int FROM designs WHERE owner = device) AS designs FROM bans ORDER BY at DESC LIMIT 200',
    );
    return json({ items });
  }
  if (alone && a === 'readonly' && (get || post)) {
    if (post) {
      const body = await readJson(req, 100);
      if (typeof body.on !== 'boolean') fail(422, 'invalid_field', { field: 'on' });
      await env.db.run(
        "INSERT INTO settings (k, v) VALUES ('read_only', $1) ON CONFLICT (k) DO UPDATE SET v = excluded.v",
        [body.on ? '1' : '0'],
      );
      await note(env, admin, body.on ? 'read only on' : 'read only off');
    }
    return json({ on: await isReadOnly(env), forced: env.READ_ONLY === '1', admin });
  }
  if (alone && a === 'league' && post) {
    await updateLeague(env);
    return json({ ok: true });
  }
  if (seg.length === 3 && a === 'img' && get && ID.test(b) && IMAGE_FILE.test(c)) {
    // hidden pictures, for the moderator only
    const bytes = await env.images.get(`${b}/${c}`);
    if (!bytes) throw new Err(404, 'not_found');
    return imageResponse(bytes, c, 'no-store');
  }
  return fail(404, 'not_found');
}

const PAGE_TYPES: Record<string, string> = {
  'index.html': 'text/html; charset=utf-8',
  'app.js': 'text/javascript; charset=utf-8',
  'app.css': 'text/css; charset=utf-8',
};
export async function adminPage(req: Request, env: Env, file: string): Promise<Response> {
  const body = (await env.access?.(req)) && Object.hasOwn(PAGE_TYPES, file) ? env.adminFiles?.[file] : undefined;
  if (body === undefined) fail(404, 'not_found');
  return new Response(body!, {
    headers: {
      ...securityHeaders(),
      'Content-Type': PAGE_TYPES[file],
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': `default-src 'none'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'self'; img-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}
