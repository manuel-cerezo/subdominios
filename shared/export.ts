// CSV and JSON export of the rows shown on the page.

export interface ExportRow {
  nombre: string;
  estado: string;
  http: number | '';
  titulo: string;
  alojado_en: string;
  ultimo_certificado: string;
  fuentes: string;
}

const COLS: (keyof ExportRow)[] = ['nombre', 'estado', 'http', 'titulo', 'alojado_en', 'ultimo_certificado', 'fuentes'];

function cell(v: unknown): string {
  const s = String(v ?? '');
  // Quote when needed, and neutralise spreadsheet formulas (=, +, -, @ at the start).
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return /[",\n\r]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
}

export function toCSV(rows: ExportRow[]): string {
  return [COLS.join(','), ...rows.map((r) => COLS.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n';
}

export function toJSON(domain: string, checkedAt: string, rows: ExportRow[]): string {
  return JSON.stringify({ dominio: domain, comprobado: checkedAt, subdominios: rows }, null, 2) + '\n';
}

export function exportFileName(domain: string, ext: string, date = new Date()): string {
  const d = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return `subdominios-${domain}-${d}.${ext}`;
}
