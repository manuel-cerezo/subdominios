// crt.sh JSON page. Quick for small domains, but it often answers 502 or cuts
// large lists, so it is retried and read up to a fixed size.
import { cleanName, type NameSet } from '../../shared/names';
import type { SourceEvent } from '../../shared/types';
import { fetchWithTimeout, readCapped, sleep, TimeoutError, USER_AGENT } from '../net';
import { fmt, sourceEvent, tries, type Emit } from './event';

/** Above this, crt.sh answers are cut: parsing more would not fit the CPU of the free plan. */
export const CRT_MAX_BYTES = 4_000_000;
// crt.sh often answers 502 in a fraction of a second, so retrying is cheap.
const TIMEOUTS = [20_000, 25_000, 25_000];
export const CRT_ATTEMPTS = TIMEOUTS.length;

const ev = (state: SourceEvent['state'], text: string, detail?: string) => sourceEvent('crt', state, text, detail);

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
  const headers = { 'user-agent': USER_AGENT, accept: 'application/json' };
  let why = '';

  for (let i = 0; i < CRT_ATTEMPTS; i++) {
    if (i > 0) {
      emit(ev('retry', `${why}, reintentando`, `intento ${i + 1} de ${CRT_ATTEMPTS}`));
      await sleep(1500 * i);
    }
    try {
      const res = await fetchWithTimeout(url, { headers }, TIMEOUTS[i]);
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
      if (truncated) {
        return ev('partial', `${fmt(records)} certificados (lista parcial: respuesta demasiado grande)`, tries(i));
      }
      return ev('ok', records ? `${fmt(records)} certificados` : 'Ningún certificado', tries(i));
    } catch (e) {
      why = e instanceof TimeoutError ? `sin respuesta en ${e.ms / 1000} s` : 'no se pudo conectar';
    }
  }
  return ev('error', `No respondió (${why})`, `${CRT_ATTEMPTS} intentos`);
}
