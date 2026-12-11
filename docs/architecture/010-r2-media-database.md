# ADR 010: O R2 como banco de mídia e de configuração

> Decisão de arquitetura (04/09/2026). Fecha o "fora de escopo" do [ADR 008](./008-media-catalog-and-storage-simulation.md) (integração real com R2) e completa o [ADR 009](./009-admin-monorepo-and-cloudflare-access.md) com um contrato de banco. Supersede em parte o [ADR 005](./005-content-collections-content-layer.md): a coleção `showcase` continua existindo, mas não é mais carregada de uma pasta de JSONs.

> **Atualizado pelo [ADR 020](./020-conta-e-dominio-da-gabi.md) (11/12/2026):** o bucket `gabi-archive-media` passa para a conta da Gabi, com leitura pública por `https://media.s2gabbriela.com` no lugar do `r2.dev`.

## Contexto

Depois do ADR 009 a mídia binária já morava no R2, mas o *estado* do site continuava espalhado:

| Coisa | Onde estava | Problema |
| :--- | :--- | :--- |
| Catálogos (Acervo, Branding, Trabalhos) | `packages/catalog/manifests/*.json` no git; cópia no R2 escrita pelo admin | Duas fontes divergiam em silêncio: o admin salvava no bucket e o site continuava lendo o git até alguém copiar à mão. |
| Cases do Showcase | `apps/web/src/content/showcase/*.json` no git; cópia no R2 escrita pelo admin | O site **só** lia o git. Um projeto criado no painel nunca aparecia no site. |
| Configuração (defaults de SEO, conteúdo de About/Contato) | literais no `Layout.astro` e `src/data/about.json` | Mudar uma linha de texto era mudar código. |
| Peças do Acervo e projetos de Branding | catálogos escritos à mão, item por item | A Gabi entrega **pastas** (`projetos/`, `archive/`), não JSON. Sem um caminho de ingestão, publicar 50 peças era digitar 50 entradas com largura, altura e derivados. |

Restrições que continuam valendo: Astro SSG no Cloudflare Pages; o R2 público **não lista objetos** por HTTP; `ResponsiveImage` pede `.avif`, depois `.webp`, depois o `.jpg`/`.png` de fallback, então cada imagem parada são **três** objetos; escrita no bucket só acontece atrás do Cloudflare Access, no `apps/admin`.

## Opções consideradas

| Opção | Prós | Contras | Veredito |
| :--- | :--- | :--- | :--- |
| **A. R2 como fonte de verdade + mirror versionado + CLI de ingestão** | Uma fonte por documento; build offline continua funcionando pelo mirror; o painel e o CLI escrevem o mesmo contrato; a Gabi trabalha com pastas | Precisa de um índice raiz para enumerar; mirror pode ficar velho se ninguém rodar `db:pull` | **Escolhida** |
| B. Continuar com o git como fonte e o R2 só como CDN | Simples, determinístico | Não resolve nada: o painel já escreve no bucket, e o pedido é justamente que a configuração e os assets morem no R2 | Rejeitada |
| C. R2 como fonte única, sem mirror | Um lugar só | Build, testes e Storybook passam a depender de rede; um bucket fora do ar quebra o deploy e o `npm test` | Rejeitada |
| D. Banco relacional / KV / D1 com uma API | Consultas, transações | O site é estático: no build tudo é lido de uma vez. Um serviço a mais para operar sem ganho de leitura | Rejeitada |
| E. Fetch dos documentos no browser, em runtime | Publicar sem rebuild | Já rejeitado no ADR 008 e pelas mesmas razões: viewport travada, preload de hover no `<head>`, LCP | Rejeitada |

## Decisão

### 1. O banco é o prefixo `catalogs/` do bucket

