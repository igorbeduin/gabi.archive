# Tech Spec M6-03: Revisão dos Componentes Globais e Interativos

## Objetivo

Revisar `DynamicTitle.astro`, `ResponsiveImage.astro`, `GlobalBackgroundVideo.astro`
e `VideoHoverTrigger.astro` contra o mockup. Método em [M6-01](./M6-01-layout-e-seo.md).

## Referências

- Mockup: `Branding/08-branding-lista-projetos-esquerda.jpg`,
  `Branding/10-branding-interacao-hover-video-fullscreen.jpg`,
  `Home/01-home-boas-vindas.jpg`,
  `Trabalho de Destaque/13-destaque-wireframe-variacao-imagens.jpg`
- Capturas: `_atual/08-branding-lista-projetos.png`, `_atual/10-branding-interacao-hover.png`,
  `_atual/01-home-boas-vindas.png`, `_atual/05-archive-galeria.png`
- [ADR 003: Race conditions entre GSAP e mídia](../../architecture/003-gsap-video-hover-race-conditions.md)
- [ADR 007: Mídia de fundo em GIF](../../architecture/007-background-media-format.md)
- [M2-04: DynamicTitle](../milestone-2/M2-04-dynamic-title-component.md)

---

## `DynamicTitle.astro`

### O caixa-baixa forçado destrói os nomes próprios

`.dynamic-title__display` aplica `text-transform: lowercase`. Como a primeira
letra vem do span pixelado e o restante do span de display, o efeito prático é
que **todo nome próprio perde a capitalização interna**:

| Mockup | Renderizado hoje |
| :--- | :--- |
| Leticila Piercer | `L` + `etícia piercer` |
| Catarine Camargo | `C` + `atarine camargo` |
| Fylhas do Dragão | `F` + `ylhas do dragão` |

No mockup os títulos mantêm a capitalização normal. A regra provavelmente foi
escrita pensando em rótulos de uma palavra só ("Archive", "Branding"), onde o
defeito não aparece.

### A letra pixelada invade a seguinte

`margin-right: -0.1em` no span pixelado sobrepõe as duas primeiras letras. O
mockup tem sobreposição — é intencional no desenho —, mas menor e sem encobrir a
segunda letra, o que hoje acontece em "Fylhas" e "Djs".

### Só existe uma cor de contorno

`outlineColor` tem default único `#FDC5F6` e é usado assim em todos os chamadores.
O mockup pede dois esquemas distintos:

- **rodapé da Home**: cinco cores, uma por destino — rosa (About me), azul
  (Archive), amarelo (Branding), verde (Trabalhos Selecionados), ciano (Contato)
- **barra de menu**: rosa uniforme nos cinco

### O contorno branco dos diretórios é permanente

`ProjectCard` passa `outlineColor="white" outlineWidth="20px"` de forma fixa. Na
captura em repouso os títulos aparecem com halo branco grosso sobre o fundo
claro, o que não existe no mockup: ali os títulos são **pretos limpos em
repouso** e só ganham o halo **durante o hover**, quando precisam vencer a mídia
de fundo. O halo é uma resposta à mídia, não um traço do tipo.

---

## `ResponsiveImage.astro`

### O borrão de carregamento cobria todas as imagens do site

Bug de produção encontrado na primeira volta da auditoria — não pela leitura do
código, mas porque as capturas do Acervo saíram completamente desfocadas.

Eram **dois defeitos empilhados**:

1. O seletor era `img[data-loaded="true"] ~ .placeholder-blur`. Como o `<img>`
   mora dentro do `<picture>` e o borrão é irmão do `<picture>`, o combinador de
   irmão nunca casava.
2. Corrigido o seletor com `:has()`, o borrão continuou. A causa é que
   `.placeholder-blur` roda `animation: placeholder-pulse 1.5s infinite`, que
   anima a própria `opacity` — e **declaração de animação vence declaração
   normal na cascata**. Enquanto a animação estivesse ativa, nenhum `opacity: 0`
   teria efeito.

Ambos foram corrigidos nesta auditoria, porque sem isso os placeholders novos
seriam invisíveis. A correção está em `ResponsiveImage.astro`; o segundo defeito
é o tipo de coisa que só aparece com pixel na tela.

### Ganhou o formato como propriedade

O componente montava o fallback cravando `.png`. Os placeholders de domínio
público são JPEG, então entrou a prop `ext` (`'png' | 'jpg'`, default `'png'`).

### O que continua aberto

- **AVIF nunca foi implementado**, apesar de previsto na M4-07.
- **`width`/`height` raramente são informados** pelos chamadores, deixando o CLS
  desprotegido (item 7.20).

---

## `GlobalBackgroundVideo.astro` e `VideoHoverTrigger.astro`

### A mecânica funciona

A captura `_atual/10-branding-interacao-hover.png` confirma o comportamento do
mockup: a mídia toma a tela inteira no `mouseenter` e o texto permanece por
cima. O debounce compartilhado de 80 ms entre triggers, previsto no ADR 003,
segura a troca direta de um card para o outro.

