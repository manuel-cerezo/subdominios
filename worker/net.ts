// Small network helpers shared by the sources and the checks.

export const USER_AGENT = 'subdominios.manuelcerezo.com (+https://subdominios.manuelcerezo.com/como-funciona/)';

export class TimeoutError extends Error {
  constructor(public ms: number) {
    super(`timeout after ${ms} ms`);
  }
}

/** fetch() that gives up after `ms` milliseconds (headers only; the body is read separately). */
export async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    if (ctrl.signal.aborted) throw new TimeoutError(ms);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads at most `max` bytes of a body as text and cancels the rest.
 * `truncated` says whether there was more. Gives up reading after `ms`.
 */
export async function readCapped(
  res: Response,
  max: number,
  ms = 20000,
): Promise<{ text: string; truncated: boolean }> {
  if (!res.body) return { text: '', truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  const deadline = Date.now() + ms;
  try {
    while (true) {
      const left = deadline - Date.now();
      if (left <= 0) {
        truncated = true;
        break;
      }
      const r = await Promise.race([
        reader.read(),
        new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), left)),
      ]);
      if (r === 'timeout') {
        truncated = true;
        break;
      }
      if (r.done) break;
      const room = max - size;
      if (r.value.byteLength >= room) {
        chunks.push(r.value.subarray(0, room));
        size += room;
        truncated = true;
        break;
      }
      chunks.push(r.value);
      size += r.value.byteLength;
    }
  } finally {
    if (truncated) reader.cancel().catch(() => {});
  }
  const all = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.byteLength;
  }
  return { text: new TextDecoder().decode(all), truncated };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
