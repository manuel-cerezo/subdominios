import type { Check } from '../shared/types';
import { addresses, cnames, doh } from './dns';
import { detectHost } from './hosting';
import { fetchWithTimeout, readCapped, TimeoutError, USER_AGENT } from './net';

const HTTPS_MS = 6000;
const HTTP_MS = 4000;
const BODY_MAX = 64 * 1024;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/** The <title> of an HTML page, tidied and cut to a sensible length. */
export function extractTitle(html: string): string {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (!m) return '';
  const t = m[1]
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
      const k = e.toLowerCase();
      if (k.startsWith('#x')) return String.fromCodePoint(parseInt(k.slice(2), 16) || 32);
      if (k.startsWith('#')) return String.fromCodePoint(parseInt(k.slice(1), 10) || 32);
      return ENTITIES[k] ?? all;
    })
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > 140 ? t.slice(0, 139) + '…' : t;
}

/** "→ ejemplo.com/ruta" for a redirect, relative to where it came from. */
export function describeRedirect(location: string, from: string): string {
  try {
    const u = new URL(location, from);
    const f = new URL(from);
    if (u.host === f.host && u.protocol !== f.protocol && u.pathname === f.pathname)
      return `→ ${u.protocol.replace(':', '')}`;
    const path = u.pathname === '/' ? '' : u.pathname;
    return `→ ${u.host}${path}`;
  } catch {
    return '→ ' + location.slice(0, 80);
  }
}

/** Status from the HTTP answer: 401/403 and access gateways count as protected. */
export function classify(code: number, location: string): Check['status'] {
  if (code === 401 || code === 403 || code === 407) return 'lock';
  if (code >= 300 && code < 400 && /cloudflareaccess\.com|\/cdn-cgi\/access\/login/i.test(location)) return 'lock';
  if (code >= 500) return 'down';
  return 'ok';
}

async function probe(url: string, ms: number): Promise<Response> {
  return fetchWithTimeout(
    url,
    { redirect: 'manual', headers: { 'user-agent': USER_AGENT, accept: 'text/html,*/*;q=0.8' } },
    ms,
  );
}

/** DNS + one GET to the root of `name`. Never follows redirects, never reads more than 64 KB. */
export async function checkName(name: string): Promise<Check> {
  const checkedAt = new Date().toISOString();
  const base = { name, code: null, title: '', host: '', checkedAt };

  let dns = await doh(name, 'A');
  if (dns.status === 3) return { ...base, status: 'nodns', reason: 'No existe en DNS' };
  if (dns.status !== 0) return { ...base, status: 'nodns', reason: 'El DNS no respondió' };
  let chain = cnames(dns);
  if (!addresses(dns).length) {
    const v6 = await doh(name, 'AAAA');
    if (!addresses(v6).length) return { ...base, status: 'nodns', reason: 'Sin dirección IP', host: detectHost(chain) };
    dns = v6;
    chain = cnames(v6);
  }

  let res: Response | null = null;
  let url = `https://${name}/`;
  let fail = '';
  try {
    res = await probe(url, HTTPS_MS);
  } catch (e) {
    fail = e instanceof TimeoutError ? `Sin respuesta en ${HTTPS_MS / 1000} s` : 'No acepta conexiones HTTPS';
    url = `http://${name}/`;
    try {
      res = await probe(url, HTTP_MS);
    } catch {
      // keep the HTTPS reason: it is the one people expect
    }
  }
  if (!res) return { ...base, status: 'down', reason: fail, host: detectHost(chain), title: fail };

  const code = res.status;
  const location = res.headers.get('location') ?? '';
  const host = detectHost(chain, res.headers);
  let title = '';
  if (code >= 300 && code < 400 && location) {
    title = /cloudflareaccess\.com/i.test(location) ? 'Cloudflare Access' : describeRedirect(location, url);
    res.body?.cancel().catch(() => {});
  } else if (/html/i.test(res.headers.get('content-type') ?? '')) {
    const { text } = await readCapped(res, BODY_MAX, 4000).catch(() => ({ text: '' }));
    title = extractTitle(text);
  } else {
    res.body?.cancel().catch(() => {});
  }
  const status = classify(code, location);
  const out: Check = { ...base, status, code, title, host };
  if (location) out.location = location;
  if (status === 'down') out.reason = `Error ${code}`;
  return out;
}
