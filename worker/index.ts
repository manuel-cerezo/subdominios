import { NameSet } from '../shared/names';
import type { Check, CheckResponse, DiscoverEvent, DoneEvent, SourceEvent } from '../shared/types';
import { MAX_CHECK_BATCH } from '../shared/types';
import { checkName } from './check';
import { domainChain, normalizeDomain } from './domain';
import { fromCrtDb } from './crtdb';
import { CRT_ATTEMPTS, fromCertspotter, fromCommonNames, fromCrt } from './sources';

interface RateLimiter {
  limit(opts: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  ASSETS: Fetcher;
  /** Discovery results (v1:disc:<domain>) and the exclusion list (v1:excl:<domain>). */
  CACHE: KVNamespace;
  RL_SEARCH: RateLimiter;
  RL_CHECK: RateLimiter;
  /** Optional free SSLMate key. Without it Certspotter is not used. */
  CERTSPOTTER_API_KEY?: string;
}

const DISCOVERY_TTL = 12 * 3600; // seconds, when crt.sh answered
const DISCOVERY_TTL_PARTIAL = 15 * 60; // when a source failed
const CHECK_TTL = 3600;

const json = (body: unknown, status = 200, extra: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });

const clientIp = (req: Request) => req.headers.get('cf-connecting-ip') ?? 'local';

async function isExcluded(env: Env, domain: string): Promise<boolean> {
  const hits = await Promise.all(domainChain(domain).map((d) => env.CACHE.get(`v1:excl:${d}`)));
  return hits.some((h) => h !== null);
}

// ---------------------------------------------------------------- /api/discover

async function discover(req: Request, env: Env, url: URL, write: (e: DiscoverEvent) => void): Promise<void> {
  const norm = normalizeDomain(url.searchParams.get('d') ?? '');
  if (!norm.ok) return write({ type: 'error', code: 'invalid', message: norm.error });
  const domain = norm.domain;
  const fresh = url.searchParams.get('fresh') === '1';

  if (await isExcluded(env, domain)) {
    return write({ type: 'error', code: 'excluded', message: 'El responsable de este dominio ha pedido que no se muestren sus subdominios.' });
  }

  const key = `v1:disc:${domain}`;
  const cached = await env.CACHE.get<DoneEvent>(key, 'json');
  if (cached && !fresh) {
    for (const s of cached.sources) write(s);
    return write({ ...cached, cached: true });
  }

  const { success } = await env.RL_SEARCH.limit({ key: clientIp(req) });
  if (!success) {
    if (cached) {
      for (const s of cached.sources) write(s);
      return write({ ...cached, cached: true });
    }
    return write({ type: 'error', code: 'rate', message: 'Has hecho muchas búsquedas seguidas. Espera un minuto y vuelve a probar.' });
  }

  const set = new NameSet();
  const emit = (e: SourceEvent) => write(e);
  const useCs = !!env.CERTSPOTTER_API_KEY;
  emit({ type: 'source', id: 'crt', state: 'wait', text: 'Esperando respuesta…', detail: `intento 1 de ${CRT_ATTEMPTS}` });
  emit({ type: 'source', id: 'crtdb', state: 'wait', text: 'Conectando…', detail: '' });
  if (useCs) emit({ type: 'source', id: 'cs', state: 'wait', text: 'Esperando respuesta…', detail: '' });
  emit({ type: 'source', id: 'dns', state: 'wait', text: 'Probando por DNS', detail: '' });

  // Each source reports as soon as it finishes, with the names it brought.
  const run = async (p: Promise<SourceEvent>) => {
    const ev = await p;
    emit(ev);
    write({ type: 'names', names: set.list(domain) });
    return ev;
  };
  const sources = await Promise.all([
    run(fromCrt(domain, set, emit)),
    run(fromCrtDb(domain, set, emit)),
    ...(useCs ? [run(fromCertspotter(domain, env.CERTSPOTTER_API_KEY!, set))] : []),
    run(fromCommonNames(domain, set, emit)),
  ]);

  // Either crt.sh source is enough: the database is the more complete one.
  const crtOk = sources.some((s) => (s.id === 'crt' || s.id === 'crtdb') && s.state === 'ok');
  const partial = !crtOk || sources.some((s) => s.state === 'partial');
  const done: DoneEvent = {
    type: 'done', domain, names: set.list(domain), sources, checkedAt: new Date().toISOString(), cached: false, partial,
  };
  write(done);
  // A search where crt.sh failed is retried sooner; a good answer is kept 12 h.
  await env.CACHE.put(key, JSON.stringify(done), {
    expirationTtl: crtOk ? DISCOVERY_TTL : DISCOVERY_TTL_PARTIAL,
  });
}

function discoverStream(req: Request, env: Env, url: URL, ctx: ExecutionContext): Response {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const enc = new TextEncoder();
  let open = true;
  const write = (e: DiscoverEvent) => {
    if (open) writer.write(enc.encode(JSON.stringify(e) + '\n')).catch(() => (open = false));
  };
  const job = discover(req, env, url, write)
    .catch((err) => {
      console.error('discover failed', err);
      write({ type: 'error', code: 'internal', message: 'Algo ha fallado en el servidor. Vuelve a probar en un momento.' });
    })
    .finally(() => writer.close().catch(() => {}));
  ctx.waitUntil(job);
  return new Response(readable, {
    headers: {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

// ---------------------------------------------------------------- /api/check

const cacheKey = (name: string) => new Request(`https://subdominios.cache/v1/check/${name}`);

async function check(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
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
  if (!names.length || names.length > MAX_CHECK_BATCH) return json({ error: `Entre 1 y ${MAX_CHECK_BATCH} nombres` }, 400);
  if (names.some((n) => n !== domain && !n.endsWith('.' + domain))) return json({ error: 'Nombres fuera del dominio' }, 400);
  if (await isExcluded(env, domain)) return json({ error: 'Dominio excluido' }, 403);

  const cache = caches.default;
  const fresh = body.fresh === true;
  const hits = fresh ? names.map(() => undefined) : await Promise.all(names.map((n) => cache.match(cacheKey(n))));
  const results: (Check | null)[] = await Promise.all(hits.map(async (h) => (h ? ((await h.json()) as Check) : null)));
  const missing = names.filter((_, i) => !results[i]);

  if (missing.length) {
    const { success } = await env.RL_CHECK.limit({ key: clientIp(req) });
    if (!success) return json({ error: 'Demasiadas comprobaciones seguidas. Espera un minuto.' }, 429, { 'retry-after': '60' });
    const fresh = await Promise.all(missing.map((n) => checkName(n)));
    for (const r of fresh) {
      results[names.indexOf(r.name)] = r;
      ctx.waitUntil(
        cache.put(cacheKey(r.name), new Response(JSON.stringify(r), { headers: { 'cache-control': `max-age=${CHECK_TTL}` } })),
      );
    }
  }
  return json({ results: results as Check[] } satisfies CheckResponse);
}

// ---------------------------------------------------------------- router

export default {
  async fetch(req, env, ctx): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/api/discover' && req.method === 'GET') return discoverStream(req, env, url, ctx);
    if (url.pathname === '/api/check' && req.method === 'POST') return check(req, env, ctx);
    if (url.pathname.startsWith('/api/')) return json({ error: 'No existe' }, 404);
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
