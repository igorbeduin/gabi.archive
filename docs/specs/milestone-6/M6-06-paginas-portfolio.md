# Tech Spec M6-06: Revisão das Páginas de Portfólio

## Objetivo

Revisar `archive.astro`, `branding.astro`, `trabalhos.astro` e
`showcase/[slug].astro` contra o mockup. Método em [M6-01](./M6-01-layout-e-seo.md).

## Referências

- Mockup: `Branding/08-branding-lista-projetos-esquerda.jpg`,
  `Trabalhos Selecionados/12-trabalhos-selecionados-lista-direita.jpg`,
  `Archive/05-archive-galeria-cavalos.jpg`,
  `Trabalho de Destaque/11-destaque-case-leticila-piercer-scroll-infinito.jpg`
- Capturas: `_atual/08-branding-lista-projetos.png`,
  `_atual/12-trabalhos-selecionados-lista.png`, `_atual/05-archive-galeria.png`,
  `_atual/11a-destaque-primeira-dobra.png`
- [ADR 005: Content Collections](../../architecture/005-content-collections-content-layer.md)
- [M4-05: Diretórios com vídeo](../milestone-4/M4-05-video-hover-directories.md)

---

## O alinhamento dos diretórios está invertido

A divergência mais consequente desta auditoria, porque **o código e a
documentação concordam entre si e ambos contrariam o mockup**.

| | Mockup | Código e documentação |
| :--- | :--- | :--- |
| Branding | bloco à **direita**, texto alinhado à direita | `.directory--left`, `align-items: flex-start` |
| Trabalhos | bloco à **esquerda**, texto alinhado à esquerda | `.directory--right`, `align-items: flex-end` |

O `PROJECT_HUB.md` afirmava "Branding à esquerda, Trabalhos à direita" no
glossário, e o `description.md` dizia que *"Branding alinha os textos de um
lado, e Selecionados do lado oposto"* sem nomear qual — o que deixou a inversão
passar. Ambos foram corrigidos nesta auditoria.

> **Nota sobre os nomes dos arquivos do mockup.** As pranchas se chamam
> `08-branding-lista-projetos-esquerda.jpg` e
> `12-trabalhos-selecionados-lista-direita.jpg`, o que sugere o contrário do que
> elas mostram. A imagem prevalece sobre o nome do arquivo: na prancha 08 o
> bloco de texto está claramente no quadrante inferior direito, e na 12 à
> esquerda. Provável troca na hora de nomear.

## A numeração não existe

O mockup numera os três projetos de cada diretório, com formatos diferentes:

- **Branding**: sufixo, `Langart .01`
- **Trabalhos**: prefixo, `01. Fylhas do Dragão`

Os números são compostos na fonte de display, do mesmo corpo do título e **sem a
primeira letra pixelada** — não são `DynamicTitle`. Nada disso existe no código.
Ver a nota sobre o `ProjectCard` na [M6-04](./M6-04-estruturas-exibicao.md).

## O escalonamento das linhas difere entre as duas rotas

No Branding as três linhas são escalonadas: cada uma começa mais à esquerda que
a anterior, formando uma diagonal. Nos Trabalhos o espaçamento é uniforme, sem
deslocamento. Hoje as duas usam a mesma pilha de `flex-direction: column` com
`gap: 2rem`.

## Nomes e ordem

**Branding.** O mockup lista, nesta ordem: `Langart`, `Leticila Piercer`,
`Catarine Camargo`. O código tem `Letícia Piercer` primeiro e `Lang'Art` com
apóstrofo.

Há três grafias circulando para o mesmo estúdio: `Leticila Piercer` (diretório
do mockup), `Leticila Piercing` (lista de clientes do About Me) e
`Letícia Piercer` (código e JSON do Showcase). O mesmo vale para
`Langart` / `Lang'Art`. Precisa de uma grafia oficial.

**Trabalhos.** Os nomes genéricos (`Trabalho Um`, `Projeto Dois`, `Estudo Três`)
foram substituídos pelos do mockup — `Fylhas do Dragão`, `A Leste`,
`Djs Gostosas` — junto com a troca das mídias de hover.

> `A Leste` expõe uma aresta do `DynamicTitle`: ele quebra a string no primeiro
> caractere, então o resultado é `A` pixelado seguido de ` Leste` com o espaço à
> frente. No mockup o efeito é o mesmo, então funciona por acaso — mas é frágil
> para qualquer título de uma letra só.

## Os links de Showcase continuam levando a 404

