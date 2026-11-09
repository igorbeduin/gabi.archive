# Tech Spec M4-01: Global Components (NavMenu + ReturnButton)

## Objetivo
Implementar os dois componentes flutuantes globais persistentes: `NavMenu.astro` (ícone flor + drawer com links) e `ReturnButton.astro` (seta para voltar à Home). Ambos vivem dentro do `Layout.astro` com `transition:persist`.

## Pré-requisitos
- [ ] M2-03 completo (Layout.astro com slots persistentes)
- [ ] M2-04 completo (DynamicTitle para os itens do drawer)

## Referências
- [ADR 002 — Seção 3: Máquina de Estado do NavMenu](../architecture/002-component-architecture.md)
- [ADR 002 — Seção 5: Persistência via View Transitions](../architecture/002-component-architecture.md)
- description.md — Seção 3: Componentes Globais Flutuantes (`~/Projects/gabi.archive/description.md`, só na máquina do dono)

---

## Instruções de Implementação

### Parte A: NavMenu.astro

#### Estrutura do Componente

```
src/components/
├── NavMenu.astro         ← Wrapper: ícone flor + controle de abertura
└── NavDrawer.astro       ← Overlay com links de navegação
```

#### Passo 1: Criar `src/components/NavMenu/NavMenu.astro`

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
        // trigger.focus(); // Removido para evitar a borda de foco feia após fechar (ajuste de design)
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

#### Passo 2: Criar `src/components/NavDrawer/NavDrawer.astro`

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
            <DynamicTitle text={link.label} tag="span" size="xl" outlined={true} />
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
  display: flex;
  align-items: center;
  
  // Estado inicial: escondido
  opacity: 0;
  transform: translateX(-20px);
  pointer-events: none;
  margin-left: 1rem; // Espaçamento da flor

  &.is-open {
    pointer-events: auto;
  }

  &__list {
    list-style: none;
    display: flex;
    flex-direction: row;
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

#### Passo 1: Criar `src/components/ReturnButton/ReturnButton.astro`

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
- [ ] Pressionar `Escape` fecha o drawer (foco no botão foi removido por design)
- [ ] Links do drawer usam `DynamicTitle` com fonte híbrida e outline ativado
- [ ] O drawer fecha automaticamente ao navegar para outra rota
- [ ] A cor da flor adapta-se ao fundo escuro na página de Contato
- [ ] O ReturnButton aparece em todas as páginas **exceto** na Home
- [ ] O ReturnButton tem animação hover na seta
- [ ] Ambos os componentes persistem entre rotas (não pisca/re-renderiza)

---

## Estado Final (auditoria de 02/08/2026)

**Entregue com desvios.** `NavMenu.astro`, `NavDrawer.astro` e `ReturnButton.astro` existem e são montados como componentes persistentes no `Layout.astro`.

Notas de implementação:

- **A flor não se adapta ao fundo escuro.** Este critério de aceite **não foi cumprido**. A regra `.nav-trigger--light` existe no CSS do `NavMenu.astro`, mas nada jamais aplica essa classe: o mecanismo previsto era ler `document.body.dataset.bgColor`, e esse dataset nunca foi implementado (ver M2-03). Em `/contato`, que tem fundo escuro, o ícone continua na versão clara. Registrado na Milestone 7 — não foi corrigido aqui por ser mudança visual perceptível.
- **O ícone é SVG, não PNG.** A spec indicava `/images/flor-menu.png`; o código usa `/images/flor-menu.svg`.
- **Escape devolve o foco ao trigger.** O critério de aceite acima diz "foco no botão foi removido por design", mas o código executa `trigger.focus()` ao fechar com Escape. Isso contradiz esta spec e **cumpre** a M5-03, escrita depois, que exige o retorno de foco. A M5-03 prevalece: devolver o foco à origem é o comportamento correto para um diálogo modal, e sem ele o usuário de teclado é jogado de volta ao início do documento.
- **Cor dos links do drawer.** A spec indicava `$color-text-light`; o `NavDrawer.astro` usa `$color-text-dark`, coerente com o fundo claro do overlay.
- **Correção aplicada na auditoria:** o focus trap registrava um novo listener de `keydown` a cada abertura do drawer, dentro do `onComplete` da animação de entrada. Abrir e fechar o menu cinco vezes deixava cinco handlers ativos, todos disparando no mesmo `Tab`. O listener passou a ser registrado uma única vez na inicialização e a consultar a flag `isOpen`.
- **Pendência de acessibilidade:** o drawer fechado fica invisível por opacidade e `pointer-events`, mas seus links permanecem no fluxo de foco e podem ser alcançados por `Tab`. A correção (usar `inert`, `visibility: hidden` ou `aria-hidden`) altera comportamento de navegação e foi registrada na Milestone 7.
