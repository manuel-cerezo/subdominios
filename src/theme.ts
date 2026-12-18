// Theme switch shared by every page: auto (follows the system), claro or oscuro.
const KEY = 'sub-theme';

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

export function setTheme(t: string, save = true) {
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  if (save) store(t);
  document
    .querySelectorAll<HTMLButtonElement>('[data-th]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.th === t)));
}

/** Applies the saved theme and wires the buttons with data-th. */
export function initTheme() {
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-th]');
    if (b) setTheme(b.dataset.th ?? '');
  });
  setTheme(stored(), false);
}
