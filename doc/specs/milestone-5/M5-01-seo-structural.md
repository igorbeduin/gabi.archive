# Tech Spec M4-01: SEO Estrutural — SeoHead.astro

## Objetivo
Implementar o componente `<SeoHead.astro>` com meta tags dinâmicas, Open Graph, Twitter Cards e dados estruturados (JSON-LD) para cada rota, maximizando a descoberta do portfólio em mecanismos de busca e redes sociais.

## Pré-requisitos
- [ ] Milestone 3 completa (todas as páginas com conteúdo)

## Referências
- Todas as rotas definidas no [PROJECT_HUB.md](../../../Projects/gabi.archive/PROJECT_HUB.md)

---

## Instruções de Implementação

### Passo 1: Criar `src/components/SeoHead.astro`

```astro
---
/**
 * SeoHead.astro
 *
 * Componente de SEO dinâmico injetado no <head> do Layout.
 * Gera meta tags, Open Graph, Twitter Cards e JSON-LD
 * automaticamente com base nas props da página.
 */
interface Props {
  title: string;
  description?: string;
  image?: string;            // URL da imagem OG (absoluta)
  type?: 'website' | 'article';
  noindex?: boolean;         // Para páginas que não devem ser indexadas
}

const {
  title,
  description = 'Portfólio digital de Gabi — Designer Gráfico e Artista Multimídia. Branding, identidade visual e experimentos criativos.',
  image = '/images/og-default.jpg',
  type = 'website',
  noindex = false,
} = Astro.props;

const canonicalURL = new URL(Astro.url.pathname, Astro.site);
const fullTitle = `${title} | gabi.archive`;
const ogImage = new URL(image, Astro.site).toString();

// JSON-LD: Dados Estruturados
const jsonLd = {
  '@context': 'https://schema.org',
  '@type': type === 'article' ? 'CreativeWork' : 'WebSite',
  name: fullTitle,
  description,
  url: canonicalURL.toString(),
  image: ogImage,
  author: {
    '@type': 'Person',
    name: 'Gabi',
    jobTitle: 'Designer Gráfico e Artista Multimídia',
  },
};
---

<!-- SEO Básico -->
<title>{fullTitle}</title>
<meta name="description" content={description} />
<link rel="canonical" href={canonicalURL} />
{noindex && <meta name="robots" content="noindex, nofollow" />}

<!-- Open Graph -->
<meta property="og:title" content={fullTitle} />
<meta property="og:description" content={description} />
<meta property="og:image" content={ogImage} />
<meta property="og:url" content={canonicalURL} />
<meta property="og:type" content={type} />
<meta property="og:site_name" content="gabi.archive" />
<meta property="og:locale" content="pt_BR" />

<!-- Twitter Card -->
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content={fullTitle} />
<meta name="twitter:description" content={description} />
<meta name="twitter:image" content={ogImage} />

<!-- JSON-LD -->
<script type="application/ld+json" set:html={JSON.stringify(jsonLd)} />
```

### Passo 2: Integrar no Layout.astro

Substituir as meta tags hardcoded do Layout pelo componente:

```astro
---
import SeoHead from '@components/SeoHead.astro';
---

<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <SeoHead
    title={title}
    description={description}
  />
  <ClientRouter />
</head>
```

### Passo 3: Configurar `site` no astro.config.mjs

Para URLs canônicas absolutas:

```javascript
export default defineConfig({
  site: 'https://gabi.archive', // Substituir pelo domínio final
  // ... resto da config
});
```

### Passo 4: Uso por Página

Cada página passa suas props específicas via Layout:

```astro
<!-- showcase/[slug].astro -->
<Layout
  title={caseData.title}
  description={caseData.description}
>
```

### Passo 5: Criar Imagem OG Padrão

Gerar uma imagem OG (1200×630px) que represente o portfólio. Colocar em `public/images/og-default.jpg`.

---

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] Cada página tem `<title>`, `<meta description>` e `<link canonical>` únicos
- [ ] Open Graph tags são válidas (testar com Facebook Sharing Debugger)
- [ ] Twitter Card tags são válidas (testar com Twitter Card Validator)
- [ ] JSON-LD é válido (testar com Google Rich Results Test)
- [ ] A imagem OG padrão carrega corretamente
- [ ] Páginas de Showcase usam descrição e imagem do case específico
- [ ] `Astro.site` resolve para URL absoluta no build
