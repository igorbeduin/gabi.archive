# Instruções para agentes — gabi.archive

Este arquivo vale para qualquer agente ou pessoa que edite este repositório. `CLAUDE.md` é um **link simbólico versionado** apontando para este arquivo — os dois estão sempre em sincronia por construção. Edite `AGENTS.md`; nunca substitua `CLAUDE.md` por um arquivo comum.

## O que é este projeto

Portfólio estático de uma designer (`apps/web`) e um painel de mídia separado (`apps/admin`), no mesmo git. Sem backend próprio: o login do painel é **Cloudflare Access + Google** na origem `gabi-archive-admin.pages.dev`, não código Astro. A experiência do site público depende de duas coisas frágeis e fáceis de quebrar sem perceber:

1. **A viewport é travada** (`100vw` × `100dvh`, `overflow: hidden`). A navegação por intenção de scroll usa o `Observer` do GSAP: no **Showcase**, entre seções de mídia; no **Acervo**, para scroll horizontal **finito** (sem loop). Com `prefers-reduced-motion`, Showcase e Acervo caem em rolagem nativa.
2. **A navegação usa View Transitions** (`ClientRouter`). A página não recarrega, então **instâncias de GSAP e listeners sobrevivem à troca de rota se não forem destruídos**.

Antes de mexer em qualquer coisa relacionada a animação, mídia ou navegação, leia o [ADR 002](./docs/architecture/002-component-architecture.md) e o [ADR 003](./docs/architecture/003-gsap-video-hover-race-conditions.md).

## Variáveis de ambiente (build)

| Variável | Default | Efeito |
| :--- | :--- | :--- |
| `PUBLIC_DEBUG` | off (`false` / unset) | Default de build para o debug da Home (HUD + editor da colagem via `CollageEditable`). Em runtime o botão **Debug** (canto inferior direito) liga/desliga e persiste em `localStorage` (`gabi-debug`). Em produção deixe desligado. |

Defina em `.env` (ver `.env.example`) ou nos launches `gabi.archive: Dev` / `gabi.archive: Dev (debug)`. Após mudar o env, **reinicie** `npm run dev` / novo `build`. Não use `.dev.vars` para isso — esse arquivo é só para o gate Wrangler (`CFP_PASSWORD`).

## Comandos

Use os scripts do `package.json` **na raiz**. **Não invente comandos.**

```bash
npm run dev:web     # portfólio em localhost:4321
npm run dev:admin   # painel em localhost:4322 (sem Access)
npm run build:web
npm run build:admin
npm run preview     # serve dist do web (exige build:web)
npm run storybook   # Storybook do web em localhost:6006
npm run lint
npm run lint:fix
npm run typecheck
npm test            # Vitest em todos os workspaces
npm run test:e2e        # Playwright do portfólio
npm run test:e2e:admin  # Playwright do painel
npm run pages:deploy:web
npm run pages:deploy:admin
```

Banco de mídia (ADR 010) — detalhes em [`docs/deploy/media-database.md`](./docs/deploy/media-database.md):

```bash
npm run db:ingest    # projetos/ + archive/ → mirror (+ --push publica no R2)
npm run db:push      # publica o mirror no R2
npm run db:pull      # traz do R2 o que o painel salvou
npm run db:reindex   # reconstrói db.json a partir do mirror
npm run db:check     # valida o banco (+ --remote faz HEAD em cada mídia)
```

`npm run storybook` e `dev:*` não terminam sozinhos. Em automação, prefira `npm run build:web` / `build:admin`.

Antes de dar qualquer trabalho por concluído:

```bash
npm run lint && npm run typecheck && npm test && npm run build:web && npm run build:admin && npm run test:e2e
```

## Regras obrigatórias

### Ciclo de vida do GSAP

Qualquer código **não persistente** que crie um `Observer`, uma timeline ou um tween precisa limpar no `astro:before-swap`. O padrão vigente é **listener colocalizado** no próprio componente (`Showcase.astro`, `Archive.astro`):

```js
const cleanup = () => {
  observer.kill();
  document.removeEventListener('astro:before-swap', cleanup);
};
document.addEventListener('astro:before-swap', cleanup);
```

