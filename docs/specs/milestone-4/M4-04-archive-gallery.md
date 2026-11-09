# Tech Spec M4-04: O Acervo (Archive Gallery)

## Objetivo
Implementar a galeria `archive.astro` com scroll horizontal (hoje **finito**, sem clone/loop), utilizando `ArchiveGallery.astro` como container e `ArchiveItem.astro` como cada imagem individual com tooltip de metadados no hover.

## Pré-requisitos
- [ ] M2-05 completo (archive.astro com overflow-x habilitado)
- [ ] M4-01 completo (NavMenu funcional)

## Referências
- description.md — Seção 5.4: Archive (`~/Projects/gabi.archive/description.md`, só na máquina do dono)
- Assets: `~/Projects/gabi.archive/assets/portfolio/Archive/`

---

## Instruções de Implementação

### Passo 1: Estrutura de Componentes

```
src/components/
├── ArchiveGallery.astro   ← Container horizontal com scroll
└── ArchiveItem.astro      ← Cada imagem com tooltip
```

### Passo 2: Criar `src/components/ArchiveGallery/ArchiveGallery.astro`

```astro
---
/**
 * ArchiveGallery.astro
 * 
 * Container de scroll horizontal para o acervo.
 * Renderiza ArchiveItems em duas fileiras dispostas horizontalmente.
 * Scroll direction: da direita para a esquerda.
 */
import ArchiveItem from './ArchiveItem.astro';

interface ArchiveEntry {
  src: string;
  alt: string;
  title: string;
  date: string;
  client?: string;
}

interface Props {
  items: ArchiveEntry[];
}

const { items } = Astro.props;
---

<div class="archive-gallery" id="archive-gallery">
  <div class="archive-gallery__track">
    {items.map((item) => (
      <ArchiveItem
        src={item.src}
        alt={item.alt}
        title={item.title}
        date={item.date}
        client={item.client}
      />
    ))}
  </div>
</div>
```

#### Estilos do Gallery

```scss
.archive-gallery {
  width: 100%;
  height: 100%;
  overflow-x: auto;
  overflow-y: hidden;

  // Scrollbar customizada (sutil)
  &::-webkit-scrollbar {
    height: 4px;
  }
  &::-webkit-scrollbar-track {
    background: transparent;
  }
  &::-webkit-scrollbar-thumb {
    background: rgba($color-text-dark, 0.2);
    border-radius: 2px;
  }

  &__track {
    display: flex;
    flex-wrap: wrap;          // Duas fileiras
    flex-direction: column;
    align-content: flex-start;
    gap: $gutter;
    padding: $gutter;
    height: 100%;
    width: max-content;       // Expande horizontalmente
  }
}
```

### Passo 3: Criar `src/components/ArchiveItem/ArchiveItem.astro`

```astro
---
/**
 * ArchiveItem.astro
 * 
 * Item individual do acervo com tooltip de metadados no hover.
 * Imagens mantêm proporção original e se alinham ao centro vertical.
 */
interface Props {
  src: string;
  alt: string;
  title: string;
  date: string;
  client?: string;
}

const { src, alt, title, date, client } = Astro.props;
---

<figure class="archive-item">
  <img
    src={src}
    alt={alt}
    class="archive-item__image"
    loading="lazy"
  />
  <figcaption class="archive-item__tooltip">
    <span class="archive-item__title">{title}</span>
    <span class="archive-item__date">{date}</span>
    {client && <span class="archive-item__client">{client}</span>}
  </figcaption>
</figure>
```

#### Estilos do Item

```scss
.archive-item {
  position: relative;
  height: calc(50% - #{$gutter} / 2);  // Metade do viewport (duas fileiras)
  flex-shrink: 0;

  &__image {
    height: 100%;
    width: auto;                        // Mantém proporção original
    object-fit: contain;
    border-radius: 4px;
  }

  // Tooltip no hover
  &__tooltip {
    position: absolute;
    bottom: -8px;
    left: 50%;
    transform: translateX(-50%) translateY(100%);
    background: rgba($color-bg-dark, 0.9);
    color: $color-text-light;
    padding: 0.5rem 1rem;
    border-radius: 4px;
    white-space: nowrap;
    font-size: $text-xs;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    text-align: center;
    opacity: 0;
    pointer-events: none;
    transition: opacity $transition-fast $ease-default;
  }

  &:hover &__tooltip {
    opacity: 1;
  }

  &__title {
    font-weight: 700;
  }

  &__client {
    color: $color-accent;
  }
}
```

