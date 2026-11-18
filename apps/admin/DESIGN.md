# Design do admin — "Mesa de luz"

Base visual do painel de mídia (`apps/admin`), escolhida pelo dono em 12/11/2026: a direção 01 "Mesa de luz", misturada com a 02 "Planilha" (#378). O quadro novo do Acervo é a #379 e os Guias, a #380.

## Modo

**Contido.** É um painel de trabalho, não uma vitrine: fundo claro e neutro, uma folha branca para o que se edita, nenhuma animação além do toast. A marca aparece em poucos pontos, e cada um tem um papel. O site público (`apps/web`) tem a própria linguagem; o admin só lê os tokens dele.

## Tokens

Ficam em `src/styles/_admin-tokens.scss`. Onde o site já tem a cor, o token do admin aponta para `packages/styles/_variables.scss`, que o admin **nunca** altera.

| Token | Valor | Papel |
| :--- | :--- | :--- |
| `$admin-bg` | `#f2f2f2` (`$color-bg-light`) | Fundo da página e do menu |
| `$admin-sheet` | `#ffffff` | Folha: ficha, cards, campos, seções, toast |
| `$admin-selection` | `#fdeef4` | Fundo da barra de seleção em lote do Acervo e da faixa do admin beta (#517) |
| `$admin-row-selected` | `#fbe7ef` | Linha aberta no modal ou marcada na Tabela do Acervo (#379) |
| `$admin-backdrop` | `#1a1a1a` a 45% | Fundo atrás do modal da peça (#379) |
| `$admin-text` | `#1a1a1a` (`$color-text-dark`) | Texto |
| `$admin-text-muted` | `#5f5f5a` | Texto secundário, rótulos dos grupos do menu |
| `$admin-text-pink` | `#a3134d` | Texto rosa: avisos, links, "Apagar", "Ver site" |
| `$admin-text-ok` | `#1f7a3a` | Estado bom ("R2 conectado") |
| `$admin-border-field` | `#8a8a85` | Borda de campo e botão (>= 3:1 contra o branco) |
| `$admin-divider` / `$admin-divider-soft` | `#c9c9c3` / `#e2e2de` | Divisórias |
| `$admin-accent` | `#e8528a` (`$color-accent`) | Rosa da marca (ver regra abaixo) |
| `$admin-on-accent` | `#1a1a1a` | Texto sobre o rosa da marca (Salvar, 4,98:1, #372) |
| `$admin-focus` | `#1a1a1a` | Contorno de 2px do `:focus-visible` |
| `$admin-target` | `44px` | Altura mínima de botões, campos e itens do menu |

Fonte: Aptos (`$font-body`), regular 400 e bold 700. Títulos também em Aptos bold. O site usa a Archivo Narrow (#351); o admin fica na Aptos, com os tokens de família em `src/styles/_typography.scss` e os arquivos em `fonts/`.

## Escala de espaço

Múltiplos de 4px: `$admin-space-1` a `$admin-space-6` = 4, 8, 12, 16, 24 e 32px. Raio padrão `$admin-radius` (6px).

## Regras

- **Rosa da marca só em seleção, item ativo e Salvar.** `$admin-accent` é o quadradinho de 8 × 8 px do item ativo do menu, a borda do card selecionado e o fundo do botão Salvar. Nunca é cor de texto.
- **Texto rosa é sempre `#a3134d`** (`$admin-text-pink`, >= 7:1 sobre o branco).
- Nenhum par texto/fundo abaixo de 4,5:1. O teste `tests/unit/admin-contrast.test.ts` mede cada `color` das folhas do admin contra o fundo em que ela pode cair e reprova cor literal (hex, `rgb`) fora do arquivo de tokens.
- Item ativo do menu: bold, o quadradinho rosa e `aria-current="page"`, sem fundo colorido.
- Link que abre em nova aba leva o ícone SVG inline de seta diagonal (nunca o caractere ↗, que alguns sistemas desenham como emoji) e diz isso ao leitor de tela.
- Sem biblioteca de componentes, framework CSS, outra fonte ou pacote de ícones.

## Aviso do admin beta (#517)

No admin beta (preview do Pages, `*.gabi-archive-admin.pages.dev` fora do host de produção) uma faixa no topo diz "Admin beta: as mudanças valem para o site oficial.": texto rosa (`$admin-text-pink`) em bold sobre `$admin-selection`, `role="status"`, no fluxo (não cobre nada). A altura dela sai dos `100dvh` da casca e do quadro (`--admin-notice-h`), para a barra do pé continuar na tela. Em produção, no local e nos E2E ela não aparece. Detecção pelo host em `src/lib/admin-env.ts`.

## Menu

Três grupos, com rótulo de 12px em `$admin-text-muted`:

- **Conteúdo:** Acervo, Colagens, Branding, Trabalhos, Música
- **Página:** Sobre e contato
- **Manutenção:** Limpeza, Métricas (escondido até a URL chegar, #162)

"Ver site" fica no pé do menu.

## Acervo (#379)

Uma vista só, a **Tabela** (a Grade saiu, decisão do dono de 12/11/2026): caixa de seleção, Nº, Peça (miniatura 36 × 48, título e id), Data e Cliente, dentro de uma caixa com rolagem horizontal própria. Acima dela, os filtros do que falta (Todas, Sem data, Sem cliente, Sem inglês), com a contagem do catálogo carregado, e a barra de seleção em lote, que só aparece com alguma linha marcada. No pé, a barra fixa com o R2 e as alterações não salvas.

Clicar numa linha abre a peça num **modal** (`<dialog>` com `showModal()`): no alto, Posição, ↑ ↓ e Apagar; depois a prévia e os campos; embaixo, Anterior, Próxima e Concluir. Fecha com Esc, com o X ou clicando fora, e o foco volta para a linha. O toast do Acervo é um popover, para ficar acima do modal. Lógica pura em `src/lib/archive-table.ts`.

**Modal e tabela são componentes do admin**, para as outras telas usarem o mesmo padrão (comentário do dono de 13/11 na #379):

- `@ui/AdminDialog/AdminDialog.astro` (o `<dialog>`, com `aria-modal` e `aria-labelledby`; conteúdo pelo slot) + `@lib/admin-dialog` (`bindAdminDialog` abre e fecha, no X, no Concluir, no Esc e no clique no fundo, e avisa o quadro para devolver o foco; `dialogHeadMarkup` e `dialogNavMarkup` montam o cabeçalho e o rodapé).
- `@lib/admin-dialog` também traz `dialogOrderMarkup` (Posição N de M, ↑ ↓ e Apagar; o estilo `.admin-dialog__order` fica em `AdminDialog.styles.scss`).
- Os estilos de `DataTable` e `AdminDialog` são carregados pelo `src/styles/dashboard.scss` (`meta.load-css`), não pelo `.astro` de cada um: o `additionalData` repetiria os `@font-face` em cada folha.
- `@ui/DataTable/DataTable.astro` (a caixa com rolagem horizontal, focável) + `@lib/data-table` (`dataTableMarkup`: `<caption>`, `<th scope="col">` e a linha de vazio; e a lógica comum dos quadros em tabela: `countListChanges`, `saveLabel`, `unsavedLabel`, `positionLabel`, `neighborId`). As classes `data-table__row`, `__check`, `__num`, `__missing`, `__none` e a coluna Peça (`__piece`, `__thumb`, `__name`, `__id`; `__thumb--contain` mostra a peça inteira, `__thumb--wide` é a miniatura 80 × 50 do hover) valem para qualquer tabela. O `pieceCellMarkup` recebe a variante da miniatura e a linha de baixo (o id, por padrão); sem miniatura, a célula fica só com o texto (Faixa da Música).
- O quadro em tabela usa `board--table`, `board__main` (a coluna da tabela) e `board__statusbar` (a barra fixa do pé, com o R2 e as alterações), e o toast em popover (`popover="manual"`), que o `showToast` sobe acima do modal.

## Colagens (#411)

Mesmo padrão do Acervo, sem filtros nem seleção em lote: tabela com Nº e Peça (miniatura com `object-fit: contain`, título e id) e, no modal, a prévia, "Enviar arquivo" (peça sem arquivo) ou "Trocar arquivo", o Título e a dica de que a posição no palco se ajusta arrastando na página /colagens. "Nova peça" cria a peça e já abre o modal. Markup puro e ligação em `src/lib/colagens-board.ts`.

## Branding e Trabalhos (#412)

Mesmo padrão do Acervo, sem filtros nem seleção em lote (a prancheta "Admin escolhido" não tem caixa nessa tabela; apagar é pelo modal): tabela com Nº, Projeto (hover 80 × 50, título e `/showcase/<slug>`), Página do projeto ("11 imagens e 1 texto"; "só o hover" quando vazia) e Título em inglês ("Feito" ou "Usa o PT"). "Novo projeto" cria o projeto e já abre o modal.

O modal é o largo (`AdminDialog` com a classe `admin-dialog--wide`, até 880px). Em cima, duas colunas (`project-dialog__top`, uma embaixo da outra em tela estreita): à esquerda a prévia do hover, a explicação "o visual que aparece ao passar o mouse na listagem" e "Trocar fundo de hover"; à direita Título PT, Título EN (placeholder "Usa o título PT") e "Endereço da página (slug)". Embaixo, na largura toda, a seção "Página do projeto" (`project-page`): a lista numerada dos itens na ordem da página, com miniatura de 120 × 80 para imagem ou vídeo e os campos PT/EN para texto, cada item com ↑ ↓ e Remover, e os botões "Adicionar imagem ou vídeo" e "Adicionar texto". Markup puro em `src/lib/directory-board.ts` e `src/lib/showcase-items.ts`; o aviso "Falha ao carregar" da imagem quebrada é o `bindBrokenImageFallback` de `src/lib/table-board.ts`, comum aos quadros em tabela.

## Música (#413)

Mesmo padrão do Acervo, sem busca, filtros nem seleção em lote. No cabeçalho, o seletor "Reprodução" (Playlist em loop, Aleatória, Uma faixa em loop; trocar o modo conta como alteração), "Enviar faixa" e Salvar. Tabela com Nº, Faixa (título e artista, sem miniatura; "toca sozinha" na primeira no modo de uma faixa), Duração (m:ss, `tabular-nums`, à direita) e Crédito ("Sem crédito" quando vazio). No modal: Posição, ↑ ↓ e "Tirar faixa"; o player da faixa; Título, Artista e Crédito / licença; a duração e a chave; e "Trocar arquivo". Tirar ou trocar uma faixa apaga o arquivo antigo do bucket depois do save, como antes. Markup puro e ligação em `src/lib/music-board.ts`.

## Sobre e contato (#414)

Um documento só, **sem** tabela nem modal: uma coluna de cartões brancos (`site-form__section`), de até 760px, um por seção, na ordem Manifesto, Trajetória, Clientes e branding, Rodapé, Contato (com "Outros sites") e SEO, cada um com o título (h2) e, quando ajuda, uma linha de explicação. PT e EN lado a lado em todos os campos. Trajetória: um cargo por linha, com Onde / Período / Função (o EN embaixo do PT em cada coluna). Clientes e branding: grade de campos (`site-form__list`, ~240px de mínimo), cada um com o X de tirar (`board__btn--icon`, com `aria-label`), e "Adicionar cliente" / "Adicionar branding" no fim. Salvar no cabeçalho, com a contagem de alterações (`siteChangeCount`: um por campo mudado, um por item de lista que entrou, saiu ou mudou); no pé, a barra fixa dos quadros em tabela (`board__main` + `board__statusbar`, com o R2), numa coluna presa à largura da tela (`board--doc`). O toast é o popover dos outros quadros. Markup puro e ligação em `src/lib/site-board.ts`.
