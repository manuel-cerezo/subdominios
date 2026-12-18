// Theme switch shared by every page, like the one on manuelcerezo.com:
// one button that cycles auto (follows the system) → claro → oscuro.
const KEY = 'sub-theme';
const ORDER = ['', 'light', 'dark'] as const;
const LABEL: Record<string, string> = { '': 'Auto', light: 'Claro', dark: 'Oscuro' };

function store(t: string) {
  try {
    if (t) localStorage.setItem(KEY, t);
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
}

function stored(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

function current(): string {
  return document.documentElement.dataset.theme ?? '';
}

export function setTheme(t: string, save = true) {
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  if (save) store(t);
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]')) {
    b.textContent = LABEL[t] ?? LABEL[''];
    b.setAttribute('aria-label', `Tema: ${(LABEL[t] ?? LABEL['']).toLowerCase()}. Cambiar`);
  }
}

/** Applies the saved theme and wires the buttons with data-theme-toggle. */
export function initTheme() {
  document.addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('[data-theme-toggle]')) return;
    const i = ORDER.indexOf(current() as (typeof ORDER)[number]);
    setTheme(ORDER[(i + 1) % ORDER.length]);
  });
  setTheme(stored(), false);
}