```text
gabi-archive-media/
  catalogs/
    db.json                     # índice raiz
    site.json                   # configuração do site
    archive.manifest.json       # contrato Archive (ADR 008)
    branding.manifest.json      # contrato Directory (ADR 008)
    trabalhos.manifest.json     # contrato Directory (ADR 008)
    showcase/<slug>.json        # um documento por projeto (ADR 005)
  archive/<id>.{jpg|png,webp,avif}
  hover/<slug>.{jpg|png,webp,avif}
  showcase/<slug>-<nn>.{jpg|png,webp,avif,mp4,gif}
  videos/…
```

Os contratos dos catálogos e dos cases **não mudam** — o que muda é quem manda. Dois documentos são novos:

**`db.json` — índice raiz.** Existe por uma razão concreta: o R2 público não lista objetos, então um build que só tem HTTP não consegue descobrir quais cases existem. O índice também carrega contagens e `generatedAt`, o que dá um diagnóstico barato ("o site tem 3 projetos, o bucket tem 8" ⇒ falta rebuild).

**`site.json` — configuração.** `titleTemplate`, descrição, locale, autoria e imagem de OG default, mais o conteúdo de `/about` e `/contato`. Tudo validado por Zod, como o resto.

### 2. `packages/catalog/db/` espelha `catalogs/` um para um

O mirror é versionado no git e serve três papéis: fallback quando o bucket não responde, semente do primeiro `db:push`, e diff revisável em PR. `GABI_DB_SOURCE` decide a política de leitura:

| Valor | Comportamento |
| :--- | :--- |
| `auto` (default) | Tenta o R2; se falhar (rede, 404, JSON inválido), lê o mirror |
| `remote` | Só R2 — um deploy com bucket fora do ar falha em vez de publicar conteúdo velho |
| `local` | Só mirror — usado nos testes |

O fallback é silencioso de propósito: `npm test` e `npm run build` não podem depender de rede. Quem quiser garantia de frescor usa `remote` no Pages.

### 3. As pastas de origem são a interface da designer

```text
projetos/
  01-Langart/                  # o prefixo numérico é a posição na listagem
    capa.jpg                   # capa|cover|hover|thumb|00* → fundo de hover
    01-cartao.png              # o resto, em ordem natural, é a página
    02-papelaria.png
    projeto.json               # opcional: título, slug, categoria, descrição, ordem, alt
  trabalhos/
    A Leste/                   # pasta de agrupamento define a categoria
archive/
  Zine Soft and Gentle, 2026.jpg   # "título, ano" vira tooltip
  archive.json                     # opcional: ordem e metadados por arquivo
```

Regras derivadas: slug e id vêm do **nome do arquivo/pasta**, nunca do título, para que editar texto não mova chaves de objeto; a ordem vem do prefixo numérico (ou de `order`), com desempate por título; a capa tem que ser imagem, porque o fundo de hover é um `<img>` (item 7.7 segue aberto); pasta sem imagem é reportada e pulada.

