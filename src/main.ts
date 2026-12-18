import './style.css';
import { exportFileName, toCSV, toJSON, type ExportRow } from '../shared/export';
import type { Check, DiscoverEvent, DoneEvent, Name, SourceEvent, SourceId, Status } from '../shared/types';
import { MAX_CHECK_BATCH } from '../shared/types';
import * as api from './api';
import * as cache from './cache';
import { initTheme } from './theme';

// ---------------------------------------------------------------- settings

/** Names checked automatically per search; the rest wait for "Comprobar más". */
const FIRST_CHECKS = 150;
const MORE_CHECKS = 50;
const PARALLEL_BATCHES = 3;
const ROWS_STEP = 300;
/** Pause after the Worker says too many checks (429). */
const RATE_PAUSE = 30_000;
/** How long this browser keeps answers: the same times as the Worker. */
const KEEP_SEARCH = 12 * 3600_000;
const KEEP_SEARCH_PARTIAL = 15 * 60_000;
const KEEP_CHECK = 3600_000;

const SOURCE_LABEL: Record<SourceId, string> = {
  crt: 'crt.sh (web)',
  crtdb: 'crt.sh (base de datos)',
  dns: 'Nombres típicos',
};
const STATUS_LABEL: Record<Status, string> = { ok: 'Activo', lock: 'Protegido', down: 'Caído', nodns: 'Sin DNS' };
type Filter = 'all' | 'ok' | 'down' | 'nodns';
const FILTERS: [Filter, string][] = [
  ['all', 'Todos'],
  ['ok', 'Activos'],
  ['down', 'Caídos'],
  ['nodns', 'Sin DNS'],
];

// ---------------------------------------------------------------- state

let domain = '';
let names: Name[] = [];
const checks = new Map<string, Check>();
const queued = new Set<string>(); // waiting or in flight
let checkBudget = FIRST_CHECKS; // how many names may be checked in this search
let freshChecks = false;
let sources = new Map<SourceId, SourceEvent>();
let discovering = false;
let checkedAt = '';
let cached = false;
let partial = false;
let filter: Filter = 'all';
let query = '';
let rowsShown = ROWS_STEP;
let run: AbortController | null = null;
let checkDone = 0;
let checkTotal = 0;
let pausedUntil = 0;
let shownBefore = new Set<string>();

// ---------------------------------------------------------------- helpers

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const nf = (n: number) => n.toLocaleString('es-ES');
const fmtDate = (d: string | null) =>
  d
    ? new Date(d + 'T12:00:00')
        .toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
        .replace('.', '')
    : '';
const group = (c: Check): Exclude<Filter, 'all'> => (c.status === 'lock' ? 'ok' : c.status);

function ago(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return `hace ${h} h`;
}

let toastTimer = 0;
function toast(msg: string) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('on'), 2400);
}

let frame = 0;
function render() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    draw();
  });
}

// ---------------------------------------------------------------- views

function showHome() {
  run?.abort();
  domain = '';
  $('home').hidden = false;
  $('hint').hidden = false;
  $('res').hidden = true;
  $<HTMLInputElement>('q').value = '';
  document.title = 'Subdominios: todos los subdominios conocidos de un dominio';
}

function showError(title: string, text: string) {
  const e = $('err');
  e.innerHTML = `<p>${esc(title)}</p><p>${esc(text)}</p>`;
  e.hidden = false;
  $('body').hidden = true;
  discovering = false;
  render();
}

// ---------------------------------------------------------------- discovery

