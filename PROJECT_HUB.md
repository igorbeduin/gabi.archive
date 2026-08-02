# Projeto: gabi.archive

## 1. Visão Geral
Site portfólio focado em exibição de conteúdo estático para uma designer.
Alta performance, sem sistema de login, estruturado a partir de um PDF de mockup criado no Illustrator e um sitemap fornecido.

O traço definidor do produto é a **viewport travada**: em quase todas as telas não há rolagem nativa, e o avanço entre seções é obtido interceptando a intenção de scroll (roda, toque, ponteiro) com o `Observer` do GSAP. Apenas duas telas rompem essa regra deliberadamente — o **Archive**, que rola na horizontal, e o **Showcase**, que rola livremente na vertical.

## 2. Linguagem Ubíqua (Glossário)
Para garantir coerência entre os requisitos de negócio e o código, definimos os seguintes termos padronizados:

- **Case / Project**: Cada trabalho de design ou projeto da Gabi. No código: variáveis `project`, componente `ProjectCard`.
- **Showcase (Trabalho de Destaque)**: A tela de detalhamento imersiva de um Case específico com scroll vertical infinito. No código: `ShowcaseLayout`, rota `/showcase/[slug]`. O conteúdo vem de `src/content/showcase/*.json`.
- **Archive (Acervo)**: A galeria de experimentos e artes menores, com scroll horizontal. No código: `ArchiveGallery`, `ArchiveItem`.
- **Directory (Diretório)**: Nome genérico das duas rotas de listagem de Cases — **Branding** e **Trabalhos Selecionados**. Compartilham estrutura e mecânica de hover, e diferem pelo alinhamento do texto (Branding à esquerda, Trabalhos à direita). No código: classe CSS `.directory` em `branding.astro` e `trabalhos.astro`.
- **Branding**: Diretório dos Cases de identidade visual. Também é o valor `category: 'branding'` no schema de conteúdo.
- **Trabalhos (Trabalhos Selecionados)**: Diretório dos demais projetos de destaque. Também é o valor `category: 'trabalhos'`.
- **Floating Nav / NavMenu**: O menu de navegação flutuante global (ícone de flor). No código: `NavMenu`, `NavDrawer`.
- **Dynamic Title**: O padrão visual onde a primeira letra possui fonte pixelada e o restante possui a fonte base. No código: `DynamicTitle`.
- **Background Player**: O gerenciador global da camada de mídia em tela cheia exibida no hover. No código: `GlobalBackgroundVideo`. **O nome diz "video", mas o meio atual é um GIF renderizado em `<img>`** — o termo designa o papel (camada de mídia de fundo), não o formato. Ver [ADR 007](repo/doc/architecture/007-background-media-format.md).
- **Hover Area / Trigger**: Os textos que o usuário passa o mouse por cima para ativar os vídeos de background. No código: `VideoHoverTrigger`.
  - *Termo histórico:* durante a PoC este componente se chamava `VideoHoverArea`. Esse nome aparece no histórico de rollback abaixo e não existe mais no código.
- **Viewport travado**: A regra de layout `100vw` × `100dvh` com `overflow: hidden`, aplicada pelo `Layout.astro`. Usa `dvh` (dynamic viewport height) e não `vh`, para não ser cortado pela barra de endereço em navegadores móveis.

## 3. Milestones (Planejamento)

- [x] **Milestone 1: Ingestão de Contexto e Setup Base**
  - [x] Criação da estrutura de diretórios (`~/Projects/gabi.archive` e `~/Coding/gabi.archive`)
  - [x] Setup do repositório Git local e link simbólico `repo/`
  - [x] Recebimento e análise do PDF do Illustrator (via description.md)
  - [x] Revisão do Sitemap e definições de navegação
  - [x] Definição oficial da Stack Tecnológica (Astro, Sass/SCSS, GSAP, Nano Stores)

