// Types shared by the Worker (API) and the page.

/** crt = crt.sh JSON page, crtdb = crt.sh database, cs = Certspotter, dns = common names tried over DNS.
 *  Names found in either crt.sh source carry src 'crt'. */
export type SourceId = 'crt' | 'crtdb' | 'cs' | 'dns';
export type SourceState = 'wait' | 'retry' | 'ok' | 'partial' | 'error' | 'off';

export interface SourceEvent {
  type: 'source';
  id: SourceId;
  state: SourceState;
  /** Short status for people, e.g. "170 certificados". */
  text: string;
  /** Right-hand detail, e.g. "intento 2 de 3". */
  detail: string;
}

export interface Name {
  name: string;
  /** Date (YYYY-MM-DD) of the newest certificate seen for this name, or null if found only by DNS. */
  last: string | null;
  src: SourceId[];
}

export interface NamesEvent {
  type: 'names';
  names: Name[];
}

export interface DoneEvent {
  type: 'done';
  domain: string;
  names: Name[];
  sources: SourceEvent[];
  /** ISO time of the discovery (from cache when cached). */
  checkedAt: string;
  cached: boolean;
  partial: boolean;
}

export interface ErrorEvent {
  type: 'error';
  code: 'invalid' | 'rate' | 'excluded' | 'internal';
  message: string;
}

export type DiscoverEvent = SourceEvent | NamesEvent | DoneEvent | ErrorEvent;

/** ok = responds, lock = asks to log in, down = resolves but fails, nodns = does not resolve. */
export type Status = 'ok' | 'lock' | 'down' | 'nodns';

export interface Check {
  name: string;
  status: Status;
  code: number | null;
  title: string;
  host: string;
  /** Why it is down or has no DNS, for people. */
  reason?: string;
  location?: string;
  checkedAt: string;
}

export interface CheckResponse {
  results: Check[];
}

/** Names per /api/check call: up to 4 fetches each (A, AAAA, HTTPS, HTTP) must fit 50 subrequests. */
export const MAX_CHECK_BATCH = 8;
