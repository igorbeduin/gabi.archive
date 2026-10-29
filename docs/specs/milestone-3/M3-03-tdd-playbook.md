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

A solução arquitetural **original** (e a que este grupo de testes protegia) era registrar funções de cleanup em `window.__gsapCleanups` e executá-las no evento `astro:before-swap` a partir do Layout / `gsap-lifecycle`.

> **Estado atual:** esse registry foi aposentado. Home e Acervo usam listener colocalizado em `astro:before-swap` (self-remove + `dispose*` de módulo). O unitário abaixo permanece como registro do contrato TDD da época; a cobertura vigente de re-init/cleanup é E2E.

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

### Notas de implementação (contrato histórico do Grupo 1)

- O listener de `astro:before-swap` era registrado **uma vez** no `Layout.astro` / `gsap-lifecycle`.
- Cada componente que criava instâncias GSAP fazia `push` da sua função de cleanup no array.
- O listener iterava o array, executava cada função e esvaziava o array.
- **Hoje:** não há array global; cada miolo registra e remove o próprio listener (ver AGENTS.md).

---

## Grupo 2: Video Hover Anti-Race Condition (ADR 003)

**Referência:** [ADR 003](../architecture/003-gsap-video-hover-race-conditions.md)
**Ferramenta:** Vitest com `vi.useFakeTimers()`
**Arquivo de teste:** `tests/unit/video-hover-race.test.ts`
**Aplicável na tarefa:** M4-05 (Video Hover Directories)

### Contexto do problema

Nas páginas `branding.astro` e `trabalhos.astro`, o usuário passa o mouse sobre nomes
de projetos e a mídia de fundo aparece. Movimentos rápidos entre triggers não podem
deixar um `video-stop` atrasado derrubar o `video-play` do trigger seguinte.

A solução vigente é um debounce de 80ms compartilhado em `src/lib/video-hover.ts`
(`showVideoHover` / `hideVideoHover`), usado pelo `VideoHoverTrigger`. O player
(`GlobalBackgroundMedia`) escuta `video-play` / `video-stop` e anima um `<img>`
(ADR 007) — não há Promise de `HTMLMediaElement.play()`.

### Cenário de teste

```
Cenário: Movimentos rápidos de mouse sobre múltiplos triggers
  Dado: Timer mocks do Vitest ativados (vi.useFakeTimers)
  Quando: showVideoHover('a.gif') é chamado
  E: hideVideoHover() inicia o debounce de 80ms
  E: showVideoHover('b.gif') chega antes dos 80ms
  Então: Nenhum CustomEvent 'video-stop' é despachado
  E: O segundo video-play (b.gif) permanece
```

### Implementação de referência

A lógica testável vive em `src/lib/video-hover.ts`. O teste unitário chama
`showVideoHover` / `hideVideoHover` diretamente (não há evento
`video-intent-leave` — o leave só agenda o `video-stop` após o timeout).

### Notas de implementação

- Eventos reais: `video-play` (com `{ detail: { src } }`) e `video-stop`.
- O timer de leave é **global** entre triggers da página (regressão da auditoria).
- Com mídia em `<img>`, o teste cobre sequenciamento de eventos, não Promise de vídeo.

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
// No site, importe de `./fixtures/test` (responde a mídia do R2 localmente, #191), não de `@playwright/test`.
import { expect, test } from './fixtures/test';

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
| M4-01 Global Components | Grupo 1 (GSAP Cleanup) — histórico | ~~`tests/unit/gsap-lifecycle.test.ts`~~ (removido) | Vitest (na época) |
| M4-02 Home Animations | Grupo 3 (Navigation) + cleanup via E2E | `tests/e2e/home-navigation.spec.ts` | Playwright |
| M4-05 Video Hover | Grupo 2 (Race Condition) | `tests/unit/video-hover-race.test.ts` | Vitest + fake timers |

---

## Estado Final (04/08/2026)

**Os três testes do playbook foram entregues** (item 7.17 do hub). Evolução posterior do contrato GSAP:

| Arquivo | Ferramenta | Situação |
| :--- | :--- | :--- |
| `tests/unit/gsap-lifecycle.test.ts` | Vitest | Existiu cobrindo `registerGsapLifecycle` / `runGsapCleanups`; **removido** com o registry |
| `tests/unit/video-hover-race.test.ts` | Vitest + fake timers | Passa — debounce em `src/lib/video-hover.ts` |
| `tests/e2e/home-navigation.spec.ts` | Playwright | Passa — wheel → `.home-section--active`; re-init após nav |
| `tests/e2e/m6-04-display-structures.spec.ts` | Playwright | Passa — re-init do Observer do Acervo após nav |

O Grupo 2 deste documento foi alinhado ao código real (sem `video-intent-leave`, mídia via `<img>` / ADR 007). A lógica de debounce permanece em `src/lib/video-hover.ts`. O Grupo 1 (registry global) é histórico — o padrão vigente é cleanup colocalizado (ver [AGENTS.md](../../../AGENTS.md)).