- [x] **Milestone 2: Construção da Fundação Frontend**
  - [x] **[2.1 Init](repo/doc/specs/milestone-2/M2-01-astro-project-init.md)**: Inicializar projeto Astro em `repo/` com suporte a SCSS e GSAP.
  - [x] **[2.2 Styles](repo/doc/specs/milestone-2/M2-02-global-styles-config.md)**: Configurar variáveis globais de estilo (`src/styles/_variables.scss` e `_typography.scss`): Cores, tipografia.
  - [x] **[2.3 Layout](repo/doc/specs/milestone-2/M2-03-layout-viewport-lock.md)**: Criar o `Layout.astro` principal travando o Viewport (100vh/100vw, `overflow: hidden`).
  - [x] **[2.4 DynamicTitle](repo/doc/specs/milestone-2/M2-04-dynamic-title-component.md)**: Desenvolver componente base `DynamicTitle.astro` (tipografia híbrida).
  - [x] **[2.5 Pages](repo/doc/specs/milestone-2/M2-05-static-page-scaffolding.md)**: Criar as páginas estáticas vazias vinculadas ao `Layout.astro` (index, about, contato, archive, branding, trabalhos).

- [x] **Milestone 3: Qualidade e Testes (TDD)**
  - [x] **[3.0 Biome]**: Instalação e configuração do Biome (linter e formatador de código com scripts `lint`, `lint:fix` e `format`). Decisão registrada no [ADR 004](repo/doc/architecture/004-biome-as-toolchain.md).
  - [x] **[3.1 Vitest](repo/doc/specs/milestone-3/M3-01-vitest-setup.md)**: Configurar o Vitest no projeto Astro para permitir testes unitários e de componentes DOM.
  - [x] **[3.2 Playwright](repo/doc/specs/milestone-3/M3-02-playwright-setup.md)**: Configurar o Playwright para testes End-to-End e interações de interface.
  - [x] **[3.3 TDD Core Mechanics](repo/doc/specs/milestone-3/M3-03-tdd-core-mechanics.md)**: Planejar os testes críticos de arquitetura (ADRs) contra regressões (GSAP, ViewTransitions).
    - Detalhamento em **[TDD Playbook](repo/doc/specs/milestone-3/M3-03-tdd-playbook.md)** (cenários Red/Green).
    - ⚠️ **O planejamento foi entregue, os testes não.** Os três arquivos de teste previstos (`gsap-lifecycle.test.ts`, `video-hover-race.test.ts`, `home-navigation.spec.ts`) nunca foram escritos. Encaminhado para a Milestone 7.

- [x] **Milestone 4: Desenvolvimento de Funcionalidades e Telas**
  - [x] **[4.1 Global Components](repo/doc/specs/milestone-4/M4-01-global-components.md)**: Desenvolver `NavMenu.astro` (flor + drawer) e `ReturnButton.astro` com transições de estado.
  - [x] **[4.2 Home](repo/doc/specs/milestone-4/M4-02-home-gsap-animations.md)**: Implementar animações GSAP Observer no arquivo `index.astro`.
  - [x] **[4.3 Rotas Base](repo/doc/specs/milestone-4/M4-03-about-contact-routes.md)**: Montar layouts fluidos de `about.astro` e `contato.astro`.
  - [x] **[4.4 O Acervo (Archive)](repo/doc/specs/milestone-4/M4-04-archive-gallery.md)**: Codificar `ArchiveGallery.astro` e `ArchiveItem.astro` (scroll horizontal + tooltip).
  - [x] **[4.5 Diretórios com Vídeo](repo/doc/specs/milestone-4/M4-05-video-hover-directories.md)**: Integrar `GlobalBackgroundVideo` e `VideoHoverTrigger` nas páginas `branding.astro` e `trabalhos.astro` utilizando a lógica Anti-Race Condition aprovada.
  - [x] **[4.6 Showcase (Template)](repo/doc/specs/milestone-4/M4-06-showcase-template.md)**: Criar o layout `/showcase/[slug].astro` com scroll vertical livre. Estratégia de conteúdo no [ADR 005](repo/doc/architecture/005-content-collections-content-layer.md).
  - [x] **[4.7 Assets](repo/doc/specs/milestone-4/M4-07-media-assets-integration.md)**: Integrar mídias disponíveis e adicionar placeholders de carregamento.

