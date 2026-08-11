# Milestone 9 — Visão geral: Media Catalog & Storage Simulation

> Planejamento de arquitetura (11/08/2026). Implementação: `project-developer`. Decisão: [ADR 008](../../architecture/008-media-catalog-and-storage-simulation.md).

## Objetivo

Simular que Archive, Branding e Trabalhos obtêm listagens de um **storage remoto** (estilo Cloudflare R2/CDN), **sem** chamar APIs Cloudflare ainda. A designer passa a inserir/remover/reordenar só editando **manifestos JSON** (`order` + `items`), sem tocar em páginas Astro.

## Por que esta milestone (e não só o item 7.33)

O item **7.33** era uma pendência aberta (“só mock ou origem remota real?”). A ADR 008 **fechou a decisão**: mock com contratos + fetch async no **build**. A M9 é o checklist técnico de implementação dessa decisão.

## Escopo

| Inclui | Não inclui |
| :--- | :--- |
| Schemas Zod Archive + Directory | Upload UI / CMS / auth |
| `src/lib/storage` + manifestos em `src/data/catalogs/` | Integração R2/Wrangler real |
| Refator das 3 páginas de listagem | Mudar Content Layer do Showcase (só link por `slug`) |
| Docs de ops da designer + testes de contrato | Decisão GIF vs MP4 (7.7) |
| Migração a partir de `placeholders.json` / literais | Limpeza de órfãos (7.8) |

## Specs

| Spec | Entrega |
| :--- | :--- |
| **[M9-01](./M9-01-contracts-and-mock-client.md)** | Contratos, mock client, materialização, critérios de aceite |
| **[M9-02](./M9-02-page-migration-and-designer-ops.md)** | Migração das páginas, workflow da designer, script de check |

## Ordem sugerida para o `project-developer`

1. M9-01 (schemas + fetch + testes unitários Red/Green).
2. Manifestos iniciais populados com o estado atual do site.
3. M9-02 (páginas + preload + docs AGENTS/README já esboçados pelo architect).
4. Ajuste opcional do `fetch-placeholders.js` para emitir manifesto Archive.
5. Suíte completa: `lint`, `typecheck`, `test`, `build`, `test:e2e`.

## Aceite da milestone

- [ ] Nenhuma das três páginas contém array literal de projetos nem filtro ad hoc de `placeholders.json`.
- [ ] Reordenar um Case no Branding = editar só `order` em `branding.manifest.json` + rebuild.
- [ ] `fetchCatalog` é `async` e o ponto único de troca para URL remota de manifesto.
- [ ] ADR 008 “Estado da Implementação” atualizado para Implementada / Parcial conforme o código.
