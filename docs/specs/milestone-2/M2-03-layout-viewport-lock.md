# Tech Spec M2-03: Layout.astro e Viewport Lock

## Objetivo
Criar o `Layout.astro` — a casca persistente que encapsula todas as páginas. Implementa o viewport travado (`100dvh` × `100vw`), habilita View Transitions para navegação SPA-like, e reserva os slots para os componentes globais persistentes (NavMenu, ReturnButton, GlobalBackgroundVideo).

## Pré-requisitos
- [ ] M2-02 completo (global.scss, variáveis e tipografia configuradas)

## Referências
- [ADR 002 — Arquitetura de Componentes, Seção 1 e 5](../architecture/002-component-architecture.md)
- description.md — Seção 2: Regras Globais de Arquitetura (`~/Projects/gabi.archive/description.md`, só na máquina do dono)

---

## Instruções de Implementação

### Passo 1: Criar `src/layouts/Layout.astro`

```astro
---
// Layout.astro — Casca Persistente
import '../styles/global.scss';

interface Props {
  title: string;
  description?: string;
  bgColor?: 'light' | 'dark';
}

const {
  title,
  description = 'Portfólio digital de Gabi — Designer Gráfico e Artista Multimídia',
  bgColor = 'light',
} = Astro.props;

const currentPath = Astro.url.pathname;
---

<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="description" content={description} />
    <title>{title} | gabi.archive</title>

    <!-- View Transitions: habilita navegação SPA-like -->
    <ClientRouter />
  </head>

  <body class:list={[`bg-${bgColor}`]} data-path={currentPath}>

    <!-- ========================================
         COMPONENTES PERSISTENTES (transition:persist)
         Estes NÃO são destruídos durante navegação.
         Serão implementados nas Milestones 3.1 e 3.5.
         ======================================== -->

    <!-- NavMenu — Canto superior esquerdo -->
    <nav transition:persist="nav-menu" class="global-nav">
      <!-- NavMenu.astro será inserido aqui (M4-01) -->
    </nav>

    <!-- ReturnButton — Canto superior direito -->
    <div transition:persist="return-button" class="global-return">
      <!-- ReturnButton.astro será inserido aqui (M4-01) -->
    </div>

    <!-- GlobalBackgroundVideo — Camada de fundo z-index:-1 -->
    <div transition:persist="global-video-player" class="global-video">
      <!-- GlobalBackgroundVideo.astro será inserido aqui (M4-05) -->
    </div>

    <!-- ========================================
         CONTEÚDO DINÂMICO (slot)
         Destruído e recriado a cada troca de rota.
         ======================================== -->
    <main class="page-content">
      <slot />
    </main>

  </body>
</html>

<style lang="scss">
  // Viewport Lock — Regra de Ouro
  body {
    width: $viewport-width;
    height: $viewport-height;
    overflow: hidden;
    position: relative;

    &.bg-light {
      background-color: $color-bg-light;
      color: $color-text-dark;
    }

    &.bg-dark {
      background-color: $color-bg-dark;
      color: $color-text-light;
    }
  }

  .page-content {
    width: 100%;
    height: 100%;
    position: relative;
  }

  // Componentes flutuantes — posição fixa
  .global-nav,
  .global-return {
    position: fixed;
    top: $gutter;
    z-index: $nav-z-index;
  }

  .global-nav {
    left: $gutter;
  }

  .global-return {
    right: $gutter;
  }

  .global-video {
    position: fixed;
    inset: 0;
    z-index: $video-z-index;
    pointer-events: none;
  }
</style>

<script>
  // GSAP Lifecycle Management
  // Limpar instâncias GSAP ao trocar de rota para evitar memory leaks (ADR 001)
  document.addEventListener('astro:before-swap', () => {
    // Cada página que usa GSAP deve registrar seus cleanups
    // via window.__gsapCleanups (array de funções)
    if (window.__gsapCleanups) {
      window.__gsapCleanups.forEach((cleanup) => cleanup());
      window.__gsapCleanups = [];
    }
  });

  document.addEventListener('astro:page-load', () => {
    // Inicializar array de cleanups para a nova página
    window.__gsapCleanups = window.__gsapCleanups || [];
  });
</script>
```

### Passo 2: Declarar Tipo Global para GSAP Cleanups

Criar `src/env.d.ts` (ou adicionar ao existente):

```typescript
/// <reference types="astro/client" />

declare global {
  interface Window {
    __gsapCleanups: (() => void)[];
  }
}

export {};
```

### Passo 3: Importar ClientRouter