- [x] **Milestone 5: Otimização e Entrega**
  - [x] **[5.1 SEO Estrutural](repo/doc/specs/milestone-5/M5-01-seo-structural.md)**: Implementar componente `<SeoHead.astro>` com tags dinâmicas.
  - [x] **[5.2 Performance (Core Web Vitals)](repo/doc/specs/milestone-5/M5-02-performance-cwv.md)**: Pre-fetching de vídeos, lazy-loading (LCP).
  - [x] **[5.3 Acessibilidade (a11y)](repo/doc/specs/milestone-5/M5-03-accessibility.md)**: Estados ARIA e foco no teclado.

---

### 🔧 Etapa Intermediária: Auditoria e Consolidação Documental (02/08/2026)

> **Esta etapa não fazia parte do plano original.** Foi inserida entre as Milestones 5 e 6 como trabalho de higiene, a pedido do dono do projeto, depois que um levantamento preliminar apontou divergências acumuladas entre documentação, specs e código. **Não avança o roadmap** e não substitui a Milestone 6.

- [x] **A.1 Leitura integral**: Varredura completa de `src/`, `doc/`, `tests/`, `scripts/` e configurações da raiz.
- [x] **A.2 Correção de inconsistências**: Numeração das milestones nos títulos e referências cruzadas das 19 specs (arquivos em `milestone-4/` se intitulavam `M3-xx` e os de `milestone-5/`, `M4-xx`); versão do Node; comando do `webServer` do Playwright; notas técnicas deste hub.
- [x] **A.3 Code review e correções de baixo risco**: Race condition entre triggers de hover, `Observer` sem destruição no Acervo, limpeza global demais na home, guard de reentrada do Background Player, listeners duplicados no `ResponsiveImage`, empilhamento de handlers no focus trap do menu e `aria-hidden` incompleto no `DynamicTitle`.
- [x] **A.4 Ferramentas ausentes**: Scripts `test:e2e`, `test:e2e:ui` e `typecheck`; `sharp` declarado explicitamente; campo `name` do `package.json` preenchido.
- [x] **A.5 Reescrita semântica da documentação**: ADRs 001–003 na estrutura canônica com bloco de estado de implementação; quatro ADRs novos (004 Biome, 005 Content Layer, 006 Nano Stores, 007 formato da mídia de fundo); bloco **Estado Final** nas 19 specs; `README.md`, `AGENTS.md` e glossário reescritos.
- [x] **A.6 Registro de pendências**: Tudo que exigia decisão do dono do projeto foi para a Milestone 7, sem alteração de comportamento.

**Verificação ao fim da etapa:** `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` e `npm run test:e2e` — todos passando.

---

- [ ] **Milestone 6: Revisão Final Assistida (Mentoria)**
  - [ ] **6.1 Layouts & SEO**: `Layout.astro`, `SeoHead.astro`.
  - [ ] **6.2 Componentes de Navegação**: `NavMenu.astro`, `NavDrawer.astro`, `ReturnButton.astro`.
  - [ ] **6.3 Componentes Globais/Interativos**: `DynamicTitle.astro`, `ResponsiveImage.astro`, `GlobalBackgroundVideo.astro`, `VideoHoverTrigger.astro`.
  - [ ] **6.4 Estruturas de Exibição**: `ArchiveGallery.astro`, `ArchiveItem.astro`, `ProjectCard.astro`, `ShowcaseLayout.astro`.
  - [ ] **6.5 Páginas Estáticas Core**: `index.astro`, `about.astro`, `contato.astro`.
  - [ ] **6.6 Páginas de Portfólio (Vitrine)**: `archive.astro`, `branding.astro`, `trabalhos.astro`, `showcase/[slug].astro`.

