# Tech Spec M4-05: Diretórios com Vídeo (Branding + Trabalhos Selecionados)

## Objetivo
Implementar o `GlobalBackgroundVideo.astro` e `VideoHoverTrigger.astro`, integrando-os nas páginas `branding.astro` e `trabalhos.astro`. Esta é a tela de **maior complexidade de performance** do projeto, exigindo a lógica Anti-Race Condition aprovada no ADR 003.

## Pré-requisitos
- [ ] M2-03 completo (Layout com slot persistente para GlobalBackgroundVideo)
- [ ] M2-04 completo (DynamicTitle para títulos dos projetos)
- [ ] M4-01 completo (NavMenu funcional)

## Referências
- [ADR 003 — GSAP Video Hover e Race Conditions](../architecture/003-gsap-video-hover-race-conditions.md)
- [ADR 002 — Seção 4: Fluxo de Interação de Vídeo](../architecture/002-component-architecture.md)
- description.md — Seção 5.5: Branding & Trabalhos Selecionados (`~/Projects/gabi.archive/description.md`, só na máquina do dono)
- Assets: `~/Projects/gabi.archive/assets/portfolio/Branding/` e `~/Projects/gabi.archive/assets/portfolio/Trabalhos Selecionados/`

---

## Instruções de Implementação

### Parte A: GlobalBackgroundVideo.astro

Componente global **persistente** (transition:persist) que recebe sinais de play/stop via CustomEvent e gerencia um único `<video>` de background.

#### Passo 1: Criar `src/components/GlobalBackgroundVideo/GlobalBackgroundVideo.astro`

```astro
---
/**
 * GlobalBackgroundVideo.astro
 *
 * Player global de vídeo fullscreen no background (z-index: -1).
 * Recebe sinais via CustomEvent: 'video-play' e 'video-stop'.
 * Implementa Anti-Race Condition (ADR 003):
 *   - Promise guard no play/pause
 *   - GSAP overwrite:true nos tweens de opacity
 *   - Debounce/hover intent via setTimeout externo
 * 
 * PERSISTENTE: transition:persist="global-video-player" no Layout.
 */
---

<video
  class="global-bg-video"
  id="global-bg-video"
  muted
  playsinline
  preload="auto"
  aria-hidden="true"
></video>

<style lang="scss">
  .global-bg-video {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
    z-index: $video-z-index;
    pointer-events: none;
  }
</style>

<script>
  import { gsap } from 'gsap';

  function initGlobalBackgroundVideo() {
    const video = document.getElementById('global-bg-video') as HTMLVideoElement;
    if (!video) return;

    let playPromise: Promise<void> | undefined;
    let currentSrc = '';

    // --- PLAY ---
    function handlePlay(e: CustomEvent<{ src: string }>) {
      const { src } = e.detail;

      // Se já está tocando o mesmo vídeo, ignorar
      if (src === currentSrc && !video.paused) return;

      // Matar tweens conflitantes (ADR 003, decisão 2)
      gsap.killTweensOf(video);

      // Atualizar source se diferente
      if (src !== currentSrc) {
        video.src = src;
        currentSrc = src;
      }

      // Play com Promise guard (ADR 003, decisão 3)
      playPromise = video.play();
      playPromise.catch(() => {
        // Autoplay bloqueado ou interrupção — ignorar silenciosamente
      });

      // Revelar com GSAP
      gsap.to(video, {
        opacity: 1,
        duration: 0.3,
        ease: 'power2.out',
        overwrite: true,
      });
    }

    // --- STOP ---
    function handleStop() {
      // Matar tweens conflitantes
      gsap.killTweensOf(video);

      // Esconder com GSAP
      gsap.to(video, {
        opacity: 0,
        duration: 0.3,
        ease: 'power2.in',
        overwrite: true,
        onComplete: () => {
          // Promise guard: nunca .pause() antes do .play() resolver
          if (playPromise !== undefined) {
            playPromise
              .then(() => {
                video.pause();
                video.currentTime = 0;
              })
              .catch(() => {});
          }
        },
      });

      currentSrc = '';
    }

    // Registrar listeners de CustomEvent
    window.addEventListener('video-play', handlePlay as EventListener);
    window.addEventListener('video-stop', handleStop as EventListener);
  }

  // Inicializar uma vez (componente persistente)
  initGlobalBackgroundVideo();
</script>
```

