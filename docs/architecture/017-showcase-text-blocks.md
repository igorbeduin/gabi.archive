# ADR 017: blocos de texto do case como itens da lista `media`

**Status:** aceita pelo dono (12/11/2026, comentário na #348) · Issue: #348 · Relacionadas: ADR 005 (contrato do Showcase), ADR 010 (banco de mídia no R2), ADR 013 (campos traduzíveis), #357 (seções do GSAP), #38 e #344 (os textos reais)

> **Superseded em parte pelo [ADR 019](./019-showcase-rolagem-continua.md) (03/12/2026):** no site, o bloco de texto deixa de ser uma seção própria do Showcase navegada pelo GSAP e vira um item da coluna de rolagem contínua, com a altura do próprio texto, sobre o fundo da página. Deixam de valer, na Decisão, "cada bloco de texto é uma seção própria" e o resto sobre as seções do GSAP (caixa rolável, `justify-content: safe center`, o `Observer` cancelando a roda e o toque, o fundo `#f3f3f3`), e as Atualizações da #370, da #371 e da #477 inteiras (`showcase-text-scroll.ts` foi apagado). O contrato de dados, o admin, o ingest, a #369 e a #385 continuam valendo.

## Contexto

No Figma, toda página de case tem texto visível entre as mídias: capa → texto → demais mídias na maioria dos cases; A Leste com três blocos intercalados; S2 Studio com um texto e uma ficha técnica com título próprio. O contrato do Showcase (ADR 005, lido do R2 pelo ADR 010) só tinha um `description`, sem posição na página, e ele ia só para o SEO: a página do case não mostrava texto nenhum.

## Opções Consideradas

| Opção | Prós | Contras | Veredito |
| :--- | :--- | :--- | :--- |
| **Item `{ type: 'text', title?, text }` na lista `media`** | A ordem da lista já é a ordem da página; A Leste e a ficha técnica são só mais itens; reordenar no admin move texto e mídia juntos | Quem lê `media` precisa separar texto de mídia | **Escolhida** |
| `description` depois da primeira mídia + `textBlocks: [{ after: <índice>, text }]` | Separa SEO de conteúdo | O índice quebra quando a Gabi reordena mídias no admin | Rejeitada |
| Só `description` depois da capa | Nenhum campo novo | A Leste perde dois blocos; a ficha técnica vira parágrafo; diverge do Figma | Rejeitada |

## Decisão

- `ShowcaseCaseSchema.media` passa a ser uma lista de `ShowcaseItem`: a mídia de antes (`image`, `video`, `gif`) **ou** `ShowcaseTextItem` = `{ type: 'text', title?: LocalizedText, text: LocalizedText }` (`packages/catalog/src/schemas.ts`). Documentos sem itens de texto continuam válidos; `npm run db:check` aceita os dois.
- `title` e `text` são traduzíveis (ADR 013): entram em `SHOWCASE_LOCALIZED_PATHS`, então `localizeDocument` e o `db:migrate-locales` os tratam como os outros campos.
- `description` continua existindo **só para o SEO**.
- Quem precisa só das mídias filtra com `isShowcaseMedia` (chaves no bucket, `mediaObjectKeys`, `db:check`, imagem de compartilhamento).
- **Site:** cada bloco de texto é uma seção própria do Showcase, entre as mídias (as seções do GSAP continuam, #357), com `prefers-reduced-motion` caindo na rolagem nativa como antes. Visual do Figma: caixa de 1400 px numa tela de 1920 (`$showcase-text-width`), a ~253 px da esquerda (`$showcase-text-left`), texto alinhado à esquerda sobre `#f3f3f3` (`$color-showcase-text-bg`). Linha em branco separa parágrafos; o texto é escapado pelo Astro, nunca vira HTML (invariante 5). Bloco sem texto nem título não vira seção.
- **Admin:** a board do case cria, edita (título e texto, PT e EN), reordena (↑/↓, junto com as mídias) e apaga blocos de texto.
- **Ingest:** os blocos vêm do admin, não das pastas. O `db:ingest` os devolve depois da mesma chave (`src`) que os precedia; como as chaves do ingest são posicionais (`showcase/<slug>-NN`), isso é a mesma posição, não necessariamente a mesma imagem, quando a pasta muda de ordem. Bloco cuja chave saiu vai para o fim (`withSavedTexts`).

## Consequências

- Todo código novo que percorre `media` tem de tratar o item de texto (o TypeScript obriga: `src` e `alt` só existem na mídia).
- Os textos reais chegam pelo admin (#38, #344); o mirror `packages/catalog/db/` só tem texto de fixture, em `showcase/a-leste.json` e, com um texto maior que a tela (#370), em `showcase/fylhas-do-dragao.json`.
- Texto maior que a tela começa no topo da caixa (`justify-content: safe center`). Com animação, o `Observer` cancela a roda e o toque na janela inteira; desde a #370, o gesto que começa na seção de texto ativa e ainda pode rolar a caixa naquela direção a rola (`apps/web/src/lib/showcase-text-scroll.ts`, ouvindo antes do `Observer`, que ignora o evento), e só o gesto seguinte, com o texto no fim (ou no início, subindo), troca de seção.

## Atualização (13/11/2026, #369)

`title` e `text` do bloco de texto têm limite de caracteres em cada idioma: `SHOWCASE_TEXT_TITLE_MAX_LENGTH` = 120 e `SHOWCASE_TEXT_MAX_LENGTH` = 3000, em `packages/catalog/src/schemas.ts` (decisão do dono de 12/11/2026, com folga sobre o maior texto real). O schema é a única fonte dos números, então o limite vale em todo lugar que lê o case por `parseShowcaseCase`: no admin, cujos campos do bloco têm o `maxlength` igual, e na Function do PUT do case (`apps/admin/functions/api/showcase/[slug].ts`), que recusa o documento acima do limite. Na leitura (`packages/catalog/src/db-client.ts`), um case acima do limite no R2 vira `DbDocumentInvalidError`: a página dele responde o 503 controlado de "fora do ar por um instante", com `no-store`, e o log diz o documento e o campo, sem o valor (#475); o admin não o abre. Por isso a escrita é barrada antes, no admin e no PUT. Motivo: um texto sem limite custa CPU no Worker de forma linear (o `split` dos parágrafos e o escape do Astro).

## Atualização (13/11/2026, #385)

A descrição de SEO do case (`meta description`, Open Graph, Twitter e JSON-LD) passa a ser gerada por `showcaseSeoDescription` (`packages/catalog/src/showcase-description.ts`, decisão do dono de 12/11/2026): a primeira frase do primeiro bloco de texto, cortada em ~160 caracteres no fim de uma palavra. Sem bloco de texto com texto (o bloco vazio é pulado), vale o `description` do case, exceto o texto provisório ("conteúdo editorial pendente"); sem nenhum dos dois, a descrição padrão do site. O `description` continua no contrato só como esse plano B: não há campo para ele no admin.

## Atualização (19/11/2026, #371)

Com animação, o Showcase também navega pelo teclado. O aceite do dono (triagem de 12/11/2026) fixou as teclas, com o foco no próprio `.showcase-layout` (`tabindex="0"`): seta para baixo/direita, PageDown e espaço avançam; seta para cima/esquerda, PageUp e Shift+espaço voltam. Fixou também que nada muda com `prefers-reduced-motion` (as seções empilhadas rolam de forma nativa) e pediu um E2E de teclado que chega ao bloco de texto depois da primeira seção.

O resto são escolhas da implementação, não do dono:

- O texto rola antes, como a roda da #370: na seção de texto ativa, a tecla rola a caixa (40 px nas setas, 87,5% da caixa em página e espaço) e só troca de seção com o texto no fim (ou no início).
- A repetição de uma tecla segurada só rola, nunca troca de seção.
- Durante a animação entre seções, as teclas não fazem nada (o default segue cancelado): senão a tecla segurada rolaria o texto da seção que ainda está entrando.
- Alt, Ctrl e Meta, Shift fora do espaço e o foco num controle dentro da raiz deixam a tecla com o navegador.
- O foco fica na raiz, e a seção nova é a única visível (as outras ficam com `visibility: hidden`, fora da árvore de acessibilidade).

## Atualização (21/11/2026, #477)

Refinamentos do gesto no texto longo da #370 (`apps/web/src/lib/showcase-text-scroll.ts`), com a opção (a) da triagem do dono (18/11/2026) para a rolagem:

- **Rolagem nativa:** a roda e o toque sobre a caixa ficam com o navegador (sem `preventDefault`), com a rolagem suave da roda e a inércia do toque; o `Observer` só ignora o evento (`ignoreCheck`). Com o `Observer` ligado (`data-showcase-bound`), a caixa tem `overscroll-behavior: contain`; com movimento reduzido nada muda. Continuam rolando à mão o arrasto do mouse (o navegador não rola por ele) e o gesto nas margens da seção de texto, fora da caixa. O teclado segue como na #371.
- **Zona morta:** o dono do gesto (a caixa ou o `Observer`) só se decide depois de 8 px somados (`GESTURE_DEAD_ZONE_PX`, também o `dragMinimum` do `Observer`); um tremor de 1 px na direção contrária no início ou no fim do texto não troca mais de seção.
- **Ponteiro preso:** `pointermove` sem o botão principal (`buttons & 1`) encerra o arrasto em vez de rolar.
- **Listeners na janela:** continuam em captura na janela, porque o `Observer` ouve o arrasto no documento em captura e um listener na raiz rodaria depois dele; só os de movimento (`wheel`, `touchmove`, `pointermove`) são não passivos. O Lighthouse do case no celular (laboratório) não mudou: TBT ~0 ms antes e depois.

## Atualização (07/12/2026, #723)

Pedido da Gabi (Figma, S2 Studio): o texto do bloco e da ficha técnica é justificado na mesma caixa, com hifenização pelo `<html lang>` (`pt-BR` ou `en`) para não abrir rios de espaço no celular, e a última linha de cada parágrafo (e cada linha da ficha que termina em quebra) fica à esquerda. O título, em caixa alta, não hifeniza (`ShowcaseText.astro`).

## Atualização (08/12/2026, #777)

Na conferência do beta, o dono escolheu seguir o Figma (`s2studio`) também na letra e sem hífen. O texto do bloco e a ficha técnica têm letra de 32, passo de 43 entre linhas e espaçamento normal entre letras (no título também, que tinha +5%), em px do quadro de 1920 e na escala da largura da coluna do case (`figma-u` com `--u` = `100cqw / 1920`, com `container-type: inline-size` em `.showcase-layout__items`), com 1rem de mínimo no celular. A escala é a do contêiner, não a da viewport: com `100vw`, a barra de rolagem clássica (Chrome de Linux e Windows) estreitava a coluna, que é em %, sem encolher a letra, e as quebras saíam diferentes das do Figma; a navegação do fim do case (`ShowcaseCaseNav`, #724) passou para `cqw` pelo mesmo motivo. Sai também o `text-wrap: pretty`: ele reequilibra as últimas linhas de cada parágrafo, e o Figma não faz isso, então as quebras deixariam de ser as do Figma. Entre parágrafos, uma linha em branco; o título da ficha fica colado na primeira linha. A hifenização da #723 sai (o `hyphens: auto` e o `-webkit-hyphens` do Safari 16): no celular, o justificado pode abrir vãos maiores em linhas curtas, o que o dono aceitou. O `lang="pt-BR"` do texto que cai no português na página EN (#758) continua, para o leitor de tela. Prova: `showcase-text-justify.spec.ts` põe o texto da S2 Studio do Figma em A Leste (o S2 Studio não está no fixture) e confere a 1920 as mesmas quebras de linha do Figma, inclusive com a coluna 17 px mais estreita, como com a barra de rolagem.
