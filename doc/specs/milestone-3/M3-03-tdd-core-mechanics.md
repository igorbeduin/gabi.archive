# Tech Spec M3-03: TDD Core Mechanics (Anti-Race & Lifecycles)

## Objetivo
Mapear e planejar os testes críticos de arquitetura (ADRs) que devem ser protegidos contra regressões no desenvolvimento futuro, utilizando a infraestrutura criada no M3-01 e M3-02.

## Pré-requisitos
- [ ] M3-01 e M3-02 concluídos.
- [ ] ADRs compreendidas pelo desenvolvedor.

---

## Instruções de Implementação (Planejamento de Testes)

O `project-developer` DEVE utilizar esta spec como checklist de testes TDD durante o Milestone 4.

### 1. View Transitions & Memory Leaks (Ref: ADR 001)
Ao implementar animações GSAP (como o drawer do NavMenu ou o background video):
- **Teste Unitário (Vitest)**: Simular a navegação (trigger do evento `astro:before-swap`) e verificar se os hooks de limpeza do GSAP (`window.__gsapCleanups`) são chamados e esvaziados, prevenindo memory leaks.

### 2. Video Hover Anti-Race Condition (Ref: ADR 003)
A funcionalidade de hover sobre textos de projetos na tela Branding/Trabalhos possui lógica de debounce.
- **Teste Unitário (Vitest)**: Simular múltiplos eventos sequenciais de `mouseenter` e `mouseleave` num intervalo menor que 80ms e verificar (usando timer mocks) que o `CustomEvent` de `video-stop` é adequadamente cancelado e não interrompe a promise do vídeo de background.

### 3. Navegação por Intenção (Observer na Home)
- **Teste E2E (Playwright)**: Acessar a Home, despachar eventos de `wheel` e verificar se as classes CSS das seções (`.home-section--active`) mudam na ordem correta, já que não há scroll nativo.

## Critérios de Aceite
- [ ] Todos os testes acima foram devidamente criados, estão falhando (Red), foram codificados (Green) e refatorados (Refactor) de acordo com o paradigma TDD.
- [ ] Nenhuma pull request ou milestone é aceita sem a cobertura desses mecanismos de defesa da arquitetura.

---

## Estado Final (04/08/2026)

**Planejamento + testes entregues** (fechamento do item 7.17).

| Teste previsto | Arquivo | Situação |
| :--- | :--- | :--- |
| Cleanup de GSAP nas transições de rota (registry `__gsapCleanups`) | `tests/unit/gsap-lifecycle.test.ts` | Entregue em 04/08/2026; **removido** quando o registry foi aposentado |
| Debounce / race condition do hover de vídeo | `tests/unit/video-hover-race.test.ts` | Passa |
| Navegação por intenção na home (wheel) | `tests/e2e/home-navigation.spec.ts` | Passa (inclui re-init após client nav) |

*Atualização:* o teardown GSAP deixou de ser um módulo unit-testável (`gsap-lifecycle`) e passou a ser colocalizado em `Home.astro` / `ArchiveGallery.astro`. A regressão de cleanup/re-init é coberta por E2E (`home-navigation.spec.ts`, `m6-04-display-structures.spec.ts`). Lógica unit-testável restante em `src/lib/`: `video-hover.ts`.

Detalhamento vivo: [M3-03 TDD Playbook](./M3-03-tdd-playbook.md). O planejamento da seção 1 acima descreve o contrato histórico do registry — não reescreve a história.
