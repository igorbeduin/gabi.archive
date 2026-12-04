# Design do admin — tema "Colagem"

A estrutura é a da base "Mesa de luz", escolhida pelo dono em 12/11/2026 (direção 01 misturada com a 02 "Planilha", #378; o quadro do Acervo é a #379 e os Guias, a #380). A pele é o tema **"Colagem"** (#541), escolhido pelo dono em **18/11/2026** num teste local com três direções (A "Adesivo", B "Colagem", C "contato.exe"): o admin passa a falar a linguagem da Home do site, com rótulos "adesivo", Archivo Narrow, folhas de papel com fita adesiva e o logo "Gabi" de pérolas. A decisão **substitui** as regras antigas "admin só na Aptos" e "rosa da marca só no item ativo e no Salvar".

## Modo

**Contido na estrutura, expressivo na pele.** É um painel de trabalho: as mesmas telas, tabela + modal, a mesma densidade, alvos de 44px e foco visível, e nenhuma animação além do toast e do leve levantar do item do menu no hover. O que muda é a pele: cada tela tem a cor da sua seção no site, os títulos e os itens do menu são adesivos, e as superfícies que se editam são folhas de papel. O site público (`apps/web`) continua dono da própria linguagem; o admin só lê os tokens e os arquivos dele.

## Tokens

Ficam em `src/styles/_admin-tokens.scss`. Onde o site já tem a cor, o token do admin aponta para `packages/styles/_variables.scss`, que o admin **nunca** altera.

| Token | Valor | Papel |
| :--- | :--- | :--- |
| `$admin-bg` | `#f2f2f2` (`$color-bg-light`) | Fundo da página e do menu |
| `$admin-sheet` | `#ffffff` | Folha: tabela, cartões, campos, modal |
| `$admin-selection` | `#fdeef4` | Fundo da faixa do admin beta (#517) |
| `$admin-ink` | `#0a0a0a` (`$color-bg-dark`) | Fundo do Salvar e do toast |
| `$admin-on-ink` | `#ffffff` | Texto sobre o preto (19,8:1) |
| `$admin-backdrop` | `#1a1a1a` a 45% | Fundo atrás do modal da peça (#379) |
| `$admin-text` | `#1a1a1a` (`$color-text-dark`) | Texto, traço dos botões, do `th` e da barra do pé |
| `$admin-text-muted` | `#5f5f5a` | Texto secundário, rótulos dos grupos do menu |
| `$admin-text-pink` | `#a3134d` | Texto rosa: avisos, links, "Apagar", "Ver site" |
| `$admin-text-ok` | `#1f7a3a` | Estado bom ("R2 conectado") |
| `$admin-ok-bg` | `#e3f2e7` | Fundo da faixa "Pronto." dos Guias (#380) |
| `$admin-border-field` | `#8a8a85` | Borda de campo (>= 3:1 contra o branco) |
| `$admin-divider` / `$admin-divider-soft` | `#c9c9c3` / `#e2e2de` | Divisórias |
| `$admin-accent` | `#e8528a` (`$color-accent`) | Rosa da marca (ver regra abaixo) |
| `$admin-line-ink` | `1.5px` | Espessura do traço em `$admin-text` |
| `$admin-paper-radius` | `2px` | Raio do papel (tabela, cartões, modal, Salvar, toast) |
| `$admin-shadow-paper` / `-sheet` / `-photo` | sombras | Folha (tabela e cartões), modal e miniatura colada |
| `$admin-focus` | `#1a1a1a` | Contorno de 2px do `:focus-visible` |
| `$admin-target` | `44px` | Altura mínima de botões, campos e itens do menu |

### Cor por seção

Cada tela tem a cor do halo da seção correspondente no menu da Home do site (`haloColor` em `apps/web/src/lib/home-nav.ts`): a paleta lavada da Gabi (#702), lida dos tokens `$color-nav-<chave>` de `packages/styles/_variables.scss`. O token tem o sufixo da chave de lá; o `tests/unit/admin-contrast.test.ts` lê os dois arquivos e falha se divergirem.

| Tela | `data-section` | Token | Cor | Texto `#1a1a1a` sobre ela |
| :--- | :--- | :--- | :--- | :--- |
| Acervo (`/admin`) | `archive` | `$admin-section-archive` | `#d5d3e5` (lilás) | 11,83:1 |
| Colagens | `colagens` | `$admin-section-colagens` | `#e8d1e6` (rosa lavado) | 12,18:1 |
| Branding | `branding` | `$admin-section-branding` | `#ae90ba` (roxinho) | 6,21:1 |
| Trabalhos e o case (`/admin/showcase…`) | `trabalhos` | `$admin-section-trabalhos` | `#95b7b7` (verde escuro) | 8,07:1 |
| Música (o `contato` do site) | `music` | `$admin-section-contato` | `#bccacb` (verde clarinho) | 10,32:1 |
| Sobre e contato (o `about` do site) | `site` | `$admin-section-about` | `#ffc6f7` (rosa) | 12,16:1 |
| Limpeza e Métricas (neutro, não vem do site) | `limpeza` | `$admin-section-neutral` | `#c9c9c4` | 10,47:1 |

O `AdminLayout` põe `data-section` no `<body>` a partir da rota (`src/lib/admin-section.ts`), e o `dashboard.scss` define a cor da tela em `--admin-section` (mapa `$admin-sections`). Cada item do menu recebe a cor da sua seção em `--admin-nav-color`, pelo `data-nav` que ele já tem (Métricas usa a da Limpeza). Misturas sobre a folha (`color-mix` em sRGB): linha da tabela em hover 14%, linha aberta ou marcada 38%, barra de seleção em lote 35%; a fita do modal é a cor a 70% de opacidade.

### Adesivo

O efeito do `HaloTitle` do site, em CSS: um anel de 16 sombras sem desfoque em volta do glifo e um desfoque curto por cima (`admin-halo($r)` em `_admin-tokens.scss`). O mixin `admin-sticker` (`dashboard.scss`) põe a cor da seção em `color`, que as sombras sem cor usam, e pinta o glifo com `-webkit-text-fill-color: $admin-text`; assim a cor não se repete 17 vezes em cada adesivo (orçamento de CSS). Halo de 5px nos itens do menu e de 7px no título da tela. Em `forced-colors: active` o halo some e a `color` vira a do sistema; Chromium e Firefox já pintam o glifo nessa cor, e uma regra só, depois do último adesivo do `dashboard.scss`, põe o `-webkit-text-fill-color` em `currentColor` para os navegadores que não o forçarem (no mixin ela sairia uma vez por adesivo e estouraria o orçamento). Quem passar a usar o `admin-sticker` entra na lista dela. A inicial é a PF Pixel Script, peso 400, a 1,1em.

## Tipografia

**Archivo Narrow** (a fonte do site, #351), pesos 400 a 700, em tudo, com os mesmos `@font-face` e `unicode-range` do site: o `src/styles/_typography.scss` do admin só repassa `packages/styles/_typography.scss`. **PF Pixel Script** na inicial dos adesivos. Os `.woff2` (e a licença OFL da Archivo Narrow) são os de `apps/web/public/fonts/`, copiados para `public/fonts/` pelo `scripts/sync-brand-assets.mjs`; nenhuma fonte vem de fora. O `AdminLayout` pré-carrega a Archivo Narrow latin e a PF Pixel Script (`font-display: swap`). Títulos e adesivos com espaçamento de -0,04em a -0,05em (o -5% do site); o corpo, a tabela e os campos ficam sem espaçamento negativo.

Tamanhos: título da tela 3rem, peso 500 (2,3rem em tela estreita); itens do menu 1,35rem (1,15rem em tela estreita); título do modal 1,6rem; tabela, botões, filtros e rótulos de campo 0,95rem; linha de explicação do quadro 1rem.

## Escala de espaço

Múltiplos de 4px: `$admin-space-1` a `$admin-space-6` = 4, 8, 12, 16, 24 e 32px. Raio dos campos `$admin-radius` (6px); papel `$admin-paper-radius` (2px); botões, busca e filtros em pílula (999px).

## Regras

- **Rosa da marca só como estrela e marcação.** `$admin-accent` é a estrela "★" antes do texto do Salvar (rosa sobre o preto, 5,66:1; decorativa, fora do nome acessível), a cor da caixa de seleção da tabela e o anel do passo atual dos Guias (#380, pedido pela issue). Fora da estrela do Salvar, nunca é cor de texto.
- **Texto rosa sobre fundo claro é sempre `#a3134d`** (`$admin-text-pink`, >= 7:1 sobre o branco).
- **Salvar preto**: fundo `$admin-ink`, texto branco, raio de 2px, a estrela rosa antes do texto, como o botão "contato.exe" do site. Desabilitado, a opacidade de sempre.
- **Item ativo do menu não depende só da cor:** bold, a estrela preta do site (`/images/estrela.png`, 16 × 15px) à esquerda, o rótulo girado -2deg e `aria-current="page"`. O hover levanta o rótulo 2px, sem transição com `prefers-reduced-motion: reduce`; o item ativo não levanta (fica girado e parado, como no protótipo aprovado: ele já é a tela aberta).
- Botões, busca e filtros: pílula com traço de 1,5px em `$admin-text`, o texto centrado na altura também no `<label>` que faz de botão ("Enviar faixa", `align-content: center`); Apagar com o traço em `$admin-text-pink`. Filtro ativo do Acervo: fundo na cor da seção, e a contagem herda a cor do texto.
- Nenhum par texto/fundo abaixo de 4,5:1. O teste `tests/unit/admin-contrast.test.ts` mede cada cor de texto das folhas que o admin carrega (achadas pelas importações a partir das páginas, sem lista fixa, com SCSS aninhado resolvido; #403) contra o fundo em que ela pode cair (`background` ou `background-color`), o texto herdado sobre um bloco que só define o fundo, o texto sobre cada cor de seção e sobre as misturas, e reprova cor literal (hex, `rgb`) fora do arquivo de tokens. Na linha marcada, o id da peça e o "—" herdam a cor do texto: o cinza secundário não passava sobre o antigo azul do Acervo (4,28:1); com a paleta lavada (#702) o mais justo é o roxinho do Branding (4,53:1), e a regra fica como folga.
- **Envio de arquivo pelo teclado** (#466): o `<input type="file">` fica visível dentro do rótulo (os modais) ou, quando o rótulo é o botão ("Enviar faixa"), com `.visually-hidden`, que continua na ordem do Tab; o contorno do foco passa para o rótulo (`label:has(> .visually-hidden:focus-visible)`). Nunca `display: none` nem `hidden` num campo de arquivo: `tests/unit/file-input-keyboard.test.ts` reprova.
- **Classes dos campos** (#487): os campos que aparecem em qualquer tela (rótulo, dica, grupo de idiomas e idioma, de `localizedInputs`/`localizedTextareas` em `src/lib/board-ui.ts`) usam `edit-form__label`, `__hint`, `__locales` e `__locale`, no modal e em Sobre e contato; `dialog-form__*` fica só para o que existe só no modal (contagem, prévia, áudio, link, alts de mídia e o próprio `.dialog-form`). `tests/unit/legacy-board-layout.test.ts` reprova o prefixo antigo nos campos comuns.
- **`:has()` sempre em regra própria:** navegador sem `:has()` descarta a lista inteira, e o minificador funde regras vizinhas com as mesmas declarações. `tests/unit/admin-css-has.test.ts` compila e minifica a folha como o build e reprova lista que mistura `:has()` com seletor sem ele.
- Link que abre em nova aba leva o ícone SVG inline de seta diagonal (nunca o caractere ↗, que alguns sistemas desenham como emoji) e diz isso ao leitor de tela.
- Sem biblioteca de componentes, framework CSS ou pacote de ícones, e nenhuma fonte além da Archivo Narrow e da PF Pixel Script.
- Uma folha de entrada só: o `AdminLayout` importa o `dashboard.scss`, que traz a base (`admin-global.scss`, por `@use`) e as folhas da tabela e do modal (`meta.load-css`). Cada folha de entrada repetiria os `@font-face` do `additionalData`.

## Papel e fita

- Caixa da tabela e cartões de Sobre e contato: sem borda, raio de 2px e a sombra de papel (`$admin-shadow-paper`).
- Cabeçalho da tabela (`th`): caixa alta, 0,72rem, `letter-spacing: 0.04em`, linha de baixo de 1,5px em `$admin-text`. Barra do pé com a linha de cima igual.
- Miniaturas como fotos coladas: sem raio, borda branca de 2px e sombra curta, giradas -3deg nas linhas ímpares e 2deg nas pares.
- Modal: sem borda, raio de 2px, sombra de folha (`$admin-shadow-sheet`) e a **fita adesiva** (120 × 28px, cor da seção a 70%, centrada no topo, 8px acima da borda, girada -3deg, `pointer-events: none`). A rolagem fica no `admin-dialog__body`, e o `<dialog>` tem `overflow: visible`, para a fita não ser cortada. O título do modal e o `h2` dos cartões levam a inicial pixelada.
- Toast: fundo `$admin-ink`, texto branco, raio de 2px, sem borda. A cor é a mesma no sucesso e no erro; o `showToast` recebe o estado (`success` | `error`, #403) e o põe só em `data-state`. A região viva é `role="status" aria-live="polite"` desde o carregamento e não muda por mensagem: o VoiceOver e o JAWS guardam a politeness de quando registraram a região.
- Cabeçalho do quadro sem a linha de baixo; o `<h1>` é o adesivo grande.

## Aviso do admin beta (#517)

No admin beta (preview do Pages, `*.gabi-archive-admin.pages.dev` fora do host de produção) uma faixa no topo diz "Admin beta: as mudanças valem para o site oficial.": texto rosa (`$admin-text-pink`) em bold sobre `$admin-selection`, `role="status"`, no fluxo (não cobre nada). A altura dela sai dos `100dvh` da casca e do quadro (`--admin-notice-h`), para a barra do pé continuar na tela. Em produção, no local e nos E2E ela não aparece. Detecção pelo host em `src/lib/admin-env.ts`.

## Menu

No alto, o logo "Gabi" de pérolas do site (`/images/gabi-perolas-336.webp`, o derivado de 336px do `gabi-perolas.png`, copiado pelo sync) com 132px de largura (96px em tela estreita); o link continua com o nome acessível "gabi.archive" (texto visualmente escondido, imagem com `alt=""`). Todos os itens são adesivos na cor da sua seção, com a inicial num `<span>` próprio (`::first-letter` não vale dentro do flex do link), a 6px um do outro (o espaço do protótipo aprovado, fora da escala de 4px). Em tela estreita (<= 768px), os itens de cada grupo ficam em linha, com quebra. As listas levam `role="list"`: o Safari tira o papel de lista do `ul` com `list-style: none` (#403).

Três grupos, com rótulo em caixa alta, 11px, `letter-spacing: 0.06em`, em `$admin-text-muted`:

- **Conteúdo:** Acervo, Colagens, Branding, Trabalhos, Música
- **Página:** Sobre e contato
- **Manutenção:** Limpeza, Métricas (escondido até a URL chegar, #162; o `hidden` fica no `<li>`, para a lista não contar um item vazio, #403)

"Ver site" fica no pé do menu, em `$admin-text-pink`.

## Acervo (#379)

Uma vista só, a **Tabela** (a Grade saiu, decisão do dono de 12/11/2026): caixa de seleção, Nº, Peça (miniatura 36 × 48, título e id), Data e Cliente, dentro de uma caixa com rolagem horizontal própria. Acima dela, os filtros do que falta (Todas, Sem data, Sem cliente, Sem inglês), com a contagem do catálogo carregado, e a barra de seleção em lote, que só aparece com alguma linha marcada. No pé, a barra fixa com o R2 e as alterações não salvas.

Clicar numa linha abre a peça num **modal** (`<dialog>` com `showModal()`): no alto, Posição, ↑ ↓ e Apagar; depois a prévia e os campos; embaixo, Anterior, Próxima e Concluir. Fecha com Esc, com o X ou clicando fora, e o foco volta para a linha. O toast do Acervo é um popover, para ficar acima do modal. Lógica pura em `src/lib/archive-table.ts`.

**Modal e tabela são componentes do admin**, para as outras telas usarem o mesmo padrão (comentário do dono de 13/11 na #379):

- `@ui/AdminDialog/AdminDialog.astro` (o `<dialog>`, com `aria-modal` e `aria-labelledby`; conteúdo pelo slot) + `@lib/admin-dialog` (`bindAdminDialog` abre e fecha, no X, no Concluir, no Esc e no clique no fundo, e avisa o quadro para devolver o foco; `dialogHeadMarkup` e `dialogNavMarkup` montam o cabeçalho e o rodapé).
- `@lib/admin-dialog` também traz `dialogOrderMarkup` (Posição N de M, ↑ ↓ e Apagar; o estilo `.admin-dialog__order` fica em `AdminDialog.styles.scss`).
- Os estilos de `DataTable` e `AdminDialog` são carregados pelo `src/styles/dashboard.scss` (`meta.load-css`), não pelo `.astro` de cada um: o `additionalData` repetiria os `@font-face` em cada folha.
- `@ui/DataTable/DataTable.astro` (a caixa com rolagem horizontal, focável) + `@lib/data-table` (`dataTableMarkup`: `<caption>`, `<th scope="col">` e a linha de vazio; e a lógica comum dos quadros em tabela: `countListChanges`, `saveLabel`, `unsavedLabel`, `positionLabel`, `neighborId`). As classes `data-table__row`, `__check`, `__num`, `__missing`, `__none` e a coluna Peça (`__piece`, `__thumb`, `__name`, `__id`; `__thumb--contain` mostra a peça inteira, `__thumb--wide` é a miniatura 80 × 50 do hover) valem para qualquer tabela. O `pieceCellMarkup` recebe a variante da miniatura e a linha de baixo (o id, por padrão); sem miniatura, a célula fica só com o texto (Faixa da Música).
- `@lib/table-board` liga o que os quadros em tabela fazem igual no DOM (#464): o aviso de ponta de Anterior/Próxima diz o substantivo do quadro (`stepInDialog`: peça, projeto ou faixa); e `bindBrokenImageFallback` troca a imagem quebrada da tabela e do modal por "Falha ao carregar".
- O quadro em tabela usa `board--table`, `board__main` (a coluna da tabela) e `board__statusbar` (a barra fixa do pé, com o R2 e as alterações), e o toast em popover (`popover="manual"`), que o `showToast` sobe acima do modal.

## Guias (#380, #381)

No Acervo, em Trabalhos e em Branding (`AdminLayout` com `guides`). O botão "Guias" é a pílula dos botões (`board__btn`), fixa no pé do menu, acima de "Ver site", com o selo das pendências (sem data + sem inglês, as contagens dos filtros) no preto do Salvar. Aberto, o cartão (folha sem borda, raio do papel, sombra dos cartões) ocupa o lugar dos links do menu; em tela estreita, flutua no canto de baixo. Com um guia ativo e o modal aberto, o cartão sobe para a camada de cima (popover), no mesmo lugar, **só** quando cabe inteiro na altura da tela (lá ele é inerte e não rola), o retângulo dele não cruza o do `<dialog>` e o navegador tem a Popover API (uma regra só, por geometria, sem breakpoint: o modal de 560px centrado cruza o cartão do menu abaixo de ~992px de largura, como no tablet em retrato e no celular deitado). Quando não sobe, o cartão fica atrás do fundo e o passo aparece na **faixa do modal**: o `<p class="guide-live">` no alto do modal, em bold, com "Passo N de M: o que fazer", do qual o JS tira o `.visually-hidden`. Ela fica grudada no topo da área que rola (`position: sticky`, fundo da folha, `z-index: 1`, para o botão desabilitado que rola por baixo não pintar por cima; a fita adesiva do modal tem `z-index: 2` e continua por cima dela), e essa área ganha `scroll-padding-top` com a altura dela, para o campo focado não ficar escondido. Em tela estreita, o cartão fixo no rodapé ganha um espaço do mesmo tamanho no fim da página (`--guide-pad`, medido no JS), para as últimas peças e a barra do pé não ficarem só atrás dele. A faixa é também a região viva do passo com o modal aberto (o resto da página fica inerte); com o modal fechado, a região viva é a do menu, fora do cartão. O cartão é medido de novo a cada mudança de tamanho da janela (um quadro por vez). Passo feito: marcador verde com ✓; passo atual: número em `$admin-text-pink`, texto em bold e `aria-current="step"`. O controle do passo atual recebe `box-shadow: 0 0 0 3px $admin-accent` (o foco é `outline` e continua visível); a regra fica no fim do `dashboard.scss`, depois das folhas da tabela e do modal. Cartão montado com nós do DOM, sem HTML cru; nada é guardado. O cartão não sabe de que quadro é: cada quadro passa um `GuideKit` (tarefas, máquina de passos, seletores dos alvos, o `<dialog>` e os textos) a `mountGuide`, em `src/lib/guide-ui.ts`. Lógica pura do Acervo em `src/lib/archive-guide.ts`.

Em Trabalhos e Branding (#381) há uma tarefa só, "Publicar um trabalho novo" (`src/lib/directory-guide.ts`), sem selo de pendências: Novo projeto, fundo de hover, título PT, slug (escrito: o `projeto-…` gerado não conta, porque depois do envio do hover ele não acompanha o título; livre nesta lista e na outra), a página do projeto (opcional: conta com uma mídia ou um texto, ou com o botão "Pular" do cartão, que só vale com o modal fechado), salvar e "Ver no site". Esse último conta ao clicar no link marcado, que abre o site numa aba nova para o guia terminar no admin.

## Colagens (#411)

Mesmo padrão do Acervo, sem filtros nem seleção em lote: tabela com Nº e Peça (miniatura com `object-fit: contain`, título e id) e, no modal, a prévia, "Enviar arquivo" (peça sem arquivo) ou "Trocar arquivo", o Título e a dica de que a posição no palco se ajusta arrastando na página /colagens. "Nova peça" cria a peça e já abre o modal. Markup puro e ligação em `src/lib/colagens-board.ts`.

## Branding e Trabalhos (#412)

Mesmo padrão do Acervo, sem filtros nem seleção em lote (a prancheta "Admin escolhido" não tem caixa nessa tabela; apagar é pelo modal): tabela com Nº, Projeto (hover 80 × 50, título e `/showcase/<slug>`), Página do projeto ("11 imagens e 1 texto"; "só o hover" quando vazia) e Título em inglês ("Feito" ou "Usa o PT"). "Novo projeto" cria o projeto e já abre o modal. Anterior e Próxima abrem o projeto como a linha: sem alteração na aba, o case é relido do R2 (#464).

O modal é o largo (`AdminDialog` com a classe `admin-dialog--wide`, até 880px). Em cima, duas colunas (`project-dialog__top`, uma embaixo da outra em tela estreita): à esquerda a prévia do hover, a explicação "o visual que aparece ao passar o mouse na listagem" e "Trocar fundo de hover"; à direita Título PT, Título EN (placeholder "Usa o título PT") e "Endereço da página (slug)". Embaixo, na largura toda, a seção "Página do projeto" (`project-page`): a lista numerada dos itens na ordem da página, com miniatura de 120 × 80 para imagem ou vídeo e os campos PT/EN para texto, cada item com ↑ ↓ e Remover, e os botões "Adicionar imagem ou vídeo" e "Adicionar texto". Markup puro em `src/lib/directory-board.ts` e `src/lib/showcase-items.ts`; o aviso "Falha ao carregar" da imagem quebrada é o `bindBrokenImageFallback` de `src/lib/table-board.ts`, comum aos quadros em tabela.

## Música (#413)

Mesmo padrão do Acervo, sem busca, filtros nem seleção em lote. No cabeçalho, o seletor "Reprodução" (Playlist em loop, Aleatória, Uma faixa em loop; trocar o modo conta como alteração), "Enviar faixa" e Salvar. Tabela com Nº, Faixa (título e artista, sem miniatura; "toca sozinha" na primeira no modo de uma faixa), Duração (m:ss, `tabular-nums`, à direita) e Crédito ("Sem crédito" quando vazio). No modal: Posição, ↑ ↓ e "Tirar faixa"; o player da faixa; Título, Artista e Crédito / licença; a duração e a chave; e "Trocar arquivo". Tirar ou trocar uma faixa apaga o arquivo antigo do bucket depois do save, como antes. Markup puro e ligação em `src/lib/music-board.ts`.

## Sobre e contato (#414)

Um documento só, **sem** tabela nem modal: uma coluna de cartões brancos (`site-form__section`), de até 760px, um por seção, na ordem Manifesto, Trajetória, Clientes e branding, Rodapé, Contato (com "Outros sites") e SEO, cada um com o título (h2) e, quando ajuda, uma linha de explicação. PT e EN lado a lado nos campos largos (Manifesto, Rodapé e SEO) e o PT em cima do EN nos estreitos (as colunas da Trajetória e a grade de Clientes e branding), em qualquer largura (decisão do dono, #467). Trajetória: um cargo por linha, com Onde / Período / Função. Clientes e branding: grade de campos (`site-form__list`, ~240px de mínimo), cada um com o X de tirar (`board__btn--icon`, o botão só com ícone dos estilos comuns de botão, com `aria-label`), e "Adicionar cliente" / "Adicionar branding" no fim. Salvar no cabeçalho, com a contagem de alterações (`siteChangeCount`: um por campo mudado, um por item de lista que entrou, saiu, mudou ou trocou de posição, como na troca de texto entre dois clientes, #467; a base é o `siteChangeKeys` do documento salvo, guardado no load e no save); no pé, a barra fixa dos quadros em tabela (`board__main` + `board__statusbar`, com o R2), numa coluna presa à largura da tela (`board--doc`). O toast é o popover dos outros quadros. Markup puro e ligação em `src/lib/site-board.ts`.
