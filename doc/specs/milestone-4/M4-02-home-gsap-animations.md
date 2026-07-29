# Tech Spec M3-02: Home — Animações GSAP Observer

## Objetivo
Implementar a tela de boas-vindas (`index.astro`) com layout travado e animações de elementos que reagem a eventos de scroll/wheel do mouse e gestos de touch, utilizando GSAP Observer. Sem scroll nativo — a interface reage à **intenção** de scroll.

## Pré-requisitos
- [ ] M2-05 completo (página index.astro scaffoldada)
- [ ] M3-01 completo (NavMenu e ReturnButton funcionais)

## Referências
- [description.md — Seção 5.1: Home](../../../Projects/gabi.archive/description.md)
- Assets de referência: `~/Projects/gabi.archive/assets/portfolio/Home/`

---

## Instruções de Implementação

### Passo 1: Mapear Assets Disponíveis da Home

Verificar o conteúdo de `~/Projects/gabi.archive/assets/portfolio/Home/` para identificar imagens e animações previstas no mockup.

### Passo 2: Implementar GSAP Observer

O plugin `Observer` do GSAP intercepta wheel, touch e pointer events sem exigir scroll real. É perfeito para o viewport travado:

```astro
<script>
  import { gsap } from 'gsap';
  import { Observer } from 'gsap/Observer';

  gsap.registerPlugin(Observer);

  function initHomeAnimations() {
    // Elementos da Home a animar
    const sections = document.querySelectorAll('.home-section');
    let currentIndex = 0;
    let isAnimating = false;

    function goToSection(index, direction) {
      if (isAnimating || index < 0 || index >= sections.length) return;
      isAnimating = true;

      const tl = gsap.timeline({
        onComplete: () => { isAnimating = false; },
      });

      // Animar saída da seção atual
      tl.to(sections[currentIndex], {
        opacity: 0,
        y: direction === 'down' ? -50 : 50,
        duration: 0.5,
        ease: 'power2.inOut',
      });

      // Animar entrada da nova seção
      tl.fromTo(
        sections[index],
        { opacity: 0, y: direction === 'down' ? 50 : -50 },
        { opacity: 1, y: 0, duration: 0.5, ease: 'power2.inOut' },
      );

      currentIndex = index;
    }

    // Observer: captura intenção de scroll
    Observer.create({
      target: window,
      type: 'wheel,touch,pointer',
      onUp: () => goToSection(currentIndex - 1, 'up'),
      onDown: () => goToSection(currentIndex + 1, 'down'),
      tolerance: 50,        // Ignora movimentos < 50px
      preventDefault: true, // Bloqueia scroll nativo
    });

    // Cleanup para evitar memory leak no View Transitions
    window.__gsapCleanups.push(() => {
      Observer.getAll().forEach((o) => o.kill());
      gsap.killTweensOf(sections);
    });
  }

  // Inicializar na carga da página
  document.addEventListener('astro:page-load', () => {
    if (window.location.pathname === '/') {
      initHomeAnimations();
    }
  });
</script>
```

### Passo 3: Layout HTML da Home

A estrutura exata dos elementos depende dos assets do mockup. Template base:

```astro
<Layout title="Home">
  <div class="home-container">
    <section class="home-section home-section--active">
      <!-- Seção 1: Splash / Nome da Gabi -->
    </section>

    <section class="home-section">
      <!-- Seção 2: Elementos visuais / Imagens -->
    </section>

    <section class="home-section">
      <!-- Seção 3: CTA / Navegação -->
    </section>
  </div>
</Layout>
```

### Passo 4: Estilos Base

```scss
.home-container {
  position: relative;
  width: 100%;
  height: 100%;
}

.home-section {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;

  &--active {
    opacity: 1;
  }
}
```

---

## Decisões de Design

### Por que Observer e não ScrollTrigger?
ScrollTrigger depende de scroll real no DOM. Como a Home tem viewport travado e `overflow: hidden`, não há scroll. Observer intercepta a **intenção** de scroll (wheel, touch, pointer) sem exigir mudança de scrollTop.

### GSAP Cleanup
O Observer é destruído via `window.__gsapCleanups` no hook `astro:before-swap` (definido em M2-03), evitando listeners órfãos ao navegar para outra página.

---

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] A Home não exibe scrollbar em nenhum eixo
- [ ] Rolar o mouse para baixo (wheel down) avança para a próxima seção com animação suave
- [ ] Rolar para cima (wheel up) volta para a seção anterior
- [ ] Gesto de swipe em touchscreen funciona (testar em DevTools Mobile)
- [ ] Movimentos rápidos consecutivos não quebram a animação (flag `isAnimating`)
- [ ] Navegar para outra página e voltar reinicializa as animações corretamente
- [ ] Não há memory leaks (verificar listeners no DevTools Performance)
