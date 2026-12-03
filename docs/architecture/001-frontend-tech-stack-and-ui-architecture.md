# ADR 001: Frontend Architecture and Tech Stack

> **Superseded em parte pelo [ADR 019](./019-showcase-rolagem-continua.md) (03/12/2026):** o Showcase deixou de usar o GSAP e o `Observer`: o case é um contêiner de rolagem nativa, sem script. A linha "GSAP + Observer" da tabela de implementação passa a valer só para o Acervo; o resto deste ADR continua.

## Contexto
O projeto **gabi.archive** é um portfólio digital altamente imersivo, com requisitos estritos de layout (ex: viewport travado em `100vh`/`100vw` na maioria das telas), animações customizadas complexas vinculadas a eventos de mouse/scroll, e transições pesadas de mídia (ex: pre-fetch de vídeos em hover). O site possui componentes globais flutuantes (como o Menu de Navegação e Botão Voltar) que precisam manter o estado e reagir ao contexto da página em exibição. Havia a necessidade de definir uma stack tecnológica que aliasse altíssima performance, flexibilidade para o motor de animações e manutenção a longo prazo.

## Opções Consideradas

| Eixo | Opções avaliadas | Escolha | Por que as outras foram descartadas |
| :--- | :--- | :--- | :--- |
| Framework | Astro (SSG + Islands), Next.js (React SSR/SSG), site estático artesanal (HTML/JS puro) | **Astro** | Next.js traria um runtime React inteiro para um site sem estado de aplicação, sem formulários e sem autenticação — custo de payload sem contrapartida. Um site artesanal não daria roteamento, colocation de componentes nem View Transitions sem reimplementar tudo à mão. |
| Estilização | Sass/SCSS, TailwindCSS, CSS Modules, CSS-in-JS | **Sass/SCSS** | Tailwind foi rejeitado explicitamente: o GSAP escreve continuamente no atributo `style` inline, e somar isso a dezenas de classes utilitárias tornaria o markup ilegível; além disso, `calc()` dinâmico exigiria sintaxe de colchetes arbitrária. CSS-in-JS pressupõe runtime de componente, que a arquitetura de ilhas não tem. |
| Animação | GSAP, Web Animations API, `framer-motion`, CSS puro | **GSAP** | As páginas não têm scroll nativo: é preciso capturar a *intenção* de scroll (wheel, touch, pointer) e traduzi-la em navegação entre seções. O plugin Observer resolve isso diretamente; WAAPI e CSS puro não capturam intenção, e `framer-motion` exigiria React. |
| Estado | Hierarquia URL → CustomEvent → Nano Stores, store global único, sem estado | **Hierarquia** | Um store global único para tudo seria complexidade prematura num site onde a maior parte do estado é derivável da rota. |

## Decisões

1. **Framework Principal: Astro**
   Astro foi escolhido por ser o melhor framework voltado a sites focados em conteúdo (SSG), entregando HTML estático puro e injetando JavaScript apenas onde necessário (Islands Architecture). Aliado à View Transitions API nativa do Astro, conseguimos uma experiência de navegação contínua (SPA-like) com componentes flutuantes persistentes sem o overhead de um framework Single Page Application pesado.

2. **Estilização: Sass/SCSS**
   Foi decidido adotar Sass/SCSS em vez de frameworks utilitários.
   *Rejeição do TailwindCSS:* Tailwind foi explicitamente rejeitado. Animar elementos complexos num viewport travado com GSAP injeta muitas propriedades no atributo `style` inline dinamicamente. Se o mesmo elemento também possuir dezenas de classes utilitárias, o HTML se torna massivamente poluído. Além disso, cálculos dinâmicos de layout (ex: `calc(100vw - X)`) exigem sintaxe de colchetes arbitrária pesada no Tailwind. Sass garante um markup HTML limpo, organizando as regras em um arquivo isolado.