async function search(input: string, fresh = false) {
  run?.abort();
  const ctrl = new AbortController();
  run = ctrl;
  domain = input.trim().toLowerCase();
  names = [];
  checks.clear();
  queued.clear();
  sources = new Map();
  checkBudget = FIRST_CHECKS;
  freshChecks = fresh;
  discovering = true;
  checkedAt = '';
  cached = false;
  partial = false;
  filter = 'all';
  query = '';
  rowsShown = ROWS_STEP;
  checkDone = 0;
  checkTotal = 0;
  shownBefore = new Set();
  $<HTMLInputElement>('fq').value = '';
  $<HTMLInputElement>('q').value = domain;
  $('home').hidden = true;
  $('hint').hidden = true;
  $('res').hidden = false;
  $('err').hidden = true;
  $('body').hidden = false;
  document.title = `${domain} · subdominios`;
  draw();

  const saved = fresh ? null : cache.read<DoneEvent>(`search:${domain}`);
  if (saved) {
    onEvent({ ...saved, cached: true });
    return;
  }

  let res: Response;
  try {
    res = await api.discover(domain, fresh, ctrl.signal);
  } catch {
    if (!ctrl.signal.aborted) showError('No se pudo conectar.', 'Comprueba tu conexión y vuelve a probar.');
    return;
  }
  if (!res.ok || !res.body) {
    showError('Algo ha fallado en el servidor.', 'Vuelve a probar en un momento.');
    return;
  }

  let finished = false;
  try {
    await api.readEvents(res.body, (e) => {
      if (onEvent(e)) finished = true;
    });
  } catch {
    if (ctrl.signal.aborted) return;
  }
  if (run !== ctrl) return;
  if (!finished)
    showError('La conexión se cortó a medias.', 'Vuelve a probar: lo que ya se encontró queda guardado unos minutos.');
}

/** Returns true when the event closes the search (done or error). */
function onEvent(e: DiscoverEvent): boolean {
  switch (e.type) {
    case 'source':
      sources.set(e.id, e);
      break;
    case 'names':
      names = e.names;
      queueChecks();
      break;
    case 'done':
      if (!e.cached || !cache.read(`search:${e.domain}`)) {
        const keep = e.partial ? KEEP_SEARCH_PARTIAL : KEEP_SEARCH;
        cache.write(`search:${e.domain}`, e, Date.parse(e.checkedAt) + keep);
      }
      discovering = false;
      domain = e.domain;
      names = e.names;
      sources = new Map(e.sources.map((s) => [s.id, s]));
      checkedAt = e.checkedAt;
      cached = e.cached;
      partial = e.partial;
      $<HTMLInputElement>('q').value = domain;
      document.title = `${domain} · subdominios`;
      history.replaceState(null, '', `/?d=${encodeURIComponent(domain)}`);
      queueChecks();
      render();
      return true;
    case 'error':
      showError(
        e.code === 'invalid'
          ? 'Ese dominio no vale.'
          : e.code === 'rate'
            ? 'Demasiadas búsquedas.'
            : e.code === 'excluded'
              ? 'Dominio excluido.'
              : 'Algo ha fallado.',
        e.message,
      );
      return true;
  }
  render();
  return false;
}

// ---------------------------------------------------------------- checks

function queueChecks() {
  const ctrl = run;
  const todo: string[] = [];
  for (const n of names.slice(0, checkBudget)) {
    const saved = freshChecks ? null : cache.read<Check>(`check:${n.name}`);
    if (saved) checks.set(n.name, saved);
    else if (!checks.has(n.name) && !queued.has(n.name)) {
      queued.add(n.name);
      todo.push(n.name);
    }
  }
  if (!todo.length) return;
  checkTotal += todo.length;
  const batches: string[][] = [];
  for (let i = 0; i < todo.length; i += MAX_CHECK_BATCH) batches.push(todo.slice(i, i + MAX_CHECK_BATCH));
  const worker = async () => {
    while (batches.length && run === ctrl) await checkBatch(batches.shift()!, ctrl!);
  };
  for (let i = 0; i < Math.min(PARALLEL_BATCHES, batches.length); i++) void worker();
}

async function checkBatch(batch: string[], ctrl: AbortController) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = pausedUntil - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (run !== ctrl) return;
    try {
      const answer = await api.check(domain, batch, ctrl.signal);
      if (answer.kind === 'rate') {
        // The Worker allows 60 checks a minute per IP: wait and try the same batch again.
        pausedUntil = Date.now() + RATE_PAUSE;
        render();
        continue;
      }
      if (answer.kind === 'failed') break;
      if (run !== ctrl) return;
      for (const r of answer.results) {
        checks.set(r.name, r);
        cache.write(`check:${r.name}`, r, Date.now() + KEEP_CHECK);
      }
      break;
    } catch {
      if (ctrl.signal.aborted) return;
    }
  }
  if (run !== ctrl) return;
  for (const n of batch) queued.delete(n); // unchecked ones can be retried with "Comprobar más"
  checkDone += batch.length;
  render();
}

