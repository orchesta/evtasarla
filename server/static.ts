// The built app: files packed small and with 304, and index.html for every path that is not a file.
import { readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { inside } from './files.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bin': 'application/octet-stream',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
};
/** the models (.bin) are packed already */
const PACKED = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt', '.webmanifest']);

const FOR_GOOD = 'public, max-age=31536000, immutable';
/**
 * Built files have their content in the name. Models and textures carry it as ?v=…, which only counts when it is the
 * version that is here: a page from a newer or older build must not fill anybody's cache with the wrong file.
 */
function cacheFor(path: string, page: boolean, asked: string | null, versions: Record<string, string>): string {
  if (!page && /^\/(assets|fonts)\//.test(path)) return FOR_GOOD;
  const folder = /^\/(kit|tex)\//.exec(path)?.[1];
  if (!page && folder && asked && asked === versions[folder]) return FOR_GOOD;
  if (!page && /^\/(kit|tex|img)\//.test(path)) return 'public, max-age=86400';
  return 'public, max-age=0, must-revalidate';
}

export interface StaticFiles {
  fetch(req: Request): Promise<Response>;
}
export function staticFiles(root: string): StaticFiles {
  let versions: Record<string, string> = {};
  try {
    versions = JSON.parse(readFileSync(join(root, 'versions.json'), 'utf8'));
  } catch {
    /* an older build, or none: those files are asked for again after a day */
  }
  const zipped = new Map<string, { at: number; data: Uint8Array }>();
  /** the file as small as this browser can take it: the build has made .br files, gzip is made here once */
  const pack = async (file: string, body: Uint8Array, at: number, accept: string) => {
    if (/\bbr\b/.test(accept)) {
      const data = await readFile(`${file}.br`).catch(() => null);
      if (data) return { as: 'br', data };
    }
    if (!/\bgzip\b/.test(accept)) return { as: null, data: body };
    let z = zipped.get(file);
    if (z?.at !== at) {
      z = { at, data: gzipSync(body, { level: 9 }) };
      zipped.set(file, z);
    }
    return { as: 'gzip', data: z.data };
  };
  /** size and time of a file; null for a folder and for what is not there */
  const look = async (file: string | null) => {
    const s = file ? await stat(file).catch(() => null) : null;
    return s?.isFile() ? s : null;
  };
  return {
    async fetch(req) {
      const url = new URL(req.url);
      let path: string;
      try {
        path = decodeURIComponent(url.pathname);
      } catch {
        return new Response('bad request', { status: 400 });
      }
      // pages that were opened before 1.0.2 ask for models by their old ending
      if (path.startsWith('/kit/')) path = path.replace(/\.evk$/, '.bin');
      let file = inside(root, path === '/' ? 'index.html' : path.slice(1)),
        found = await look(file);
      const page = !found && !extname(path);
      if (page) {
        file = join(root, 'index.html');
        found = await look(file);
      }
      if (!found || !file) return new Response('not found', { status: 404 });
      const ext = extname(file).toLowerCase();
      const headers: Record<string, string> = {
        'Content-Type': TYPES[ext] ?? 'application/octet-stream',
        'Cache-Control': cacheFor(path, page, url.searchParams.get('v'), versions),
        ETag: `W/"${found.size.toString(36)}-${Math.floor(found.mtimeMs).toString(36)}"`,
      };
      // Cloudflare and others may send the tag back in a list
      if (req.headers.get('if-none-match')?.includes(headers.ETag)) return new Response(null, { status: 304, headers });
      let body: Uint8Array = await readFile(file);
      if (PACKED.has(ext) && body.length > 1024) {
        const { as, data } = await pack(file, body, found.mtimeMs, req.headers.get('accept-encoding') ?? '');
        body = data;
        headers.Vary = 'Accept-Encoding';
        if (as) headers['Content-Encoding'] = as;
      }
      return new Response(body as BodyInit, { headers });
    },
  };
}
