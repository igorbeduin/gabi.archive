# Deploy — índice

Topologia do gabi.archive na Cloudflare: o que existe, como cada parte é publicada e de onde vem cada variável. As outras páginas de `docs/deploy/` detalham um tema e apontam para cá.

Estado conferido em 11/11/2026 (`wrangler pages project list`, `wrangler deployments list`, repositório). Desde a virada do beta (#518, [ADR 018](../architecture/018-ambiente-beta-e-promocao.md)), o CI só envia ao **beta**; a **produção** só muda por ação do dono. Na Cloudflare, a virada se confere na #519; Access do site conferido em 27/11/2026 (#521).

## O que existe

| Peça | Tipo | URL | Config no repo | Publica como |
| :--- | :--- | :--- | :--- | :--- |
| **Site, produção** (`apps/web`) | Worker `gabi-archive` com assets estáticos, SSR (ADR 011): a versão em 100% do deployment atual | `https://s2gabbriela.com` | `apps/web/wrangler.jsonc` (env `production`) | Só a promoção do dono: `npm run promote:web -- <sha> --executar` ou o `promote.yml` (`wrangler versions deploy <id>@100%` da versão que o beta serviu) |
| **Site, beta** | A versão mais nova do mesmo Worker, com o alias `beta` (ADR 018, D1); mesmos bindings da produção | `https://beta-gabi-archive.s2gabbriela.workers.dev` | o mesmo | GitHub Actions → `deploy-web.yml` ("Deploy web (beta)") → `npm -w @gabi/web run upload:beta` (`assert-deploy-sha.mjs` + `build:production` + `assert-production-dist.mjs` + `wrangler versions upload --preview-alias beta --tag <sha curto> --message <sha>`) |
| **Admin, produção** (`apps/admin`) | Pages `s2gabbriela-admin`, Direct Upload (sem Git) + Pages Functions, branch `main` | `https://admin.s2gabbriela.com/admin` (domínio próprio, ADR 020; também `https://s2gabbriela-admin.pages.dev/admin`) | `apps/admin/wrangler.toml` | Só a promoção do dono, que refaz o admin do mesmo sha (`npm -w @gabi/admin run pages:deploy -- --commit-hash <sha>`, `--branch=main`) |
| **Admin, beta** | O mesmo projeto Pages, branch `beta` (preview; ADR 018, D2); grava no bucket de produção (D3, com o aviso da #517) | `https://beta.s2gabbriela-admin.pages.dev/admin` | o mesmo | GitHub Actions → `deploy-admin.yml` ("Deploy admin (beta)") → `npm run pages:deploy:beta -w @gabi/admin` (`astro build` + `wrangler pages deploy dist --branch=beta`) |
| **Banco + mídia** | Bucket R2 `gabi-archive-media` | Leitura pública por `https://media.s2gabbriela.com` | — | Escrito só pelo admin (e pelo `db:ingest --push`). Ver [`media-database.md`](./media-database.md), seção "Configuração do bucket"; domínio próprio da mídia desde a virada para a conta da Gabi (ADR 020) |
| **Redirecionamento 301** (`apps/redirect`, #682) | Worker `gabi-archive` **da conta antiga**, sem bindings, que responde 301 para `https://s2gabbriela.com` com o mesmo caminho e a mesma query | `https://gabi-archive.beduinigor.workers.dev`, depois da virada (#684) | `apps/redirect/wrangler.jsonc` (separada da do site) | Só o dono, na virada, pelo runbook [`redirecionamento-301.md`](./redirecionamento-301.md) (conta antiga explícita, sem `.env`) |

Os valores da conta (Account ID, hosts, team e AUD do Access, `r2.dev`) moram num módulo só; a lista de onde cada um está escrito fica em [`valores-da-conta.md`](./valores-da-conta.md) (#680).

O site de produção é **público** desde o lançamento, em 27/11/2026, e no domínio próprio `s2gabbriela.com` desde a virada para a conta da Gabi (#684, ADR 020). Ficam atrás do **Cloudflare Access** (Zero Trust, policy `Igor + Gabi`) o admin, sempre ([`cloudflare-access-admin.md`](./cloudflare-access-admin.md)), e o beta e as URLs de versão do site (`*-gabi-archive.s2gabbriela.workers.dev`), **também depois do lançamento** ([`cloudflare-access-web.md`](./cloudflare-access-web.md); invariante 2).

## Quando publica

```text
PR para main ──► CI: quality (plano) + E2E            (não publica nada)
push na main ──► CI: quality (plano) + E2E ──► deploy-web   ──► BETA do site  (versão nova, alias beta)
                                         └──► deploy-admin ──► BETA do admin (Pages, branch beta)
                                                               (a produção não muda)

dono: /promover ──► promote.mjs (local) ou promote.yml (Actions)
                      ├──► PRODUÇÃO do site:  wrangler versions deploy <id da versão do beta>@100%
                      ├──► PRODUÇÃO do admin: pages deploy --branch=main do mesmo sha
                      └──► tag prod/<data>-<n> + "em produção" nas issues
```

- O filtro dos deploys está no plano do CI (`scripts/ci/plan.mjs`, primeiro passo do job `quality`, #164); antes era o job `changes`. "Compartilhado" = `packages/`, `package.json`/`package-lock.json`, `.node-version` e o próprio `ci.yml`.
- **Sem previews por PR.** Nenhum dos dois workflows publica branch de PR; o beta só recebe a `main`.
- **O beta é build de produção** (mesmo `build:production`, mesmos bindings: R2 só de leitura, `GABI_RUM`, `GABI_BACKEND`, `RUM_LIMITER`), sem Workers Logs nem `wrangler tail`. Canonical, OG, `hreflang`, JSON-LD, sitemap e `robots.txt` apontam para a origem de produção (`PUBLIC_CANONICAL_ORIGIN`, embutida no build): a versão que o beta serve é a mesma que a promoção põe em 100%, então o build não pode depender do ambiente, e o host da requisição nunca entra nessas URLs. Inofensivo atrás do Access; o beta não serve `noindex`.
- **Conteúdo não precisa de deploy.** O site lê o banco do R2 a cada requisição (ADR 011): o que o admin salva aparece na próxima visita, no beta e na produção (o mesmo bucket, D3). Por isso mudança de formato do banco é *expand/contract*: primeiro promove-se um site que lê os dois formatos.

## Promoção, rollback e emergência (só o dono)

O agente nunca promove, faz rollback, roda o deploy de emergência nem grava tag `prod/*` (invariante 7). Ele prepara e registra pelo `/promover` (`.claude/commands/promover.md`).

- **Promoção** (ADR 018, D4): `npm run promote:web -- <sha>` confere o sha na `main`, o CI verde com os E2E (ou a prova do caminho 2.3 do `/publicar-lote`), que a versão da tag do sha (com o sha completo na mensagem) é a do alias `beta`, as chaves fora da versão e o admin; imprime os comandos e o rollback; com `--executar`, roda: `wrangler versions deploy <id>@100%`, o admin de produção quando o diff desde a última `prod/*` mexe nele, a tag `prod/<data>-<n>` e o push dela. Local é o padrão (0 minuto de Actions, com o login do wrangler e sem o token no ambiente, num worktree limpo da `main` no sha). A conta vem do `packages/catalog/src/cloudflare-account.ts` (#834): o script a passa a todo wrangler e ao envio do admin, os comandos impressos (inclusive o rollback e o `triggers deploy`) a trazem, e um `CLOUDFLARE_ACCOUNT_ID` diferente no ambiente faz a promoção recusar antes de qualquer leitura. Não é preciso exportá-la. Pelo Actions: aba Actions → `Promote (produção)` → *Run workflow* com o sha, a partir da `main` (`.github/workflows/promote.yml`, só `workflow_dispatch`, só o dono). Lá o script roda com `--actions`: confere antes que o sha está na `main`, usa o token da Cloudflare dos secrets só no wrangler e no admin, trata todo aviso como recusa e recusa o que precisa de `--confirmo-triggers` ou `--confirmo-envio` (esses casos vão pelo caminho local). Um aviso comum: com mais de 9 envios ao beta desde a última promoção, a versão de produção (o alvo do rollback) sai das 10 que o `wrangler versions list --json` mostra, e o Actions recusa; nesse caso, promova pelo comando local, conferindo no dashboard. A tag sai num segundo job, o único com escrita no GitHub, que não roda código do repositório e a cria pela API. Se esse job falhar depois de a produção mudar, a produção fica sem o registro `prod/*`, como no caminho local quando o push da tag falha: o dono cria a tag à mão (`git tag <tag> <sha>` e `GABI_ALLOW_PROD_TAG=1 git push origin refs/tags/<tag>`, com o nome que o job da promoção mostra no log), ou roda o job `tag` de novo (*Re-run failed jobs*).
- **Rollback sempre por id:** o comando que a promoção imprime (`wrangler rollback <id da produção anterior>`, e o admin refeito do sha da `prod/*` anterior). Nunca `wrangler rollback` sem id: ele volta para a versão enviada antes da última, que neste modelo pode ser um beta que nunca foi produção. A Cloudflare só volta para as 100 versões mais recentes (o `promote.mjs` avisa).
- **Deploy de emergência** (D6), só do site (o admin de produção muda pelo caminho só do admin da promoção): só o dono, com o login do wrangler, num worktree novo da `main` no sha (`git worktree add --detach ../gabi.archive-emergencia <sha>`, sem `.env*` copiado) e com o ambiente limpo, no `npm ci` e no envio: `env -u CLOUDFLARE_API_TOKEN -u CF_API_TOKEN -u CLOUDFLARE_API_KEY -u CF_API_KEY -u CLOUDFLARE_EMAIL -u CF_EMAIL -u PUBLIC_DEBUG -u PUBLIC_PERF -u PUBLIC_MEDIA_BASE_URL -u PUBLIC_MEDIA_MANIFEST_BASE -u PUBLIC_CANONICAL_ORIGIN CLOUDFLARE_ACCOUNT_ID=a33275b2ad5d7e84c10312721f51919d DEPLOY_SHA=<sha> npm -w @gabi/web run deploy:emergencia` (a lista do `env -u` é o `DEPLOY_UNSET` do `scripts/ci/promote.mjs`, a mesma do passo 2.3 do `/publicar-lote`; #765). O `CLOUDFLARE_ACCOUNT_ID` é o do `packages/catalog/src/cloudflare-account.ts` (#834): o login do dono vê mais de uma conta, e o wrangler sem ele não escolhe sozinho. O script roda `assert-deploy-sha.mjs --emergencia` + `build:production` + `assert-production-dist.mjs` + `wrangler deploy --message <sha>`; a trava recusa com um agente no ambiente (`CLAUDECODE`, `CLAUDE_CODE`, `AI_AGENT`), com qualquer `PUBLIC_*` exportado, com um `.env*` fora do git em `apps/web` e sem o `CLOUDFLARE_ACCOUNT_ID` do módulo (ou com outro), antes do build. Por isso o dono roda o deploy de emergência (como a promoção com `--executar`) no terminal dele, nunca numa janela que o agente abre (nem pelo owner-terminal), que herda as variáveis de agente. Ele põe a versão nova em 100% e aplica as chaves fora da versão; o alias `beta` fica onde estava até o próximo upload. Depois, o dono grava a tag `prod/*` do sha (`git tag prod/<data>-<n> <sha>` e `GABI_ALLOW_PROD_TAG=1 git push origin refs/tags/prod/<data>-<n>`: o `.githooks/pre-push` bloqueia a tag sem o escape) e o `/promover` registra "em produção" nas issues.
- **Chaves fora da versão** (`workers_dev`, `preview_urls`, rotas, domínio, cron): o `versions upload` e o `versions deploy` não as aplicam. Só saem por `CLOUDFLARE_ACCOUNT_ID=a33275b2ad5d7e84c10312721f51919d npx wrangler triggers deploy --env production` (em `apps/web`, depois do `build:production`; a conta é a do `packages/catalog/src/cloudflare-account.ts`, a mesma que a instrução impressa pelo `promote.mjs` traz, #834), passo do dono: uma vez na virada (#519) e sempre que essas chaves mudarem, inclusive quando entrar o domínio próprio (#97). A promoção para até o `--confirmo-triggers` quando elas mudaram desde a última produção.
- **Não edite o Worker `gabi-archive` nem o Pages `s2gabbriela-admin` pelo dashboard** (vars, bindings, segredos): isso cria uma versão fora do registro de promoção. Mudança de configuração vai pelo `wrangler.*` do repositório.
- **Disparo manual dos deploys** (Actions → `Deploy web (beta)` / `Deploy admin (beta)` → *Run workflow*) também só publica o beta.
- **Só o build de produção vai para o `gabi-archive`** (#193). O `upload:beta` e o `deploy:emergencia` fazem `build:production` (`CLOUDFLARE_ENV=production`) e conferem o `dist` (`apps/web/scripts/assert-production-dist.mjs`: `targetEnvironment` de produção e o Worker `gabi-archive`) antes do `wrangler`. Um `wrangler deploy` direto, de um `dist` de `npm run build` ou dos E2E, vai para o Worker `gabi-archive-local` (o topo do `wrangler.jsonc`), não para o site, e sem URL pública (`workers_dev: false`). Se isso acontecer, apague o `gabi-archive-local` no dashboard quando puder. Para conferir o alvo sem publicar: `npm run build:production -w @gabi/web && (cd apps/web && npx wrangler deploy --dry-run)` lista os bindings de produção (`R2_BUCKET`, `ASSETS`) sem publicar nada. Os antigos `deploy:web` e `pages:deploy:admin` (produção direta, sem a trava do sha) saíram na virada (#518): a produção só muda pela promoção ou, no site, pelo `deploy:emergencia`; o admin de produção só pela promoção (que tem um caminho só do admin).

## Segredos do GitHub Actions

| Segredo | Valor | Usado por |
| :--- | :--- | :--- |
| `CLOUDFLARE_API_TOKEN` | Account API Token `gabi-archive-deploy` da conta da Gabi (11/12/2026, #679), com **Pages: Edit** + **Workers Scripts: Edit**, sem validade; cópia no Bitwarden do Igor ("gabi.archive - Cloudflare API Token (deploy, conta da Gabi)"). Entra no GitHub na virada (#684), no lugar do token da conta antiga. Não escreve no R2 | `deploy-web.yml`, `deploy-admin.yml`, `promote.yml` |
| `CLOUDFLARE_ACCOUNT_ID` | `a33275b2ad5d7e84c10312721f51919d` | os três |

O `promote.yml` usa também o `GITHUB_TOKEN` do próprio run: no job da promoção, só leitura (`actions`, `pull-requests` e `issues` para a prova do CI); no job da tag, `contents: write` só para criar a tag `prod/*` pela API.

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
| `PUBLIC_CANONICAL_ORIGIN` | Build | não definida (#653); só para builds pontuais e testes | default = `DEFAULT_SITE_ORIGIN` = `https://s2gabbriela.com` (`apps/web/src/lib/site-origin.ts`) | A origem que o site anuncia: o `site` do `astro.config.mjs` (canonical, `og:url`, `og:image` do próprio site, `hreflang`, JSON-LD, `/sitemap.xml` e o `Sitemap:` do `/robots.txt`). Só a origem `https` pública, sem caminho: beta, URLs de versão, admin, `gabi.archive`, IP, máquina local e host sem ponto são recusados, e um valor inválido para o build, o `astro dev` e os unitários. O `assert-production-dist.mjs` do `upload:beta` e do `deploy:emergencia` imprime a origem embutida no `dist` e recusa a de um host protegido ou diferente do `DEFAULT_SITE_ORIGIN`. Lida dos `.env` de produção do `apps/web` (`.env`, `.env.local`, `.env.production`, `.env.production.local`; nunca o `.env.development`) e do shell (o `.env` da raiz não chega ao site). Outro nome que o `PUBLIC_SITE_ORIGIN` do admin, que no beta é o beta. Para trocar de domínio (como na virada para a conta da Gabi, ADR 020), troca-se o `DEFAULT_SITE_ORIGIN` em `apps/web/src/lib/site-origin.ts` (não a variável num só caminho de deploy: o `/publicar-lote` a tira com `env -u`, e o beta e a produção divergiriam) e configura-se um 301 do endereço antigo para o novo (#682), e promove-se a versão nova (`/promover`). Por isso o `assert-production-dist.mjs` exige no `dist` do deploy exatamente o `DEFAULT_SITE_ORIGIN` |
| `RUM_ENABLED` | Runtime | `wrangler.jsonc` → `env.production` (#296) | `true` (não definida = off) | Só `true` liga o RUM: o `data-rum-sample` no HTML e a rota `/api/rum` (ADR 015) |
| `RUM_SAMPLE` | Runtime | `wrangler.jsonc` → `env.production` (#296) | `0.1` (não definida = `0.1`) | Fração das visitas que mandam beacon, de 0 a 1 |
| `GABI_RUM` (binding) | Runtime | `wrangler.jsonc` → `env.production` (#296) | dataset `gabi_rum` | Onde o RUM grava; sem ele, a rota responde mas não grava |
| `RUM_LIMITER` (binding) | Runtime | `wrangler.jsonc` → `env.production` (#296) | `ratelimits` (`namespace_id` `1001`), 20 por 60 s | Limite de beacons por IP; sem ele, a rota ligada recusa tudo (503) |
| `RUM_ALLOW_NO_LIMIT` | Runtime | só o E2E (`playwright.config.ts`) | não definida | Aceita beacons sem o `RUM_LIMITER`; nunca em produção |

O `wrangler.jsonc` só declara `vars` no `env.production` (as do RUM, #296), e nenhum segredo para o Worker. O topo, que os E2E usam, fica sem elas: os E2E sobem um segundo `astro preview` com `RUM_ENABLED=true` (`apps/web/playwright.config.ts`). O beta e a produção são versões do mesmo Worker: as mesmas `vars` e os mesmos bindings.

**Segredo novo do Worker** só por `wrangler versions secret put` (cria uma versão nova com o segredo) seguido de uma promoção: o `wrangler secret put` falha com o beta à frente da produção (a última versão enviada não está em 100%). Nunca pelo dashboard.

### Admin (Pages `s2gabbriela-admin`)

| Variável / binding | Quando | Origem | Valor em produção | Efeito |
| :--- | :--- | :--- | :--- | :--- |
| `R2_BUCKET` (binding) | Runtime (Functions) | `wrangler.toml` | `gabi-archive-media` | Leitura e escrita do banco e da mídia |
| `REQUIRE_CF_ACCESS` | Runtime | `wrangler.toml` `[vars]` | `1` | Functions recusam requisição sem JWT do Access |
| `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD` | Runtime | `wrangler.toml` `[vars]` | team `s2gabbriela.cloudflareaccess.com`, AUD do app | Validação do JWT (#47). Recriou o app do Access → atualize o AUD |
| `PUBLIC_SITE_ORIGIN` | Build | `deploy-admin.yml` (beta) e `scripts/ci/promote.mjs` (produção) | `https://s2gabbriela.com`; no admin beta, `https://beta-gabi-archive.s2gabbriela.workers.dev` | Links "Ver no site" do admin (o admin beta abre o site beta, D2) |
| `METRICS_URL` | Runtime | `wrangler.toml` `[vars]` | vazio (até a #163) | Item "Métricas" do menu (#162): a Function `/api/metrics-link` devolve a URL do painel do Grafana se for `https` de host da allowlist; vazia, o item some (`observability/README.md`) |
| `PUBLIC_MEDIA_BASE_URL` | Build | não definida no CI | default = r2.dev acima | Prévias de mídia no admin |

O admin é estático (sem adapter): as variáveis `PUBLIC_*` entram no `astro build` e as `[vars]` do `wrangler.toml` só chegam às Functions. As cópias de `PUBLIC_SITE_ORIGIN` e `PUBLIC_MEDIA_BASE_URL` no `wrangler.toml` não são lidas por nenhuma Function. O binding e as `[vars]` vêm do `wrangler.toml` no `wrangler pages deploy`; a configuração do projeto não depende do dashboard.

## Histórico que evita retrabalho

- **22/09/2026 — Workers com Git removidos.** Havia Workers ligados ao repositório pelo Workers Builds que falhavam em todo build e não serviam para nada (o deploy era pelo Pages). Foram apagados. O Worker `gabi-archive` atual (ADR 011) é outra coisa: o beta é enviado **pelo GitHub Actions**, e a produção muda pela promoção do dono (ADR 018). **Não ligue o Git a ele** pelo dashboard (Workers Builds), ou cada push passa a ter dois deploys concorrentes, um deles sem os testes do CI.
- **20/10/2026 — senha pré-lançamento removida** (`CFP_PASSWORD`, `docs/deploy/cloudflare-pages-password.md`). A proteção do site é o Access.
- **21/10/2026 — site saiu do Pages para Worker** (ADR 011, #79/#80). O Pages `gabi-archive` ficou no ar com o último build SSG, como referência para a comparação da #69.
- **11/11/2026 — Pages antigo `gabi-archive` apagado** (#82): projeto, Git connect, `gabi-archive.pages.dev` e os destinos dele no Access. Ele confundia o acesso (falso alarme de regressão em 06/11) e marcava cada commit da `main` com um check "Cloudflare Pages" vermelho. A configuração, o snapshot do que ele servia e como testar uma versão estática de novo estão em [`site-estatico-pages.md`](./site-estatico-pages.md) e na tag/release `ssg-pages-final`. **Não ligue o Git a um projeto Pages deste repositório.**
- **Virada do beta** (#518, ADR 018): o `deploy-web.yml` e o `deploy-admin.yml` deixaram de publicar a produção (`wrangler deploy` e `--branch=main`) e passaram a enviar ao beta; a produção só muda pela promoção (`promote.mjs`, `promote.yml`). A conferência na Cloudflare (`triggers deploy`, primeiro upload, login no alias) é a #519; a primeira promoção e o ensaio de rollback, a #520.
- **27/11/2026 — lançamento: produção pública; beta, versões e admin atrás do Access** (#521). Saiu do app `gabi-archive` do Access só o hostname de produção; o app e o curinga `*-gabi-archive.beduinigor.workers.dev` ficaram, ainda sem o domínio próprio (#97). Detalhes e conferência em [`cloudflare-access-web.md`](./cloudflare-access-web.md).
- **Virada para a conta da Gabi** (#676, #684, [ADR 020](../architecture/020-conta-e-dominio-da-gabi.md)). Site em `s2gabbriela.com` (o `www` redireciona por regra da zona), admin em `admin.s2gabbriela.com`, mídia em `media.s2gabbriela.com`, beta e versões em `*-gabi-archive.s2gabbriela.workers.dev`, tudo na conta `a33275b2ad5d7e84c10312721f51919d`. O endereço antigo, `gabi-archive.beduinigor.workers.dev`, responde 301 para o domínio, com o mesmo caminho (#682).

## Onde ler mais

- [`media-database.md`](./media-database.md) — banco no R2, ingest, admin e limpeza de mídia.
- [`cloudflare-access-admin.md`](./cloudflare-access-admin.md) — Access e Google no admin, APIs de escrita.
- [`cloudflare-access-web.md`](./cloudflare-access-web.md) — Access do beta e das URLs de versão do site (a produção é pública desde o lançamento, 27/11/2026).
- [`redirecionamento-301.md`](./redirecionamento-301.md) — o 301 do `workers.dev` antigo para o domínio novo (#682): publicação na virada (#684), conferência com curl e volta atrás.
- [`site-estatico-pages.md`](./site-estatico-pages.md) — o site estático antigo no Pages: o que foi guardado e como testar uma versão estática de novo (#69).
- ADRs [009](../architecture/009-admin-monorepo-and-cloudflare-access.md) (admin separado), [010](../architecture/010-r2-media-database.md) (banco no R2), [011](../architecture/011-ssr-edge-r2-runtime.md) (SSR na borda) e [018](../architecture/018-ambiente-beta-e-promocao.md) (beta e promoção).
- [`/promover`](../../.claude/commands/promover.md) e [`/publicar-lote`](../../.claude/commands/publicar-lote.md) — os roteiros da promoção e da publicação do lote no beta.
