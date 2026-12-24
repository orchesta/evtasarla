// From environment variables (.env.example) to the Env of the server. Only the database is needed, and compose.yaml brings
// one. S3, Cloudflare, a domain and the AI moderator are switched on by their settings; one that is only half filled in
// stops the start of a production server, so that nobody believes in a protection that is not there.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { score } from '../app/core/usta.ts';
import { cloudflareAccess } from './auth.ts';
import { openEmbedded, openPostgres } from './db.ts';
import { type Files, folderFiles, s3Files } from './files.ts';
import type { Env } from './http.ts';
import { moderator } from './moderate.ts';
import { provinces } from './provinces.ts';
import { redraw } from './redraw.ts';
import { staticFiles } from './static.ts';

const here = import.meta.dirname;
type Vars = Record<string, string | undefined>;

/** what keeps a production server from starting; empty = nothing */
export function problems(v: Vars): string[] {
  const out: string[] = [];
  const need = (name: string, why: string, good = !!v[name]) => {
    if (!good) out.push(`${name}: ${why}`);
  };
  need('DATABASE_URL', 'postgres://user:password@host:5432/name');
  need('SECRET', 'at least 32 characters', !v.SECRET || v.SECRET.length >= 32);
  need(
    'PUBLIC_ORIGIN',
    'the address of the site, https://...',
    !v.PUBLIC_ORIGIN || /^https?:$/.test(URL.parse(v.PUBLIC_ORIGIN)?.protocol ?? ''),
  );
  const s3 = ['S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_BUCKET_IMAGES'];
  if ([...s3, 'S3_ENDPOINT', 'S3_BUCKET_PHOTOS'].some(name => v[name]))
    for (const name of s3) need(name, 'belongs to the other S3 settings');
  need(
    'S3_BUCKET_PHOTOS',
    'must not be the bucket of the public pictures',
    !v.S3_BUCKET_PHOTOS || v.S3_BUCKET_PHOTOS !== v.S3_BUCKET_IMAGES,
  );
  need('TURNSTILE_SITEKEY', 'belongs to TURNSTILE_SECRET', !!v.TURNSTILE_SITEKEY === !!v.TURNSTILE_SECRET);
  need(
    'ACCESS_TEAM',
    'https://<team>.cloudflareaccess.com, together with ACCESS_AUD',
    !!v.ACCESS_TEAM === !!v.ACCESS_AUD && (!v.ACCESS_TEAM || URL.parse(v.ACCESS_TEAM)?.protocol === 'https:'),
  );
  return out;
}
/** allowed, but the owner should know */
export function warnings(v: Vars): string[] {
  const out: string[] = [];
  if (!v.TURNSTILE_SECRET) out.push('TURNSTILE_SECRET is not set: the forms are open to scripts');
  if (!v.ACCESS_TEAM) out.push('ACCESS_TEAM is not set: only the password guards /yonetim');
  if (v.S3_ACCESS_KEY_ID && !v.S3_BUCKET_PHOTOS)
    out.push('S3_BUCKET_PHOTOS is not set: the page that takes photos of village houses is off');
  if (!v.PROXY_IP_HEADER) out.push('PROXY_IP_HEADER is not set: behind a proxy all visitors would share one limit');
  return out;
}

/** the key of this server, made at the first start and kept in the data folder */
function ownSecret(data: string): string {
  const file = join(data, 'secret');
  try {
    mkdirSync(data, { recursive: true });
    writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
  }
  return readFileSync(file, 'utf8').trim();
}

export interface Server {
  env: Env;
  close(): Promise<void>;
}
export async function configure(v: Vars = process.env): Promise<Server> {
  const production = v.NODE_ENV === 'production';
  if (production) {
    const wrong = problems(v);
    if (wrong.length) throw new Error(`settings are missing or wrong:\n  ${wrong.join('\n  ')}`);
    for (const line of warnings(v)) console.warn(line);
  }
  const data = v.DATA_DIR || join(here, '.data');
  const db = v.DATABASE_URL ? await openPostgres(v.DATABASE_URL) : await openEmbedded(join(data, 'postgres'));
  const files = async (bucket: string | undefined, folder: string): Promise<Files | undefined> => {
    if (!v.S3_ACCESS_KEY_ID) return folderFiles(join(data, folder));
    if (!bucket) return undefined;
    return s3Files(
      {
        endpoint: v.S3_ENDPOINT,
        region: v.S3_REGION ?? 'auto',
        accessKeyId: v.S3_ACCESS_KEY_ID,
        secretAccessKey: v.S3_SECRET_ACCESS_KEY ?? '',
      },
      bucket,
    );
  };
  const images = await files(v.S3_BUCKET_IMAGES, 'images');
  if (!images) throw new Error('S3_BUCKET_IMAGES is not set');
  const env: Env = {
    db,
    images,
    photos: await files(v.S3_BUCKET_PHOTOS, 'photos'),
    redraw,
    assets: staticFiles(v.STATIC_DIR || join(here, '..', 'dist')),
    usta: score,
    moderator: moderator(v.ANTHROPIC_API_KEY, v.ANTHROPIC_MODEL),
    provinces,
    access: v.ACCESS_TEAM && v.ACCESS_AUD ? cloudflareAccess(v.ACCESS_TEAM, v.ACCESS_AUD) : async () => true,
    adminFiles: Object.fromEntries(
      ['index.html', 'app.js', 'app.css'].map(f => [f, readFileSync(join(here, 'admin', f), 'utf8')]),
    ),
    SECRET: v.SECRET || ownSecret(data),
    PUBLIC_ORIGIN: v.PUBLIC_ORIGIN || undefined,
    IMAGE_GATE: v.IMAGE_GATE,
    TURNSTILE_SECRET: v.TURNSTILE_SECRET,
    TURNSTILE_SITEKEY: v.TURNSTILE_SITEKEY,
    PHOTO_QUOTA_MB: v.PHOTO_QUOTA_MB,
    AI_DAILY: v.AI_DAILY,
    READ_ONLY: v.READ_ONLY,
  };
  return { env, close: () => db.close() };
}
