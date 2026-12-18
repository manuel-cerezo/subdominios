import { describe, expect, it } from 'vitest';
import { exportFileName, toCSV, toJSON, type ExportRow } from '../shared/export';

const row: ExportRow = {
  nombre: 'a.ejemplo.com',
  estado: 'Activo',
  http: 200,
  titulo: 'Hola, "mundo"',
  alojado_en: 'Vercel',
  ultimo_certificado: '2026-12-01',
  fuentes: 'crt cs',
};

describe('export', () => {
  it('writes CSV with quoting', () => {
    expect(toCSV([row])).toBe(
      'nombre,estado,http,titulo,alojado_en,ultimo_certificado,fuentes\r\na.ejemplo.com,Activo,200,"Hola, ""mundo""",Vercel,2026-12-01,crt cs\r\n',
    );
  });
  it('neutralises spreadsheet formulas in titles', () => {
    expect(toCSV([{ ...row, titulo: '=HYPERLINK("x")' }])).toContain(`"'=HYPERLINK(""x"")"`);
  });
  it('writes JSON and file names', () => {
    expect(JSON.parse(toJSON('ejemplo.com', '2026-12-18T10:00:00Z', [row])).subdominios[0].nombre).toBe(
      'a.ejemplo.com',
    );
    expect(exportFileName('ejemplo.com', 'csv', new Date(2026, 11, 8))).toBe('subdominios-ejemplo.com-2026-12-08.csv');
  });
});
