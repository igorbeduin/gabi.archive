# gabi.archive — Portfólio Digital

Portfólio digital da Gabi, designer gráfica e artista multimídia. É um site estático (SSG no Cloudflare Pages), cujo diferencial está na experiência de navegação: **a viewport é travada em quase todas as telas**, e o avanço entre seções / mídias acontece por captura da intenção de scroll (roda, toque, ponteiro) em vez de rolagem nativa — com exceção do **Acervo** (scroll horizontal finito) e do **Showcase** sob `prefers-reduced-motion` (rolagem nativa vertical).

## Stack

| Camada | Tecnologia | Versão |
| :--- | :--- | :--- |
| Framework | [Astro](https://astro.build) (SSG + Islands + View Transitions) | `^7.1.5` |
| Estilo | Sass/SCSS | `^1.102.0` |
| Animação | GSAP, com o plugin Observer | `^3.15.0` |
| Lint e formatação | Biome | `2.5.6` |
| Testes unitários | Vitest + jsdom | `^4.1.10` |
| Testes E2E | Playwright | `^1.62.1` |
| Checagem de tipos | `astro check` + TypeScript | — |

O porquê de cada escolha está nos ADRs, não aqui. Comece pelo [ADR 001](./docs/architecture/001-frontend-tech-stack-and-ui-architecture.md).

> **Nano Stores** foi removido em 11/08/2026 (item 7.6 / [ADR 006](./docs/architecture/006-nano-stores-status.md)): nunca houve caso de uso; o estado global ficou em `transition:persist` + CustomEvent.

## Pré-requisitos

- **Node.js >= 22.12.0** (exigido pelo Astro 7; fixado em `engines` no `package.json`)
- npm

```bash
npm install
```

### Debug da Home (`PUBLIC_DEBUG` + botão)

O markup do editor (HUD de scroll, dump, controles da colagem) **sempre** vai no bundle. A UI fica oculta até o debug estar ativo.

- **Build / launch:** `PUBLIC_DEBUG=true` define o default ao abrir a Home.
- **Runtime:** botão **Debug** (canto inferior direito) liga/desliga sem reload e persiste em `localStorage` (`gabi-debug=1` ou `0`). Preferência no storage sobrescreve o default do env.

```bash
# Em .env (copie de .env.example) — ou use o launch "gabi.archive: Dev (debug)"
PUBLIC_DEBUG=true
```

Com debug ativo: HUD (`isScrollingUp` / `isScrollingDown`), editor da colagem via **`CollageEditable`** (wrapper Astro + slot + `CollageEditorConfig` JSON — arraste, Save, dump; controles conforme a config de cada item). Com debug off: colagem estática, só o botão Debug permanece.

Detalhes do padrão e presets: [`src/components/ui/CollageEditable/README.md`](./src/components/ui/CollageEditable/README.md).

Após mudar `PUBLIC_DEBUG` no env/launch, **reinicie** `npm run dev` (ou faça `build` de novo). Em produção / Pages, deixe unset ou `false` (o botão ainda pode ativar o editor no cliente).

Para rodar os testes E2E pela primeira vez, instale também os navegadores do Playwright:

```bash
npx playwright install
```

## Comandos

| Comando | O que faz |
| :--- | :--- |
| `npm run dev` | Sobe o servidor de desenvolvimento em `localhost:4321` |
| `npm run build` | Compila o site estático em `dist/` |
| `npm run preview` | Serve o conteúdo de `dist/` — exige um `build` anterior |
| `npm run lint` | Verifica lint e formatação com Biome |
| `npm run lint:fix` | Aplica as correções automáticas do Biome |
| `npm run format` | Só formata, sem checar regras de lint |
| `npm run typecheck` | Roda `astro check` (tipos em `.astro` e `.ts`) |
| `npm test` | Testes unitários com Vitest, em modo watch |
| `npm run test:ui` | Vitest com a interface gráfica |
| `npm run test:e2e` | Testes E2E com Playwright |
| `npm run test:e2e:ui` | Playwright em modo interativo |
| `npm run catalogs:check` | Valida manifestos Archive/Directory (Zod + arquivos / Showcase) |
| `npm run assets:placeholders` | Rebaixa as imagens temporárias de domínio público |
| `npm run assets:optimize` | Copia/converte assets brutos → `public/` (WebP/AVIF); origem via argumento, `GABI_ASSETS_DIR` / `ASSETS_DIR`, ou `~/Projects/gabi.archive/assets` |
| `npm run audit:lighthouse` | Mede Lighthouse (desktop) nas rotas principais e grava `docs/performance/` |
| `npm run pages:dev` | Serve `dist/` via Wrangler Pages (porta 8788); exige `build` anterior |
| `npm run pages:deploy` | Build + deploy no projeto Cloudflare Pages `gabi-archive` |
| `npm run storybook` | Sobe o Storybook em `localhost:6006` |
| `npm run build-storybook` | Gera o build estático do Storybook |

**Storybook:** stories em `src/components/**/*.stories.ts`. Porta padrão `6006`. No VS Code/Cursor: Run and Debug → **Storybook**, **Storybook Browser**, ou o compound **Storybook: Server + Browser** (`.vscode/launch.json`).

**Sobre o E2E:** o Playwright sobe o servidor sozinho, mas via `npm run preview`, que serve o build de produção. Numa máquina limpa, rode `npm run build` antes — sem `dist/`, o servidor não sobe. Projetos: Chromium, Firefox, Mobile Chrome; WebKit / Mobile Safari entram se o host tiver as deps do Playwright (`sudo npx playwright install-deps`), senão são omitidos com aviso.

**Sobre a captura de baseline:** `tests/e2e/capture-baseline.spec.ts` não afirma nada — ele fotografa cada rota em 1024x576 para comparação com o mockup do Illustrator. As imagens caem em `test-results/baseline/`, ou onde `BASELINE_DIR` apontar. É a ferramenta da auditoria visual da [Milestone 6](./docs/specs/milestone-6/M6-01-layout-e-seo.md).

Antes de considerar uma mudança pronta:

```bash
npm run lint && npm run typecheck && npm test -- --run && npm run build && npm run test:e2e
```

## Estrutura de diretórios

```text
/
├── doc/
│   ├── architecture/          # ADRs — decisões de arquitetura e seus porquês
│   ├── deploy/                # Notas Cloudflare Pages (senha / Functions)
│   ├── specs/                 # Tech Specs por milestone (milestone-2 a milestone-6, milestone-9)
│   └── placeholders-credits.md  # Gerado; procedência das imagens temporárias
├── public/                    # Servido como está: fontes, imagens, vídeos, favicons
│   ├── fonts/                 # Aptos, Aptos Display, PF Pixel Script (.woff2)
│   ├── images/                # Imagens do Acervo, da home e de compartilhamento
│   │   └── hover/             # Mídia de fundo dos diretórios (placeholders)
│   └── videos/                # Mídia de fundo em GIF; prévias antigas em videos/hover/
├── scripts/
│   ├── optimize-assets.js     # npm run assets:optimize — brutos → public/
│   ├── lighthouse-baseline.js # npm run audit:lighthouse — CWV baseline
│   ├── fetch-placeholders.js  # npm run assets:placeholders — imagens de domínio público
│   ├── sync-r2.mjs            # npm run assets:r2:sync — upload de assets para Cloudflare R2
│   └── prune-dist-assets.mjs  # npm run dist:prune — remove assets remotos de dist/ no build prod
├── .storybook/                # Storybook (stories em `src/components/**/*.stories.ts`)
├── src/
│   ├── components/
│   │   ├── ui/                # Kit compartilhado (vários parâmetros)
│   │   └── pages-content/     # Miolo de cada rota: Home/Home.astro + components/ locais
│   ├── content/showcase/      # Conteúdo dos Cases, em JSON (ADR 005)
│   ├── content.config.ts      # Schema da coleção (Content Layer API)
│   ├── data/
│   │   ├── placeholders.json  # Legado do script de placeholders (pré-M9)
│   │   └── catalogs/          # Manifestos Archive/Directory (ADR 008 / M9)
│   ├── lib/storage/           # fetchCatalog + resolveMediaUrl (M9; planejado)
│   ├── layouts/Layout.astro   # Casca única: viewport travado, ClientRouter, SEO
│   ├── pages/                 # Cascas de rota: Layout + seção (`index` → `Home`, etc.)
│   └── styles/                # _variables.scss, _typography.scss, global.scss
├── tests/
│   ├── e2e/                   # Playwright
│   └── unit/                  # Vitest
├── functions/                 # Cloudflare Pages Functions (gate de senha)
├── astro.config.mjs
├── biome.json
├── playwright.config.ts
├── vitest.config.ts
├── wrangler.toml              # Projeto Pages `gabi-archive`
└── PROJECT_HUB.md             # Estado do projeto e roadmap por milestone
```

### Dois pontos não óbvios da estrutura

**As variáveis SCSS são injetadas automaticamente.** O `astro.config.mjs` usa `additionalData` para injetar `_variables.scss` e `_typography.scss` em todo bloco `<style lang="scss">`. Ou seja, você usa `$color-accent` em qualquer componente **sem escrever `@use`**. Se adicionar um novo arquivo de tokens, ele precisa entrar nessa configuração.

**Componentes não persistentes precisam limpar GSAP no `astro:before-swap`.** Showcase e Acervo usam listener colocalizado no próprio script (`removeEventListener` no teardown). Detalhes no [AGENTS.md](./AGENTS.md) e no [ADR 002](./docs/architecture/002-component-architecture.md).

## Linguagem Ubíqua

Estes termos têm significado fixo no código e na documentação. O glossário canônico, com o mapeamento para cada componente, está no [`PROJECT_HUB.md`](./PROJECT_HUB.md).

| Termo | O que é |
| :--- | :--- |
| **Case / Project** | Um trabalho de design da Gabi. Componente: `ProjectCard`. |
| **Showcase** | Detalhe de um Case: cada mídia é uma seção de viewport (Observer); rolagem nativa só com reduced-motion. Rota `/showcase/[slug]`. |
| **Archive (Acervo)** | Galeria de experimentos: duas fileiras, scroll horizontal **finito** (sem loop), moldura/tooltip no hover. Rota `/archive`. |
| **Branding** e **Trabalhos** | As duas rotas de listagem de Cases. Diferem pelo alinhamento do texto: Branding à direita, Trabalhos à esquerda. |
| **Directory (Diretório)** | O nome genérico dessas duas rotas de listagem. |
| **Catalog / Manifest** | JSON de listagem (`order` + `items`); keys de storage → URL. Ver ADR 008 / M9. |
| **Floating Nav** | O menu flutuante com ícone de flor. Componentes: `NavMenu` + `NavDrawer`. |
| **Dynamic Title** | Título com a primeira letra em fonte pixelada e o restante na fonte base. Componente: `DynamicTitle`. |
| **Background Player** | A camada de mídia em tela cheia acionada no hover. Componente: `GlobalBackgroundVideo`. |
| **Hover Trigger** | O texto que aciona o Background Player. Componente: `VideoHoverTrigger`. |

## Documentação

- **[`PROJECT_HUB.md`](./PROJECT_HUB.md)** — estado atual, roadmap, glossário e pendências. É a fonte de verdade sobre o que está pronto.
- **[`docs/architecture/`](./docs/architecture/)** — ADRs 001–008. Leia antes de mudar arquitetura. Catálogos de mídia: [ADR 008](./docs/architecture/008-media-catalog-and-storage-simulation.md).
- **[`docs/specs/`](./docs/specs/)** — as Tech Specs, por milestone (incl. [milestone-9](./docs/specs/milestone-9/)). Cada uma tem (ou terá) um bloco **Estado Final** dizendo o que foi realmente implementado.
- **[`AGENTS.md`](./AGENTS.md)** — convenções obrigatórias para quem for trabalhar neste repositório (humano ou agente).
