/**
 * A origem anunciada do build (#653), lida do mesmo jeito pelo `astro.config.mjs` e pelos E2E: os
 * `PUBLIC_*` dos `.env*` de produção de `dir` (o `apps/web`; o `.env` da raiz não chega ao site), com
 * o `process.env` por cima. Assim o E2E espera exatamente a origem que o build embutiu, mesmo com um
 * `apps/web/.env`. Só de build e de teste: puxa o Vite, nunca entra no código do Worker.
 */
import { loadEnv } from 'vite';
import { resolveSiteOrigin } from './site-origin.ts';

export function buildSiteOrigin(dir: string): string {
  return resolveSiteOrigin(loadEnv('production', dir, 'PUBLIC_'));
}
