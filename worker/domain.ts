import { parse } from 'tldts';

export type DomainResult = { ok: true; domain: string } | { ok: false; error: string };

const bad = (error: string): DomainResult => ({ ok: false, error });

/**
 * Turns what someone typed ("https://www.Ejemplo.com/ruta", "*.ejemplo.com",
 * "ejemplo.com.") into a hostname we can search, or explains why not.
 * Rejects IPs, public suffixes (co.uk, github.io) and names without a real TLD.
 */
export function normalizeDomain(input: string): DomainResult {
  let s = input.trim().toLowerCase();
  if (!s) return bad('Escribe un dominio, por ejemplo ejemplo.com.');
  s = s
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/^[^@]*@/, '')
    .replace(/:\d+$/, '')
    .replace(/^(\*\.)+/, '')
    .replace(/\.$/, '');

  let host: string;
  try {
    host = new URL('http://' + s).hostname; // also converts IDN to punycode
  } catch {
    return bad('Eso no parece un dominio.');
  }
  if (host.length > 253 || !/^[a-z0-9.-]+$/.test(host)) return bad('Eso no parece un dominio.');

  const p = parse(host, { allowPrivateDomains: true });
  if (p.isIp) return bad('Escribe un dominio, no una dirección IP.');
  if (!p.isIcann && !p.isPrivate) return bad('Ese dominio no tiene una terminación pública conocida.');
  if (!p.domain)
    return bad(`«${host}» es una terminación pública, no un dominio. Prueba con uno que termine en .${host}.`);

  if (p.subdomain === 'www') host = p.domain;
  return { ok: true, domain: host };
}

/** The domain and its parents up to the registrable domain, for the exclusion list. */
export function domainChain(domain: string): string[] {
  const p = parse(domain, { allowPrivateDomains: true });
  const out: string[] = [];
  let d = domain;
  while (d && d !== p.publicSuffix) {
    out.push(d);
    if (d === p.domain) break;
    d = d.slice(d.indexOf('.') + 1);
  }
  return out;
}