---

### Parte B: VideoHoverTrigger.astro

Componente local usado dentro de `ProjectCard` que dispara CustomEvents com debounce.

#### Passo 2: Criar `src/components/VideoHoverTrigger/VideoHoverTrigger.astro`

```astro
---
/**
 * VideoHoverTrigger.astro
 *
 * Área de hover que envia sinais de play/stop ao GlobalBackgroundVideo.
 * Implementa Hover Intent (ADR 003, decisão 4):
 *   - mouseenter: dispara imediatamente + cancela timer de leave
 *   - mouseleave: debounce de 80ms antes de disparar stop
 */
interface Props {
  /** Caminho do vídeo a ser exibido no hover */
  videoSrc: string;
  /** Slug do projeto para navegação ao clicar */
  slug: string;
}

const { videoSrc, slug } = Astro.props;
---

<a
  href={`/showcase/${slug}`}
  class="video-hover-trigger"
  data-video-src={videoSrc}
>
  <slot />
</a>

<script>
  function initVideoHoverTriggers() {
    const triggers = document.querySelectorAll('.video-hover-trigger');
    const HOVER_DEBOUNCE_MS = 80; // ADR 003, decisão 4

    triggers.forEach((trigger) => {
      let leaveTimer: ReturnType<typeof setTimeout>;

      trigger.addEventListener('mouseenter', () => {
        // Cancelar timer de leave pendente
        clearTimeout(leaveTimer);

        const src = (trigger as HTMLElement).dataset.videoSrc;
        if (src) {
          window.dispatchEvent(
            new CustomEvent('video-play', { detail: { src } })
          );
        }
      });

      trigger.addEventListener('mouseleave', () => {
        // Debounce: espera antes de parar (Hover Intent)
        leaveTimer = setTimeout(() => {
          window.dispatchEvent(new CustomEvent('video-stop'));
        }, HOVER_DEBOUNCE_MS);
      });
    });
  }

  // Re-inicializar a cada page-load (não é persistente)
  document.addEventListener('astro:page-load', () => {
    const path = window.location.pathname;
    if (path === '/branding' || path === '/trabalhos') {
      initVideoHoverTriggers();
    }
  });
</script>
```

---

### Parte C: ProjectCard.astro

#### Passo 3: Criar `src/components/ProjectCard/ProjectCard.astro`

```astro
---
import DynamicTitle from './DynamicTitle.astro';
import VideoHoverTrigger from './VideoHoverTrigger.astro';

interface Props {
  title: string;
  slug: string;
  videoSrc: string;
}

const { title, slug, videoSrc } = Astro.props;
---

<VideoHoverTrigger videoSrc={videoSrc} slug={slug}>
  <DynamicTitle text={title} tag="h2" size="hero" />
</VideoHoverTrigger>
```

---

### Parte D: Páginas Branding e Trabalhos

#### Passo 4: Implementar `branding.astro`

```astro
---
import Layout from '@layouts/Layout.astro';
import ProjectCard from '@components/ProjectCard.astro';

const brandingProjects = [
  { title: 'Letícia Piercer', slug: 'leticia-piercer', videoSrc: '/videos/leticia.mp4' },
  { title: "Lang'Art", slug: 'langart', videoSrc: '/videos/langart.mp4' },
  { title: 'Catarine Camargo', slug: 'catarine-camargo', videoSrc: '/videos/catarine.mp4' },
];
---

<Layout title="Branding">
  <section class="directory directory--left">
    {brandingProjects.map((p) => (
      <ProjectCard title={p.title} slug={p.slug} videoSrc={p.videoSrc} />
    ))}
  </section>
</Layout>
```

#### Passo 5: Implementar `trabalhos.astro`

Mesma estrutura, mas com alinhamento oposto (`--right`):

