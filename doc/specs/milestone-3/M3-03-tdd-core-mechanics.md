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

## Estado Final (auditoria de 02/08/2026)

**Planejamento entregue; testes NÃO entregues.** Esta é a maior divergência entre documentação e código do projeto, e está registrada aqui de forma explícita para que ninguém a descubra por acidente.

O detalhamento desta spec virou o [M3-03 TDD Playbook](./M3-03-tdd-playbook.md), com cenários Red/Green completos. Nenhum dos três testes previstos foi escrito:

| Teste previsto | Arquivo esperado | Situação |
| :--- | :--- | :--- |
| Cleanup de GSAP nas transições de rota | `tests/unit/gsap-lifecycle.test.ts` | **Não existe** |
| Debounce / race condition do hover de vídeo | `tests/unit/video-hover-race.test.ts` | **Não existe** |
| Navegação por intenção na home (wheel) | `tests/e2e/home-navigation.spec.ts` | **Não existe** |

O que existe em `tests/` é: `unit/sanity.test.ts` (verificação de ambiente), `e2e/example.spec.ts` (título da home), `e2e/seo.spec.ts` e `e2e/showcase.spec.ts`.

**Consequência prática:** os dois mecanismos que este projeto considera críticos — a limpeza de instâncias GSAP entre rotas e a ausência de race condition no hover — não têm rede de proteção automatizada. A auditoria de 02/08/2026 corrigiu bugs reais nos dois (um Observer que nunca era destruído em `ArchiveGallery.astro` e um timer de debounce por trigger em `VideoHoverTrigger.astro`), e **nenhum teste falhou antes nem passou depois**, porque não havia teste algum cobrindo esses caminhos.

Escrever esses três testes está registrado como pendência na Milestone 7 do `PROJECT_HUB.md`. A auditoria não os escreveu por estarem fora do seu escopo (higiene e documentação) e por serem trabalho de desenvolvimento planejado, não correção de inconsistência.
