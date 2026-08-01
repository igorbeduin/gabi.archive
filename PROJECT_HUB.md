# Projeto: gabi.archive

## 1. Visão Geral
Site portfólio focado em exibição de conteúdo estático para uma designer.
Alta performance, sem sistema de login, estruturado a partir de um PDF de mockup criado no Illustrator e um sitemap fornecido.

## 2. Linguagem Ubíqua (Glossário)
Para garantir coerência entre os requisitos de negócio e o código, definimos os seguintes termos padronizados:

- **Case / Project**: Cada trabalho de design ou projeto da Gabi. No código: variáveis `project`, componente `ProjectCard`.
- **Showcase (Trabalho de Destaque)**: A tela de detalhamento imersiva de um Case específico com scroll vertical infinito. No código: `ShowcaseLayout`, rota `/showcase/[slug]`.
- **Archive (Acervo)**: A galeria de experimentos e artes menores, com scroll horizontal. No código: `ArchiveGallery`, `ArchiveItem`.
- **Floating Nav / NavMenu**: O menu de navegação flutuante global (ícone de flor). No código: `NavMenu`, `NavDrawer`.
- **Dynamic Title**: O padrão visual onde a primeira letra possui fonte pixelada e o restante possui a fonte base. No código: `DynamicTitle`.
- **Background Player**: O gerenciador global que toca os vídeos em tela cheia no hover. No código: `GlobalBackgroundVideo`.
- **Hover Area / Trigger**: Os textos que o usuário passa o mouse por cima para ativar os vídeos de background. No código: `VideoHoverTrigger`.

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
  - [x] **[3.0 Biome]**: Instalação e configuração do Biome (linter e formatador de código com scripts `lint`, `lint:fix` e `format`).
  - [x] **[3.1 Vitest](repo/doc/specs/milestone-3/M3-01-vitest-setup.md)**: Configurar o Vitest no projeto Astro para permitir testes unitários e de componentes DOM.
  - [x] **[3.2 Playwright](repo/doc/specs/milestone-3/M3-02-playwright-setup.md)**: Configurar o Playwright para testes End-to-End e interações de interface.
  - [x] **[3.3 TDD Core Mechanics](repo/doc/specs/milestone-3/M3-03-tdd-core-mechanics.md)**: Planejar os testes críticos de arquitetura (ADRs) contra regressões (GSAP, ViewTransitions).

- [x] **Milestone 4: Desenvolvimento de Funcionalidades e Telas**
  - [x] **[4.1 Global Components](repo/doc/specs/milestone-4/M4-01-global-components.md)**: Desenvolver `NavMenu.astro` (flor + drawer) e `ReturnButton.astro` com transições de estado.
  - [x] **[4.2 Home](repo/doc/specs/milestone-4/M4-02-home-gsap-animations.md)**: Implementar animações GSAP Observer no arquivo `index.astro`.
  - [x] **[4.3 Rotas Base](repo/doc/specs/milestone-4/M4-03-about-contact-routes.md)**: Montar layouts fluidos de `about.astro` e `contato.astro`.
  - [x] **[4.4 O Acervo (Archive)](repo/doc/specs/milestone-4/M4-04-archive-gallery.md)**: Codificar `ArchiveGallery.astro` e `ArchiveItem.astro` (scroll horizontal + tooltip).
  - [x] **[4.5 Diretórios com Vídeo](repo/doc/specs/milestone-4/M4-05-video-hover-directories.md)**: Integrar `GlobalBackgroundVideo` e `VideoHoverTrigger` nas páginas `branding.astro` e `trabalhos.astro` utilizando a lógica Anti-Race Condition aprovada.
  - [x] **[4.6 Showcase (Template)](repo/doc/specs/milestone-4/M4-06-showcase-template.md)**: Criar o layout `/showcase/[slug].astro` com scroll vertical livre.
  - [x] **[4.7 Assets](repo/doc/specs/milestone-4/M4-07-media-assets-integration.md)**: Integrar mídias disponíveis e adicionar placeholders de carregamento.

