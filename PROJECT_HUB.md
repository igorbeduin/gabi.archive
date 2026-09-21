# 🎛️ Projeto: gabi.archive — Hub de Controle e Acompanhamento

Arquivo central de verdade e orientação do projeto (**Bíblia do Projeto**). Reflete com exatidão a arquitetura, as decisões técnicas, a stack e o estado real de implementação de cada funcionalidade do repositório, garantindo a sincronia absoluta entre código e documentação.

---

## 🎯 1. Visão Geral do Produto e Arquitetura

O **gabi.archive** é um ecossistema digital composto pelo portfólio estático de alta fidelidade visual para uma designer (`apps/web`) e por um painel administrativo independente (`apps/admin`) para gestão de acervo e mídias, estruturados sob um monorepo com pacotes compartilhados.

### 🏛️ Estrutura Monorepo
- **`apps/web` (@gabi/web)**: Aplicação Astro estática de alta performance pública (`gabi-archive.pages.dev`). Foco em imersão visual, navegação gestual e fidelidade milimétrica às pranchas de design.
- **`apps/admin` (@gabi/admin)**: Aplicação Astro administrativa (`gabi-archive-admin.pages.dev`) para CRUD de mídias e ordenação de manifestos. Protegida na borda por **Cloudflare Access + Google OAuth**, dispensando backend customizado ou autenticação em código de aplicação ([ADR 009](docs/architecture/009-admin-monorepo-and-cloudflare-access.md)).
- **`packages/catalog` (@gabi/catalog)**: Biblioteca TypeScript compartilhada contendo schemas Zod, parsers de manifestos (`fetchCatalog`), validação de storage keys e resolução agnóstica de URLs públicas/CDN ([ADR 008](docs/architecture/008-media-catalog-and-storage-simulation.md)).
- **`packages/styles`**: Pacote de design tokens globais SCSS (cores, tipografia, variáveis, mixins) injetados automaticamente em todos os componentes Astro.

### 📐 Traços Definidores de UX e Frontend
1. **Viewport Travado e Gestos GSAP**: O portfólio opera em `100vw` × `100dvh` com `overflow: hidden`. A transição entre seções no **Showcase** é regida pelo `Observer` do GSAP; o **Acervo (Archive)** utiliza translação horizontal finita por intenção de scroll.
2. **Acessibilidade e Reduced Motion**: Com `prefers-reduced-motion: reduce`, o Showcase e o Acervo degradam de forma elegante para rolagem nativa convencional do navegador.
3. **Persistência e View Transitions**: A navegação entre rotas ocorre via Astro `ClientRouter`. Elementos persistentes (`NavMenu`, `GlobalBackgroundMedia`, `ReturnButton`) permanecem no DOM entre transições, exigindo gerenciamento estrito de ciclo de vida e destruição de tweens/observers GSAP no evento `astro:before-swap`.
4. **Home Artboard Fit (`home-fit.ts`)**: Sistema de cálculo dinâmico de escala proporcional (`--home-fit-scale`) que garante que a composição de colagem da Home (1280×860px) caiba perfeitamente em qualquer viewport ou proporção de tela (especialmente laptops 1366×768 ou 1080p com escala de SO de 150%), sem jamais cortar o menu/rodapé.
5. **Colagens Interativas**: Suporte a arrasto (`DragComposition`), rotação contínua ao rolar a página (`RotateOnScroll`), inclinação dinâmica (`TiltOnScroll`), trilha vertical de redimensionamento (`ResizeComposition`) e partículas de rastro de pixel (`PixelTrail`), com playground público na rota `/colagens`.

---

## 🏗️ 2. Pilha de Tecnologia (Stack Vigente)