```astro
<Layout title="Trabalhos Selecionados">
  <section class="directory directory--right">
    {selectedProjects.map((p) => (
      <ProjectCard title={p.title} slug={p.slug} videoSrc={p.videoSrc} />
    ))}
  </section>
</Layout>
```

#### Estilos do Diretório

```scss
.directory {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2rem;
  padding: $gutter;
  width: 100%;
  height: 100%;

  &--left {
    align-items: flex-start;
  }

  &--right {
    align-items: flex-end;
    text-align: right;
  }
}
```

---

### Parte E: Integrar GlobalBackgroundVideo no Layout

Atualizar o slot persistente no Layout.astro:

```astro
---
import GlobalBackgroundVideo from '@components/GlobalBackgroundVideo.astro';
---

<div transition:persist="global-video-player" class="global-video">
  <GlobalBackgroundVideo />
</div>
```

---

## Decisões de Design

### Um único `<video>` vs. múltiplos
O ADR 003 proíbe instanciar vídeos independentes dentro dos ProjectCards. O `GlobalBackgroundVideo` reutiliza um único elemento `<video>`, trocando apenas o `.src`. Isso evita vazamento de memória e sobrecarga de decodificação da GPU.

### Pre-fetching
Os vídeos em `/videos/*.mp4` devem ser leves (< 5MB cada). Para pre-loading agressivo, usar `<link rel="preload">` no head da página de diretório:

```astro
<head>
  {projects.map((p) => (
    <link rel="preload" as="video" href={p.videoSrc} />
  ))}
</head>
```

---

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] Hover sobre o nome de um projeto exibe o vídeo em fullscreen no background
- [ ] Tirar o mouse faz o vídeo desaparecer com fade (0.3s)
- [ ] Movimentos rápidos entre projetos NÃO causam erro "play() was interrupted" no console
- [ ] O mesmo vídeo não reinicia se o mouse sair e voltar rapidamente (debounce 80ms)
- [ ] `overwrite: true` no GSAP garante que a opacidade nunca fique presa em estados intermediários
- [ ] Clicar no título navega para `/showcase/[slug]`
- [ ] Branding alinha títulos à esquerda, Trabalhos alinha à direita
- [ ] O GlobalBackgroundVideo persiste entre rotas (não re-renderiza)

---

## Estado Final (auditoria de 02/08/2026)

**Entregue, com troca do meio de reprodução.** O mecanismo de hover funciona: `VideoHoverTrigger` despacha `video-play` / `video-stop` no `window`, e o `GlobalBackgroundVideo` — instância única e persistente — reage com fade via GSAP.

Notas de implementação:

- **Não é `<video>` nem MP4.** O `GlobalBackgroundVideo.astro` renderiza uma tag `<img>` alimentada por GIFs em `/videos/hover/`. A decisão está registrada no [ADR 007](../../architecture/007-background-media-format.md). Consequência para esta spec: o critério de aceite sobre o erro `"play() was interrupted"` é **inalcançável por construção** — sem `<video>`, não existe a chamada `play()` que produziria esse erro.
- **O preload usa `as="image"`**, coerente com GIF, e não `as="video"` como previa a M5-02.
- **Catarine reutiliza o vídeo da Letícia.** `branding.astro` aponta o Case da Catarine para `/videos/hover/leticia.gif`. É placeholder, não intenção de design.
- **Os links de Case levam a 404**, exceto `leticia-piercer`. Ver [ADR 005](../../architecture/005-content-collections-content-layer.md) e Milestone 7.
- **Correção aplicada na auditoria:** o timer de debounce era declarado dentro do `forEach`, ou seja, um por trigger. Ao mover o cursor diretamente de um Case para o vizinho, o `mouseleave` do primeiro agendava um `video-stop` que chegava **depois** do `video-play` do segundo, apagando o vídeo recém-pedido — exatamente a race condition que o ADR 003 pretendia eliminar. O timer passou a ser compartilhado por todos os triggers da página.
- **A prévia é exclusiva do mouse.** Não há handler de `focus` ou `focusin`, então navegar por teclado entre os Cases nunca exibe o vídeo. Alterar isso muda o comportamento percebido e está na Milestone 7.
