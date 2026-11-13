# ADR 017: blocos de texto do case como itens da lista `media`

**Status:** aceita pelo dono (12/11/2026, comentário na #348) · Issue: #348 · Relacionadas: ADR 005 (contrato do Showcase), ADR 010 (banco de mídia no R2), ADR 013 (campos traduzíveis), #357 (seções do GSAP), #38 e #344 (os textos reais)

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
