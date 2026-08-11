# Tech Spec M5-03: Acessibilidade (a11y)

## Objetivo
Implementar os requisitos mínimos de acessibilidade: estados ARIA corretos, navegação por teclado completa, gerenciamento de foco e indicadores visuais para todos os elementos interativos.

## Pré-requisitos
- [ ] M5-02 completo (performance otimizada)
- [ ] Milestone 4 completa (todos os componentes interativos implementados)

## Referências
- WCAG 2.1 AA (alvo mínimo)
- [ADR 002 — Todos os componentes interativos](../architecture/002-component-architecture.md)

---

## Instruções de Implementação

### 1. Navegação por Teclado

#### 1.1: Skip Navigation Link

Adicionar no topo do `Layout.astro`, antes de qualquer outro conteúdo:

```html
<a href="#main-content" class="skip-link">Pular para o conteúdo</a>
<!-- ... nav, return button ... -->
<main id="main-content" class="page-content">
  <slot />
</main>
```

```scss
.skip-link {
  position: absolute;
  top: -100%;
  left: 0;
  padding: 0.75rem 1.5rem;
  background: $color-accent;
  color: $color-text-light;
  z-index: 9999;
  font-weight: 700;
  transition: top $transition-fast;

  &:focus {
    top: 0;
  }
}
```

#### 1.2: Focus Trap no NavDrawer

Quando o drawer está aberto, Tab e Shift+Tab devem circular apenas dentro do drawer:

```javascript
function trapFocus(container) {
  const focusables = container.querySelectorAll(
    'a[href], button, [tabindex]:not([tabindex="-1"])'
  );
  const first = focusables[0];
  const last = focusables[focusables.length - 1];

  container.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;

    if (e.shiftKey) {
      if (document.activeElement === first) {
        e.preventDefault();
        last.focus();
      }
    } else {
      if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  // Focar o primeiro elemento ao abrir
  first?.focus();
}
```

#### 1.3: Escape para Fechar

Já implementado em M4-01 (`NavMenu`). Verificar que funciona e retorna foco ao trigger.

### 2. ARIA States

#### 2.1: NavMenu

```html
<button
  aria-label="Abrir menu de navegação"
  aria-expanded="false"         <!-- Atualizado dinamicamente -->
  aria-controls="nav-drawer"
>
```

```html
<div
  id="nav-drawer"
  role="dialog"
  aria-label="Menu de navegação"
  aria-modal="true"             <!-- Quando aberto -->
>
```

#### 2.2: VideoHoverTrigger

Os triggers não precisam de ARIA especial — são links (`<a>`) com texto descritivo. Garantir que o texto do `DynamicTitle` seja legível por screen readers (implementado em M2-04 com `visually-hidden`).

#### 2.3: GlobalBackgroundVideo

O vídeo de background é puramente decorativo:

```html
<video aria-hidden="true" tabindex="-1">
```

#### 2.4: Archive Tooltips

```html
<figure role="group" aria-label={title}>
  <img alt="Descrição detalhada da imagem" />
  <figcaption>...</figcaption>
</figure>
```

### 3. Focus Indicators

Garantir que TODOS os elementos interativos tenham indicadores de foco visíveis:

```scss
// Em global.scss
*:focus-visible {
  outline: 2px solid $color-accent;
  outline-offset: 3px;
  border-radius: 2px;
}

// Remover outline padrão apenas para mouse
*:focus:not(:focus-visible) {
  outline: none;
}
```

### 4. Reduced Motion

Respeitar a preferência do sistema operacional:

```scss
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
```

No GSAP, verificar antes de animar:

```javascript
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

if (!prefersReducedMotion) {
  // Inicializar animações GSAP
}
```

### 5. Contraste de Cores

Verificar que todas as combinações de cor atendem WCAG AA (ratio ≥ 4.5:1 para texto normal):

| Combinação | Ratio Esperado | Status |
|------------|---------------|--------|
| `$color-text-dark` sobre `$color-bg-light` | ~15:1 | ✅ |
| `$color-text-light` sobre `$color-bg-dark` | ~15:1 | ✅ |
| `$color-accent` sobre `$color-bg-dark` | Verificar | [ ] |
| `$color-accent` sobre `$color-bg-light` | Verificar | [ ] |

