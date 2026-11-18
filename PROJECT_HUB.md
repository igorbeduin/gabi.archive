# Projeto: gabi.archive

Painel de controle central e índice de orientação do repositório. **Não é backlog.**

## 🎯 Visão Geral (O que é o produto)

Portfólio digital da Gabi, designer gráfica e artista multimídia. O projeto é estruturado como monorepo com dois apps principais e pacotes compartilhados:

- **Site Público (`apps/web`)**: Renderizado dinamicamente por requisição via SSR edge em um Cloudflare Worker (`gabi-archive`, [ADR 011](docs/architecture/011-ssr-edge-r2-runtime.md)), lendo o banco de dados diretamente do Cloudflare R2.
- **Painel Administrativo (`apps/admin`)**: Aplicação Astro no Cloudflare Pages (`gabi-archive-admin`), isolada do público e protegida por Cloudflare Access com login Google ([ADR 009](docs/architecture/009-admin-monorepo-and-cloudflare-access.md)) e validação estrita de JWT via middleware ([ADR 016](docs/architecture/016-invariantes-de-seguranca.md)).
- **Catálogo e Mídia (`packages/catalog`)**: Biblioteca central com contratos Zod para validação rigorosa dos manifests, rotinas de ingestão (`db:ingest`) e de reserva do dono para consertar um documento no bucket (`db:pull` baixa para uma cópia fora do git, `db:push` publica um documento dela; #476).
- **Design Tokens (`packages/styles`)**: Sistema compartilhado de estilos e tokens Sass/SCSS (`_variables.scss`, `_typography.scss`).

### Mecânicas de Experiência e Interação
- **Viewport Travada**: `100vw` × `100dvh` (`overflow: hidden`) em quase todas as telas, sem scroll nativo convencional.
- **GSAP Observer**: Captura a intenção de rolagem (wheel, touch, pointer) para avançar seções no **Showcase** e para scroll horizontal finito no **Acervo (Archive)**. Com `prefers-reduced-motion`, a rolagem degrada graciosamente para o comportamento nativo.
- **Transições SPA**: Navegação fluida com Astro View Transitions (`ClientRouter`), com ciclo de vida rigoroso para destruição de instâncias GSAP e ouvintes de eventos (`astro:before-swap`).
- **Suporte Bilíngue (i18n)**: Roteamento com suporte nativo a Português (padrão na raiz) e Inglês (`/en/*`, [ADR 014](docs/architecture/014-locale-routing.md)), além de campos traduzíveis no banco ([ADR 013](docs/architecture/013-bilingual-database-fields.md)).
- **Playground de Colagens (`/colagens`)**: Espaço interativo de manipulação livre de peças recortadas (drag, rotate, resize) sobre prancheta 2:3, com exportação para PNG 2000×3000.
- **Música Global (`MusicPlayer`)**: Player de áudio persistente entre transições de tela com playlist gerenciada no admin.
- **Fonte Única de Conteúdo**: O Cloudflare R2 (`gabi-archive-media`) é a única fonte da verdade para mídias e banco JSON ([ADR 010](docs/architecture/010-r2-media-database.md)). O site público opera em modo estritamente somente-leitura.

---

## 🏗️ Stack e Notas Técnicas

| Camada | Tecnologia | Detalhes e Decisões |
| :--- | :--- | :--- |
| **Monorepo / Core** | npm workspaces | Node.js >= 22.22.0 (`.node-version`: 24.18) |
| **Framework Web** | Astro 7.4 | SSR edge no Cloudflare Workers (`@astrojs/cloudflare`), View Transitions |
| **Painel Admin** | Astro + Pages Functions | CRUD de mídia e catálogos, controle de concorrência com ETags / `documentVersion` |
| **Estilos** | Sass/SCSS | Tokens compartilhados em `packages/styles`, `@use '@gabi/styles' as *;` explícito |
| **Animação** | GSAP 3.15 + Observer | Transições de viewport, hover com background player, lifecycle com cleanup |
| **Storage & Banco** | Cloudflare R2 | Bucket `gabi-archive-media` (prefixo `catalogs/` e mídias otimizadas WebP/AVIF) |
| **Autenticação** | Cloudflare Access + Google | Middleware no admin (`_middleware.ts`) com verificação criptográfica de JWT |
| **Observabilidade** | Cloudflare Workers Analytics Engine | RUM nativo (`GABI_BACKEND`) capturando Core Web Vitals e erros sem PII ([ADR 015](docs/architecture/015-observabilidade.md)) |
| **Segurança** | 7 Invariantes Inegociáveis | Regras de ouro travadas no `AGENTS.md` e no Threat Model ([ADR 016](docs/architecture/016-invariantes-de-seguranca.md)) |
| **Linters e Testes** | Biome, Vitest, Playwright | Biome como linter/formatador único; Vitest unitário; Playwright E2E com fixture local |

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
- [x] **M13: Observabilidade e Métricas de Performance** ([ADR 015](docs/architecture/015-observabilidade.md)) — RUM nativo via Cloudflare Workers Analytics Engine (`GABI_BACKEND`), métricas Core Web Vitals e beacon de erros.
- [x] **M14: Invariantes de Segurança e Proteção de Perímetro** ([ADR 016](docs/architecture/016-invariantes-de-seguranca.md)) — 7 invariantes inegociáveis no `AGENTS.md`, middleware JWT em 100% das rotas admin, proibição estrita de escrita R2 no site, sanitização de HTML/XSS.
- [x] **M15: Automação Agêntica e Guardas de CI** (#100, #164, #174, #176) — Grafo automatizado de issues (`agent:next-issue`), CI condicional inteligente por plano, checagem de risco (`agent:risk`) e qualidade (`agent:quality`).

### Histórico e Itens Congelados
- O checklist granular inicial (marcos históricos pré-setembro/2026) encontra-se arquivado e congelado em [`docs/history/milestones-archive.md`](docs/history/milestones-archive.md).

---

## 🗺️ Onde ler o que (Mapa de Documentação)

- **Domínio e Glossário**: [`CONTEXT.md`](CONTEXT.md) e [`docs/agents/domain.md`](docs/agents/domain.md)
- **Decisões de Arquitetura**: [`docs/architecture/`](docs/architecture/) (ADRs 001–017)
- **Segurança e Threat Model**: [ADR 016](docs/architecture/016-invariantes-de-seguranca.md) e [`docs/security/threat-model.md`](docs/security/threat-model.md)
- **Observabilidade e RUM**: [ADR 015](docs/architecture/015-observabilidade.md) e [`docs/performance/`](docs/performance/)
- **Banco de Mídia no R2**: [ADR 010](docs/architecture/010-r2-media-database.md) e [`docs/deploy/media-database.md`](docs/deploy/media-database.md)
- **Topologia de Deploy e Access**: [`docs/deploy/README.md`](docs/deploy/README.md), [`docs/deploy/cloudflare-access-admin.md`](docs/deploy/cloudflare-access-admin.md) e [`docs/deploy/cloudflare-access-web.md`](docs/deploy/cloudflare-access-web.md)
- **Convenções e Regras de Agentes**: [`AGENTS.md`](AGENTS.md)
- **Operação de Backlog e Labels**: [`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md) e [`docs/agents/triage-labels.md`](docs/agents/triage-labels.md)
- **Comandos e Guia de Execução**: [`README.md`](README.md)
- **Referência de Design (Figma da Gabi, telas → rotas)**: [`docs/agents/referencia-de-design.md`](docs/agents/referencia-de-design.md)
- **Specs Históricas**: [`docs/specs/`](docs/specs/) (Milestones 2–6, 9)
- **Arquivo Histórico Congelado**: [`docs/history/milestones-archive.md`](docs/history/milestones-archive.md)
- **Dossiê UX Original (fora do git)**: `~/Projects/gabi.archive/description.md`

---

## 💻 Layout de Trabalho

- **Git Repositório**: `~/Coding/gabi.archive` (branch de trabalho: `main`)
- **Wrapper com Assets Não-Versionados**: `~/Projects/gabi.archive/` (`repo/` é link simbólico para o git)
- **Snapshot da PoC**: branch `poc-structure` (preservada para consulta histórica; não trabalhar nela)
