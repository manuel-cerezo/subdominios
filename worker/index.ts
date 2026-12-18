// The Worker: /api/* goes to the two routes, everything else is the static page.
import { json, type Env } from './env';
import { checkRoute } from './routes/check';
import { discoverRoute } from './routes/discover';

export type { Env } from './env';

export default {
  async fetch(req, env, ctx): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/api/discover' && req.method === 'GET') return discoverRoute(req, env, url, ctx);
    if (url.pathname === '/api/check' && req.method === 'POST') return checkRoute(req, env, ctx);
    if (url.pathname.startsWith('/api/')) return json({ error: 'No existe' }, 404);
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
