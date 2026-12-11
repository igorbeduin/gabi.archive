/**
 * Ambiente do site pelo host da requisição (#515, decisões D8 e D9 do épico #511). Beta e produção
 * são a mesma versão do Worker (a promoção não refaz o build), então só o host diferencia: nunca
 * variável de build nem `vars` do `wrangler.jsonc`.
 *
 * - `beta`: qualquer `<prefixo>-` + o host do Worker no `workers.dev` (o alias `beta-…` e as URLs de
 *   versão), valor em `packages/catalog/src/cloudflare-account.ts`.
 * - `production`: o domínio próprio, o host do Worker no `workers.dev` e qualquer outro host
 *   (`localhost`, E2E, preview local).
 */
import {
  SITE_PRODUCTION_HOST,
  SITE_WORKERS_DEV_HOST,
} from '../../../../packages/catalog/src/cloudflare-account.ts';

export type SiteEnv = 'beta' | 'production';

/**
 * Host de produção do site (o domínio próprio) e o host do Worker no `workers.dev`, base do beta e
 * das URLs de versão (valores em `packages/catalog/src/cloudflare-account.ts`, #680, ADR 020).
 */
export { SITE_PRODUCTION_HOST, SITE_WORKERS_DEV_HOST };

/** Ambiente pelo host (sem porta). Maiúsculas e ponto final não mudam o resultado. */
export function siteEnvOf(hostname: string): SiteEnv {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  return host.endsWith(`-${SITE_WORKERS_DEV_HOST}`) &&
    host.length > SITE_WORKERS_DEV_HOST.length + 1
    ? 'beta'
    : 'production';
}
