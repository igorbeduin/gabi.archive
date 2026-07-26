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

4. **Gerenciamento de Estado Global: Reatividade Nativa (Astro URL)**
   Adoção do roteamento e propriedades atreladas à URL atual (`Astro.url.pathname`) como única fonte de verdade. Foi decidido remover a biblioteca externa Nano Stores em favor de configurações determinísticas baseadas em rotas (via `navConfig.ts`), garantindo zero dependências para gerir tema ou esconder componentes entre navegações com View Transitions.

5. **Rejeição de Tema Global (Dark/Light Mode)**
   Ficou formalmente documentado e decidido que o site **não possui alternância de temas global** (toggle de tema). A variação entre interfaces claras (fundo off-white) e escuras (fundo preto) é estritamente atrelada ao *estilo da página específica* e ao seu contexto, nunca sendo uma configuração de preferência geral do usuário. 

## Consequências
- A experiência de desenvolvimento envolverá escrever código de estilo segregado (Sass) que conversa diretamente com classes alvo do GSAP.
- A navegação ocorrerá interceptada pela View Transitions API, o que significa que o ciclo de vida e a limpeza (cleanup) das estâncias do GSAP deverão ser destruídas e recriadas cuidadosamente nos hooks customizados de transição de rota do Astro, a fim de evitar memory leaks.
- O HTML e o payload JavaScript entregue ao usuário final serão mínimos e ultra-otimizados.
