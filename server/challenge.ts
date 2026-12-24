// Cloudflare Turnstile: is there a person in front of this form? On when TURNSTILE_SECRET is set.
import { clientIp, type Env, fail, ipOf, memLimit, tooMany } from './http.ts';

/** Call it before limit(): the first try of every form comes without a token, and must not count as one of the few. */
export async function challenge(req: Request, env: Env): Promise<void> {
  if (!env.TURNSTILE_SECRET) return;
  const token = req.headers.get('x-turnstile') ?? '';
  if (!token || token.length > 2048) fail(403, 'challenge_required', { siteKey: env.TURNSTILE_SITEKEY });
  if (!memLimit(env, 'person:' + clientIp(req), 30)) tooMany(60);
  let passed = false;
  try {
    const res = await (env.fetch ?? fetch)('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ipOf(req) }),
    });
    passed = ((await res.json()) as { success?: boolean }).success === true;
  } catch {
    fail(503, 'challenge_unavailable');
  }
  // a token works once and for five minutes; the client asks for a new one and tries again
  if (!passed) fail(403, 'challenge_required', { siteKey: env.TURNSTILE_SITEKEY });
}