### O nome mente sobre o meio

O componente se chama `GlobalBackgroundVideo` e renderiza um `<img>`. Está
registrado no [ADR 007](../../architecture/007-background-media-format.md) e no
item 7.7, e agora os diretórios usam **JPEG** de placeholder, não mais GIF — o
que afasta ainda mais o nome da realidade.

### O mockup tem uma segunda versão do hover, e ninguém decidiu qual vale

A prancha `13-destaque-wireframe-variacao-imagens.jpg` está arquivada em
"Trabalho de Destaque", mas **não é uma tela de Showcase**: é a tela de Branding
com uma interação diferente. Em vez da mídia em tela cheia, três miniaturas
aparecem em linha acima da lista de projetos.

As duas variantes não convivem: ou o fundo é substituído, ou surgem miniaturas.
Nada foi implementado a respeito.

### O hover não tem equivalente por teclado

Item 7.14. `mouseenter`/`mouseleave` sem `focus`/`blur`: quem navega por teclado
nunca vê a prévia.

---

## Checklist de revisão

- [x] Remover o `text-transform: lowercase` ou torná-lo opcional, para preservar nomes próprios — nova prop `preserveCase` no `DynamicTitle`, aplicada nos títulos de Case (`ProjectCard`); rótulos de uma palavra do menu continuam com o comportamento padrão (correto para eles)
- [x] Ajustar o avanço negativo da letra pixelada para sobrepor sem encobrir — `margin-right` de `-0.1em` para `-0.04em`
- [x] Suportar as cinco cores de contorno do rodapé da Home — amostradas por pixel de `01-home-boas-vindas.jpg` (ver nota de proveniência abaixo)
- [x] Tornar o contorno branco dos diretórios condicional ao hover — `--outline-width: 0` em repouso, `20px` branco em `:hover`/`:focus-visible` via `global.scss`, sem tocar o componente em si
- [x] Informar `width`/`height` nos chamadores do `ResponsiveImage` (item 7.20) — os dados já existiam em `placeholders.json` (Acervo) e entraram no schema do `content.config.ts` (Showcase); só faltava repassar pela cadeia de props
- [x] Avaliar AVIF, previsto na M4-07 e não entregue — `<source type="image/avif">` antes do WebP no `ResponsiveImage`; os dois scripts de asset (`optimize-assets.js`, `fetch-placeholders.js`) passam a gerar `.avif` junto do `.webp`; os 12 arquivos hoje em uso foram gerados retroativamente
- [x] Dar equivalente por foco de teclado ao hover dos diretórios (item 7.14) — `focus`/`blur` no `VideoHoverTrigger`, espelhando `mouseenter`/`mouseleave`
- [x] Renomear `GlobalBackgroundVideo` para algo que não prometa vídeo, ou assumir MP4 (item 7.7) — renomeado para `GlobalBackgroundMedia` (só o componente; classes internas, `transition:persist` key e os eventos `video-play`/`video-stop` ficaram como estavam, para não espalhar a mudança para fora do escopo deste item)

## Estado Final (03/08/2026)

8 de 8 itens implementados e cobertos por E2E
(`tests/e2e/m6-03-global-components.spec.ts`).

**Proveniência das cinco cores do rodapé:** amostradas por pixel da prancha
`01-home-boas-vindas.jpg` com a mesma técnica usada para `$color-bg-pink` na
M6-01 (região recortada, cor dominante saturada por rótulo, conferida
visualmente antes de aplicar). São valores reais da prancha, não um palpite —
mas a decisão abaixo continua aberta porque amostragem sobre JPEG comprimido
não é o mesmo que os valores exatos do arquivo do Illustrator.

**Efeito colateral encontrado e corrigido:** dar `width`/`height` reais ao
`<img>` do primeiro bloco do Showcase (proporção ~1:1) fez o navegador
resolver a altura verdadeira dele assim que carrega, em vez de usar a
estimativa `contain-intrinsic-size: 56.25vw` (16:9) que os blocos ainda fora
da tela usam. Como blocos ainda ocultos por `content-visibility: auto` só
recalculam a própria altura quando se aproximam da viewport, um único
`scrollTo(scrollHeight)` no teste `showcase.spec.ts` passou a capturar um
`scrollHeight` desatualizado. O teste foi reescrito para rolar em passos até
o valor estabilizar — a forma correta de alcançar o fim de um contêiner
`content-visibility: auto`, independente de quantos blocos existam.

## Decisões que dependem da Gabi

- **Qual hover vale**: mídia em tela cheia (prancha 10) ou três miniaturas
  (prancha 13)? São desenhos incompatíveis e o código só implementa o primeiro.
- **As cinco cores do rodapé da Home**: os valores atuais (`#f795e6`,
  `#3795f0`, `#f8e68a`, `#92e8a9`, `#4bf0f6`) vêm de amostragem sobre a
  prancha; os exatos do arquivo do Illustrator, se diferentes, substituem
  essa aproximação sem mudar a arquitetura (é só trocar a prop `outlineColor`
  em `index.astro`).
