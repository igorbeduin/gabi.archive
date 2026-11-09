# Tech Spec M2-02: Configurar Variáveis Globais de Estilo

## Objetivo
Criar o sistema de design tokens em SCSS: cores, tipografia e espaçamento. Configurar `@font-face` para as 3 famílias tipográficas e definir as variáveis globais que serão injetadas automaticamente em todos os componentes.

## Pré-requisitos
- [ ] M2-01 completo (projeto Astro inicializado, fontes copiadas para `public/fonts/`)

## Referências
- description.md — Seção 4: Sistema Tipográfico e Cores (`~/Projects/gabi.archive/description.md`, só na máquina do dono)
- [ADR 001 — Rejeição de Tema Global](../architecture/001-frontend-tech-stack-and-ui-architecture.md)

---

## Instruções de Implementação

### Passo 1: Criar `src/styles/_variables.scss`

```scss
// ==============================================
// Design Tokens — gabi.archive
// ==============================================

// --- Cores Base ---
// Nota: NÃO existe tema global dark/light (ADR 001, decisão 5).
// A variação de fundo é por página, não por preferência do usuário.
$color-bg-light:   #f5f5f0;    // Off-white (About, Home)
$color-bg-dark:    #0a0a0a;    // Quase-preto (Contato)
$color-text-dark:  #1a1a1a;    // Tipografia sobre fundo claro
$color-text-light: #f5f5f0;    // Tipografia sobre fundo escuro
$color-accent:     #e8528a;    // Rosa — sotaque da marca (flor, highlights)

// --- Espaçamento e Layout ---
$viewport-width:  100vw;
$viewport-height: 100dvh;      // dvh é mais confiável em mobile que vh
$gutter:          clamp(16px, 2vw, 32px);
$nav-z-index:     1000;
$video-z-index:   -1;

// --- Breakpoints ---
$bp-mobile:  480px;
$bp-tablet:  768px;
$bp-desktop: 1024px;
$bp-wide:    1440px;

// --- Timing (Animações GSAP) ---
$transition-fast:    0.2s;
$transition-default: 0.3s;
$transition-slow:    0.6s;
$ease-default:       cubic-bezier(0.25, 0.1, 0.25, 1);
```

### Passo 2: Criar `src/styles/_typography.scss`

```scss
// ==============================================
// Sistema Tipográfico — gabi.archive
// ==============================================

// --- @font-face: Aptos (Corpo de Texto) ---
@font-face {
  font-family: 'Aptos';
  src: url('/fonts/aptosregular.ttf') format('truetype');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}

@font-face {
  font-family: 'Aptos';
  src: url('/fonts/aptosbold.ttf') format('truetype');
  font-weight: 700;
  font-style: normal;
  font-display: swap;
}

@font-face {
  font-family: 'Aptos';
  src: url('/fonts/aptositalic.ttf') format('truetype');
  font-weight: 400;
  font-style: italic;
  font-display: swap;
}

@font-face {
  font-family: 'Aptos';
  src: url('/fonts/aptosbolditalic.ttf') format('truetype');
  font-weight: 700;
  font-style: italic;
  font-display: swap;
}

// --- @font-face: Aptos Display (Títulos e Destaque) ---
@font-face {
  font-family: 'Aptos Display';
  src: url('/fonts/aptosdisplay.ttf') format('truetype');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}

@font-face {
  font-family: 'Aptos Display';
  src: url('/fonts/aptosdisplaybold.ttf') format('truetype');
  font-weight: 700;
  font-style: normal;
  font-display: swap;
}

// --- @font-face: PF Pixel Script (Primeira letra do DynamicTitle) ---
@font-face {
  font-family: 'PF Pixel Script';
  src: url('/fonts/pfpixelscript.ttf') format('truetype');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}

// --- Font Stacks ---
$font-body:    'Aptos', system-ui, -apple-system, sans-serif;
$font-display: 'Aptos Display', 'Aptos', system-ui, sans-serif;
$font-pixel:   'PF Pixel Script', monospace;

// --- Escala Tipográfica (fluid) ---
$text-xs:    clamp(0.7rem,  0.65rem + 0.25vw, 0.8rem);
$text-sm:    clamp(0.8rem,  0.75rem + 0.3vw,  0.95rem);
$text-base:  clamp(0.95rem, 0.85rem + 0.4vw,  1.1rem);
$text-lg:    clamp(1.15rem, 1rem + 0.6vw,     1.4rem);
$text-xl:    clamp(1.5rem,  1.2rem + 1vw,     2rem);
$text-2xl:   clamp(2rem,    1.5rem + 2vw,     3.5rem);
$text-3xl:   clamp(3rem,    2rem + 3vw,       5.5rem);
$text-hero:  clamp(4rem,    2.5rem + 5vw,     8rem);
```

