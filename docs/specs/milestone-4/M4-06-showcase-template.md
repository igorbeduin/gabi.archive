# Tech Spec M4-06: Showcase (Template de Case)

## Objetivo
Criar o layout dinâmico `/showcase/[slug].astro` — a tela de detalhamento imersivo de um Case/Projeto. Esta é a **única rota com scroll vertical infinito**, rompendo a regra de viewport travado para permitir uma experiência de mergulho no projeto.

## Pré-requisitos
- [ ] M2-05 completo (showcase/[slug].astro scaffoldado com getStaticPaths)
- [ ] M4-05 completo (ProjectCards linkam para `/showcase/[slug]`)

## Referências
- description.md — Seção 5.6: Trabalho de Destaque (`~/Projects/gabi.archive/description.md`, só na máquina do dono)
- Assets: `~/Projects/gabi.archive/assets/portfolio/Trabalho de Destaque/`

---

## Instruções de Implementação

### Passo 1: Definir Estrutura de Dados dos Cases

Usar Astro Content Collections para gerenciar os cases de forma tipada. Criar `src/content/config.ts`:

```typescript
import { defineCollection, z } from 'astro:content';

const showcaseCollection = defineCollection({
  type: 'data',
  schema: z.object({
    title: z.string(),
    slug: z.string(),
    category: z.enum(['branding', 'trabalhos']),
    description: z.string().optional(),
    media: z.array(
      z.object({
        type: z.enum(['image', 'video', 'gif']),
        src: z.string(),
        alt: z.string(),
        fullWidth: z.boolean().default(true),
      })
    ),
    videoPreview: z.string().optional(), // Vídeo para o hover trigger
  }),
});

export const collections = {
  showcase: showcaseCollection,
};
```

### Passo 2: Criar Dados de Exemplo

Criar `src/content/showcase/` com arquivos JSON por case:

```json
// src/content/showcase/leticia-piercer.json
{
  "title": "Letícia Piercer",
  "slug": "leticia-piercer",
  "category": "branding",
  "description": "Identidade visual completa para estúdio de piercing.",
  "media": [
    { "type": "image", "src": "/images/showcase/leticia/hero.jpg", "alt": "Logo Letícia Piercer", "fullWidth": true },
    { "type": "video", "src": "/videos/showcase/leticia/processo.mp4", "alt": "Processo criativo", "fullWidth": true },
    { "type": "image", "src": "/images/showcase/leticia/aplicacao-1.jpg", "alt": "Aplicação em cartão", "fullWidth": false }
  ],
  "videoPreview": "/videos/leticia.mp4"
}
```

### Passo 3: Implementar `ShowcaseLayout.astro`

Componente de layout dedicado que habilita scroll vertical:

```astro
---
/**
 * ShowcaseLayout.astro
 *
 * Layout para a tela de Showcase (Case Detail).
 * EXCEÇÃO: habilita scroll vertical infinito.
 * Sobrescreve o overflow:hidden do Layout base.
 */
interface Props {
  title: string;
}

const { title } = Astro.props;
---

<div class="showcase-layout">
  <header class="showcase-layout__header">
    <h1 class="showcase-layout__title">{title}</h1>
  </header>
  
  <div class="showcase-layout__content">
    <slot />
  </div>
</div>

<style lang="scss">
  .showcase-layout {
    width: 100%;
    min-height: 100%;
    // Scroll vertical habilitado — EXCEÇÃO à regra global
    overflow-y: auto;
    overflow-x: hidden;

    &__header {
      height: $viewport-height;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    &__title {
      font-family: $font-display;
      font-size: $text-hero;
      text-align: center;
    }

    &__content {
      display: flex;
      flex-direction: column;
      gap: 0; // Assets encostam uns nos outros (imersão)
    }
  }
</style>
```

### Passo 4: Implementar `src/pages/showcase/[slug].astro`

