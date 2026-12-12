/**
 * Valores da conta Cloudflare, dos hosts e do login (#680): cada um escrito uma vez só, aqui.
 *
 * Quem importa: o site (`site-origin.ts`, `site-env.ts`), o admin (`admin-env.ts`,
 * `astro.config.mjs`), o catálogo (`resolve-url.ts`, `scripts/lib/r2.ts`) e os scripts do agente e
 * do CI (`scripts/agent/security.ts`, `scripts/ci/promote.mjs`, `scripts/ci/upload-summary.mjs`), a
 * trava do envio (`apps/web/scripts/assert-deploy-sha.mjs`, #834) e o Worker de 301 da conta antiga
 * (`apps/redirect/src/redirect.ts`).
 * Onde não dá para importar (`wrangler.*`, workflows, `.env.example`), o
 * `tests/cloudflare-account.test.ts` compara o valor com este módulo. A lista de onde cada valor
 * mora está em `docs/deploy/valores-da-conta.md`.
 *
 * Só constantes, sem import nem sintaxe que o Node não apaga: o `site-origin.ts` e os scripts
 * rodam este arquivo direto no Node (`--experimental-strip-types`), e o Worker de 301 o leva no
 * bundle, onde um import puxaria código a mais para a conta antiga.
 */

/**
 * Account ID da conta Cloudflare da Gabi, titular desde a migração (#676, #679, ADR 020). Padrão dos
 * CLIs do catálogo sem `CLOUDFLARE_ACCOUNT_ID`.
 */
export const CLOUDFLARE_ACCOUNT_ID = 'a33275b2ad5d7e84c10312721f51919d';

/** Subdomínio `workers.dev` da conta. */
export const WORKERS_SUBDOMAIN = 's2gabbriela.workers.dev';

/** Domínio próprio, registrado pela Gabi na conta dela (#678). */
export const SITE_DOMAIN = 's2gabbriela.com';

/** Nome do Worker do site (`env.production.name` do `apps/web/wrangler.jsonc`). */
export const SITE_WORKER_NAME = 'gabi-archive';

/**
 * Host do Worker do site no `workers.dev`. Serve a produção também (o `workers_dev` fica ligado
 * porque o beta e as URLs de versão dependem dele), mas o host anunciado é o domínio próprio.
 */
export const SITE_WORKERS_DEV_HOST = `${SITE_WORKER_NAME}.${WORKERS_SUBDOMAIN}`;

/** Host de produção do site: o domínio próprio, na raiz (`www` redireciona para ele na zona). */
export const SITE_PRODUCTION_HOST = SITE_DOMAIN;
export const SITE_PRODUCTION_ORIGIN = `https://${SITE_PRODUCTION_HOST}`;

/**
 * Sufixo do beta (`beta-…`) e das URLs de versão (`<id>-…`) do Worker, atrás do Access
 * (invariante 2, ADR 018). Sempre no `workers.dev`: o domínio próprio não tem URL de versão.
 */
export const SITE_PREVIEW_HOST_SUFFIX = `-${SITE_WORKERS_DEV_HOST}`;
export const SITE_BETA_HOST = `beta${SITE_PREVIEW_HOST_SUFFIX}`;
export const SITE_BETA_ORIGIN = `https://${SITE_BETA_HOST}`;

/** Projeto do Pages do admin (`name` do `apps/admin/wrangler.toml`). */
export const ADMIN_PAGES_PROJECT = 's2gabbriela-admin';

/**
 * Host do projeto no `pages.dev`. Serve a produção do admin e, como subdomínios, o beta (`beta.…`)
 * e os previews (`<id>.…`); tudo atrás do Access (invariante 1).
 */
export const ADMIN_PAGES_HOST = `${ADMIN_PAGES_PROJECT}.pages.dev`;
export const ADMIN_BETA_HOST = `beta.${ADMIN_PAGES_HOST}`;

/** Host de produção do admin: o subdomínio `admin.` do domínio próprio, atrás do Access. */
export const ADMIN_PRODUCTION_HOST = `admin.${SITE_DOMAIN}`;
export const ADMIN_PRODUCTION_ORIGIN = `https://${ADMIN_PRODUCTION_HOST}`;

/** Team do Cloudflare Access (`CF_ACCESS_TEAM_DOMAIN` do admin). */
export const ACCESS_TEAM_DOMAIN = 's2gabbriela.cloudflareaccess.com';

/** AUD do app do admin no Access (`CF_ACCESS_AUD`). Não é segredo: identifica o app. */
export const ACCESS_ADMIN_AUD = '8471df6561d9be7a5473dfcf71432e172486ff5ec22b7686dc40c1489a6368bf';

/**
 * Host público do bucket de mídia (ADR 010): o domínio próprio do bucket, no lugar do `r2.dev`
 * (#97). O nome da constante ficou o mesmo para não mexer em quem a importa.
 */
export const R2_PUBLIC_HOST = `media.${SITE_DOMAIN}`;
export const R2_PUBLIC_ORIGIN = `https://${R2_PUBLIC_HOST}`;
