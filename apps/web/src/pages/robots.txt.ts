import type { APIRoute } from 'astro';
import { buildRobotsTxt, requireSite } from '../lib/sitemap';

/** `robots.txt` próprio do site (#547), com o `Sitemap:` no host de `Astro.site`. */
export const GET: APIRoute = ({ site }) =>
  new Response(buildRobotsTxt(requireSite(site)), {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