3. **Animações: GSAP (GreenSock)**
   Adoção do motor GSAP, em conjunto com seus plugins como ScrollTrigger e Observer, para gerenciar de forma robusta e performática a captura de intenções de scroll em páginas sem rolagem nativa, e cuidar das complexas animações de entrada e revelação de vídeos (prefetch em hover).

4. **Gerenciamento de Estado — Hierarquia de Preferência**
   Definimos uma hierarquia clara para evitar complexidade desnecessária no gerenciamento de estado:
   1. **URL Nativa do Astro (`Astro.url`):** Preferência máxima. Estado derivado da rota (ex: saber qual página está ativa para estilizar o NavMenu) deve ser lido diretamente da URL nativa, sem stores.
   2. **Eventos DOM Customizados (`CustomEvent`):** Para comunicação entre componentes na mesma página (ex: `VideoHoverTrigger` notificando `GlobalBackgroundVideo` sobre mouseenter/mouseleave).
   3. **Nano Stores (último recurso):** Reservado exclusivamente para estado global que precisa persistir entre rotas e ser reativo cross-component (ex: `activeVideoSrc` do player de background, estado de loading de mídia). Adotado por ser framework-agnostic, com ~1KB de tamanho e compatibilidade nativa com Astro.

5. **Rejeição de Tema Global (Dark/Light Mode)**
   Ficou formalmente documentado e decidido que o site **não possui alternância de temas global** (toggle de tema). A variação entre interfaces claras (fundo off-white) e escuras (fundo preto) é estritamente atrelada ao *estilo da página específica* e ao seu contexto, nunca sendo uma configuração de preferência geral do usuário. 

## Consequências
- A experiência de desenvolvimento envolverá escrever código de estilo segregado (Sass) que conversa diretamente com classes alvo do GSAP.
- A navegação ocorrerá interceptada pela View Transitions API, o que significa que o ciclo de vida e a limpeza (cleanup) das instâncias do GSAP deverão ser destruídas e recriadas cuidadosamente nos hooks de transição de rota do Astro (`astro:before-swap` / `astro:page-load`), a fim de evitar memory leaks. *Implementação vigente:* cleanup colocalizado nos componentes de miolo (não um registry global no Layout) — ver [ADR 002](./002-component-architecture.md).
- O HTML e o payload JavaScript entregue ao usuário final serão mínimos e ultra-otimizados.

## Estado da Implementação

*Registrado na auditoria intermediária de 02/08/2026. Reflete o código na branch `interactive-coding`.*

| Decisão | Estado | Evidência no código |
| :--- | :--- | :--- |
| Astro como framework | **Implementada** | `astro.config.mjs`, 7 rotas em `src/pages/`, build estático. |
| Sass/SCSS sem Tailwind | **Implementada** | `src/styles/`, `<style lang="scss">` em todos os componentes. |
| GSAP + Observer | **Implementada** | `src/components/pages-content/Archive/Archive.astro` (scroll horizontal). O Showcase usava até o ADR 019; desde ele, rola de forma nativa, sem GSAP. |
| Estado nível 1 — URL | **Implementada** | `Astro.url.pathname` no `Layout.astro`; `ReturnButton` e `VideoHoverTrigger` decidem comportamento pela rota. |
| Estado nível 2 — CustomEvent | **Implementada** | Eventos `video-play` / `video-stop` entre `VideoHoverTrigger` e `GlobalBackgroundVideo`. |
| Estado nível 3 — Nano Stores | **Removido (11/08/2026)** | Pacotes e alias `@stores/*` desinstalados/removidos (item 7.6). Ver [ADR 006](./006-nano-stores-status.md). |
| Ausência de tema global | **Implementada** | Cor de fundo é decidida por página via prop `bgColor` do `Layout.astro` (apenas `contato.astro` usa `dark`). Não existe toggle nem persistência de preferência. |

A hierarquia de estado se provou correta na prática: os dois primeiros níveis atenderam a todos os casos reais, e o terceiro nunca foi necessário.
