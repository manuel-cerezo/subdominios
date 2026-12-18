import { describe, expect, it } from 'vitest';
import { cleanName, NameSet } from '../shared/names';
import { parseCertspotter } from '../worker/sources/certspotter';
import { parseCrt } from '../worker/sources/crt';
import { addRows } from '../worker/sources/crtdb';
import crt from './fixtures/crt-manuelcerezo.json';

describe('cleanName', () => {
  it('keeps only the domain and its subdomains', () => {
    expect(cleanName('API.Ejemplo.com.', 'ejemplo.com')).toBe('api.ejemplo.com');
    expect(cleanName('ejemplo.com', 'ejemplo.com')).toBe('ejemplo.com');
    expect(cleanName('*.ejemplo.com', 'ejemplo.com')).toBeNull();
    expect(cleanName('admin@ejemplo.com', 'ejemplo.com')).toBeNull();
    expect(cleanName('otroejemplo.com', 'ejemplo.com')).toBeNull();
    expect(cleanName('ejemplo.com.evil.net', 'ejemplo.com')).toBeNull();
    expect(cleanName('a b.ejemplo.com', 'ejemplo.com')).toBeNull();
  });
});

describe('parseCrt', () => {
  it('reads a real crt.sh answer, dropping wildcards and duplicates', () => {
    const set = new NameSet();
    const records = parseCrt(JSON.stringify(crt), 'manuelcerezo.com', set);
    expect(records).toBe(crt.length);
    const names = set.list('manuelcerezo.com').map((n) => n.name);
    expect(names[0]).toBe('manuelcerezo.com');
    expect(names).toContain('blog.manuelcerezo.com');
    expect(names).toContain('lifeos.manuelcerezo.com');
    expect(names.some((n) => n.includes('*'))).toBe(false);
    expect(new Set(names).size).toBe(names.length);
  });

  it('still reads the complete records of a cut-off answer', () => {
    const text = JSON.stringify(crt);
    const set = new NameSet();
    const records = parseCrt(text.slice(0, Math.floor(text.length * 0.6)), 'manuelcerezo.com', set);
    expect(records).toBeGreaterThan(0);
    expect(records).toBeLessThan(crt.length);
  });

  it('keeps the newest certificate date per name', () => {
    const set = new NameSet();
    parseCrt(
      JSON.stringify([
        { name_value: 'a.ejemplo.com', not_before: '2024-01-02T00:00:00' },
        { name_value: 'a.ejemplo.com\nb.ejemplo.com', not_before: '2025-06-01T00:00:00' },
        { name_value: 'a.ejemplo.com', not_before: '2023-01-01T00:00:00' },
      ]),
      'ejemplo.com',
      set,
    );
    expect(set.list('ejemplo.com')).toEqual([
      { name: 'a.ejemplo.com', last: '2025-06-01', src: ['crt'] },
      { name: 'b.ejemplo.com', last: '2025-06-01', src: ['crt'] },
    ]);
  });
});

describe('parseCertspotter and merging', () => {
  it('merges sources and orders by newest certificate, domain first', () => {
    const set = new NameSet();
    parseCrt(
      JSON.stringify([{ name_value: 'old.ejemplo.com', not_before: '2022-01-01T00:00:00' }]),
      'ejemplo.com',
      set,
    );
    parseCertspotter(
      [
        { dns_names: ['ejemplo.com', 'new.ejemplo.com', '*.ejemplo.com'], not_before: '2026-12-01T00:00:00Z' },
        { dns_names: ['old.ejemplo.com'], not_before: '2026-11-01T00:00:00Z' },
      ],
      'ejemplo.com',
      set,
    );
    set.add('mail.ejemplo.com', null, 'dns');
    expect(set.list('ejemplo.com')).toEqual([
      { name: 'ejemplo.com', last: '2026-12-01', src: ['cs'] },
      { name: 'new.ejemplo.com', last: '2026-12-01', src: ['cs'] },
      { name: 'old.ejemplo.com', last: '2026-11-01', src: ['crt', 'cs'] },
      { name: 'mail.ejemplo.com', last: null, src: ['dns'] },
    ]);
  });
});

describe('crt.sh database rows', () => {
  it('keeps real names with their dates and drops wildcards', () => {
    const set = new NameSet();
    const n = addRows(
      [
        { name: 'x.com', last: '2026-12-01' },
        { name: '*.x.com', last: '2026-12-01' },
        { name: 'api.x.com', last: '2026-11-20' },
        { name: 'notx.com', last: '2026-11-20' },
      ],
      'x.com',
      set,
    );
    expect(n).toBe(2);
    expect(set.list('x.com')).toEqual([
      { name: 'x.com', last: '2026-12-01', src: ['crt'] },
      { name: 'api.x.com', last: '2026-11-20', src: ['crt'] },
    ]);
  });
});