- [ ] **Milestone 7: Resolução de Pendências**

  > Itens levantados na auditoria de 02/08/2026 que **exigem decisão do dono do projeto**. Nenhum foi resolvido pela auditoria: em todos, o caminho conservador foi escolher a opção que preserva o comportamento atual.

  **Conteúdo e produto**

  - [ ] **7.1 Links de Showcase quebrados.** `branding.astro` e `trabalhos.astro` linkam para `/showcase/langart`, `/showcase/catarine-camargo`, `/showcase/trabalho-um` e outros, mas só existe `src/content/showcase/leticia-piercer.json`. Como `getStaticPaths()` deriva as rotas da coleção, **esses links retornam 404 no site publicado**. Opções: (a) cadastrar o JSON de cada Case; (b) remover o link dos Cases sem conteúdo, deixando só o hover; (c) criar uma página de "em breve". *Provisório:* nada foi alterado. **Decisão necessária:** qual das três, e quem produz o conteúdo dos Cases faltantes.
  - [ ] **7.2 Conteúdo placeholder.** Duas das três seções da home ("em desenvolvimento"), o bloco de trajetória do About, o CTA do Contato e os dados reais de e-mail/Instagram continuam vazios ou fictícios. Os Cases de `/trabalhos` usam nomes genéricos ("Trabalho Um"), e não os projetos reais citados no dossiê (Fylhas do Dragão, A Leste, Djs Gostosas). *Provisório:* mantido como está. **Decisão necessária:** o conteúdo editorial definitivo.
  - [ ] **7.3 Vídeo de hover duplicado.** O Case da Catarine em `branding.astro` aponta para `/videos/hover/leticia.gif`. *Provisório:* mantido. **Decisão necessária:** fornecer a mídia correta.
  - [ ] **7.4 Item repetido no Acervo.** O item `chaveiro` aparece duas vezes na lista de `archive.astro`. Pode ser intencional (preencher a segunda fileira do carrossel) ou engano. *Provisório:* mantido. **Decisão necessária:** confirmar se é proposital.

  **Domínio e publicação**

  - [ ] **7.5 O domínio configurado não é válido.** `astro.config.mjs` declara `site: 'https://gabi.archive'`, mas `.archive` não é um TLD delegado na internet. Toda URL canônica, `og:url` e `og:image` absoluta gerada no build aponta para um endereço inexistente. Isso não quebra nada em desenvolvimento e quebra tudo em compartilhamento e indexação assim que o site for ao ar. *Provisório:* valor mantido, para não inventar um domínio. **Decisão necessária:** o domínio real de produção.

  **Arquitetura e dependências**

  - [ ] **7.6 Destino do Nano Stores.** `nanostores` e `@nanostores/persistent` são dependências de produção declaradas e **nunca importadas**; `src/stores/` está vazio e o alias `@stores/*` aponta para o nada. O motivo é que `transition:persist` absorveu o caso de uso previsto. Contexto completo no [ADR 006](repo/doc/architecture/006-nano-stores-status.md). Opções: (a) desinstalar, apagar `src/stores/` e remover o alias; (b) manter reservado. *Provisório:* mantido e documentado. **Decisão necessária:** remover ou manter.
  - [ ] **7.7 Formato da mídia de fundo: GIF ou MP4.** A implementação usa GIF em `<img>`, divergindo do previsto nos ADRs 003 e na spec M4-05. Isso elimina por construção a race condition de `play()`/`pause()`, mas os GIFs de origem chegam a 21 MB. Contexto no [ADR 007](repo/doc/architecture/007-background-media-format.md). *Provisório:* GIF mantido. **Decisão necessária:** aceitar o custo de banda ou investir na conversão para MP4 (o que reabre a necessidade do guard de Promise).
  - [ ] **7.8 Assets órfãos em `public/`.** Não são referenciados por nenhum arquivo de `src/`: sete MP4 (`catarine`, `dummy`, `estudo3`, `langart`, `leticia`, `projeto2`, `trabalho1`), quatro PNG na raiz de `public/images/` (`coelho_full`, `coelho_head`, `panel`, `relogio`) e duas fontes não declaradas em `_typography.scss` (`aptosdisplayitalic.ttf`, `aptosdisplaybolditalic.ttf`). *Provisório:* nada removido — apagar mídia versionada é irreversível. **Decisão necessária:** autorizar a limpeza, item a item.
  - [ ] **7.9 Fontes duplicadas fora do repositório.** `~/Projects/gabi.archive/fonts/` contém os mesmos 9 arquivos de `repo/public/fonts/`, byte a byte idênticos (verificado por checksum). A cópia do wrapper não é usada por nada. *Provisório:* mantida. **Decisão necessária:** apagar a cópia do wrapper.
  - [ ] **7.10 Campos de schema sem uso.** `category` e `videoPreview` existem no schema da coleção de Showcase e não são lidos por nenhum componente. *Provisório:* mantidos. **Decisão necessária:** implementar o filtro por categoria que eles anteciparam, ou removê-los.

  **Acessibilidade e UX** *(todos alteram comportamento percebido, por isso não foram aplicados)*

  - [ ] **7.11 Rodapé da home não navega.** Os rótulos (About, Archive, Branding…) são renderizados com `DynamicTitle` sem envoltório `<a>`: parecem navegação, mas não são clicáveis nem alcançáveis por teclado. **Decisão necessária:** transformar em links ou assumir como elemento decorativo.
  - [ ] **7.12 Drawer fechado continua no fluxo de foco.** É ocultado por opacidade e `pointer-events`, então seus links ainda podem ser alcançados por `Tab` com o menu fechado. A correção (`inert`, `visibility: hidden` ou `aria-hidden`) muda a ordem de tabulação.
  - [ ] **7.13 `prefers-reduced-motion` não alcança o GSAP fora da home.** O drawer do menu e o scroll horizontal do Acervo continuam animando com a preferência ativa, porque a regra CSS não afeta animações em JavaScript.
  - [ ] **7.14 Hover e tooltip são exclusivos do mouse.** A prévia de vídeo nos diretórios e o tooltip de metadados no Acervo não têm equivalente por foco de teclado.
  - [ ] **7.15 Hierarquia de headings.** A home não tem `<h1>` na seção ativa; `/branding` e `/trabalhos` têm vários `<h2>` sem um `<h1>` que os anteceda.
  - [ ] **7.16 A flor do menu não se adapta a fundos escuros.** Critério de aceite da M4-01 não cumprido: a classe `.nav-trigger--light` existe no CSS mas nunca é aplicada, porque o `data-bgColor` no `body` que a acionaria nunca foi implementado. Em `/contato` o ícone fica na versão clara.

  **Qualidade e verificação**

  - [ ] **7.17 Escrever os três testes de TDD planejados na M3-03.** `gsap-lifecycle.test.ts`, `video-hover-race.test.ts` e `home-navigation.spec.ts` nunca foram escritos. Os bugs corrigidos na auditoria estavam exatamente nesses caminhos e nenhum teste os pegou. O playbook precisa de dois ajustes antes (o cenário pressupõe `<video>` e menciona um evento `video-intent-leave` que não existe).
  - [ ] **7.18 Medir Core Web Vitals.** Nenhuma das metas numéricas da M5-02 (Lighthouse ≥ 90, LCP < 2,5 s, CLS < 0,1, INP < 200 ms) foi medida. Não há axe-core para o critério de acessibilidade da M5-03.
  - [ ] **7.19 Cobertura cross-browser.** O Playwright roda só em Chromium; Firefox, WebKit e viewports móveis estão comentados no `playwright.config.ts`.
  - [ ] **7.20 Otimizações de peso não aplicadas.** Fontes seguem em `.ttf` (converter para `.woff2` economizaria 30–50% sem perda visual) e as chamadas de `ResponsiveImage` raramente informam `width`/`height`, deixando o CLS desprotegido.
  - [ ] **7.21 Débitos de configuração.** `biome.json` usa o campo `linter.recommended`, já sinalizado como descontinuado pelo Biome 2.5.6 em favor de `preset` (migração via `biome migrate` pode alterar o conjunto de regras ativas). O `z` reexportado por `astro:content` também está descontinuado e gera hints no `astro check`. `tests/setup.ts` está vazio, `tests/e2e/example.spec.ts` é redundante com `seo.spec.ts`, e `@testing-library/dom` e `@types/estree` são dependências declaradas e nunca importadas.
  - [ ] **7.22 `scripts/optimize-assets.js` não é reproduzível.** O diretório de origem está cravado como caminho absoluto da máquina do autor (`/home/igorbeduin/Projects/gabi.archive/assets`) e o script não está ligado a nenhum script npm.

  **Estrutura de documentação**

  - [ ] **7.23 Avaliar a migração de `doc/` para `docs/`.** O motivo é funcional, não estético: **`docs/` é a pasta que o GitHub serve nativamente**, tanto no GitHub Pages (opção "deploy from branch → /docs") quanto na renderização de documentação do repositório. Com `doc/`, publicar a documentação como site exigiria mover a pasta ou configurar uma GitHub Action.
    - *Custo real da migração (medido em 02/08/2026):* um `git mv doc docs` mais **40 referências em 3 arquivos** — `README.md`, `AGENTS.md` e este `PROJECT_HUB.md`. Os 36 links relativos internos (`../architecture/…`) **sobrevivem intactos**, porque a árvore inteira se move junto. É trabalho de minutos.
    - *Impacto no ecossistema:* o `ECOSYSTEM.md` acabou de ser alinhado para `doc/`. Migrar exigiria alinhá-lo de volta para `docs/` — mudança de uma linha no diagrama e uma na tabela de convenções, já que este é o único projeto real do workspace.
    - *Provisório:* mantido `doc/`, com o `ECOSYSTEM.md` ajustado para descrever a prática atual. **Decisão necessária:** migrar para `docs/` visando publicação da documentação no GitHub, ou manter `doc/` e resolver a publicação por Action quando (e se) ela for necessária.