### 6. Semântica HTML

Verificar em todas as páginas:

- [ ] Um `<h1>` por página (nunca mais de um)
- [ ] Hierarquia de headings não pula níveis (h1 → h2 → h3, nunca h1 → h3)
- [ ] `<nav>` para navegação, `<main>` para conteúdo, `<footer>` para rodapé
- [ ] Listas (`<ul>/<ol>`) para grupos de itens (links do nav, clientes)
- [ ] `<figure>` + `<figcaption>` para mídias com legenda

---

## Ferramentas de Validação

```bash
# Lighthouse a11y
npx lighthouse http://localhost:4321 --only-categories=accessibility

# axe-core (via CLI)
npx @axe-core/cli http://localhost:4321

# Testar navegação por teclado manualmente:
# Tab, Shift+Tab, Enter, Escape, Arrow Keys
```

---

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] Lighthouse Accessibility ≥ 90
- [ ] axe-core reporta 0 violações críticas
- [ ] Skip link funciona e é visível ao focar
- [ ] Focus trap contém navegação dentro do NavDrawer
- [ ] Escape fecha o drawer e retorna foco ao trigger
- [ ] Todos os elementos interativos têm `focus-visible` com outline rosa
- [ ] `prefers-reduced-motion: reduce` desabilita animações GSAP
- [ ] Contraste de cores ≥ 4.5:1 para todo texto normal
- [ ] Cada página tem exatamente um `<h1>` com hierarquia de headings correta
- [ ] O vídeo de background é `aria-hidden="true"` (decorativo)

---

## Estado Final (auditoria de 02/08/2026)

**Entregue parcialmente.** Os fundamentos estão no lugar, mas a cobertura não alcança todos os componentes interativos, e nenhuma verificação automatizada de acessibilidade foi executada — **não há axe-core no projeto**, então o critério "0 violações críticas" não foi verificado.

Implementado e confirmado:

- Skip link para o conteúdo principal no `Layout.astro`.
- Estilo de `:focus-visible` com contorno de acento no `global.scss`.
- `NavMenu` com `aria-label`, `aria-expanded` e `aria-controls`; drawer com `role="dialog"`; Escape fecha e devolve o foco ao trigger; ciclo de `Tab` contido no drawer.
- `prefers-reduced-motion` neutraliza transições e animações CSS, e desliga a navegação animada da home.
- O player de fundo é `aria-hidden="true"`.

Lacunas confirmadas:

- **`prefers-reduced-motion` não alcança o GSAP fora da home.** As animações do drawer do menu e o scroll horizontal do Acervo continuam animando mesmo com a preferência de movimento reduzido ativa. A regra CSS não afeta GSAP, que anima via JavaScript — cada componente precisa consultar a media query, e só o `Home.astro` (rota `/`) fazia isso na época deste registro — drawer e Acervo passaram a checar depois (itens 7.13).
- **O critério de um `<h1>` por página não é cumprido.** A home não tem `<h1>` na seção ativa, e `/branding` e `/trabalhos` têm vários `<h2>` de Case sem um `<h1>` que os anteceda.
- **O drawer fechado continua alcançável por `Tab`**, porque é ocultado por opacidade e não por `visibility`, `inert` ou `aria-hidden`.
- **A prévia em vídeo e o tooltip do Acervo são exclusivos do mouse**, sem equivalente por foco de teclado.
- **O rodapé da home aparenta ser navegação mas não tem links**, sendo inalcançável por teclado.
- **O contraste de cores não foi auditado** com ferramenta.

Correção aplicada na auditoria: o `DynamicTitle` marcava como decorativo apenas o span da primeira letra, deixando o restante do texto visível para a tecnologia assistiva **além** do texto completo do elemento `.visually-hidden`. O resultado era uma leitura duplicada ("abi", depois "Gabi"). O `aria-hidden` foi estendido ao segundo span. Como o componente é usado em títulos, no menu e nos cartões de Case, a correção melhora a leitura em praticamente todas as telas.

As demais lacunas alteram comportamento percebido (ordem de foco, estrutura de headings, animações) e estão registradas na Milestone 7.
