import { describe, expect, it } from 'vitest';
import { classify, describeRedirect, extractTitle } from '../worker/probe';
import { detectHost } from '../worker/hosting';

const h = (o: Record<string, string>) => new Headers(o);

describe('extractTitle', () => {
  it('tidies whitespace and entities', () => {
    expect(extractTitle('<html><head><title>\n  OpenData &amp; m&aacute;s &#8212; hola  </title>')).toBe(
      'OpenData & m&aacute;s — hola',
    );
    expect(extractTitle('<TITLE lang="es">Hola</TITLE>')).toBe('Hola');
    expect(extractTitle('<p>sin título</p>')).toBe('');
    expect(extractTitle(`<title>${'a'.repeat(300)}</title>`)).toHaveLength(140);
  });
});

describe('describeRedirect', () => {
  it('shows where it goes', () => {
    expect(describeRedirect('https://ejemplo.com/', 'https://www.ejemplo.com/')).toBe('→ ejemplo.com');
    expect(describeRedirect('/login', 'https://app.ejemplo.com/')).toBe('→ app.ejemplo.com/login');
    expect(describeRedirect('https://a.ejemplo.com/', 'http://a.ejemplo.com/')).toBe('→ https');
  });
});

describe('classify', () => {
  it('maps HTTP answers to states', () => {
    expect(classify(200, '')).toBe('ok');
    expect(classify(404, '')).toBe('ok');
    expect(classify(301, 'https://ejemplo.com/')).toBe('ok');
    expect(classify(401, '')).toBe('lock');
    expect(classify(403, '')).toBe('lock');
    expect(classify(302, 'https://equipo.cloudflareaccess.com/cdn-cgi/access/login/x')).toBe('lock');
    expect(classify(502, '')).toBe('down');
  });
});

describe('detectHost', () => {
  it('prefers the CNAME target', () => {
    expect(detectHost(['cname.vercel-dns.com'], h({ server: 'cloudflare' }))).toBe('Vercel');
    expect(detectHost(['usuario.github.io'])).toBe('GitHub Pages');
    expect(detectHost(['ejemplo.netlify.app'])).toBe('Netlify');
    expect(detectHost(['d111111abcdef8.cloudfront.net'])).toBe('AWS CloudFront');
    expect(detectHost(['ghs.googlehosted.com'])).toBe('Google');
    expect(detectHost(['proyecto.pages.dev'])).toBe('Cloudflare Pages');
  });
  it('falls back to headers, generic CDNs last', () => {
    expect(detectHost([], h({ 'x-vercel-id': 'cdg1::abc', server: 'Vercel' }))).toBe('Vercel');
    expect(detectHost([], h({ server: 'GitHub.com', 'x-github-request-id': '1' }))).toBe('GitHub Pages');
    expect(detectHost([], h({ server: 'cloudflare', 'cf-ray': 'x' }))).toBe('Cloudflare');
    expect(detectHost([], h({ 'x-amz-cf-id': 'x', server: 'AmazonS3' }))).toBe('AWS CloudFront');
    expect(detectHost([], h({ server: 'nginx' }))).toBe('');
  });
});
