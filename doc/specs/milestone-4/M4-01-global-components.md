# Tech Spec M3-01: Global Components (NavMenu + ReturnButton)

## Objetivo
Implementar os dois componentes flutuantes globais persistentes: `NavMenu.astro` (ícone flor + drawer com links) e `ReturnButton.astro` (seta para voltar à Home). Ambos vivem dentro do `Layout.astro` com `transition:persist`.

## Pré-requisitos
- [ ] M2-03 completo (Layout.astro com slots persistentes)
- [ ] M2-04 completo (DynamicTitle para os itens do drawer)

## Referências
- [ADR 002 — Seção 3: Máquina de Estado do NavMenu](../architecture/002-component-architecture.md)
- [ADR 002 — Seção 5: Persistência via View Transitions](../architecture/002-component-architecture.md)
- [description.md — Seção 3: Componentes Globais Flutuantes](../../../Projects/gabi.archive/description.md)

---

## Instruções de Implementação

### Parte A: NavMenu.astro

#### Estrutura do Componente

```
src/components/
├── NavMenu.astro         ← Wrapper: ícone flor + controle de abertura
└── NavDrawer.astro       ← Overlay com links de navegação
```

#### Passo 1: Criar `src/components/NavMenu.astro`

```astro
---
/**
 * NavMenu.astro
 * 
 * Menu de navegação flutuante fixo no canto superior esquerdo.
 * Trigger: Ícone de flor (imagem/SVG).
 * Ação: Abre/fecha o NavDrawer com animação GSAP.
 * 
 * PERSISTENTE: Usa transition:persist no Layout, não é
 * destruído entre rotas.
 */
import NavDrawer from './NavDrawer.astro';
---

<button
  class="nav-trigger"
  id="nav-trigger"
  aria-label="Abrir menu de navegação"
  aria-expanded="false"
  aria-controls="nav-drawer"
>
  <!-- Ícone da Flor (usar asset de ~/Projects/gabi.archive/assets/) -->
  <img src="/images/flor-menu.png" alt="" class="nav-trigger__icon" />
</button>

<NavDrawer />

<script>
  import { gsap } from 'gsap';

  function initNavMenu() {
    const trigger = document.getElementById('nav-trigger');
    const drawer = document.getElementById('nav-drawer');
    if (!trigger || !drawer) return;

    let isOpen = false;

    function openDrawer() {
      isOpen = true;
      trigger.setAttribute('aria-expanded', 'true');
      drawer.classList.add('is-open');
      
      gsap.to(drawer, {
        opacity: 1,
        x: 0,
        duration: 0.4,
        ease: 'power2.out',
      });
    }

    function closeDrawer() {
      isOpen = false;
      trigger.setAttribute('aria-expanded', 'false');

      gsap.to(drawer, {
        opacity: 0,
        x: -20,
        duration: 0.3,
        ease: 'power2.in',
        onComplete: () => drawer.classList.remove('is-open'),
      });
    }

    // Toggle
    trigger.addEventListener('click', () => {
      isOpen ? closeDrawer() : openDrawer();
    });

    // Fechar ao clicar fora
    document.addEventListener('click', (e) => {
      if (isOpen && !trigger.contains(e.target) && !drawer.contains(e.target)) {
        closeDrawer();
      }
    });

    // Fechar ao pressionar Escape (a11y)
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen) {
        closeDrawer();
        trigger.focus();
      }
    });

    // Adaptar cor da flor com base na rota (astro:page-load)
    // O NavMenu persiste, mas precisa reagir a mudanças de fundo
    document.addEventListener('astro:page-load', () => {
      const bgColor = document.body.dataset.bgColor;
      trigger.classList.toggle('nav-trigger--light', bgColor === 'dark');
      
      // Fechar drawer se estava aberto durante navegação
      if (isOpen) closeDrawer();
    });
  }

  // Inicializar uma vez (componente persistente)
  initNavMenu();
</script>
```

#### Passo 2: Criar `src/components/NavDrawer.astro`