`npm run db:ingest` mede cada imagem com Sharp, reamostra o que passa de `--max-width` (default 2400), gera `.webp` e `.avif` e, com `--push`, publica objetos e documentos (o mirror local só é escrito com `--offline` ou `GABI_DB_DIR`, #91). `--mode=replace` (default) publica exatamente o que a pasta tem — é o que "substituir todas as imagens do acervo" quer dizer — preservando metadados editados à mão quando o id continua o mesmo; o que sairia do ar exige `--allow-remove` (#46, #91). `--mode=merge` mantém o que a pasta não descreve.

### 4. Quem escreve o quê

```mermaid
flowchart LR
  projetos["projetos/ + archive/"] -->|db:ingest --push| r2[("R2 catalogs/ + mídia")]
  mirror["packages/catalog/db"] -->|db:push| r2
  r2 -->|db:pull| mirror
  admin["apps/admin (atrás do Access)"] -->|PUT + reindex| r2
  r2 -->|leitura no build| web["apps/web (SSG)"]
  mirror -.->|fallback| web
```

O painel virou o segundo escritor de primeira classe: além dos catálogos e dos cases, ele mantém `db.json` (`POST /api/db/reindex`, que **lista** o bucket porque tem o binding R2) e a configuração (`PUT /api/config/site`). Sem o reindex, um projeto novo ia para o bucket e o build seguinte não o enumerava — o bug que essa decisão fecha.

Apagar um projeto no painel apaga também o documento do case, e o reindex só indexa cases que aparecem em algum manifesto de Directory. Um documento órfão não pode voltar como página pública.

### 5. O que **não** vai para o R2

Fontes, favicons e a arte da Home (`apps/web/public/`) continuam no bundle do Pages. Não são conteúdo de catálogo: são parte do layout, precisam estar disponíveis antes do primeiro paint e são versionadas junto com o código que as posiciona. `prune-dist-assets.mjs` já expressava essa fronteira; o ADR só a torna explícita.

## Consequências

- Publicar conteúdo novo continua exigindo **rebuild** do Pages público (SSG). O `db.json` dá o sinal de que há rebuild pendente; hook de deploy automático segue fora de escopo.
- O mirror pode ficar atrás do bucket quando a Gabi edita pelo painel. `npm run db:pull` traz de volta, e `npm run db:check` acusa incoerências.
- `npm run catalogs:check` virou apelido de `npm run db:check`, que valida o banco inteiro (documentos, invariantes, cases faltando, chaves de mídia) e, com `--remote`, faz HEAD em cada URL.
- Os CLIs rodam em `node --experimental-strip-types`, então todo import relativo dentro de `src/ingest` e `scripts` carrega a extensão `.ts` — e `allowImportingTsExtensions` entra nos tsconfigs que veem esses arquivos.
- Ids derivados de nome de arquivo significam que **renomear um arquivo na origem cria um objeto novo** e deixa o antigo órfão. `db:ingest --push --prune` limpa; sem `--prune`, os órfãos ficam (alinhado ao item 7.8, que manda não apagar mídia sem confirmação).
- **Adendo (#60, 21/10/2026):** com o site lendo o banco em runtime (ADR 011), o admin passou a apagar do bucket a mídia que sai de um documento salvo (`POST /api/media/prune`, que confere a referência no R2 antes de apagar), e `/admin/limpeza` limpa os órfãos antigos. Isso reverte o #42, que guardava os bytes enquanto o site era SSG.
- A suíte E2E ainda fixa `langart` e `leticia-piercer` em asserções de conteúdo (hover escuro vs. claro, número de seções). Quando o material definitivo entrar via ingest, essas asserções precisam ser reescritas junto — não é regressão, é o preço de testar conteúdo real.
- Itens do hub afetados: **7.33** e o "fora de escopo" do ADR 008 ficam fechados; **7.1** (conteúdo editorial) e **6.4 / 6.6** (peças reais) passam a depender de rodar o ingest, não de escrever JSON.

## Atualização 21/10/2026 — configuração do bucket (#49)

Acesso público (r2.dev até o lançamento, domínio próprio na #97), política CORS e `Cache-Control` por tipo de objeto estão em [`docs/deploy/media-database.md`](../deploy/media-database.md), seção "Configuração do bucket". O upload do admin passou a gravar `immutable`, como o ingest.

Nota de 28/11/2026: o lançamento de 27/11/2026 foi sem o domínio próprio; o r2.dev continua até a #97.

## Atualização 20/10/2026 — `formats` por still (#41)

"Cada imagem parada são três objetos" deixou de ser regra fixa. Itens do Acervo e mídias do Showcase ganham `formats?: ('avif' | 'webp')[]`, a lista dos derivados que existem ao lado do fallback. `ResponsiveImage` só emite `<source>` para eles. Sem o campo vale `['avif', 'webp']`, o que o ingest sempre gerou, então nada do que já está no bucket muda. O admin, que não consegue codificar AVIF no navegador, sobe fallback + `.webp` e grava `formats: ['webp']` (ou `[]` se o navegador não codificar WebP).

## Atualização 20/10/2026 — catálogo `music` (#39)

O player de música do site inteiro ganha o catálogo `music` (`catalogs/music.manifest.json`, bytes em `music/`). Cada faixa tem `id`, `key` (com extensão), `title`, `artist?`, `duration?` (segundos), `ext` (`mp3` | `ogg`) e `credit?` (licença/origem). O manifesto tem também `mode`: `loop` (playlist na ordem, padrão), `shuffle` ou `single` (primeira faixa em loop).

Duas diferenças em relação aos outros catálogos, alinhadas à decisão de que o R2 é a única fonte (#48) e o admin é o dono das mídias (#60):

- **Leitura em runtime.** O build não lê o manifesto: o `MusicPlayer` (persistente no `Layout`) busca `catalogs/music.manifest.json` no navegador depois do `load`. Faixa nova ou removida no admin vale sem deploy. Sem manifesto, playlist vazia ou R2 fora do ar, o controle fica escondido.
- **O admin apaga os bytes.** Remover ou trocar uma faixa na board `/admin/music` apaga o objeto antigo do bucket depois do save (`DELETE /api/media`), porque nada publicado aponta para ele.

O manifesto não tem cópia no mirror. `db.json` lista `catalogs.music` só quando o manifesto existe.

## Atualização 21/10/2026 — catálogo `colagens` (#12, #25, #52)

O `/colagens` tem catálogo próprio desde o PR #18/#25: `catalogs/colagens.manifest.json`, bytes em `colagens/`.

- **Contrato.** `version: 1`, `catalog: 'colagens'`, `order` e `items`, como o Acervo. Cada **peça** tem `id`, `key` (sem extensão, mesmo contrato do Acervo: o fallback vem de `ext`, e `<key>.avif`/`.webp` ao lado), `alt`, `width`, `height` e `ext?`. Até a #305 havia também `z`, `rotation` e `scale`; com o grid das janelas (#273) a posição, a pilha e o tamanho vêm do layout do site, e o schema descarta esses campos de um manifesto antigo (o admin deixa de gravá-los no próximo save). O campo opcional `background` é **legado** (ver abaixo): `migrateColagensBackground` (`@gabi/catalog`) o converte em peça. Leitura no site: `listColagensEntries` (`@gabi/catalog`), com `Astro.locals.db.catalog('colagens')` a cada requisição (ADR 011).
- **Ids estáveis.** O id vem do nome do arquivo (`colagem7.png` → `colagem7`), nunca do título. A disposição inicial (`colagens-layout.ts`, ao lado de `Colagens.astro`) e o que o visitante arrumou são guardados por id, então trocar o arquivo de uma peça mantém a posição dela.
- **Quem escreve.** O ingest (`npm run db:ingest -- --only=colagens`, pasta `colagens/`; não roda sem `--only`) e a board `/admin/colagens`, que edita peças (arquivo, alt, ordem, remoção) mas **não** o `background`. O admin apaga do bucket a peça removida ou trocada (#60).
- **Prancheta (#35).** A folha branca, o alfinete e o título são interface (no build), não catálogo. As peças arrastadas guardam posição em % do palco, então a posição relativa à folha (`toSheetCoords`) não muda ao redimensionar a janela — é a base da exportação (#36).
- **Persistência local, não no banco.** O arranjo que o visitante monta (posição, rotação, escala, camada) fica só no navegador, em `localStorage` `gabi:colagens:v2` (`COLAGENS_STORAGE_KEY`; a chave `gabi:colagens` do palco quadrado antigo é apagada), e "recomeçar" volta ao padrão. Não há escrita de visitante no R2.

### Reversão: o céu não é o fundo

Em 22/09/2026 (#11, commit `215fc10`) o céu pixelado `colagem12` virou o palco 1:1 da página: o ingest separa `colagem12` como `background` (`COLAGENS_BACKGROUND_ID` em `plan-colagens.ts`) e o site pinta o palco com ele. **Essa decisão foi revertida em 20/10/2026** pela referência da Gabi (página 15 de `portfoliodigital 2.pdf`): o centro do `/colagens` é uma **prancheta branca** (#35), as peças ficam em **bandejas** nas laterais (#34) e o céu é uma **peça comum**.

**Entregue pela #34 (21/10/2026):** o palco virou 16:9 com as peças nas bandejas, e `colagem12` é peça comum. O ingest não separa mais o céu; o site, o admin e o ingest leem o manifesto por `migrateColagensBackground`, que transforma um `background` antigo em peça. O próximo save de `/admin/colagens` grava o manifesto sem o campo, que segue opcional no schema só para ler o que ainda está no R2. Não reintroduzir "céu como palco".

## Atualização 12/11/2026 — Colagens: `alt` vira `title` (#384)

O alt de toda imagem de conteúdo passa a ser o título do que ela mostra (ADR 013, atualização da mesma data). Nas Colagens, o campo que guardava o nome da peça em `alt` passa a se chamar `title`, com o mesmo valor ("Colagem 02", "Céu"). O ingest e a board `/admin/colagens` (campo "Título") gravam `title`. A leitura (`ColagensItemSchema`, e o `background` legado) aceita o manifesto antigo: sem `title`, o `alt` gravado vira o título, e o `alt` é descartado. Não há migração no R2: o próximo save do admin já grava o formato novo.

## Atualização 18/11/2026 — o fixture deixa de ser espelho do R2 (#476)

O papel do mirror descrito na Decisão 2 (fallback, semente do primeiro `db:push`, diff revisável), as setas `db:push`/`db:pull` do diagrama da Decisão 4 e a Consequência de que o `db:pull` "traz de volta" para o mirror o que a Gabi edita no painel não valem mais: o que o admin salva fica só no bucket. `packages/catalog/db/` é só o **fixture** dos testes, com texto inventado em cases reais (#348, #370), e nenhum script o publica nem o sobrescreve com o R2. O `db:pull` baixa o bucket para a **cópia do R2** (`packages/catalog/.r2-copy/`, fora do git, marcada por `.r2-copy.json`), e só dela o `db:push` (um documento por vez, `--only=<caminho>`) e o `db:reindex -- --push` leem. Os dois falham fechado: sem uma cópia completa do `db:pull` com origem `https` fora do loopback, com a cópia no lugar do fixture ou com um link dentro dela, não gravam nada, e o `db:push` recusa um documento igual ao do fixture. O `catalogs:push` da raiz, que subia os manifestos do fixture com o `wrangler`, saiu (ADR 009). Decisão do dono na triagem da #476 (opção a). Operação em [`docs/deploy/media-database.md`](../deploy/media-database.md), "Cópia do R2 e fixture"; prova em `packages/catalog/tests/fixture-never-pushed.test.ts`.

## Atualização 09/12/2026 — cópias menores das peças (#696)

Cada imagem do Acervo (a principal e as auxiliares de `images`) e cada peça das Colagens (e o `background` legado) ganha um campo **opcional e aditivo**, `copies?: { width, key }[]`: cópias menores em WebP, da mesma imagem, em chaves próprias e versionadas. `width` é a largura do arquivo da cópia em px (inteiro positivo, até `MEDIA_COPY_MAX_WIDTH` = 20000, para nunca sair um `1e+21w` no `srcset`, sem repetição); `key` é a chave **completa** do objeto, com `.webp`, no prefixo da peça (`archive/` ou `colagens/`) e na regra de mídia (`MediaKeySchema`). Sem o campo, ou com a lista vazia, o site sai como antes.

- **Nome da chave.** A chave da cópia é a da imagem dela: `<key sem extensão>-<largura>w-<versão>.webp`, em que `<largura>` é o `width` da cópia e `<versão>` é `[a-z0-9]+`; o admin (#697) usa o carimbo da geração em base 36, como o `versionedObjectStem`, e a cópia única (#698) usa o começo do SHA-256 da própria cópia, para retomar uma execução interrompida sem duplicar (a mesma cópia dá a mesma chave). As larguras da #698 seguem o comentário de 02/12/2026 da #697 (Acervo 480/720/1080/1620, Colagens 120/200/360/720/1080/1620) e continuam em degraus de 1,5× (2430, 3645…), só até 90% da largura do original. Exemplo: `archive/flor-mk2x1a` → `archive/flor-mk2x1a-480w-mk3abc.webp`. A chave inteira só tem letras, dígitos, `/`, `.`, `_` e `-`. Quem monta a chave usa o `copyKeyOf(imageKey, width, version)`, que só devolve o que o schema aceita. O schema confere cada imagem (`isCopyKeyOf`, em `packages/catalog/src/schemas.ts`): a cópia fica presa ao nome da imagem dela e ao prefixo dela. Isso **não** garante unicidade no bucket: a peça `archive/foo-640w-abc` teria um derivado (`archive/foo-640w-abc.webp`) igual à cópia de 640 px de `archive/foo` com a versão `abc`, e uma key com ponto que não é extensão de imagem também passa pelo mesmo nome. A garantia real é de quem grava: o stem versionado do admin, e o admin (#697) e a cópia única (#698) conferem, antes de cada `put`, que a chave não existe no bucket nem está em `mediaObjectKeys`. Com a versão nova a cada geração (ou, na #698, a cada conteúdo), uma cópia diferente nunca reusa a chave (e o cache `immutable`) de outra.
- **Parte da peça.** `mediaObjectKeys` conta as cópias, então `orphans`, `prune` e o janitor do admin nunca dão por órfã a que um documento cita; o `db:check --remote` confere cada uma. Trocar o arquivo da peça (admin ou ingest) larga o campo, porque as cópias eram da imagem anterior, e elas saem do bucket pelo mesmo caminho dos derivados: no ingest, a peça que a pasta regrava perde `copies`, e as cópias entram no que o `--prune` apaga (`docs/deploy/media-database.md`). Um save que não troca a imagem mantém o campo.
- **Site.** As cópias viram um `<source type="image/webp">` antes do AVIF e do WebP inteiros (o navegador fica com a primeira fonte que lê, então depois deles nunca seria escolhida), com o arquivo inteiro como último candidato, na largura real da peça (`apps/web/src/lib/media-copies.ts`). O `sizes` sai da caixa de cada tela: no Acervo, da altura (`ArchiveItem`); nas Colagens, do palco 16:9 (`pieceSizes`). Só valem na fila do Acervo e nas bandejas: o Lightbox, a prancheta (a peça agarrada ou solta, `colagens-original.ts`) e a exportação (#36) usam o original. As cópias das auxiliares só entram na conferência de mídia: só o Lightbox mostra as auxiliares, e sempre no original.
- **Limites conhecidos.**
  - A tela que pede mais do que a maior cópia recebe o WebP inteiro, não o AVIF inteiro: o candidato final fica na mesma fonte WebP das cópias. Por isso o #697 deve gerar cópias até perto da largura do original (ou cópias AVIF numa fonte própria).
  - Um arranjo salvo das Colagens, restaurado ao abrir a página, baixa a cópia e, em seguida, o original de cada peça solta.
  - O `sizes` descreve a caixa, não o `scale(1.1)` do hover do Acervo: com uma cópia justa, a peça em hover amplia até 10%.
- **Quem grava.** Nada as grava nesta etapa. O admin as gera no envio (#697) e um script único cobre as existentes (#698), só depois de o site e o admin de produção lerem o campo (expand/contract, ADR 018): um admin sem o campo descarta as cópias ao salvar, e elas viram órfãs. Pior: o `orphans` e o prune do admin antigo não contam `copies` e apagariam cópias citadas. Por isso **nenhuma cópia pode ser gravada antes de a promoção da #696 chegar ao site e ao admin de produção** (não basta o beta). O admin deste passo só **lê** e mantém o campo (e o larga quando a imagem é trocada), nunca grava uma cópia nova.