No Astro v7, o `ClientRouter` é importado de `astro:transitions`:

```astro
---
import { ClientRouter } from 'astro:transitions';
---
```

> **Nota:** Em versões anteriores do Astro, esse componente se chamava `<ViewTransitions />`. A partir do Astro v4+, o nome canônico é `<ClientRouter />`.

---

## Decisões de Design

### Por que `100dvh` em vez de `100vh`?
Em dispositivos móveis, `100vh` inclui a barra de endereço do navegador, causando overflow. `100dvh` (Dynamic Viewport Height) se ajusta automaticamente quando a barra aparece/desaparece.

### Por que `overflow: hidden` no `body` E no `html`?
O `html` recebe o overflow hidden no `global.scss` (M2-02) e o `body` reafirma no Layout. Isso garante que nenhum scroll escape, mesmo com conteúdo dinâmico inesperado.

### Por que os containers dos componentes persistentes estão vazios?
Os componentes (`NavMenu`, `ReturnButton`, `GlobalBackgroundVideo`) serão criados nas Milestones 3.1 e 3.5. Por enquanto, os wrappers com `transition:persist` já ficam prontos para recebê-los, evitando refactoring posterior.

### GSAP Lifecycle: `astro:before-swap`
A View Transitions API do Astro permite hooks. Usamos `astro:before-swap` para destruir as instâncias GSAP **antes** da DOM swap, evitando referências a elementos que não existem mais.

---

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] O `<body>` ocupa exatamente 100% da viewport sem scrollbar (desktop e mobile)
- [ ] A troca de rotas (quando páginas existirem) acontece via View Transitions sem full page reload
- [ ] Os elementos `transition:persist` não são re-renderizados ao navegar entre páginas
- [ ] A prop `bgColor="dark"` aplica fundo escuro e texto claro corretamente
- [ ] O script de GSAP lifecycle registra `window.__gsapCleanups` sem erros no console

---

## Estado Final (auditoria de 02/08/2026)

**Entregue.** `src/layouts/Layout.astro` é a casca única de todas as rotas: shell de HTML, ponto de SEO e montagem dos componentes persistentes.

### O contrato `__gsapCleanups` (histórico)

Na entrega desta spec (e até o walkthrough M8), o Layout orquestrava a limpeza GSAP via registry global — o mecanismo mais importante do desenho original, e o menos óbvio ao ler o código, porque as duas metades viviam em arquivos diferentes:

1. O `Layout.astro` garantia que `window.__gsapCleanups` existisse a cada `astro:page-load` e, em `astro:before-swap`, executava todas as funções acumuladas e esvaziava o array (depois extraído para `src/lib/gsap-lifecycle.ts`).
2. **Qualquer componente ou página que criasse instância de GSAP e não fosse persistente empurrava sua própria função de limpeza para esse array.** Sem isso, a instância sobrevivia à navegação e se acumulava a cada visita.

O tipo de `window.__gsapCleanups` era declarado em `src/env.d.ts`.

*Atualização (refactor pós-revisão M8):* o registry foi **aposentado**. `Layout.astro` não registra mais lifecycle GSAP; `src/lib/gsap-lifecycle.ts` e a declaração `__gsapCleanups` em `env.d.ts` foram removidos. O padrão vigente é **listener colocalizado** em `Home.astro` e `ArchiveGallery.astro` (`astro:before-swap` + self-`removeEventListener` + `dispose*` de módulo). Ver [AGENTS.md](../../../AGENTS.md) e [ADR 002](../../architecture/002-component-architecture.md).

Notas de implementação:

- Os placeholders de componentes previstos nesta spec foram preenchidos na M4-01 e M4-05: `NavMenu`, `ReturnButton` e `GlobalBackgroundVideo` estão montados, cada um dentro de um wrapper com `transition:persist` e identificador próprio.
- **`data-bgColor` nunca foi implementado.** A spec M4-01 previa que o `body` expusesse a cor de fundo num dataset para o ícone do menu se adaptar em páginas escuras. O `Layout.astro` aplica apenas a classe `bg-light` / `bg-dark`; o dataset não existe e a regra CSS `.nav-trigger--light` no `NavMenu.astro` é código morto (ver M4-01).
- O atributo `data-path` com o pathname corrente **é** aplicado ao `body`, conforme previsto.
- Na auditoria de 02/08/2026 o `Layout.astro` passou a declarar o favicon (os arquivos existiam em `public/` sem nenhuma referência) e a pré-carregar `pfpixelscript.ttf`, que é usada na primeira letra de todo `DynamicTitle` e ficava fora do preload.