### Passo 3: Criar `src/styles/global.scss`

```scss
// ==============================================
// Reset e Estilos Globais — gabi.archive
// ==============================================
@use 'variables' as *;
@use 'typography' as *;

// --- Reset Mínimo ---
*,
*::before,
*::after {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html {
  font-family: $font-body;
  font-size: 16px;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-rendering: optimizeLegibility;

  // REGRA DE OURO: Viewport travado (ver M2-03)
  overflow: hidden;
  height: $viewport-height;
  width: $viewport-width;
}

body {
  min-height: $viewport-height;
  width: $viewport-width;
  overflow: hidden;
  color: $color-text-dark;
  background-color: $color-bg-light;
}

a {
  color: inherit;
  text-decoration: none;
}

img, video {
  display: block;
  max-width: 100%;
}

// --- Utilitários ---
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
```

### Passo 4: Verificar Injeção Automática

Confirmar que o `astro.config.mjs` (configurado em M2-01) injeta `_variables.scss` e `_typography.scss` via `additionalData`. Isso permite usar variáveis como `$color-accent` em qualquer componente sem `@use` manual:

```astro
<!-- Qualquer componente.astro -->
<style lang="scss">
  .test {
    color: $color-accent;        // ← Deve compilar sem erro
    font-family: $font-pixel;   // ← Deve compilar sem erro
  }
</style>
```

---

## Arquivos Criados

| Arquivo | Propósito |
|---------|-----------|
| `src/styles/_variables.scss` | Design tokens (cores, espaçamento, breakpoints, z-index, timing) |
| `src/styles/_typography.scss` | @font-face + font stacks + escala tipográfica fluid |
| `src/styles/global.scss` | Reset CSS + estilos base do body + classe .visually-hidden |

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] Variáveis SCSS são acessíveis em qualquer componente `.astro` com `<style lang="scss">` sem `@use` manual
- [ ] As 3 fontes carregam no navegador (verificar na aba Network do DevTools: Aptos, Aptos Display, PF Pixel Script)
- [ ] `font-display: swap` garante que o texto é visível durante o carregamento das fontes
- [ ] O reset CSS elimina margens/paddings padrão do navegador
- [ ] Não há scrollbar em nenhum eixo (verificar em viewport 1920x1080 e 375x812)

---

## Estado Final (auditoria de 02/08/2026)

**Entregue.** Os três arquivos existem e são a base de estilo de todo o projeto: `src/styles/_variables.scss` (tokens), `src/styles/_typography.scss` (`@font-face` e escalas) e `src/styles/global.scss` (reset, viewport lock, utilitários de acessibilidade).

Notas de implementação:

- **`100dvh`, não `100vh`.** O token `$viewport-height` usa `100dvh` (*dynamic viewport height*), enquanto o dossiê funcional e o ADR 001 falam em `100vh`. A troca é intencional e importante: em navegadores móveis, `100vh` inclui a barra de endereço que se retrai durante o scroll, causando corte de conteúdo num layout de viewport travado. `100dvh` acompanha a área realmente visível.
- **Sete `@font-face` declarados**, cobrindo Aptos (regular, bold, italic, bold italic), Aptos Display (regular, bold) e PF Pixel Script. Dois arquivos presentes em `public/fonts/` **não são declarados** e portanto nunca carregam: `aptosdisplayitalic.ttf` e `aptosdisplaybolditalic.ttf`.
- **Formato das fontes.** Todas são `.ttf`. Converter para `.woff2` reduziria o peso em cerca de 30–50% sem perda visual; não foi feito e está registrado como pendência na Milestone 7.
- **`prefers-reduced-motion`** é tratado no `global.scss` neutralizando transições e animações CSS. Isso **não** alcança animações feitas via GSAP, que precisam checar a media query em JavaScript — o `Home.astro` faz isso na Home; drawer e Acervo também checam (ver M5-03 / itens 7.13).
- **Dupla carga em `global.scss`.** O arquivo declara `@use 'variables'` e `@use 'typography'` explicitamente, além de recebê-los via `additionalData` do `astro.config.mjs`. Como o Sass deduplica `@use`, não há saída duplicada; o import explícito foi mantido por deixar a dependência visível na leitura do arquivo.
