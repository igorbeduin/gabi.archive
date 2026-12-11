# Valores da conta — onde cada um mora

Account ID, hosts do `workers.dev` e do `pages.dev`, team e AUD do Access e o host `r2.dev` do bucket ficam escritos **uma vez só** em [`packages/catalog/src/cloudflare-account.ts`](../../packages/catalog/src/cloudflare-account.ts) (#680). Os hosts derivados (beta, URLs de versão, admin beta, origens `https://…`) são montados ali a partir do subdomínio, do nome do Worker e do projeto do Pages. Trocar de conta (#687) é trocar o módulo e os arquivos da tabela abaixo; o resto do código importa do módulo.

## Quem importa o módulo

| Arquivo | Usa |
| :--- | :--- |
| `apps/web/src/lib/site-origin.ts` | origem de produção (`DEFAULT_SITE_ORIGIN`), sufixo do beta e das URLs de versão, host do admin |
| `apps/web/src/lib/site-env.ts` | host de produção do site (`siteEnvOf`) |
| `apps/admin/src/lib/admin-env.ts` | host de produção do admin (aviso do admin beta) |
| `apps/admin/astro.config.mjs` | `site` do admin |
| `packages/catalog/src/resolve-url.ts` | `DEFAULT_R2_MEDIA_BASE` |
| `packages/catalog/scripts/lib/r2.ts` | Account ID padrão dos CLIs sem `CLOUDFLARE_ACCOUNT_ID` |
| `scripts/agent/security.ts` | hosts do projeto no `ALLOWED_HOSTS` |
| `scripts/ci/promote.mjs` | `SITE_ORIGIN` (produção) e `WORKER` |
| `apps/web/scripts/production-dist.mjs` | `PRODUCTION_WORKER` (trava do `dist`) |
| `scripts/ci/upload-summary.mjs` | `BETA_URL` |

## Onde o valor fica escrito (não dá para importar)

O `packages/catalog/tests/cloudflare-account.test.ts` compara cada um com o módulo e falha se divergir ou sumir:

| Arquivo | Chave | Valor do módulo |
| :--- | :--- | :--- |
| `apps/admin/wrangler.toml` | `name` | `ADMIN_PAGES_PROJECT` |
| `apps/admin/wrangler.toml` | `CF_ACCESS_TEAM_DOMAIN` | `ACCESS_TEAM_DOMAIN` |
| `apps/admin/wrangler.toml` | `CF_ACCESS_AUD` | `ACCESS_ADMIN_AUD` |
| `apps/admin/wrangler.toml` | `PUBLIC_MEDIA_BASE_URL` | `R2_PUBLIC_ORIGIN` |
| `apps/admin/wrangler.toml` | `PUBLIC_SITE_ORIGIN` | `SITE_PRODUCTION_ORIGIN` |
| `apps/web/wrangler.jsonc` | `env.production.name` | `SITE_WORKER_NAME` |
| `.github/workflows/deploy-admin.yml` | `PUBLIC_SITE_ORIGIN` | `SITE_BETA_ORIGIN` |
| `.env.example` | `CLOUDFLARE_ACCOUNT_ID`, `PUBLIC_MEDIA_BASE_URL`, `PUBLIC_MEDIA_MANIFEST_BASE`, `PUBLIC_SITE_ORIGIN`, `PUBLIC_CANONICAL_ORIGIN` | os mesmos |
| `apps/admin/.env.example` | `PUBLIC_MEDIA_BASE_URL`, `PUBLIC_MEDIA_MANIFEST_BASE`, `PUBLIC_SITE_ORIGIN` | os mesmos |

Mudar o módulo dá `accountConfig` no `agent:risk` (está no `DEPLOY_FILES` de `scripts/agent/security.ts`): o merge é do dono.

O mesmo teste reprova código que executa (fora de testes) com um desses valores escrito fora de comentário.

## O redirecionamento fica na conta antiga (#682)

O [`apps/redirect/wrangler.jsonc`](../../apps/redirect/wrangler.jsonc) escreve o `account_id` da conta antiga e o nome `gabi-archive` **de propósito, sem comparar com o módulo**: o Worker de 301 substitui o site no `workers.dev` antigo e fica nessa conta depois da troca (#687), enquanto o módulo passa para a conta nova. O `apps/redirect/tests/redirect.test.ts` fixa os dois valores. Na troca de conta, o `git grep` abaixo lista esse arquivo; não o mude ([`redirecionamento-301.md`](./redirecionamento-301.md)).

## Fora da guarda

Texto que só descreve, sem efeito no comportamento: comentários do código, os testes (que fixam o valor esperado de propósito), a documentação (`AGENTS.md`, `CONTEXT.md`, `PROJECT_HUB.md`, `docs/`, os ADRs) e a descrição do painel do Grafana (`observability/grafana/gabi.json`). Na troca de conta, acham-se com:

```bash
git grep -lE "beduinigor\.workers\.dev|gabi-archive-admin\.pages\.dev|gabi-archive\.cloudflareaccess|370d5c101aea|pub-6921d3c0"
```

Fora do repositório (dashboard, segredos do GitHub Actions como `CLOUDFLARE_ACCOUNT_ID`, policies do Access) a troca é do dono.
