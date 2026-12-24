// "Sizin köy eviniz burada yok mu?": photos that visitors send of their own village houses. They are models for new
// parts and are never published. They live in a store of their own (env.photos), because the store of the house
// pictures may be a public bucket; only the admin API reads them. Once a person has looked at a set its photos are
// deleted and only the text stays. The sender can take everything back at any time.
import { PHOTO_RULES, type PhotoSetInput } from '../app/api/types.ts';
import { note } from './auth.ts';
import { challenge } from './challenge.ts';
import type { Queries } from './db.ts';
import { cursor, imageResponse, nextCursor } from './designs.ts';
import type { Files } from './files.ts';
import {
  deviceHash,
  type Env,
  Err,
  empty,
  fail,
  json,
  limit,
  notBanned,
  nowS,
  randomId,
  readBytes,
  readJson,
  sha,
} from './http.ts';
import { cleanImage } from './images.ts';
import { forgetName } from './raters.ts';

const WAITING = 0,
  SEEN = 1, // the photos are gone or going, the text stays
  LEAVING = 9; // everything goes; cleanupPhotos() finishes what was interrupted
/** photos can be added this long after the text was sent */
const OPEN_S = 2 * 3600;
const DAY = 86400;
const PAGE_SIZE = 20;
const DEFAULT_QUOTA_MB = 5000;
const CLEAN_BATCH = 200;

interface SetRow {
  id: string;
  key_hash: string;
  owner: string;
  province: number | null;
  place: string;
  story: string;
  credit: string;
  lang: string;
  created: number;
  status: number;
}
const fileOf = (id: string, n: number) => `${id}/${n}.jpg`;
const store = (env: Env): Files => env.photos ?? fail(503, 'photos_off');

/** one line or several, without control and invisible characters */
function plain(v: unknown, field: keyof PhotoSetInput, max: number, lines = false): string {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') return fail(422, 'invalid_field', { field });
  const text = v
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(lines ? /[^\P{C}\n]/gu : /\p{C}/gu, ' ')
    .trim();
  return [...text].length > max ? fail(422, 'text_too_long', { field }) : text;
}

const quota = (env: Env) => (Number(env.PHOTO_QUOTA_MB) || DEFAULT_QUOTA_MB) * 1024 * 1024;
const used = async (q: Queries) =>
  (await q.one<{ n: number }>('SELECT coalesce(sum(bytes), 0)::float8 AS n FROM photos'))!.n;

async function setOf(req: Request, env: Env, id: string): Promise<SetRow> {
  const key = /^Bearer ([0-9a-z]{32})$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!key) throw new Err(401, 'edit_key_required');
  const row = await env.db.one<SetRow>('SELECT * FROM photo_sets WHERE id = $1 AND status <> $2', [id, LEAVING]);
  if (!row) throw new Err(404, 'not_found');
  if ((await sha(key)) !== row.key_hash) fail(403, 'wrong_edit_key');
  return row;
}

