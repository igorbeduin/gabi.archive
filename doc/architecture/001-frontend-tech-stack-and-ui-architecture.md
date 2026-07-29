# ADR 001: Frontend Architecture and Tech Stack

## Contexto
O projeto **gabi.archive** é um portfólio digital altamente imersivo, com requisitos estritos de layout (ex: viewport travado em `100vh`/`100vw` na maioria das telas), animações customizadas complexas vinculadas a eventos de mouse/scroll, e transições pesadas de mídia (ex: pre-fetch de vídeos em hover). O site possui componentes globais flutuantes (como o Menu de Navegação e Botão Voltar) que precisam manter o estado e reagir ao contexto da página em exibição. Havia a necessidade de definir uma stack tecnológica que aliasse altíssima performance, flexibilidade para o motor de animações e manutenção a longo prazo.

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
- A navegação ocorrerá interceptada pela View Transitions API, o que significa que o ciclo de vida e a limpeza (cleanup) das estâncias do GSAP deverão ser destruídas e recriadas cuidadosamente nos hooks customizados de transição de rota do Astro, a fim de evitar memory leaks.
- O HTML e o payload JavaScript entregue ao usuário final serão mínimos e ultra-otimizados.
