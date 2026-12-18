import { fetchWithTimeout } from './net';

export interface DnsAnswer {
  name: string;
  type: number;
  data: string;
}

export interface DnsResult {
  /** 0 NOERROR, 2 SERVFAIL, 3 NXDOMAIN; -1 when the query itself failed. */
  status: number;
  answers: DnsAnswer[];
}

export const DNS_A = 1;
export const DNS_CNAME = 5;
export const DNS_AAAA = 28;

/** One DNS-over-HTTPS query to Cloudflare's resolver (JSON API). */
export async function doh(name: string, type: 'A' | 'AAAA' = 'A', ms = 4000): Promise<DnsResult> {
  try {
    const res = await fetchWithTimeout(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`,
      { headers: { accept: 'application/dns-json' } },
      ms,
    );
    if (!res.ok) return { status: -1, answers: [] };
    const j = (await res.json()) as { Status: number; Answer?: DnsAnswer[] };
    return { status: j.Status, answers: j.Answer ?? [] };
  } catch {
    return { status: -1, answers: [] };
  }
}

export const cnames = (r: DnsResult) =>
  r.answers.filter((a) => a.type === DNS_CNAME).map((a) => a.data.replace(/\.$/, '').toLowerCase());
export const addresses = (r: DnsResult) =>
  r.answers.filter((a) => a.type === DNS_A || a.type === DNS_AAAA).map((a) => a.data);

/**
 * Common names tried over DNS. Kept short on purpose: this is a light check,
 * not brute force, and it must fit the 50 subrequests of the free plan.
 */
export const COMMON_NAMES = [
  'www',
  'api',
  'app',
  'admin',
  'blog',
  'mail',
  'webmail',
  'smtp',
  'imap',
  'autodiscover',
  'vpn',
  'remote',
  'dev',
  'staging',
  'test',
  'beta',
  'demo',
  'docs',
  'help',
  'support',
  'status',
  'shop',
  'store',
  'cdn',
  'static',
  'assets',
  'media',
  'portal',
  'dashboard',
  'auth',
  'login',
  'sso',
  'git',
  'intranet',
  'm',
  'old',
];
