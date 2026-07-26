# Arquitetura de Componentes

Este documento mapeia e descreve todos os componentes fundamentais do projeto `gabi.archive`, documentando sua hierarquia, relacionamentos e fluxos de estado. O modelo arquitetural foi atualizado para favorecer a Reatividade Nativa por URL do Astro View Transitions, removendo dependências desnecessárias (como o Nano Stores para a troca de rotas).

---

## 1. Árvore Hierárquica de Componentes

Este diagrama em árvore demonstra a relação de "pai para filho" (quem encapsula quem) na estrutura física do código.

```mermaid
flowchart TD
    App[Astro Application\n View Transitions] --> Layout[Layout.astro\n Casca Persistente]
    
    %% UI Persistente
    Layout --> Nav[Navigation.astro\n UI Flutuante]
    Layout --> Back[BackButton.astro\n UI Flutuante]
    
    %% Dentro da Navigation
    Nav --> NavTrigger[Ícone Flor\n Botão Menu]
    Nav --> NavDrawer[Drawer\n Overlay de Links]
    
    %% Slot Dinâmico (Páginas)
    Layout --> Slot[< slot />\n Roteamento SPA Dinâmico]
    
    %% Páginas Injetadas no Slot
    Slot --> Home[index.astro\n Viewport Travado]
    Home --> HomeHero[HomeHero.astro\n Componente GSAP Observer]
    Slot --> Archive[archive.astro\n Scroll Horizontal]
    Slot --> About[about.astro\n Flexbox Simples]
    Slot --> Contact[contact.astro\n Flexbox + Dark Theme]
    Slot --> Branding[branding.astro\n Lista de Cases Alinhado Esq]
    Slot --> SelectedWorks[selecionados.astro\n Lista de Cases Alinhado Dir]
    Slot --> CaseStudy[case/[slug].astro\n Scroll Infinito]
    Slot --> NotFound[404.astro\n Rota Inválida]
    Slot --> ProjectNotFound[branding/not-found.astro\n Case Inexistente]
    
    %% Componentes Específicos de Páginas
    Branding --> VideoHover[VideoHoverPreview.astro\n GSAP Opacity Effect]
    SelectedWorks --> VideoHover
```

---

## 2. Diagrama Arquitetural de Relações (UML)

Este diagrama exibe como as peças interagem entre si, demonstrando que o roteamento e a cor do tema agora são controlados nativamente pela URL e pelo próprio Astro.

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
    class NavigationMenu {
        <<Component>>
        -String icon
        -Boolean isDrawerOpen
        +toggleMenu()
        +listenToAstroPageLoad()
    }
    class BackButton {
        <<Component>>
        +isHiddenOnHome()
        +goHome()
    }

    %% Páginas / Views
    class HomeHero {
        <<Component>>
        +initGSAPObserver()
        +onWheel()
        +debounce()
    }
    class ArchiveView {
        <<View>>
        +initHorizontalScroll()
    }
    class AboutView {
        <<View>>
    }
    class ContactView {
        <<View>>
    }
    class BrandingView {
        <<View>>
        +renderTitles()
    }
    class SelectedWorksView {
        <<View>>
        +renderTitles()
    }
    class CaseStudyDetailView {
        <<View>>
    }
    class NotFound404View {
        <<View>>
    }
    class ProjectNotFoundView {
        <<View>>
    }
    class VideoHoverPreview {
        <<Component>>
        -VideoElement videoRef
        -Boolean isHovered
        +preloadVideo()
        +onMouseEnter()
        +onMouseLeave()
    }

    %% Relacionamentos
    LayoutAstro *-- NavigationMenu : Contém fisicamente
    LayoutAstro *-- BackButton : Contém fisicamente
    
    NavigationMenu ..> AstroURL : Lê a URL nativa
    BackButton ..> AstroURL : Some na raiz
    
    LayoutAstro *-- HomeView : Injeta no slot
    HomeView *-- HomeHero : Contém fisicamente
    LayoutAstro *-- ArchiveView : Injeta no slot
    LayoutAstro *-- AboutView : Injeta no slot
    LayoutAstro *-- ContactView : Injeta no slot
    LayoutAstro *-- BrandingView : Injeta no slot
    LayoutAstro *-- SelectedWorksView : Injeta no slot
    LayoutAstro *-- CaseStudyDetailView : Injeta no slot
    LayoutAstro *-- NotFound404View : Injeta no slot
    LayoutAstro *-- ProjectNotFoundView : Injeta no slot
    
    BrandingView *-- VideoHoverPreview : Contém múltiplos
    SelectedWorksView *-- VideoHoverPreview : Contém múltiplos
    VideoHoverPreview ..> GSAPEngine : Anima opacity
```

---

## 3. Máquina de Estado do Menu Flutuante (Navigation)

O Botão Flor (Trigger) e o Drawer (Gaveta) agora estão encapsulados juntos. O estado não depende de um gerenciador externo, ele existe de forma efêmera no DOM e se renova sutilmente a cada transição de página (`astro:page-load`).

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
        A cor da Flor recebe props (estilo)
        e visibilidade (hidden) a partir 
        do navConfig.ts baseado na Rota.
    end note
```

---

## 4. Fluxo de Interação de Alta Performance (Branding View)

A página de Trabalhos em Destaque requer muitos vídeos grandes, o que pode causar travamentos (Jank). A solução mapeada envolve desacoplamento via GSAP e `z-index`.

```mermaid
sequenceDiagram
    actor U as Usuário
    participant DOM as Título do Projeto (HTML)
    participant VHP as VideoHoverPreview
    participant GSAP as Motor GSAP
    participant Browser as GPU/Navegador

    Note over Browser,VHP: Durante o carregamento da Página
    VHP->>Browser: Injeta <video preload="auto" muted opacity="0" z-index="-1">
    Browser-->>VHP: Vídeos alocados silenciosamente em memória
    
    U->>DOM: Move o cursor sobre o título
    DOM->>VHP: Dispara evento onMouseEnter()
    
    VHP->>Browser: JS invoca .play() no vídeo correspondente
    VHP->>GSAP: to(video, { opacity: 1, duration: 0.3 })
    GSAP-->>U: Vídeo transiciona de Alpha 0 para 1 atrás do texto
    
    U->>DOM: Remove o cursor (MouseLeave)
    DOM->>VHP: Dispara evento onMouseLeave()
    
    VHP->>GSAP: to(video, { opacity: 0, duration: 0.3 })
    GSAP-->>U: Vídeo desaparece suavemente
    VHP->>Browser: JS invoca .pause()
```
