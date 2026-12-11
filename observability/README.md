# Observabilidade: o painel do Grafana

O painel de métricas do gabi.archive é **do projeto** e fica fora do site (ADR 015, épico #159). Ele fica no mesmo Grafana da trama, com um painel próprio, e lê dois datasets do Workers Analytics Engine (WAE):

- **`gabi_backend`**: o Worker do site grava o evento `request` (requisição SSR) e as Functions do admin gravam o evento `admin` (operações que gravam ou apagam);
- **`gabi_rum`**: o front do site grava `vital`, `media`, `longtask`, `idle` e `error`, pela rota `/api/rum` (#161).

Só o **admin** tem link para o painel (item **Métricas** do menu). O site público não tem.

- Painel como código: [`grafana/gabi.json`](./grafana/gabi.json) (modelo Classic, `schemaVersion` 42, `uid` `gabi-archive`).
- Esquema dos eventos: [ADR 015](../docs/architecture/015-observabilidade.md), "Esquema (`gabi_backend`)" e "Esquema (`gabi_rum`)".
- Primeiro import e `METRICS_URL` do admin: #163.

As convenções (plugin, datasource, forma das consultas) são as do painel da trama (igorbeduin/trama, `observability/README.md`, #87), que traz as fontes de cada dado externo. O que está marcado como **a conferir** só se confirma no primeiro import (#163).

## Importar o painel

1. **Plugin.** No Grafana da trama, o **Altinity plugin for ClickHouse** (id `vertamedia-clickhouse-datasource`) já está instalado (trama#87).
2. **Datasource.** A API SQL do WAE é por conta. Até a virada para a conta da Gabi (ADR 020), a conta era a da trama e o datasource era o mesmo; depois dela, os datasets do gabi.archive ficam na conta da Gabi, e o painel precisa de um datasource próprio, com um token de leitura dessa conta (passo do dono). O token de leitura (Account Analytics: Read) fica só no datasource do Grafana: nunca no repositório, no JSON do painel nem num `wrangler.toml`/`wrangler.jsonc`.
3. **Importar.** Dashboards → New → Import → cole o conteúdo de `grafana/gabi.json`. Na variável **Fonte (WAE)** (`datasource`), escolha o datasource do passo 2.
4. **Link no admin.** Copie o endereço do painel importado para a var `METRICS_URL` do `apps/admin/wrangler.toml`, num PR (o CI publica o admin beta, e a promoção do dono, o de produção; `docs/deploy/README.md`). O item **Métricas** só aparece se a URL for `https` de um host da allowlist `METRICS_HOSTS` (`apps/admin/src/lib/metrics-link.ts`, hoje `*.grafana.net`), sem credenciais nem porta. Grafana em outro host: acrescente o host ali, no mesmo PR. A Function `GET /api/metrics-link` (atrás do Access, como toda rota do admin) devolve a URL validada, e o menu a confere de novo antes de mostrar o item, que abre em nova aba com `rel="noopener noreferrer"`.

**Problema conhecido** (o mesmo da trama): os menus de banco, tabela e coluna do construtor de consultas do plugin ficam vazios no WAE. As consultas do painel são SQL escrito à mão e não dependem deles.

## Cota de leitura

Cada consulta de cada painel é uma leitura na API SQL do WAE, e a cota diária de leitura (ADR 015, "Limites do WAE") é **da conta** (compartilhada com a trama até a virada para a conta da Gabi, ADR 020). O painel vem **sem atualização automática** (`refresh` vazio): abrir o painel gasta uma leitura por consulta (16). Ligue o refresh só por um tempo curto, se precisar.

## De onde vem cada número

Toda consulta filtra o tempo pela forma explícita `timestamp >= toDateTime($from) AND timestamp < toDateTime($to)` e agrupa as séries por hora (`intDiv(toUInt32(timestamp), 3600) * 3600 * 1000 AS t`) ou por dia (`86400`); o plugin espera `t` em milissegundos. As colunas começam em 1: o `blobs[0]` do ADR é o `blob1`.

**Duas amostragens.** O WAE amostra (`_sample_interval`) e o gabi também: o site grava só uma fração das requisições (`GABI_METRICS_SAMPLE`, e no máximo 10% para `outra` e 404) e do RUM (`RUM_SAMPLE`), e cada ponto leva o peso `1/taxa` num double (o último do evento). Por isso, nos eventos do site:

- **contagem** = `sum(_sample_interval * <peso>)`;
- **média** = `sum(_sample_interval * <peso> * coluna) / sum(_sample_interval * <peso>)`;
- **percentil** = `quantileExactWeighted(q)(coluna, toUInt32(_sample_interval * <peso>))`. O peso do percentil é inteiro: com uma taxa que não divide 1 (ex.: 0,3), o peso 3,33 vira 3. **A conferir:** que a API SQL do WAE aceita o `toUInt32` de um produto com double (a trama só usa o `toUInt32(timestamp)`).

O admin não amostra (todo ponto pesa 1): contagem é `sum(_sample_interval)` e percentil usa `toUInt32(_sample_interval)`.

### Site: back (`gabi_backend`, evento `request`)

Colunas: `blob2` tipo de página, `blob3` método, `blob4` ambiente (`beta` | `production`, #515); `double1` status, `double2` duração até o fim do corpo (ms), `double3` leituras do R2, `double4` bytes lidos, `double5` tempo das leituras de documento (ms), `double6` tempo do índice `db.json` (ms), `double7` peso.

| Painel | Colunas | O que é |
| :--- | :--- | :--- |
| Sobre este painel | — | Texto com o que o painel cobre e os links |
| Requisições SSR por hora | `double7` | Requisições SSR estimadas |
| Requisições por tipo de página | `blob2`, `double2` | Requisições e duração p50/p95 por tipo de página (`pageTypeOf`: nunca o slug) |
| Respostas por tipo de página e classe de status (taxa de erro) | `blob2`, `double1` | Respostas por tipo e classe de status (200, 300, 400, 500). A taxa de erro é a linha 500 sobre o total do tipo |
| Erros 5xx do site por hora | `double1` | Requisições com status 500 ou mais |
| Duração das requisições SSR (p50 e p95) | `double2` | Tempo de parede, dominado pelo I/O do R2. Não é a CPU |
| Leituras do R2 por requisição | `blob2`, `double3` a `double6` | Leituras e bytes por requisição (médias ponderadas) e p95 do tempo das leituras e do índice. Sem o binding do bucket, leituras e bytes ficam em zero |

### Site: front (`gabi_rum`)

| Painel | Evento | Colunas | O que é |
| :--- | :--- | :--- | :--- |
| Web Vitals p75 por tipo de página | `vital` | `blob2` página, `blob3` métrica, `double1` valor, `double2` peso | p75 de LCP, INP, TTFB (ms) e CLS (sem unidade), da página da carga dura (o `ClientRouter` junta as navegações suaves nela, ADR 015) |
| Notas dos Web Vitals | `vital` | `blob3` métrica, `blob4` nota, `double2` peso | Amostras por nota (`good`, `needs-improvement`, `poor`) |
| Tempo das mídias do R2 | `media` | `blob2` página, `blob3` tipo, `double1` quantas, `double2` maior, `double3` soma, `double5` peso | Mídias do R2 por página e tipo, tempo médio por mídia e p95 da mais lenta de cada página (Resource Timing). Os bytes (`double4`) ficam em 0: o R2 público não manda `Timing-Allow-Origin` |
| Long tasks por tipo de página | `longtask` | `blob2` página, `double1` quantas, `double2` soma, `double3` maior, `double4` peso | Long tasks (só Chromium) por carga e p95 da maior |
| Erros de JS por hora | `error` | `double1` repetições, `double2` peso | Erros (`error` e `unhandledrejection`) no navegador |
| Erros de JS | `error` | `blob2` página, `blob3` mensagem, `blob4` arquivo, `double1`, `double2` | Erros por página, mensagem normalizada e arquivo |

**Ambiente (#515, épico #511).** O site beta usa os mesmos datasets da produção. Por isso todo ponto do site leva o ambiente como **último blob**, sem mudar a posição dos que os painéis já leem: `beta` em qualquer `*-gabi-archive.s2gabbriela.workers.dev` (o alias `beta-…` e as URLs de versão), `production` no host de produção, no domínio próprio e em qualquer outro host (`apps/web/src/lib/site-env.ts`). A coluna depende do evento: `request` → `blob4`; `vital` → `blob6`; `media` → `blob4`; `longtask` → `blob3`; `idle` → `blob3`; `error` → `blob5`. Os pontos gravados antes da #515 não têm a coluna.

**Os painéis do site mostram só a produção** (#529): toda consulta do site leva `AND if(blobN = 'beta', 0, 1) = 1`, com o `blobN` do ambiente do evento. O filtro tira só o beta e mantém o ponto antigo, venha a coluna que ele não gravou como `''` ou como `NULL`: o `if` cai no ramo falso quando a condição não é verdadeira, e a API SQL do WAE só documenta o `if` entre as funções condicionais (nem `IS NULL` nem `coalesce`). O `blobN != 'beta'` serviria com `''`, mas descartaria os pontos antigos se a coluna viesse `NULL`, o que só se confere no primeiro uso. Para ver só o beta numa consulta à mão, troque o filtro por `AND blobN = 'beta'` (por exemplo, `AND blob1 = 'vital' AND blob6 = 'beta'`). Os painéis do admin não têm o filtro: o evento `admin` não grava o ambiente. **A conferir no primeiro import (#163):** que a API SQL do WAE aceita o `if` dentro do `WHERE`.

A mensagem de erro (`blob3`) é texto que qualquer um consegue gravar pela rota `/api/rum` (ADR 015): o painel a mostra numa tabela, como texto. Nenhum painel usa o modo HTML, e um painel novo também não pode usar.

### Admin (`gabi_backend`, evento `admin`)

Colunas: `blob2` operação (`save`, `delete`, `prune`, `reindex`, `upload`), `blob3` resultado (`ok`/`erro`); `double1` duração (ms), `double2` status, `double3` itens afetados (`-1` quando a rota não informa; `0` no erro).

| Painel | Colunas | O que é |
| :--- | :--- | :--- |
| Operações do admin por dia | — | Operações que gravam ou apagam |
| Erros do admin por dia | `blob3` | Operações com resultado `erro`: status fora de 2xx, ou `prune` com falhas parciais |
| Operações do admin por tipo | `blob2`, `blob3`, `double1` | Quantas e duração p50/p95 por operação e resultado (`save`, `prune` e `reindex` entre elas) |
| Itens afetados pelo admin | `blob2`, `double3` | Itens por operação: apagados no `prune`, projetos mais itens do acervo no `reindex`, 1 nas outras. Fora as que não informam (`-1`) |

**A CPU** do Worker do site e das Functions do admin não está no WAE. Ela fica no painel nativo da Cloudflare (Workers & Pages → `gabi-archive` → Observability, e Workers & Pages → `s2gabbriela-admin`), nos dois links do topo do painel. Os links apontam para `https://dash.cloudflare.com/` sem o id da conta, que não vai para o JSON.

## Mudar um painel

1. Edite no Grafana e salve.
2. Exporte o JSON (Share → Export → "Export for sharing externally" **desligado**, para manter a variável `datasource`), troque `id` por `null` e substitua `grafana/gabi.json`.
3. Rode `npm test`. O `apps/web/tests/unit/grafana-dashboard.test.ts` recusa:
   - consulta a outro dataset, evento fora do esquema do ADR 015, ou coluna que o evento não grava (contada no `requestPoint`/`rumPoint`);
   - contagem ou percentil de evento do site sem o peso do gabi;
   - consulta do site sem o filtro de produção na coluna de ambiente do evento (`AND if(blobN = 'beta', 0, 1) = 1`, logo antes do filtro de tempo), ou com outra menção ao ambiente;
   - filtro de tempo pelos macros (`$timeFilter`);
   - id de conta ou token no JSON;
   - painel em modo HTML, célula fora dos formatos de texto (`auto`, `color-text`, `color-background`, `gauge`), link (`links`/`dataLinks` não vazio) ou variável do Grafana que injeta o dado (`${__value}`, `${__data}`, `${__field}`…), na chave direta ou num override (`fieldConfig.overrides`): o texto do RUM é gravável por qualquer um;
   - painel que este README não cita.

   O `apps/admin/tests/unit/grafana-dashboard.test.ts` confere as colunas do evento `admin` pelo `adminPoint`. Painel novo entra na tabela acima.
4. Commit e PR, como qualquer mudança. Campo novo num evento muda o esquema: ADR 015, o código que grava e os testes no mesmo PR.
