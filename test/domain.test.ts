import { describe, expect, it } from 'vitest';
import { domainChain, normalizeDomain } from '../worker/domain';

const ok = (input: string) => {
  const r = normalizeDomain(input);
  return r.ok ? r.domain : `ERROR: ${r.error}`;
};

describe('normalizeDomain', () => {
  it('cleans what people paste', () => {
    expect(ok('Ejemplo.COM')).toBe('ejemplo.com');
    expect(ok('  https://www.ejemplo.com/ruta?x=1#a ')).toBe('ejemplo.com');
    expect(ok('*.ejemplo.com')).toBe('ejemplo.com');
    expect(ok('ejemplo.com.')).toBe('ejemplo.com');
    expect(ok('ejemplo.com:8443')).toBe('ejemplo.com');
    expect(ok('user@ejemplo.com')).toBe('ejemplo.com');
  });
  it('keeps subdomains other than www', () => {
    expect(ok('blog.ejemplo.co.uk')).toBe('blog.ejemplo.co.uk');
    expect(ok('www.ejemplo.co.uk')).toBe('ejemplo.co.uk');
    expect(ok('usuario.github.io')).toBe('usuario.github.io');
  });
  it('converts IDN to punycode', () => {
    expect(ok('españa.es')).toBe('xn--espaa-rta.es');
  });
  it('rejects IPs, public suffixes and made-up TLDs', () => {
    for (const bad of [
      '',
      '1.2.3.4',
      'co.uk',
      'github.io',
      'com',
      'localhost',
      'ejemplo.test',
      'ejemplo.internal',
      'eje mplo.com',
      '[::1]',
    ]) {
      expect(normalizeDomain(bad).ok, bad).toBe(false);
    }
  });
});

describe('domainChain', () => {
  it('lists the domain and its parents down to the registrable domain', () => {
    expect(domainChain('a.b.ejemplo.co.uk')).toEqual(['a.b.ejemplo.co.uk', 'b.ejemplo.co.uk', 'ejemplo.co.uk']);
    expect(domainChain('ejemplo.com')).toEqual(['ejemplo.com']);
  });
});
