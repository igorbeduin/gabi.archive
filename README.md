# gabi.archive — Portfólio Digital

Portfólio digital da Gabi, designer gráfica e artista multimídia. **npm workspaces**: o site público (`apps/web`) é SSR na borda, um Worker da Cloudflare que lê o banco do R2 a cada requisição (ADR 011); o painel (`apps/admin`) é outro app Astro, num projeto Cloudflare Pages, atrás de Cloudflare Access. O diferencial do portfólio continua sendo a experiência de navegação: **a viewport é travada em quase todas as telas**, e o avanço entre seções / mídias acontece por captura da intenção de scroll (roda, toque, ponteiro) em vez de rolagem nativa — com exceção do **Acervo** (scroll horizontal finito) e do **Showcase** sob `prefers-reduced-motion` (rolagem nativa vertical).

## Stack

| Camada | Tecnologia | Versão |
| :--- | :--- | :--- |
| Framework | [Astro](https://astro.build) (SSR no Worker + Islands + View Transitions) | `^7.4.1` |
| Estilo | Sass/SCSS | `^1.102.0` |
| Animação | GSAP, com o plugin Observer | `^3.15.0` |
| Lint e formatação | Biome | `2.5.6` |
| Testes unitários | Vitest + jsdom | `^4.1.10` |
| Testes E2E | Playwright | `^1.62.1` |
| Checagem de tipos | `astro check` + TypeScript | — |

O porquê de cada escolha está nos ADRs, não aqui. Comece pelo [ADR 001](./docs/architecture/001-frontend-tech-stack-and-ui-architecture.md). Isolamento público/admin: [ADR 009](./docs/architecture/009-admin-monorepo-and-cloudflare-access.md).

> **Nano Stores** foi removido em 11/08/2026 (item 7.6 / [ADR 006](./docs/architecture/006-nano-stores-status.md)): nunca houve caso de uso; o estado global ficou em `transition:persist` + CustomEvent.

## Pré-requisitos

- **Node.js >= 22.22.0** (exigido pelo Astro 7.4; `engines` no `package.json`; CI e deploy usam o `.node-version`, 24.18)
- npm

```bash
npm install
```

### Debug da Home (`PUBLIC_DEBUG` + botão)

O markup do editor (HUD de scroll, dump, controles da colagem) **sempre** vai no bundle. A UI fica oculta até o debug estar ativo.

- **Build / launch:** `PUBLIC_DEBUG=true` define o default ao abrir a Home.
- **Runtime:** botão **Debug** (canto inferior direito) liga/desliga sem reload e persiste em `localStorage` (`gabi-debug=1` ou `0`). Preferência no storage sobrescreve o default do env.
- **Produção:** sem `PUBLIC_DEBUG`, o botão nasce oculto para visitantes. Abra `/?debug=1` para liberá-lo (e ligar o debug) neste navegador; `/?debug=0` apaga a preferência e esconde de novo. Quem já tem `gabi-debug` no `localStorage` continua vendo o botão. Em `npm run dev` ele aparece sempre.

```bash
# Em .env (copie de .env.example) — ou use o launch "gabi.archive: Dev (debug)"
PUBLIC_DEBUG=true
```

Com debug ativo: HUD (`isScrollingUp` / `isScrollingDown`), editor da colagem via **`CollageEditable`** (wrapper Astro + slot + `CollageEditorConfig` JSON — arraste, Save, dump; controles conforme a config de cada item). Com debug off: colagem estática, só o botão Debug permanece (quando liberado — ver acima).

Detalhes do padrão e presets: [`apps/web/src/components/ui/CollageEditable/README.md`](./apps/web/src/components/ui/CollageEditable/README.md).

Após mudar `PUBLIC_DEBUG` no env/launch, **reinicie** `npm run dev` (ou faça `build` de novo). Em produção, deixe unset ou `false` (o botão fica oculto; `/?debug=1` libera o editor no cliente).

Para rodar os testes E2E pela primeira vez, instale também os navegadores do Playwright:

```bash
npx playwright install
```

## Comandos

Na **raiz** do repositório (workspaces). `npm run dev` sobe o portfólio.

| Comando | O que faz |
| :--- | :--- |
| `npm run dev:web` | Portfólio em `localhost:4321` |
| `npm run dev:admin` | Painel em `localhost:4322` (sem Access) |
| `npm run dev:all` | Portfólio e painel juntos, com saída prefixada (`[web]`, `[admin]`); Ctrl+C encerra os dois |
| `npm run build:web` / `build:admin` | Compila `apps/web/dist` ou `apps/admin/dist` |
| `npm run preview` | Serve o dist do web — exige `build:web` anterior |
| `npm run lint` | Verifica lint e formatação com Biome |
| `npm run lint:fix` | Aplica as correções automáticas do Biome |
| `npm run format` | Só formata, sem checar regras de lint |
| `npm run typecheck` | `astro check` / `tsc` em cada workspace |
| `npm test` | Vitest em todos os workspaces que tiverem o script |
| `npm run test:e2e` | Playwright do portfólio (`apps/web`) |
| `npm run test:e2e:admin` | Playwright do painel (`apps/admin`) |
| `npm run test:dev-all` | Confere que `dev:all` sobe as duas portas e que o Ctrl+C libera as duas (manual, fora do CI) |
| `npm run catalogs:check` | Apelido de `db:check`: valida o banco de mídia |
| `npm run storybook` | Storybook do web em `localhost:6006` |
| `npm run promote:web -- <sha>` | Só o dono: promove para a produção a versão que o beta serviu (ADR 018; `docs/deploy/README.md`, `/promover`) |

Scripts só do site (`audit:lighthouse`, `build:production`, `test:e2e:ui`) ficam em `@gabi/web`: `npm run audit:lighthouse -w @gabi/web`, etc. Mídia de conteúdo (Acervo, cases, hover, colagens, vídeos) mora só no R2; `apps/web/public` guarda apenas os assets estáticos da interface (ícones, fontes, GIFs da Home).

**Storybook:** stories em `apps/web/src/components/**/*.stories.ts`. Porta padrão `6006`.

**Sobre o E2E público:** o Playwright sobe o servidor via `npm run preview` no web. Numa máquina limpa, rode `npm run build:web` antes. Há um spec que afirma `GET /admin` → **404**.

Antes de considerar uma mudança pronta:

```bash
npm run lint && npm run typecheck && npm test && npm run build:web && npm run build:admin && npm run test:e2e
```

## Estrutura de diretórios

```text
/
├── apps/web/                  # @gabi/web — portfólio público
│   ├── public/
│   ├── src/                   # páginas, kit GSAP, Showcase
│   ├── tests/
│   └── wrangler.jsonc         # Worker gabi-archive (R2 só leitura)
├── apps/admin/                # @gabi/admin — painel
│   ├── functions/             # upload/delete media + PUT catalogs/showcase
│   ├── src/pages/admin/       # rotas permanecem /admin/...
│   └── wrangler.toml          # Pages gabi-archive-admin + R2_BUCKET
├── apps/redirect/             # @gabi/redirect — 301 do endereço antigo (#682), publicado só pelo dono
├── packages/catalog/          # Zod, fetchCatalog, manifests JSON
├── packages/styles/           # _variables.scss, _typography.scss
├── docs/
│   ├── agents/                 # tracker, triage labels, domain docs
│   ├── architecture/          # ADRs 001–019
│   ├── deploy/                # Access/Google (beta e versões do web + admin), banco de mídia
│   ├── history/                # backlog antigo congelado
│   └── specs/
├── package.json               # workspaces apps/* packages/*
└── PROJECT_HUB.md
```

Apps: [`apps/web/README.md`](./apps/web/README.md), [`apps/admin/README.md`](./apps/admin/README.md). Deploy Access: [`docs/deploy/cloudflare-access-admin.md`](./docs/deploy/cloudflare-access-admin.md).

### Dois pontos não óbvios da estrutura

**Tokens SCSS com `@use` explícito no site.** Em `apps/web`, toda folha que usa um token começa com `@use '@gabi/styles' as *;` (`packages/styles/_index.scss`, #185): o Storybook compila sem o `vite.css` do `astro.config.mjs`, e o `additionalData` não chegava lá. O admin ainda injeta os tokens via `additionalData`. Um arquivo novo de tokens entra no `_index.scss` (e no `additionalData` do admin).

**Componentes não persistentes precisam limpar GSAP no `astro:before-swap`.** Showcase e Acervo usam listener colocalizado no próprio script (`removeEventListener` no teardown). Detalhes no [AGENTS.md](./AGENTS.md) e no [ADR 002](./docs/architecture/002-component-architecture.md).

## Linguagem Ubíqua

Estes termos têm significado fixo no código e na documentação. O glossário canônico está no [`CONTEXT.md`](./CONTEXT.md).

| Termo | O que é |
| :--- | :--- |
| **Case / Project** | Um trabalho de design da Gabi. Componente: `ProjectCard`. |
| **Showcase** | Detalhe de um Case: mídias e textos numa coluna de rolagem nativa e contínua, cada mídia com a largura toda, sem corte (ADR 019). Rota `/showcase/[slug]`. |
| **Archive (Acervo)** | Galeria de experimentos: duas fileiras, scroll horizontal **finito** (sem loop), moldura/tooltip no hover. Rota `/archive`. |
| **Branding** e **Trabalhos** | As duas rotas de listagem de Cases. Diferem pelo alinhamento do texto: Branding à direita, Trabalhos à esquerda. |
| **Directory (Diretório)** | O nome genérico dessas duas rotas de listagem. |
| **Catalog / Manifest** | JSON de listagem (`order` + `items`); keys de storage → URL. Ver ADR 008 / M9. |
| **Floating Nav** | O menu flutuante com ícone de flor. Componentes: `NavMenu` + `NavDrawer`. |
| **Dynamic Title** | Título com a primeira letra em fonte pixelada e o restante na fonte base. Componente: `DynamicTitle`. |
| **Background Player** | A camada de mídia em tela cheia acionada no hover. Componente: `GlobalBackgroundVideo`. |
| **Hover Trigger** | O texto que aciona o Background Player. Componente: `VideoHoverTrigger`. |

## Documentação

- **[`PROJECT_HUB.md`](./PROJECT_HUB.md)** — índice (não é backlog).
- **[`CONTEXT.md`](./CONTEXT.md)** — domínio e glossário.
- **GitHub Issues / Project** — o que falta fazer. Ver [`docs/agents/issue-tracker.md`](./docs/agents/issue-tracker.md).
- **[`docs/history/milestones-archive.md`](./docs/history/milestones-archive.md)** — roadmap antigo congelado.
- **[`docs/architecture/`](./docs/architecture/)** — ADRs 001–019. Leia antes de mudar arquitetura. Catálogos: [ADR 008](./docs/architecture/008-media-catalog-and-storage-simulation.md). Dois apps / Access: [ADR 009](./docs/architecture/009-admin-monorepo-and-cloudflare-access.md).
- **[`docs/specs/`](./docs/specs/)** — as Tech Specs, por milestone (incl. [milestone-9](./docs/specs/milestone-9/)). Cada uma tem (ou terá) um bloco **Estado Final** dizendo o que foi realmente implementado.
- **[`AGENTS.md`](./AGENTS.md)** — convenções obrigatórias para quem for trabalhar neste repositório (humano ou agente).
