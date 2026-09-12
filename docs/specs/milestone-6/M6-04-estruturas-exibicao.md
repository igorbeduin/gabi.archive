# Tech Spec M6-04: Revisão das Estruturas de Exibição

## Objetivo

Revisar `ArchiveGallery.astro`, `ArchiveItem.astro`, `ProjectCard.astro` e
`ShowcaseLayout.astro` contra o mockup. Método em [M6-01](./M6-01-layout-e-seo.md).

## Referências

- Mockup: `Archive/05-archive-galeria-cavalos.jpg`,
  `Archive/06-archive-scroll-horizontal-menu-ativo.jpg`,
  `Archive/07-archive-detalhe-zine-soft-and-gentle.jpg`,
  `Trabalho de Destaque/11-destaque-case-leticila-piercer-scroll-infinito.jpg`
- Capturas: `_atual/05-archive-galeria.png`, `_atual/07-archive-detalhe-tooltip.png`,
  `_atual/11a-destaque-primeira-dobra.png`, `_atual/11b-destaque-pagina-inteira.png`
- [M4-04: Archive Gallery](../milestone-4/M4-04-archive-gallery.md)
- [M4-06: Showcase](../milestone-4/M4-06-showcase-template.md)

---

## `ArchiveGallery.astro` e `ArchiveItem.astro`

### Todos os itens têm a mesma altura, e não deveriam

`ArchiveItem` fixa `height: calc(50% - #{$gutter} / 2)`, então cada peça ocupa
exatamente metade da altura útil. O resultado é uma grade regular de duas
fileiras alinhadas.

O mockup mostra o oposto: peças de **alturas e proporções próprias**,
escalonadas, com as duas fileiras desencontradas. Um pôster retrato alto convive
com um spread apaisado baixo, e é essa irregularidade que dá o ar de mesa de
trabalho.

A regra fixa contradiz também o dossiê, que diz que as imagens *"não alteram sua
opacidade ou proporção original ao se moverem"*, e o critério de aceite da
própria M4-04 ("imagens mantêm sua proporção original").

### O tooltip não é o do mockup

| | Mockup | Código |
| :--- | :--- | :--- |
| Fundo | rosa | preto a 90% |
| Texto | preto | claro, com o cliente em rosa |
| Linhas | duas (`2026,` / `Zine Soft and Gentle.`) | três (título, data, cliente) |
| Posição | canto inferior direito, sobre a imagem | centralizado abaixo da imagem |

Confirmado na captura `_atual/07-archive-detalhe-tooltip.png`.

### Não há carrossel infinito

O `Observer` só faz `scrollLeft += 200` sobre um contêiner de rolagem nativa.
Ao chegar ao fim, para. A prancha `07` documenta o loop: as primeiras peças
reaparecem à direita e há itens cortados nas duas bordas.

O dossiê chama isso de *"carrossel infinito"*, e a M4-04 já dizia "scroll
horizontal infinito" no objetivo — mas o critério de aceite escrito na spec só
exigia scroll horizontal, e foi por ele que a tarefa passou.

### O conteúdo desce em vez de centralizar

`.archive-gallery__track` usa `padding: calc(#{$gutter} + 120px) $gutter $gutter`.
O recuo superior de 120 px existia para não passar por baixo da flor, e empurra
o conjunto para baixo. No mockup as duas fileiras ficam centradas no eixo
vertical e sangram nas bordas laterais, sem respiro.

### A rolagem só entende a roda do mouse

`Observer.create({ type: 'wheel' })`. Sem `touch` nem `pointer`, o Acervo não
responde a arrasto nem a gesto — justamente a tela em que arrastar é o gesto
natural.

### Sobre o conteúdo

A lista de `archive.astro` agora vem de `src/data/placeholders.json`, com dez
obras de domínio público do Art Institute of Chicago (créditos em
[`docs/placeholders-credits.md`](../../placeholders-credits.md)). Isso resolveu
de passagem o item **7.4**, em que `chaveiro` aparecia duas vezes na lista.

