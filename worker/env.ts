// Bindings from wrangler.jsonc and the small helpers every route shares.
import { domainChain } from './domain';

interface RateLimiter {
  limit(opts: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  ASSETS: Fetcher;
  /** The only server storage: discovery results (v2:disc:<domain>, 12 h) and the exclusion list (v1:excl:<domain>). */
  CACHE: KVNamespace;
  /** Searches per minute and IP. */
  RL_SEARCH: RateLimiter;
  /** Check calls per minute and IP. */
  RL_CHECK: RateLimiter;
}

export const json = (body: unknown, status = 200, extra: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });

export const clientIp = (req: Request) => req.headers.get('cf-connecting-ip') ?? 'local';

/** True if the domain, or any domain above it, asked not to be listed. */
export async function isExcluded(env: Env, domain: string): Promise<boolean> {
  const hits = await Promise.all(domainChain(domain).map((d) => env.CACHE.get(`v1:excl:${d}`)));
  return hits.some((h) => h !== null);
}
