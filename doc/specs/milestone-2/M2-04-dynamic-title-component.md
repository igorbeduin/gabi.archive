# Tech Spec M2-04: Componente DynamicTitle.astro

## Objetivo
Criar o componente reutilizável `DynamicTitle` — a assinatura visual do portfólio onde a primeira letra de um texto utiliza a fonte pixelada (`PF Pixel Script`) e o restante utiliza a fonte de display (`Aptos Display`).

## Pré-requisitos
- [ ] M2-02 completo (tipografia e font stacks configurados)

## Referências
- [description.md — Seção 4: Tipografia Customizada](../../../Projects/gabi.archive/description.md)
- [ADR 002 — Componente DynamicTitle no UML](../architecture/002-component-architecture.md)

---

## Instruções de Implementação

### Passo 1: Criar `src/components/DynamicTitle.astro`

```astro
---
/**
 * DynamicTitle.astro
 * 
 * Componente de tipografia híbrida da marca.
 * A primeira letra recebe a fonte pixelada (PF Pixel Script),
 * o restante recebe a fonte de display (Aptos Display).
 * 
 * @example
 * <DynamicTitle text="Branding" tag="h2" />
 * <DynamicTitle text="Archive" tag="span" size="hero" />
 */

interface Props {
  /** O texto a ser renderizado */
  text: string;
  /** Tag HTML do wrapper (h1, h2, h3, span, p) */
  tag?: 'h1' | 'h2' | 'h3' | 'span' | 'p';
  /** Escala de tamanho: mapeia para as variáveis $text-* do SCSS */
  size?: 'xl' | '2xl' | '3xl' | 'hero';
  /** Classe CSS adicional para customização contextual */
  class?: string;
}

const {
  text,
  tag: Tag = 'h2',
  size = '2xl',
  class: className = '',
} = Astro.props;

const firstLetter = text.charAt(0);
const restOfText = text.slice(1);
---

<Tag class:list={['dynamic-title', `dynamic-title--${size}`, className]}>
  <span class="dynamic-title__pixel" aria-hidden="true">{firstLetter}</span>
  <span class="dynamic-title__display">{restOfText}</span>
  <!-- Texto completo para screen readers (a11y) -->
  <span class="visually-hidden">{text}</span>
</Tag>

<style lang="scss">
  .dynamic-title {
    display: inline-flex;
    align-items: baseline;
    line-height: 1;
    letter-spacing: -0.02em;
    white-space: nowrap;

    &__pixel {
      font-family: $font-pixel;
      // A fonte pixelada tem proporções diferentes,
      // ajustar verticalmente para alinhar com a Display
      position: relative;
      top: 0.05em;
    }

    &__display {
      font-family: $font-display;
      font-weight: 400;
      text-transform: lowercase;
    }

    // --- Escalas de tamanho ---
    &--xl {
      .dynamic-title__pixel,
      .dynamic-title__display {
        font-size: $text-xl;
      }
    }

    &--2xl {
      .dynamic-title__pixel,
      .dynamic-title__display {
        font-size: $text-2xl;
      }
    }

    &--3xl {
      .dynamic-title__pixel,
      .dynamic-title__display {
        font-size: $text-3xl;
      }
    }

    &--hero {
      .dynamic-title__pixel,
      .dynamic-title__display {
        font-size: $text-hero;
      }
    }
  }
</style>
```

### Passo 2: Considerações de Acessibilidade

O texto real é dividido em dois `<span>` visuais. Para screen readers:
- Os spans visuais recebem `aria-hidden="true"` no span da primeira letra (evita leitura fragmentada).
- Um `<span class="visually-hidden">` contém o texto completo para leitura contínua.

> **Nota:** `visually-hidden` foi definido no `global.scss` (M2-02).

### Passo 3: Uso Planejado

O componente será utilizado nos seguintes contextos:

| Contexto | Tag | Size | Milestone |
|----------|-----|------|-----------|
| Itens do NavDrawer | `span` | `xl` | M3-01 |
| Títulos de Case (Branding/Trabalhos) | `h2` | `hero` | M3-05 |
| Títulos da Home | `h1` | `3xl` | M3-02 |
| Títulos do Archive | `h3` | `2xl` | M3-04 |

---

## Decisões de Design

### Por que `inline-flex` em vez de `block`?
O componente precisa se comportar como um elemento inline quando inserido dentro de linhas de texto no NavDrawer, mas também funcionar como bloco quando usado como `h1`/`h2` de página. `inline-flex` com `align-items: baseline` garante ambos os usos.

### Por que a escala é via SCSS e não via `style` inline?
A escala tipográfica usa `clamp()` para ser fluid (responsiva sem media queries). Passar tamanho via `style` inline quebraria esse comportamento e conflitaria com o princípio de markup limpo (ADR 001).

### Por que não usar CSS `::first-letter`?
O pseudo-elemento `::first-letter` não permite trocar a `font-family` de forma confiável cross-browser. A abordagem programática (separar a string em dois spans) é a única garantia de fidelidade visual.

---

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] A primeira letra renderiza com `PF Pixel Script`
- [ ] O restante do texto renderiza com `Aptos Display`
- [ ] Ambas as partes ficam alinhadas na mesma baseline
- [ ] O componente funciona com `tag="h1"`, `tag="span"` e `tag="p"`
- [ ] As 4 escalas (`xl`, `2xl`, `3xl`, `hero`) são visualmente distintas e fluid
- [ ] Um screen reader lê o texto completo de forma contínua (testar com Accessibility Inspector)
