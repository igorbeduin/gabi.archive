# Deploy — índice

Topologia do gabi.archive na Cloudflare: o que existe, como cada parte é publicada e de onde vem cada variável. As outras páginas de `docs/deploy/` detalham um tema e apontam para cá.

Estado conferido em 21/10/2026 (`wrangler pages project list`, `wrangler deployments list`, repositório).

## O que existe

| Peça | Tipo | URL | Config no repo | Publica como |
| :--- | :--- | :--- | :--- | :--- |
| **Site** (`apps/web`) | Worker `gabi-archive` com assets estáticos, SSR (ADR 011) | `https://gabi-archive.beduinigor.workers.dev` | `apps/web/wrangler.jsonc` (env `production`) | GitHub Actions → `deploy-web.yml` → `npm run deploy:web` (`astro build` com `CLOUDFLARE_ENV=production` + `wrangler deploy`) |
| **Admin** (`apps/admin`) | Pages `gabi-archive-admin`, Direct Upload (sem Git) + Pages Functions | `https://gabi-archive-admin.pages.dev/admin` | `apps/admin/wrangler.toml` | GitHub Actions → `deploy-admin.yml` → `npm run pages:deploy:admin` (`astro build` + `wrangler pages deploy dist --branch=main`) |
| **Banco + mídia** | Bucket R2 `gabi-archive-media` | Leitura pública por `https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev` | — | Escrito só pelo admin (e pelo `db:ingest --push`). Ver [`media-database.md`](./media-database.md), seção "Configuração do bucket"; domínio próprio no lançamento (#97) |
| Pages antigo `gabi-archive` | Pages **ligado ao Git** | `https://gabi-archive.pages.dev` | — | **Legado.** A integração Git do dashboard continua ativa: cada push de branch gera um deploy de preview (`<id>.gabi-archive.pages.dev`, atrás do Access) e cada push na `main` gera um build de produção que **falha** (visto em `wrangler pages deployment list`, 21/10/2026). Não é o site e não serve de preview confiável. Remoção adiada: #82, que espera a #69. Não aponte nada para ele |

Os dois apps ficam atrás do **Cloudflare Access** (Zero Trust, policy `Igor + Gabi`): o admin sempre ([`cloudflare-access-admin.md`](./cloudflare-access-admin.md)), o site até o lançamento ([`cloudflare-access-web.md`](./cloudflare-access-web.md)).

## Quando publica

```text
PR para main ──► CI: quality (plano) + e2e            (não publica nada)
push na main ──► CI: quality (plano) + e2e ──► deploy-web   (se mudou apps/web ou compartilhado)
                                        └──► deploy-admin (se mudou apps/admin, apps/web/public ou compartilhado)
```

- O filtro está no plano do CI (`scripts/ci/plan.mjs`, primeiro passo do job `quality`, #164); antes era o job `changes`. "Compartilhado" = `packages/`, `package.json`/`package-lock.json`, `.node-version` e o próprio `ci.yml`.
- **Sem previews por PR.** Nenhum dos dois workflows publica branch (os previews que aparecem no Pages antigo vêm da integração Git legada, acima). O Access do site já cobre as preview URLs do Worker (`*-gabi-archive.beduinigor.workers.dev`) caso um dia elas sejam usadas.
- **Deploy manual:** Actions → `Deploy web` / `Deploy admin` → *Run workflow* (`workflow_dispatch`). Localmente, `npm run deploy:web` / `npm run pages:deploy:admin` com `CLOUDFLARE_API_TOKEN` no ambiente.
- **Só o build de produção vai para o `gabi-archive`** (#193). O `npm run deploy:web` faz `build:production` (`CLOUDFLARE_ENV=production`), confere o `dist` (`apps/web/scripts/assert-production-dist.mjs`: `targetEnvironment` de produção e o Worker `gabi-archive`) e só então chama o `wrangler deploy`. Um `wrangler deploy` direto, de um `dist` de `npm run build` ou dos E2E, vai para o Worker `gabi-archive-local` (o topo do `wrangler.jsonc`), não para o site, e sem URL pública (`workers_dev: false`). Se isso acontecer, apague o `gabi-archive-local` no dashboard quando puder. Para conferir o alvo sem publicar: `npm run build:production -w @gabi/web && (cd apps/web && npx wrangler deploy --dry-run)` lista os bindings de produção (`R2_BUCKET`, `ASSETS`) sem publicar nada.
- **Conteúdo não precisa de deploy.** O site lê o banco do R2 a cada requisição (ADR 011): o que o admin salva aparece na próxima visita. Deploy só é necessário para mudanças de código.

## Segredos do GitHub Actions

| Segredo | Valor | Usado por |
| :--- | :--- | :--- |
| `CLOUDFLARE_API_TOKEN` | Account API Token com **Pages: Edit** + **Workers Scripts: Edit**. Expira em **20/10/2027**; cópia no Bitwarden do Igor ("Cloudflare API Token"). Não escreve no R2 | `deploy-web.yml`, `deploy-admin.yml` |
| `CLOUDFLARE_ACCOUNT_ID` | `370d5c101aea1e534bbffe2ef0c7850c` | os dois |

## Variáveis por projeto

"Build" = lida pelo Astro/Vite no `astro build` e embutida no código. "Runtime" = lida pelo Worker/Functions a cada requisição.

### Site (Worker `gabi-archive`)

| Variável / binding | Quando | Origem | Valor em produção | Efeito |
| :--- | :--- | :--- | :--- | :--- |
| `R2_BUCKET` (binding) | Runtime | `wrangler.jsonc` → `env.production` | `gabi-archive-media` | Leitura do banco. Sem binding (`npm run dev`, `build` + `preview`), o site lê pela URL pública; o build dos E2E lê o mirror do git (`PUBLIC_MEDIA_MANIFEST_BASE`, servido em `localhost:4399`, #191) |
| `CLOUDFLARE_ENV` | Build | `apps/web/package.json` (`build:production`) | `production` | Faz o adapter usar o env `production` do `wrangler.jsonc` |
| `PUBLIC_MEDIA_BASE_URL` | Build | não definida no CI | default = r2.dev acima | Base das URLs de mídia |
| `PUBLIC_MEDIA_MANIFEST_BASE` | Build | só no passo `E2E build do site` do CI (`http://localhost:4399/catalogs`, #191) | default = `${PUBLIC_MEDIA_BASE_URL}/catalogs` | Base dos documentos quando não há binding |
| `PUBLIC_DEBUG` | Build | não definida | off | Botão Debug da Home; `/?debug=1` liga em runtime (`AGENTS.md`) |
| `PUBLIC_PERF` | Build | não definida | off | Instrumentação de performance da Home (`lib/home-perf.ts`) |
| `RUM_ENABLED` | Runtime | `wrangler.jsonc` → `env.production` (#296) | `true` (não definida = off) | Só `true` liga o RUM: o `data-rum-sample` no HTML e a rota `/api/rum` (ADR 015) |
| `RUM_SAMPLE` | Runtime | `wrangler.jsonc` → `env.production` (#296) | `0.1` (não definida = `0.1`) | Fração das visitas que mandam beacon, de 0 a 1 |
| `GABI_RUM` (binding) | Runtime | `wrangler.jsonc` → `env.production` (#296) | dataset `gabi_rum` | Onde o RUM grava; sem ele, a rota responde mas não grava |
| `RUM_LIMITER` (binding) | Runtime | `wrangler.jsonc` → `env.production` (#296) | `ratelimits` (`namespace_id` `1001`), 20 por 60 s | Limite de beacons por IP; sem ele, a rota ligada recusa tudo (503) |
| `RUM_ALLOW_NO_LIMIT` | Runtime | só o E2E (`playwright.config.ts`) | não definida | Aceita beacons sem o `RUM_LIMITER`; nunca em produção |

O `wrangler.jsonc` só declara `vars` no `env.production` (as do RUM, #296), e nenhum segredo para o Worker. O topo, que os E2E usam, fica sem elas: os E2E sobem um segundo `astro preview` com `RUM_ENABLED=true` (`apps/web/playwright.config.ts`).

### Admin (Pages `gabi-archive-admin`)

| Variável / binding | Quando | Origem | Valor em produção | Efeito |
| :--- | :--- | :--- | :--- | :--- |
| `R2_BUCKET` (binding) | Runtime (Functions) | `wrangler.toml` | `gabi-archive-media` | Leitura e escrita do banco e da mídia |
| `REQUIRE_CF_ACCESS` | Runtime | `wrangler.toml` `[vars]` | `1` | Functions recusam requisição sem JWT do Access |
| `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD` | Runtime | `wrangler.toml` `[vars]` | team `gabi-archive.cloudflareaccess.com`, AUD do app | Validação do JWT (#47). Recriou o app do Access → atualize o AUD |
| `PUBLIC_SITE_ORIGIN` | Build | `deploy-admin.yml` | `https://gabi-archive.beduinigor.workers.dev` | Links "Ver no site" do admin |
| `METRICS_URL` | Runtime | `wrangler.toml` `[vars]` | vazio (até a #163) | Item "Métricas" do menu (#162): a Function `/api/metrics-link` devolve a URL do painel do Grafana se for `https` de host da allowlist; vazia, o item some (`observability/README.md`) |
| `PUBLIC_MEDIA_BASE_URL` | Build | não definida no CI | default = r2.dev acima | Prévias de mídia no admin |

O admin é estático (sem adapter): as variáveis `PUBLIC_*` entram no `astro build` e as `[vars]` do `wrangler.toml` só chegam às Functions. As cópias de `PUBLIC_SITE_ORIGIN` e `PUBLIC_MEDIA_BASE_URL` no `wrangler.toml` não são lidas por nenhuma Function. O binding e as `[vars]` vêm do `wrangler.toml` no `wrangler pages deploy`; a configuração do projeto não depende do dashboard.

### Pages antigo `gabi-archive` (legado)

Levantado em 20/10/2026: Production **sem variáveis**; Preview `NODE_VERSION` e `PUBLIC_MEDIA_BASE_URL`. `GABI_DB_SOURCE` nunca existiu no dashboard, e `CFP_PASSWORD` foi removida em 20/10/2026 (o gate de senha saiu no #43).

## Histórico que evita retrabalho

- **22/09/2026 — Workers com Git removidos.** Havia Workers ligados ao repositório pelo Workers Builds que falhavam em todo build e não serviam para nada (o deploy era pelo Pages). Foram apagados. O Worker `gabi-archive` atual (ADR 011) é outra coisa: publicado **pelo GitHub Actions**. **Não ligue o Git a ele** pelo dashboard (Workers Builds), ou cada push passa a ter dois deploys concorrentes, um deles sem os testes do CI.
- **20/10/2026 — senha pré-lançamento removida** (`CFP_PASSWORD`, `docs/deploy/cloudflare-pages-password.md`). A proteção do site é o Access.
- **21/10/2026 — site saiu do Pages para Worker** (ADR 011, #79/#80). O Pages `gabi-archive` ficou só por causa da comparação da #69.

## Onde ler mais

- [`media-database.md`](./media-database.md) — banco no R2, ingest, admin e limpeza de mídia.
- [`cloudflare-access-admin.md`](./cloudflare-access-admin.md) — Access e Google no admin, APIs de escrita.
- [`cloudflare-access-web.md`](./cloudflare-access-web.md) — Access do site até o lançamento.
- ADRs [009](../architecture/009-admin-monorepo-and-cloudflare-access.md) (admin separado), [010](../architecture/010-r2-media-database.md) (banco no R2) e [011](../architecture/011-ssr-edge-r2-runtime.md) (SSR na borda).
