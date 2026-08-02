# TDD Playbook — Milestone 4

> Gerado a partir do planejamento da M3-03 (TDD Core Mechanics).
> Este documento é a referência viva para os testes que devem ser escritos **antes** do código
> de cada feature, seguindo o ciclo Red → Green → Refactor.

---

## Como usar este documento

Ao iniciar uma tarefa da Milestone 4, consulte a seção correspondente abaixo.
O fluxo TDD para cada cenário é:

1. **Red**: Escreva o teste conforme descrito aqui. Rode e confirme que ele **falha**.
2. **Green**: Implemente o mínimo de código para fazer o teste **passar**.
3. **Refactor**: Limpe o código sem quebrar os testes.

---

## Grupo 1: View Transitions & Memory Leaks (ADR 001)

**Referência:** [ADR 001](../architecture/001-frontend-tech-stack-and-ui-architecture.md)
**Ferramenta:** Vitest (teste unitário)
**Arquivo de teste:** `tests/unit/gsap-lifecycle.test.ts`
**Aplicável nas tarefas:** M4-01 (Global Components — NavMenu), M4-02 (Home Animations)

### Contexto do problema

No Astro com `ClientRouter`, a navegação entre páginas faz um "swap" do conteúdo do `<body>`
sem destruir o contexto JavaScript. Instâncias GSAP (tweens, timelines, ScrollTriggers)
que não forem explicitamente destruídas nos hooks de transição continuam referenciando
elementos que já não existem no DOM — causando **memory leaks**.

A solução arquitetural é registrar funções de cleanup em `window.__gsapCleanups`
e executá-las no evento `astro:before-swap`.

### Cenário de teste

```
Cenário: Limpeza de instâncias GSAP durante navegação
  Dado: Uma ou mais funções de cleanup registradas em window.__gsapCleanups
  Quando: O evento 'astro:before-swap' é disparado no document
  Então: Todas as funções de cleanup são executadas (chamadas uma vez cada)
  E: O array window.__gsapCleanups está vazio após a execução
```

### Esqueleto do teste (Vitest)

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';

describe('GSAP Lifecycle Cleanup (ADR 001)', () => {
  beforeEach(() => {
    // Reset do array global antes de cada teste
    (window as any).__gsapCleanups = [];
  });

  it('should execute all cleanup functions on astro:before-swap', () => {
    const cleanup1 = vi.fn();
    const cleanup2 = vi.fn();

    (window as any).__gsapCleanups.push(cleanup1, cleanup2);

    // Simula o evento que o Astro dispara antes de trocar a página
    document.dispatchEvent(new Event('astro:before-swap'));

    expect(cleanup1).toHaveBeenCalledOnce();
    expect(cleanup2).toHaveBeenCalledOnce();
    expect((window as any).__gsapCleanups).toHaveLength(0);
  });

  it('should not throw if __gsapCleanups is empty', () => {
    expect(() => {
      document.dispatchEvent(new Event('astro:before-swap'));
    }).not.toThrow();
  });
});
```

### Notas de implementação

- O listener de `astro:before-swap` deve ser registrado **uma vez** no `Layout.astro`
  (dentro de um `<script>` que sobrevive às transições).
- Cada componente que cria instâncias GSAP deve `push` sua função de cleanup no array.
- O listener itera o array, executa cada função, e esvazia o array.

---

## Grupo 2: Video Hover Anti-Race Condition (ADR 003)

**Referência:** [ADR 003](../architecture/003-gsap-video-hover-race-conditions.md)
**Ferramenta:** Vitest com `vi.useFakeTimers()`
**Arquivo de teste:** `tests/unit/video-hover-race.test.ts`
**Aplicável na tarefa:** M4-05 (Video Hover Directories)

### Contexto do problema

Nas páginas `branding.astro` e `trabalhos.astro`, o usuário passa o mouse sobre nomes
de projetos e um vídeo de background aparece. Movimentos rápidos de mouse geram
chamadas simultâneas de `play()` e `pause()` que colidem porque `play()` retorna
uma Promise assíncrona. Chamar `pause()` antes da Promise resolver gera a exceção:
*"The play() request was interrupted by a call to pause()"*.

A solução é um debounce de ~80ms no `mouseleave` + Promise handling + GSAP `overwrite: true`.

### Cenário de teste

```
Cenário: Movimentos rápidos de mouse sobre múltiplos triggers
  Dado: Timer mocks do Vitest ativados (vi.useFakeTimers)
  Quando: mouseenter é disparado em um trigger
  E: mouseleave é disparado no mesmo trigger em menos de 80ms
  E: mouseenter é disparado em outro trigger
  Então: O CustomEvent 'video-stop' do primeiro mouseleave é cancelado (timeout limpo)
  E: A Promise do play() do primeiro vídeo não é interrompida por um pause() prematuro
  E: Apenas o segundo vídeo é reproduzido