As peças reais do mockup — *Zine Soft and Gentle*, *Year of the Horse*, *Ano da
Serpente* — continuam pendentes de entrega.

---

## `ProjectCard.astro`

Componente fino: envolve o `DynamicTitle` no `VideoHoverTrigger`. As duas
divergências que o afetam estão na [M6-03](./M6-03-componentes-globais.md) (halo
branco permanente) e na [M6-06](./M6-06-paginas-portfolio.md) (numeração ausente).

Vale registrar que **ele não tem espaço para o número**. A numeração do mockup
(`.01` sufixo no Branding, `01.` prefixo nos Trabalhos) é composta com o título
na mesma linha e na fonte de display, sem a primeira letra pixelada. Acomodar
isso é mudança de assinatura do componente, não de CSS.

---

## `ShowcaseLayout.astro`

### Existe uma tela de título que o mockup não tem

`ShowcaseLayout` abre com um `<header>` de `100dvh` contendo o `<h1>` do case
centralizado. A prancha `11` começa **direto no primeiro bloco de mídia** — o
painel rosa com o logo em coração. Não há tela de abertura tipográfica.

O efeito prático é que o visitante rola uma tela inteira de vazio antes de ver o
trabalho, o oposto da imersão pretendida.

### O Showcase não rolava — corrigido

**A falha mais grave desta auditoria**, e a única que foi corrigida na hora, por
inutilizar uma rota inteira. A rota cujo propósito é o scroll vertical livre não
rolava de forma alguma: só a tela de título era acessível, e os três blocos de
mídia ficavam recortados fora da área visível.

A terceira volta da auditoria mediu os contêineres no navegador, em 1024x576:

| Elemento | `clientHeight` | `scrollHeight` antes | `scrollHeight` depois | `overflow-y` |
| :--- | ---: | ---: | ---: | :--- |
| `documentElement` | 576 | 576 | 576 | — |
| `body` | 576 | 1548 | 576 | `hidden` |
| `.page-content` | 576 | 1548 | 576 | `visible` |
| `.showcase-layout` | 1548 → 576 | 1548 | 1548 | `auto` |

A leitura da coluna "antes": `.showcase-layout` tinha `clientHeight` igual ao
`scrollHeight`, ou seja, **não era contêiner de rolagem**, e os 1548 px
apareciam transbordando no `body`, que os recortava. Depois da correção o
elemento fica em 576 px de altura com 1548 px de conteúdo — rola —, e nada mais
transborda.

A cadeia de causa era esta:

1. `.showcase-layout` declara `min-height: 100%`, e não `height`. Com conteúdo
   mais alto que o pai, ele **cresce até caber** (1548 px) em vez de se
   restringir. Um elemento que cresce não tem transbordo, então o
   `overflow-y: auto` nunca vira contêiner de rolagem — daí
   `clientHeight === scrollHeight`.
2. `.page-content` está preso em `height: 100%` (576 px) com `overflow: visible`,
   então o filho de 1548 px vaza para fora.
3. `body` tem `overflow: hidden` por causa da viewport travada, e **recorta o
   que vazou**. Não sobra nem rolagem de documento: `documentElement.scrollHeight`
   é igual ao `clientHeight`.

O `content-visibility: auto` de `.showcase-media` foi cogitado como causa na
segunda volta e **foi descartado**: ele explicaria uma captura de página inteira
em branco, mas não explica `scrollHeight` igual a `clientHeight`.

**Correção aplicada:** `min-height: 100%` virou `height: 100%` no
`.showcase-layout`. Com altura definida, o conteúdo maior transborda de fato e o
`overflow-y: auto` passa a valer.

> Nenhum teste pegou isso. `tests/e2e/showcase.spec.ts` verificava que os três
> `.showcase-media` existem no DOM — e existiam, recortados e invisíveis.
> Presença no DOM não é evidência de que algo é alcançável. O teste novo mede
> `scrollHeight > clientHeight` e exige que o último bloco chegue ao viewport
> depois da rolagem.

### A composição bate no resto