// ---------------------------------------------------------------- drawing

function counts() {
  const c = { all: names.length, ok: 0, down: 0, nodns: 0 };
  for (const n of names) {
    const k = checks.get(n.name);
    if (k) c[group(k)]++;
  }
  return c;
}

function visible(): Name[] {
  return names.filter((n) => {
    if (query && !n.name.includes(query)) return false;
    if (filter === 'all') return true;
    const k = checks.get(n.name);
    return !!k && group(k) === filter;
  });
}

function rowHTML(n: Name): string {
  const isApex = n.name === domain;
  const label = isApex
    ? `<span>${esc(domain)}</span>`
    : `<span>${esc(n.name.slice(0, -domain.length - 1))}</span><wbr><span class="ap">.${esc(domain)}</span>`;
  const isNew = !shownBefore.has(n.name) ? ' new' : '';
  const date = n.last
    ? `<div class="date" role="cell" title="Último certificado">${esc(fmtDate(n.last))}</div>`
    : `<div class="date" role="cell" title="Encontrado por DNS, sin certificado propio">DNS</div>`;
  const name = `<div class="name" role="cell"><a href="https://${esc(n.name)}/" rel="noreferrer noopener" target="_blank">${label}</a></div>`;
  const k = checks.get(n.name);
  if (!k) {
    if (queued.has(n.name)) {
      return `<div class="row${isNew}" role="row">${name}<div role="cell"><span class="sk s"></span></div><div role="cell"><span class="sk"></span></div><div role="cell"><span class="sk s"></span></div>${date}</div>`;
    }
    return `<div class="row${isNew}" role="row">${name}<div role="cell"><span class="state unchecked">Sin comprobar</span></div><div class="title none" role="cell"></div><div class="host" role="cell"></div>${date}</div>`;
  }
  const code = k.code ? ` <span class="mono">${k.code}</span>` : '';
  const t = k.title || k.reason || 'Sin título';
  return `<div class="row${isNew}${k.status === 'down' ? ' down' : ''}" role="row">${name}
    <div role="cell"><span class="state ${k.status}">${STATUS_LABEL[k.status]}${code}</span></div>
    <div class="title${k.title ? '' : ' none'}" role="cell" title="${esc(t)}">${esc(t)}</div>
    <div class="host" role="cell">${esc(k.host)}</div>${date}</div>`;
}

/** Placeholder rows while the first names are on their way. */
const SKELETON_ROWS = Array.from(
  { length: 6 },
  () =>
    `<div class="row" role="row" aria-hidden="true"><div role="cell"><span class="sk"></span></div><div role="cell"><span class="sk s"></span></div><div role="cell"><span class="sk"></span></div><div role="cell"><span class="sk s"></span></div><div class="date" role="cell"><span class="sk s"></span></div></div>`,
).join('');

function drawSources() {
  const rows = [...sources.values()].map(
    (s) =>
      `<li class="${s.state}"><span>${SOURCE_LABEL[s.id]}</span><span>${esc(s.text)}</span><span>${esc(s.detail)}</span></li>`,
  );
  const checking = queued.size > 0;
  if (checking) {
    const pct = checkTotal ? Math.round((checkDone / checkTotal) * 100) : 0;
    const paused = pausedUntil > Date.now();
    rows.push(
      `<li class="${paused ? 'retry' : ''}"><span>Comprobando</span><span>${paused ? 'Límite de comprobaciones: sigo en unos segundos' : `<span class="bar"><i style="width:${pct}%"></i></span>`}</span><span>${nf(checkDone)} / ${nf(checkTotal)}</span></li>`,
    );
  }
  if (!rows.length && discovering) {
    const sk = `<li aria-hidden="true"><span class="sk"></span><span class="sk"></span><span class="sk s"></span></li>`;
    rows.push(sk, sk, sk);
  }
  $('src').innerHTML = rows.join('');
}

