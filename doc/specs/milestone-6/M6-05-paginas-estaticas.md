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

## Home (`index.astro`)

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

### As seções 2 e 3 são texto de obra

A prancha `02` mostra a colagem esmaecida com um bloco de texto entrando à
direita — mas o texto ali é anotação do mockup ("EVENTO SCROLL ANIMAÇÕES NA
PÁGINA"), não conteúdo final. O código tem "Seção 2 em desenvolvimento…" e
"Seção 3 em desenvolvimento…".

**O mecanismo está certo, o conteúdo não existe.** A transição por `Observer`
funciona; falta a Gabi dizer o que entra nas duas seções. Item 7.2.

### Sem `<h1>`

Item 7.15. A seção ativa da Home não tem cabeçalho de primeiro nível.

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
- **A coluna de Branding** com Lang'Art, Leticila Piercing, Catarine Camargo e
  Estúdio Portra.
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

- [ ] Reposicionar o chaveiro para não cobrir "ARTISTA MULTIMÍDIA"
- [ ] Aumentar as estrelinhas e ancorá-las acima de cada bloco de texto
- [ ] Ampliar e deslocar "DESIGNER GRÁFICO" e "ARTISTA MULTIMÍDIA"
- [ ] Obter o wordmark "Gabi" em pérolas e substituir o `g.png` atual
- [ ] Adicionar o adesivo de estrela sobre a polaroid de flor
- [ ] Adicionar o ícone de cursor ao lado da legenda
- [ ] Pintar os cinco rótulos do rodapé com as cores do mockup
- [ ] Transformar os rótulos do rodapé em links (item 7.11)
- [ ] Corrigir a sobreposição de "Trabalhos Selecionados"
- [ ] Definir `<h1>` na seção ativa (item 7.15)
- [ ] Substituir o conteúdo das seções 2 e 3 (item 7.2)

**About Me**

- [ ] Aplicar o fundo rosa
- [ ] Escrever o manifesto em quatro blocos com a indentação escalonada
- [ ] Preencher as 23 entradas de clientes no formato `Nome, País`
- [ ] Montar a coluna de Branding com os quatro estúdios
- [ ] Preencher `about__trajectory` com as quatro experiências datadas
- [ ] Adicionar o rodapé de localidade e função
- [ ] Adicionar a régua vertical entre manifesto e colunas
- [ ] Converter os títulos de coluna para `DynamicTitle`
- [ ] Remover o `<h1>` visível preservando a hierarquia de headings
- [ ] Garantir que tudo cabe em `100dvh` sem scroll, em qualquer resolução

**Contato**

- [ ] Reconstruir a tela como espelho escuro do About Me
- [ ] Remover o e-mail e o Instagram fictícios
- [ ] Confirmar se "Clientes" e "Branding" somem por decisão ou por artefato da prancha

## Decisões que dependem da Gabi

- **Conteúdo das seções 2 e 3 da Home.**
- **A tela de Contato realmente não tem contato?** Se tiver, onde entra — o
  desenho não reserva espaço.
- **O texto exato do manifesto**, com a indentação pretendida.
- **Os assets faltantes**: wordmark em pérolas, adesivo de estrela, ícone de cursor.