Guarde a referência num `dispose` de módulo e chame-a no início da próxima `init` para não empilhar Observers se `astro:page-load` disparar de novo na mesma rota.

**Mate apenas o que você criou.** Nunca use `Observer.getAll().forEach((o) => o.kill())`: isso derruba os Observers de outros componentes.

### Idempotência de listeners

Scripts de componentes rodam a cada `astro:page-load`. Se um listener é adicionado a um nó que já existe, ele será adicionado de novo. Use uma marca no dataset (`data-hover-bound`, `data-load-bound`) ou registre o listener uma única vez na inicialização.

Componentes com `transition:persist` (`NavMenu`, `ReturnButton`, `GlobalBackgroundVideo`) inicializam **uma vez só** e não devem registrar listeners dentro de handlers de `astro:page-load`.

### Estilo

Não escreva `@use` para variáveis ou tipografia nos componentes: os `astro.config.mjs` já injetam `packages/styles/_variables.scss` e `_typography.scss` em todo bloco `<style lang="scss">` via `additionalData`. Basta usar `$color-accent`, `$gutter`, `$viewport-height` etc.

Use os tokens existentes em vez de valores literais. Se precisar de um token novo, adicione em `packages/styles/_variables.scss`.

### Imports

Use os aliases `@ui/*`, `@pages-content/*`, `@lib/*` e `@layouts/*` a partir de páginas e do layout **dentro de cada app**. Os componentes do web ficam em duas pastas:

- **`apps/web/src/components/ui/`** — kit compartilhado (vários parâmetros). Ex.: `@ui/HaloTitle/HaloTitle.astro`
- **`apps/web/src/components/pages-content/`** — miolo de cada rota (`Home/Home.astro` + `components/` locais). Ex.: `@pages-content/Home/Home.astro`

Cada peça continua num diretório próprio com `.astro` + arquivos colocalizados. **`ui` não importa `pages-content`.** O alias `@components/*` ainda aponta para `src/components/` (caminho completo).

**Collage editor (Home):** use `CollageEditable` (wrapper Astro + slot + `CollageEditorConfig` JSON). Não reintroduza `variant="hint"|"nav"`. Presets e shape em `apps/web/src/components/ui/CollageEditable/README.md`.

Os aliases `@styles/*` estão declarados no `tsconfig.json` do web mas não são usados hoje. O alias `@stores/*` e as deps Nano Stores foram **removidos** em 11/08/2026 (ADR 006 / 7.6).

Código Node que lê o banco: `import { fetchCatalog, fetchSiteConfig } from '@gabi/catalog/fetch'`. Código de browser: `import { resolveMediaUrl } from '@gabi/catalog'` (o barrel principal não puxa `node:fs`). Lógica de ingestão: `@gabi/catalog/ingest` — só CLIs e Functions.

### Banco de mídia (ADR 010)

A fonte de verdade é o prefixo `catalogs/` do bucket `gabi-archive-media`. `packages/catalog/db/` espelha esse prefixo um para um, é versionado e serve de fallback quando o R2 não responde.

| Documento | Papel |
| :--- | :--- |
| `db.json` | Índice raiz. O R2 público não lista objetos, então é por aqui que o build descobre quais cases existem. |
| `site.json` | Configuração: defaults de SEO + conteúdo de `/about` e `/contato`. |
| `archive.manifest.json` | Acervo — contrato Archive (`order` + `items` com `key`, tooltip, dimensões). |
| `branding.manifest.json` / `trabalhos.manifest.json` | Listagens — contrato Directory (`slug`, `title`, `hover.key`). |
| `showcase/<slug>.json` | Um documento por projeto — contrato do ADR 005. |

Regras:

