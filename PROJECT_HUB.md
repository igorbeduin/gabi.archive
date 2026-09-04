# Projeto: gabi.archive

## 1. Visão Geral
Site portfólio focado em exibição de conteúdo estático para uma designer.
Alta performance no **hostname público**; o CRUD de mídia vive num **segundo app** (`apps/admin`) atrás de Cloudflare Access ([ADR 009](repo/docs/architecture/009-admin-monorepo-and-cloudflare-access.md)). O site público não serve `/admin`.

O traço definidor do produto é a **viewport travada**: em quase todas as telas não há rolagem nativa. O **Showcase** avança entre blocos de mídia com o `Observer` do GSAP (seções de viewport); o **Archive** rola na horizontal. Com `prefers-reduced-motion`, o Showcase cai em rolagem nativa vertical.

## 2. Linguagem Ubíqua (Glossário)
Para garantir coerência entre os requisitos de negócio e o código, definimos os seguintes termos padronizados:

- **Case / Project**: Cada trabalho de design ou projeto da Gabi. No código: variáveis `project`, componente `ProjectCard`.
- **Showcase (Trabalho de Destaque)**: A tela de detalhamento imersiva de um Case — cada mídia é uma seção de viewport navegada por Observer (rolagem nativa só com reduced-motion). No código: `ShowcaseLayout`, rota `/showcase/[slug]`. O conteúdo vem dos documentos `showcase/<slug>.json` do banco de mídia ([ADR 010](repo/docs/architecture/010-r2-media-database.md)).
- **Archive (Acervo)**: A galeria de experimentos e artes menores, com scroll horizontal. No código: `ArchiveGallery`, `ArchiveItem`.
- **Directory (Diretório)**: Nome genérico das duas rotas de listagem de Cases — **Branding** e **Trabalhos Selecionados**. Compartilham estrutura e mecânica de hover, e diferem pelo alinhamento do texto: **Branding à direita** (numeração em sufixo, `.01`, coluna alinhada pela borda direita) e **Trabalhos à esquerda** (prefixo, `01.`, espaçamento uniforme). No código: classe CSS `.directory` em `branding.astro` e `trabalhos.astro`. Alinhamento corrigido na M6-06 (03/08/2026); escada diagonal do Branding removida (11/08/2026).
- **Branding**: Diretório dos Cases de identidade visual. Também é o valor `category: 'branding'` no schema de conteúdo.
- **Trabalhos (Trabalhos Selecionados)**: Diretório dos demais projetos de destaque. Também é o valor `category: 'trabalhos'`.
- **Floating Nav / NavMenu**: O menu de navegação flutuante global (ícone de flor). No código: `NavMenu`, `NavDrawer`. **O `NavDrawer` não é uma gaveta**: no mockup e no código ele é uma **barra horizontal** de cinco rótulos que se abre à direita da flor. O nome é histórico; o `description.md`, que descrevia um "modal/drawer", foi corrigido em 03/08/2026.
- **Dynamic Title**: O padrão visual onde a primeira letra possui fonte pixelada e o restante possui a fonte base. No código: `DynamicTitle`.
- **Background Player**: O gerenciador global da camada de mídia em tela cheia exibida no hover. No código: `GlobalBackgroundVideo`. **O nome diz "video", mas o meio atual é um GIF renderizado em `<img>`** — o termo designa o papel (camada de mídia de fundo), não o formato. Ver [ADR 007](repo/docs/architecture/007-background-media-format.md).
- **Hover Area / Trigger**: Os textos que o usuário passa o mouse por cima para ativar os vídeos de background. No código: `VideoHoverTrigger`.
  - *Termo histórico:* durante a PoC este componente se chamava `VideoHoverArea`. Esse nome aparece no histórico de rollback abaixo e não existe mais no código.
- **Viewport travado**: A regra de layout `100vw` × `100dvh` com `overflow: hidden`, aplicada pelo `Layout.astro`. Usa `dvh` (dynamic viewport height) e não `vh`, para não ser cortado pela barra de endereço em navegadores móveis.
- **Catalog (Catálogo)**: Manifesto versionado que descreve uma listagem de mídia (Acervo ou um Diretório). Contém metadados dos itens e a ordem de exibição. Não contém os bytes das imagens. Ver [ADR 008](repo/docs/architecture/008-media-catalog-and-storage-simulation.md).
- **Manifest (Manifesto)**: Arquivo JSON do catálogo (`packages/catalog/db/*.manifest.json`). Inclui `version`, `order: string[]` (única fonte de ordem) e `items` (mapa por `id`).
- **Banco de mídia**: O prefixo `catalogs/` do bucket R2 `gabi-archive-media`, onde vivem todos os documentos JSON do site: índice (`db.json`), configuração (`site.json`), os três catálogos e um documento por projeto. É a fonte de verdade. Ver [ADR 010](repo/docs/architecture/010-r2-media-database.md).
- **Mirror**: `packages/catalog/db/`, espelho versionado do prefixo `catalogs/`. Fallback do build quando o R2 não responde, e diff revisável do que foi publicado.
- **Pastas de origem**: `projetos/` e `archive/` na raiz do repositório, não versionadas. É onde a Gabi trabalha; `npm run db:ingest` as transforma no banco.
- **Storage key**: Identificador de objeto no storage (estilo path R2), ex. `archive/ph-cavalo-01` ou `hover/langart.jpg`. As páginas nunca hardcodam a URL final; o resolver (`key` + `PUBLIC_MEDIA_BASE_URL`) produz a URL pública. As chaves do Acervo são sem extensão: o `ResponsiveImage` acrescenta `.avif`, `.webp` ou o `ext` de fallback.
- **Media base URL**: Prefixo CDN/público (`PUBLIC_MEDIA_BASE_URL`). Default: o bucket público do R2. Vazio ⇒ URLs site-relative sob `/images/…`.

## 3. Milestones (Planejamento)

- [x] **Milestone 1: Ingestão de Contexto e Setup Base**
  - [x] Criação da estrutura de diretórios (`~/Projects/gabi.archive` e `~/Coding/gabi.archive`)
  - [x] Setup do repositório Git local e link simbólico `repo/`
  - [x] Recebimento e análise do PDF do Illustrator (via description.md)
  - [x] Revisão do Sitemap e definições de navegação
  - [x] Definição oficial da Stack Tecnológica (Astro, Sass/SCSS, GSAP, Nano Stores)

- [x] **Milestone 2: Construção da Fundação Frontend**
  - [x] **[2.1 Init](repo/docs/specs/milestone-2/M2-01-astro-project-init.md)**: Inicializar projeto Astro em `repo/` com suporte a SCSS e GSAP.
  - [x] **[2.2 Styles](repo/docs/specs/milestone-2/M2-02-global-styles-config.md)**: Configurar variáveis globais de estilo (`src/styles/_variables.scss` e `_typography.scss`): Cores, tipografia.
  - [x] **[2.3 Layout](repo/docs/specs/milestone-2/M2-03-layout-viewport-lock.md)**: Criar o `Layout.astro` principal travando o Viewport (100vh/100vw, `overflow: hidden`).
  - [x] **[2.4 DynamicTitle](repo/docs/specs/milestone-2/M2-04-dynamic-title-component.md)**: Desenvolver componente base `DynamicTitle.astro` (tipografia híbrida).
  - [x] **[2.5 Pages](repo/docs/specs/milestone-2/M2-05-static-page-scaffolding.md)**: Criar as páginas estáticas vazias vinculadas ao `Layout.astro` (index, about, contato, archive, branding, trabalhos).