```astro
---
import { getCollection } from 'astro:content';
import Layout from '@layouts/Layout.astro';
import ShowcaseLayout from '@components/ShowcaseLayout.astro';

export async function getStaticPaths() {
  const cases = await getCollection('showcase');
  return cases.map((entry) => ({
    params: { slug: entry.data.slug },
    props: { caseData: entry.data },
  }));
}

const { caseData } = Astro.props;
---

<Layout title={caseData.title}>
  <ShowcaseLayout title={caseData.title}>
    {caseData.media.map((item) => (
      <div class:list={['showcase-media', { 'showcase-media--full': item.fullWidth }]}>
        {item.type === 'video' ? (
          <video
            src={item.src}
            autoplay
            muted
            loop
            playsinline
            class="showcase-media__video"
          />
        ) : (
          <img
            src={item.src}
            alt={item.alt}
            loading="lazy"
            class="showcase-media__image"
          />
        )}
      </div>
    ))}
  </ShowcaseLayout>
</Layout>

<style lang="scss">
  .showcase-media {
    width: 100%;

    &--full {
      // Assets fullscreen sem margem
      img, video {
        width: 100%;
        height: auto;
        display: block;
      }
    }

    &__video {
      width: 100%;
      height: auto;
    }

    &__image {
      width: 100%;
      height: auto;
    }
  }
</style>
```

---

## Decisões de Design

### Content Collections vs. dados hardcoded
Content Collections garantem validação de schema em build time e permitem escalar facilmente para dezenas de cases sem modificar o template. Os dados ficam em JSON, que é fácil de manter para um site estático.

### Scroll vertical infinito
O `.showcase-layout` aplica `overflow-y: auto` localmente, sobrescrevendo o `overflow: hidden` do `<main>` no Layout. Isso é possível porque o scroll é contido dentro do componente.

### Assets fullscreen sem gaps
O description.md descreve "assets do projeto ocupam o espaço inteiro da tela enquanto o usuário rola a página para baixo". O `gap: 0` garante que as mídias se encostam, criando a imersão total.

---

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] A rota `/showcase/[slug]` renderiza para cada case cadastrado
- [ ] Scroll vertical funciona livremente (a regra de viewport travado é quebrada aqui)
- [ ] O header exibe o título do case centralizado em fullscreen
- [ ] Mídias (imagens e vídeos) ocupam 100% da largura quando `fullWidth: true`
- [ ] Vídeos do showcase têm autoplay, muted e loop
- [ ] Imagens usam `loading="lazy"` para carregamento progressivo
- [ ] `npm run build` compila todas as rotas dinâmicas sem erros
- [ ] Content Collections validam o schema em build time

---

## Estado Final (auditoria de 02/08/2026)

**Entregue, com API diferente da planejada.** `ShowcaseLayout.astro` e `src/pages/showcase/[slug].astro` renderizam o Case a partir da coleção de conteúdo. *Atualização:* cada mídia é uma `.showcase-section` de viewport; o `Observer` GSAP (ex-Home) avança entre seções. Com `prefers-reduced-motion`, cai em rolagem nativa vertical.

Notas de implementação:

- **A configuração não fica onde a spec dizia.** Esta spec descreve `src/content/config.ts` com `defineCollection({ type: 'data' })`, forma descontinuada no Astro v5+. O código usa **`src/content.config.ts`** com a Content Layer API e um loader `glob`. A migração foi feita no commit `37eec5f` e está documentada no [ADR 005](../../architecture/005-content-collections-content-layer.md).
- **Existe um único Case cadastrado:** `src/content/showcase/leticia-piercer.json`. Como `getStaticPaths()` deriva as rotas da coleção, todos os outros links de Showcase espalhados por `/branding` e `/trabalhos` retornam 404.
- **Nenhum Case usa mídia de vídeo hoje.** O `leticia-piercer.json` tem três mídias: duas imagens e um GIF. O ramo de `<video>` do template existe e está correto, mas nunca é exercitado — e o teste `tests/e2e/showcase.spec.ts` inclusive assevera que há **zero** elementos de vídeo na página.
- Os campos `category` e `videoPreview` do schema não são lidos por nenhum componente.