```

### Esqueleto do teste (Vitest + fake timers)

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

describe('Video Hover Anti-Race Condition (ADR 003)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should cancel video-stop if a new mouseenter arrives within debounce window', () => {
    const stopHandler = vi.fn();
    document.addEventListener('video-stop', stopHandler);

    // Simula: mouseenter no trigger A
    document.dispatchEvent(new CustomEvent('video-play', { detail: { src: 'a.mp4' } }));

    // Simula: mouseleave do trigger A (inicia debounce de 80ms)
    document.dispatchEvent(new CustomEvent('video-intent-leave', { detail: { src: 'a.mp4' } }));

    // Avança 40ms (ainda dentro do debounce)
    vi.advanceTimersByTime(40);

    // Simula: mouseenter no trigger B (deve cancelar o stop pendente)
    document.dispatchEvent(new CustomEvent('video-play', { detail: { src: 'b.mp4' } }));

    // Avança além do debounce
    vi.advanceTimersByTime(100);

    // O stop NUNCA deve ter sido chamado
    expect(stopHandler).not.toHaveBeenCalled();

    document.removeEventListener('video-stop', stopHandler);
  });

  it('should emit video-stop after debounce completes without interruption', () => {
    const stopHandler = vi.fn();
    document.addEventListener('video-stop', stopHandler);

    document.dispatchEvent(new CustomEvent('video-intent-leave', { detail: { src: 'a.mp4' } }));

    // Avança além do debounce sem interrupção
    vi.advanceTimersByTime(100);

    expect(stopHandler).toHaveBeenCalledOnce();

    document.removeEventListener('video-stop', stopHandler);
  });
});
```

### Notas de implementação

- Os nomes dos `CustomEvent` (`video-play`, `video-intent-leave`, `video-stop`) são
  sugestões baseadas na ADR 003. O nome final deve ser definido durante a implementação
  da M4-05, e este documento deve ser atualizado para refletir.
- O componente `GlobalBackgroundVideo` deve manter um `timeoutId` interno e limpá-lo
  quando um novo `video-play` chegar antes do debounce expirar.
- O `play()` do HTML5 Video retorna uma Promise. O `pause()` só pode ser chamado
  dentro do `.then()` dessa Promise (conforme pattern da ADR 003).

---

## Grupo 3: Navegação por Intenção na Home (Observer)

**Ferramenta:** Playwright (teste E2E)
**Arquivo de teste:** `tests/e2e/home-navigation.spec.ts`
**Aplicável na tarefa:** M4-02 (Home GSAP Animations)

### Contexto do problema

A Home possui viewport travado (`overflow: hidden`) — não há scroll nativo.
A navegação entre seções é controlada pelo GSAP Observer que captura eventos de
`wheel`, `touch` e `swipe`, e decide a direção da transição.

Se o usuário roda a roda do mouse múltiplas vezes rapidamente, o Observer deve processar
isso como **intenções sequenciais**, não animações empilhadas.

### Cenário de teste

```
Cenário: Navegação entre seções da Home via wheel
  Dado: A Home está carregada na primeira seção (índice 0)
  E: A primeira seção possui a classe .home-section--active
  Quando: Um evento 'wheel' com deltaY > 0 (scroll para baixo) é despachado
  Então: A classe .home-section--active é removida da seção 0
  E: A classe .home-section--active é adicionada à seção 1
  E: A transição é sequencial (nunca pula seções: 0→1→2, não 0→2)
```

### Esqueleto do teste (Playwright)

