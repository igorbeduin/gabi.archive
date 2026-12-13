# Projeto: gabi.archive

Painel de controle central e índice de orientação do repositório. **Não é backlog.**

## 🎯 Visão Geral (O que é o produto)

Portfólio digital da Gabi, designer gráfica e artista multimídia. O projeto é estruturado como monorepo (`npm workspaces`) com dois apps principais, um Worker auxiliar de redirecionamento e pacotes compartilhados:

- **Site Público (`apps/web`)**: Renderizado dinamicamente por requisição via SSR edge em um Cloudflare Worker (`gabi-archive`, [ADR 011](docs/architecture/011-ssr-edge-r2-runtime.md)), lendo o banco de dados diretamente do Cloudflare R2. Conta com detecção de ambiente beta (`BetaBadge` / `siteEnvOf`) e fluxo completo de beta e promoção ([ADR 018](docs/architecture/018-ambiente-beta-e-promocao.md)): o CI envia apenas ao alias `beta`, e a produção só muda por ação do dono, pela promoção ou, só no site, pelo `deploy:emergencia`. A produção (`https://s2gabbriela.com`) é pública desde o lançamento, em 27/11/2026 (#521); o beta e as URLs de versão (`*-gabi-archive.s2gabbriela.workers.dev`) continuam atrás do Access. A origem anunciada (canonical, `og:url`, sitemap) é a `DEFAULT_SITE_ORIGIN` de `apps/web/src/lib/site-origin.ts` (#653), o domínio próprio desde a virada para a conta da Gabi ([ADR 020](docs/architecture/020-conta-e-dominio-da-gabi.md)).
- **Painel Administrativo (`apps/admin`)**: Aplicação Astro no Cloudflare Pages (`s2gabbriela-admin`, em `admin.s2gabbriela.com`), isolada do público e protegida por Cloudflare Access com login Google ([ADR 009](docs/architecture/009-admin-monorepo-and-cloudflare-access.md)) e validação estrita de JWT via middleware ([ADR 016](docs/architecture/016-invariantes-de-seguranca.md)). Possui tema visual "Colagem" alinhado ao site ([`apps/admin/DESIGN.md`](apps/admin/DESIGN.md)) e beta na branch `beta` do mesmo projeto Pages (`beta.s2gabbriela-admin.pages.dev`, #518), também atrás do Access.
- **Worker de Redirecionamento (`apps/redirect`)**: Worker mínimo (`gabi-archive` na conta Cloudflare antiga, sem bindings), publicado manualmente pelo dono na virada ([`docs/deploy/redirecionamento-301.md`](docs/deploy/redirecionamento-301.md), #682), que responde `301` de `gabi-archive.beduinigor.workers.dev` para `https://s2gabbriela.com` preservando caminho e query.
- **Catálogo e Mídia (`packages/catalog`)**: Biblioteca central com contratos Zod para validação rigorosa dos manifests, fonte única dos valores da conta Cloudflare (`src/cloudflare-account.ts`, #680), rotinas de ingestão e manutenção (`db:ingest`, `db:reindex`, `db:check`, `db:migrate-locales`, `db:copies`, `db:bucket-copy`) e comandos de reserva do dono para consertar ou migrar o bucket (`db:pull` baixa para uma cópia fora do git, `db:push` publica um documento dela; #476, #681).
- **Design Tokens (`packages/styles`)**: Sistema compartilhado de estilos e tokens Sass/SCSS (`_index.scss`, `_variables.scss`, `_typography.scss`, `_mixins.scss`, `_type-tokens.scss`, `_figma-frame.scss`).

### Mecânicas de Experiência e Interação
- **Viewport Travada**: `100vw` × `100dvh` (`overflow: hidden`) em quase todas as telas, sem scroll nativo convencional.
- **Home (`HomeSection` / `HomeNav`)**: Estado inicial de **abertura** exibindo apenas a colagem a 92% da tela (`HOME_OPENING_FILL`); ao rolar/gesticular ou acionar o leitor de tela, transiciona para o estado **menu** a 85% (`HOME_MENU_FIT`) revelando a dica e os seis rótulos de navegação (`HomeNav`, #705).
- **GSAP Observer e Showcase**: O `Observer` do GSAP captura a intenção de rolagem (wheel, touch, pointer) para o scroll horizontal finito do **Acervo (Archive)**; com `prefers-reduced-motion`, ele cai em rolagem nativa. O **Showcase** é uma coluna de rolagem vertical nativa e contínua, sem GSAP ([ADR 019](docs/architecture/019-showcase-rolagem-continua.md)), com **blocos de texto intercalados** (`ShowcaseText` / `ShowcaseTextItem`, [ADR 017](docs/architecture/017-showcase-text-blocks.md)), suporte a **pares lado a lado** (`pairWithNext`, #725) e **navegação entre cases** no fim da coluna (`ShowcaseCaseNav`, #724).
- **Acervo e Lightbox**: Galeria horizontal com uso de cópias menores WebP (`copies`, #696) na grade e visualização ampliada em **Lightbox** de duas colunas (`ArchiveLightbox`: imagem principal + imagens auxiliares e caixa de descrição).
- **Diretórios (`Branding` e `Trabalhos`)**: Listagens alinhadas à esquerda no canto inferior esquerdo no desktop (#719, #775), com **ano opcional** (`year`, #721) e **cor de destaque opcional no hover** (`textColor` via `--case-accent-color`, #720), refletida também nos ícones do canto (#771).
- **Transições SPA**: Navegação fluida com Astro View Transitions (`ClientRouter`), com ciclo de vida rigoroso para destruição de instâncias GSAP e ouvintes de eventos (`astro:before-swap`).
- **Suporte Bilíngue (i18n)**: Roteamento com suporte nativo a Português (padrão na raiz) e Inglês (`/en/*`, [ADR 014](docs/architecture/014-locale-routing.md)), campos traduzíveis no banco ([ADR 013](docs/architecture/013-bilingual-database-fields.md)) e marcação `lang="pt-BR"` quando um campo em `/en` recai no português (#758).
- **Playground de Colagens (`/colagens`)**: Espaço interativo de manipulação livre de peças recortadas (drag, rotate, resize) sobre prancheta 2:3 (bandejas com cópias menores `copies` e prancheta/exportação usando o original), com exportação para PNG 2000×3000 (incluindo o alfinete inteiro, #798).
- **Contato (`/contato`)**: Página com composição girada e em diagonal alinhada ao portfólio, alimentada por `site.json` (sem botão flutuante), com rótulos editáveis em PT/EN (#714), caixinha inline com botão de copiar no lugar de `mailto:` (#713, #776) e limites editoriais validados no admin (`ABOUT_CLIENTS_MAX = 42`, `CONTACT_LINKS_MAX = 7`, `CONTACT_SITE_LABEL_MAX = 14`, `packages/catalog/src/db-schemas.ts`; #630, #779).
- **Navegação Flutuante (`NavMenu` / `NavDrawer`) e Canto Superior Direito**: Flor-gatilho sempre preenchida na cor do menu da página via filtro SVG (`#nav-flower-tint-pink` / `#nav-flower-tint-white`, seguindo `--nav-about` do `site.json`, #708, #748) e drawer de **seis rótulos** (`About me`, `Archive`, `Colagens`, `Branding`, `Trabalhos / Selecionados`, `Contato`), em linha acima de `$nav-drawer-row-min` (1180 px) e em coluna até ele, tablets inclusive; o item da rota atual tem halo invertido e fica 120% maior (#628). A `Home` saiu do drawer e fica na fileira do canto superior direito como **casinha (`HomeButton`, #707)** ao lado de `ReturnButton`, `LocaleSwitch` e `MusicPlayer`.
- **Halos, Cores e Brilhinhos**: O `HaloTitle` desenha o halo por filtro ao vivo; nos títulos das listas, uma vez só num canvas (`data-halo-static`, #649). Os ícones do canto não têm halo: no hover de um case com cor de destaque, ficam na cor dele (#771). Cores do menu/bandejas (`colors`, #748) e brilhinhos em estrela de 4 pontas (`sparkles`, `PixelTrailLayer`, #701, #770) são editáveis em `/admin/site` e aplicados em runtime via CSS variables sem deploy.
- **Música Global (`MusicPlayer`)**: Player de áudio persistente entre transições de tela com playlist gerenciada no admin (`/admin/music`) e validação leve sem Zod no cliente (#788).
- **Fonte Única de Conteúdo**: O Cloudflare R2 (`gabi-archive-media`) é a única fonte da verdade para mídias e banco JSON ([ADR 010](docs/architecture/010-r2-media-database.md)). O site público opera em modo estritamente somente-leitura.

---

## 🏗️ Stack e Notas Técnicas

| Camada | Tecnologia | Detalhes e Decisões |
| :--- | :--- | :--- |
| **Monorepo / Core** | npm workspaces | Node.js >= 22.22.0 (`.node-version`: `24.18.0`) |
| **Framework Web** | Astro 7.4 | SSR edge no Cloudflare Workers (`@astrojs/cloudflare`), View Transitions |
| **Painel Admin** | Astro + Pages Functions | CRUD de mídia, catálogos, `site.json` (textos, contato, cores do menu #748, brilhinhos #770), cases (`pairWithNext` #725, `year` #721, `textColor` #720), `/admin/music`, `/admin/colagens` e `/admin/limpeza`; concorrência com ETags / `documentVersion`; limites editoriais (`ABOUT_CLIENTS_MAX = 42`, `CONTACT_LINKS_MAX = 7`, `CONTACT_SITE_LABEL_MAX = 14`, em `packages/catalog/src/db-schemas.ts`) |
| **Worker de Redirecionamento** | `@gabi/redirect` (`apps/redirect`) | Worker mínimo (`gabi-archive` na conta antiga, sem bindings), publicado manualmente pelo dono na virada ([`docs/deploy/redirecionamento-301.md`](docs/deploy/redirecionamento-301.md), #682), respondendo `301` para `SITE_PRODUCTION_ORIGIN` (`https://s2gabbriela.com`) |
| **Estilos** | Sass/SCSS | Tokens em `packages/styles`; `@use '@gabi/styles' as *;` explícito no site (`apps/web`) e `additionalData` no admin |
| **Animação** | GSAP 3.15 + Observer | Transições de viewport (`NavMenu`, `Home`), scroll horizontal finito do Acervo, hover com background player, lifecycle com cleanup (Showcase usa rolagem CSS contínua sem GSAP, [ADR 019](docs/architecture/019-showcase-rolagem-continua.md)) |
| **Storage & Banco** | Cloudflare R2 | Bucket `gabi-archive-media` (prefixo `catalogs/`, mídias otimizadas WebP/AVIF + cópias menores WebP `copies`, domínio `media.s2gabbriela.com` desde o [ADR 020](docs/architecture/020-conta-e-dominio-da-gabi.md)); valores da conta centralizados em `packages/catalog/src/cloudflare-account.ts` (#680) |
| **Autenticação** | Cloudflare Access + Google | Middleware no admin (`_middleware.ts`) com verificação criptográfica de JWT; produção do site pública desde 27/11/2026; admin, beta e URLs de versão sempre atrás do Access ([ADR 018](docs/architecture/018-ambiente-beta-e-promocao.md), [`docs/deploy/cloudflare-access-web.md`](docs/deploy/cloudflare-access-web.md)) |
| **Observabilidade** | Cloudflare Workers Analytics Engine | Métricas de back (`GABI_BACKEND` no site e admin) e RUM nativo (`GABI_RUM` + `web-vitals` + `RUM_LIMITER` em `/api/rum`) sem PII, com marcação `beta`/`production` (`siteEnvOf`) e filtro de produção no painel Grafana ([`observability/grafana/gabi.json`](observability/grafana/gabi.json), [ADR 015](docs/architecture/015-observabilidade.md)) |
| **Segurança** | 7 Invariantes Inegociáveis | Regras de ouro travadas no `AGENTS.md`, Threat Model ([ADR 016](docs/architecture/016-invariantes-de-seguranca.md)) e registro de exceções temporárias do `npm audit` em `docs/security/audit-exceptions.json` (invariante 6) |
| **Linters, Qualidade e Testes** | Biome, Vitest, Playwright, `node --test`, `tsx --test`, Storybook, Lighthouse | Biome único (lint/format); Vitest e `node --test` / `tsx --test` unitários; Playwright E2E com fixture local, `test:e2e:mobile` (#760) e `@axe-core/playwright`; Storybook 10 (`build-storybook`); baseline Lighthouse |
| **Deploy e Promoção** | GitHub Actions + Wrangler | `deploy-web.yml` ("Deploy web (beta)" via `upload:beta`) e `deploy-admin.yml` ("Deploy admin (beta)" via `pages:deploy:beta`) enviam apenas ao beta; a produção só muda por ação do dono, pela promoção (`promote.yml` "Promote (produção)" ou `npm run promote:web`, `scripts/ci/promote.mjs`, que também refaz o admin de produção quando ele mudou) ou, só no site, pelo `deploy:emergencia` de `@gabi/web`; `apps/redirect` tem publicação manual isolada; tags `prod/*` são exclusivas do dono (invariante 7) ([ADR 018](docs/architecture/018-ambiente-beta-e-promocao.md)) |

---

## 🚦 Rastreamento e Sincronia de Entregas (Roadmap)

### Modelo de Tracking (Fonte da Verdade)
O acompanhamento vivo e a priorização residem exclusivamente no GitHub do repositório `igorbeduin/gabi.archive`:
- **Issues**: O que falta fazer (backlog ativo e priorizado).
- **Pull Requests**: O que está em implementação ou revisão.
- **Project `gabi.archive`**: Quadro de status Kanban.
- **Operação de Agentes**: Regras e automação detalhadas em [`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md) e [ADR 012](docs/architecture/012-agent-issue-graph.md).
- *Regra*: Sem issue aberta e sem PR aberto, **não há trabalho a puxar**. Não inventar tarefas em arquivos markdown nem manter backlogs paralelos.

### Status Consolidado das Milestones (Fundações Concluídas)
As etapas fundacionais do repositório foram implementadas, auditadas e validadas por suítes de testes automatizados:

- [x] **M1: Ingestão de Contexto e Setup Base** — Estrutura de monorepo, symlinks, sitemap e baseline do projeto.
- [x] **M2: Fundação Frontend** — Setup Astro, variáveis SCSS, viewport lock 100dvh, tipografia híbrida `DynamicTitle`, rotas estáticas base.
- [x] **M3: Qualidade e TDD** — Biome toolchain ([ADR 004](docs/architecture/004-biome-as-toolchain.md)), Vitest unitário e infraestrutura Playwright E2E.
- [x] **M4: Core Features e Telas** — `NavMenu` flutuante, GSAP Home, About, Contato, Acervo horizontal com tooltip, Diretórios com vídeo hover anti-race ([ADR 003](docs/architecture/003-gsap-video-hover-race-conditions.md)), Showcase template ([ADR 005](docs/architecture/005-content-collections-content-layer.md)).
- [x] **M5: Otimização e Performance** — `SeoHead` estrutural, lazy-loading, prefetching de hover, conformidade de acessibilidade (a11y).
- [x] **M6–M8: Auditoria Visual e Refinamentos** — Auditoria item a item contra mockups do Illustrator, alinhamentos de diretórios, eliminação de memory leaks e race conditions em hover.
- [x] **M9: Banco de Mídia R2 e Catálogos** ([ADR 008](docs/architecture/008-media-catalog-and-storage-simulation.md), [ADR 010](docs/architecture/010-r2-media-database.md)) — Substituição de arquivos locais pelo bucket R2, esquemas Zod, manifestos JSON, CLIs de ingestão e reconciliação.
- [x] **M10: SSR Edge Runtime e Admin Monorepo** ([ADR 009](docs/architecture/009-admin-monorepo-and-cloudflare-access.md), [ADR 011](docs/architecture/011-ssr-edge-r2-runtime.md)) — Migração do site para Cloudflare Worker SSR lendo R2 dinamicamente; painel admin no Cloudflare Pages com Cloudflare Access.
- [x] **M11: Suporte Bilíngue e Internacionalização** ([ADR 013](docs/architecture/013-bilingual-database-fields.md), [ADR 014](docs/architecture/014-locale-routing.md)) — Campos traduzíveis no banco (`{ pt, en? }`), rotas `/en/*`, middleware de locale e componente de alternância.
- [x] **M12: Playground de Colagens Interativo** (#34, #35, #36, #196) — Canvas de colagens com bandejas, prancheta com alfinete-estrela, exportação PNG 2000×3000, WebP automático em uploads.
- [x] **M13: Observabilidade e Métricas de Performance** ([ADR 015](docs/architecture/015-observabilidade.md)) — Métricas de back (`GABI_BACKEND` no site e admin), RUM nativo (`GABI_RUM`, `RUM_LIMITER` e `web-vitals` em `/api/rum`) sem PII, painéis Grafana (`observability/`) e baseline Lighthouse (`docs/performance/lighthouse-baseline.md`).
- [x] **M14: Invariantes de Segurança e Proteção de Perímetro** ([ADR 016](docs/architecture/016-invariantes-de-seguranca.md)) — 7 invariantes inegociáveis no `AGENTS.md`, middleware JWT em 100% das rotas admin, proibição estrita de escrita R2 no site, sanitização de HTML/XSS.
- [x] **M15: Automação Agêntica e Guardas de CI** (#100, #164, #174, #176) — Grafo automatizado de issues (`agent:next-issue`, `agent:pretriage`), CI condicional inteligente por plano (`scripts/ci/plan.mjs`) com E2E no job `quality`, checagens de risco e segurança (`agent:risk`, `agent:checks`), qualidade/complexidade (`agent:quality`) e referências (`agent:stale-refs`).
- [x] **M16: Blocos de Texto no Showcase e Refinamentos de UI** ([ADR 017](docs/architecture/017-showcase-text-blocks.md), #348, #369, #417, #475, #627, #628) — Blocos de texto intercalados no Showcase (`ShowcaseTextItem`, limites no schema/PUT, `showcaseSeoDescription`, 503 controlado em documento inválido no R2), Lightbox do Acervo em duas colunas com imagens auxiliares, `/contato` redesenhada e halo/destaque do `NavMenu`/`NavDrawer`.
- [x] **M17: Ambiente Beta, Promoção e Limites Editoriais do Admin** ([ADR 018](docs/architecture/018-ambiente-beta-e-promocao.md), #515, #518, #529, #596, #630) — Detecção `BetaBadge` / `siteEnvOf` com filtro de ambiente nas métricas; virada do CI para o beta (`deploy-web.yml`, `deploy-admin.yml`, `promote.yml`, `promote:web`, `deploy:emergencia`, remoção dos antigos `deploy:web` e `pages:deploy:admin`, de produção direta); tema "Colagem" no admin (#541, `apps/admin/DESIGN.md`) e limites editoriais validados (`packages/catalog/src/db-schemas.ts`).
- [x] **M18: Rolagem Contínua no Showcase, Redesign Figma e Customização no Admin** ([ADR 019](docs/architecture/019-showcase-rolagem-continua.md), #696–#698, #701, #705, #707, #708, #713, #714, #719–#725, #748, #770, #771, #776, #779) — Showcase em rolagem vertical contínua sem GSAP (`ShowcaseCaseNav`, pares `pairWithNext`, texto justificado); Home com estado de abertura → menu (`HomeSection`, `HomeNav`); `NavDrawer` com 6 rótulos + `HomeButton` no canto e flor sempre preenchida via filtro SVG; ícones do canto sem halo (`--case-accent-color`); listagens `Branding` e `Trabalhos` alinhadas à esquerda com `year` e `textColor`; cópias menores WebP (`copies`, `db:copies`); `/contato` com rótulos editáveis até 14 chars e caixinha inline de cópia de e-mail; cores do menu (`colors`) e brilhinhos (`sparkles`) editáveis em `/admin/site`.
- [x] **M19: Migração para Conta Cloudflare da Gabi e Domínio Próprio** ([ADR 020](docs/architecture/020-conta-e-dominio-da-gabi.md), #676, #680, #681, #682, #687) — Centralização dos valores da conta em `packages/catalog/src/cloudflare-account.ts`, migração para a conta da Gabi e domínios próprios (`s2gabbriela.com`, `admin.s2gabbriela.com`, `media.s2gabbriela.com`), cópia verificada do bucket R2 (`db:bucket-copy`, [`docs/deploy/bucket-copy.md`](docs/deploy/bucket-copy.md)) e Worker mínimo de redirecionamento 301 da URL antiga (`apps/redirect`, [`docs/deploy/redirecionamento-301.md`](docs/deploy/redirecionamento-301.md)).

### Histórico e Itens Congelados
- O checklist granular inicial (marcos históricos pré-setembro/2026) encontra-se arquivado e congelado em [`docs/history/milestones-archive.md`](docs/history/milestones-archive.md).

---

## 🗺️ Onde ler o que (Mapa de Documentação)

- **Domínio e Glossário**: [`CONTEXT.md`](CONTEXT.md) e [`docs/agents/domain.md`](docs/agents/domain.md)
- **Decisões de Arquitetura**: [`docs/architecture/`](docs/architecture/) (ADRs 001–020)
- **Segurança e Threat Model**: [ADR 016](docs/architecture/016-invariantes-de-seguranca.md), [`docs/security/threat-model.md`](docs/security/threat-model.md) e [`docs/security/audit-exceptions.json`](docs/security/audit-exceptions.json)
- **Observabilidade, RUM e Performance**: [ADR 015](docs/architecture/015-observabilidade.md), [`observability/README.md`](observability/README.md) e [`docs/performance/lighthouse-baseline.md`](docs/performance/lighthouse-baseline.md)
- **Banco de Mídia no R2**: [ADR 010](docs/architecture/010-r2-media-database.md) e [`docs/deploy/media-database.md`](docs/deploy/media-database.md)
- **Topologia de Deploy, Beta, Domínio e Access**: [`docs/deploy/README.md`](docs/deploy/README.md), [`docs/deploy/valores-da-conta.md`](docs/deploy/valores-da-conta.md), [`docs/deploy/bucket-copy.md`](docs/deploy/bucket-copy.md), [`docs/deploy/redirecionamento-301.md`](docs/deploy/redirecionamento-301.md), [`docs/deploy/cloudflare-access-admin.md`](docs/deploy/cloudflare-access-admin.md), [`docs/deploy/cloudflare-access-web.md`](docs/deploy/cloudflare-access-web.md), [`docs/deploy/site-estatico-pages.md`](docs/deploy/site-estatico-pages.md) (SSG arquivado, #82), [ADR 018](docs/architecture/018-ambiente-beta-e-promocao.md) e [ADR 020](docs/architecture/020-conta-e-dominio-da-gabi.md)
- **Convenções e Regras de Agentes**: [`AGENTS.md`](AGENTS.md)
- **Operação de Backlog, Fila e E2E na Nuvem**: [`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md), [`docs/agents/triage-labels.md`](docs/agents/triage-labels.md), [`docs/agents/next-issue.md`](docs/agents/next-issue.md), [`docs/agents/agent-wake.md`](docs/agents/agent-wake.md) e [`docs/agents/cloud-e2e.md`](docs/agents/cloud-e2e.md)
- **Comandos e Guia de Execução**: [`README.md`](README.md)
- **Referência de Design (Figma da Gabi, telas → rotas)** e **Design do Admin**: [`docs/agents/referencia-de-design.md`](docs/agents/referencia-de-design.md) e [`apps/admin/DESIGN.md`](apps/admin/DESIGN.md)
- **Créditos de Placeholders (histórico)**: [`docs/placeholders-credits.md`](docs/placeholders-credits.md) (o gerador `assets:placeholders` saiu na #66; as imagens `ph-*` não estão no repositório desde 18/08/2026)
- **Specs Históricas**: [`docs/specs/`](docs/specs/) (Milestones 2–6, 9)
- **Arquivo Histórico Congelado**: [`docs/history/milestones-archive.md`](docs/history/milestones-archive.md)
- **Dossiê UX Original (fora do git)**: `~/Projects/gabi.archive/description.md`

---

## 💻 Layout de Trabalho

- **Git Repositório**: `~/Coding/gabi.archive` (checkout principal na `main`; trabalho por issue em worktrees `../gabi.archive-<N>`)
- **Wrapper com Assets Não-Versionados**: `~/Projects/gabi.archive/` (`repo/` é link simbólico para o git)
- **Snapshot da PoC**: branch `poc-structure` (preservada para consulta histórica; não trabalhar nela)
