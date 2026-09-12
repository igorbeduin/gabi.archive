# Tech Spec M6-05: Revisão das Páginas Estáticas Core

## Objetivo

Revisar `index.astro`, `about.astro` e `contato.astro` contra o mockup.
Método em [M6-01](./M6-01-layout-e-seo.md).

## Referências

- Mockup: `Home/01-home-boas-vindas.jpg`, `Home/02-home-demonstracao-scroll.jpg`,
  `About Me/03-about-me-institucional.jpg`, `Contato/14-contato-dark-mode.jpg`
- Capturas: `_atual/01-home-boas-vindas.png`, `_atual/02-home-demonstracao-scroll.png`,
  `_atual/03-about-me-institucional.png`, `_atual/14a-contato-dark-mode.png`
- [M4-02: Animações GSAP da Home](../milestone-4/M4-02-home-gsap-animations.md)
- [M4-03: Rotas About e Contato](../milestone-4/M4-03-about-contact-routes.md)

---

## Home (`index.astro` + `Home.astro`)

A rota `/` é [`src/pages/index.astro`](../../../src/pages/index.astro) (fina: `Layout` + `<Home />`). O miolo visual (colagem + rodapé) vive em [`src/components/Home/Home.astro`](../../../src/components/Home/Home.astro). O Observer de seções ficou no Showcase.

### A colagem está montada, mas desalinhada

Os elementos certos estão em cena — foto principal, polaroid de flor, chaveiro
de estrelas, os dois blocos de texto, os rótulos do rodapé. O posicionamento é
que não fecha:

- **O chaveiro cobre o texto.** Na captura ele encosta em "ARTISTA MULTIMÍDIA" e
  esconde metade da palavra. No mockup ele fica abaixo e à esquerda, sem
  encostar.
- **As estrelinhas somem.** `clamp(20px, 3vw, 40px)` deixa cada estrela do
  tamanho de um ponto. No mockup são estrelas pretas grandes, uma acima de cada
  bloco de texto, e fazem parte da composição.
- **Os blocos de texto estão pequenos e centralizados demais.** No mockup
  "DESIGNER GRÁFICO" e "ARTISTA MULTIMÍDIA" são maiores e mais à esquerda.

### Faltam três elementos da prancha

- O **wordmark "Gabi" em pérolas**, grande, no topo à direita. O asset `g.png`
  em uso é outra coisa: renderiza como um pequeno disco cinza.
- O **adesivo de estrela preta** sobre o canto da polaroid de flor.
- O **ícone de cursor** à direita da legenda "Fique à vontade para explorar
  todas as sessões".

### Os rótulos do rodapé têm todos a mesma cor

Os cinco chips saem com o halo rosa padrão. O mockup pinta um por destino: rosa
em About me, azul em Archive, amarelo em Branding, verde em Trabalhos
Selecionados, ciano em Contato. Ver [M6-03](./M6-03-componentes-globais.md).

### Os rótulos do rodapé não são links

Item **7.11** do hub, agora com respaldo do mockup: são exatamente os cinco
destinos do menu, e na prancha ocupam o lugar da navegação. Hoje são
`DynamicTitle` sem envoltório `<a>` — parecem navegação, não são clicáveis e não
são alcançáveis por teclado.

### "Trabalhos Selecionados" invade os vizinhos

Mesma construção com deslocamento negativo descrita na
[M6-02](./M6-02-componentes-navegacao.md), com o mesmo resultado: colide com
"Branding" e "Contato".

### As seções 2 e 3 — removidas do produto

A prancha `02` mostrava a colagem esmaecida com texto à direita (anotação do
mockup). O código chegou a ter seções 2/3 + Observer na Home.

**Atualização 11/08/2026 (7.2):** essas seções **não existem mais** — a Home é
só colagem + rodapé; a mecânica de seções/Observer foi para o Showcase.
Item 7.2 fechado.

### Sem `<h1>`

