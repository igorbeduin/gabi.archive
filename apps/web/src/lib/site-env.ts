/**
 * Ambiente do site pelo host da requisição (#515, decisões D8 e D9 do épico #511). Beta e produção
 * são a mesma versão do Worker (a promoção não refaz o build), então só o host diferencia: nunca
 * variável de build nem `vars` do `wrangler.jsonc`.
 *
 * - `beta`: qualquer `*-gabi-archive.beduinigor.workers.dev` (o alias `beta-…` e as URLs de versão
 *   `<prefixo>-…`).
 * - `production`: o host de produção, o domínio próprio futuro (#97) e qualquer outro host
 *   (`localhost`, E2E, preview local).
 */
import { SITE_PRODUCTION_HOST } from '../../../../packages/catalog/src/cloudflare-account.ts';

export type SiteEnv = 'beta' | 'production';

/** Host de produção do Worker do site (valor em `packages/catalog/src/cloudflare-account.ts`, #680). */
export { SITE_PRODUCTION_HOST };

/** Ambiente pelo host (sem porta). Maiúsculas e ponto final não mudam o resultado. */
export function siteEnvOf(hostname: string): SiteEnv {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  return host.endsWith(`-${SITE_PRODUCTION_HOST}`) && host.length > SITE_PRODUCTION_HOST.length + 1
    ? 'beta'
    : 'production';
}
