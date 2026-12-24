# ADR 019: rolagem contínua no Showcase, no lugar das seções de tela cheia

**Status:** aceita pelo dono (03/12/2026, na #722) · Issue: #722 · Substitui: o modelo de seções do Showcase (uma mídia por tela com o `Observer` do GSAP: #357, #190, #202), a regra cobrir/conter da #391 e o fundo desfocado da #528 · Atualiza: ADR 017 (parte "Site" da Decisão e as Atualizações da #370, #371 e #477), ADR 001 (linha "GSAP + Observer" da tabela), ADR 002 (Showcase no diagrama e na tabela de ciclo de vida) · Relacionadas: #723 (texto justificado), #724 (navegação no fim do case), #725 (duas mídias lado a lado), #726 (página S2 Studio), #735 (mídias mais estreitas que 1920 px), #570, #576, #577

## Contexto

Hoje a página do case (Showcase, `/showcase/<slug>` e `/en/showcase/<slug>`) é uma apresentação: cada item da lista `media` vira uma `.showcase-section` de tela cheia (`position: absolute; inset: 0`), só a ativa fica visível, e o `Observer` do GSAP troca de seção pela roda, pelo toque, pelo arrasto e pelo teclado, com uma animação de ~1,1 s (`apps/web/src/components/pages-content/Showcase/Showcase.astro`). Em volta disso cresceram:

- o enquadramento da #391 e da #528: a mídia cobre a tela quando o corte é de até `SHOWCASE_COVER_MAX_CROP` (15%, `apps/web/src/lib/showcase-fit.ts`) e, senão, fica contida sobre a própria mídia desfocada num `<canvas>` (`apps/web/src/lib/showcase-backdrop.ts`), com o `data-fit` calculado por um `ResizeObserver`;
- o texto longo rolável dentro da seção (#370, #477, `apps/web/src/lib/showcase-text-scroll.ts`) e a navegação por teclado que rola o texto antes de trocar de seção (#371);
- três issues abertas sobre defeitos do próprio modelo: #570 (arrasto lento pula seções), #576 (o leitor de tela não sabe da troca de seção) e #577 (gesto durante a animação rola o texto que entra).

Com `prefers-reduced-motion`, o mesmo componente já cai em rolagem nativa: as seções empilham com `min-height: 100%` e a `.showcase-layout` rola (`overflow-y: auto`).

Na reunião de revisão do site (Meet, 02/12/2026, transcrição na #722), a Gabi pediu outra coisa:

> "talvez a gente tira esse scroll que você botou, [...] sem ser tipo uma apresentação, mas aí tipo é isso, deixar tudo expandido." (00:20:10)
>
> "O que vai definir vai ser o tamanho vai ser o horizontal. E como o scroll vai ser contínuo, não vai ter o problema de perder o conteúdo vertical" (00:22:26)
>
> "pode ser o mesmo espaçamento da página que tá ali no o S2 Studio. Pode ser para todas as páginas" (01:01:41)

E, sobre separar as mídias: "Não gosto que seja separadinha" (00:59:16). O dono aprovou na revisão da lista (02/12/2026): todos os cases (Branding e Trabalhos), seguindo o Figma da S2 Studio.

**O Figma (página S2 Studio, prints anexados à #722):** as mídias se empilham de ponta a ponta, sem margem lateral, sem borda, com o mesmo vão pequeno entre todas, e o vão mostra o cinza da página. O texto do case fica sobre esse mesmo cinza, na caixa do ADR 017. A página termina com a navegação para os outros cases (#724).

**Estimativa do vão (não é o valor do Figma):** o print da página inteira tem 430 px de largura para um quadro de 1920 (a caixa de texto do ADR 017, 1400 de 1920, bate com o print do texto: 940 de 1291). Entre duas mídias, a faixa clara mede 5 a 7 px no print, com 1 px de borrão de cada lado; no recorte das mídias lado a lado (quadro inteiro em 1291 px), o vão entre as duas mede 15 px. Os dois dão **~22 a 26 px num quadro de 1920, ~1,25% da largura**. O número exato só sai do Figma (ver Decisões do dono, item 1).

## Opções Consideradas

| Opção | Prós | Contras | Veredito |
| :--- | :--- | :--- | :--- |
| **Rolagem nativa contínua dentro da `.showcase-layout`** (a viewport continua travada; o case é um contêiner que rola, como já é com movimento reduzido) | É o pedido; mantém a regra da viewport travada do `AGENTS.md` e do Layout (`body` com `overflow: hidden`); reaproveita o caminho que já existe com movimento reduzido; tira todo o JS do case | O teclado só rola com o foco no contêiner (igual a hoje); a posição de rolagem não volta no "voltar" do navegador | **Escolhida** |
| Rolagem do documento (`body` sem trava só no case) | Teclado sem foco, posição restaurada no "voltar", barra do navegador do celular recolhe | Abre exceção na viewport travada do Layout persistente (todas as páginas compartilham o `body`), mexe em camada fixa e na troca de página do `ClientRouter` | Plano B (Decisões do dono, item 2) |
| Seções com `scroll-snap` do CSS | Mantém "uma mídia por vez" sem GSAP | A Gabi pediu "sem ser tipo uma apresentação"; mídia mais alta que a tela fica presa no snap | Rejeitada |
| Manter o `Observer` e só mudar o enquadramento | Menos mudança | Continua sendo apresentação, com corte vertical ou faixas; não atende o pedido | Rejeitada |

## Decisão

### Rolagem

- A `.showcase-layout` vira um contêiner de rolagem vertical nativa em todos os casos: `overflow-y: auto; overflow-x: hidden`, altura da tela (a de hoje). Sem snap, sem `scroll-behavior: smooth`, sem animação de entrada, sem `preventDefault` em roda, toque ou tecla. A barra de rolagem é a nativa do sistema.
- Os itens ficam numa coluna (`.showcase-layout__items`, `display: flex; flex-direction: column`) com `gap: $showcase-media-gap`. O vão existe só **entre** itens consecutivos (mídia com mídia, mídia com texto, último item com a navegação da #724), nunca antes da primeira mídia (ela começa no topo da tela, como no Figma) nem nas laterais.
- Sem borda, sem linha, sem sombra entre os itens. O vão mostra o fundo da página (`$color-bg-light`, `#f2f2f2`, que é o cinza do vão no Figma).
- As classes de seção saem (`.showcase-section`, `.showcase-section--active`, `.showcase-section--text`): os itens passam a `.showcase-item` e `.showcase-item--text`. `.showcase-media`, `.showcase-media__image` e `.showcase-media__video` continuam (outras specs as usam).

### Token do vão

Em `packages/styles/_variables.scss`:

```scss
// Vão entre os itens do case (#722, ADR 019): o da página S2 Studio no Figma. ESTIMATIVA lida do
// print (~24 px num quadro de 1920 = 1,25% da largura), a trocar pelo valor do Figma.
$showcase-media-gap: clamp(8px, 1.25vw, 24px);
```

Mudar o vão = mudar só esta linha. O `clamp` mantém a proporção do Figma entre 640 e 1920 px de largura e não deixa o vão sumir no celular (8 px).

### Mídia: largura toda, altura pela proporção, sem corte

- Imagem, GIF e vídeo: `display: block; width: 100%; height: auto`, sem `object-fit` e sem altura fixa. A `.showcase-media` perde a `height: $viewport-height` e o `overflow: hidden`. A altura sai da proporção da própria mídia: nada é cortado, em nenhum eixo, e não sobra área em volta.
- Mídia mais alta que a tela (retrato) fica mais alta que a tela e é lida rolando, como a Gabi disse.
- Mídia com largura menor que a tela é ampliada até a largura toda (hoje ela já é ampliada até a altura da tela quando contida).
- **Espaço reservado antes de carregar** (sem salto de layout): o `width`/`height` do catálogo (`ShowcaseMediaItemSchema`, opcionais) vão como atributos `width` e `height` no `<img>` do GIF e no `<video>`, como o `ResponsiveImage` já faz na imagem; com `height: auto` no CSS, o navegador reserva a altura pela proporção. Sem as medidas no catálogo, a altura aparece quando o arquivo carrega (o caso de hoje para o `data-fit`).
- O `ResponsiveImage` (`apps/web/src/components/ui/ResponsiveImage/ResponsiveImage.astro`) traz `object-fit: cover` e caixa própria no `img`/`picture`: o `ShowcaseMedia` continua sobrescrevendo só dentro do Showcase (`:global(.responsive-image-wrapper.showcase-media__image ...)`), agora para `height: auto`, sem mexer no Acervo nem na Home.
- **Colagens e mídias lado a lado:** o modelo de dados de hoje não tem nada disso. Cada item de `media` é uma única imagem, GIF ou vídeo (`packages/catalog/src/schemas.ts`); o `fullWidth` é obsoleto e ignorado (#374). Duas mídias lado a lado são a #725, que muda o schema e o admin e herda este ADR: dentro do par, o vão horizontal é o mesmo `$showcase-media-gap` (no print, o vão do par mede ~22 px de 1920, na faixa do vertical); as margens laterais do par (~36 px de 1920 no print) ficam com a #725.

  **Atualização (#725, 07/12/2026):** o par entrou como o campo opcional `pairWithNext: true` na primeira das duas mídias (`ShowcaseMediaItemSchema`; o schema recusa três numa linha e o par sem mídia logo depois). No site, a linha é `.showcase-item--pair`: as duas lado a lado, cada uma crescendo na própria proporção (`flex-grow` = largura ÷ altura do catálogo), o que deixa as duas com a mesma altura e sem corte; vão `$showcase-media-gap` entre elas e margem lateral `$showcase-pair-inset` (1,5 vão, ~36 px em 1920). Até `$bp-mobile`, uma embaixo da outra, de ponta a ponta. No admin, o botão "Lado a lado" da "Página do projeto". O `db:ingest` mantém o par enquanto as duas mídias seguem vizinhas; senão, o desfaz com aviso. A regra do par é uma só, `pairsWithNext` (`packages/catalog/src/schemas.ts`).

### O que sai

| Sai | Onde | Por quê |
| :--- | :--- | :--- |
| `Observer` do GSAP, `goToSection`, a timeline entre seções, `SHOWCASE_KEYS` e o `keydown`, `dragstart`, `data-showcase-bound`, `data-showcase-animating` e o `initShowcaseAnimations` com a limpeza dele | `Showcase.astro` | Sem seções, não há para onde navegar; a rolagem é do navegador |
| `initShowcaseFit` (o `ResizeObserver`, os `load`/`loadedmetadata`/`timeupdate`) e o `<script>` inteiro do Showcase | `Showcase.astro` | Sem enquadramento nem fundo desfocado, o case não tem JS próprio |
| `showcaseMediaFit`, `showcaseCoverCrop`, `SHOWCASE_COVER_MAX_CROP` | `apps/web/src/lib/showcase-fit.ts` (apagado) | A largura define o tamanho; não existe mais cobrir ou conter |
| A miniatura desfocada no canvas | `apps/web/src/lib/showcase-backdrop.ts` (apagado), `<canvas class="showcase-media__backdrop">` em `ShowcaseMedia.astro` | Sem área sobrando em volta, não há o que preencher |
| `data-fit`, `data-media-width`, `data-media-height` | `ShowcaseMedia.astro` | Viravam entrada do enquadramento; as medidas passam a atributos `width`/`height` da mídia |
| Texto longo rolável e as regras de gesto da #370 e da #477 | `apps/web/src/lib/showcase-text-scroll.ts` (apagado) | O texto corre na página; não há caixa rolando dentro de uma seção |
| `$color-showcase-media-bg`, `$showcase-backdrop-bleed`, `$color-showcase-text-bg` | `packages/styles/_variables.scss` | Os dois primeiros eram do fundo desfocado; o terceiro desenharia uma caixa `#f3f3f3` sobre a página `#f2f2f2`, uma separação que o Figma não tem |
| O bloco `@media (prefers-reduced-motion: reduce)` do Showcase | `Showcase.astro` | Os dois modos passam a ser o mesmo |

**Fica:** o `<h1 class="visually-hidden">` com o título, o `isVisibleShowcaseItem` (bloco de texto vazio não vira item), o alt de toda mídia igual ao título do case (#384), o `ResponsiveImage` com `loading="lazy"` e `decoding="async"` (menos na primeira mídia, que sai `eager` com `fetchpriority="high"`; ver Carregamento e desempenho), o `apps/web/src/lib/wheel-gesture.ts` (usado pelas Colagens), o GSAP e o `Observer` do Acervo.

### Blocos de texto do case (ADR 017)

- O contrato não muda: item `{ type: 'text', title?, text }` na lista `media`, na ordem da página, traduzível, com os limites da #369.
- No site, o bloco vira um item da coluna, com a altura do próprio texto: sai o `max-height: 100%`, o `overflow-y: auto`, o `overscroll-behavior` e o `justify-content: safe center` de `ShowcaseText.astro`. A caixa continua com `$showcase-text-width` e `$showcase-text-left` (1400 de 1920, a ~253 da esquerda) e o `padding-block` de hoje, sobre o fundo da página.
- Texto justificado é a #723, que só mexe em `ShowcaseText.astro` e depende deste ADR.

### Fim do case

Hoje não há nada depois do último item. A navegação para os outros cases da mesma lista (#724) entra como o último bloco da coluna, depois do mesmo `$showcase-media-gap`, em HTML comum (links), alcançável por Tab. Este ADR só reserva o lugar; o desenho é da #724.

**Atualização (#724, 03/12/2026):** o desenho entrou em `ShowcaseCaseNav.astro`, como no fim da S2 Studio do Figma: um `<nav>` nomeado pela lista (`ui().directory`, "Cases de Branding" / "Trabalhos selecionados") com uma lista ordenada dos cases da lista do case (`category`), na ordem do manifesto da Directory lido na requisição (`listDirectoryEntries`, o mesmo de `/branding` e `/trabalhos`; uma leitura a mais do R2 por página de case, memorizada na requisição, feita no frontmatter da página do case, antes de a resposta começar, para que uma falha ou um manifesto inválido virem o 503 do middleware e não uma página 200 cortada) e numerados "01."; o atual é um `<span aria-current="page">` com moldura fina na cor do texto e sem fundo, os outros são links sem borda nem fundo (no hover, só o sublinhado). Um case que não está na lista da própria categoria mostra essa lista sem item atual (todos os nomes são links). Sem outro case na lista, a navegação não aparece. Continua sem script.

**Atualização (#905, 23/12/2026):** por pedido do dono, com os valores escolhidos num protótipo, os nomes deixam de ir de margem a margem como no Figma: ficam centralizados, com a mesma distância entre eles e no máximo três por linha (o quarto abre outra linha, também centralizada). No desktop a letra continua a mesma e a distância é de 120 do quadro de 1920. Até 1024 px, a letra e a distância acompanham a largura da tela (18,5 px e 6 px numa tela de 375; a letra para de crescer no `$text-xl` e não desce de 15 px), para os três nomes de hoje caberem numa linha a partir de 320 px; se um título mais longo não deixar, a linha quebra antes, também centralizada.

### Movimento reduzido

Nada no case anima: com ou sem `prefers-reduced-motion` a página é a mesma. Os vídeos continuam com `autoplay muted loop playsinline` nos dois modos, como hoje (mudar isso é outra decisão).

### Carregamento e desempenho

- Imagens e GIFs: `decoding="async"` e, salvo a primeira mídia, `loading="lazy"`, como hoje. Na rolagem contínua o lazy nativo passa a valer de fato: hoje toda seção ocupa a mesma posição da tela, então todas as imagens entram no carregamento inicial.
- Vídeos: como hoje, `autoplay muted loop playsinline`, sem `preload` explícito e sem script de tocar ou pausar fora da tela. Hoje todos os vídeos do case já carregam e tocam na abertura, nas seções escondidas; nada piora.
- O case deixa de carregar o GSAP (`effects-deferred.spec.ts` passa a esperar nenhum módulo de efeito no case) e libera o orçamento de JS que a #576 e a #577 citavam.
- A primeira mídia da coluna (imagem ou GIF) começa no topo da tela e é o LCP do case: sai `loading="eager"` com `fetchpriority="high"` desde a implementação, sem esperar uma medição do Lighthouse; as outras continuam `lazy`. Primeira mídia em vídeo não muda. O Lighthouse de `/showcase/leticia-piercer` contra `docs/performance/lighthouse-baseline.md` fica para a validação do lote.

### Acessibilidade

- **Teclado:** a `.showcase-layout` continua com `tabindex="0"`. Com o foco nela, setas, PageUp/PageDown, espaço, Shift+espaço, Home e End rolam pelo próprio navegador (hoje é o script da #371 que imita isso). Os links do fim do case (#724) entram na ordem do Tab.
- **Nome e papel:** a raiz ganha `role="region"` e `aria-label` com o título do case (a parte da #576 que continua fazendo sentido: um elemento focável precisa de nome).
- **Leitor de tela:** a ordem do DOM é a ordem visual (título escondido, itens na ordem da lista, navegação do fim). Nenhum item fica com `visibility: hidden`: todas as mídias e todos os textos estão na árvore de acessibilidade, e o modo de navegação do NVDA e do JAWS passa a percorrer o case inteiro, o que hoje não acontece.
- **Foco:** nada move o foco por script; a página não rouba o foco na abertura.

### Convenção de status nos ADRs atualizados

No PR que mergear este ADR já aceito, cada ADR atualizado ganha no topo uma nota no formato que o ADR 005 já usa (`> **Superseded em parte pelo [ADR 019](./019-showcase-rolagem-continua.md) (<data>):** <o que deixa de valer>`):

- **ADR 017:** deixam de valer, na Decisão, "cada bloco de texto é uma seção própria" e o resto sobre seções do GSAP, e as Atualizações da #370, #371 e #477 inteiras. O contrato de dados, o admin, o ingest, a #369 e a #385 continuam.
- **ADR 001:** a linha "GSAP + Observer" passa a citar só o Acervo.
- **ADR 002:** o diagrama (`Seções + Observer`, `goToSection / Observer`) e a linha do Showcase na tabela de ciclo de vida (sem script, sem limpeza).

A #391 e a #528 foram decididas nas próprias issues, sem ADR: este ADR registra que as duas decisões deixam de valer.

## Consequências

- **Documentação no PR da implementação:** `CONTEXT.md` (linha da viewport travada, entradas **Showcase** e **Bloco de texto do case**), `AGENTS.md` (item 1 das "duas coisas frágeis": o Showcase sai da lista do `Observer`; a lista de ADRs, agora "001 a 019"), `README.md`, `PROJECT_HUB.md` e `docs/agents/domain.md` (o intervalo de ADRs, agora "001–019").
- **Código:** `Showcase.astro` (CSS da coluna, raiz com `role`/`aria-label`, sem `<script>`), `ShowcaseMedia.astro` (sem canvas nem `data-*` do enquadramento, `width`/`height` na mídia, `height: auto`), `ShowcaseText.astro` (sem caixa rolável), `packages/styles/_variables.scss` (um token entra, três saem); apagar `apps/web/src/lib/showcase-fit.ts`, `showcase-backdrop.ts` e `showcase-text-scroll.ts`. Nada muda no catálogo, no R2 nem no admin.
- **Testes que saem com os módulos:** `apps/web/tests/unit/showcase-fit.test.ts`, `showcase-backdrop.test.ts`, `showcase-text-scroll.test.ts` e `apps/web/tests/e2e/showcase-backdrop.spec.ts`.
- **Testes reescritos** (em `apps/web/tests/e2e/`):
  - `showcase.spec.ts`: saem os helpers `wheelDown`, `waitShowcaseBound`, `waitShowcaseIdle`, `expectAdvancedFromFirst` e o import de `WHEEL_GESTURE_GAP_MS`; saem os blocos "Showcase long text (#370)" e "Showcase keyboard navigation (#371)"; "Showcase Route" troca roda, arrasto e toque do `Observer` por "a rolagem nativa chega à última mídia"; "Showcase text blocks (#348)" passa a conferir a ordem na coluna e a caixa do Figma, sem seção; "Showcase media fit (#391)" vira "largura toda, sem corte": cada mídia com a largura do contêiner e altura = largura ÷ proporção (1 px de tolerância), o vão entre itens igual ao token e ausente antes da primeira mídia, nada de `canvas` nem de `data-fit`, os controles flutuantes por cima. Entra um teste de teclado: Tab chega à raiz (com `role="region"` e o nome do case) e PageDown, espaço e End rolam o contêiner. "Showcase rendered per request (ADR 011)" fica.
  - `home-navigation.spec.ts`: sai o bloco "Showcase Navigation (Observer)", o único do arquivo, e com ele o arquivo.
  - `capture-baseline.spec.ts` (teste `showcase`): as capturas 11b e 11c saem rolando o contêiner até a 2ª e a 3ª mídia, sem roda nem `data-showcase-*`.
  - `effects-deferred.spec.ts`: o case não carrega o `gsap` (`[]`).
  - `r2-branding-showcase.spec.ts`: conta `.showcase-item` em vez de `.showcase-section`.
- **Specs que devem passar sem mudança:** `m6-03-global-components`, `m6-04-display-structures` (a primeira mídia na tela), `m6-06-portfolio-pages`, `alt-from-title`, `a11y` (axe na rota do case, agora com a região nomeada), `mobile-layout`, `nav-flower-clearance`, `nav-flower-lcp`, `chrome-contrast`, `i18n`, `archivo-narrow-font`, `seo*`.
- **Issues:**
  - **#570** (arrasto lento pula seções): obsoleta. Não há seção nem `Observer` no case; fechar como "não se aplica" quando a implementação mergear.
  - **#577** (gesto durante a animação rola o texto que entra): obsoleta. Não há animação nem caixa de texto rolando dentro de uma seção; fechar junto.
  - **#576** (anunciar a troca de seção): obsoleta no que pede de `aria-live` ("Seção N de M": não há troca para anunciar). O `role="region"` com `aria-label` entra na implementação deste ADR; fechar como absorvida.
  - **#723**, **#724**, **#725** e **#726** continuam e dependem deste ADR (a #723 e a #725 já estão bloqueadas pela #722).
- **Ganho:** o case perde todo o JS próprio, o GSAP e três módulos com testes; somem as classes de defeito da #570 e da #577.
- **Perda:** a mídia larga e baixa não ocupa mais a tela inteira (decisão da #391), e a mídia em retrato fica alta no computador. É o que a Gabi pediu; o par lado a lado da #725 é a saída dela para o vídeo vertical.
- **Risco:** mídia do R2 mais estreita que a tela aparece ampliada (o fixture tem imagens de 843 px de largura; as do R2 não foram medidas para este ADR). Ver Decisões do dono, item 3, e a #735.

## Decisões do dono (03/12/2026, na #722)

O dono aceitou este ADR e respondeu as três perguntas que ele deixava em aberto:

1. **Valor do vão:** a estimativa proporcional lida do print da S2 Studio, `$showcase-media-gap: clamp(8px, 1.25vw, 24px)` (~24 px em 1920, 1,25% da largura, 8 px no mínimo). O valor exato pode ser lido no Figma depois (o espaçamento do auto layout ou a distância entre dois retângulos de mídia, na página S2 Studio); trocar é mudar uma linha do `_variables.scss`.
2. **Quem rola:** o contêiner do case (`.showcase-layout`), dentro da viewport travada, como na Decisão. Rolar o documento (teclado sem foco, posição de volta no "voltar", ao custo de uma exceção no `body` do Layout persistente) fica como **plano B**, se a Gabi sentir falta disso no beta.
3. **Mídia mais estreita que a tela:** é esticada até a largura toda, como a Gabi pediu. A #735 (`ready-for-human`) lista as mídias dos cases com menos de 1920 px de largura, para a Gabi reenviar pelo admin as que ficarem borradas.
