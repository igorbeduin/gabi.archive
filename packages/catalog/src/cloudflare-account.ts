/**
 * Valores da conta Cloudflare, dos hosts e do login (#680): cada um escrito uma vez só, aqui.
 *
 * Quem importa: o site (`site-origin.ts`, `site-env.ts`), o admin (`admin-env.ts`,
 * `astro.config.mjs`), o catálogo (`resolve-url.ts`, `scripts/lib/r2.ts`) e os scripts do agente e
 * do CI (`scripts/agent/security.ts`, `scripts/ci/promote.mjs`, `scripts/ci/upload-summary.mjs`).
 * Onde não dá para importar (`wrangler.*`, workflows, `.env.example`), o
 * `tests/cloudflare-account.test.ts` compara o valor com este módulo. A lista de onde cada valor
 * mora está em `docs/deploy/valores-da-conta.md`.
 *
 * Só constantes, sem import nem sintaxe que o Node não apaga: o `site-origin.ts` e os scripts
 * rodam este arquivo direto no Node (`--experimental-strip-types`).
 */

/** Account ID da conta Cloudflare (padrão dos CLIs do catálogo sem `CLOUDFLARE_ACCOUNT_ID`). */
export const CLOUDFLARE_ACCOUNT_ID = '370d5c101aea1e534bbffe2ef0c7850c';

/** Subdomínio `workers.dev` da conta. */
export const WORKERS_SUBDOMAIN = 'beduinigor.workers.dev';

/** Nome do Worker do site (`env.production.name` do `apps/web/wrangler.jsonc`). */
export const SITE_WORKER_NAME = 'gabi-archive';

/** Host de produção do Worker do site. */
export const SITE_PRODUCTION_HOST = `${SITE_WORKER_NAME}.${WORKERS_SUBDOMAIN}`;
export const SITE_PRODUCTION_ORIGIN = `https://${SITE_PRODUCTION_HOST}`;

/**
 * Sufixo do beta (`beta-…`) e das URLs de versão (`<id>-…`) do Worker, atrás do Access
 * (invariante 2, ADR 018).
 */
export const SITE_PREVIEW_HOST_SUFFIX = `-${SITE_PRODUCTION_HOST}`;
export const SITE_BETA_HOST = `beta${SITE_PREVIEW_HOST_SUFFIX}`;
export const SITE_BETA_ORIGIN = `https://${SITE_BETA_HOST}`;

/** Projeto do Pages do admin (`name` do `apps/admin/wrangler.toml`). */
export const ADMIN_PAGES_PROJECT = 'gabi-archive-admin';

/** Host de produção do admin no Pages; o beta é o branch `beta` do mesmo projeto. */
export const ADMIN_PRODUCTION_HOST = `${ADMIN_PAGES_PROJECT}.pages.dev`;
export const ADMIN_PRODUCTION_ORIGIN = `https://${ADMIN_PRODUCTION_HOST}`;
export const ADMIN_BETA_HOST = `beta.${ADMIN_PRODUCTION_HOST}`;

/** Team do Cloudflare Access (`CF_ACCESS_TEAM_DOMAIN` do admin). */
export const ACCESS_TEAM_DOMAIN = 'gabi-archive.cloudflareaccess.com';

/** AUD do app do admin no Access (`CF_ACCESS_AUD`). Não é segredo: identifica o app. */
export const ACCESS_ADMIN_AUD = 'd10bf7c3a539e4ff54f32d535ecf2cac4c29fc3d170b44c88147f5f3d6937e27';

/** Host público (`r2.dev`) do bucket de mídia (ADR 010). */
export const R2_PUBLIC_HOST = 'pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev';
export const R2_PUBLIC_ORIGIN = `https://${R2_PUBLIC_HOST}`;