function draw() {
  if (!domain || $('res').hidden) return;
  const c = counts();
  const busy = discovering || queued.size > 0;
  $('dom').innerHTML =
    `${esc(domain)}<small>${discovering ? 'buscando…' : `${nf(c.all)} ${c.all === 1 ? 'subdominio' : 'subdominios'}`}</small>`;

  if (discovering) {
    $('meta').textContent = 'Leyendo los registros de certificados. Los resultados aparecen a medida que llegan.';
  } else if ($('err').hidden) {
    const parts = [`${nf(c.ok)} activos, ${nf(c.down)} caídos y ${nf(c.nodns)} sin DNS`];
    if (checkedAt) parts.push(`buscado ${ago(checkedAt)}${cached ? ' (guardado)' : ''}`);
    $('meta').innerHTML =
      esc(parts.join(' · ')) +
      (busy ? ' · comprobando…' : ` · <button class="u" type="button" id="again">Volver a comprobar</button>`);
  } else {
    $('meta').textContent = '';
  }
  drawSources();
  if (!$('err').hidden) return;

  // Strip
  const strip = $('strip');
  strip.classList.toggle('dense', names.length > 240);
  strip.innerHTML = names
    .slice(0, 2000)
    .map((n) => {
      const k = checks.get(n.name);
      const cls = k ? k.status : queued.has(n.name) ? 'wait' : 'unchecked';
      return `<i class="${cls}" title="${esc(n.name)}"></i>`;
    })
    .join('');

  // Filters
  $('filters').innerHTML = FILTERS.map(
    ([k, l]) =>
      `<button class="tab" type="button" data-f="${k}" aria-pressed="${filter === k}">${l} <b>${nf(c[k])}</b></button>`,
  ).join('');

  // List
  const vis = visible();
  const th = `<div class="row th" role="row"><div role="columnheader">Nombre</div><div role="columnheader">Estado</div><div role="columnheader">Título</div><div role="columnheader">Alojado en</div><div class="date" role="columnheader">Últ. certificado</div></div>`;
  let body: string;
  if (vis.length) body = vis.slice(0, rowsShown).map(rowHTML).join('');
  else if (discovering && !names.length) body = SKELETON_ROWS;
  else if (!names.length) body = `<div class="empty">No hay ningún subdominio conocido para ${esc(domain)}.</div>`;
  else if (query) body = `<div class="empty">Ningún nombre contiene «${esc(query)}».</div>`;
  else if (filter === 'down')
    body = `<div class="empty">Ningún subdominio caído${busy ? ' de momento' : ''}. Todos los que resuelven responden.</div>`;
  else body = `<div class="empty">Ninguno en este estado${busy ? ' de momento' : ''}.</div>`;
  $('list').innerHTML = th + body;
  for (const n of vis.slice(0, rowsShown)) shownBefore.add(n.name);

  // More
  const more: string[] = [];
  if (vis.length > rowsShown)
    more.push(
      `<button class="u" type="button" id="more-rows">Mostrar ${nf(Math.min(ROWS_STEP, vis.length - rowsShown))} más (de ${nf(vis.length)})</button>`,
    );
  const unchecked = names.filter((n) => !checks.has(n.name) && !queued.has(n.name)).length;
  if (!discovering && unchecked)
    more.push(
      `<span>${nf(unchecked)} sin comprobar</span><button class="u" type="button" id="more-checks">Comprobar ${nf(Math.min(MORE_CHECKS, unchecked))} más</button>`,
    );
  $('more').innerHTML = more.join('');

  // Notes
  const notes: string[] = [];
  const crtFailed = ['crt', 'crtdb'].every((id) => sources.get(id as SourceId)?.state === 'error');
  if (!discovering && crtFailed)
    notes.push(
      'crt.sh no respondió, así que la lista sale de las otras fuentes y puede faltar mucho. Vuelve a probar en unos minutos.',
    );
  else if (!discovering && partial) notes.push('Lista parcial: alguna fuente falló o respondió a medias.');
  if (!discovering && names.length > checkBudget)
    notes.push(`Se comprueban solos los primeros ${nf(FIRST_CHECKS)} nombres, los de certificado más reciente.`);
  $('note').textContent = notes.join(' ');
}

