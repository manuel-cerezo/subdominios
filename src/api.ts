// The two calls the page makes to the Worker.
import type { Check, CheckResponse, DiscoverEvent } from '../shared/types';

/** Starts a search. The answer is a stream of NDJSON events, read with readEvents. */
export const discover = (domain: string, fresh: boolean, signal: AbortSignal) =>
  fetch(`/api/discover?d=${encodeURIComponent(domain)}${fresh ? '&fresh=1' : ''}`, { signal });

/** Calls onEvent for every line of the stream until it ends. */
export async function readEvents(body: NonNullable<Response['body']>, onEvent: (e: DiscoverEvent) => void) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += value;
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onEvent(JSON.parse(line) as DiscoverEvent);
    }
  }
}

export type CheckAnswer = { kind: 'ok'; results: Check[] } | { kind: 'rate' } | { kind: 'failed' };

/** Checks one batch of names (at most MAX_CHECK_BATCH). */
export async function check(
  domain: string,
  names: string[],
  fresh: boolean,
  signal: AbortSignal,
): Promise<CheckAnswer> {
  const res = await fetch('/api/check', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ d: domain, names, fresh }),
    signal,
  });
  if (res.status === 429) return { kind: 'rate' };
  if (!res.ok) return { kind: 'failed' };
  const { results } = (await res.json()) as CheckResponse;
  return { kind: 'ok', results };
}
