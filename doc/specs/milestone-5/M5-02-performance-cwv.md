# Tech Spec M4-02: Performance — Core Web Vitals

## Objetivo
Otimizar as métricas de Core Web Vitals (LCP, INP, CLS) com foco em pre-fetching de vídeos, lazy-loading de imagens, e otimização de fontes. Alvo: pontuação verde (≥ 90) no Lighthouse.

## Pré-requisitos
- [ ] M3-07 completo (assets integrados e convertidos)
- [ ] M4-01 completo (SeoHead integrado)

## Referências
- [ADR 001 — Performance como decisão de stack](../architecture/001-frontend-tech-stack-and-ui-architecture.md)
- [PROJECT_HUB.md — Estratégia de Assets](../../../Projects/gabi.archive/PROJECT_HUB.md)

---

## Instruções de Implementação

### 1. LCP (Largest Contentful Paint) — Alvo: < 2.5s

#### 1.1: Priorizar Fontes Críticas

As fontes são o LCP blocker mais provável num site com pouca imagem inicial (Home minimalista):

```html
<!-- No <head> do Layout.astro, antes do SeoHead -->
<link rel="preload" href="/fonts/aptosregular.ttf" as="font" type="font/ttf" crossorigin />
<link rel="preload" href="/fonts/aptosdisplay.ttf" as="font" type="font/ttf" crossorigin />
```

> **Nota:** `pfpixelscript.ttf` NÃO é preloaded — é usado apenas em DynamicTitles, que não são o LCP element.

#### 1.2: Priorizar Hero Image/Content

Na Home, identificar o elemento LCP (provavelmente o nome/logo da Gabi) e marcar como `fetchpriority="high"`:

```html
<img src="/images/gabi-hero.webp" alt="Gabi" fetchpriority="high" loading="eager" />
```

#### 1.3: Pre-fetch de Vídeos nas Páginas de Diretório

Para evitar tela preta nos vídeos de hover, pre-carregar na entrada da página:

```astro
<!-- Em branding.astro e trabalhos.astro -->
<head>
  {projects.map((p) => (
    <link rel="preload" as="video" href={p.videoSrc} type="video/mp4" />
  ))}
</head>
```

### 2. CLS (Cumulative Layout Shift) — Alvo: < 0.1

#### 2.1: Definir Dimensões em Todas as Mídias

Toda `<img>` e `<video>` DEVE ter `width` e `height` explícitos ou `aspect-ratio` CSS:

```scss
// Para imagens responsivas que não sabemos o tamanho exato
.responsive-image {
  width: 100%;
  height: auto;
  aspect-ratio: 16 / 9; // Fallback, ajustar por caso
}
```

#### 2.2: Reservar Espaço para Fontes

O `font-display: swap` (definido em M2-02) pode causar flash. Mitigar com `size-adjust` no `@font-face`:

```scss
@font-face {
  font-family: 'Aptos';
  src: url('/fonts/aptosregular.ttf') format('truetype');
  font-weight: 400;
  font-display: swap;
  size-adjust: 100%;     // Ajustar se a fonte causar shift
  ascent-override: 90%;  // Fine-tune baseado no fallback
}
```

### 3. INP (Interaction to Next Paint) — Alvo: < 200ms

#### 3.1: Debounce em Interações Pesadas

O VideoHoverTrigger já implementa debounce (80ms, M3-05). Verificar que não há handlers de evento pesados bloqueando o main thread.

#### 3.2: `content-visibility: auto` para Conteúdo Off-Screen

Na página Showcase (scroll longo), usar `content-visibility` para evitar renderização de mídias fora da viewport:

```scss
.showcase-media {
  content-visibility: auto;
  contain-intrinsic-size: auto 100vw 56.25vw; // 16:9 placeholder
}
```

#### 3.3: Evitar Layout Thrashing no GSAP

Todas as animações GSAP devem usar propriedades composited (GPU-accelerated):
- ✅ `opacity`, `transform` (translate, scale, rotate)
- ❌ `width`, `height`, `top`, `left`, `margin`, `padding`

### 4. Lazy Loading Global

Toda mídia que não é LCP ou above-the-fold deve usar `loading="lazy"`:

```astro
<!-- Já configurado no ResponsiveImage (M3-07) e ArchiveItem (M3-04) -->
<img loading="lazy" decoding="async" />
```

### 5. Build-time Validation

Rodar Lighthouse no build de produção:

```bash
npm run build
npm run preview

# Em outro terminal:
npx lighthouse http://localhost:4321 --output=html --output-path=./lighthouse-report.html
```

---

## Checklist de Otimização

| Métrica | Técnica | Status |
|---------|---------|--------|
| **LCP** | Preload de fontes críticas | [ ] |
| **LCP** | `fetchpriority="high"` no hero element | [ ] |
| **LCP** | Pre-fetch de vídeos de hover | [ ] |
| **CLS** | `width`/`height` em todas as mídias | [ ] |
| **CLS** | `font-display: swap` + `size-adjust` | [ ] |
| **INP** | Debounce em hover triggers (80ms) | [ ] |
| **INP** | `content-visibility: auto` no Showcase | [ ] |
| **INP** | Apenas props GPU-accelerated no GSAP | [ ] |
| **Geral** | `loading="lazy"` em todas as imagens below-fold | [ ] |
| **Geral** | Vídeos ≤ 5MB (MP4 H.264) | [ ] |
| **Geral** | Imagens WebP com fallback | [ ] |

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] Lighthouse Performance ≥ 90 no build de produção
- [ ] LCP < 2.5s em conexão 4G simulada
- [ ] CLS < 0.1 (sem layout shifts visíveis)
- [ ] INP < 200ms (testar interações de hover no Branding)
- [ ] Nenhum vídeo de hover exibe tela preta ao primeiro mouseenter
- [ ] Total Transfer Size da Home < 500KB (sem cache)
