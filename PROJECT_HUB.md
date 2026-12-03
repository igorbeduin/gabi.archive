# Projeto: gabi.archive

Painel de controle central e índice de orientação do repositório. **Não é backlog.**

## 🎯 Visão Geral (O que é o produto)

Portfólio digital da Gabi, designer gráfica e artista multimídia. O projeto é estruturado como monorepo com dois apps principais e pacotes compartilhados:

- **Site Público (`apps/web`)**: Renderizado dinamicamente por requisição via SSR edge em um Cloudflare Worker (`gabi-archive`, [ADR 011](docs/architecture/011-ssr-edge-r2-runtime.md)), lendo o banco de dados diretamente do Cloudflare R2. Conta com detecção de ambiente beta (`BetaBadge` / `siteEnvOf`) e fluxo completo de beta e promoção ([ADR 018](docs/architecture/018-ambiente-beta-e-promocao.md)): o CI envia apenas ao alias `beta`, e a produção só muda por ação do dono, pela promoção ou, só no site, pelo `deploy:emergencia`. A produção (`https://gabi-archive.beduinigor.workers.dev`) é pública desde o lançamento, em 27/11/2026 (#521); o beta e as URLs de versão (`*-gabi-archive.beduinigor.workers.dev`) continuam atrás do Access. A origem anunciada (canonical, `og:url`, sitemap) é a `DEFAULT_SITE_ORIGIN` de `apps/web/src/lib/site-origin.ts` (#653), até o domínio próprio (#97).
- **Painel Administrativo (`apps/admin`)**: Aplicação Astro no Cloudflare Pages (`gabi-archive-admin`), isolada do público e protegida por Cloudflare Access com login Google ([ADR 009](docs/architecture/009-admin-monorepo-and-cloudflare-access.md)) e validação estrita de JWT via middleware ([ADR 016](docs/architecture/016-invariantes-de-seguranca.md)). Possui tema visual "Colagem" alinhado ao site ([`apps/admin/DESIGN.md`](apps/admin/DESIGN.md)) e beta na branch `beta` do mesmo projeto Pages (`beta.gabi-archive-admin.pages.dev`, #518), também atrás do Access.
- **Catálogo e Mídia (`packages/catalog`)**: Biblioteca central com contratos Zod para validação rigorosa dos manifests, rotinas de ingestão e manutenção (`db:ingest`, `db:reindex`, `db:check`, `db:migrate-locales`) e comandos de reserva do dono para consertar um documento no bucket (`db:pull` baixa para uma cópia fora do git, `db:push` publica um documento dela; #476).
- **Design Tokens (`packages/styles`)**: Sistema compartilhado de estilos e tokens Sass/SCSS (`_index.scss`, `_variables.scss`, `_typography.scss`, `_mixins.scss`, `_type-tokens.scss`, `_figma-frame.scss`).

### Mecânicas de Experiência e Interação
- **Viewport Travada**: `100vw` × `100dvh` (`overflow: hidden`) em quase todas as telas, sem scroll nativo convencional.
- **GSAP Observer e Showcase**: O `Observer` do GSAP captura a intenção de rolagem (wheel, touch, pointer) para o scroll horizontal finito do **Acervo (Archive)**; com `prefers-reduced-motion`, ele cai em rolagem nativa. O **Showcase** é uma coluna de rolagem vertical nativa e contínua, sem GSAP ([ADR 019](docs/architecture/019-showcase-rolagem-continua.md)), com **blocos de texto intercalados** (`ShowcaseTextItem`, [ADR 017](docs/architecture/017-showcase-text-blocks.md)) entre as mídias.
- **Acervo e Lightbox**: Galeria horizontal com visualização ampliada em **Lightbox** de duas colunas (`ArchiveLightbox`: imagem principal + imagens auxiliares e caixa de descrição).
- **Transições SPA**: Navegação fluida com Astro View Transitions (`ClientRouter`), com ciclo de vida rigoroso para destruição de instâncias GSAP e ouvintes de eventos (`astro:before-swap`).
- **Suporte Bilíngue (i18n)**: Roteamento com suporte nativo a Português (padrão na raiz) e Inglês (`/en/*`, [ADR 014](docs/architecture/014-locale-routing.md)), além de campos traduzíveis no banco ([ADR 013](docs/architecture/013-bilingual-database-fields.md)).
- **Playground de Colagens (`/colagens`)**: Espaço interativo de manipulação livre de peças recortadas (drag, rotate, resize) sobre prancheta 2:3, com exportação para PNG 2000×3000.
- **Contato (`/contato`)**: Página com composição girada e em diagonal alinhada ao portfólio, alimentada por `site.json` (sem botão flutuante), com limites editoriais validados no admin (`packages/catalog/src/db-schemas.ts`; #630).
- **Navegação Flutuante (`NavMenu` / `NavDrawer`)**: Flor-gatilho com variante pela cor da página (rosa preenchida ou contorno) e drawer de sete rótulos (`Home`, `About me`, `Archive`, `Colagens`, `Branding`, `Trabalhos / Selecionados`, `Contato`), em linha acima de `$nav-drawer-row-min` (1180 px) e em coluna até ele, tablets inclusive; o halo dos rótulos segue a cor da página, e o item da rota atual tem halo de destaque e fica 120% maior (#628).
- **Halos e Hover**: O `HaloTitle` desenha o halo por filtro ao vivo; nos títulos das listas, uma vez só num canvas (`data-halo-static`, #649). O contraste do voltar sobre a mídia do hover é medido num `ImageBitmap` decodificado fora do thread principal (`apps/web/src/lib/hover-luminance.ts`, #656).
- **Música Global (`MusicPlayer`)**: Player de áudio persistente entre transições de tela com playlist gerenciada no admin.
- **Fonte Única de Conteúdo**: O Cloudflare R2 (`gabi-archive-media`) é a única fonte da verdade para mídias e banco JSON ([ADR 010](docs/architecture/010-r2-media-database.md)). O site público opera em modo estritamente somente-leitura.

---

## 🏗️ Stack e Notas Técnicas

| Camada | Tecnologia | Detalhes e Decisões |
| :--- | :--- | :--- |
| **Monorepo / Core** | npm workspaces | Node.js >= 22.22.0 (`.node-version`: `24.18.0`) |
| **Framework Web** | Astro 7.4 | SSR edge no Cloudflare Workers (`@astrojs/cloudflare`), View Transitions |
| **Painel Admin** | Astro + Pages Functions | CRUD de mídia, catálogos, `site.json`, `/admin/music`, `/admin/colagens` e `/admin/limpeza`; concorrência com ETags / `documentVersion`; limites editoriais (`ABOUT_CLIENTS_MAX = 42`, `CONTACT_LINKS_MAX = 9`, `CONTACT_LINKS_MAX_INSTAGRAMS = 7`, `CONTACT_SITE_LABEL_MAX = 9`, em `packages/catalog/src/db-schemas.ts`) |
| **Estilos** | Sass/SCSS | Tokens em `packages/styles`; `@use '@gabi/styles' as *;` explícito no site (`apps/web`) e `additionalData` no admin |
| **Animação** | GSAP 3.15 + Observer | Transições de viewport, hover com background player, lifecycle com cleanup |
| **Storage & Banco** | Cloudflare R2 | Bucket `gabi-archive-media` (prefixo `catalogs/` e mídias otimizadas WebP/AVIF) |
| **Autenticação** | Cloudflare Access + Google | Middleware no admin (`_middleware.ts`) com verificação criptográfica de JWT; produção do site pública desde 27/11/2026; admin, beta e URLs de versão sempre atrás do Access ([ADR 018](docs/architecture/018-ambiente-beta-e-promocao.md), [`docs/deploy/cloudflare-access-web.md`](docs/deploy/cloudflare-access-web.md)) |
| **Observabilidade** | Cloudflare Workers Analytics Engine | Métricas de back (`GABI_BACKEND` no site e admin) e RUM nativo (`GABI_RUM` + `web-vitals` + `RUM_LIMITER` em `/api/rum`) sem PII, com marcação `beta`/`production` (`siteEnvOf`) e filtro de produção no painel Grafana ([`observability/grafana/gabi.json`](observability/grafana/gabi.json), [ADR 015](docs/architecture/015-observabilidade.md)) |
| **Segurança** | 7 Invariantes Inegociáveis | Regras de ouro travadas no `AGENTS.md`, Threat Model ([ADR 016](docs/architecture/016-invariantes-de-seguranca.md)) e registro de exceções temporárias do `npm audit` em `docs/security/audit-exceptions.json` (invariante 6) |
| **Linters, Qualidade e Testes** | Biome, Vitest, Playwright, `node --test`, Storybook, Lighthouse | Biome único (lint/format); Vitest e `node --test` / `tsx --test` unitários; Playwright E2E com fixture local e `@axe-core/playwright`; Storybook 10 (`build-storybook`); baseline Lighthouse |
| **Deploy e Promoção** | GitHub Actions + Wrangler | `deploy-web.yml` ("Deploy web (beta)" via `upload:beta`) e `deploy-admin.yml` ("Deploy admin (beta)" via `pages:deploy:beta`) enviam apenas ao beta; a produção só muda por ação do dono, pela promoção (`promote.yml` "Promote (produção)" ou `npm run promote:web`, `scripts/ci/promote.mjs`, que também refaz o admin de produção quando ele mudou) ou, só no site, pelo `deploy:emergencia` de `@gabi/web`; os três são só do dono, assim como as tags `prod/*` (invariante 7) ([ADR 018](docs/architecture/018-ambiente-beta-e-promocao.md)) |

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
- [x] **M16: Blocos de Texto no Showcase e Refinamentos de UI** ([ADR 017](docs/architecture/017-showcase-text-blocks.md), #348, #369, #371, #417, #475, #627, #628) — Blocos de texto intercalados no Showcase (`ShowcaseTextItem`, limites no schema/PUT, rolagem nativa + teclado, `showcaseSeoDescription`, 503 controlado em documento inválido no R2), Lightbox do Acervo em duas colunas com imagens auxiliares, `/contato` redesenhada e halo/destaque do `NavMenu`/`NavDrawer`.
- [x] **M17: Ambiente Beta, Promoção e Limites Editoriais do Admin** ([ADR 018](docs/architecture/018-ambiente-beta-e-promocao.md), #515, #518, #529, #596, #630) — Detecção `BetaBadge` / `siteEnvOf` com filtro de ambiente nas métricas; virada do CI para o beta (`deploy-web.yml`, `deploy-admin.yml`, `promote.yml`, `promote:web`, `deploy:emergencia`, remoção dos antigos `deploy:web` e `pages:deploy:admin`, de produção direta); tema "Colagem" no admin (#541, `apps/admin/DESIGN.md`) e limites editoriais validados (`packages/catalog/src/db-schemas.ts`).

### Histórico e Itens Congelados
- O checklist granular inicial (marcos históricos pré-setembro/2026) encontra-se arquivado e congelado em [`docs/history/milestones-archive.md`](docs/history/milestones-archive.md).

---

## 🗺️ Onde ler o que (Mapa de Documentação)

- **Domínio e Glossário**: [`CONTEXT.md`](CONTEXT.md) e [`docs/agents/domain.md`](docs/agents/domain.md)
- **Decisões de Arquitetura**: [`docs/architecture/`](docs/architecture/) (ADRs 001–019)
- **Segurança e Threat Model**: [ADR 016](docs/architecture/016-invariantes-de-seguranca.md), [`docs/security/threat-model.md`](docs/security/threat-model.md) e [`docs/security/audit-exceptions.json`](docs/security/audit-exceptions.json)
- **Observabilidade, RUM e Performance**: [ADR 015](docs/architecture/015-observabilidade.md), [`observability/README.md`](observability/README.md) e [`docs/performance/lighthouse-baseline.md`](docs/performance/lighthouse-baseline.md)
- **Banco de Mídia no R2**: [ADR 010](docs/architecture/010-r2-media-database.md) e [`docs/deploy/media-database.md`](docs/deploy/media-database.md)
- **Topologia de Deploy, Beta e Access**: [`docs/deploy/README.md`](docs/deploy/README.md), [`docs/deploy/cloudflare-access-admin.md`](docs/deploy/cloudflare-access-admin.md), [`docs/deploy/cloudflare-access-web.md`](docs/deploy/cloudflare-access-web.md), [`docs/deploy/site-estatico-pages.md`](docs/deploy/site-estatico-pages.md) (SSG arquivado, #82) e [ADR 018](docs/architecture/018-ambiente-beta-e-promocao.md)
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