## 4. Notas Técnicas e Recursos
- **Repositório Original**: `~/Coding/gabi.archive`
- **Ambiente de Trabalho**: `~/Projects/gabi.archive/` (onde as análises, assets de design e `repo/` se concentram).
- **Branch ativa**: `interactive-coding` — Milestones 1 a 5 concluídas, mais a etapa intermediária de auditoria (02/08/2026). **Milestone 6 aberta e ainda não iniciada.**
- **Branch de referência**: `poc-structure` (contém snapshot da PoC anterior preservada para consulta).
- **Requisito de ambiente**: Node.js >= 22.12.0.
- **Estado de verificação (02/08/2026)**: `lint`, `typecheck`, `build`, 2 testes unitários e 4 testes E2E passando.

### Mapa da Documentação

| Documento | Assunto |
| :--- | :--- |
| [ADR 001](repo/doc/architecture/001-frontend-tech-stack-and-ui-architecture.md) | Stack tecnológica e hierarquia de gerenciamento de estado |
| [ADR 002](repo/doc/architecture/002-component-architecture.md) | Arquitetura de componentes, casca persistente e ciclo de vida |
| [ADR 003](repo/doc/architecture/003-gsap-video-hover-race-conditions.md) | Race conditions entre GSAP e mídia no hover |
| [ADR 004](repo/doc/architecture/004-biome-as-toolchain.md) | Biome no lugar de ESLint + Prettier |
| [ADR 005](repo/doc/architecture/005-content-collections-content-layer.md) | Content Collections com a Content Layer API do Astro v5 |
| [ADR 006](repo/doc/architecture/006-nano-stores-status.md) | Situação do Nano Stores (declarado, nunca usado) |
| [ADR 007](repo/doc/architecture/007-background-media-format.md) | Mídia de fundo em GIF/`<img>` no lugar de MP4/`<video>` |
| [README](repo/README.md) | Comandos, pré-requisitos e estrutura de diretórios |
| [AGENTS.md](repo/AGENTS.md) | Convenções obrigatórias de trabalho no repositório |
| `description.md` | Dossiê funcional original (UX, rotas, comportamento) |