- [x] **Milestone 3: Qualidade e Testes (TDD)**
  - [x] **[3.0 Biome]**: Instalação e configuração do Biome (linter e formatador de código com scripts `lint`, `lint:fix` e `format`). Decisão registrada no [ADR 004](repo/docs/architecture/004-biome-as-toolchain.md).
  - [x] **[3.1 Vitest](repo/docs/specs/milestone-3/M3-01-vitest-setup.md)**: Configurar o Vitest no projeto Astro para permitir testes unitários e de componentes DOM.
  - [x] **[3.2 Playwright](repo/docs/specs/milestone-3/M3-02-playwright-setup.md)**: Configurar o Playwright para testes End-to-End e interações de interface.
  - [x] **[3.3 TDD Core Mechanics](repo/docs/specs/milestone-3/M3-03-tdd-core-mechanics.md)**: Planejar os testes críticos de arquitetura (ADRs) contra regressões (GSAP, ViewTransitions).
    - Detalhamento em **[TDD Playbook](repo/docs/specs/milestone-3/M3-03-tdd-playbook.md)** (cenários Red/Green).
    - ⚠️ **O planejamento foi entregue, os testes não.** Os três arquivos de teste previstos (`gsap-lifecycle.test.ts`, `video-hover-race.test.ts`, `home-navigation.spec.ts`) nunca foram escritos. Encaminhado para a Milestone 7.

- [x] **Milestone 4: Desenvolvimento de Funcionalidades e Telas**
  - [x] **[4.1 Global Components](repo/docs/specs/milestone-4/M4-01-global-components.md)**: Desenvolver `NavMenu.astro` (flor + drawer) e `ReturnButton.astro` com transições de estado.
  - [x] **[4.2 Home](repo/docs/specs/milestone-4/M4-02-home-gsap-animations.md)**: Implementar animações GSAP Observer na Home (`Home.astro`, rota `index.astro`).
  - [x] **[4.3 Rotas Base](repo/docs/specs/milestone-4/M4-03-about-contact-routes.md)**: Montar layouts fluidos de `about.astro` e `contato.astro`.
  - [x] **[4.4 O Acervo (Archive)](repo/docs/specs/milestone-4/M4-04-archive-gallery.md)**: Codificar `ArchiveGallery.astro` e `ArchiveItem.astro` (scroll horizontal + tooltip).
  - [x] **[4.5 Diretórios com Vídeo](repo/docs/specs/milestone-4/M4-05-video-hover-directories.md)**: Integrar `GlobalBackgroundVideo` e `VideoHoverTrigger` nas páginas `branding.astro` e `trabalhos.astro` utilizando a lógica Anti-Race Condition aprovada.
  - [x] **[4.6 Showcase (Template)](repo/docs/specs/milestone-4/M4-06-showcase-template.md)**: Criar o layout `/showcase/[slug].astro` com seções de viewport + Observer (reduced-motion → scroll nativo). Estratégia de conteúdo no [ADR 005](repo/docs/architecture/005-content-collections-content-layer.md).
  - [x] **[4.7 Assets](repo/docs/specs/milestone-4/M4-07-media-assets-integration.md)**: Integrar mídias disponíveis e adicionar placeholders de carregamento.

- [x] **Milestone 5: Otimização e Entrega**
  - [x] **[5.1 SEO Estrutural](repo/docs/specs/milestone-5/M5-01-seo-structural.md)**: Implementar componente `<SeoHead.astro>` com tags dinâmicas.
  - [x] **[5.2 Performance (Core Web Vitals)](repo/docs/specs/milestone-5/M5-02-performance-cwv.md)**: Pre-fetching de vídeos, lazy-loading (LCP).
  - [x] **[5.3 Acessibilidade (a11y)](repo/docs/specs/milestone-5/M5-03-accessibility.md)**: Estados ARIA e foco no teclado.

---

### 🔧 Etapa Intermediária: Auditoria e Consolidação Documental (02/08/2026)

> **Esta etapa não fazia parte do plano original.** Foi inserida entre as Milestones 5 e 6 como trabalho de higiene, a pedido do dono do projeto, depois que um levantamento preliminar apontou divergências acumuladas entre documentação, specs e código. **Não avança o roadmap** e não substitui a Milestone 6.

- [x] **A.1 Leitura integral**: Varredura completa de `src/`, `docs/`, `tests/`, `scripts/` e configurações da raiz.
- [x] **A.2 Correção de inconsistências**: Numeração das milestones nos títulos e referências cruzadas das 19 specs (arquivos em `milestone-4/` se intitulavam `M3-xx` e os de `milestone-5/`, `M4-xx`); versão do Node; comando do `webServer` do Playwright; notas técnicas deste hub.
- [x] **A.3 Code review e correções de baixo risco**: Race condition entre triggers de hover, `Observer` sem destruição no Acervo, limpeza global demais na home, guard de reentrada do Background Player, listeners duplicados no `ResponsiveImage`, empilhamento de handlers no focus trap do menu e `aria-hidden` incompleto no `DynamicTitle`.
- [x] **A.4 Ferramentas ausentes**: Scripts `test:e2e`, `test:e2e:ui` e `typecheck`; `sharp` declarado explicitamente; campo `name` do `package.json` preenchido.
- [x] **A.5 Reescrita semântica da documentação**: ADRs 001–003 na estrutura canônica com bloco de estado de implementação; quatro ADRs novos (004 Biome, 005 Content Layer, 006 Nano Stores, 007 formato da mídia de fundo); bloco **Estado Final** nas 19 specs; `README.md`, `AGENTS.md` e glossário reescritos.
- [x] **A.6 Registro de pendências**: Tudo que exigia decisão do dono do projeto foi para a Milestone 7, sem alteração de comportamento.

**Verificação ao fim da etapa:** `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` e `npm run test:e2e` — todos passando.

---

