import { cleanName, NameSet } from '../shared/names';
import type { SourceEvent } from '../shared/types';
import { addresses, COMMON_NAMES, doh } from './dns';
import { fetchWithTimeout, readCapped, sleep, TimeoutError, USER_AGENT } from './net';

type Emit = (e: SourceEvent) => void;
const src = (id: SourceEvent['id'], state: SourceEvent['state'], text: string, detail = ''): SourceEvent => ({
  type: 'source', id, state, text, detail,
});

const fmt = (n: number) => n.toLocaleString('es-ES');

// ---------------------------------------------------------------- crt.sh

/** Above this, crt.sh answers are cut: parsing more would not fit the CPU of the free plan. */
export const CRT_MAX_BYTES = 4_000_000;
// crt.sh often answers 502 in a fraction of a second, so retrying is cheap.
const CRT_TIMEOUTS = [20_000, 25_000, 25_000, 25_000];
export const CRT_ATTEMPTS = CRT_TIMEOUTS.length;

/**
 * Parses crt.sh JSON, also when it was cut short: every complete record
 * (a flat object) is read on its own.
 */
export function parseCrt(text: string, domain: string, into: NameSet): number {
  let records = 0;
  for (const m of text.matchAll(/\{[^{}]*\}/g)) {
    let r: { name_value?: string; common_name?: string; not_before?: string };
    try {
      r = JSON.parse(m[0]);
    } catch {
      continue;
    }
    records++;
    const date = r.not_before?.slice(0, 10) ?? null;
    for (const raw of [...(r.name_value ?? '').split('\n'), r.common_name ?? '']) {
      const n = cleanName(raw, domain);
      if (n) into.add(n, date, 'crt');
    }
  }
  return records;
}

export async function fromCrt(domain: string, into: NameSet, emit: Emit): Promise<SourceEvent> {
  const url = `https://crt.sh/?q=${encodeURIComponent(domain)}&output=json`;
  let why = '';
  for (let i = 0; i < CRT_TIMEOUTS.length; i++) {
    if (i > 0) {
      emit(src('crt', 'retry', `${why}, reintentando`, `intento ${i + 1} de ${CRT_TIMEOUTS.length}`));
      await sleep(1500 * i);
    }
    try {
      const res = await fetchWithTimeout(url, { headers: { 'user-agent': USER_AGENT, accept: 'application/json' } }, CRT_TIMEOUTS[i]);
      if (!res.ok) {
        why = `${res.status} del servidor`;
        res.body?.cancel().catch(() => {});
        continue;
      }
      const { text, truncated } = await readCapped(res, CRT_MAX_BYTES, 40_000);
      const records = parseCrt(text, domain, into);
      if (!truncated && records === 0 && !/^\s*\[\s*\]\s*$/.test(text)) {
        why = 'respuesta ilegible';
        continue;
      }
      const tries = i === 0 ? 'ok' : `${i + 1}.º intento`;
      if (truncated) {
        return src('crt', 'partial', `${fmt(records)} certificados (lista parcial: respuesta demasiado grande)`, tries);
      }
      return src('crt', 'ok', records ? `${fmt(records)} certificados` : 'Ningún certificado', tries);
    } catch (e) {
      why = e instanceof TimeoutError ? `sin respuesta en ${e.ms / 1000} s` : 'no se pudo conectar';
    }
  }
  return src('crt', 'error', `No respondió (${why})`, `${CRT_TIMEOUTS.length} intentos`);
}

// ---------------------------------------------------------------- Certspotter

interface Issuance {
  dns_names?: string[];
  not_before?: string;
}

export function parseCertspotter(list: Issuance[], domain: string, into: NameSet): number {
  for (const it of list) {
    const date = it.not_before?.slice(0, 10) ?? null;
    for (const raw of it.dns_names ?? []) {
      const n = cleanName(raw, domain);
      if (n) into.add(n, date, 'cs');
    }
  }
  return list.length;
}

/** Only used with an API key: without one SSLMate allows personal or evaluation use only. */
export async function fromCertspotter(domain: string, key: string, into: NameSet): Promise<SourceEvent> {
  const url = `https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(domain)}&include_subdomains=true&expand=dns_names`;
  try {
    const res = await fetchWithTimeout(url, { headers: { authorization: `Bearer ${key}`, 'user-agent': USER_AGENT } }, 20_000);
    if (res.status === 429) return src('cs', 'error', 'Límite por hora agotado; se sigue sin esta fuente', '429');
    if (!res.ok) return src('cs', 'error', `${res.status} del servidor`, 'falló');
    const list = (await res.json()) as Issuance[];
    const before = into.size;
    const n = parseCertspotter(list, domain, into);
    return src('cs', 'ok', n ? `${fmt(n)} certificados vigentes, ${fmt(into.size - before)} nombres nuevos` : 'Ningún certificado vigente', 'ok');
  } catch (e) {
    return src('cs', 'error', e instanceof TimeoutError ? 'Sin respuesta en 20 s' : 'No se pudo conectar', 'falló');
  }
}

// ---------------------------------------------------------------- common names over DNS

export async function fromCommonNames(domain: string, into: NameSet, emit: Emit): Promise<SourceEvent> {
  // A domain that answers for any name (wildcard DNS) would fill the list with false hits.
  const probe = await doh(`zz-${crypto.randomUUID().slice(0, 8)}.${domain}`);
  if (addresses(probe).length) return src('dns', 'off', 'El dominio responde a cualquier nombre (DNS comodín): se omite', 'omitido');

  // The domain itself is always listed when it resolves, even if no certificate source answered.
  const apex = await doh(domain);
  if (apex.status === 0 && addresses(apex).length) into.add(domain, null, 'dns');

  let done = 0;
  let found = 0;
  const total = COMMON_NAMES.length;
  await Promise.all(
    COMMON_NAMES.map(async (label) => {
      const name = `${label}.${domain}`;
      const r = await doh(name);
      if (r.status === 0 && addresses(r).length) {
        found++;
        into.add(name, null, 'dns');
      }
      done++;
      if (done % 12 === 0 && done < total) emit(src('dns', 'wait', 'Probando por DNS', `${done} / ${total}`));
    }),
  );
  return src('dns', 'ok', found ? `${found} de ${total} existen` : `Ninguno de ${total} existe`, 'ok');
}
