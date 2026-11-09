# Tech Spec M2-04: Componente DynamicTitle.astro

## Objetivo
Criar o componente reutilizável `DynamicTitle` — a assinatura visual do portfólio onde a primeira letra de um texto utiliza a fonte pixelada (`PF Pixel Script`) e o restante utiliza a fonte de display (`Aptos Display`).

## Pré-requisitos
- [ ] M2-02 completo (tipografia e font stacks configurados)

## Referências
- description.md — Seção 4: Tipografia Customizada (`~/Projects/gabi.archive/description.md`, só na máquina do dono)
- [ADR 002 — Componente DynamicTitle no UML](../architecture/002-component-architecture.md)

---

## Instruções de Implementação

### Passo 1: Criar `src/components/DynamicTitle/DynamicTitle.astro`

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
| Itens do NavDrawer | `span` | `xl` | M4-01 |
| Títulos de Case (Branding/Trabalhos) | `h2` | `hero` | M4-05 |
| Títulos da Home | `h1` | `3xl` | M4-02 |
| Títulos do Archive | `h3` | `2xl` | M4-04 |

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

---

## Estado Final (auditoria de 02/08/2026)

**Entregue e ampliado.** `src/components/DynamicTitle/DynamicTitle.astro` implementa a tipografia híbrida e é usado no `NavDrawer`, na home, nos `ProjectCard` e no `ArchiveItem`.

A solução de acessibilidade merece destaque porque é contraintuitiva: partir uma palavra em dois `<span>` faria um leitor de tela anunciar duas palavras separadas ("G", "abi"). Por isso o componente renderiza o texto completo num elemento `.visually-hidden`, que é o que a tecnologia assistiva lê, e marca as partes visíveis como decorativas com `aria-hidden`.

Notas de implementação:

- **Correção aplicada na auditoria de 02/08/2026.** Apenas o span da primeira letra tinha `aria-hidden="true"`; o span com o restante do texto ficou de fora. O resultado era um leitor de tela anunciar o fragmento visível e, em seguida, a palavra inteira do elemento `.visually-hidden` — para "Gabi", algo como "abi, Gabi". O `aria-hidden` foi estendido ao segundo span, sem qualquer efeito visual.

- **Prop `outlined` não estava na spec.** Foi adicionada durante a M4-05 para os títulos de Case sobre vídeo de fundo, onde texto sólido some contra a mídia. Vem acompanhada de `outlineColor` e `outlineWidth`, e o contorno é feito com um pseudo-elemento `::before` alimentado por `data-text`.
- **Uso multilinha.** O `NavDrawer` renderiza "Trabalhos / Selecionados" em duas linhas, caso não previsto no snippet original da spec.
- A tabela de escalas por contexto (`xl`, `2xl`, `3xl`, `hero`) foi seguida na prática.
