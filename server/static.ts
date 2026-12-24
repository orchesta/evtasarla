// The built app: files with gzip and 304, and index.html for every path that is not a file.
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
  '.evk': 'application/octet-stream',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
};
const PACKED = new Set(['.html', '.js', '.css', '.json', '.svg', '.evk', '.txt', '.webmanifest']);

/** built files have their content in the name, the others are asked for again after a while */
function cacheFor(path: string, page: boolean): string {
  if (!page && /^\/(assets|fonts)\//.test(path)) return 'public, max-age=31536000, immutable';
  if (!page && /^\/(kit|tex|img)\//.test(path)) return 'public, max-age=86400';
  return 'public, max-age=0, must-revalidate';
}

export interface StaticFiles {
  fetch(req: Request): Promise<Response>;
}
export function staticFiles(root: string): StaticFiles {
  const zipped = new Map<string, { at: number; data: Uint8Array }>();
  /** size and time of a file; null for a folder and for what is not there */
  const look = async (file: string | null) => {
    const s = file ? await stat(file).catch(() => null) : null;
    return s?.isFile() ? s : null;
  };
  return {
    async fetch(req) {
      let path: string;
      try {
        path = decodeURIComponent(new URL(req.url).pathname);
      } catch {
        return new Response('bad request', { status: 400 });
      }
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
        'Cache-Control': cacheFor(path, page),
        ETag: `W/"${found.size.toString(36)}-${Math.floor(found.mtimeMs).toString(36)}"`,
      };
      // Cloudflare and others may send the tag back in a list
      if (req.headers.get('if-none-match')?.includes(headers.ETag)) return new Response(null, { status: 304, headers });
      let body: Uint8Array = await readFile(file);
      if (PACKED.has(ext) && body.length > 1024 && /\bgzip\b/.test(req.headers.get('accept-encoding') ?? '')) {
        const at = found.mtimeMs;
        let z = zipped.get(file);
        if (z?.at !== at) {
          z = { at, data: gzipSync(body, { level: 9 }) };
          zipped.set(file, z);
        }
        body = z.data;
        headers['Content-Encoding'] = 'gzip';
        headers.Vary = 'Accept-Encoding';
      }
      return new Response(body as BodyInit, { headers });
    },
  };
}