- [x] **Milestone 5: Otimização e Entrega**
  - [x] **[5.1 SEO Estrutural](repo/doc/specs/milestone-5/M5-01-seo-structural.md)**: Implementar componente `<SeoHead.astro>` com tags dinâmicas.
  - [x] **[5.2 Performance (Core Web Vitals)](repo/doc/specs/milestone-5/M5-02-performance-cwv.md)**: Pre-fetching de vídeos, lazy-loading (LCP).
  - [x] **[5.3 Acessibilidade (a11y)](repo/doc/specs/milestone-5/M5-03-accessibility.md)**: Estados ARIA e foco no teclado.

- [ ] **Milestone 6: Revisão Final Assistida (Mentoria)**
  - [ ] **6.1 Layouts & SEO**: `Layout.astro`, `SeoHead.astro`.
  - [ ] **6.2 Componentes de Navegação**: `NavMenu.astro`, `NavDrawer.astro`, `ReturnButton.astro`.
  - [ ] **6.3 Componentes Globais/Interativos**: `DynamicTitle.astro`, `ResponsiveImage.astro`, `GlobalBackgroundVideo.astro`, `VideoHoverTrigger.astro`.
  - [ ] **6.4 Estruturas de Exibição**: `ArchiveGallery.astro`, `ArchiveItem.astro`, `ProjectCard.astro`, `ShowcaseLayout.astro`.
  - [ ] **6.5 Páginas Estáticas Core**: `index.astro`, `about.astro`, `contato.astro`.
  - [ ] **6.6 Páginas de Portfólio (Vitrine)**: `archive.astro`, `branding.astro`, `trabalhos.astro`, `showcase/[slug].astro`.

## 4. Notas Técnicas e Recursos
- **Repositório Original**: `~/Coding/gabi.archive`
- **Ambiente de Trabalho**: `~/Projects/gabi.archive/` (onde as análises, assets de design e `repo/` se concentram).
- **Branch ativa**: `interactive-coding` (Milestones 2 e 3 concluídas, pronta para Milestone 4).
- **Branch de referência**: `poc-structure` (contém snapshot da PoC anterior preservada para consulta).

### Histórico de Rollback
Em 27/07/2026, a estrutura Astro criada durante a PoC (scaffolding, layouts, componentes NavMenu, DynamicTitle, VideoHoverArea, páginas e estilos SCSS) foi **deliberadamente destruída** (commit `479701e`) para um recomeço limpo na branch `interactive-coding`. Os ADRs e a documentação de arquitetura foram preservados. O estado da PoC pode ser consultado na branch `poc-structure` para referência de implementações anteriores.

### Reconstrução da Fundação Frontend (Milestone 2 Concluída)
Em 28/07/2026, a fundação frontend foi reconstruída na branch `interactive-coding` (commit `8dbda17`), estabelecendo uma base modular alinhada com os ADRs 001, 002 e 003:
- **Stack Tecnológica**: Astro 7 + Sass/SCSS + GSAP 3 + Nano Stores (`nanostores`, `@nanostores/persistent`).
- **Layout Base**: `Layout.astro` com Viewport Lock (`100vw`/`100dvh`, `overflow: hidden`), View Transitions (`ClientRouter`) e gerenciador de ciclo de vida GSAP (`astro:before-swap`).
- **Componente Core**: `DynamicTitle.astro` com tipografia híbrida (primeira letra em PF Pixel Script, restante em Aptos Display) e suporte a acessibilidade.
- **Estruturação de Rotas**: Scaffolding de `index.astro`, `about.astro`, `branding.astro`, `contato.astro`, `trabalhos.astro`, `archive.astro`, e `showcase/[slug].astro`.

### Estratégia de Assets (Pendente)
Os assets brutos em `~/Projects/gabi.archive/assets/` incluem GIFs pesados (até 21MB) e um PSD de 34MB. Antes da integração na Milestone 3.7, será necessário definir um pipeline de conversão:
- GIFs → WebM/MP4 (redução estimada de ~90%)
- Imagens → WebP/AVIF com PNG fallback via `<picture>`
- Vídeos de hover → MP4 (H.264) para compatibilidade universal
