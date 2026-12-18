import type { Name, SourceId } from './types';

const HOST_RE = /^(?=.{1,253}$)([a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z0-9-]{2,63}$/;

/**
 * Cleans a name found in a certificate or DNS answer and keeps it only if it
 * is the domain itself or one of its subdomains. Wildcards and anything that
 * is not a hostname (emails, IPs, spaces) are dropped.
 */
export function cleanName(raw: string, domain: string): string | null {
  const n = raw.trim().toLowerCase().replace(/\.$/, '');
  if (!n || n.includes('*') || n.includes('@') || n.includes(' ')) return null;
  if (n !== domain && !n.endsWith('.' + domain)) return null;
  if (!HOST_RE.test(n)) return null;
  return n;
}

/** Collects names from several sources, keeping the newest date and every source. */
export class NameSet {
  private map = new Map<string, { last: string | null; src: Set<SourceId> }>();

  add(name: string, last: string | null, src: SourceId): void {
    const cur = this.map.get(name);
    if (!cur) {
      this.map.set(name, { last, src: new Set([src]) });
      return;
    }
    if (last && (!cur.last || last > cur.last)) cur.last = last;
    cur.src.add(src);
  }

  has(name: string): boolean {
    return this.map.has(name);
  }

  get size(): number {
    return this.map.size;
  }

  list(domain: string): Name[] {
    return sortNames(
      [...this.map].map(([name, v]) => ({ name, last: v.last, src: [...v.src].sort() as SourceId[] })),
      domain,
    );
  }
}

/** The domain itself first, then newest certificate first, then by name. */
export function sortNames(names: Name[], domain: string): Name[] {
  return names.sort((a, b) => {
    if (a.name === domain) return -1;
    if (b.name === domain) return 1;
    const la = a.last ?? '';
    const lb = b.last ?? '';
    if (la !== lb) return la < lb ? 1 : -1;
    return a.name.localeCompare(b.name);
  });
}