> **Nota de convenção:** o `ECOSYSTEM.md` do workspace indicava `docs/` como pasta de documentação, enquanto este projeto usa **`doc/`** (singular). Em 02/08/2026 a convenção do ecossistema foi **alinhada ao que este projeto pratica**: o `ECOSYSTEM.md` passou a descrever `doc/` com a subdivisão `architecture/` e `specs/`, e ganhou uma seção de convenções de documentação (nomenclatura de ADR e de Tech Spec, regra do bloco Estado Final, imutabilidade de ADR). Os templates que faltavam foram criados em `~/Projects/_template/` (`ADR_TEMPLATE.md` e `TECH_SPEC_TEMPLATE.md`).
>
> A migração para `docs/` **não** foi descartada — ela tem um argumento funcional próprio (integração nativa com GitHub Pages) e está registrada como pendência no item **7.23**.

### Histórico de Rollback
Em 27/07/2026, a estrutura Astro criada durante a PoC (scaffolding, layouts, componentes NavMenu, DynamicTitle, VideoHoverArea, páginas e estilos SCSS) foi **deliberadamente destruída** (commit `479701e`) para um recomeço limpo na branch `interactive-coding`. Os ADRs e a documentação de arquitetura foram preservados. O estado da PoC pode ser consultado na branch `poc-structure` para referência de implementações anteriores.