```astro
---
/**
 * NavDrawer.astro
 * 
 * Overlay de navegação aberto pelo NavMenu.
 * Links: About Me, Archive, Branding, Trabalhos Selecionados, Contato
 * Cada link usa DynamicTitle para a estilização de marca.
 */
import DynamicTitle from './DynamicTitle.astro';

const navLinks = [
  { href: '/about', label: 'About me' },
  { href: '/archive', label: 'Archive' },
  { href: '/branding', label: 'Branding' },
  { href: '/trabalhos', label: 'Trabalhos' },
  { href: '/contato', label: 'Contato' },
];
---

<div class="nav-drawer" id="nav-drawer" role="dialog" aria-label="Menu de navegação">
  <nav>
    <ul class="nav-drawer__list">
      {navLinks.map((link) => (
        <li class="nav-drawer__item">
          <a href={link.href} class="nav-drawer__link">
            <DynamicTitle text={link.label} tag="span" size="xl" />
          </a>
        </li>
      ))}
    </ul>
  </nav>
</div>
```

#### Passo 3: Estilos do NavMenu e NavDrawer

```scss
// No <style lang="scss"> do NavMenu.astro
.nav-trigger {
  background: none;
  border: none;
  cursor: pointer;
  padding: 8px;
  transition: transform $transition-fast $ease-default;

  &:hover {
    transform: scale(1.1);
  }

  &__icon {
    width: 40px;
    height: 40px;
    object-fit: contain;
  }

  // Quando o fundo é escuro, aplicar filtro para clarear
  &--light &__icon {
    filter: brightness(2);
  }
}

// No <style lang="scss"> do NavDrawer.astro
.nav-drawer {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  z-index: calc($nav-z-index - 1);
  background: rgba(0, 0, 0, 0.85);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  
  // Estado inicial: escondido
  opacity: 0;
  transform: translateX(-20px);
  pointer-events: none;

  &.is-open {
    pointer-events: auto;
  }

  &__list {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }

  &__link {
    color: $color-text-light;
    transition: color $transition-fast;

    &:hover {
      color: $color-accent;
    }
  }
}
```

---

### Parte B: ReturnButton.astro

#### Passo 1: Criar `src/components/ReturnButton.astro`

```astro
---
/**
 * ReturnButton.astro
 *
 * Botão flutuante fixo no canto superior direito.
 * Navega de volta para a Home ("/").
 * Esconde-se automaticamente quando já está na Home.
 * 
 * PERSISTENTE: Usa transition:persist no Layout.
 */
---

<a
  href="/"
  class="return-button"
  id="return-button"
  aria-label="Voltar para a Home"
>
  <span class="return-button__arrow">←</span>
  <span class="return-button__text">voltar</span>
</a>

<style lang="scss">
  .return-button {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-family: $font-body;
    font-size: $text-sm;
    text-transform: lowercase;
    opacity: 1;
    transition: opacity $transition-default $ease-default;

    &--hidden {
      opacity: 0;
      pointer-events: none;
    }

    &__arrow {
      font-size: 1.2em;
      transition: transform $transition-fast;
    }

    &:hover &__arrow {
      transform: translateX(-4px);
    }
  }
</style>

<script>
  function initReturnButton() {
    const btn = document.getElementById('return-button');
    if (!btn) return;

    function updateVisibility() {
      const isHome = window.location.pathname === '/';
      btn.classList.toggle('return-button--hidden', isHome);
    }

    // Verificar na carga e a cada troca de rota
    updateVisibility();
    document.addEventListener('astro:page-load', updateVisibility);
  }

  initReturnButton();
</script>
```

---

### Parte C: Integrar no Layout.astro

Atualizar os slots persistentes do Layout (criados em M2-03) para incluir os componentes:

```astro
---
// Em Layout.astro, adicionar imports:
import NavMenu from '@components/NavMenu.astro';
import ReturnButton from '@components/ReturnButton.astro';
---

<!-- Substituir os placeholders vazios: -->
<nav transition:persist="nav-menu" class="global-nav">
  <NavMenu />
</nav>

<div transition:persist="return-button" class="global-return">
  <ReturnButton />
</div>
```

---

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] O ícone da flor aparece no canto superior esquerdo em todas as páginas
- [ ] Clicar na flor abre o drawer com animação GSAP suave
- [ ] Clicar fora do drawer o fecha
- [ ] Pressionar `Escape` fecha o drawer e retorna foco ao botão
- [ ] Links do drawer usam `DynamicTitle` com fonte híbrida
- [ ] O drawer fecha automaticamente ao navegar para outra rota
- [ ] A cor da flor adapta-se ao fundo escuro na página de Contato
- [ ] O ReturnButton aparece em todas as páginas **exceto** na Home
- [ ] O ReturnButton tem animação hover na seta
- [ ] Ambos os componentes persistem entre rotas (não pisca/re-renderiza)