Blocos full-bleed empilhados sem espaçamento, cada um com sua cor de fundo e
altura própria, conforme o mockup.

---

## Checklist de revisão

- [x] Deixar cada item do Acervo com sua proporção original, em vez da altura fixa de 50% — altura por aspect-ratio + escala `28/√aspect` (18–40vh); sumiu o `height: calc(50% - …)`
- [x] Duas fileiras (pares/ímpares) com gap uniforme — *stagger da fileira de baixo removido a pedido do dono;* itens seguem com proporção própria
- [x] Refazer o tooltip: fundo rosa, texto preto, duas linhas, canto inferior direito — `$color-bg-pink` / `$color-text-dark`; linhas `date,` + `title.`; `right`/`bottom` sobre a imagem
- [x] ~~Implementar o loop infinito do carrossel~~ — *revertido a pedido do dono:* um único set; scroll horizontal para no fim do track (sem clone/`wrapScroll`)
- [x] Centralizar as fileiras no eixo vertical e permitir sangria nas bordas — `align-items: center` no track; padding lateral/topo 120px removidos
- [x] Aceitar `touch` e `pointer` no `Observer` do Acervo — `type: 'wheel,touch,pointer'`; com `prefers-reduced-motion` cai na rolagem nativa (fecha a metade restante do 7.13)
- [x] Dar acesso por teclado aos metadados do tooltip (item 7.14) — `tabindex="0"` + `:focus-visible`/`:focus-within` no tooltip
- [x] Permitir numeração no `ProjectCard` sem passar pelo `DynamicTitle` — props `index`/`numberPosition`; caminho numerado em fonte de display (a ligação nas páginas é M6-06)
- [x] **Fazer o Showcase rolar** — `height: 100%` no lugar de `min-height: 100%`
- [x] Cobrir o scroll do Showcase com teste E2E que verifique alcance, não presença no DOM
- [x] Remover a tela de título do `ShowcaseLayout` e abrir direto na mídia — `<h1 class="visually-hidden">` preserva hierarquia; decisão de título discreto sobre a 1ª mídia segue com a Gabi
- [ ] Trocar os placeholders pelas peças reais quando a Gabi entregar. Congelado 12/09/2026. Tracking vive no GitHub; este item não foi migrado.

## Estado Final (03/08/2026)

11 de 12 itens implementados e cobertos por E2E
(`tests/e2e/m6-04-display-structures.spec.ts`, mais ajustes em
`showcase.spec.ts`). O item restante é entrega de asset da Gabi, não de
código.

**Acervo.** A grade regular de altura 50% foi trocada por duas fileiras
explícitas com peças de proporção própria, centradas no eixo vertical e
sangrando nas bordas (sem stagger horizontal entre fileiras). O scroll é
horizontal e **finito** (um set; sem clone/loop) e responde a roda, toque e
ponteiro. O tooltip segue a prancha 07 (rosa/preto/duas linhas/canto
inferior direito) e fica alcançável por Tab.

**Showcase.** A tela tipográfica de `100dvh` saiu; a rota abre no primeiro
bloco de mídia. O `<h1>` ficou `visually-hidden` para não reabrir o buraco
de hierarquia (7.15) enquanto a Gabi decide se quer um título discreto
sobre a primeira mídia.

**ProjectCard.** A assinatura aceita `index` + `numberPosition` e, quando
ambos vêm, renderiza título+número sem `DynamicTitle`. As páginas de
diretório ainda não passam esses props — isso é trabalho da M6-06.

## Decisões que dependem da Gabi

- **O título do case desaparece de vez** ou vira algo discreto sobre a primeira
  mídia? O mockup não mostra título em lugar nenhum do Showcase. *Provisório:*
  sumiu visualmente; `<h1>` oculto mantém a hierarquia.
- **Quantas peças o Acervo terá**, e se as duas fileiras têm quantidade fixa.
- **Peças reais do Acervo** (*Zine Soft and Gentle*, *Year of the Horse*,
  *Ano da Serpente*, etc.) no lugar dos placeholders do Art Institute.
