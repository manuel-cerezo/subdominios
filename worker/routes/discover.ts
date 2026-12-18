// GET /api/discover?d=<domain>
// Asks every source at once and streams what each one finds as NDJSON lines.
import { NameSet } from '../../shared/names';
import type { DiscoverEvent, DoneEvent, SourceEvent } from '../../shared/types';
import { normalizeDomain } from '../domain';
import { clientIp, isExcluded, type Env } from '../env';
import { fromCertspotter } from '../sources/certspotter';
import { fromCommonNames } from '../sources/common-names';
import { CRT_ATTEMPTS, fromCrt } from '../sources/crt';
import { fromCrtDb } from '../sources/crtdb';
import { sourceEvent } from '../sources/event';

const TTL = 12 * 3600; // seconds, when crt.sh answered
const TTL_PARTIAL = 15 * 60; // when no crt.sh route answered, try again sooner

type Write = (e: DiscoverEvent) => void;

const MESSAGES = {
  excluded: 'El responsable de este dominio ha pedido que no se muestren sus subdominios.',
  rate: 'Has hecho muchas búsquedas seguidas. Espera un minuto y vuelve a probar.',
  internal: 'Algo ha fallado en el servidor. Vuelve a probar en un momento.',
};

export function discoverRoute(req: Request, env: Env, url: URL, ctx: ExecutionContext): Response {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const enc = new TextEncoder();
  let open = true;
  const write: Write = (e) => {
    if (open) writer.write(enc.encode(JSON.stringify(e) + '\n')).catch(() => (open = false));
  };

  const job = discover(req, env, url, write)
    .catch((err) => {
      console.error('discover failed', err);
      write({ type: 'error', code: 'internal', message: MESSAGES.internal });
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

async function discover(req: Request, env: Env, url: URL, write: Write): Promise<void> {
  const norm = normalizeDomain(url.searchParams.get('d') ?? '');
  if (!norm.ok) return write({ type: 'error', code: 'invalid', message: norm.error });
  const domain = norm.domain;
  const fresh = url.searchParams.get('fresh') === '1';

  if (await isExcluded(env, domain)) return write({ type: 'error', code: 'excluded', message: MESSAGES.excluded });

  const key = `v1:disc:${domain}`;
  const cached = await env.CACHE.get<DoneEvent>(key, 'json');
  const replay = (done: DoneEvent) => {
    for (const s of done.sources) write(s);
    write({ ...done, cached: true });
  };
  if (cached && !fresh) return replay(cached);

  // Over the limit, an older answer is still better than an error.
  const { success } = await env.RL_SEARCH.limit({ key: clientIp(req) });
  if (!success) {
    if (cached) return replay(cached);
    return write({ type: 'error', code: 'rate', message: MESSAGES.rate });
  }

  const done = await search(domain, env.CERTSPOTTER_API_KEY, write);
  write(done);
  await env.CACHE.put(key, JSON.stringify(done), { expirationTtl: crtAnswered(done.sources) ? TTL : TTL_PARTIAL });
}

/** Runs every source in parallel; each one reports as soon as it finishes. */
async function search(domain: string, csKey: string | undefined, write: Write): Promise<DoneEvent> {
  const set = new NameSet();
  const emit = (e: SourceEvent) => write(e);

  emit(sourceEvent('crt', 'wait', 'Esperando respuesta…', `intento 1 de ${CRT_ATTEMPTS}`));
  emit(sourceEvent('crtdb', 'wait', 'Conectando…'));
  if (csKey) emit(sourceEvent('cs', 'wait', 'Esperando respuesta…'));
  emit(sourceEvent('dns', 'wait', 'Probando por DNS'));

  const run = async (job: Promise<SourceEvent>) => {
    const ev = await job;
    emit(ev);
    write({ type: 'names', names: set.list(domain) });
    return ev;
  };
  const sources = await Promise.all([
    run(fromCrt(domain, set, emit)),
    run(fromCrtDb(domain, set, emit)),
    ...(csKey ? [run(fromCertspotter(domain, csKey, set))] : []),
    run(fromCommonNames(domain, set, emit)),
  ]);

  return {
    type: 'done',
    domain,
    names: set.list(domain),
    sources,
    checkedAt: new Date().toISOString(),
    cached: false,
    partial: !crtAnswered(sources) || sources.some((s) => s.state === 'partial'),
  };
}

/** Either crt.sh route is enough: the database is the more complete one. */
const crtAnswered = (sources: SourceEvent[]) =>
  sources.some((s) => (s.id === 'crt' || s.id === 'crtdb') && s.state === 'ok');
