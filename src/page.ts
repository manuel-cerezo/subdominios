// Text pages (Cómo funciona, 404): styles and the theme switch only.
import './style.css';

function setTheme(t: string, save = true) {
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  if (save) {
    try {
      if (t) localStorage.setItem('sub-theme', t);
      else localStorage.removeItem('sub-theme');
    } catch {
      /* private mode */
    }
  }
  document.querySelectorAll<HTMLButtonElement>('[data-th]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.th === t)));
}

document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-th]');
  if (b) setTheme(b.dataset.th ?? '');
});

let saved = '';
try {
  saved = localStorage.getItem('sub-theme') ?? '';
} catch {
  /* private mode */
}
setTheme(saved, false);