*Nota terminológica:* o componente citado acima como `VideoHoverArea` foi reconstruído com o nome `VideoHoverTrigger`, que é o nome vigente no código. O nome antigo é mantido neste parágrafo por ser registro histórico do que existia à época do rollback.

### Reconstrução da Fundação Frontend (Milestone 2 Concluída)
Em 28/07/2026, a fundação frontend foi reconstruída na branch `interactive-coding` (commit `8dbda17`), estabelecendo uma base modular alinhada com os ADRs 001, 002 e 003:
- **Stack Tecnológica**: Astro 7 + Sass/SCSS + GSAP 3 + Nano Stores (`nanostores`, `@nanostores/persistent`).
- **Layout Base**: `Layout.astro` com Viewport Lock (`100vw`/`100dvh`, `overflow: hidden`), View Transitions (`ClientRouter`) e gerenciador de ciclo de vida GSAP (`astro:before-swap`).
- **Componente Core**: `DynamicTitle.astro` com tipografia híbrida (primeira letra em PF Pixel Script, restante em Aptos Display) e suporte a acessibilidade.
- **Estruturação de Rotas**: Scaffolding de `index.astro`, `about.astro`, `branding.astro`, `contato.astro`, `trabalhos.astro`, `archive.astro`, e `showcase/[slug].astro`.

*Atualização de 02/08/2026:* das quatro tecnologias listadas acima, **o Nano Stores nunca chegou a ser utilizado** — ver [ADR 006](repo/doc/architecture/006-nano-stores-status.md) e o item 7.6.

### Estratégia de Assets
*Concluída na tarefa 4.7, em 30/07/2026.* Esta seção descrevia um pipeline pendente para uma "Milestone 3.7" que nunca existiu na numeração final do roadmap — a tarefa correspondente é a **M4-07**.

Os assets brutos ficam em `~/Projects/gabi.archive/assets/` (cerca de 79 MB, incluindo GIFs de até 21 MB e um PSD de 34 MB) e **não são versionados**. O que foi efetivamente entregue em `repo/public/`:

- **Imagens**: convertidas para WebP com fallback PNG, servidas pelo componente `ResponsiveImage` via `<picture>`. **AVIF não foi implementado**, apesar de previsto na spec.
- **GIFs**: **não** foram convertidos para WebM/MP4. As prévias de hover e a mídia da home continuam em GIF, decisão registrada no [ADR 007](repo/doc/architecture/007-background-media-format.md) e pendente de reavaliação no item 7.7.
- **Pipeline**: `repo/scripts/optimize-assets.js` executa a cópia e a conversão para WebP usando `sharp`, mas foi rodado manualmente e não está ligado a nenhum script npm (item 7.22).