- [ ] **Milestone 6: Revisão Final Assistida (Mentoria)**

  > **Auditoria visual concluída em 03/08/2026.** As seis specs abaixo deixaram de ser só uma lista de arquivos a revisar: cada uma traz o comparativo item a item entre as 14 pranchas do mockup (`~/Projects/gabi.archive/assets/portfolio/`) e o que o navegador realmente renderiza, capturado por [`tests/e2e/capture-baseline.spec.ts`](repo/tests/e2e/capture-baseline.spec.ts). O método está descrito na M6-01. **A implementação das correções continua pendente** — a auditoria produziu as checklists, não as executou.
  >
  > **Premissa adotada:** o mockup é a fonte da verdade. Onde a documentação o contradizia, a documentação foi corrigida (ver 6.2 e 6.6).

  - [ ] **[6.1 Layouts & SEO](repo/docs/specs/milestone-6/M6-01-layout-e-seo.md)**: `Layout.astro`, `SeoHead.astro`. *Fundo rosa do About Me ausente; `ReturnButton` e `NavMenu` aparecem em rotas que o mockup não mostra.* **Atualização de 03/08/2026:** 6 dos 7 itens implementados e testados (ver [Estado Final](repo/docs/specs/milestone-6/M6-01-layout-e-seo.md#estado-final-03082026)); falta só o domínio de produção (**7.5** — adiado para a [fila de fechamento](#fila-de-fechamento-última-hora)).
  - [x] **[6.2 Componentes de Navegação](repo/docs/specs/milestone-6/M6-02-componentes-navegacao.md)**: `NavMenu.astro`, `NavDrawer.astro`, `ReturnButton.astro`. **Atualização de 11/08/2026:** 8/8 — flor = uma arte + filtro CSS (**7.16** fechado; não exigir 3 variantes).
  - [ ] **[6.3 Componentes Globais/Interativos](repo/docs/specs/milestone-6/M6-03-componentes-globais.md)**: `DynamicTitle.astro`, `ResponsiveImage.astro`, `GlobalBackgroundMedia.astro` (renomeado de `GlobalBackgroundVideo`), `VideoHoverTrigger.astro`. *O caixa-baixa forçado destrói nomes próprios; contorno branco permanente nos diretórios.* **Atualização de 03/08/2026:** 8 de 8 itens implementados e testados (ver [Estado Final](repo/docs/specs/milestone-6/M6-03-componentes-globais.md#estado-final-03082026)).
  - [ ] **[6.4 Estruturas de Exibição](repo/docs/specs/milestone-6/M6-04-estruturas-exibicao.md)**: `ArchiveGallery.astro`, `ArchiveItem.astro`, `ProjectCard.astro`, `ShowcaseLayout.astro`. **Atualização de 11/08/2026:** 11/12 — peças reais do Acervo **adiadas** até a Gabi exportar (placeholders AIC permanecem). *Atualização de 04/09/2026 (M10):* o caminho de entrada existe — basta pôr os arquivos em `archive/` e rodar `npm run db:ingest -- --push` (**10.6**).
  - [ ] **[6.5 Páginas Estáticas Core](repo/docs/specs/milestone-6/M6-05-paginas-estaticas.md)**: `index.astro`, `about.astro`, `contato.astro`. **Atualização de 11/08/2026:** 7.2 e 7.32 fechados; restam assets da Home (**7.29**) e Contato sem dados de contato (**7.27**, aberto).
  - [ ] **[6.6 Páginas de Portfólio (Vitrine)](repo/docs/specs/milestone-6/M6-06-paginas-portfolio.md)**: `archive.astro`, `branding.astro`, `trabalhos.astro`, `showcase/[slug].astro`. **Atualização de 11/08/2026:** 7/9 — grafia (**7.26**) ok; mídia real de hover **adiada** até a Gabi; formato definitivo ligado a **7.7** (também adiado). *Atualização de 04/09/2026 (M10):* uma pasta por projeto em `projetos/` gera listagem, hover e página; **7.7** segue aberto porque o fundo de hover continua sendo um `<img>`.

  **Corrigido durante a auditoria:**

  - [x] **O Showcase não rolava.** A rota inteira era inalcançável abaixo da tela de título. Ver o item 7.24 abaixo.
  - [x] **Borrão de carregamento sobre todas as imagens do site.** `ResponsiveImage` escondia o `.placeholder-blur` com `img[data-loaded="true"] ~ .placeholder-blur`, mas o `<img>` mora dentro do `<picture>` e não é irmão do borrão — o seletor nunca casava. Corrigido o seletor, o borrão **continuou**: a animação `placeholder-pulse` anima a própria `opacity` e declaração de animação vence declaração normal na cascata. As duas causas foram tratadas.
  - [x] **Assets de placeholder para Acervo, Branding e Trabalhos.** Ver a seção *Placeholders de domínio público* mais abaixo.

- [ ] **Milestone 7: Resolução de Pendências**

  > Itens levantados na auditoria de 02/08/2026 que **exigem decisão do dono do projeto**. Nenhum foi resolvido pela auditoria: em todos, o caminho conservador foi escolher a opção que preserva o comportamento atual.

  **Conteúdo e produto**

  - [x] **7.1 Links de Showcase quebrados.** ~~Só existia `leticia-piercer.json`; os demais links davam 404.~~ **Resolvido em 03/08/2026** (M6-06, opção a): stubs JSON para `langart`, `catarine-camargo`, `fylhas-do-dragao`, `a-leste` e `djs-gostosas`, cada um com a prévia de hover como única mídia. **Conteúdo editorial** dos Cases: *adiado em 11/08/2026* até a Gabi entregar o material (stubs permanecem). *Atualização de 04/09/2026 (M10):* os stubs saem quando o ingest rodar — cada pasta em `projetos/` substitui um stub por um case real (**10.6**).
  - [x] **7.2 Conteúdo placeholder.** ~~About/Contato esboços; seções 2/3 da Home.~~ *About/Contato preenchidos em 03/08/2026 (M6-05).* **Home (11/08/2026):** seções 2 e 3 **não existem mais** — a Home é só colagem + rodapé (lógica de seções foi para o Showcase). Item fechado; Contato sem dados de contato continua em **7.27**.
  - [x] **7.3 Vídeo de hover duplicado.** ~~O Case da Catarine em `branding.astro` aponta para `/videos/hover/leticia.gif`.~~ **Resolvido em 03/08/2026:** os seis destinos de `/branding` e `/trabalhos` passaram a apontar para placeholders distintos em `public/images/hover/`. Volta a valer quando a mídia real da Gabi chegar.
  - [x] **7.4 Item repetido no Acervo.** ~~O item `chaveiro` aparece duas vezes na lista de `archive.astro`.~~ **Resolvido em 03/08/2026:** a lista passou a vir de `src/data/placeholders.json`, com dez obras distintas.

  **Domínio e publicação**

  - [ ] **7.5 O domínio configurado não é válido.** ~~Resolver agora.~~ **Adiado em 11/08/2026** para a [fila de fechamento (última hora)](#fila-de-fechamento-última-hora) — última coisa do projeto; item permanece aberto até lá. `astro.config.mjs` segue com `site: 'https://gabi.archive'` (provisório).

  **Arquitetura e dependências**

  - [x] **7.6 Destino do Nano Stores.** ~~Dependências ociosas.~~ **Removido em 11/08/2026:** desinstalados `nanostores` e `@nanostores/persistent`; apagado `src/stores/`; removido alias `@stores/*`. Motivo: nenhum caso de uso; `transition:persist` + CustomEvent bastam. Ver [ADR 006](repo/docs/architecture/006-nano-stores-status.md).
  - [ ] **7.7 Formato da mídia de fundo: GIF ou MP4.** *Atualização de 11/08/2026:* **adiado até a mídia real da Gabi** — não escolher GIF/`<img>` vs MP4/`<video>` enquanto os diretórios usam JPEG placeholder e a Home segue em GIF. Ao chegar o material definitivo, reabrir A (manter `<img>`+GIF) vs B (`<video>`+MP4 + guard ADR 003). Contexto: [ADR 007](repo/docs/architecture/007-background-media-format.md).
  - [ ] **7.8 Assets órfãos em `public/`.** *Atualização de 11/08/2026:* **adiado** — não apagar nada até a arte definitiva (MP4s, GIFs hover antigos ~26 MB, Acervo/PNG soltos, TTF itálico Display órfão). Quando a mídia real entrar, limpar grupo a grupo (A MP4 / B GIF hover / C Acervo antigo / D PNG raiz / E fontes). *Provisório:* tudo mantido. *Atualização de 04/09/2026 (M10):* no bucket, `npm run db:ingest -- --push --prune` apaga os objetos que saíram do catálogo; sem `--prune` eles ficam, respeitando esta regra.
  - [x] **7.9 Fontes duplicadas fora do repositório.** ~~Cópia em `~/Projects/gabi.archive/fonts/` idêntica a `repo/public/fonts/`.~~ **Apagada em 11/08/2026:** pasta do wrapper removida; fonte de verdade permanece `repo/public/fonts/`.
  - [x] **7.10 Campos de schema sem uso.** ~~`category` e `videoPreview` ociosos.~~ **Reavaliado pós-M9 (11/08/2026):** `category` ativo nos manifestos Directory (`branding`/`trabalhos`) e no Showcase; `videoPreview` no Showcase permanece opcional/ocioso — hover das listagens vem do campo `hover.key` do manifesto Directory. Manter `videoPreview` no schema do Content Layer até sync editorial; não é fonte das páginas.
  - [x] **7.33 Listagens de mídia sincronas / locais — preparar carga async (ex.: S3).** ~~Decisão em aberto entre mock vs origem remota real.~~ **Decisão + implementação em 11/08/2026** ([ADR 008](repo/docs/architecture/008-media-catalog-and-storage-simulation.md) + [Milestone 9](#milestone-9-media-catalog--storage-simulation)): catálogos manifesto-based (Archive vs Directory), `fetchCatalog` async no build; páginas `archive`/`branding`/`trabalhos` sem literais nem `placeholders.json`. `placeholders.json` só como legado do script de placeholders.

  **Acessibilidade e UX** *(todos alteram comportamento percebido, por isso não foram aplicados)*

  - [x] **7.11 Rodapé da home não navega.** ~~Os rótulos são `DynamicTitle` sem `<a>`.~~ **Resolvido em 03/08/2026** (M6-05): cada rótulo do rodapé é um `<a>` para o destino correspondente, alcançável por teclado.
  - [x] **7.12 Drawer fechado continua no fluxo de foco.** ~~É ocultado por opacidade e `pointer-events`, então seus links ainda podem ser alcançados por `Tab` com o menu fechado.~~ **Resolvido em 03/08/2026** (M6-02): atributo `inert` alternado em `openDrawer`/`closeDrawer`, presente por padrão no HTML estático do `NavDrawer`. Testado em `tests/e2e/m6-02-navigation.spec.ts`.
  - [x] **7.13 `prefers-reduced-motion` não alcança o GSAP fora da home.** ~~O drawer do menu e o scroll horizontal do Acervo continuam animando com a preferência ativa.~~ **Resolvido em 03/08/2026:** drawer na M6-02 (`duration: 0`); Acervo na M6-04 (com a preferência ativa o `Observer` não é criado — rolagem nativa). *Atualização:* o Acervo deixou de ter loop/clone; o track acaba com os itens.
  - [x] **7.14 Hover e tooltip são exclusivos do mouse.** ~~A prévia de vídeo nos diretórios e o tooltip de metadados no Acervo não têm equivalente por foco de teclado.~~ **Resolvido em 03/08/2026:** prévia na M6-03 (`focus`/`blur` no `VideoHoverTrigger`); tooltip do Acervo na M6-04 (`tabindex="0"` + `:focus-visible` no `ArchiveItem`).
  - [x] **7.15 Hierarquia de headings.** ~~Home sem `<h1>`; `/branding` e `/trabalhos` com `<h2>` órfãos.~~ **Resolvido em 03/08/2026:** Home/About/Contato (M6-05) e Branding/Trabalhos/Showcase (M6-04/M6-06) usam `<h1 class="visually-hidden">` onde o mockup não mostra título visível.
  - [x] **7.16 A flor do menu não se adapta a fundos escuros.** ~~Três variantes de arte do mockup.~~ *Infra OK desde M6-01 (`data-bg-color` + `.nav-trigger--light`).* **Fechado em 11/08/2026:** produto definitivo = **uma arte + filtro CSS** (não exigir 3 SVGs). Aceito pelo dono do projeto.

  **Qualidade e verificação**

  - [x] **7.17 Escrever os três testes de TDD planejados na M3-03.** ~~`gsap-lifecycle.test.ts`, `video-hover-race.test.ts` e `home-navigation.spec.ts` nunca foram escritos.~~ **Resolvido em 04/08/2026:** os três arquivos existiam e passavam; debounce em `src/lib/video-hover.ts`; playbook alinhado ao código (`<img>`, sem `video-intent-leave`). *Atualização:* com a aposentadoria do registry `__gsapCleanups`, `gsap-lifecycle.ts` e seu unitário foram removidos; cleanup/re-init ficam cobertos por E2E (`home-navigation`, `m6-04-display-structures`).
  - [x] **7.18 Medir Core Web Vitals.** ~~Nenhuma das metas numéricas da M5-02 foi medida; sem axe-core.~~ **Resolvido em 04/08/2026:** `npm run audit:lighthouse` grava baseline em [`docs/performance/`](repo/docs/performance/lighthouse-baseline.md); axe-core nas rotas principais via `tests/e2e/a11y.spec.ts`. Baseline desktop (04/08/2026): Home perf **67** (LCP ~32 s — GIF pesado da collage; meta M5-02 não atingida aí); About/Branding/Showcase perf **84–86**, a11y **100**, CLS ≤ 0,005. Metas numéricas da M5-02 na Home continuam abertas como dívida de performance (ligado a 7.7), não como ausência de medição.
  - [x] **7.19 Cobertura cross-browser.** ~~Playwright só em Chromium.~~ **Resolvido em 04/08/2026:** projetos Chromium, Firefox e Mobile Chrome habilitados (suíte verde). WebKit / Mobile Safari entram automaticamente quando o host tem as deps (`libavif16` via `sudo npx playwright install-deps`); sem elas o config omite esses projetos com aviso (ou force com `PLAYWRIGHT_WEBKIT=1`).
  - [x] **7.20 Otimizações de peso não aplicadas.** ~~Fontes em `.ttf`.~~ **Resolvido em 04/08/2026:** fontes em uso convertidas para `.woff2` (~44% do tamanho TTF; Pixel Script ~24%), `@font-face` e preloads atualizados; TTF órfãos de itálico Display permanecem (item 7.8). *Atualização prévia (03/08/2026):* `width`/`height` no ResponsiveImage já tinha sido fechado na M6-03.
  - [x] **7.21 Débitos de configuração.** ~~`linter.recommended`, `z` de `astro:content`, setup vazio, example.spec, deps órfãs.~~ **Resolvido em 04/08/2026:** `biome migrate` → `preset: "recommended"`; schema com `import { z } from 'zod'`; removidos `tests/setup.ts`, `tests/e2e/example.spec.ts`, `@testing-library/dom` e `@types/estree`.
  - [x] **7.22 `scripts/optimize-assets.js` não é reproduzível.** ~~Path absoluto hardcodado; sem script npm.~~ **Resolvido em 04/08/2026:** origem via CLI / `GABI_ASSETS_DIR` / `ASSETS_DIR` / `~/Projects/gabi.archive/assets`; `npm run assets:optimize`.

  **Divergências do mockup** *(levantadas na auditoria visual de 03/08/2026; o detalhamento por tela está nas specs da Milestone 6)*

  - [x] **7.24 O Showcase não rolava.** ~~A única rota cujo propósito é o scroll vertical livre não rolava.~~ **Corrigido em 03/08/2026** (`height` + `overflow-y`). *Atualização:* o Showcase passou a usar seções de viewport + Observer (lógica que saiu da Home); com reduced-motion mantém rolagem nativa. Testes cobrem troca de `.showcase-section--active` via wheel.
  - [x] **7.25 Qual é a interação de hover dos diretórios.** ~~Prancha 13 (miniaturas) vs prancha 10 (tela cheia).~~ **Fechado em 11/08/2026:** mantém a interação atual — mídia em tela cheia via `GlobalBackgroundMedia` / `VideoHoverTrigger` (prancha 10). A variação de três miniaturas da prancha 13 fica descartada.
  - [x] **7.26 Grafia oficial dos Cases.** ~~Circulavam grafias distintas.~~ **Fechado em 11/08/2026:** oficial = `Langart` e `Leticila Piercer` (já usadas no diretório / Showcase com DynamicTitle de duas fontes). Propagado para `src/data/about.json` (antes `Lang'Art` / `Leticila Piercing`).
  - [ ] **7.27 A tela de Contato não tem contato.** A prancha `14` é o About Me inteiro em fundo preto: mesmo manifesto, mesma lista de clientes, mesmo rodapé, **sem e-mail, Instagram ou CTA**. *Atualização de 03/08/2026 (M6-05):* o código agora espelha o About em fundo escuro e removeu os links fictícios. *Atualização de 11/08/2026:* dono pediu **manter aberto** — mexer bem depois. **Decisão necessária:** o desenho está certo e a tela é só um fecho visual, ou falta o dado de contato na prancha?
  - [x] **7.28 A flor e o botão de retorno somem de telas onde hoje aparecem.** ~~O mockup não mostra a flor na Home nem o botão de retorno em nenhuma tela que não seja o Showcase.~~ **Implementado em 03/08/2026** (M6-01/M6-02): `NavMenu` some na Home, `ReturnButton` restrito a `/showcase/*`. **A pergunta de UX** — como sair de `/about` ou `/archive` sem o botão — segue sem resposta funcional: hoje só há o menu de navegação (que não vira link de "casa"), nenhum caminho leva de volta à Home a partir dessas rotas. Registrado, não é bloqueio de implementação.
  - [ ] **7.29 Assets da Home que não existem.** Faltam o wordmark "Gabi" em pérolas (o `g.png` atual é outra coisa), o adesivo de estrela sobre a polaroid de flor e o ícone de cursor ao lado da legenda. *Atualização de 11/08/2026:* **adiado** até a Gabi exportar os três; não aceitar o provisório como definitivo.
  - [x] **7.30 As cinco cores do rodapé da Home.** ~~Extrair hex exatos do Illustrator.~~ **Fechado em 11/08/2026:** amostragem da prancha aceita como oficial — `#f795e6`, `#3795f0`, `#f8e68a`, `#92e8a9`, `#4bf0f6` (já aplicadas na M6-03).
  - [x] **7.31 `Estúdio Portra` aparece na lista de Branding do About Me mas não no diretório.** ~~Case faltando ou só cliente?~~ **Fechado em 11/08/2026:** só cliente no About — não entra no diretório `/branding` nem no Showcase.
  - [x] **7.32 Anomalia da prancha do Contato.** ~~Títulos "Clientes"/"Branding" invisíveis na prancha 14.~~ **Fechado em 11/08/2026:** artefato do Illustrator (preto sobre preto); **manter títulos visíveis** no Contato (como o About).

  **Estrutura de documentação**

  - [x] **7.23 Avaliar a migração de `doc/` para `docs/`.** ~~Pasta `doc/` vs GitHub Pages nativo.~~ **Migrado em 11/08/2026:** `git mv doc docs`; referências no hub/README/AGENTS/specs atualizadas; `ECOSYSTEM.md` do workspace alinhado a `repo/docs/`.

- [ ] **Milestone 8: Walkthrough — Compreensão total do código**

  > **Objetivo:** o dono do projeto destrincha **cada** peça do repositório (páginas, componentes, libs, estilos, dados, config, scripts, testes e ADRs) em sessões de pergunta-e-resposta — no mesmo formato usado com o `Layout.astro` — até entender como o sistema funciona de ponta a ponta. **Não altera comportamento do produto**; só marca progresso de aprendizado.
  >
  > **Protocolo (como usar):**
  > 1. Dizer **"vamos para o próximo"** (ou nomear um item).
  > 2. O agente abre o arquivo, explica o papel no sistema e espera as perguntas.
  > 3. Quando o dono der por encerrado aquele item, marcar `[x]` aqui e avançar ao próximo da fila.
  > 4. Ordem abaixo é **pedagógica** (fundação → casca → UI → rotas → dados → tooling → testes → ADRs). Pode pular ou revisitar.
  > 5. **Cursor atual:** **8.6.8 `branding.astro` / `trabalhos.astro`**.

  ### 8.1 Casca e ciclo de vida

  - [x] **8.1.1** [`src/layouts/Layout.astro`](repo/src/layouts/Layout.astro) — viewport lock, `ClientRouter`, `transition:persist`, slot, props `bgColor` / SEO. *(Revisado: slot e swap de documento vs shell React; ids de persist; props → SeoHead/`body`; `interface Props` tipando `Astro.props`; `$gutter`; `gsap-lifecycle` em `lib/` vs colocation.)*
  - [x] **8.1.2** [`src/components/ui/SeoHead/SeoHead.astro`](repo/src/components/ui/SeoHead/SeoHead.astro) — title, canonical, Open Graph, Twitter, JSON-LD; uso de `Astro.site`. *(Revisado: JSON-LD/schema.org; author Person; tags básicas; Open Graph; `set:html` + `application/ld+json`.)*
  - [x] **8.1.3** ~~`src/lib/gsap-lifecycle.ts`~~ — era o registry `window.__gsapCleanups`. *(Revisado no walkthrough; depois Home + Acervo migraram para before-swap colocalizado e o módulo/registry foram removidos.)*
  - [x] **8.1.4** [`src/env.d.ts`](repo/src/env.d.ts) — referência `astro/client` (tipo `__gsapCleanups` removido com o registry).

  ### 8.2 Tokens e estilo global

  - [ ] **8.2.1** [`src/styles/_variables.scss`](repo/src/styles/_variables.scss) — cores, viewport, gutters, z-index, timing.
  - [ ] **8.2.2** [`src/styles/_typography.scss`](repo/src/styles/_typography.scss) — `@font-face`, escalas tipográficas.
  - [ ] **8.2.3** [`src/styles/global.scss`](repo/src/styles/global.scss) — reset, skip-link, focus, `prefers-reduced-motion`, utilitários.
  - [ ] **8.2.4** [`astro.config.mjs`](repo/astro.config.mjs) — `site`, injeção SCSS via `additionalData`.

  ### 8.3 Navegação flutuante (persistente)

  - [ ] **8.3.1** [`src/components/ui/NavMenu/NavMenu.astro`](repo/src/components/ui/NavMenu/NavMenu.astro) — flor, open/close, focus trap, `inert`, sync de rota/fundo/home, GSAP do drawer.
  - [ ] **8.3.2** [`src/components/ui/NavDrawer/NavDrawer.astro`](repo/src/components/ui/NavDrawer/NavDrawer.astro) — barra de links (não é modal lateral).
  - [ ] **8.3.3** [`src/components/ui/ReturnButton/ReturnButton.astro`](repo/src/components/ui/ReturnButton/ReturnButton.astro) — visibilidade só em `/showcase/*`, persist.

  ### 8.4 Mídia de fundo e hover dos diretórios

  - [ ] **8.4.1** [`src/components/ui/GlobalBackgroundMedia/GlobalBackgroundMedia.astro`](repo/src/components/ui/GlobalBackgroundMedia/GlobalBackgroundMedia.astro) — player global `<img>`, eventos `video-play` / `video-stop`, guard `isVisible`.
  - [ ] **8.4.2** [`src/lib/video-hover.ts`](repo/src/lib/video-hover.ts) — debounce compartilhado, ADR 003/007.
  - [ ] **8.4.3** [`src/components/ui/VideoHoverTrigger/VideoHoverTrigger.astro`](repo/src/components/ui/VideoHoverTrigger/VideoHoverTrigger.astro) — triggers, `data-hover-bound`, focus/blur.
  - [ ] **8.4.4** [`src/components/ui/ProjectCard/ProjectCard.astro`](repo/src/components/ui/ProjectCard/ProjectCard.astro) — card do Case + numeração prefix/suffix.

  ### 8.5 Tipografia e imagens

  - [ ] **8.5.1** [`src/components/ui/DynamicTitle/DynamicTitle.astro`](repo/src/components/ui/DynamicTitle/DynamicTitle.astro) — letra pixelada, outline, a11y.
  - [ ] **8.5.2** [`src/components/ui/ResponsiveImage/ResponsiveImage.astro`](repo/src/components/ui/ResponsiveImage/ResponsiveImage.astro) — `<picture>` AVIF/WebP, placeholder blur, `data-load-bound`.

  ### 8.6 Telas e estruturas de conteúdo

  - [x] **8.6.1** [`src/components/pages-content/Home/Home.astro`](repo/src/components/pages-content/Home/Home.astro) — colagem + rodapé-links (sem seções/Observer; a lógica de seções foi para o Showcase). Editor: [`CollageEditable`](repo/src/components/ui/CollageEditable/).
  - [x] **8.6.1b** [`src/components/ui/CollageEditable/`](repo/src/components/ui/CollageEditable/) — HOC Astro (slot) + runtime `initCollageEditable`; gate `PUBLIC_DEBUG` / `gabi-debug`. Render bypass com debug off (passthrough sem chrome; lazy-init + dynamic import). *(Entregue 11/08/2026; bypass 11/08/2026.)*
  - [x] **8.6.1c** [`src/components/pages-content/Home/components/HomeNavHint/HomeNavHint.astro`](repo/src/components/pages-content/Home/components/HomeNavHint/HomeNavHint.astro) — linha de convite do rodapé.
  - [x] **8.6.2** [`src/pages/index.astro`](repo/src/pages/index.astro) — rota fina `/` → `Layout` + `Home`. *(Revisado: `/` exige `pages/index.*`; arquivo só compõe Layout + Home.)*
  - [x] **8.6.3** [`src/components/pages-content/About/About.astro`](repo/src/components/pages-content/About/About.astro) — painel de `/about` (rosa); manifesto, clientes, branding, trajetória.
  - [x] **8.6.3b** [`src/components/pages-content/Contato/Contato.astro`](repo/src/components/pages-content/Contato/Contato.astro) — painel de `/contato` (escuro); mesmo conteúdo, tipografia clara.
  - [x] **8.6.4** [`src/pages/about.astro`](repo/src/pages/about.astro) / [`contato.astro`](repo/src/pages/contato.astro) — rotas com `bgColor` próprio + painel dedicado. *(Revisado: rotas finas; `bgColor`/`title` no Layout; painel dedicado por página.)*
  - [x] **8.6.5** [`src/components/ui/ArchiveItem/ArchiveItem.astro`](repo/src/components/ui/ArchiveItem/ArchiveItem.astro) — peça + tooltip. *(Revisado: figure; moldura 14px hover-only; tooltip abaixo da moldura, max 45% + ellipsis.)*
  - [x] **8.6.6** [`src/components/pages-content/Archive/Archive.astro`](repo/src/components/pages-content/Archive/Archive.astro) — duas fileiras, scroll horizontal finito.
  - [x] **8.6.7** [`src/pages/archive.astro`](repo/src/pages/archive.astro) — lista a partir de `placeholders.json` (7.33 decidido → ADR 008 / M9). *(Revisado: rota fina; filter placeholders → ArchiveGallery.)*
  - [ ] **8.6.8** [`src/pages/branding.astro`](repo/src/pages/branding.astro) / [`trabalhos.astro`](repo/src/pages/trabalhos.astro) — diretórios, alinhamento, preload de hover. *(Sessão pausada — 08/08/2026. Pós-M9: via `fetchCatalog`.)*
  - [ ] **8.6.9** [`src/components/pages-content/Showcase/Showcase.astro`](repo/src/components/pages-content/Showcase/Showcase.astro) — seções de viewport + Observer GSAP.
  - [ ] **8.6.10** [`src/pages/showcase/[slug].astro`](repo/apps/web/src/pages/showcase/[slug].astro) — `getStaticPaths`, Content Collection → mídia por seção.

  ### 8.7 Dados e Content Layer

  - [ ] **8.7.1** [`src/content.config.ts`](repo/apps/web/src/content.config.ts) — schema Zod da coleção `showcase` + o loader que lê o banco (ADR 010).
  - [ ] **8.7.2** [`packages/catalog/db/showcase/*.json`](repo/packages/catalog/db/showcase/) — um case completo (`leticia-piercer`) + stubs; campos `category` / `videoPreview` (7.10). *Movidos de `src/content/showcase/` em 04/09/2026 (M10): agora são o mirror do prefixo `catalogs/showcase/` no R2.*
  - [ ] **8.7.3** [`src/data/about.json`](repo/src/data/about.json) — conteúdo do About/Contato.
  - [ ] **8.7.4** [`src/data/placeholders.json`](repo/src/data/placeholders.json) — legado do script de placeholders (Acervo + hover misturados). **Sucessor (M9, path atualizado na M10):** `packages/catalog/db/*.manifest.json` ([ADR 008](repo/docs/architecture/008-media-catalog-and-storage-simulation.md), [ADR 010](repo/docs/architecture/010-r2-media-database.md)). Créditos em `docs/placeholders-credits.md`.

  ### 8.8 Tooling e configuração do repo

  - [ ] **8.8.1** [`package.json`](repo/package.json) — scripts (`dev`, `build`, `test`, `assets:*`, `audit:lighthouse`); Nano Stores removidos (ADR 006 / 7.6).
  - [ ] **8.8.2** [`tsconfig.json`](repo/tsconfig.json) — aliases `@components`, `@layouts`, `@styles` (`@stores` removido).
  - [ ] **8.8.3** [`biome.json`](repo/biome.json) — lint/format (ADR 004).
  - [ ] **8.8.4** [`vitest.config.ts`](repo/vitest.config.ts) / [`playwright.config.ts`](repo/playwright.config.ts) — unit vs E2E; browsers; `webServer` via preview.
  - [ ] **8.8.5** [`AGENTS.md`](repo/AGENTS.md) / [`README.md`](repo/README.md) — convenções obrigatórias e mapa do repo.

  ### 8.9 Scripts de assets e performance

  - [ ] **8.9.1** [`scripts/optimize-assets.js`](repo/scripts/optimize-assets.js) — brutos → WebP/AVIF em `public/`.
  - [ ] **8.9.2** [`scripts/fetch-placeholders.js`](repo/scripts/fetch-placeholders.js) — AIC API, header `AIC-User-Agent`, manifesto.
  - [ ] **8.9.3** [`scripts/lighthouse-baseline.js`](repo/scripts/lighthouse-baseline.js) + [`docs/performance/`](repo/docs/performance/) — CWV (7.18).

  ### 8.10 Testes (o que cada suíte garante)

  - [ ] **8.10.1** Unit: [`tests/unit/video-hover-race.test.ts`](repo/tests/unit/video-hover-race.test.ts), [`sanity.test.ts`](repo/tests/unit/sanity.test.ts). *(O antigo `gsap-lifecycle.test.ts` saiu com o registry — ver 8.1.3 / 7.17.)*
  - [ ] **8.10.2** E2E navegação / casca: `home-navigation` (incl. re-init Observer), `nav-menu`, `layout-bg-color`, `m6-02-navigation`.
  - [ ] **8.10.3** E2E UI por milestone: `m6-03`, `m6-04`, `m6-05`, `m6-06`, `showcase`, `seo`, `a11y`.
  - [ ] **8.10.4** [`tests/e2e/capture-baseline.spec.ts`](repo/tests/e2e/capture-baseline.spec.ts) — fotos para auditoria visual (não asserta).

  ### 8.11 ADRs (por quê das decisões)

  - [ ] **8.11.1** [ADR 001](repo/docs/architecture/001-frontend-tech-stack-and-ui-architecture.md) — stack e hierarquia de estado.
  - [ ] **8.11.2** [ADR 002](repo/docs/architecture/002-component-architecture.md) — casca persistente.
  - [ ] **8.11.3** [ADR 003](repo/docs/architecture/003-gsap-video-hover-race-conditions.md) — race no hover.
  - [ ] **8.11.4** [ADR 004](repo/docs/architecture/004-biome-as-toolchain.md) — Biome.
  - [ ] **8.11.5** [ADR 005](repo/docs/architecture/005-content-collections-content-layer.md) — Content Layer.
  - [ ] **8.11.6** [ADR 006](repo/docs/architecture/006-nano-stores-status.md) — Nano Stores removido (7.6).
  - [ ] **8.11.7** [ADR 007](repo/docs/architecture/007-background-media-format.md) — GIF/`<img>` vs MP4.
  - [ ] **8.11.8** [ADR 008](repo/docs/architecture/008-media-catalog-and-storage-simulation.md) — catálogos de mídia + simulação de storage (M9).
  - [ ] **8.11.9** [ADR 010](repo/docs/architecture/010-r2-media-database.md) — o R2 como banco de mídia e de configuração; ingestão das pastas de origem (M10).

- [x] **Milestone 9: Media Catalog & Storage Simulation**

  > **Objetivo técnico (architect, 11/08/2026):** simular storage remoto (Cloudflare R2/CDN) com **manifestos JSON** e fetch **async no build**, sem integrar a API real. A designer insere/remove/reordena Acervo e Diretórios editando só catálogos. Decisão: [ADR 008](repo/docs/architecture/008-media-catalog-and-storage-simulation.md). Visão: [`docs/specs/milestone-9/`](repo/docs/specs/milestone-9/README.md).
  >
  > **Não-objetivos:** R2 SDK, CMS/auth/UI de upload, fetch de catálogo no browser, migrar o corpo do Showcase para o manifesto.

  - [x] **[9.1 Contratos + mock client](repo/docs/specs/milestone-9/M9-01-contracts-and-mock-client.md)**: Zod Archive / Directory; `src/lib/storage` (`fetchCatalog`, `resolveMediaUrl`, materialize); `src/data/catalogs/*.manifest.json` populados a partir do estado atual; testes unitários de invariantes; envs `PUBLIC_MEDIA_BASE_URL` / `PUBLIC_MEDIA_MANIFEST_BASE` no `.env.example`. **Entregue 11/08/2026.**
  - [x] **[9.2 Migração das páginas + ops](repo/docs/specs/milestone-9/M9-02-page-migration-and-designer-ops.md)**: `archive.astro` / `branding.astro` / `trabalhos.astro` só via `fetchCatalog`; preloads intactos; `npm run catalogs:check`; ajustar ou isolar `placeholders.json` / `fetch-placeholders.js`; atualizar Estado da Implementação da ADR 008. **Entregue 11/08/2026** (`placeholders.json` legado; páginas não importam mais).
  - [x] **9.3 Docs de agente**: README/AGENTS já apontam catálogos; paths reais em `src/data/catalogs/` + `src/lib/storage/`.
  - [x] **9.4 Verificação**: `lint`, `typecheck`, `test`, `build`, E2E m6-04/m6-06 verdes (11/08/2026). Suíte E2E completa recomendada no CI.

- [x] **Milestone 10: Banco de mídia no R2**

  > **Objetivo (04/09/2026):** fechar o "fora de escopo" da M9 — o R2 passa a ser a fonte de verdade dos catálogos, dos cases **e** da configuração do site, com as pastas de origem da Gabi (`projetos/`, `archive/`) como interface de entrada. Decisão: [ADR 010](repo/docs/architecture/010-r2-media-database.md). Operação: [`docs/deploy/media-database.md`](repo/docs/deploy/media-database.md).
  >
  > **Não-objetivos:** rebuild automático do Pages por deploy hook; fetch de documento no browser; mover fontes/favicons/arte da Home para o R2 (são bundle de layout, não catálogo).

  - [x] **10.1 Contrato do banco**: `db.json` (índice raiz — o R2 público não lista objetos) e `site.json` (defaults de SEO + conteúdo de About/Contato), ambos com Zod. Os contratos Archive / Directory / Showcase seguem inalterados. **Entregue 04/09/2026.**
  - [x] **10.2 Mirror + política de leitura**: `packages/catalog/manifests/` e `apps/web/src/content/showcase/` viram `packages/catalog/db/`, espelho 1:1 do prefixo `catalogs/`. Leitura remote-first com fallback no mirror (`GABI_DB_SOURCE=auto|remote|local`). **Entregue 04/09/2026.**
  - [x] **10.3 Ingestão das pastas de origem**: planners puros (`@gabi/catalog/ingest`) + CLIs `db:ingest`, `db:push`, `db:pull`, `db:reindex`, `db:check`. Medição e derivados `.webp`/`.avif` com Sharp; `catalogs:check` virou apelido de `db:check`. **Entregue 04/09/2026.**
  - [x] **10.4 Consumo no site**: coleção `showcase` carregada do banco (loader próprio no lugar do `glob`); Layout/SeoHead, `/about` e `/contato` leem `site.json`; `src/data/about.json` removido. **Entregue 04/09/2026.**
  - [x] **10.5 Painel como escritor de primeira classe**: `POST /api/db/reindex` (lista o bucket via binding) e `PUT /api/config/site`; salvar um board reconstrói `db.json`; apagar projeto apaga o documento do case. Fecha o bug de "projeto criado no painel nunca aparecia no site". **Entregue 04/09/2026.**
  - [ ] **10.6 Rodar o ingest com o material da Gabi**: depende de `projetos/` e `archive/` na máquina dela — as pastas não estão no git. Até rodar, o mirror segue com os 6 cases de exemplo e as 50 peças de placeholder. Fecha na prática **7.1**, **6.4** e **6.6**.

- [ ] **Fila de fechamento (última hora)**

  > Itens **adiados de propósito** para o fim do projeto — não entram na ordem normal das milestones. Manter sempre como lista à parte.

  - [ ] **7.5 Domínio de produção** — trocar `site` em `astro.config.mjs` (hoje `https://gabi.archive`) pelo domínio real; impacta canonical / OG / JSON-LD. Fecha o resto da M6-01.

## 4. Notas Técnicas e Recursos
- **Repositório Original**: `~/Coding/gabi.archive`
- **Ambiente de Trabalho**: `~/Projects/gabi.archive/` (onde as análises, assets de design e `repo/` se concentram).
- **Branch ativa**: `interactive-coding` — Milestones 1 a 5 concluídas; M6 quase fechada (7.26 grafia fechada 11/08); M7 com 7.33 **decidido** (ADR 008); **7.5** na [fila de fechamento](#fila-de-fechamento-última-hora); **M8 Walkthrough em andamento** — cursor em **8.6.8**; **M9 entregue** (11/08/2026); **M10 entregue** (04/09/2026), menos **10.6**, que espera o material da Gabi.
- **Branch de referência**: `poc-structure` (contém snapshot da PoC anterior preservada para consulta).
- **Requisito de ambiente**: Node.js >= 22.12.0.
- **Organização de componentes (15/08/2026):** `src/components/ui/` (kit) e `src/components/pages-content/` (miolo das rotas). Imports: `@ui/HaloTitle/HaloTitle.astro`, `@pages-content/Home/Home.astro`. `ui` não importa `pages-content`.
- **Catálogos de mídia (11/08/2026):** após M9, listagens via `fetchCatalog` sobre manifestos JSON ([ADR 008](repo/docs/architecture/008-media-catalog-and-storage-simulation.md)); `placeholders.json` ficou legado do script de placeholders.
- **Banco de mídia (04/09/2026):** após M10, a fonte de verdade é o prefixo `catalogs/` do R2; `packages/catalog/db/` é o mirror versionado e o fallback do build ([ADR 010](repo/docs/architecture/010-r2-media-database.md)). Publicar conteúdo = organizar `projetos/` / `archive/` e rodar `npm run db:ingest -- --push`, seguido de rebuild do Pages.
- **Estado de verificação (04/08/2026; unitários atualizados após remoção do `gsap-lifecycle`)**: `lint`, `typecheck`, `build`, **5 testes unitários** (2 arquivos) e E2E em Chromium + Firefox + Mobile Chrome passando (WebKit omitido neste host sem `libavif16`). Baseline Lighthouse em `docs/performance/`.
- **Estado de verificação (04/09/2026, M10)**: `lint`, `typecheck` (0 erros nos dois apps e no pacote), `test` (**216 unitários**: 147 no web, 69 no catálogo), `build:web`, `build:admin` e `test:e2e:admin` (11/11) verdes. `test:e2e` do portfólio: **392 passam, 7 falham** — e as mesmas 7 falham em `main`, verificado em worktree limpa. São asserções de layout do Home/NavDrawer (z-index do rótulo de Trabalhos, arraste da colagem no Mobile Chrome, HUD de debug da Home, re-init do Observer no Firefox), sem relação com o banco de mídia. **Dívida pré-existente, não regressão.**

### Mapa da Documentação

| Documento | Assunto |
| :--- | :--- |
| [ADR 001](repo/docs/architecture/001-frontend-tech-stack-and-ui-architecture.md) | Stack tecnológica e hierarquia de gerenciamento de estado |
| [ADR 002](repo/docs/architecture/002-component-architecture.md) | Arquitetura de componentes, casca persistente e ciclo de vida |
| [ADR 003](repo/docs/architecture/003-gsap-video-hover-race-conditions.md) | Race conditions entre GSAP e mídia no hover |
| [ADR 004](repo/docs/architecture/004-biome-as-toolchain.md) | Biome no lugar de ESLint + Prettier |
| [ADR 005](repo/docs/architecture/005-content-collections-content-layer.md) | Content Collections com a Content Layer API do Astro v5 |
| [ADR 006](repo/docs/architecture/006-nano-stores-status.md) | Nano Stores removido (nunca usado; 7.6) |
| [ADR 007](repo/docs/architecture/007-background-media-format.md) | Mídia de fundo em GIF/`<img>` no lugar de MP4/`<video>` |
| [ADR 008](repo/docs/architecture/008-media-catalog-and-storage-simulation.md) | Catálogos de mídia (Archive / Directory) + simulação de storage remoto |
| [ADR 009](repo/docs/architecture/009-admin-monorepo-and-cloudflare-access.md) | Dois apps, duas origens, Access no painel |
| [ADR 010](repo/docs/architecture/010-r2-media-database.md) | O R2 como banco de mídia e de configuração; ingestão de `projetos/` e `archive/` |
| [Banco de mídia — runbook](repo/docs/deploy/media-database.md) | Como publicar conteúdo, convenções das pastas de origem, diagnóstico |
| [README](repo/README.md) | Comandos, pré-requisitos e estrutura de diretórios |
| [AGENTS.md](repo/AGENTS.md) | Convenções obrigatórias de trabalho no repositório |
| [Specs da Milestone 6](repo/docs/specs/milestone-6/) | Auditoria visual: mockup contra o renderizado, tela a tela |
| [Specs da Milestone 9](repo/docs/specs/milestone-9/) | Contratos de catálogo, mock client, migração das listagens |
| [Créditos dos placeholders](repo/docs/placeholders-credits.md) | Procedência das imagens temporárias de domínio público |
| [Lighthouse baseline](repo/docs/performance/lighthouse-baseline.md) | Medição CWV / Lighthouse (item 7.18) |
| [Milestone 8 — Walkthrough](#milestone-8-walkthrough--compreensão-total-do-código) | Fila de estudo arquivo a arquivo (páginas, componentes, libs, testes, ADRs) |
| [Milestone 9 — Media Catalog](#milestone-9-media-catalog--storage-simulation) | Simulação de storage + CRUD de ordem via manifestos |
| [Milestone 10 — Banco de mídia no R2](#milestone-10-banco-de-mídia-no-r2) | R2 como fonte de verdade + ingestão das pastas de origem |
| [Fila de fechamento](#fila-de-fechamento-última-hora) | Itens adiados para o fim (ex.: domínio 7.5) |
| `description.md` | Dossiê funcional original (UX, rotas, comportamento) |

> **Nota de convenção:** em 02/08/2026 o `ECOSYSTEM.md` descrevia `doc/` (singular) alinhado a este projeto. Em **11/08/2026** a pasta foi migrada para **`docs/`** (item 7.23) e o ecossistema foi atualizado de novo — caminho canônico: `repo/docs/{architecture,specs}/`.

### Histórico de Rollback
Em 27/07/2026, a estrutura Astro criada durante a PoC (scaffolding, layouts, componentes NavMenu, DynamicTitle, VideoHoverArea, páginas e estilos SCSS) foi **deliberadamente destruída** (commit `479701e`) para um recomeço limpo na branch `interactive-coding`. Os ADRs e a documentação de arquitetura foram preservados. O estado da PoC pode ser consultado na branch `poc-structure` para referência de implementações anteriores.

*Nota terminológica:* o componente citado acima como `VideoHoverArea` foi reconstruído com o nome `VideoHoverTrigger`, que é o nome vigente no código. O nome antigo é mantido neste parágrafo por ser registro histórico do que existia à época do rollback.

### Reconstrução da Fundação Frontend (Milestone 2 Concluída)
Em 28/07/2026, a fundação frontend foi reconstruída na branch `interactive-coding` (commit `8dbda17`), estabelecendo uma base modular alinhada com os ADRs 001, 002 e 003:
- **Stack Tecnológica**: Astro 7 + Sass/SCSS + GSAP 3 + Nano Stores (`nanostores`, `@nanostores/persistent`).
- **Layout Base**: `Layout.astro` com Viewport Lock (`100vw`/`100dvh`, `overflow: hidden`) e View Transitions (`ClientRouter`). *Atualização:* o gerenciador global `__gsapCleanups` / `gsap-lifecycle` que existiu nessa época foi aposentado; cleanup GSAP é colocalizado em Home e ArchiveGallery.
- **Componente Core**: `DynamicTitle.astro` com tipografia híbrida (primeira letra em PF Pixel Script, restante em Aptos Display) e suporte a acessibilidade.
- **Estruturação de Rotas**: Scaffolding de `index.astro`, `about.astro`, `branding.astro`, `contato.astro`, `trabalhos.astro`, `archive.astro`, e `showcase/[slug].astro`.

*Atualização de 02/08/2026:* das quatro tecnologias listadas acima, **o Nano Stores nunca chegou a ser utilizado**. *Atualização de 11/08/2026:* pacotes e alias removidos — ver [ADR 006](repo/docs/architecture/006-nano-stores-status.md) e o item 7.6.

### Estratégia de Assets
*Concluída na tarefa 4.7, em 30/07/2026.* Esta seção descrevia um pipeline pendente para uma "Milestone 3.7" que nunca existiu na numeração final do roadmap — a tarefa correspondente é a **M4-07**.

Os assets brutos ficam em `~/Projects/gabi.archive/assets/` (cerca de 79 MB, incluindo GIFs de até 21 MB e um PSD de 34 MB) e **não são versionados**. O que foi efetivamente entregue em `repo/public/`:

- **Imagens**: convertidas para WebP com fallback PNG, servidas pelo componente `ResponsiveImage` via `<picture>`. *Atualização de 03/08/2026:* AVIF entrou como primeira opção do `<picture>` (M6-03) — `optimize-assets.js` e `fetch-placeholders.js` passaram a gerar `.avif` junto do `.webp`, e os 12 arquivos hoje em uso já têm o par gerado retroativamente.
- **GIFs**: **não** foram convertidos para WebM/MP4. As prévias de hover e a mídia da home continuam em GIF, decisão registrada no [ADR 007](repo/docs/architecture/007-background-media-format.md) e pendente de reavaliação no item 7.7.
- **Pipeline**: `repo/scripts/optimize-assets.js` (npm `assets:optimize`) copia/converte com `sharp`; a origem dos brutos é configurável (CLI / env / layout do wrapper).

### Placeholders de domínio público (03/08/2026)

O Acervo e os dois diretórios rodavam com o que havia à mão — coelhos, chaveiro, relógio, o mesmo GIF repetido em dois Cases — nada disso relacionado ao que as pranchas mostram. Enquanto a arte real não chega, as três rotas passaram a usar **obras de domínio público do [Art Institute of Chicago](https://www.artic.edu/)**.

- **Script**: `repo/scripts/fetch-placeholders.js`, ligado a `npm run assets:placeholders`. Busca por temas próximos ao mockup (cavalo, flor, botânica, gravura, padrão têxtil), filtra por `is_public_domain: true` e por tipo de obra — objeto tridimensional é o que a busca textual mais devolve e o que mais destoa —, baixa o IIIF a 843 px e converte para WebP com `sharp`.
- **Detalhe que custa tempo se não estiver escrito**: o IIIF do museu responde **403 sem o header `AIC-User-Agent`**, e limita a taxa de requisições. O script trata os dois casos com repetição espaçada e candidatos de reserva.
- **Saídas**: `public/images/archive/ph-*` (dez+ peças), `public/images/hover/*` (seis mídias de hover), o manifesto legado `src/data/placeholders.json` e os créditos em [`docs/placeholders-credits.md`](repo/docs/placeholders-credits.md). **Sucessor, desde a M9:** os catálogos em `packages/catalog/db/` — `placeholders.json` não alimenta mais nenhuma página, e desde a M10 os bytes vivem no R2 ([ADR 008](repo/docs/architecture/008-media-catalog-and-storage-simulation.md), [ADR 010](repo/docs/architecture/010-r2-media-database.md)).
- **São temporários.** Não são trabalho da Gabi e precisam sair do projeto quando a arte definitiva entrar. Os assets originais que saíram de cena continuam versionados em `public/` (item 7.8).