- **Framework Web**: [Astro 7](https://astro.build/) (modo estático com Content Layer API e ClientRouter).
- **Linguagem & Tipagem**: [TypeScript 6](https://www.typescriptlang.org/) com workspaces nativos npm e checagem estrita (`astro check` + `tsc`).
- **Estilização**: [Sass / SCSS](https://sass-lang.com/) com arquitetura modular de tokens via `packages/styles`.
- **Animações & Gestos**: [GSAP 3](https://greensock.com/gsap/) (`gsap`, `Observer`).
- **Tooling de Qualidade**: [Biome 2.5](https://biomejs.dev/) (substitui ESLint e Prettier com regras recomendadas).
- **Testes Unitários**: [Vitest 4](https://vitest.dev/) com ambiente JSDOM.
- **Testes End-to-End (E2E)**: [Playwright 1.62](https://playwright.dev/) com suítes cross-browser (Chromium, Firefox, Mobile Chrome).
- **Documentação de Componentes**: [Storybook 10](https://storybook.js.org/) (`apps/web`).
- **Infraestrutura & Nuvem (Cloudflare)**:
  - **Cloudflare Pages**: Hospedagem global e edge hosting independente para Web e Admin.
  - **Cloudflare R2**: Bucket de armazenamento de objetos (`gabi-archive-media`) servindo imagens e vídeos de alta resolução.
  - **Cloudflare Access**: Gate de autenticação Zero Trust para o painel administrativo.
- **Processamento de Assets**: [Sharp](https://sharp.pixelplumbing.com/) (otimização e conversão WebP/AVIF), `ttf2woff2` (conversão tipográfica WOFF2), `gifuct-js` (decodificação de frames GIF).

---

## 🗺️ 3. Linguagem Ubíqua (Glossário Canônico)

- **Case / Project**: Projeto de design autoral. Representado por schemas em `src/content/showcase/*.json` e componentes `ProjectCard`.
- **Showcase (Trabalho de Destaque)**: Rota `/showcase/[slug]` com seções de viewport navegadas por GSAP Observer.
- **Archive (Acervo)**: Galeria de artes e experimentos menores com scroll horizontal finito (`/archive`).
- **Directory (Diretório)**: Páginas de listagem com hover de vídeo/mídia em tela cheia: **Branding** (alinhamento à direita, sufixo `.01`) e **Trabalhos Selecionados** (alinhamento à esquerda, prefixo `01.`).
- **Floating Nav / NavMenu**: Menu de flor flutuante global persistente; abre o `NavDrawer` (barra horizontal de links com `inert`).
- **DynamicTitle**: Componente tipográfico híbrido com a primeira letra pixelada (*PF Pixel Script*) e o restante em fonte sem serifa (*Aptos Display*).
- **GlobalBackgroundMedia**: Player em tela cheia renderizado na casca persistente, ativado por eventos disparados pelos `VideoHoverTrigger` nos diretórios.
- **Catalog (Catálogo)**: Manifesto JSON versionado (`packages/catalog/manifests/*.manifest.json`) que define itens, metadados e ordem (`order: string[]`).
- **Storage Key**: Identificador do asset no storage R2 (ex.: `archive/ph-cavalo-01.jpg` ou `hover/langart.jpg`), resolvido para URL pública via `@gabi/catalog`.
- **Home Fit**: Algoritmo que calcula escala uniforme da Home evitando clipping em telas de altura reduzida.

---

## 🚦 4. Checklist de Etapas e Milestones (A Verdade do Código)

### - [x] Milestone 1: Ingestão de Contexto e Setup Base
- [x] Criação da estrutura de diretórios (`~/Projects/gabi.archive` e `~/Coding/gabi.archive`)
- [x] Setup do repositório Git local e link simbólico `repo/`
- [x] Recebimento e análise das pranchas do Illustrator (via `description.md`)
- [x] Revisão do Sitemap e arquitetura de rotas
- [x] Definição oficial da stack inicial

### - [x] Milestone 2: Construção da Fundação Frontend
- [x] **[2.1 Init](docs/specs/milestone-2/M2-01-astro-project-init.md)**: Inicialização do projeto Astro com SCSS e GSAP.
- [x] **[2.2 Styles](docs/specs/milestone-2/M2-02-global-styles-config.md)**: Variáveis globais de estilo, tokens de cores e tipografia base.
- [x] **[2.3 Layout](docs/specs/milestone-2/M2-03-layout-viewport-lock.md)**: Criação do `Layout.astro` com trava de viewport (`100vw`/`100dvh`, `overflow: hidden`).
- [x] **[2.4 DynamicTitle](docs/specs/milestone-2/M2-04-dynamic-title-component.md)**: Componente de tipografia híbrida com suporte a acessibilidade.
- [x] **[2.5 Pages](docs/specs/milestone-2/M2-05-static-page-scaffolding.md)**: Estrutura inicial de rotas (index, about, contato, archive, branding, trabalhos).

### - [x] Milestone 3: Qualidade e Testes (TDD)
- [x] **[3.0 Biome](docs/architecture/004-biome-as-toolchain.md)**: Substituição de ESLint/Prettier pelo Biome (`lint`, `lint:fix`, `format`).
- [x] **[3.1 Vitest](docs/specs/milestone-3/M3-01-vitest-setup.md)**: Setup do Vitest com JSDOM para testes unitários.
- [x] **[3.2 Playwright](docs/specs/milestone-3/M3-02-playwright-setup.md)**: Setup do Playwright para testes End-to-End.
- [x] **[3.3 TDD Core Mechanics](docs/specs/milestone-3/M3-03-tdd-core-mechanics.md)**: Especificação dos testes arquiteturais anti-regressão.

### - [x] Milestone 4: Desenvolvimento de Funcionalidades e Telas
- [x] **[4.1 Global Components](docs/specs/milestone-4/M4-01-global-components.md)**: `NavMenu.astro` (flor + drawer) e `ReturnButton.astro` persistentes.
- [x] **[4.2 Home](docs/specs/milestone-4/M4-02-home-gsap-animations.md)**: Implementação da composição visual da Home e animações.
- [x] **[4.3 Rotas Base](docs/specs/milestone-4/M4-03-about-contact-routes.md)**: Layouts estruturados de `/about` e `/contato`.
- [x] **[4.4 O Acervo](docs/specs/milestone-4/M4-04-archive-gallery.md)**: `ArchiveGallery.astro` e `ArchiveItem.astro` (scroll horizontal finito e tooltips).
- [x] **[4.5 Diretórios com Vídeo](docs/specs/milestone-4/M4-05-video-hover-directories.md)**: `GlobalBackgroundMedia` e `VideoHoverTrigger` com lógica anti-race condition aprovada ([ADR 003](docs/architecture/003-gsap-video-hover-race-conditions.md)).
- [x] **[4.6 Showcase](docs/specs/milestone-4/M4-06-showcase-template.md)**: Rota `/showcase/[slug]` com seções de viewport e transição suave por Observer.
- [x] **[4.7 Assets Integration](docs/specs/milestone-4/M4-07-media-assets-integration.md)**: Ingestão de mídias disponíveis e placeholders funcionais.

### - [x] Milestone 5: Otimização e Entrega
- [x] **[5.1 SEO Estrutural](docs/specs/milestone-5/M5-01-seo-structural.md)**: `<SeoHead.astro>` com Open Graph, Twitter Cards e schema JSON-LD dinâmico.
- [x] **[5.2 Performance CWV](docs/specs/milestone-5/M5-02-performance-cwv.md)**: Baseline Lighthouse, instrumentação de métricas e script de auditoria.
- [x] **[5.3 Acessibilidade](docs/specs/milestone-5/M5-03-accessibility.md)**: Navegação por teclado, estados ARIA, focus trap e suporte a `prefers-reduced-motion`.

### - [x] Etapa Intermediária: Auditoria e Consolidação Documental (02/08/2026)
- [x] **A.1 Leitura integral**: Varredura completa do repositório.
- [x] **A.2 Correção de inconsistências**: Ajuste de specs, numeração e versões do Node.
- [x] **A.3 Code Review e Correções**: Correção de race conditions de hover, vazamentos de observers e cleanup em View Transitions.
- [x] **A.4 Ferramentas e Scripts**: Inclusão de `typecheck`, `test:e2e`, configuração de deps explícitas.
- [x] **A.5 Reescrita de Documentação**: Padronização dos ADRs 001 a 007 e alinhamento de terminologia.
- [x] **A.6 Registro de Pendências**: Mapeamento dos itens dependentes de decisão na Milestone 7.

### - [x] Milestone 6: Revisão Visual Mockup vs Browser
- [x] **[6.1 Layouts & SEO](docs/specs/milestone-6/M6-01-layout-e-seo.md)**: Fidelidade de fundos e visibilidade de botões globais por rota.
- [x] **[6.2 Componentes de Navegação](docs/specs/milestone-6/M6-02-componentes-navegacao.md)**: Flor adaptativa via filtro CSS e drawer acessível.
- [x] **[6.3 Componentes Globais/Interativos](docs/specs/milestone-6/M6-03-componentes-globais.md)**: `<ResponsiveImage>` com picture AVIF/WebP e DynamicTitle não destrutivo.
- [x] **[6.4 Estruturas de Exibição](docs/specs/milestone-6/M6-04-estruturas-exibicao.md)**: Galeria com track finito e cards responsivos.
- [x] **[6.5 Páginas Estáticas Core](docs/specs/milestone-6/M6-05-paginas-estaticas.md)**: About e Contato alinhados ao mockup com tipografia contrastante.
- [x] **[6.6 Páginas de Portfólio](docs/specs/milestone-6/M6-06-paginas-portfolio.md)**: Alinhamento de Branding à direita e Trabalhos à esquerda.

### 🟡 Milestone 7: Resolução de Pendências da Auditoria
- [x] **7.1 Links de Showcase quebrados**: Stubs JSON criados para todos os cases dos diretórios.
- [x] **7.2 Conteúdo placeholder**: Conteúdo editorial básico inserido em About e Contato.
- [x] **7.3 Vídeo de hover duplicado**: Imagens distintas de hover configuradas para cada case.
- [x] **7.4 Item repetido no Acervo**: Itens duplicados corrigidos e sincronizados.
- [ ] **7.5 Domínio de produção não configurado**: *(Pendente - na Fila de Fechamento)* Configurar domínio final em `astro.config.mjs`.
- [x] **7.6 Remoção de dependências Nano Stores**: Dependências ociosas removidas ([ADR 006](docs/architecture/006-nano-stores-status.md)).
- [ ] **7.7 Formato definitivo da mídia de fundo (GIF vs MP4)**: *(Pendente - na Fila de Fechamento)* Aguarda entrega dos vídeos originais da designer ([ADR 007](docs/architecture/007-background-media-format.md)).
- [ ] **7.8 Assets órfãos em `public/`**: *(Pendente - na Fila de Fechamento)* Higienização agendada para após a entrada da arte definitiva.
- [x] **7.9 Fontes duplicadas fora do repo**: Limpeza da pasta redundante de fontes.
- [x] **7.10 Campos de schema sem uso**: Alinhamento do Content Layer com os manifestos de catálogo.
- [x] **7.11 Rodapé da home navegável via `<a>`**: Links semânticos com navegação por teclado.
- [x] **7.12 Drawer fechado fora do foco**: Aplicação de atributo `inert`.
- [x] **7.13 Respeito a `prefers-reduced-motion`**: Desativação de tweens e ativação de rolagem nativa.
- [x] **7.14 Acessibilidade de hover e tooltips**: Acesso completo via teclado (`focus`/`blur` e `tabindex`).
- [x] **7.15 Hierarquia de headings**: Adição de `<h1>` oculto (`.visually-hidden`) para conformidade semântica.
- [x] **7.16 Adaptação da flor a fundos escuros**: Filtro CSS dinâmico sem multiplicar arquivos de arte.
- [x] **7.17 Implementação dos testes de TDD**: Testes de lifecycle e race conditions implementados e validados.
- [x] **7.18 Medição de Core Web Vitals**: Script `npm run audit:lighthouse` e auditoria de a11y via axe-core.
- [x] **7.19 Cobertura cross-browser**: Suíte Playwright habilitada para Chromium, Firefox e Mobile Chrome.
- [x] **7.20 Otimização de fontes para WOFF2**: Redução drástica de payload das fontes.
- [x] **7.21 Débitos de configuração e tooling**: Limpeza de dependências e adoção de presets recomendados do Biome.
- [x] **7.22 Scripts de assets reproduzíveis**: Script `optimize-assets.js` com caminhos relativos e configuráveis.
- [x] **7.23 Migração para pasta `docs/`**: Padronização da documentação no padrão do ecossistema.
- [x] **7.24 Correção de rolagem do Showcase**: Navegação por seções de viewport com Observer GSAP.
- [x] **7.25 Definição de hover dos diretórios**: Efeito em tela cheia padronizado conforme prancha 10.
- [x] **7.26 Grafia oficial dos Cases**: Nomenclaturas padronizadas (*Langart*, *Leticila Piercer*).
- [ ] **7.27 Dados de contato reais da designer**: *(Pendente - na Fila de Fechamento)* Aguarda dados definitivos de contato.
- [x] **7.28 Visibilidade correta de NavMenu e ReturnButton**: Regras de exibição estritas por rota.
- [ ] **7.29 Assets finais da Home**: *(Pendente - na Fila de Fechamento)* Aguarda exportação de arte definitiva (wordmark de pérolas, adesivos).
- [x] **7.30 Amostragem de cores oficiais do rodapé**: Paleta hex extraída do Illustrator.
- [x] **7.31 Estúdio Portra restrito a cliente no About**: Tratamento correto no schema e nas rotas.
- [x] **7.32 Títulos visíveis no Contato**: Preservação de legibilidade dos títulos de seção.
- [x] **7.33 Catálogos de mídia assíncronos**: Implementação completa dos catálogos manifesto-based ([ADR 008](docs/architecture/008-media-catalog-and-storage-simulation.md)).

### - [x] Milestone 8: Walkthrough e Compreensão Total do Código
- [x] Sessões de mentoria técnica e estudo aprofundado com o dono do projeto (fundação, casca, componentes de UI, rotas, dados, tooling e ADRs).

### - [x] Milestone 9: Media Catalog & Storage Simulation
- [x] **[9.1 Contratos + Mock Client](docs/specs/milestone-9/M9-01-contracts-and-mock-client.md)**: Schemas Zod de Archive/Directory, `fetchCatalog`, `resolveMediaUrl`, manifestos iniciais e testes de invariantes.
- [x] **[9.2 Migração de Páginas](docs/specs/milestone-9/M9-02-page-migration-and-designer-ops.md)**: Rotas `/archive`, `/branding` e `/trabalhos` alimentadas exclusivamente via catálogo; script `catalogs:check`.
- [x] **[9.3 Documentação de Agentes](docs/specs/milestone-9/README.md)**: Convenções de catálogo em `AGENTS.md` e `README.md`.
- [x] **[9.4 Verificação Completa**: Validação com suíte de testes unitários e de integração verdes.

### - [x] Milestone 10: Monorepo, Painel Admin e Cloudflare R2 ([ADR 009](docs/architecture/009-admin-monorepo-and-cloudflare-access.md))
- [x] **10.1 Arquitetura Monorepo**: Divisão em `apps/web`, `apps/admin`, `packages/catalog`, `packages/styles` com npm workspaces.
- [x] **10.2 Painel Administrativo (`apps/admin`)**: Dashboard CRUD completo para Acervo, Branding e Trabalhos com upload e deleção de mídia.
- [x] **10.3 Integração Cloudflare R2**: Bucket `gabi-archive-media`, scripts de sincronização (`sync-r2.mjs`), fallback de URLs públicas e resolução segura de keys.
- [x] **10.4 Autenticação Cloudflare Access**: Proteção da origem do admin via Google OAuth sem código de backend customizado no Astro.
- [x] **10.5 Pipeline de Deploy Separado**: Projetos Cloudflare Pages distintos (`gabi-archive` e `gabi-archive-admin`).

### - [x] Milestone 11: Colagens Interativas, Playground e Home Fit Responsivo
- [x] **11.1 Colagens Playground (`/colagens`)**: Composição interativa com `DragComposition`, `RotateComposition` e `ResizeComposition` sempre ativos e persistência `localStorage` (`gabi:colagens`).
- [x] **11.2 Efeitos de Scroll & Rotação Contínua**: `RotateOnScroll` (rotação acumulada com `|deltaY|`), `TiltOnScroll` e bursts de `PixelTrail`.
- [x] **11.3 Componente Reutilizável `TextComposition`**: Estilização flexível e tipografia para textos e copy soltos na colagem.
- [x] **11.4 Home Fit Responsivo (`home-fit.ts`)**: Uniform scale-to-fit da prancha da Home (`1280×860px`), impedindo clipping do rodapé em viewports reduzidas e laptops sem distorcer proporções.
- [x] **11.5 Controle de Escala / Resize Contínuo**: Interação fluida de ponteiro com `pointercapture` na barra de redimensionamento da colagem.

---

## ⏳ Fila de Fechamento (Última Hora)

Itens **propositalmente adiados** que dependem da entrega dos materiais finais da designer ou da publicação de produção:

- [ ] **7.5 Domínio de Produção**: Substituir `https://gabi.archive` pelo domínio final registrado em `astro.config.mjs` (ajusta canonicals, Open Graph e schema JSON-LD).
- [ ] **7.7 Formato Definitivo de Mídia de Fundo**: Decisão entre manter GIFs animados ou converter para MP4/WebM com guard do [ADR 003](docs/architecture/003-gsap-video-hover-race-conditions.md) quando os vídeos finais da Gabi forem entregues.
- [ ] **7.8 Higienização de Assets Órfãos em `public/`**: Limpeza controlada de mídias antigas temporárias após a ingestão final.
- [ ] **7.27 Dados de Contato Reais**: Definição de e-mail, redes sociais e CTA na tela de `/contato`.
- [ ] **7.29 Ingestão dos Assets Finais da Home**: Substituição dos assets provisórios pelo wordmark de pérolas, estrela sobre flor e adesivos originais da designer.

---

## 🛠️ 5. Notas Técnicas e Comandos Operacionais

### Layout de Diretórios
- **Wrapper do Workspace**: `~/Projects/gabi.archive/` (contém referências locais e symlink `repo/`).
- **Repositório Git Real**: `~/Coding/gabi.archive/` (acessível via `repo/` ou diretamente).
- **Branches**: `main` (desenvolvimento ativo e produção), `interactive-coding` (histórico de reconstrução), `poc-structure` (snapshot da PoC inicial preservada).

### Comandos Essenciais (Executados a partir da raiz)
```bash
npm run dev:web         # Inicia portfólio em http://localhost:4321
npm run dev:admin       # Inicia painel administrativo em http://localhost:4322
npm run build:web       # Build de produção do portfólio (@gabi/web)
npm run build:admin     # Build de produção do painel admin (@gabi/admin)
npm run lint            # Verificação de linter e formatação (Biome)
npm run lint:fix        # Correção automática de formatação e linter
npm run typecheck       # Checagem estrita de tipos TypeScript em todos os workspaces
npm test                # Execução da suíte de testes unitários (Vitest)
npm run test:e2e        # Execução dos testes End-to-End do portfólio (Playwright)
npm run test:e2e:admin  # Execução dos testes End-to-End do admin (Playwright)
npm run storybook       # Storybook interativo de componentes em http://localhost:6006
```

### Regras Mandatórias de Engenharia
1. **Destruição Estrita de Listeners e GSAP**: Qualquer animação ou Observer GSAP não persistente DEVE ser destruído no evento `astro:before-swap`.
2. **Idempotência de Scripts**: Scripts de componentes Astro reexecutam a cada navegação com View Transitions. Use dataset flags (ex.: `data-hover-bound="true"`) para evitar duplicação de event listeners.
3. **Imutabilidade dos Catálogos**: Listagens de `/archive`, `/branding` e `/trabalhos` são geradas dinamicamente a partir dos manifestos JSON em `packages/catalog/manifests/`. Não insira dados literais nas páginas.
4. **Resolução de Mídia**: Utilize sempre `resolveMediaUrl(item.key)` para obter URLs absolutas ou relativas de imagens e vídeos, garantindo suporte transparente a Cloudflare R2 e CDN.

---

## 📚 6. Mapa da Documentação e Rastreabilidade

| Documento | Assunto / Escopo |
| :--- | :--- |
| [ADR 001](docs/architecture/001-frontend-tech-stack-and-ui-architecture.md) | Stack tecnológica frontend e arquitetura de componentes |
| [ADR 002](docs/architecture/002-component-architecture.md) | Casca persistente, View Transitions e ciclo de vida |
| [ADR 003](docs/architecture/003-gsap-video-hover-race-conditions.md) | Mecanismo anti-race condition para mídias de hover no GSAP |
| [ADR 004](docs/architecture/004-biome-as-toolchain.md) | Adoção do Biome como linter e formatador unificado |
| [ADR 005](docs/architecture/005-content-collections-content-layer.md) | Content Collections com Astro Content Layer API |
| [ADR 006](docs/architecture/006-nano-stores-status.md) | Descontinuação e remoção de dependências Nano Stores |
| [ADR 007](docs/architecture/007-background-media-format.md) | Estratégia de mídia de fundo (GIF/`<img>` vs MP4/`<video>`) |
| [ADR 008](docs/architecture/008-media-catalog-and-storage-simulation.md) | Catálogos manifesto-based e simulação de storage remoto |
| [ADR 009](docs/architecture/009-admin-monorepo-and-cloudflare-access.md) | Monorepo apps/admin e segurança Cloudflare Access |
| [README.md](README.md) | Instruções gerais de instalação, build e comandos |
| [AGENTS.md](AGENTS.md) | Diretrizes e convenções de código para agentes de IA |
| [CONTEXT.md](CONTEXT.md) | Contexto de domínio, persona e regras de negócio |
| [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md) | Integração com GitHub Issues / Projects para sprints |
| [docs/history/milestones-archive.md](docs/history/milestones-archive.md) | Arquivo histórico das milestones originais |
