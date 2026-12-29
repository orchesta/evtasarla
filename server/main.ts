// The server: the community API, the pages with link previews and the built app on one port. node server/main.ts
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { PHOTO_RULES } from '../app/api/types.ts';
import { LIMITS } from '../app/core/model.ts';
import { cleanup, handle, isServerPath } from './api.ts';
import { setAdmin } from './auth.ts';
import { configure } from './config.ts';
import { lightenCards, recount } from './designs.ts';
import { type Env, IP_HEADER, securityHeaders } from './http.ts';
import { updateLeague } from './league.ts';
import { recheck } from './moderate.ts';
import { seedNew } from './seed.ts';

const E = process.env,
  production = E.NODE_ENV === 'production';
const { env, close } = await configure().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
// tools/dev.ts sets this, so that /yonetim can be used at once on a developer's computer
if (!production && E.DEV_ADMIN) {
  const [name, password] = E.DEV_ADMIN.split(':');
  await setAdmin(env, name, password);
}

const zip = promisify<Buffer, Buffer>(gzip);

/** the largest thing anybody may send is a photo of a real house; every route has its own, smaller limit */
const MAX_BODY = PHOTO_RULES.bytes + 1024,
  MAX_DRAIN = 4 * 1024 * 1024,
  /** all bodies that are on their way together; a flood of slow uploads must not fill the memory */
  MAX_HELD = 128 * 1024 * 1024;
let held = 0;
/** null = too large (the rest is read and thrown away so the client can see the answer) */
function readBody(req: IncomingMessage): Promise<Buffer | null> {
  const max = req.headers['content-type']?.startsWith('image/') ? MAX_BODY : LIMITS.bodyBytes + 1024;
  let kept = 0;
  return new Promise<Buffer | null>((resolve, reject) => {
    const parts: Buffer[] = [];
    let n = 0;
    req.on('data', (d: Buffer) => {
      n += d.length;
      if (n <= max) {
        parts.push(d);
        kept += d.length;
        held += d.length;
      }
      if (n > MAX_DRAIN || held > MAX_HELD) {
        resolve(null);
        req.destroy();
      }
    });
    req.on('end', () => resolve(n <= max ? Buffer.concat(parts) : null));
    req.on('error', reject);
    req.on('close', () => reject(new Error('closed')));
  }).finally(() => {
    held -= kept;
  });
}

/** The visitor's address. A header counts only when PROXY_IP_HEADER names it, because anybody can send one; of a list
 *  (x-forwarded-for) the last entry is the one our own proxy has added. */
function addressOf(req: IncomingMessage): string {
  const sent = E.PROXY_IP_HEADER ? req.headers[E.PROXY_IP_HEADER.toLowerCase()] : undefined;
  return (
    String(sent ?? '')
      .split(',')
      .pop()!
      .trim() ||
    req.socket.remoteAddress ||
    '0.0.0.0'
  );
}

async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = req.url ?? '/';
  if (!path.startsWith('/')) {
    res.writeHead(400).end();
    return;
  }
  const host = /^[A-Za-z0-9.\-:[\]]+$/.test(req.headers.host ?? '') ? req.headers.host! : 'localhost';
  // joined as text: new URL(path, base) would read "//other.host/x" as another origin
  const url = new URL(`http://${host}${path}`);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string' && !k.startsWith(':')) headers.set(k, v);
  headers.set(IP_HEADER, addressOf(req));
  const method = req.method ?? 'GET',
    hasBody = method !== 'GET' && method !== 'HEAD';
  let body: Buffer | null = null;
  if (hasBody && !isServerPath(url.pathname)) {
    res.writeHead(405, { Allow: 'GET, HEAD', Connection: 'close' }).end();
    return;
  }
  if (hasBody) {
    body = await readBody(req);
    if (body === null) {
      if (!res.destroyed)
        res
          .writeHead(413, { 'Content-Type': 'application/json', Connection: 'close' })
          .end('{"error":{"code":"too_large"}}');
      return;
    }
  }
  const request = new Request(url, { method, headers, body: body as BodyInit | null });
  let out: Response;
  if (isServerPath(url.pathname)) out = await handle(request, env);
  else {
    const a = await env.assets!.fetch(request);
    out = new Response(a.body, {
      status: a.status,
      headers: { ...Object.fromEntries(a.headers), ...securityHeaders() },
    });
  }
  let bytes: Buffer = Buffer.from(await out.arrayBuffer());
  const answer = Object.fromEntries(out.headers);
  if (
    bytes.length > 1024 &&
    !answer['content-encoding'] &&
    /^(text\/|application\/json)/.test(answer['content-type'] ?? '') &&
    /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')
  ) {
    bytes = await zip(bytes);
    answer['content-encoding'] = 'gzip';
    answer.vary = answer.vary ? `${answer.vary}, Accept-Encoding` : 'Accept-Encoding';
  }
  // the only header that may come more than once; as a plain object only the last one would be left
  const cookies = out.headers.getSetCookie();
  if (cookies.length) {
    delete answer['set-cookie'];
    res.setHeader('Set-Cookie', cookies);
  }
  res.writeHead(out.status, answer);
  res.end(method === 'HEAD' ? undefined : bytes);
}

// requestTimeout ends slow uploads, headersTimeout slow headers; both are checked every 2 s
const server = createServer(
  { requestTimeout: 60_000, headersTimeout: 10_000, keepAliveTimeout: 5000, connectionsCheckingInterval: 2000 },
  (req, res) => {
    serve(req, res).catch(e => {
      if ((e as Error).message !== 'closed') console.error('request failed', (e as Error).message);
      if (!res.headersSent && !res.destroyed) res.writeHead(400).end();
    });
  },
);
server.maxConnections = 2000;
const port = Number(E.PORT || 8787);
// a developer's copy, with its known passwords, must not be open to the whole network
server.listen(port, E.HOST || (production ? '0.0.0.0' : '127.0.0.1'), () =>
  console.log(`evtasarla on http://localhost:${port}`),
);

const run = (job: (env: Env) => Promise<void>) => job(env).catch(e => console.error((e as Error).message));
setInterval(() => {
  void run(updateLeague);
  void run(recheck);
}, 600_000).unref();
setInterval(() => void run(cleanup), 3600_000).unref();
if (production) await run(seedNew);
await run(updateLeague);
await run(cleanup);
await run(lightenCards);
await run(recount);

let stopping = false;
for (const s of ['SIGINT', 'SIGTERM'] as const)
  process.on(s, () => {
    if (stopping) return;
    stopping = true;
    // open requests may finish, then the database closes; not longer than the ten seconds that Docker waits
    setTimeout(() => process.exit(0), 8000).unref();
    server.close(() => void close().finally(() => process.exit(0)));
    server.closeIdleConnections();
  });