- **Não** edite ordem nem URLs dentro de `archive.astro`, `branding.astro` ou `trabalhos.astro`; as páginas só leem via `fetchCatalog`.
- **Reordenar** = reordenar ids em `order`. **Inserir/remover** = `items` + `order`. Ou, melhor, mexer nas pastas de origem e rodar `npm run db:ingest`.
- Mexeu no mirror à mão? Rode `npm run db:reindex` (senão `db.json` mente) e valide com `npm run db:check`.
- Um case só vira página se estiver em algum manifesto de Directory — é assim que se mantém um projeto fora do ar.
- Toda imagem parada precisa de **três** objetos no bucket (`.avif`, `.webp` e o fallback `.jpg`/`.png`), porque é isso que o `ResponsiveImage` pede. O ingest gera os derivados; upload manual, não.
- As chaves do Acervo são **sem extensão** (`archive/ph-flor-01`); o formato do fallback vive no campo `ext`.
- Escrita no bucket só acontece no `apps/admin`, atrás do Access. O portfólio **não** deve voltar a servir `/admin`.
- `placeholders.json` é legado do script `assets:placeholders`.

### Pastas de origem (`projetos/`, `archive/`)

Não versionadas (gitignored) e é onde a Gabi trabalha. `npm run db:ingest` deriva slug, título, ordem e metadados a partir dos nomes, mede as imagens, gera os derivados e escreve o banco. Convenções e opções em [`docs/deploy/media-database.md`](./docs/deploy/media-database.md).

Slugs e ids vêm do **nome do arquivo ou da pasta**, nunca do título: editar texto não pode mover chave de objeto.

## Onde ficam as coisas

| O que | Onde |
| :--- | :--- |
| Estado do projeto, roadmap, pendências | `PROJECT_HUB.md` |
| Decisões de arquitetura e seus porquês | `docs/architecture/` (ADRs 001 a 010) |
| Specs por milestone, com bloco "Estado Final" | `docs/specs/milestone-{2..6}/`, `milestone-9/` |
| Auditoria visual: mockup contra o renderizado | `docs/specs/milestone-6/` |
| Banco de mídia: contratos e porquês | [ADR 010](./docs/architecture/010-r2-media-database.md), [ADR 008](./docs/architecture/008-media-catalog-and-storage-simulation.md), [ADR 009](./docs/architecture/009-admin-monorepo-and-cloudflare-access.md) |
| Banco de mídia: como operar | `docs/deploy/media-database.md` |
| Documentos do banco (mirror do R2) | `packages/catalog/db/` |
| Deploy Access / Google (admin) | `docs/deploy/cloudflare-access-admin.md` |
| Senha pré-lançamento (só o portfólio) | `docs/deploy/cloudflare-pages-password.md` |
| Procedência das imagens temporárias | `docs/placeholders-credits.md` (gerado; não editar à mão) |
| Dossiê funcional original | `../gabi.archive/description.md` (fora do repositório, no wrapper do projeto) |

## O que não tocar

- **`node_modules/`, `dist/`, `.astro/`, `playwright-report/`, `test-results/`** — gerados; nunca edite nem versione.
- **Marcações `[x]` já concluídas no `PROJECT_HUB.md`** — não apague histórico de conclusão. Se algo foi de fato removido do código, desmarque e registre o motivo, mas não delete a linha.
- **As branches `master` e `poc-structure`** — a segunda guarda o snapshot da PoC anterior, preservado para consulta. O trabalho corrente acontece em `interactive-coding`.
- **Assets em `apps/web/public/`** — não apague mídia sem confirmação: parte dela é original de design e não tem outra cópia versionada.

## Convenção de commits

Conventional Commits, com escopo quando fizer sentido:

```
feat(seo): implementa SeoHead.astro e tags estruturais
fix(video): para a execução do video global ao mudar de rota
docs(hub): sincroniza PROJECT_HUB com o estado real
```

Prefixos em uso no repositório: `feat`, `fix`, `docs`, `style`, `test`, `perf`, `refactor`, `chore`. Um commit por unidade lógica de mudança — evite o commit único e gigante no fim do trabalho.

## Documentação é parte da entrega

O `PROJECT_HUB.md` é a fonte de verdade sobre o estado do projeto e **não pode mentir**. Qualquer mudança que altere a realidade do repositório — tarefa concluída, escopo alterado, decisão técnica tomada — precisa ser refletida nele no mesmo trabalho.

Decisão de arquitetura tomada na prática vira ADR. Se você escolheu uma biblioteca, um formato de arquivo ou um padrão e a escolha tem alternativas defensáveis, ela merece um ADR novo em `docs/architecture/`, com Contexto, Opções Consideradas, Decisão e Consequências.