/** The text and the permission. The photos follow one by one, so a weak connection repeats one photo and not all. */
export async function createPhotoSet(req: Request, env: Env): Promise<Response> {
  store(env);
  const dev = await deviceHash(req, env);
  const b = await readJson(req, 8192);
  // without the permission for this exact text nothing is accepted
  if (b.consent !== PHOTO_RULES.consent) fail(422, 'invalid_field', { field: 'consent' });
  const province = b.province ?? null;
  if (province !== null && !(Number.isInteger(province) && province >= 1 && province <= 81))
    fail(422, 'invalid_field', { field: 'province' });
  const place = plain(b.place, 'place', PHOTO_RULES.place),
    story = plain(b.story, 'story', PHOTO_RULES.story, true),
    credit = plain(b.credit, 'credit', PHOTO_RULES.credit);
  await notBanned(env, dev);
  await challenge(req, env);
  await limit(req, env, 'photos', dev);
  const own = await env.db.one<{ n: number }>(
    'SELECT count(*)::int AS n FROM photos JOIN photo_sets ON id = set_id WHERE owner = $1',
    [dev],
  );
  if (own!.n >= PHOTO_RULES.waiting) fail(429, 'photos_waiting');
  if ((await used(env.db)) + PHOTO_RULES.photos * PHOTO_RULES.bytes > quota(env)) fail(503, 'photos_full');
  const id = randomId(10),
    key = randomId(32);
  await env.db.run(
    `INSERT INTO photo_sets (id, key_hash, owner, province, place, story, credit, lang, consent, created)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [id, await sha(key), dev, province, place, story, credit, b.lang === 'en' ? 'en' : 'tr', b.consent, nowS(env)],
  );
  return json({ id, key }, 201);
}

/** Photo n of a set; sending the same number again replaces it. */
export async function putPhoto(req: Request, env: Env, id: string, n: number): Promise<Response> {
  const files = store(env),
    set = await setOf(req, env, id);
  if (set.status !== WAITING || nowS(env) - set.created > OPEN_S) fail(409, 'photos_closed');
  await notBanned(env, set.owner);
  await limit(req, env, 'photoUpload', set.owner);
  const img = cleanImage(await readBytes(req, PHOTO_RULES.bytes));
  if (img?.type !== 'image/jpeg') throw new Err(415, 'bad_image');
  const long = Math.max(img.w, img.h),
    short = Math.min(img.w, img.h);
  if (long > PHOTO_RULES.longSide || short < PHOTO_RULES.shortSide)
    fail(422, 'bad_image_size', { width: img.w, height: img.h });
  const drawn = await env.redraw(img); // nothing of the sent file is kept, also not where it was taken
  if (!drawn) throw new Err(415, 'bad_image');
  if ((await used(env.db)) + drawn.length > quota(env)) fail(503, 'photos_full');
  await files.put(fileOf(id, n), drawn, img.type);
  const saved = await env.db.tx(async q => {
    if (!(await q.one('SELECT 1 FROM photo_sets WHERE id = $1 AND status = $2 FOR UPDATE', [id, WAITING])))
      return false;
    await q.run(
      'INSERT INTO photos (set_id, n, bytes) VALUES ($1, $2, $3) ON CONFLICT (set_id, n) DO UPDATE SET bytes = excluded.bytes',
      [id, n, drawn.length],
    );
    return true;
  });
  if (!saved) {
    // taken back or looked at while this photo was on its way
    await files.delete(fileOf(id, n));
    fail(404, 'not_found');
  }
  return json({ n }, 201);
}

async function removeFiles(env: Env, id: string): Promise<void> {
  // the store was switched off: a set without photos can still go, one with photos waits for it
  if (!env.photos && !(await env.db.one('SELECT 1 FROM photos WHERE set_id = $1 LIMIT 1', [id]))) return;
  const files = store(env);
  for (let n = 1; n <= PHOTO_RULES.photos; n++) await files.delete(fileOf(id, n));
}
// Both mark first, then remove the files, then the rows: whatever interrupts them, no file is forgotten.
async function destroySet(env: Env, id: string): Promise<void> {
  await env.db.run("UPDATE photo_sets SET status = $2, place = '', story = '', credit = '' WHERE id = $1", [
    id,
    LEAVING,
  ]);
  await removeFiles(env, id);
  await env.db.run('DELETE FROM photo_sets WHERE id = $1', [id]);
}
async function finishSet(env: Env, id: string): Promise<void> {
  await env.db.run('UPDATE photo_sets SET status = $2 WHERE id = $1 AND status = $3', [id, SEEN, WAITING]);
  await removeFiles(env, id);
  await env.db.run('DELETE FROM photos WHERE set_id = $1', [id]);
}
export async function removePhotoSet(req: Request, env: Env, id: string): Promise<Response> {
  const set = await setOf(req, env, id);
  await destroySet(env, set.id);
  return empty();
}

/** Every hour: sets without a photo, whatever is older than promised, and deletions that were cut off. */
export async function cleanupPhotos(env: Env): Promise<void> {
  const t = nowS(env);
  const old = await env.db.all<{ id: string }>(
    `SELECT id FROM photo_sets s WHERE status = ${LEAVING}
       OR (status = ${WAITING} AND created < $1) OR (status = ${SEEN} AND created < $2)
       OR (status = ${WAITING} AND created < $3 AND NOT EXISTS (SELECT 1 FROM photos WHERE set_id = s.id))
     ORDER BY random() LIMIT ${CLEAN_BATCH}`,
    [t - PHOTO_RULES.keepDays * DAY, t - PHOTO_RULES.textDays * DAY, t - DAY],
  );
  let failed = 0;
  /** one that fails must not keep the others */
  const each = async (rows: { id: string }[], job: (env: Env, id: string) => Promise<void>) => {
    for (const { id } of rows) await job(env, id).catch(() => failed++);
  };
  await each(old, destroySet);
  const half = await env.db.all<{ id: string }>(
    `SELECT id FROM photo_sets s WHERE status = ${SEEN} AND EXISTS (SELECT 1 FROM photos WHERE set_id = s.id) LIMIT ${CLEAN_BATCH}`,
  );
  await each(half, finishSet);
  if (failed)
    console.error(`photos of ${failed} sets could not be deleted${env.photos ? '' : ': S3_BUCKET_PHOTOS is not set'}`);
}

// ---------- admin ----------
/** a set (s) that an admin still has to look at */
export const PHOTOS_WAIT = `status = ${WAITING} AND EXISTS (SELECT 1 FROM photos WHERE set_id = s.id)`;
/** kind=new: sets that wait for a person, oldest first; kind=seen: the texts of the others, newest first */
export async function photoQueue(env: Env, q: URLSearchParams): Promise<Response> {
  const kind = q.get('kind') ?? 'new';
  if (kind !== 'new' && kind !== 'seen') fail(400, 'bad_sort');
  const after = cursor(q, true),
    [dir, sign] = kind === 'new' ? ['ASC', '>'] : ['DESC', '<'];
  const rows = await env.db.all<SetRow & { banned: boolean; photos: number[] }>(
    `SELECT *, EXISTS (SELECT 1 FROM bans WHERE device = owner) AS banned,
       ARRAY(SELECT n::int FROM photos WHERE set_id = s.id ORDER BY n) AS photos
     FROM photo_sets s WHERE ${kind === 'new' ? PHOTOS_WAIT : `status = ${SEEN}`}
       ${after ? `AND (created, id) ${sign} ($2, $3)` : ''} ORDER BY created ${dir}, id ${dir} LIMIT $1`,
    [PAGE_SIZE + 1, ...(after ?? [])],
  );
  const page = rows.slice(0, PAGE_SIZE),
    last = page[page.length - 1];
  return json({
    items: page.map(({ id, province, place, story, credit, lang, created, status, banned, photos }) => ({
      id,
      province,
      provinceName: env.provinces?.get(province ?? 0),
      place,
      story,
      credit,
      lang,
      created,
      banned,
      photos: status === SEEN ? [] : photos,
    })),
    next: rows.length > PAGE_SIZE ? nextCursor(last.created, last.id) : null,
  });
}
export async function photoFile(env: Env, id: string, n: number): Promise<Response> {
  const bytes = await store(env).get(fileOf(id, n));
  if (!bytes) throw new Err(404, 'not_found');
  return imageResponse(bytes, fileOf(id, n), 'no-store');
}
/** done = looked at: the photos go, the text stays; delete = all of it; ban = delete and refuse this device from now on */
export async function photoAct(req: Request, env: Env, admin: string): Promise<Response> {
  const { action, id } = await readJson(req, 1024);
  if (!['done', 'delete', 'ban'].includes(action)) fail(422, 'invalid_field', { field: 'action' });
  const set = typeof id === 'string' ? await env.db.one<SetRow>('SELECT * FROM photo_sets WHERE id = $1', [id]) : null;
  if (!set) throw new Err(404, 'not_found');
  if (action === 'ban') {
    await env.db.run('INSERT INTO bans (device, at) VALUES ($1, $2) ON CONFLICT DO NOTHING', [set.owner, nowS(env)]);
    await forgetName(env.db, set.owner);
  }
  if (action === 'done') await finishSet(env, set.id);
  else await destroySet(env, set.id);
  await note(env, admin, `photos ${action}`, set.id);
  return json({ ok: true });
}