### Passo 4: Usar na archive.astro

```astro
---
import Layout from '@layouts/Layout.astro';
import ArchiveGallery from '@components/ArchiveGallery.astro';

// Dados dos itens do acervo (futuramente podem vir de Content Collections)
const archiveItems = [
  {
    src: '/images/archive/zine-soft-gentle.jpg',
    alt: 'Zine Soft and Gentle',
    title: 'Zine Soft and Gentle',
    date: '2023',
    client: 'Projeto Pessoal',
  },
  // ... mais itens
];
---

<Layout title="Archive">
  <ArchiveGallery items={archiveItems} />
</Layout>
```

### Passo 5: Scroll Horizontal via Wheel (opcional, GSAP)

Para permitir que o scroll do mouse (vertical wheel) controle o scroll horizontal:

```javascript
import { gsap } from 'gsap';
import { Observer } from 'gsap/Observer';

gsap.registerPlugin(Observer);

const gallery = document.getElementById('archive-gallery');

Observer.create({
  target: gallery,
  type: 'wheel',
  onUp: () => { gallery.scrollLeft -= 200; },
  onDown: () => { gallery.scrollLeft += 200; },
  tolerance: 10,
});
```

---

## Decisões de Design

### Por que `flex-wrap: wrap` + `flex-direction: column` para duas fileiras?
Essa combinação faz os itens preencherem a primeira "coluna" verticalmente (2 itens por coluna) e depois fluem horizontalmente, criando naturalmente duas fileiras. É mais simples que usar CSS Grid com `grid-auto-flow: column`.

### Tooltip vs. Overlay
O description.md especifica "descrição flutuante (tooltip) contendo data, cliente e nome da obra". Um tooltip simples com CSS (opacity + hover) é mais performático que uma solução JavaScript, e funciona sem GSAP.

---

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] A galeria permite scroll horizontal (arrastar, scrollbar, wheel convertido)
- [ ] Imagens mantêm sua proporção original e ficam dispostas em duas fileiras
- [ ] Hover sobre uma imagem exibe tooltip com título, data e cliente
- [ ] Não há scroll vertical na página (apenas horizontal)
- [ ] Imagens usam `loading="lazy"` para carregamento progressivo
- [ ] A scrollbar é sutil e estilizada

---

## Estado Final (auditoria de 02/08/2026)

**Entregue.** `ArchiveGallery.astro` (container com scroll horizontal) e `ArchiveItem.astro` (figura com tooltip) implementam o Acervo, e a página `archive.astro` apenas fornece a lista de itens. *Atualização:* o track é **finito** — um único set, sem clone/`wrapScroll`; ao acabar os itens, o scroll para.

Notas de implementação:

- **Usa `ResponsiveImage`, não `<img>` puro.** A spec mostrava uma tag simples com `loading="lazy"`; o `ArchiveItem` delega ao `ResponsiveImage`, ganhando WebP com fallback PNG e placeholder de carregamento.
- **O `Observer` de wheel era um vazamento.** Ele é criado a cada `astro:page-load` na rota `/archive` e, até a auditoria de 02/08/2026, nunca era destruído: cada visita à página somava mais uma instância escutando a roda do mouse. A correção registrou `observer.kill()` no teardown de navegação; *atualização posterior:* o Acervo usa listener colocalizado em `astro:before-swap` (mesmo padrão da Home), sem `window.__gsapCleanups`.
- **O tooltip é exclusivo do mouse.** Aparece no `:hover` e não tem equivalente em `:focus-within`, então um usuário de teclado não alcança os metadados (título, data, cliente). Registrado na Milestone 7.
- **Há uma entrada duplicada** na lista de `archive.astro`: o item `chaveiro` aparece duas vezes. Pode ser intencional (preencher a segunda fileira do carrossel) ou engano de edição; por ser conteúdo visível, a decisão ficou para a Milestone 7.
- **Sem `width`/`height` nos itens**, o que deixa espaço para layout shift durante o carregamento (ver M5-02).