// ---------------------------------------------------------------- export

function exportRows(): ExportRow[] {
  return visible().map((n) => {
    const k = checks.get(n.name);
    return {
      nombre: n.name,
      estado: k ? STATUS_LABEL[k.status] : 'Sin comprobar',
      http: k?.code ?? '',
      titulo: k ? k.title || k.reason || '' : '',
      alojado_en: k?.host ?? '',
      ultimo_certificado: n.last ?? '',
      fuentes: n.src.join(' '),
    };
  });
}

function download(text: string, file: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: file });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function doExport(kind: string) {
  const rows = exportRows();
  if (!rows.length) return toast('No hay filas que exportar');
  if (kind === 'csv') {
    download('﻿' + toCSV(rows), exportFileName(domain, 'csv'), 'text/csv;charset=utf-8');
    toast(`CSV con ${nf(rows.length)} filas`);
  } else if (kind === 'json') {
    download(
      toJSON(domain, checkedAt || new Date().toISOString(), rows),
      exportFileName(domain, 'json'),
      'application/json',
    );
    toast(`JSON con ${nf(rows.length)} filas`);
  } else {
    try {
      await navigator.clipboard.writeText(rows.map((r) => r.nombre).join('\n'));
      toast(`${nf(rows.length)} nombres copiados`);
    } catch {
      toast('No se pudo copiar');
    }
  }
}

// ---------------------------------------------------------------- events

function fromUrl() {
  const d = new URLSearchParams(location.search).get('d');
  if (d) void search(d);
  else showHome();
}

/** Changes the view in place. Where the browser can, old and new views blend instead of jumping. */
function swap(update: () => void) {
  if (!('startViewTransition' in document) || matchMedia('(prefers-reduced-motion: reduce)').matches) return update();
  document.startViewTransition(update);
}

/** Goes to another search (or home) without reloading the page. */
function navigate(url: string) {
  history.pushState(null, '', url);
  swap(() => {
    fromUrl();
    scrollToHash();
  });
}

/** Scrolls to the section in the address (#como), or to the top. */
function scrollToHash() {
  const target = location.hash && document.getElementById(location.hash.slice(1));
  if (target) target.scrollIntoView();
  else scrollTo({ top: 0 });
}

/** Plain clicks on links to this page ("/" or "/?d=…") stay on the page. */
const isSearchLink = (a: HTMLAnchorElement, e: MouseEvent) =>
  a.origin === location.origin &&
  a.pathname === '/' &&
  !a.target &&
  e.button === 0 &&
  !e.metaKey &&
  !e.ctrlKey &&
  !e.shiftKey &&
  !e.altKey;

$('f').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $<HTMLInputElement>('q').value.trim();
  if (!v) return;
  history.pushState(null, '', `/?d=${encodeURIComponent(v)}`);
  swap(() => void search(v));
});

$('fq').addEventListener('input', (e) => {
  query = (e.target as HTMLInputElement).value.trim().toLowerCase();
  rowsShown = ROWS_STEP;
  render();
});

document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const a = t.closest<HTMLAnchorElement>('a[href]');
  if (a && isSearchLink(a, e)) {
    e.preventDefault();
    if (a.href !== location.href) navigate(a.href);
    else scrollToHash();
    return;
  }
  const b = t.closest<HTMLButtonElement>('button');
  if (!b) return;
  if (b.dataset.f) {
    filter = b.dataset.f as Filter;
    rowsShown = ROWS_STEP;
    render();
  } else if (b.dataset.x) void doExport(b.dataset.x);
  else if (b.id === 'again') void search(domain, true);
  else if (b.id === 'more-rows') {
    rowsShown += ROWS_STEP;
    render();
  } else if (b.id === 'more-checks') {
    checkBudget =
      Math.max(
        checkBudget,
        names.findIndex((n) => !checks.has(n.name) && !queued.has(n.name)),
      ) + MORE_CHECKS;
    queueChecks();
    render();
  }
});

addEventListener('popstate', () => swap(fromUrl));
// Keep "buscado hace N min" honest while the page stays open.
setInterval(() => !discovering && render(), 60_000);

cache.prune();
initTheme();
fromUrl();
