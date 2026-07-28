# Arquitetura de Componentes

Este documento mapeia e descreve todos os componentes fundamentais do projeto `gabi.archive`, documentando sua hierarquia, relacionamentos e fluxos de estado, alinhados com a Linguagem Ubíqua atualizada. O modelo arquitetural favorece a Reatividade Nativa por URL do Astro View Transitions e a orquestração via GSAP.

---

## 1. Árvore Hierárquica de Componentes

Este diagrama em árvore demonstra a relação de "pai para filho" (quem encapsula quem) na estrutura física do código.

```mermaid
flowchart TD
    App[Astro Application\n View Transitions] --> Layout[Layout.astro\n Casca Persistente]
    
    %% UI Persistente
    Layout --> Nav[NavMenu.astro\n UI Flutuante]
    Layout --> Back[ReturnButton.astro\n UI Flutuante]
    
    %% Dentro da Navigation
    Nav --> NavTrigger[Ícone Flor\n Botão Menu]
    Nav --> NavDrawer[NavDrawer.astro\n Overlay de Links]
    
    %% Slot Dinâmico (Páginas)
    Layout --> Slot[< slot />\n Roteamento SPA Dinâmico]
    
    %% Páginas Injetadas no Slot
    Slot --> Home[index.astro\n Viewport Travado]
    Slot --> Archive[archive.astro\n Scroll Horizontal]
    Slot --> About[about.astro\n Flexbox Simples]
    Slot --> Contact[contato.astro\n Flexbox + Dark Theme]
    Slot --> Branding[branding.astro\n Lista de Cases Alinhado Esq]
    Slot --> SelectedWorks[trabalhos.astro\n Lista de Cases Alinhado Dir]
    Slot --> Showcase[showcase/[slug].astro\n Scroll Vertical Infinito]
    
    %% Componentes Específicos de Páginas
    Archive --> ArchiveGallery[ArchiveGallery.astro\n Container de Carrossel]
    ArchiveGallery --> ArchiveItem[ArchiveItem.astro\n Imagem com Tooltip]
    
    Branding --> ProjectCard[ProjectCard.astro\n Link do Case]
    SelectedWorks --> ProjectCard
    
    ProjectCard --> DynamicTitle[DynamicTitle.astro\n Tipografia Híbrida]
    ProjectCard --> VideoHoverTrigger[VideoHoverTrigger.astro\n Área de Hover]
    
    %% Componente Global de Vídeo
    Layout --> GlobalBackgroundVideo[GlobalBackgroundVideo.astro\n Player Fixo z-index:-1]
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
    }

    %% UI Persistente Acoplada
    class NavMenu {
        <<Component>>
        -String icon
        -Boolean isDrawerOpen
        +toggleMenu()
        +listenToAstroPageLoad()
    }
    class ReturnButton {
        <<Component>>
        +isHiddenOnHome()
        +goHome()
    }

    %% Componente Global Player
    class GlobalBackgroundVideo {
        <<Component>>
        -VideoElement videoRef
        -String activeVideoSrc
        -Boolean isPlaying
        +preloadVideos()
        +playVideo(src)
        +stopVideo()
    }

    %% Componentes Locais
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

    %% Relacionamentos
    LayoutAstro *-- NavMenu : Contém fisicamente
    LayoutAstro *-- ReturnButton : Contém fisicamente
    LayoutAstro *-- GlobalBackgroundVideo : Contém fisicamente
    
    NavMenu ..> AstroURL : Lê a URL nativa
    ReturnButton ..> AstroURL : Some na raiz
    
    VideoHoverTrigger ..> GlobalBackgroundVideo : Envia sinais de Play/Stop via eventos/store
    VideoHoverTrigger ..> GSAPEngine : Dispara animações de transição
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
        MudancaDeRota --> Desmontando : Início do View Transition
    }
    
    Aberto --> Fechado : Clique fora / View Transition Completa
    
    note right of Fechado
        A cor da Flor adapta-se ao fundo.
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

    Note over Browser,GBV: Durante o carregamento (Layout)
    GBV->>Browser: Injeta <video preload="auto" muted opacity="0" z-index="-1">
    
    U->>DOM: Move o cursor sobre o título (mouseenter)
    DOM->>GBV: Solicita reprodução (VideoSrc)
    
    GBV->>Browser: Atualiza .src e invoca .play()
    GBV->>GSAP: to(video, { opacity: 1, duration: 0.3 })
    GSAP-->>U: Vídeo revela suavemente no fundo
    
    U->>DOM: Remove o cursor (mouseleave)
    DOM->>GBV: Solicita parada
    
    GBV->>GSAP: to(video, { opacity: 0, duration: 0.3 })
    GSAP-->>U: Vídeo desaparece
    GBV->>Browser: JS invoca .pause()
```