Item **7.1**, inalterado. `getStaticPaths()` deriva as rotas de
`src/content/showcase/`, onde só existe `leticia-piercer.json`. Todos os demais
links dos dois diretórios retornam 404 no site publicado.

A troca dos nomes dos Trabalhos mudou os slugs de `trabalho-um`, `projeto-dois`
e `estudo-tres` para `fylhas-do-dragao`, `a-leste` e `djs-gostosas`. **Isso não
piora nada** — os três já quebravam antes —, mas convém saber que os slugs
novos são os que precisarão de JSON.

## Mídias de hover

Os seis destinos passaram a apontar para placeholders de domínio público em
`public/images/hover/` (créditos em
[`docs/placeholders-credits.md`](../../placeholders-credits.md)). Com isso o item
**7.3** deixou de existir: a Catarine não reaproveita mais o GIF da Letícia.

Efeito colateral positivo: os GIFs de hover pesavam até 21 MB e os placeholders
JPEG ficam abaixo de 700 KB. Isso **não resolve** o item 7.7 — a decisão sobre o
formato definitivo da mídia de fundo continua aberta e volta assim que a mídia
real da Gabi entrar.

## Falta hierarquia de headings

Item 7.15. `/branding` e `/trabalhos` têm três `<h2>` cada, sem um `<h1>` que os
anteceda.

## Archive e Showcase

As divergências dessas duas rotas são de componente, e estão na
[M6-04](./M6-04-estruturas-exibicao.md): altura fixa dos itens, tooltip,
carrossel infinito e a tela de título do Showcase. As páginas em si só fornecem
dados.

---

## Checklist de revisão

- [x] Inverter o alinhamento: Branding à direita, Trabalhos à esquerda
- [x] Implementar a numeração, sufixo `.01` no Branding e prefixo `01.` nos Trabalhos — número na fonte de display + título no `DynamicTitle` (letra pixelada, como nas pranchas 08/12)
- [x] Escalonar as linhas do Branding em diagonal, mantendo os Trabalhos uniformes
- [x] Reordenar o Branding para Langart, Leticila Piercer, Catarine Camargo
- [x] Fixar a grafia oficial de cada estúdio e propagá-la para o About Me, o diretório e o JSON do Showcase — **11/08/2026:** oficial = `Langart` / `Leticila Piercer` (diretório + Showcase + DynamicTitle); About alinhado em `about.json`
- [x] Definir `<h1>` nas duas rotas (item 7.15) — `visually-hidden`
- [x] Resolver os links de Showcase quebrados (item 7.1) — opção (a): JSON stub de cada Case com a prévia de hover como única mídia; conteúdo editorial definitivo continua pendente
- [ ] Substituir os placeholders de hover pelas mídias reais quando chegarem. Congelado 12/09/2026. Tracking vive no GitHub; este item não foi migrado.
- [ ] Reavaliar o formato da mídia de fundo com o material definitivo (item 7.7). Congelado 12/09/2026. Tracking vive no GitHub; este item não foi migrado.

## Estado Final (03/08/2026; grafia 11/08/2026)

7 de 9 itens implementados (E2E em `tests/e2e/m6-06-portfolio-pages.spec.ts`).
Restam mídia real de hover e a decisão de formato da mídia de fundo (7.7).
Grafia oficial (7.26) fechada em 11/08/2026.

**Diretórios.** Alinhamento corrigido (Branding à direita, Trabalhos à
esquerda), numeração ligada via `ProjectCard` (`index` + `numberPosition`),
Branding em diagonal e Trabalhos uniformes, ordem/grafias oficiais no
diretório, `<h1>` oculto nas duas rotas.

**Showcase.** Cinco JSON stubs (`langart`, `catarine-camargo`,
`fylhas-do-dragao`, `a-leste`, `djs-gostosas`) + título do
`leticia-piercer` alinhado a `Leticila Piercer`. Os links deixam de
devolver 404; as páginas stubs usam a prévia de hover como bloco único
até a Gabi entregar o case.

## Decisões que dependem da Gabi

- ~~**A grafia oficial**~~ — **fechada 11/08/2026:** `Langart` e `Leticila Piercer`.
- **Conteúdo editorial dos cinco Cases stub** (item 7.1): as rotas existem;
  falta o material do Showcase.
- ~~**`Estúdio Portra` aparece na lista de Branding do About Me mas não no
  diretório.**~~ **Fechado 11/08/2026 (7.31):** só cliente no About — sem Case no diretório/Showcase.
