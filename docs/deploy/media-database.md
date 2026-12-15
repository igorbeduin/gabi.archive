# Banco de mídia: como operar

Runbook do banco descrito no [ADR 010](../architecture/010-r2-media-database.md). Topologia de deploy e variáveis: [`README.md`](./README.md). A fonte de verdade é o prefixo `catalogs/` do bucket R2 `gabi-archive-media`; `packages/catalog/db/` é o fixture versionado dos testes, **não** um espelho do R2 (#476, ver "Cópia do R2 e fixture").

## Publicar conteúdo novo

```bash
# 1. Organize as pastas de origem (ver convenções abaixo)
# 2. Veja o que sairia, sem escrever nada
npm run db:ingest -- --dry-run

# 3. Publique tudo no R2 (o fixture local só é escrito com --offline ou GABI_DB_DIR)
npm run db:ingest -- --push

# 4. Confira o que foi ao R2, inclusive as URLs de mídia: baixe o banco do bucket para a cópia
#    do R2 e confira a cópia (sem GABI_DB_DIR, o --remote lê só a cópia; no fixture, recusa; #795)
npm run db:pull
npm run db:check -- --remote

# 5. Nada a rebuildar: o site lê o banco do R2 a cada requisição (ADR 011)
```

Não há nada do banco a commitar: o ingest normal não escreve em `packages/catalog/db/`, que é fixture de testes (#91, #476).

## Convenções das pastas de origem

Ambas ficam na raiz do repositório e **não** são versionadas. Para apontar para outro lugar, use `--projetos=DIR` / `--archive=DIR` ou `GABI_PROJETOS_DIR` / `GABI_ARCHIVE_DIR`. A pasta de trabalho da Gabi para o Acervo hoje é `projetos/ARCHIVE/`.

### `projetos/` — um projeto por pasta

```text
projetos/
  01-Langart/
    capa.jpg                 # fundo de hover da listagem
    01-cartao.png            # mídias da página /showcase/langart, em ordem
    02-papelaria.png
    projeto.json             # opcional
  02-Leticila Piercer/
    ...
  trabalhos/                 # pasta de agrupamento: define a categoria
    A Leste/
      capa.jpg
```

| Derivação | Regra |
| :--- | :--- |
| Slug | Nome da pasta, sem o prefixo numérico, slugificado. Colisão ganha `-2`. Único entre Branding e Trabalhos (as duas gravam `showcase/<slug>.json`): ingest em `merge`, `db:check` e o save do admin recusam slug repetido (#61). |
| Título | Nome da pasta sem o prefixo. Nomes em minúsculas com `_`/`-` são convertidos ("langart_studio" → "Langart Studio"). |
| Categoria | `projeto.json`, senão a pasta de agrupamento (`branding/` ou `trabalhos/`), senão `--category` (default `branding`). |
| Ordem | `order` no `projeto.json`, senão o prefixo numérico da pasta (`01-`, `02_`, `3.`); sem nenhum dos dois, a posição na listagem do R2 (a ordem arrumada no admin, #408); pasta nova vai para o fim, em ordem alfabética por título. |
| Capa | Arquivo chamado `capa`, `cover`, `hover`, `thumb`, `principal`, `main`, `destaque` ou `00*`; senão a primeira imagem. **Tem que ser imagem** — o fundo de hover é um `<img>` (item 7.7). |
| Página | Os outros arquivos, em ordem natural. Pasta só com capa usa a capa como única seção. |
| Alt | Nome do arquivo, quando ele diz algo; nomes como `IMG_2043` viram "Título — imagem 1". |
| Descrição | `projeto.json`, senão o primeiro parágrafo de `descricao.txt` / `description.txt` / `README.md`. |

`projeto.json` (todos os campos opcionais):

```json
{
  "title": "Langart Studio",
  "slug": "langart-studio",
  "category": "branding",
  "description": "Identidade visual completa.",
  "order": 1,
  "cover": "escolhida.jpg",
  "media": [
    { "file": "02-papelaria.png" },
    { "file": "01-cartao.png" }
  ],
  "hidden": false
}
```

`media` dita quais arquivos entram na página e em que ordem. Toda mídia do case ocupa a largura inteira, de ponta a ponta (#357): não há opção de largura. A exceção é o par (#725): `pairWithNext: true` numa mídia a põe lado a lado com a mídia seguinte, numa linha de duas (nunca três); o campo é opcional, só o admin o grava ("Lado a lado"). O ingest mantém o par salvo enquanto as duas mídias (pela chave) continuam vizinhas e na mesma ordem na lista nova; senão, o par sai e o ingest avisa ("par lado a lado … desfeito"). O campo `fullWidth` é obsoleto (#374); num `projeto.json` ou num `showcase/<slug>.json` antigo ele é aceito e ignorado, e nem o ingest nem o admin o gravam mais. `hidden: true` mantém a pasta e deixa o projeto fora do ar.

### `archive/` — o Acervo inteiro

```text
archive/
  Zine Soft and Gentle, 2026.jpg
  Cavalo — 2024.png
  cianotipia.jpg
  archive.json                    # opcional
```

O nome do arquivo vira tooltip: "título, ano" é reconhecido como `Título` + `2024` nas formas `, 2024`, `— 2024`, `_2024` e `(2024)`. Sem ano, a data fica vazia. O `id` (e portanto a chave do objeto) vem do nome do arquivo.

Vídeo (`.mp4`, `.webm`, `.mov`) vira still: o ingest extrai o primeiro frame com o `ffmpeg` do sistema (`brew install ffmpeg` no macOS, `apt install ffmpeg` no Debian/Ubuntu; ou o binário de `FFMPEG_PATH`; o pacote `ffmpeg-static` saiu na #761, porque baixava o binário no `npm ci` sem checksum) e publica só os três objetos de imagem (`jpg` + `webp` + `avif`). O arquivo de vídeo não sobe ao bucket. GIF fica de fora do Acervo.

`archive.json` (opcional) sobrescreve ordem e metadados:

```json
{
  "order": ["Zine Soft and Gentle, 2026.jpg", "cianotipia.jpg"],
  "items": {
    "cianotipia.jpg": {
      "id": "cianotipia-01",
      "title": "Cianotipia",
      "date": "2019",
      "client": "Ateliê"
    }
  }
}
```

Arquivos fora do `order` vão para o fim. Sem `order` no `archive.json` (ou para os arquivos que ele não lista), vale a ordem do Acervo no R2, a que o admin arrumou (#408): as peças que já existem mantêm a posição relativa, e as novas da pasta entram no fim, em ordem natural. No `merge`, a peça que só o R2 tem também fica na posição dela. O `order` explícito do `archive.json` vence a ordem do R2: é uma escolha deliberada de quem roda o ingest.

A **descrição** e as **imagens auxiliares** de uma peça (#417, campos `description` e `images` do item) só se editam no admin: a pasta não as declara, e o `db:ingest` as preserva do manifesto anterior. Uma peça que sai da pasta leva as auxiliares junto para as chaves descartadas (`--allow-remove`).

**Vídeo no Acervo (#814):** a principal e as auxiliares podem ser MP4 ou WebM, enviados pelo admin ("Trocar arquivo", peça nova, "Adicionar imagem auxiliar"; até 50 MB, a regra de vídeo da rota de upload). A key do vídeo é o próprio objeto, com a extensão (`archive/<id>-<carimbo>.mp4`), sem `ext`, `formats` nem `copies`; largura e altura vêm dos metadados do vídeo. O `db:check`, o `db:copies` (que pula o vídeo), a limpeza de órfãos e o prune contam a key como o objeto. A pasta `archive/` continua só de imagem: o ingest publica o 1º quadro de um vídeo dela como imagem parada, como antes.

### `colagens/` — peças de `/colagens`

Não entra no `db:ingest` padrão. Rode à parte:

```bash
npm run db:ingest -- --only=colagens --colagens=DIR --push
```

`DIR` também pode vir de `GABI_COLAGENS_DIR`. O default, se nenhum dos dois existir, é a pasta `colagens/` na raiz do repositório.

Cada PNG vira uma peça arrastável (`colagens/<id>`, sem extensão, mais `.webp` e `.avif`). O céu (`colagem12`) é uma peça como as outras desde a #34: um manifesto antigo com `background` o devolve como peça. O PSD de referência não é mídia e fica de fora.

**Ordem (#496):** o admin reordena as peças, e o ingest respeita isso. Com o manifesto anterior (o do R2, ou o do mirror com `--offline`), as peças que já existem mantêm a posição relativa de `order`; as novas da pasta entram no fim, na ordem natural dos nomes. No `--merge`, a peça que só o R2 tem fica na posição dela. É a mesma regra do Acervo e das listagens (#408, `packages/catalog/src/ingest/order.ts`).

## Opções do `db:ingest`

| Opção | Efeito |
| :--- | :--- |
| `--dry-run` | Planeja e imprime; não escreve nada. |
| `--push` | Publica objetos e documentos no R2. |
| `--prune` | Com `--push`, apaga os objetos que ficaram órfãos. Sem ele, os órfãos ficam (item 7.8). |
| `--out=DIR` | Escreve os objetos numa pasta local em vez do bucket. Serve para conferir os derivados antes de publicar, e para rodar o pipeline inteiro sem credencial. |
| `--only=projetos` / `--only=archive` / `--only=colagens` | Ingere só uma das pastas. Colagens não entra no ingest sem `--only=colagens`. |
| `--mode=merge` | Mantém no catálogo o que a pasta não descreve. O default, `replace`, publica exatamente o conteúdo da pasta. |
| `--allow-remove` | Confirma, com `--push`, o que sai do ar: Cases sem pasta em `projetos/` (#46) e, em `replace`, peças do Acervo e colagens sem arquivo na pasta, inclusive as enviadas pelo admin (#91). Sem ele o ingest lista o que sairia e recusa publicar. |
| `--offline` | Lê o estado anterior do mirror local em vez do R2, e grava o resultado nele. Não combina com `--push`. |
| `--category=trabalhos` | Categoria das pastas que não declaram uma. |
| `--max-width=2400` | Largura máxima publicada; acima disso o ingest reamostra. |
| `--bucket=NOME` | Outro bucket (default `gabi-archive-media`). |

O **estado anterior** (listagens, cases, Acervo, colagens e música) vem do **R2**, pela URL pública (`PUBLIC_MEDIA_MANIFEST_BASE`), não do mirror (#46). Sem `db.json` nessa URL o ingest para (URL errada não vira "banco vazio"). O `db.json` publicado é montado com o que foi ingerido por cima do estado do R2, então `--only=archive` não derruba Cases salvos só pelo admin. `--bucket` exige `PUBLIC_MEDIA_MANIFEST_BASE` desse bucket. Os documentos têm `max-age=60`: espere um minuto depois de salvar no admin antes de ingerir.

**Precedência dos metadados (#91):** o que a pasta declara **explicitamente** vence; o que ela não declara vem do estado salvo no R2 (as edições do admin); o valor derivado do nome do arquivo ou da pasta só vale quando não há nenhum dos dois. Em `replace` e em `merge`:

| Campo | 1º (declarado na pasta) | 2º (salvo no R2) | 3º (derivado) |
| :--- | :--- | :--- | :--- |
| Título do Case | `title` do `projeto.json` | título do Case (inclusive `{ pt, en }`) | nome da pasta |
| Descrição do Case | `description` do `projeto.json`, senão o primeiro parágrafo de `descricao.txt` / `descrição.txt` / `description.txt` / `README.md` | descrição do Case | — |
| Título no Acervo | sidecar (`archive.json`) | item com o mesmo `id` | nome do arquivo, sem o prefixo conhecido (abaixo) |
| Título nas colagens | — | item com o mesmo `id` | nome do arquivo |
| Ano do case (#721) | — | item com o mesmo slug, em qualquer das listagens | — |
| Cor da fonte do case (#720) | — | item com o mesmo slug, em qualquer das listagens | — |

A pasta só declara PT: um valor declarado substitui o PT salvo e mantém o EN traduzido no admin (como o `setLocalized` do admin, ADR 013).

**Alt = título (#384):** o banco não guarda alt. O alt de toda imagem de conteúdo é o título do que ela mostra, no idioma da página: a peça do Acervo, o projeto (fundo de hover e mídias do case) e a peça das Colagens. O ingest e o admin não escrevem `alt`; um `alt` que ainda esteja num manifesto do R2 é lido e ignorado, e as Colagens antigas, que guardavam o título em `alt`, são lidas com ele como `title`. Um `alt` no `archive.json` ou no `projeto.json` é ignorado.

**Título de item novo do Acervo pelo nome do arquivo (#292):** no padrão `<cliente-ou-categoria>-<peça><n>[-<ano>]`, o trecho antes do primeiro `-` é o prefixo. Se ele é conhecido (slug de um case nas listagens, comparado sem hífens: `aleste` casa com `a-leste`; ou `projetopessoal` → "Projeto pessoal", `ilustracoes` → "Ilustrações"), sai do título: `aleste-cartazinbloom2-2026.jpg` → título "Cartazinbloom 2", ano 2026. Prefixo desconhecido fica no título (`xyz-cartaz.jpg` → "Xyz cartaz"). O número colado no fim de uma palavra vira palavra (`flores2` → "Flores 2"), só a primeira letra fica maiúscula e palavras grudadas não são separadas. Vale só para item novo sem título no sidecar: o `id`/`key` continua vindo do nome como antes, e item que já existe não é reescrito.

**Cópias menores (#696):** a pasta não declara `copies`. A peça que a pasta regrava perde o campo (as cópias eram da imagem anterior, e entram no que o `--prune` apaga); as auxiliares e, no `merge`, as peças que só o R2 tem mantêm as delas. Depois de um ingest com `--push`, rode de novo a cópia única (`db:copies`, ver "Cópias menores das peças que já estão no bucket" abaixo): as peças regravadas ficam sem cópia até lá.

A chave das mídias de um Case é posicional. Renomear o arquivo de origem do Acervo ou das colagens muda o `id`, e o item renomeado não herda nada.

O ingest só escreve o fixture (`packages/catalog/db`, versionado) com `--offline` ou com `GABI_DB_DIR` definido (a pasta do fixture); no modo normal, que lê do R2, ele fica intocado (#91).

## Configuração do bucket (#49)

Bucket R2 **`gabi-archive-media`**, conta `a33275b2ad5d7e84c10312721f51919d` (a da Gabi, ADR 020; até a virada, a conta `370d5c101aea1e534bbffe2ef0c7850c`, com o estado conferido em 21/10/2026 com `wrangler r2 bucket cors list` e `curl -I`). O bucket da conta nova foi criado em 11/12/2026 (#679); a conferência dele com os comandos abaixo é parte do ensaio (#683).

### Acesso público

As mídias (e os documentos, para o `npm run dev` e os CLIs) saem por **`https://media.s2gabbriela.com`**. O site em produção lê os documentos pelo binding (ADR 011); as **imagens** vêm desse domínio, direto do navegador. Os E2E do site não usam o bucket desde a #191: o banco vem do mirror do git (`packages/catalog/db/`, em `localhost:4399`) e a mídia de arquivos locais (`apps/web/tests/e2e/fixtures/test.ts`); só as specs `@r2-media` e o smoke `@r2-db` leem o bucket.

Até a virada, a mídia saía do r2.dev do bucket antigo (`pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev`). O r2.dev é o endereço de desenvolvimento do R2: tem rate limit, não passa por regras de cache da CDN e a Cloudflare não o recomenda para produção. **Decisão (21/10/2026): fica até o lançamento**, que em 27/11/2026 saiu sem o domínio próprio (#97). O domínio `media.s2gabbriela.com` veio com a conta da Gabi (ADR 020), e o acesso r2.dev do bucket novo fica desligado.

### CORS

Política atual (única regra):

```json
[
  {
    "allowed_origins": ["*"],
    "allowed_methods": ["GET", "HEAD"],
    "allowed_headers": ["*"],
    "exposed_headers": [],
    "max_age_seconds": 86400
  }
]
```

É a política desejada: leitura pública de qualquer origem, sem escrita (a escrita é só pelo binding do admin e pela API S3 dos CLIs, que não usam CORS).

**Armadilha conhecida (#40):** o R2 só manda `Access-Control-Allow-Origin` e `Vary: Origin` quando a requisição traz `Origin`. Uma resposta sem `Origin` (um `<img>` comum) fica no cache do navegador sem esses headers, e um `<img crossorigin>` ou um `<canvas>` (exportação da prancheta; a amostra de luminância do voltar saiu na #771, e o fundo de hover das listas carrega sem CORS) que vier depois recebe essa cópia e falha. O código contorna com `crossOrigin = 'anonymous'` e, se o carregamento falhar, a variante estável `?cors=1`: use `loadCorsImage` (`apps/web/src/lib/cors-image.ts`) em toda leitura de mídia em canvas.

### Cache-Control por tipo de objeto

| Objeto | Quem grava | `Cache-Control` | Por quê |
| :--- | :--- | :--- | :--- |
| Mídia (`archive/`, `hover/`, `showcase/`, `colagens/`, `music/`, `videos/`…) via ingest ou upload manual | `db:ingest --push` (`MEDIA_CACHE_CONTROL` em `packages/catalog/scripts/lib/r2.ts`) | `public, max-age=31536000, immutable` | A chave muda quando o arquivo muda |
| Mídia enviada pelo admin | `POST /api/media/upload` (`apps/admin/functions/api/media/upload.ts`) | `public, max-age=31536000, immutable` (até 21/10/2026: `max-age=3600`) | Chaves versionadas (`<slug>-<stamp>.<ext>`) nunca são reescritas, e o admin apaga o que sai (#60) |
| Documentos (`catalogs/*.json`) | Admin (`putDocument` em `apps/admin/functions/lib/bucket.ts`) e ingest (`DOCUMENT_CACHE_CONTROL`) | `public, max-age=60` | Mudam a cada save; quem lê pela URL pública pode ver a versão de até 1 min atrás. O site em produção lê pelo binding e não passa por esse cache |

Objetos enviados pelo admin antes de 21/10/2026 continuam com `max-age=3600` (o header é gravado no upload). Não há por que regravá-los.

### Como conferir

```bash
B=https://media.s2gabbriela.com

# Mídia: immutable, e CORS só aparece com Origin
curl -sI "$B/hover/langart.jpg" | grep -iE 'cache-control|access-control|vary'
curl -sI -H 'Origin: https://s2gabbriela.com' "$B/hover/langart.jpg" \
  | grep -iE 'cache-control|access-control|vary'

# Documento: max-age=60
curl -sI "$B/catalogs/db.json" | grep -i cache-control

# Política CORS do bucket
npx wrangler r2 bucket cors list gabi-archive-media
```

Esperado: a mídia responde `Cache-Control: public, max-age=31536000, immutable`; com `Origin`, também `Access-Control-Allow-Origin: *` e `Vary: Origin`; o `db.json` responde `public, max-age=60`.

## Cópia do bucket para outra conta (#681)

A cópia verificada do bucket inteiro para a conta da Gabi (épico #676), com backup local e conferência byte a byte, tem roteiro próprio: [`bucket-copy.md`](./bucket-copy.md).

## Credenciais

Escrever no R2 precisa de `CLOUDFLARE_API_TOKEN` com escopo de escrita em R2 (mais `CLOUDFLARE_ACCOUNT_ID`), no `.env` da raiz. Sem token os CLIs caem no Wrangler, que funciona depois de `npm run cf:login` mas sobe um objeto por processo — lento para centenas de arquivos. O Wrangler recebe a conta do alvo (a `CLOUDFLARE_ACCOUNT_ID` do ambiente ou, sem ela, a da Gabi, de `packages/catalog/src/cloudflare-account.ts`), então um login em mais de uma conta não precisa da variável na frente do comando (#884).

Leitura (`db:pull`, `db:check`) usa a URL pública e não precisa de credencial.

## Painel admin, cópia do R2 e fixture

O painel (`apps/admin`, atrás do Cloudflare Access) escreve direto no bucket e reconstrói `db.json` a cada salvamento. O que ele salva fica só no bucket: não há nada a trazer para o git.

### Cópia do R2 e fixture (#476)

São duas pastas, com papéis que não se misturam:

| Pasta | O que é | Quem lê | Quem grava |
| :--- | :--- | :--- | :--- |
| `packages/catalog/db/` (versionada) | **Fixture** dos testes: o banco dos E2E do site (`PUBLIC_MEDIA_MANIFEST_BASE`, #191) e dos testes dos CLIs, com texto inventado em cases que existem de verdade (`showcase/a-leste.json`, #348; `showcase/fylhas-do-dragao.json`, #370) | Testes, `db:check` sem `--remote`, `db:reindex` sem `--push`, `db:ingest --offline` | Quem muda o fixture num PR; nunca o `db:pull` |
| `packages/catalog/.r2-copy/` (fora do git) | **Cópia do R2**: o que o `db:pull` baixou do bucket, com a marca `.r2-copy.json` (`source`, `pulledAt`, `complete`). Outra pasta com `GABI_R2_COPY_DIR`; um caminho relativo resolve a partir de `packages/catalog` (o `npm run` do workspace roda lá), então prefira um absoluto | `db:push` e `db:reindex -- --push`, para gravar no R2; `db:check -- --remote`, só para conferir (#795) | `db:pull` |

Nenhum script grava no R2 a partir do fixture; o `catalogs:push`, que subia os manifestos dele com o `wrangler`, saiu (ADR 009, atualização de 18/11/2026). O `db:push` e o `db:reindex -- --push` falham fechado e não gravam nada quando:

- a cópia não é de um `db:pull` completo (a marca `.r2-copy.json` sem `complete: true`, ou sem `source` e `pulledAt` válidos);
- a marca diz que a cópia não veio do R2: `source` com `localhost`, `127.0.0.1` ou `http:` (por exemplo, um pull contra o servidor do fixture dos E2E, `localhost:4399`);
- a cópia (`GABI_R2_COPY_DIR`) é o fixture, fica dentro dele ou do `GABI_DB_DIR`, ou os contém;
- há um link simbólico ou um hard link em qualquer ponto da cópia;
- a marca tem um `broken` que não é uma lista de caminhos de documento válidos;
- só no `db:reindex -- --push`: falta na cópia um documento que a marca lista em `broken` (o bucket o tinha com JSON quebrado).

Antes de gravar, os dois mostram o `source` e o `pulledAt` da cópia, e avisam quando ela tem mais de 6 horas. O `db:push` publica **um** documento por vez (`--only=<caminho>`, relativo a `catalogs/`), valida o schema dele e, como segunda camada, recusa um documento idêntico ao do fixture no mesmo caminho. O `db:pull` recusa gravar no fixture, numa pasta com arquivos que não é uma cópia do R2 e através de um link (a pasta real de cada arquivo tem de ficar dentro da cópia); antes de gravar um arquivo, ele o apaga, o que desfaz um hard link. Um documento com JSON quebrado no bucket (fora o `db.json`) não é copiado: o pull avisa "JSON quebrado no bucket: `<caminho>` (não copiado)", tira a versão anterior da cópia, anota o caminho em `broken` na marca e termina, para o dono recriar o documento na cópia. A prova está em `packages/catalog/tests/fixture-never-pushed.test.ts`.

```bash
npm run db:pull                                         # baixa o bucket para packages/catalog/.r2-copy/
npm run db:check -- --remote                            # confere a cópia inteira e faz HEAD em cada mídia dela no bucket
npm run db:push -- --only=showcase/<slug>.json          # valida e mostra o que publicaria
npm run db:push -- --only=showcase/<slug>.json --push   # grava esse documento no R2 (dono, com credencial)
```

Os três comandos que gravam no bucket ou baixam dado vivo dele (`db:pull`, `db:push`, `db:reindex -- --push`) são do dono, nunca de um agente. O uso deles é a **Reserva** da tabela de "Diagnóstico", para um documento que o admin não consegue consertar.

### Admin beta: mudança de formato em duas etapas (#517, épico #511)

O admin beta (preview do Pages, `beta.s2gabbriela-admin.pages.dev`) escreve no **mesmo bucket** da produção (decisão D2 da #511) e mostra no topo o aviso "Admin beta: as mudanças valem para o site oficial." (`apps/admin/src/lib/admin-env.ts`). Por isso ele **nunca** pode gravar um formato de banco que o site de produção ainda não lê. Uma mudança de formato (campo novo, obrigatório ou opcional, campo renomeado, estrutura nova de `db.json` ou dos documentos) vai em duas etapas (expand/contract):

1. **Expandir:** publicar e **promover** primeiro tudo o que lê **ou regrava** o bucket, já lendo os dois formatos e preservando o novo: o site de produção, o admin de produção e os CLIs do catálogo (`db:ingest`, `db:reindex`, `db:migrate-*` com `--push`). Os schemas do catálogo usam `z.object`, que descarta campo desconhecido: um admin ou CLI antigo que salve depois do admin beta apaga em silêncio um campo novo, mesmo sem quebrar o site.
2. **Contrair:** só então mudar o admin beta para gravar o formato novo. Uma migração com `--push` só roda depois da promoção da etapa 1. Ler o formato antigo pode sair depois, quando nada mais no bucket o usar.

Pular a etapa 1 quebra o site oficial (ou perde dado) no primeiro salvamento feito no admin beta. **Rollback:** depois da contração, o alvo de um rollback do site ou do admin tem de ler o formato que já está no bucket; uma versão anterior à expansão não serve.

## Campos em dois idiomas (ADR 013, #71)

Textos que o site mostra em PT e EN — `site.json` (SEO, `/about`), `title` do Acervo e `title`/`description` dos cases — aceitam dois formatos:

```json
"title": "Cartaz da exposição"
"title": { "pt": "Cartaz da exposição", "en": "Exhibition poster" }
```

A string sozinha vale como PT, e um `en` ausente ou vazio mostra o PT. O admin edita PT e EN lado a lado (#72): EN vazio aparece como "usa o PT" e não grava nada (apagar um EN existente volta o campo a `{ pt }`); editar um idioma preserva o outro. Hoje são o título das peças do Acervo e o título de cada case (o alt não é campo: é o título, #384); os textos do `site.json` se editam em `/admin/site` (#130, ver "Sobre e contato"), que só não edita a imagem padrão de compartilhamento (`site.ogImage`).

Para deixar todo o banco no formato `{ pt }`:

```bash
npm run db:migrate-locales          # dry-run: lê do R2 e lista quantos campos mudam por documento
npm run db:migrate-locales -- --push  # grava no R2 (precisa de credencial; feche o admin antes)
```

O script lê sempre do R2, nunca do fixture, valida cada documento antes e depois e não grava o que já está migrado.

## Cópias menores das peças que já estão no bucket (#698)

O admin gera as cópias menores (`copies`, #696) só no envio (#697). As peças que já estavam no bucket ganham as delas uma vez, pelo `db:copies`: ele lê o banco e os originais **do R2** (a URL pública, nunca o fixture), lista as peças do Acervo (a principal) e das Colagens (inclusive o `background` legado) sem `copies`, gera as cópias em WebP **a partir do original** (o fallback, `<key>.<ext>`; a transparência das colagens fica), grava cada uma numa chave nova e põe o campo no documento do catálogo. As auxiliares do Acervo ficam sem cópia: o site não as usa (só o Lightbox mostra auxiliares, e no original).

```bash
npm run db:copies                                   # simulação: lê do R2, gera as cópias em memória e mostra o relatório; nada é gravado
npm run db:copies -- --only=archive                 # só um catálogo (archive ou colagens)
npm run db:copies -- --push --696-em-producao       # grava (só o dono, com o token dele; admin fechado há 1 minuto)
```

**Quando rodar, e a ordem:**

1. A #696 em **produção no site e no admin** (o comentário do `/promover`), não só no beta: um admin antigo não conhece `copies`, descarta o campo ao salvar e o `orphans`/prune dele apagaria as cópias (expand/contract, ADR 018). O `--push` recusa sem `--696-em-producao`, que é essa confirmação; o script não tem como conferir sozinho.
2. Medição de produção do lote 2 (`/archive` e `/colagens`) **antes**.
3. `npm run db:copies` e leitura do relatório (feitas, puladas com o motivo, falhas e bytes).
4. Feche o admin, espere **1 minuto** depois do último save e rode `npm run db:copies -- --push --696-em-producao`, com o `CLOUDFLARE_API_TOKEN` do dono (ou o login do Wrangler), sem `PUBLIC_MEDIA_MANIFEST_BASE` nem `PUBLIC_MEDIA_BASE_URL` no ambiente. Um save que caia entre a última leitura do documento e o `put` do script **se perde sem aviso** (ver "Documento" abaixo).
5. `npm run db:copies` de novo: tem de sair com `0 peças` a gravar. As feitas aparecem em "Puladas" como "já tem cópias"; as peças pequenas demais ("nenhuma cópia fica 10% menor") e as de key que não admite cópia continuam em "Puladas" a cada execução, e isso é normal.
6. Medição de produção **depois**. Nada a rebuildar: o site lê o banco a cada requisição.

**Depois de um re-ingest:** o `db:ingest -- --push` larga `copies` de toda peça que a pasta regrava, mesmo com a imagem igual, e com `--prune` apaga as cópias dela. Rode o `db:copies` de novo (simulação, depois `--push --696-em-producao`): só as peças sem cópia são tocadas.

**O que ele garante:**

- **Simulação por padrão.** Sem `--push`, nada é gravado (invariante 3). O `--push` sem `--696-em-producao` sai com erro antes de ler o bucket.
- **O mesmo bucket na leitura e na escrita.** Com `--push`, o bucket de produção (`gabi-archive-media`, o padrão quando nem `--bucket` nem `R2_BUCKET_NAME` dizem outro) só aceita as URLs públicas dele: uma `PUBLIC_MEDIA_MANIFEST_BASE` ou `PUBLIC_MEDIA_BASE_URL` exportada (o mirror do git em `localhost:4399`, por exemplo) faz o script recusar antes de ler. Outro bucket exige as duas variáveis apontando para ele, diferentes das de produção.
- **Só chaves novas.** Nenhum original nem cópia existente é sobrescrito ou apagado. A chave é a do `copyKeyOf` (`<key sem extensão>-<largura>w-<versão>.webp`), e antes de cada `put` o script confere que ela não existe no bucket (HEAD) nem está em `mediaObjectKeys` do banco; se colidir, a peça inteira é pulada e relatada (nada pela metade). A peça cuja key não admite cópia (acento, por exemplo) é pulada com aviso.
- **Larguras.** Acervo: 480, 720, 1080 e 1620 px; Colagens: 120, 200, 360, 720, 1080 e 1620 px (comentário de 02/12/2026 da #697). Acima disso, a escada segue em degraus de 1,5× (2430, 3645…) para chegar perto do original. Só entram as que ficam em até 90% da largura do original (e da largura do documento, que é o teto que o site usa): uma cópia a menos de 10% do original não vale um objeto a mais. O original sem nenhuma largura assim é pulado. O relatório mostra a maior largura de original encontrada. Original truncado vai para "Falhas", em vez de virar cópia com uma faixa cinza.
- **Idempotente e retomável.** A `<versão>` é o começo do SHA-256 da própria cópia, então a mesma imagem na mesma largura dá sempre a mesma chave. A segunda execução não regrava nada (a peça já tem `copies`). Uma execução que caiu no meio retoma sem duplicar: a cópia que já está no bucket com os mesmos bytes é aproveitada sem novo `put`; com outros bytes, é colisão. Se a versão da `sharp` mudar entre as duas execuções e os bytes saírem diferentes, o SHA-256 muda e, com ele, a chave: a execução seguinte grava chaves novas normalmente, e as cópias da primeira ficam órfãs (a limpeza de órfãs do admin as apaga).
- **Documento.** O script grava o JSON do bucket como está, mais `copies` (campo desconhecido não se perde), validado pelo schema. Antes de gravar, relê o documento (sem cache: `no-store` e um `?t=` na URL), aplica as cópias sobre essa versão e, logo antes do `put`, relê de novo; se mudou, recomeça (até 3 vezes, depois falha sem gravar). Peça trocada, apagada ou com outra `width`, `height` ou `ext` no meio fica de fora. A API do R2 que os CLIs usam não tem `put` condicional (o `onlyIf` pelo etag é do binding do admin): um save do admin que caia entre a última leitura e o `put` **se perde sem aviso**. Por isso o admin fica fechado, e o `--push` só começa 1 minuto depois do último save.
- **Relatório sempre.** Uma falha num documento entra em "Falhas" como `(documento <catálogo>)`, e o catálogo seguinte roda. Sai com código 1 quando há falhas (original ausente ou truncado, erro de rede, documento): rode de novo, as feitas não são refeitas.

## Mídia removida ou trocada no admin (#60)

O admin é o dono do ciclo de vida das mídias. Ao salvar uma board (Acervo, Branding, Trabalhos, Colagens, Música), o que saiu do documento — item removido, arquivo trocado, hover novo, anexo apagado, ou um upload trocado antes do save — **sai do bucket logo depois** de o documento novo estar gravado (`POST /api/media/prune`). O servidor relê o banco no R2 e não apaga chave que ainda esteja em uso (por outra board ou por um save concorrente). Se o banco não puder ser lido, nada é apagado.

**Duas abas na mesma board (#93):** a aba velha não sabe que a outra salvou e apagou; se regravasse o documento dela, o site apontaria para chaves que já saíram do bucket. Por isso cada board guarda a versão (SHA-256 do JSON, `apps/admin/src/lib/document-version.ts`) do manifesto e dos cases que carregou e manda no save (`x-base-version`). O `PUT` de catálogo e de case só grava se o R2 ainda tem essa versão (put condicional pelo etag, então um save que chegue no meio também perde); senão responde 409 e a board mostra "A lista mudou em outra aba. Recarregue antes de salvar." sem gravar nada. Branding/Trabalhos gravam vários documentos, então antes do primeiro conferem todos de uma vez (`POST /api/db/check`). Os cases são lidos pela URL pública (cache de até 1 min): uma leitura velha logo depois de outro save dá a recusa, não um save errado; recarregue de novo depois de um minuto.

**Case que sai do bucket (#462, #590):** trocar o slug de um projeto ou apagá-lo põe o case antigo na fila do save, que o apaga com `DELETE /api/showcase/:slug` levando a versão carregada (`x-base-version`, obrigatório: sem ele a Function responde 428). Se o R2 tem outra versão (outra aba ou a outra listagem gravou no mesmo slug), a resposta é 409 e nada sai; documento que já saiu responde 200 sem apagar. O R2 não tem `delete` condicional: a Function lê a versão e apaga logo depois. O que um save parcial deixa na fila fica também no `localStorage` do navegador, com a versão do documento, e volta ao recarregar só se o R2 ainda tem aquela versão (outro documento gravado depois no slug não é tocado); o quadro avisa os slugs que o próximo save vai apagar; o slug antigo de um projeto cujo slug novo não chegou a ser gravado devolve o case ao projeto, e só sai do bucket depois do novo gravado. Enquanto o save não termina, o slug que um projeto deixou não pode ir para outro. Órfãos antigos (trocas de slug anteriores à #462) só são listados: `node --experimental-strip-types packages/catalog/scripts/list-showcase-orphans.ts --keys=<listagem de catalogs/showcase/>`, depois do `npm run db:pull`; apagar é decisão do dono.

Se a remoção falhar, o save continua valendo: o toast lista o que ficou, a board fica com **Salvar** habilitado e o próximo save tenta de novo.

**Órfãos antigos** (de antes do #60, ou de um save que fechou a aba no meio): **`/admin/limpeza`** lista os objetos sob os prefixos de mídia sem referência no banco e enviados há mais de 24 h (`GET /api/media/orphans`), e apaga depois de confirmar. Não precisa de token: usa o binding R2 das Functions do admin.

## Sobre e contato (#130)

Os textos de `/about` e os defaults de SEO (`catalogs/site.json`) se editam em **`/admin/site`** ("Sobre e contato", #130): manifesto, trajetória, clientes/branding, rodapé, **contato** (e-mail, Instagram pessoal, do archive (#288) e do estúdio e outros sites, #266; a `/contato` mostra cada um que estiver preenchido, #540; só links `https:`, Instagram só em `instagram.com`) e SEO, com PT e EN lado a lado (EN vazio usa o PT, ADR 013). O save confere a versão como as boards (#93) e recusa se o `site.json` mudou no R2 desde que a tela carregou. O site lê o documento a cada requisição: não precisa de deploy.

A **imagem padrão de compartilhamento** (`site.ogImage`, o `og:image` das páginas sem imagem própria) não tem campo no `/admin/site`. Arte nova entra em `apps/web/public/images/` com nome novo (o cache de `/images` é de um dia, e os apps de mensagem guardam a prévia por mais tempo) e no `site.json` do fixture, num PR. A troca do campo no R2 é do dono e só pode acontecer **depois** que a versão com o arquivo novo estiver na produção (`/promover`): o admin beta e a produção usam o mesmo bucket, e antes disso a produção apontaria para um arquivo que ela ainda não tem, e a prévia daria 404. A troca é pela **Reserva** ("Diagnóstico"), com o admin fechado: `npm run db:pull`; editar `site.ogImage` em `packages/catalog/.r2-copy/site.json`; `npm run db:push -- --only=site.json` (simulação: só valida e mostra o que publicaria); e `npm run db:push -- --only=site.json --push`. O documento sai com `max-age=60` (quem o lê pela URL pública vê a versão anterior por até 1 minuto; o site de produção lê pelo binding): espere cerca de 1 minuto antes de conferir o `og:image` da Home e o documento. O arquivo antigo só sai do `public/` depois dessa troca (#555; o `og-default.jpg` saiu assim na #790).

## Música do site (#39)

As faixas do player global são geridas só pelo painel, em **`/admin/music`**: enviar `.mp3`/`.ogg` (a duração é lida do arquivo), reordenar, editar título, artista e crédito/licença, escolher o modo (playlist em loop, aleatória, uma faixa em loop) e apagar. Salvar grava `catalogs/music.manifest.json`, reindexa o `db.json` e apaga do bucket os arquivos removidos ou trocados. O site lê o manifesto em runtime: não precisa de deploy nem de `db:pull`, e não há pasta de origem nem cópia no mirror.

Os navegadores bloqueiam áudio com som antes de uma interação. O player tenta tocar ao carregar; se for bloqueado, o alto-falante mostra o × no lugar das ondas e pisca de leve (sem piscar com movimento reduzido), e a música começa no primeiro clique ou tecla. Para o leitor de tela o botão se chama só "Música" / "Music", e o estado sai do `aria-pressed` (pressionado só tocando, #559). Se o visitante pausar, a pausa fica lembrada (`localStorage` `gabi-music`).

## Diagnóstico

| Sintoma | Provável causa |
| :--- | :--- |
| Projeto novo não aparece no site | O `db.json` não lista o case (o site só publica slugs do índice): salve a board no admin (o reindex dele lista o bucket). O `db:reindex -- --push` reindexa a cópia do R2, que não tem o case novo (#476). |
| `/showcase/<slug>` dá 404 | O case não está indexado, ou o slug não está em nenhum manifesto de Directory. |
| Imagem quebrada no Acervo ou no Showcase | O item lista em `formats` (ou, sem o campo, assume `avif` + `webp`) um derivado que não está no bucket, ou a chave do Acervo foi salva com extensão, ou uma cópia menor de `copies` (#696) não está no bucket. `npm run db:pull` e depois `npm run db:check -- --remote` apontam as URLs (o `--remote` confere a cópia do R2, nunca o fixture, #795). |
| Site mostra conteúdo velho | Hoje não há cache: o site lê o R2 a cada requisição (ADR 011; o cache de 60 s da borda só vem com domínio próprio, #49). Recarregue; se continuar, confira se o save terminou com "Salvo no R2". |
| `db:check` reclama de contagem | No fixture, `npm run db:reindex`; na cópia do R2, salvar qualquer board no admin refaz o `db.json` do bucket. O `background` antigo das colagens (#34) conta como peça, no `db.json` e no check (#795). |
| Todas as páginas dão 503 "fora do ar por um instante", com o log `db: "site.json" …` (`is missing from the bucket`, ou `inválido: <campo> (<código>)`) | O documento sumiu do bucket ou está inválido (`site.json` com mais de 42 clientes em `about.clients` também conta: o log traz `inválido: about.clients (too_big)`, #625; o admin recusa o save acima disso, então só um documento gravado fora dele chega aqui, e o admin também não o abre: o conserto é só a Reserva; #475; vale também para `db.json` e para os manifestos de catálogo, cada um nas páginas que o leem; um case inválido derruba só a página dele). O site precisa do `site.json` em toda página; restaure pelo admin ou, como dono, pela **Reserva** da linha abaixo (`site.json` corrigido na cópia do R2 e `db:push -- --only=site.json --push`). Nunca a versão do fixture, que o `db:push` recusa (#476). |
| Toast do admin "o índice (db.json) não foi atualizado: documento inválido no bucket (`<key>`)" ou "projeto listado sem case válido no bucket: `<slug>`" | O reindex parou para o projeto não sumir do site calado (#204, #212); o `db.json` anterior continua no ar, e o que a board salvou já está no bucket. Enquanto o documento citado estiver inválido, todo save de qualquer board mostra este aviso. **Case listado fora do schema** (JSON válido, campo errado ou faltando): a board do Directory (Branding/Trabalhos) carrega mesmo assim, com um case vazio para esse projeto e o aviso "o case de `<slug>` estava inválido (motivo); salvar recria um case vazio", e já abre com **Salvar** ativo (#215). Salvar a board é o conserto (o admin pede confirmação antes): grava um case válido (sem as mídias e o texto do inválido) e o reindex volta a passar. O que o case inválido tinha se refaz no admin depois; as mídias que só ele citava ficam no bucket como órfãs, e a limpeza de órfãs do admin as apaga: se quiser reaproveitá-las, refaça o case antes de rodar a limpeza. Case com **JSON quebrado** (não é JSON) ainda trava a board, porque o admin não consegue nem ler a versão dele. **Reserva**, para o JSON quebrado, para um documento inválido que não é um case listado ou para recuperar o conteúdo do case: corrigir o objeto no bucket, que é ação do dono, pela cópia do R2 (ver "Cópia do R2 e fixture" acima). Com o admin fechado: `npm run db:pull` (um documento com JSON quebrado não é copiado: recrie-o na cópia), corrigir o documento em `packages/catalog/.r2-copy/`, conferir com `npm run db:push -- --only=<caminho>` (sem `--push` ele só valida e mostra o que publicaria) e subir com `npm run db:push -- --only=<caminho> --push`, um documento por vez. Só abra o admin depois do `db:push`, senão um save feito no meio é sobrescrito; o push precisa de credencial. Depois, salve qualquer board no admin para o reindex dele (que lista o bucket) refazer o `db.json`. O `npm run db:reindex -- --push` reindexa a cópia do R2, mas ela só tem os cases que o `db.json` antigo listava: projeto que acabou de entrar na lista falha com "projeto listado sem case na cópia do R2"; nesse caso, prefira o save do admin. O pull anota na marca (`broken` em `.r2-copy.json`) os documentos que vieram quebrados, e o `db:reindex -- --push` recusa enquanto algum deles faltar na cópia, para não publicar um `db.json` sem as colagens ou sem a playlist: conserte-o no bucket (e rode o `db:pull` de novo) ou recrie-o na cópia antes. |
