// POST /api/check  { d, names, fresh? }
// Checks up to MAX_CHECK_BATCH names: DNS, HTTP code, title and host.
import type { Check, CheckResponse } from '../../shared/types';
import { MAX_CHECK_BATCH } from '../../shared/types';
import { normalizeDomain } from '../domain';
import { clientIp, isExcluded, json, type Env } from '../env';
import { checkName } from '../probe';

const TTL = 3600; // seconds

const cacheKey = (name: string) => new Request(`https://subdominios.cache/v1/check/${name}`);

export async function checkRoute(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  let body: { d?: unknown; names?: unknown; fresh?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'JSON no válido' }, 400);
  }

  const norm = normalizeDomain(String(body.d ?? ''));
  if (!norm.ok) return json({ error: norm.error }, 400);
  const domain = norm.domain;
  const names = Array.isArray(body.names) ? [...new Set(body.names.map(String))] : [];
  if (!names.length || names.length > MAX_CHECK_BATCH) {
    return json({ error: `Entre 1 y ${MAX_CHECK_BATCH} nombres` }, 400);
  }
  if (names.some((n) => n !== domain && !n.endsWith('.' + domain))) {
    return json({ error: 'Nombres fuera del dominio' }, 400);
  }
  if (await isExcluded(env, domain)) return json({ error: 'Dominio excluido' }, 403);

  // Names checked in the last hour come from the cache and do not count for the limit.
  const cache = caches.default;
  const hits = body.fresh === true ? [] : await Promise.all(names.map((n) => cache.match(cacheKey(n))));
  const results = await Promise.all(names.map(async (_, i) => (hits[i] ? ((await hits[i].json()) as Check) : null)));
  const missing = names.filter((_, i) => !results[i]);

  if (missing.length) {
    const { success } = await env.RL_CHECK.limit({ key: clientIp(req) });
    if (!success) {
      return json({ error: 'Demasiadas comprobaciones seguidas. Espera un minuto.' }, 429, { 'retry-after': '60' });
    }
    for (const r of await Promise.all(missing.map(checkName))) {
      results[names.indexOf(r.name)] = r;
      const stored = new Response(JSON.stringify(r), { headers: { 'cache-control': `max-age=${TTL}` } });
      ctx.waitUntil(cache.put(cacheKey(r.name), stored));
    }
  }
  return json({ results: results as Check[] } satisfies CheckResponse);
}
