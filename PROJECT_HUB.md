# Projeto: gabi.archive

Índice de orientação. **Não é backlog.**

## Tracking (fonte de verdade)

O acompanhamento vive no GitHub do repositório `igorbeduin/gabi.archive`:

- Issues: o que falta fazer
- Pull requests: o que está em implementação
- Project `gabi.archive`: quadro de status
- Como agentes devem operar: [`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md)

Sem issue aberta e sem PR aberto, **não há trabalho a puxar**. Não inventar tarefas a partir do arquivo histórico.

O único trabalho que já existia no GitHub na virada do tracking (12/09/2026) era o PR #4 (banco de mídia no R2). Esse banco está descrito no [ADR 010](docs/architecture/010-r2-media-database.md).

## O que é o produto

Portfólio estático da Gabi (`apps/web`) e painel de mídia (`apps/admin`) no mesmo git. Viewport travada; Showcase avança por Observer GSAP; Archive rola na horizontal. Login do painel: Cloudflare Access + Google. Ver [`CONTEXT.md`](CONTEXT.md).

## Onde ler o que

- Domínio e glossário: [`CONTEXT.md`](CONTEXT.md)
- Decisões de arquitetura: [`docs/architecture/`](docs/architecture/) (ADRs 001–016)
- Banco de mídia: [ADR 010](docs/architecture/010-r2-media-database.md) e [`docs/deploy/media-database.md`](docs/deploy/media-database.md)
- Convenções de agente: [`AGENTS.md`](AGENTS.md)
- Comandos e stack: [`README.md`](README.md)
- Specs históricas (M2–M6, M9): [`docs/specs/`](docs/specs/)
- Backlog antigo congelado: [`docs/history/milestones-archive.md`](docs/history/milestones-archive.md)
- Dossiê UX original (fora do git): `~/Projects/gabi.archive/description.md`

## Layout de trabalho

- Git: `~/Coding/gabi.archive` (branch de trabalho: `main`)
- Wrapper com assets não versionados: `~/Projects/gabi.archive/` (`repo/` é symlink para o git)
- Snapshot da PoC: branch `poc-structure` (não trabalhar nela)
