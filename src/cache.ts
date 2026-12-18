// A small query cache in this browser (localStorage). Going back to a domain
// shows the saved answer at once, without calling the Worker.
const PREFIX = 'sub:v1:';

interface Entry<T> {
  exp: number; // ms since epoch
  value: T;
}

export function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const entry = JSON.parse(raw) as Entry<T>;
    if (entry.exp > Date.now()) return entry.value;
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* private mode or a broken entry */
  }
  return null;
}

/** Saves until `exp`. When the browser is full, old entries go first. */
export function write<T>(key: string, value: T, exp: number) {
  const raw = JSON.stringify({ exp, value } satisfies Entry<T>);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      localStorage.setItem(PREFIX + key, raw);
      return;
    } catch {
      if (attempt === 0) prune(true);
    }
  }
}

/** Drops expired entries; with `all`, every entry of this page. */
export function prune(all = false) {
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(PREFIX)) continue;
      const exp = (JSON.parse(localStorage.getItem(k) ?? '{}') as Partial<Entry<unknown>>).exp ?? 0;
      if (all || exp <= Date.now()) localStorage.removeItem(k);
    }
  } catch {
    /* private mode */
  }
}