Item 7.15. A Home não tinha cabeçalho de primeiro nível (corrigido com
`visually-hidden` na colagem).

---

## About Me (`about.astro`)

A página é um esboço. A distância entre a prancha e a captura é a maior de todo
o projeto.

### O fundo é rosa, não off-white

Ver [M6-01](./M6-01-layout-e-seo.md).

### O conteúdo é quase todo fictício

O mockup traz, e o código não tem:

- **O manifesto em quatro blocos**, com indentação escalonada — cada linha do
  segundo bloco recua mais que a anterior ("Aprecio muito" / "experimentar
  novas" / "formas de criar"). Hoje há duas frases corridas, uma delas inventada
  ("Atuo como designer e artista desde 2017").
- **A lista de clientes com 23 entradas** no formato `Nome, País`, de ABDI a Vai
  Bem Gelados. Hoje há quatro nomes soltos, sem país.
- **A coluna de Branding** com Langart, Leticila Piercer, Catarine Camargo e
  Estúdio Portra (grafia oficial 7.26 alinhada ao diretório desde 11/08/2026).
- **O bloco "Estudos/Trabalhos"** com quatro experiências datadas: FSB
  Comunicação (2021–agora), Freelancer Designer (2017–agora), Monumenta
  Comunicação (2019–2021) e Universidade Católica de Brasília (2015–2019). A
  `div.about__trajectory` existe no HTML e está vazia.
- **O rodapé** com "Brasília, Brasil" à esquerda e "Designer & Artista
  Multimídia" à direita.
- **A régua vertical** separando o manifesto das colunas.

### Há um `<h1>` que o mockup não tem

O código abre com "About me" em corpo grande. Na prancha não existe título de
página: o manifesto começa direto. Remover cria um problema de hierarquia de
headings (item 7.15) que precisa ser resolvido de outro jeito, provavelmente com
um `<h1>` visualmente oculto.

### Os títulos das colunas deveriam ser `DynamicTitle`

No mockup "Clientes", "Branding" e "Estudos/Trabalhos" têm a primeira letra
pixelada. O código usa `<h2>` simples com a fonte de display.

---

## Contato (`contato.astro`)

### O mockup e o código são telas diferentes

A prancha `14` é o **About Me inteiro**, em fundo preto com tipografia rosa e
clara: mesmo manifesto, mesma lista de clientes, mesmo bloco de trajetória,
mesmo rodapé. É o que o dossiê descreve — *"compartilha a exata mesma estrutura,
grid e ausência de scroll da tela About Me"*.

O código tem outra coisa: um `<h1>` "Contato" e dois links, `gabi@archive.com` e
`@gabi`, ambos inventados.

Ou seja, **a tela de Contato não tem dado de contato nenhum no desenho aprovado**,
e tem dados falsos na implementação. As duas pontas precisam se encontrar.

### Uma anomalia da prancha, provavelmente artefato

Na prancha `14`, os títulos "Clientes" e "Branding" não aparecem — só
"Estudos/Trabalhos" continua visível. A explicação mais provável é que ficaram
em preto sobre o fundo preto quando a camada de fundo foi trocada no Illustrator.
Não parece intenção de desenho, mas convém confirmar antes de implementar.

---

## Checklist de revisão

**Home**

- [x] Reposicionar o chaveiro para não cobrir "ARTISTA MULTIMÍDIA"
- [x] Aumentar as estrelinhas e ancorá-las acima de cada bloco de texto
- [x] Ampliar e deslocar "DESIGNER GRÁFICO" e "ARTISTA MULTIMÍDIA"
- [ ] Obter o wordmark "Gabi" em pérolas e substituir o `g.png` atual — bloqueado por asset (7.29). Congelado 12/09/2026. Tracking vive no GitHub; este item não foi migrado.
- [ ] Adicionar o adesivo de estrela sobre a polaroid de flor — bloqueado por asset (7.29). Congelado 12/09/2026. Tracking vive no GitHub; este item não foi migrado.
- [ ] Adicionar o ícone de cursor ao lado da legenda — bloqueado por asset (7.29). Congelado 12/09/2026. Tracking vive no GitHub; este item não foi migrado.
- [x] Pintar os cinco rótulos do rodapé com as cores do mockup — feito na M6-03
- [x] Transformar os rótulos do rodapé em links (item 7.11)
- [x] Corrigir a sobreposição de "Trabalhos Selecionados" — feito na M6-02 (sem `translateX`)
- [x] Definir `<h1>` na seção ativa (item 7.15) — `visually-hidden` na Home
- [x] Seções 2 e 3 da Home — **removidas do produto** (11/08/2026; item 7.2 fechado)

**About Me**

- [x] Aplicar o fundo rosa — feito na M6-01 (`bgColor="pink"`)
- [x] Escrever o manifesto com a indentação escalonada — transcrito da prancha 03 para `src/data/about.json` (três blocos visuais; o segundo com recuo progressivo)
- [x] Preencher as 23 entradas de clientes no formato `Nome, País`
- [x] Montar a coluna de Branding com os quatro estúdios
- [x] Preencher a trajetória com as quatro experiências datadas
- [x] Adicionar o rodapé de localidade e função
- [x] Adicionar a régua vertical entre manifesto e colunas
- [x] Converter os títulos de coluna para `DynamicTitle`
- [x] Remover o `<h1>` visível preservando a hierarquia de headings
- [x] Garantir que tudo cabe em `100dvh` sem scroll, em qualquer resolução — coberto por E2E no viewport desktop; tablet/mobile ainda podem rolar (breakpoint)

**Contato**

- [x] Reconstruir a tela como espelho escuro do About Me — `ContatoPanel` dedicado (antes era `AboutPanel variant="dark"`)
- [x] Remover o e-mail e o Instagram fictícios
- [x] Confirmar se "Clientes" e "Branding" somem por decisão ou por artefato da prancha — **artefato** (7.32 fechado 11/08/2026); títulos permanecem visíveis

## Estado Final (03/08/2026; Home/Contato 11/08/2026)

Quase fechada. Restam assets da Home (7.29) e Contato sem dados de contato
(7.27, aberto). **7.2** e **7.32** fechados em 11/08/2026.

*Atualização posterior:* o miolo da Home (colagem) foi extraído para
`src/components/Home/Home.astro`; `index.astro` ficou só como rota fina
(`Layout` + `<Home />`). Observer/seções migraram para o Showcase.

**Home.** Colagem reposicionada (chaveiro fora do texto, estrelas maiores
ancoradas nos blocos, tipografia ampliada). Rodapé virou navegação real
(`<a>` + cores da M6-03). Faltam o wordmark em pérolas, o adesivo e o
cursor — `g.png` permanece marcado como provisório.

**About / Contato.** Conteúdo institucional saiu do esboço: manifesto,
23 clientes, Branding, trajetória e rodapé vivem em `src/data/about.json`.
`/about` renderiza via `AboutPanel.astro` (rosa); `/contato` via
`ContatoPanel.astro` (escuro) — painéis dedicados, sem prop de tema.
O Contato deixou de inventar e-mail/Instagram e passou a ser o espelho
escuro do About, como o dossiê descreve.

## Decisões que dependem da Gabi

- ~~**Conteúdo das seções 2 e 3 da Home.**~~ Fechado 11/08/2026 — seções removidas.
- **A tela de Contato realmente não tem contato?** Se tiver, onde entra — o
  desenho não reserva espaço. *Provisório:* sem dados de contato.
- **Os assets faltantes**: wordmark em pérolas, adesivo de estrela, ícone de cursor.
- ~~**Anomalia da prancha 14**~~ — fechado 11/08/2026 (7.32): artefato; títulos visíveis.
  *Provisório:* títulos visíveis.
