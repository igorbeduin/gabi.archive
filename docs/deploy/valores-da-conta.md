# Valores da conta — onde cada um mora

Account ID, subdomínio do `workers.dev`, projeto do Pages, domínio próprio (ADR 020), team e AUD do Access e o host público do bucket ficam escritos **uma vez só** em [`packages/catalog/src/cloudflare-account.ts`](../../packages/catalog/src/cloudflare-account.ts) (#680). Os hosts derivados (beta, URLs de versão, admin beta, origens `https://…`) são montados ali a partir do subdomínio, do nome do Worker, do projeto do Pages e do domínio (`SITE_DOMAIN`: site na raiz, `admin.` e `media.`). Trocar de conta (#687, feito para a conta da Gabi) é trocar o módulo e os arquivos da tabela abaixo; o resto do código importa do módulo.

## Quem importa o módulo

| Arquivo | Usa |
| :--- | :--- |
| `apps/web/src/lib/site-origin.ts` | origem de produção (`DEFAULT_SITE_ORIGIN`), sufixo do beta e das URLs de versão, hosts do admin (`ADMIN_PRODUCTION_HOST` e `ADMIN_PAGES_HOST`) |
| `apps/web/src/lib/site-env.ts` | host do Worker no `workers.dev` (`SITE_WORKERS_DEV_HOST`, para reconhecer o beta) |
| `apps/admin/src/lib/admin-env.ts` | host do projeto Pages (`ADMIN_PAGES_HOST`, para reconhecer o admin beta) |
| `apps/admin/astro.config.mjs` | `site` do admin |
| `packages/catalog/src/resolve-url.ts` | `DEFAULT_R2_MEDIA_BASE` |
| `packages/catalog/scripts/lib/r2.ts` | Account ID padrão dos CLIs sem `CLOUDFLARE_ACCOUNT_ID` |
| `scripts/agent/security.ts` | hosts do projeto no `ALLOWED_HOSTS` |
| `scripts/ci/promote.mjs` | `SITE_ORIGIN` (produção), `WORKER` e `CLOUDFLARE_ACCOUNT_ID` (a conta de todo wrangler da promoção e a recusa de outra no ambiente, #834) |
| `apps/web/scripts/assert-deploy-sha.mjs` | `CLOUDFLARE_ACCOUNT_ID` (o `upload:beta` recusa outra conta no ambiente e, fora do Actions, também a exige, #836; o `deploy:emergencia` sempre a exige, #834; um `CF_ACCOUNT_ID` de outra conta recusa os dois, #836) |
| `apps/web/scripts/production-dist.mjs` | `PRODUCTION_WORKER` (trava do `dist`) |
| `scripts/ci/upload-summary.mjs` | `BETA_URL` |
| `apps/redirect/src/redirect.ts` | `SITE_PRODUCTION_ORIGIN` (destino do 301 do endereço antigo, embutido no bundle ao publicar) |

## Onde o valor fica escrito (não dá para importar)

O `packages/catalog/tests/cloudflare-account.test.ts` compara cada um com o módulo e falha se divergir ou sumir:

| Arquivo | Chave | Valor do módulo |
| :--- | :--- | :--- |
| `apps/admin/wrangler.toml` | `name` | `ADMIN_PAGES_PROJECT` |
| `apps/admin/package.json` | `--project-name=` do `pages:deploy` e do `pages:deploy:beta` | `ADMIN_PAGES_PROJECT` |
| `package.json` | `pages project create` do `pages:project:create:admin` | `ADMIN_PAGES_PROJECT` |
| `apps/admin/wrangler.toml` | `CF_ACCESS_TEAM_DOMAIN` | `ACCESS_TEAM_DOMAIN` |
| `apps/admin/wrangler.toml` | `CF_ACCESS_AUD` | `ACCESS_ADMIN_AUD` |
| `apps/admin/wrangler.toml` | `PUBLIC_MEDIA_BASE_URL` | `R2_PUBLIC_ORIGIN` |
| `apps/admin/wrangler.toml` | `PUBLIC_SITE_ORIGIN` | `SITE_PRODUCTION_ORIGIN` |
| `apps/web/wrangler.jsonc` | `env.production.name` | `SITE_WORKER_NAME` |
| `.github/workflows/deploy-admin.yml` | `PUBLIC_SITE_ORIGIN` | `SITE_BETA_ORIGIN` |
| `.env.example` | `CLOUDFLARE_ACCOUNT_ID`, `PUBLIC_MEDIA_BASE_URL`, `PUBLIC_MEDIA_MANIFEST_BASE`, `PUBLIC_SITE_ORIGIN`, `PUBLIC_CANONICAL_ORIGIN` | os mesmos |
| `apps/admin/.env.example` | `PUBLIC_MEDIA_BASE_URL`, `PUBLIC_MEDIA_MANIFEST_BASE`, `PUBLIC_SITE_ORIGIN` | os mesmos |

Os comandos do deploy de emergência e do `triggers deploy` em `docs/deploy/README.md` e os do envio ao beta do site e do admin no passo 2.3 do `.claude/commands/publicar-lote.md` (#836) trazem o `CLOUDFLARE_ACCOUNT_ID` escrito por extenso, para o dono copiar; o `scripts/agent/command.test.mjs` os compara com o módulo.

Mudar o módulo dá `accountConfig` no `agent:risk` (está no `DEPLOY_FILES` de `scripts/agent/security.ts`): o merge é do dono.

O mesmo teste reprova código que executa (fora de testes) com um desses valores escrito fora de comentário.

## O redirecionamento fica na conta antiga (#682)

O [`apps/redirect/wrangler.jsonc`](../../apps/redirect/wrangler.jsonc) escreve o `account_id` da conta antiga e o nome `gabi-archive` **de propósito, sem comparar com o módulo**: o Worker de 301 substitui o site no `workers.dev` antigo e fica nessa conta depois da troca (#687), enquanto o módulo passa para a conta nova. O `apps/redirect/tests/redirect.test.ts` fixa os dois valores. Na troca de conta, o `git grep` abaixo lista esse arquivo; não o mude ([`redirecionamento-301.md`](./redirecionamento-301.md)). O destino do 301, ao contrário, vem do módulo: o `apps/redirect/src/redirect.ts` importa o `SITE_PRODUCTION_ORIGIN`, e o teste confere que ele nunca é o endereço antigo.

## Fora da guarda

Texto que só descreve, sem efeito no comportamento: comentários do código, os testes (que fixam o valor esperado de propósito), a documentação (`AGENTS.md`, `CONTEXT.md`, `PROJECT_HUB.md`, `docs/`, os ADRs) e a descrição do painel do Grafana (`observability/grafana/gabi.json`). Na troca de conta, acham-se com o `git grep -lE` dos valores antigos. Para a troca da #687, os da conta antiga eram:

```bash
git grep -lE "beduinigor\.workers\.dev|gabi-archive-admin\.pages\.dev|gabi-archive\.cloudflareaccess|370d5c101aea|pub-6921d3c0"
```

O que sobra deles é histórico (ADRs, `docs/history/`, registros datados) ou o Worker de 301 da conta antiga (#682).

Fora do repositório (dashboard, segredos do GitHub Actions como `CLOUDFLARE_ACCOUNT_ID`, policies do Access) a troca é do dono.
