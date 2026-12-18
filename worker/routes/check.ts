// POST /api/check  { d, names }
// Checks up to MAX_CHECK_BATCH names: DNS, HTTP code, title and host.
// Nothing is stored here: the browser keeps each answer for an hour.
import type { CheckResponse } from '../../shared/types';
import { MAX_CHECK_BATCH } from '../../shared/types';
import { normalizeDomain } from '../domain';
import { clientIp, isExcluded, json, type Env } from '../env';
import { checkName } from '../probe';

export async function checkRoute(req: Request, env: Env): Promise<Response> {
  let body: { d?: unknown; names?: unknown };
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

  const { success } = await env.RL_CHECK.limit({ key: clientIp(req) });
  if (!success) {
    return json({ error: 'Demasiadas comprobaciones seguidas. Espera un minuto.' }, 429, { 'retry-after': '60' });
  }

  const results = await Promise.all(names.map(checkName));
  return json({ results } satisfies CheckResponse);
}
