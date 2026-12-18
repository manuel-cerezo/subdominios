// crt.sh public Postgres database (guest access). Far more complete and more
// reliable than crt.sh's JSON page for large domains, but it often refuses
// connections when full ("max_client_conn"), so it is retried.
import { Client } from 'pg';
import { cleanName, type NameSet } from '../../shared/names';
import type { SourceEvent } from '../../shared/types';
import { sleep } from '../net';
import { fmt, sourceEvent, tries, type Emit } from './event';

export const CRTDB_MAX_ROWS = 5000;
const ATTEMPTS = 3;
const QUERY_MS = 50_000;

// Aggregated on the server: one row per name with the date of its newest
// certificate, so the Worker parses little and stays within the CPU budget.
export const CRTDB_SQL = `
SELECT lower(cai.name_value) AS name, max(x509_notBefore(cai.certificate))::date::text AS last
FROM certificate_and_identities cai
WHERE plainto_tsquery('certwatch', $1) @@ identities(cai.certificate)
  AND (lower(cai.name_value) = $1 OR lower(cai.name_value) LIKE ('%.' || $1))
GROUP BY 1
ORDER BY 2 DESC
LIMIT ${CRTDB_MAX_ROWS}`;

const ev = (state: SourceEvent['state'], text: string, detail?: string) => sourceEvent('crtdb', state, text, detail);

/** Turns a connection or query error into a short reason for the page. */
function reason(msg: string): string {
  if (/max_client_conn|too many/i.test(msg)) return 'demasiadas conexiones';
  if (/timeout/i.test(msg)) return 'sin respuesta a tiempo';
  return 'no se pudo conectar';
}

const names = (n: number) => (n === 0 ? 'Ningún nombre' : n === 1 ? '1 nombre' : `${fmt(n)} nombres`);

export function addRows(rows: { name: string; last: string | null }[], domain: string, into: NameSet): number {
  let n = 0;
  for (const r of rows) {
    const name = cleanName(r.name, domain);
    if (name) {
      into.add(name, r.last, 'crt');
      n++;
    }
  }
  return n;
}

export async function fromCrtDb(domain: string, into: NameSet, emit: Emit): Promise<SourceEvent> {
  let why = '';
  for (let i = 0; i < ATTEMPTS; i++) {
    if (i > 0) {
      emit(ev('retry', `${why}, reintentando`, `intento ${i + 1} de ${ATTEMPTS}`));
      await sleep(2500 * i);
    }
    const client = new Client({
      host: 'crt.sh',
      port: 5432,
      user: 'guest',
      database: 'certwatch',
      connectionTimeoutMillis: 10_000,
      query_timeout: QUERY_MS,
    });
    try {
      await client.connect();
      emit(ev('wait', 'Consultando la base de datos…', i ? `intento ${i + 1} de ${ATTEMPTS}` : ''));
      const res = await client.query<{ name: string; last: string | null }>(CRTDB_SQL, [domain]);
      const n = addRows(res.rows, domain, into);
      if (res.rows.length >= CRTDB_MAX_ROWS) {
        return ev('partial', `${fmt(n)} nombres (lista parcial: hay más de ${fmt(CRTDB_MAX_ROWS)})`, tries(i));
      }
      return ev('ok', names(n), tries(i));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      why = reason(msg);
      console.log('crtdb', domain, i + 1, msg);
    } finally {
      client.end().catch(() => {});
    }
  }
  return ev('error', `No respondió (${why})`, `${ATTEMPTS} intentos`);
}
