// The names next to the teas: who rated a house, and with how many glasses.
import { REGIONS, type TeaName, type Teas } from '../app/api/types.ts';
import { checkAuthor } from '../app/core/validate.ts';
import type { Queries } from './db.ts';
import { C_ONE, reserved, visibleRow } from './designs.ts';
import {
  clientIp,
  deviceHash,
  type Env,
  fail,
  isReadOnly,
  json,
  limit,
  memLimit,
  notBanned,
  nowS,
  readJson,
  tooMany,
} from './http.ts';
import { type Mark, moderate } from './moderate.ts';

const PAGE = 20;
/** names nobody can see any more (their houses are gone) are kept this long */
const KEEP_S = 180 * 86400;

const isPlace = (v: string) => (REGIONS as readonly string[]).includes(v) || (/^[1-9]\d?$/.test(v) && Number(v) <= 81);

export const teaName = (q: Queries, device: string) =>
  q.one<TeaName>('SELECT nick, place FROM raters WHERE device = $1', [device]);
export const forgetName = (q: Queries, device: string) => q.run('DELETE FROM raters WHERE device = $1', [device]);

/** PUT /api/me: the name of this device next to its teas; an empty nickname takes it away again */
export async function putName(req: Request, env: Env): Promise<Response> {
  const dev = await deviceHash(req, env);
  if (!memLimit(env, 'name:' + clientIp(req), 30)) tooMany(60);
  const b = await readJson(req, 1024);
  const { name: nick, code } = checkAuthor(b.nick);
  if (code) fail(422, code, { field: 'author' });
  if (reserved(nick)) fail(422, 'reserved_name', { field: 'author' });
  const place = b.place ?? null;
  if (place !== null && !(typeof place === 'string' && isPlace(place))) fail(422, 'invalid_field', { field: 'place' });
  if (!nick) {
    // always possible, also for a device that may do nothing else any more
    await forgetName(env.db, dev);
    return json({ me: null });
  }
  if (await isReadOnly(env)) fail(503, 'read_only');
  await notBanned(env, dev);
  await limit(req, env, 'name', dev);
  const old = await env.db.one<{ nick: string; ai: Mark }>('SELECT nick, ai FROM raters WHERE device = $1', [dev]);
  // a nickname that was read when this device published a house need not be read again
  const read =
    old?.nick === nick
      ? old
      : await env.db.one<{ ai: Mark }>('SELECT ai FROM designs WHERE owner = $1 AND author = $2 AND ai = 1 LIMIT 1', [
          dev,
          nick,
        ]);
  const ai = read?.ai ?? (await moderate(req, env, dev, '', nick));
  await env.db.run(
    `INSERT INTO raters (device, nick, place, ai, updated) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (device) DO UPDATE SET nick = excluded.nick, place = excluded.place, ai = excluded.ai,
       updated = excluded.updated, reviewed = raters.reviewed AND raters.nick = excluded.nick`,
    [dev, nick, place, ai, nowS(env)],
  );
  return json({ me: { nick, place } satisfies TeaName });
}

/** GET /api/designs/:id/ratings: the named ones, newest first */
export async function teas(env: Env, id: string, q: URLSearchParams): Promise<Response> {
  const before = q.get('before');
  if (before !== null && !/^\d{1,15}$/.test(before)) fail(400, 'bad_cursor');
  const design = await visibleRow(env, id);
  const rows = await env.db.all<TeaName & { stars: number; n: number }>(
    `SELECT r.n, r.stars, p.nick, p.place FROM ratings r JOIN raters p ON p.device = r.voter
     WHERE r.design = $1 AND r.n < $2 ORDER BY r.n DESC LIMIT ${PAGE + 1}`,
    [id, before ? Number(before) : Number.MAX_SAFE_INTEGER],
  );
  const named = await env.db.one<{ n: number }>(
    'SELECT count(*)::int AS n FROM ratings r JOIN raters p ON p.device = r.voter WHERE r.design = $1',
    [id],
  );
  const page = rows.slice(0, PAGE);
  return json(
    {
      items: page.map(({ nick, place, stars }) => ({ nick, place, stars })),
      next: rows.length > PAGE ? page[page.length - 1].n : null,
      guests: Math.max(0, design.rn - named!.n),
    } satisfies Teas,
    200,
    C_ONE,
  );
}

export async function cleanupNames(env: Env): Promise<void> {
  await env.db.run(
    'DELETE FROM raters WHERE updated < $1 AND NOT EXISTS (SELECT 1 FROM ratings WHERE voter = raters.device)',
    [nowS(env) - KEEP_S],
  );
}

// ---------- moderation ----------
/** names no admin has looked at, the doubtful ones first */
export async function nameQueue(env: Env): Promise<Response> {
  const items = await env.db.all<{ place: string | null }>(
    `SELECT device, nick, place, ai, updated, (SELECT count(*)::int FROM ratings WHERE voter = device) AS teas,
       (SELECT design FROM ratings WHERE voter = device ORDER BY n DESC LIMIT 1) AS design
     FROM raters WHERE NOT reviewed ORDER BY (ai = 2) DESC, updated DESC LIMIT 100`,
  );
  // a region has no plate number; the page has the names of those
  return json({ items: items.map(r => ({ ...r, provinceName: env.provinces?.get(Number(r.place)) })) });
}
/** returns the names it worked on, for the log */
export async function nameAct(req: Request, env: Env): Promise<{ action: string; done: string[] }> {
  const b = await readJson(req, 32_768);
  if (!['approve', 'remove', 'ban'].includes(b.action)) fail(422, 'invalid_field', { field: 'action' });
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 100)
    fail(422, 'invalid_field', { field: 'items' });
  const done: string[] = [];
  for (const it of b.items) {
    const device = String(it?.device),
      nick = String(it?.nick);
    // the nickname again: it may have been changed since the admin saw it
    const n =
      b.action === 'approve'
        ? await env.db.run('UPDATE raters SET reviewed = true WHERE device = $1 AND nick = $2', [device, nick])
        : await env.db.run('DELETE FROM raters WHERE device = $1 AND nick = $2', [device, nick]);
    if (!n) continue;
    if (b.action === 'ban')
      await env.db.run('INSERT INTO bans (device, at) VALUES ($1, $2) ON CONFLICT DO NOTHING', [device, nowS(env)]);
    done.push(device.slice(0, 12));
  }
  return { action: b.action, done };
}