```typescript
import { test, expect } from '@playwright/test';

test.describe('Home Navigation (Observer)', () => {
  test('should navigate to next section on wheel down', async ({ page }) => {
    await page.goto('/');

    // Verifica que a primeira seção está ativa
    const firstSection = page.locator('.home-section').first();
    await expect(firstSection).toHaveClass(/home-section--active/);

    // Despacha um wheel event (scroll down)
    await page.mouse.wheel(0, 100);

    // Aguarda a animação completar (GSAP timeline)
    await page.waitForTimeout(800); // Ajustar conforme duração da animação

    // Verifica que a segunda seção agora está ativa
    const secondSection = page.locator('.home-section').nth(1);
    await expect(secondSection).toHaveClass(/home-section--active/);

    // E a primeira não está mais
    await expect(firstSection).not.toHaveClass(/home-section--active/);
  });

  test('should not skip sections on rapid wheel events', async ({ page }) => {
    await page.goto('/');

    // Despacha 3 wheel events rápidos
    await page.mouse.wheel(0, 100);
    await page.mouse.wheel(0, 100);
    await page.mouse.wheel(0, 100);

    // Aguarda todas as animações
    await page.waitForTimeout(2500);

    // Verifica que estamos na seção correta (depende de quantas seções existem)
    // A lógica do Observer deve ter throttle/debounce para evitar skip
    const activeSections = page.locator('.home-section--active');
    await expect(activeSections).toHaveCount(1); // Apenas uma seção ativa por vez
  });
});
```

### Notas de implementação

- Os seletores CSS (`.home-section`, `.home-section--active`) são sugestões.
  Devem ser definidos na implementação da M4-02 e este documento atualizado.
- O `waitForTimeout` é um anti-pattern em Playwright (hardcoded waits).
  Na implementação real, substituir por `waitForSelector` ou assertions com auto-retry
  quando possível. Mantido aqui como placeholder porque a duração da animação GSAP
  ainda não foi definida.
- O teste de "não pular seções" depende da implementação do throttle no Observer.
  O comportamento exato (ignorar eventos durante animação vs. enfileirar) deve ser
  decidido na M4-02.

---

## Referência Rápida: Mapa Tarefa ↔ Teste

| Tarefa M4 | Grupo de Teste | Arquivo | Ferramenta |
|---|---|---|---|
| M4-01 Global Components | Grupo 1 (GSAP Cleanup) | `tests/unit/gsap-lifecycle.test.ts` | Vitest |
| M4-02 Home Animations | Grupo 1 (GSAP Cleanup) + Grupo 3 (Navigation) | `tests/unit/gsap-lifecycle.test.ts` + `tests/e2e/home-navigation.spec.ts` | Vitest + Playwright |
| M4-05 Video Hover | Grupo 2 (Race Condition) | `tests/unit/video-hover-race.test.ts` | Vitest + fake timers |

---

## Estado Final (auditoria de 02/08/2026)

**Nenhum dos testes deste playbook foi escrito.** Os três arquivos da tabela acima não existem no repositório. Ver o bloco de estado final em [M3-03 TDD Core Mechanics](./M3-03-tdd-core-mechanics.md).

Este documento continua válido como **plano de execução** e ficou fora do índice do `PROJECT_HUB.md` até a auditoria de 02/08/2026, quando passou a ser referenciado.

Dois ajustes a fazer quando os testes forem escritos, porque o playbook descreve um código que mudou desde então:

1. **O cenário do Grupo 2 pressupõe um `<video>` com Promise de `play()`.** O `GlobalBackgroundVideo` usa hoje uma tag `<img>` com GIF, que não tem essa API (ver [ADR 007](../../architecture/007-background-media-format.md)). O teste de race condition deve, portanto, verificar o *sequenciamento dos eventos* `video-play` / `video-stop` e o estado de opacidade, não a Promise de mídia.
2. **O playbook menciona um evento intermediário `video-intent-leave`.** Ele nunca foi implementado: o `VideoHoverTrigger` dispara `video-stop` diretamente após o timeout de 80ms. O teste deve escutar `video-stop`.

Além disso, o caso de regressão mais importante a cobrir hoje é o que a auditoria corrigiu: **mover o cursor de um trigger para outro dentro da janela de debounce não pode disparar `video-stop` depois do `video-play` do novo trigger.** Com `vi.useFakeTimers()`, o cenário é: `mouseenter` em A, `mouseleave` em A, `mouseenter` em B com menos de 80ms de intervalo, avançar o relógio e assertar que nenhum `video-stop` foi despachado.
