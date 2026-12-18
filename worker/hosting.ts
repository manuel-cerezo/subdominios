// Guesses who hosts a subdomain from its CNAME chain and its response headers.
// Specific signals first (CNAME targets, vendor headers), generic CDNs last.

type Hdrs = { get(name: string): string | null };

const BY_CNAME: [RegExp, string][] = [
  [/(^|\.)vercel-dns\.com$|\.vercel\.app$/, 'Vercel'],
  [/\.github\.io$/, 'GitHub Pages'],
  [/\.netlify\.(app|com)$/, 'Netlify'],
  [/\.pages\.dev$/, 'Cloudflare Pages'],
  [/\.workers\.dev$/, 'Cloudflare Workers'],
  [/\.cloudfront\.net$/, 'AWS CloudFront'],
  [/\.elb\.amazonaws\.com$|\.awsglobalaccelerator\.com$/, 'AWS'],
  [/\.s3[.-][a-z0-9.-]*amazonaws\.com$|\.amplifyapp\.com$/, 'AWS'],
  [/^ghs\.googlehosted\.com$|\.appspot\.com$|\.run\.app$/, 'Google'],
  [/\.web\.app$|\.firebaseapp\.com$/, 'Firebase'],
  [/\.azurewebsites\.net$|\.azureedge\.net$|\.trafficmanager\.net$|\.azurefd\.net$|\.cloudapp\.azure\.com$/, 'Azure'],
  [/\.herokuapp\.com$|\.herokudns\.com$/, 'Heroku'],
  [/\.fly\.dev$/, 'Fly.io'],
  [/\.onrender\.com$/, 'Render'],
  [/\.up\.railway\.app$|\.railway\.app$/, 'Railway'],
  [/\.myshopify\.com$|^shops\.myshopify\.com$/, 'Shopify'],
  [/\.squarespace\.com$/, 'Squarespace'],
  [/\.wixdns\.net$/, 'Wix'],
  [/\.webflow\.(io|com)$/, 'Webflow'],
  [/\.ghost\.io$/, 'Ghost'],
  [/\.wordpress\.com$|\.wpengine\.com$|\.wpenginepowered\.com$/, 'WordPress'],
  [/\.hubspot(usercontent)?[a-z0-9-]*\.(com|net)$|\.hs-sites\.com$/, 'HubSpot'],
  [/\.zendesk\.com$/, 'Zendesk'],
  [/\.statuspage\.io$/, 'Atlassian Statuspage'],
  [/\.betteruptime\.com$|\.betterstack\.com$/, 'Better Stack'],
  [/\.readthedocs\.io$/, 'Read the Docs'],
  [/\.gitbook\.io$/, 'GitBook'],
  [/\.fastly\.net$|\.fastlylb\.net$/, 'Fastly'],
  [/\.akamai(edge)?\.net$|\.edgekey\.net$|\.edgesuite\.net$/, 'Akamai'],
  [/\.cdn\.cloudflare\.net$/, 'Cloudflare'],
];

const BY_HEADER: [(h: Hdrs) => boolean, string][] = [
  [(h) => !!h.get('x-vercel-id') || /vercel/i.test(h.get('server') ?? ''), 'Vercel'],
  [(h) => !!h.get('x-github-request-id') || /^github\.com$/i.test(h.get('server') ?? ''), 'GitHub Pages'],
  [(h) => !!h.get('x-nf-request-id') || /netlify/i.test(h.get('server') ?? ''), 'Netlify'],
  [(h) => !!h.get('fly-request-id') || /^fly\//i.test(h.get('server') ?? ''), 'Fly.io'],
  [(h) => !!h.get('x-render-origin-server') || /render/i.test(h.get('server') ?? ''), 'Render'],
  [(h) => !!h.get('x-shopid') || !!h.get('x-shopify-stage'), 'Shopify'],
  [(h) => !!h.get('x-wix-request-id'), 'Wix'],
  [(h) => /vegur/i.test(h.get('via') ?? '') || /heroku/i.test(h.get('server') ?? ''), 'Heroku'],
  [(h) => !!h.get('x-amz-cf-id'), 'AWS CloudFront'],
  [(h) => /amazons3|awselb/i.test(h.get('server') ?? '') || !!h.get('x-amz-request-id'), 'AWS'],
  [(h) => !!h.get('x-azure-ref') || /microsoft-iis|azure/i.test(h.get('server') ?? ''), 'Azure'],
  [(h) => /^(gws|google frontend|gfe|esf)/i.test(h.get('server') ?? '') || !!h.get('x-cloud-trace-context'), 'Google'],
  [(h) => /cloudflare/i.test(h.get('server') ?? '') || !!h.get('cf-ray'), 'Cloudflare'],
  [(h) => !!h.get('x-served-by')?.includes('cache-') || !!h.get('x-fastly-request-id'), 'Fastly'],
  [(h) => /akamai/i.test(h.get('server') ?? '') || !!h.get('x-akamai-transformed'), 'Akamai'],
];

export function detectHost(cnameChain: string[], headers?: Hdrs): string {
  for (const c of cnameChain) {
    for (const [re, name] of BY_CNAME) if (re.test(c)) return name;
  }
  if (headers) {
    for (const [test, name] of BY_HEADER) if (test(headers)) return name;
  }
  return '';
}
