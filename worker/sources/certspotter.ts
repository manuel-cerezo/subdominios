// Certspotter (SSLMate). Only used with an API key: without one SSLMate allows
// personal or evaluation use only.
import { cleanName, type NameSet } from '../../shared/names';
import type { SourceEvent } from '../../shared/types';
import { fetchWithTimeout, TimeoutError, USER_AGENT } from '../net';
import { fmt, sourceEvent } from './event';

interface Issuance {
  dns_names?: string[];
  not_before?: string;
}

const ev = (state: SourceEvent['state'], text: string, detail?: string) => sourceEvent('cs', state, text, detail);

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

export async function fromCertspotter(domain: string, key: string, into: NameSet): Promise<SourceEvent> {
  const url =
    'https://api.certspotter.com/v1/issuances' +
    `?domain=${encodeURIComponent(domain)}&include_subdomains=true&expand=dns_names`;
  try {
    const res = await fetchWithTimeout(
      url,
      { headers: { authorization: `Bearer ${key}`, 'user-agent': USER_AGENT } },
      20_000,
    );
    if (res.status === 429) return ev('error', 'Límite por hora agotado; se sigue sin esta fuente', '429');
    if (!res.ok) return ev('error', `${res.status} del servidor`, 'falló');

    const list = (await res.json()) as Issuance[];
    const before = into.size;
    const n = parseCertspotter(list, domain, into);
    if (!n) return ev('ok', 'Ningún certificado vigente', 'ok');
    return ev('ok', `${fmt(n)} certificados vigentes, ${fmt(into.size - before)} nombres nuevos`, 'ok');
  } catch (e) {
    return ev('error', e instanceof TimeoutError ? 'Sin respuesta en 20 s' : 'No se pudo conectar', 'falló');
  }
}
