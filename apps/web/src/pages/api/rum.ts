import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { handleRum, rumConfig } from '../../lib/rum';

/** Beacon do RUM do site (#161, ADR 015). A validação e os limites estão em `lib/rum.ts`. */
export const ALL: APIRoute = ({ request }) =>
  handleRum(request, {
    config: rumConfig(env),
    dataset: env.GABI_RUM,
    limiter: env.RUM_LIMITER,
  });
