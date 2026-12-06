# ADR 002: Arquitetura de Componentes

> **Superseded em parte pelo [ADR 019](./019-showcase-rolagem-continua.md) (03/12/2026):** o Showcase não tem mais seções, `Observer` nem script (`goToSection` saiu): o case é um contêiner de rolagem nativa, sem nada a limpar no `astro:before-swap`. Deixam de valer o nó do Showcase no diagrama (`Seções + Observer`, `goToSection / Observer`), a linha do Showcase na tabela de ciclo de vida e o `Showcase.astro` como exemplo de limpeza colocalizada; o padrão de limpeza colocalizada continua valendo para o Acervo.

Este documento mapeia e descreve todos os componentes fundamentais do projeto `gabi.archive`, documentando sua hierarquia, relacionamentos e fluxos de estado, alinhados com a Linguagem Ubíqua atualizada. O modelo arquitetural favorece a Reatividade Nativa por URL do Astro View Transitions e a orquestração via GSAP.

## Contexto

O [ADR 001](./001-frontend-tech-stack-and-ui-architecture.md) fixou a stack, mas não disse *como* os componentes se organizam. O site tem uma característica incomum que força uma decisão explícita: parte da interface (menu flutuante, botão de voltar, player de fundo) precisa **sobreviver** à troca de rota, enquanto o conteúdo da página precisa ser **destruído e recriado**. Sem uma regra clara sobre quem persiste e quem não persiste, cada componente resolveria isso de um jeito, e o resultado seriam listeners órfãos, estado perdido e flashes visuais durante as transições.

## Opções Consideradas

| Opção | Descrição | Veredito |
| :--- | :--- | :--- |
| Tudo dentro do slot da página | Cada rota renderiza seu próprio menu, botão de voltar e player. | **Rejeitada.** O menu piscaria a cada navegação e o player perderia a mídia já carregada em memória. |
| Casca persistente com `transition:persist` | Componentes globais vivem no `Layout.astro` e recebem `transition:persist`; o conteúdo vive no `<slot />`. | **Escolhida.** Separa explicitamente o que é casca do que é conteúdo. |
| SPA com framework client-side | Um shell React/Vue controlando o roteamento. | **Rejeitada** no ADR 001 (payload e complexidade incompatíveis com um site de conteúdo). |

## Decisão

Adotar a **casca persistente**: `Layout.astro` é o único ponto de montagem dos componentes globais, cada um envolvido por um wrapper com `transition:persist` e identificador único. Todo o restante vive no `<slot />` e é descartável por definição. As seções abaixo detalham a hierarquia, os contratos de cada componente e os fluxos de estado resultantes.

## Consequências

- Componentes persistentes inicializam **uma única vez**; seus listeners não podem ser registrados dentro de handlers de `astro:page-load`, sob pena de empilhar.
- Componentes dentro do `<slot />` reinicializam a cada navegação e, por isso, precisam limpar GSAP/Observers no `astro:before-swap` com listener colocalizado (self-remove) — ver `Showcase.astro` e `ArchiveContent.astro`.
- O `Layout.astro` concentra a casca de HTML e o SEO; a limpeza de GSAP ficou nos próprios componentes de miolo.

No disco, a casca e o miolo se separam em duas pastas:

- **`src/components/ui/`** — kit (vários parâmetros): `HaloTitle`, `CollageEditable`, `NavMenu`, `ProjectCard`, etc. Aliases `@ui/*`.
- **`src/components/pages-content/`** — miolo de cada rota (`Home/Home.astro` + `components/` só daquela página). Alias `@pages-content/*`. Consome `ui`; **`ui` não importa `pages-content`**. `src/pages/` lê o banco no frontmatter e monta `Layout` + esse miolo, passando os dados por prop (*atualização 06/12/2026, #742*, ADR 011).

---

## 1. Árvore Hierárquica de Componentes

Este diagrama em árvore demonstra a relação de "pai para filho" (quem encapsula quem) na estrutura física do código.

```mermaid
flowchart TD
    App["Astro Application\n View Transitions"] --> Layout["Layout.astro\n Casca Persistente"]
    
    %% UI Persistente (transition:persist)
    Layout -->|"transition:persist"| Nav["🔒 NavMenu.astro\n UI Flutuante"]
    Layout -->|"transition:persist"| Back["🔒 ReturnButton.astro\n UI Flutuante"]
    Layout -->|"transition:persist"| GlobalBackgroundVideo["🔒 GlobalBackgroundVideo.astro\n Player Fixo z-index:-1"]
    
    %% Dentro da Navigation
    Nav --> NavTrigger["Ícone Flor\n Botão Menu"]
    Nav --> NavDrawer["NavDrawer.astro\n Overlay de Links"]
    
    %% Slot Dinâmico (Páginas — destruídas e recriadas a cada navegação)
    Layout --> Slot["&lt;slot /&gt;\n Conteúdo Dinâmico"]
    
    %% Páginas Injetadas no Slot
    Slot --> Home["Home.astro\n Viewport Travado\n via index.astro"]
    Slot --> Archive["archive.astro\n Scroll Horizontal"]
    Slot --> About["about.astro\n bgColor pink"]
    Slot --> Contact["contato.astro\n bgColor dark"]
    Slot --> Branding["branding.astro\n Lista de Cases Alinhado Esq"]
    Slot --> SelectedWorks["trabalhos.astro\n Lista de Cases Alinhado Dir"]
    Slot --> Showcase["showcase/slug.astro\n Seções + Observer"]
    Showcase --> ShowcaseLayout["ShowcaseLayout.astro\n goToSection / Observer"]
    
    %% Componentes Específicos de Páginas
    About --> AboutPanel["AboutPanel.astro\n Painel rosa"]
    Contact --> ContatoPanel["ContatoPanel.astro\n Painel escuro"]
    AboutPanel --> DynamicTitleAbout["DynamicTitle.astro"]
    ContatoPanel --> DynamicTitleContato["DynamicTitle.astro"]

    Archive --> ArchiveGallery["ArchiveGallery.astro\n Container de Carrossel"]
    ArchiveGallery --> ArchiveItem["ArchiveItem.astro\n Imagem com Tooltip"]
    
    Branding --> ProjectCard["ProjectCard.astro\n Link do Case"]
    SelectedWorks --> ProjectCard
    
    ProjectCard --> DynamicTitle["DynamicTitle.astro\n Tipografia Híbrida"]
    ProjectCard --> VideoHoverTrigger["VideoHoverTrigger.astro\n Área de Hover"]
    
    %% Estilos visuais
    style Nav fill:#2d6a4f,stroke:#1b4332,color:#fff
    style Back fill:#2d6a4f,stroke:#1b4332,color:#fff
    style GlobalBackgroundVideo fill:#2d6a4f,stroke:#1b4332,color:#fff
    style Slot fill:#e76f51,stroke:#c1440e,color:#fff
```

---

## 2. Diagrama Arquitetural de Relações (UML)

Este diagrama exibe como as peças interagem entre si, utilizando Astro nativo para roteamento e GSAP para interações avançadas de UI.

```mermaid
classDiagram
    %% Layout e Roteamento Nativo
    class LayoutAstro {
        +String title
        +String currentPath
        +render()
    }

    class AstroURL {
        <<Native API>>
    }
    
    class GSAPEngine {
        <<Library>>
        +to(target, vars)
        +killTweensOf(target)
    }

    class NanoStores {
        <<State Layer - Último Recurso>>
        +atom(initialValue)
        +computed(stores, fn)
    }

    class CustomEvent {
        <<DOM API>>
        +dispatch(name, detail)
        +listen(name, handler)
    }

    %% UI Persistente (transition:persist)
    class NavMenu {
        <<Component - Persistente>>
        -String icon
        -Boolean isDrawerOpen
        +toggleMenu()
        +listenToAstroPageLoad()
    }
    class ReturnButton {
        <<Component - Persistente>>
        +isHiddenOnHome()
        +goHome()
    }

    %% Componente Global Player
    class GlobalBackgroundVideo {
        <<Component - Persistente>>
        -VideoElement videoRef
        -String activeVideoSrc
        -Boolean isPlaying
        -Promise playPromise
        -Number hoverTimeout
        +preloadVideos()
        +playVideo(src)
        +stopVideo()
    }

    %% Componentes de Páginas
    class ProjectCard {
        <<Component>>
        -String slug
        -String videoSrc
    }

    class VideoHoverTrigger {
        <<Component>>
        -String videoSrc
        +onMouseEnter()
        +onMouseLeave()
    }

    class DynamicTitle {
        <<Component>>
        -String text
        +renderPixelatedFirstLetter()
    }

    class ArchiveGallery {
        <<Component>>
        +initHorizontalScroll()
    }

    class ArchiveItem {
        <<Component>>
        -String imageSrc
        -String tooltipText
        +showTooltip()
    }

    %% Relacionamentos — Composição
    LayoutAstro *-- NavMenu : persist=nav-menu
    LayoutAstro *-- ReturnButton : persist=return-button
    LayoutAstro *-- GlobalBackgroundVideo : persist=global-video-player
    ProjectCard *-- DynamicTitle
    ProjectCard *-- VideoHoverTrigger
    ArchiveGallery *-- ArchiveItem
    
    %% Relacionamentos — Estado (Hierarquia de Preferência)
    NavMenu ..> AstroURL : 1. Lê rota nativa
    ReturnButton ..> AstroURL : 1. Some na raiz
    VideoHoverTrigger ..> CustomEvent : 2. Dispara play/stop via CustomEvent
    CustomEvent ..> GlobalBackgroundVideo : 2. Recebe sinais
    GlobalBackgroundVideo ..> NanoStores : 3. activeVideoSrc reativo cross-rota
    
    %% Relacionamentos — Animação e Mídia
    GlobalBackgroundVideo ..> GSAPEngine : overwrite=true, opacity tweens
    VideoHoverTrigger ..> GSAPEngine : Animações de transição
```

---

## 3. Máquina de Estado do NavMenu

O Botão Flor (Trigger) e o `NavDrawer` (Gaveta) interagem via eventos DOM e se renovam sutilmente a cada transição de página (`astro:page-load`).

```mermaid
stateDiagram-v2
    [*] --> Fechado
    
    Fechado --> Aberto : Clique no Ícone Flor
    
    state Aberto {
        [*] --> MenuExibido
        MenuExibido --> MudancaDeRota : Clique em um Link
        MudancaDeRota --> FechandoDrawer : View Transition inicia
    }
    
    Aberto --> Fechado : Clique fora
    FechandoDrawer --> Fechado : Drawer fecha via GSAP
    
    note right of Fechado
        O NavMenu persiste via transition:persist.
        Apenas o drawer fecha — o componente
        NÃO é destruído entre rotas.
        A cor da Flor adapta-se ao fundo
        via astro:page-load.
    end note
```

---

## 4. Fluxo de Interação de Vídeo e Hover Triggers

A página de Trabalhos em Destaque aciona `GlobalBackgroundVideo` através de múltiplos `VideoHoverTrigger`s. Para evitar engasgos e múltiplas instâncias de vídeo pesadas.

```mermaid
sequenceDiagram
    actor U as Usuário
    participant DOM as VideoHoverTrigger
    participant GBV as GlobalBackgroundVideo
    participant GSAP as Motor GSAP
    participant Browser as GPU/Navegador

    Note over Browser,GBV: Fase de Bootstrap (Layout com transition:persist)
    GBV->>Browser: Injeta video preload=auto muted opacity=0 z-index=-1
    
    rect rgb(40, 80, 60)
    Note over U,Browser: Fluxo de Entrada (mouseenter)
    U->>DOM: Move o cursor sobre o título (mouseenter)
    DOM->>DOM: clearTimeout(hoverLeaveTimer)
    DOM->>GBV: CustomEvent: video-play (videoSrc)
    
    GBV->>GSAP: killTweensOf(videoEl)
    Note right of GSAP: overwrite:true mata tweens conflitantes
    GBV->>Browser: Atualiza .src
    GBV->>Browser: playPromise = videoEl.play()
    GBV->>GSAP: to(video, { opacity: 1, duration: 0.3 })
    GSAP-->>U: Vídeo revela suavemente no fundo
    end
    
    rect rgb(120, 50, 40)
    Note over U,Browser: Fluxo de Saída (mouseleave com Hover Intent)
    U->>DOM: Remove o cursor (mouseleave)
    DOM->>DOM: hoverLeaveTimer = setTimeout(50-100ms)
    Note right of DOM: Debounce: ignora esbarrões rápidos
    DOM->>GBV: CustomEvent: video-stop (após timer)
    
    GBV->>GSAP: killTweensOf(videoEl)
    GBV->>GSAP: to(video, { opacity: 0, duration: 0.3 })
    GSAP-->>U: Vídeo desaparece
    GBV->>GBV: playPromise.then(() => videoEl.pause())
    Note right of GBV: Promise guard: nunca .pause() antes do .play() resolver
    end
```

---

## 5. Persistência de Componentes via View Transitions

Os componentes globais flutuantes (`NavMenu`, `ReturnButton`, `GlobalBackgroundVideo`) vivem dentro do `Layout.astro` e **devem usar a diretiva `transition:persist`** do Astro para manter seu estado DOM e JavaScript intacto durante a navegação entre páginas.

Sem essa diretiva, cada View Transition destruiria e recriaria esses elementos, causando:
- Perda do estado do drawer (aberto/fechado) no `NavMenu`.
- Re-inicialização do `GlobalBackgroundVideo`, perdendo vídeos pré-carregados na memória.
- Flash visual nos componentes fixos durante a transição.

**Implementação no Layout:**
```astro
<!-- Layout.astro -->
<nav transition:persist="nav-menu">
  <NavMenu />
</nav>

<div transition:persist="return-button">
  <ReturnButton />
</div>

<div transition:persist="global-video-player">
  <GlobalBackgroundVideo />
</div>

<slot /> <!-- Conteúdo dinâmico da página -->
```

**Regra:** Todo componente que precise sobreviver a uma troca de rota DEVE receber `transition:persist` com um identificador único. Componentes dentro do `<slot />` são naturalmente destruídos e recriados a cada navegação — esse é o comportamento esperado.

---

## 6. Estado da Implementação

*Registrado na auditoria intermediária de 02/08/2026.*

A arquitetura descrita acima foi implementada integralmente. Os 15 componentes existem, todos são efetivamente usados, e a casca persistente está montada no `Layout.astro` exatamente como no exemplo da seção 5. A rota `/` é fina (`index.astro`) e delega o miolo a `Home.astro`; `/about` usa `AboutPanel` e `/contato` usa `ContatoPanel` (painéis dedicados, sem prop de tema compartilhada).

Três pontos de atenção sobre o código atual:

1. **O diagrama de sequência da seção 4 mostra `playPromise.then(() => videoEl.pause())`.** O `GlobalBackgroundVideo` usa hoje uma tag `<img>` com GIF, que não tem `play()` nem `pause()`. Ver [ADR 007](./007-background-media-format.md).
2. **A seção 3 associa o `GlobalBackgroundVideo` a Nano Stores.** O componente não usa store algum: o estado (`currentSrc`, `isVisible`) é local ao módulo, e a comunicação é feita só por `CustomEvent`. Ver [ADR 006](./006-nano-stores-status.md).
3. **O registry `window.__gsapCleanups` (spec M2-03 / antigo `gsap-lifecycle`) foi aposentado.** A limpeza de Observers/tweens não-persistentes é colocalizada em `ShowcaseLayout.astro` e `ArchiveGallery.astro` (listener `astro:before-swap` com self-remove + `dispose*` de módulo). A Home não usa mais Observer. A tabela abaixo reflete esse contrato.

### Tabela de ciclo de vida (referência rápida)

Quem inicializa o quê, e quem limpa. Esta é a informação mais frequentemente necessária ao mexer em qualquer componente com `<script>`:

| Componente | Persistente? | Inicialização | Limpeza |
| :--- | :--- | :--- | :--- |
| `Layout.astro` | casca | — | — |
| `NavMenu.astro` | sim (`nav-menu`) | Uma vez, no load do módulo | Não precisa (persiste); fecha o drawer em `astro:page-load` |
| `ReturnButton.astro` | sim (`return-button`) | Uma vez | Recalcula visibilidade em `astro:after-swap` e `astro:page-load` |
| `HomeButton.astro` | sim, dentro da fileira `return-button` do canto (#707) | Uma vez | Recalcula visibilidade em `astro:after-swap` e `astro:page-load`, como o `ReturnButton` |
| `LocaleSwitch.astro` e `MusicPlayer.astro` | sim, dentro da fileira `return-button` do canto (#539) | Uma vez | Não precisa (persistem com a fileira). Um `transition:persist` aninhado num persistido não funciona: o Astro solta o de dentro no nó novo, que é descartado |
| `GlobalBackgroundVideo.astro` | sim (`global-video-player`) | Uma vez | Para o vídeo em `astro:before-preparation` |
| `Home.astro` | não | Sem script GSAP (só colagem) | — |
| `ShowcaseLayout.astro` | não | A cada `astro:page-load` em `/showcase/*` | Listener próprio em `astro:before-swap` (self-remove + `observer.kill()`) |
| `ArchiveGallery.astro` | não | A cada `astro:page-load` em `/archive` | Listener próprio em `astro:before-swap` (self-remove + `observer.kill()` / remove scroll) |
| `VideoHoverTrigger.astro` | não | A cada `astro:page-load` em `/branding` e `/trabalhos` | Listeners idempotentes (`data-hover-bound`); morrem com o nó |
| `ResponsiveImage.astro` | não | Load do módulo + `astro:page-load` | Listeners idempotentes (`data-load-bound`); morrem com o nó |
