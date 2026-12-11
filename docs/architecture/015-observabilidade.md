# ADR 015: Observabilidade no Workers Analytics Engine (back agora, front depois)

**Status:** proposta (28/10/2026), **pendente de aprovação do dono na publicação**; o binding entra depois da publicação (ver "Implantação") · Issue: #160 (épico de observabilidade) · Relacionadas: ADR 011 (SSR na borda lendo o R2), ADR 009 (admin e Access), ADR 010 (banco de mídia no R2) · Irmã: [ADR 011 da trama](https://github.com/igorbeduin/trama/blob/main/docs/architecture/011-observabilidade.md) (igorbeduin/trama#85)

> **Atualizado pelo [ADR 020](./020-conta-e-dominio-da-gabi.md) (11/12/2026):** o beta do site passa a `*-gabi-archive.s2gabbriela.workers.dev`, e os datasets do Analytics Engine são gravados na conta da Gabi.

## Contexto

O gabi.archive não tem medição contínua de desempenho: só o painel nativo da Cloudflare (requisições, erros e CPU por Worker) e o `observability.enabled` do site. O site vai ser público. A cada requisição ele lê o banco no R2 (ADR 011), e o admin grava e apaga no mesmo bucket. Para otimizar e enxergar regressões, é preciso saber o tempo por tipo de página, quantas leituras do R2 cada página faz e quanto demoram as operações do admin.

A trama já escolheu o Workers Analytics Engine (WAE) para isso. Este ADR aplica a mesma escolha aqui, com datasets próprios.

## Opções Consideradas

| Opção | Prós | Contras | Veredito |
| :--- | :--- | :--- | :--- |
| **Workers Analytics Engine (WAE)** | Grava do próprio Worker e das Functions sem bloquear; consulta por SQL; plano gratuito; mesmo desenho da trama | Mais um binding por app; ler exige token de analytics | **Escolhida**, para back e front |
| Só o painel nativo da Cloudflare | Nada a fazer | Não sabe o que é uma leitura do R2 nem uma operação do admin | Continua, como complemento |
| Cloudflare Web Analytics (front) | Pronto para medir navegação | Mede só o front e só a navegação (não o Worker nem o admin), como a trama concluiu; põe script de terceiro no site público. **Dados dela não conferidos** (limites, retenção, cookies e custo não vieram conferidos na issue, e o agente não busca a página: ver `docs/agents/issue-tracker.md`, "Fontes externas") | Rejeitada (decisão da coordenação, 28/10/2026) |
| Serviço externo de APM | Painéis prontos | Manda dados para fora, com custo e mais um segredo | Rejeitada |

## Limites do WAE

Conferidos pela sessão coordenadora em 28/10/2026 e registrados no ADR 011 da trama, que é a fonte deste trecho:

- **Retenção:** 3 meses. Fonte: https://developers.cloudflare.com/analytics/analytics-engine/limits/
- **Por chamada de `writeDataPoint`:** até 20 blobs, 20 doubles e 1 índice de até 96 bytes. **Por invocação:** até 250 data points. Mesma fonte.
- **Binding e dataset:** `analytics_engine_datasets` (`binding`, `dataset`). O dataset é **criado na primeira gravação**, não no deploy. Consultar pela API SQL exige um token com **Account Analytics: Read**. Fonte: https://developers.cloudflare.com/analytics/analytics-engine/get-started/
- **Plano Workers Free:** 100.000 data points gravados e 10.000 consultas de leitura por dia, por conta. Fonte: https://developers.cloudflare.com/analytics/analytics-engine/pricing/
- **Pages Functions:** a configuração de Pages aceita `analytics_engine_datasets`. Isso foi conferido no `wrangler` instalado (4.151.3, lista `supportedPagesConfigFields`), não na documentação.
- **Não confirmado:** se o token de deploy do CI precisa de alguma permissão além das atuais para publicar com o binding. Se o deploy reclamar, é ação humana (Cloudflare).

## Decisão

### Datasets e bindings

- **`gabi_backend`**, binding **`GABI_BACKEND`**: no Worker do site (`apps/web/wrangler.jsonc`, só no `env.production`) e nas Functions do admin (`apps/admin/wrangler.toml`). O binding entrou depois da publicação do lote, na #186 (ver "Implantação").
- **`gabi_rum`**, binding **`GABI_RUM`**: o front do site, por uma rota própria `/api/rum` (#161). O binding e o limite de taxa (`RUM_LIMITER`) entram depois, como o do back (ver "Implantação").
- **Binding opcional:** sem ele (dev, E2E, `astro preview`), as métricas ficam desligadas. Os tipos estão em `apps/web/src/env.d.ts` e no `env` do `apps/admin/functions/_middleware.ts`.

### Esquema (`gabi_backend`)

`indexes[0]` é o índice do data point (um só, até 96 bytes); `blobs[0]` é sempre o tipo do evento.

| Evento | Quem grava | `indexes` | `blobs` | `doubles` |
| :--- | :--- | :--- | :--- | :--- |
| `request` | Middleware do site, requisição SSR amostrada (`apps/web/src/middleware.ts`, `apps/web/src/lib/metrics.ts`) | tipo de página | `request`, tipo de página, método (`GET`/`HEAD`/`POST`/`OUTRO`), ambiente (`beta`/`production`, #515) | status, duração até o fim do corpo (ms), leituras do R2, bytes lidos do R2, tempo das leituras de documento (ms), tempo do índice `db.json` (ms), peso (`1/taxa`) |
| `admin` | `_middleware.ts` das Functions, depois do Access, só operações que gravam ou apagam (`apps/admin/functions/lib/metrics.ts`) | operação | `admin`, operação (`save`, `delete`, `prune`, `reindex`, `upload`), `ok`/`erro` | duração (ms), status, itens afetados (`-1` quando a rota não informa; `0` no erro) |

- **Tipo de página** (`pageTypeOf`): o primeiro segmento do caminho, sem o `/en` (`home`, `showcase`, `archive`, `trabalhos`, `colagens`, `about`, `branding`, `contato`, `404`), ou `outra`. Nunca o slug nem a query.
- **Leituras do R2:** o middleware envolve o bucket (`countingBucket`), que conta cada `get` e soma o `size` do objeto. O tempo é medido no leitor do banco (`timedReader`): o `get` mais a leitura do corpo (`json()`), por documento, com o índice (`db.json`) à parte. Com leituras em paralelo, a soma pode passar do tempo de parede. Sem o binding do bucket (quando o site lê pela URL pública), as leituras e os bytes ficam em zero, mas o tempo continua sendo medido.
- **Fim do corpo:** o Astro faz streaming, e as leituras do banco nos componentes acontecem depois que a resposta começa. O ponto é gravado quando o corpo termina (o middleware lê o corpo e repassa). Se o corpo dá erro no meio (um componente que lança), o ponto sai com status 500. Se o visitante fecha a conexão antes, o ponto se perde.
- **Segunda passada:** `Astro.rewrite('/404')` e a página de erro do Astro rodam o middleware de novo. A segunda passada não mede outra vez (`firstPass`: marca em `locals.metricsStats` para o rewrite e no próprio `Request` para a página de erro, que usa outro `locals`), então cada requisição gera um ponto só.
- **Amostragem e peso:** a taxa vem de `GABI_METRICS_SAMPLE` (0 a 1; ausente, vazia ou inválida = 1). Para `outra` e `404`, que são bots e scanners, a taxa é no máximo 10% (`NOISE_RATE`). A decisão é tomada depois da resposta: qualquer resposta 404 (um slug inexistente em `/showcase/...`, por exemplo) também fica no teto de 10%. Cada ponto leva o peso `1/taxa`, e as consultas somam o peso para estimar o total.
- **Operações do admin:** `save` (PUT em `catalogs/:nome`, `config/site`, `showcase/:slug`), `delete` (DELETE em `media` e `showcase/:slug`), `prune`, `reindex` e `upload`. Leituras (GET, `db/check`) não entram.
- **Itens afetados do admin:**
  - `prune`: o tamanho de `deleted`; um `prune` que responde 200 com `failed` não vazio conta como `erro`;
  - `reindex`: projetos mais itens do acervo (`-1` se a resposta não traz os dois);
  - as outras operações: 1.
  - Só o corpo do `prune` e do `reindex` é lido, de um clone e depois de responder (`waitUntil`). Sem `waitUntil`, sai `-1`.
- **Duração:** tempo de parede (`Date.now()`), dominado pelo I/O do R2. Não é a CPU, que fica no painel nativo.

### Esquema (`gabi_rum`)

O esquema é do gabi (#161, decisão do dono em 03/11/2026: a trama ainda não definiu o RUM dela, igorbeduin/trama#86, e se alinha depois). Sem script de terceiro: o navegador manda um beacon para `POST /api/rum`, no próprio Worker do site.

**Coleta no navegador** (`apps/web/src/lib/rum-client.ts`, chamado uma vez por carga dura no `Layout.astro`):

- O Worker só põe `data-rum-sample` no `<html>` com `RUM_ENABLED=true`. Sem o atributo, o código do RUM nem é baixado.
- A visita é sorteada uma vez, com a taxa de `RUM_SAMPLE` (0 a 1; ausente ou inválida = 10%), no próprio script do layout (`rum-sample.ts`), antes de baixar o cliente (#550). O `installRum` recebe o resultado, sem sortear de novo. Fora da amostra, nada é observado e nem o `rum-client` nem o pacote `web-vitals` são baixados. O `rum-client` entra por `import()` sem `modulepreload` (plugin `gabi:rum-without-modulepreload` do `astro.config.mjs`), e o `web-vitals` é importado de dentro dele.
- O que juntou vai num beacon (`navigator.sendBeacon`, com `fetch` `keepalive` de reserva) cada vez que a página fica oculta (`visibilitychange` ou `pagehide`). Os ouvintes do envio entram já na instalação: uma visita que sai antes de o `web-vitals` carregar ainda manda o resto, sem os Web Vitals.
- Só observadores passivos (`PerformanceObserver` e ouvintes de evento): nenhum laço de `requestAnimationFrame` nem timer recorrente. Medido na #161: na home parada, 10 s com o RUM ligado custam ~1 ms a mais de script, uma vez só (a janela do `idle`), e nenhum layout ou recálculo de estilo a mais.

**Eventos** (envelope `{ v: 1, events: [...] }`, até 24 eventos e 8 KB):

| Evento | O que mede | `blobs` | `doubles` |
| :--- | :--- | :--- | :--- |
| `vital` | `web-vitals` 6.2.3 (`onLCP`, `onINP`, `onCLS`, `onTTFB`), da carga dura | `vital`, página, métrica, nota (`good`/`needs-improvement`/`poor`), tipo de navegação, ambiente | valor (ms; CLS sem unidade), peso |
| `media` | Resource Timing de todas as mídias do R2 (pela base `getMediaBaseUrl()`), somadas por página e tipo (`image`, `gif`, `video`). A imagem principal de cada case e os GIFs da home entram nessa soma: não há um evento por mídia, para não gravar a chave | `media`, página, tipo, ambiente | quantas, maior duração (ms), soma das durações (ms), bytes, peso |
| `longtask` | Long tasks, somadas por página | `longtask`, página, ambiente | quantas, soma (ms), maior (ms), peso |
| `idle` | Na home, uma janela de 5 s depois de 2 s sem entrada do visitante e com a aba visível, uma vez por visita (aba oculta no meio descarta a janela) | `idle`, `home`, ambiente | janela (ms), quadros longos (Long Animation Frames; `-1` = navegador sem suporte), duração deles (ms), long tasks na janela (`-1` sem suporte), animações CSS/WAAPI rodando, peso |
| `error` | `error` e `unhandledrejection` | `error`, página, mensagem normalizada, arquivo, ambiente | repetições, peso |

- `indexes[0]` é a página. **Página** = o tipo de página de `pageTypeOf`, o mesmo das métricas de back, do caminho em que o evento aconteceu. Os `vital` levam a página da carga dura.
- **Peso** = `1/RUM_SAMPLE`, posto pelo Worker, não pelo navegador.
- **Bytes das mídias:** o R2 público não manda `Timing-Allow-Origin`, então o navegador dá 0. A duração vale mesmo assim.
- **Quadros da home parada:** as animações da home (`pearl-wordmark`, colagens) são do GSAP, que não aparece em `getAnimations()`. O sinal de trabalho parado é o de quadros longos e long tasks, que só existem no Chromium. Contar quadros com um laço de `requestAnimationFrame` mediria o próprio laço e acordaria a página: está fora de propósito.
- **Erros:** a mensagem perde URLs, e-mails, caminhos (qualquer termo com `/` ou `\`), números (em qualquer sistema de numeração, `\p{N}`), marcação (`<>"'`` ` ``\`) e caracteres de controle, e é cortada em 120 caracteres, no navegador e de novo no Worker. A entrada é cortada em 512 caracteres antes das expressões (uma mensagem enorme sem espaços custaria tempo quadrático), sem o termo partido no fim (#241), e normalizada em NFKC, que leva `＠`, `﹫`, `²`, `①` e `１` à forma comum, com novo corte depois, já que o NFKC pode alongar o texto (#287); e o Worker recusa mensagem acima de 120. Mesmo assim, é texto que qualquer um consegue gravar: quem ler o `gabi_rum` (painel, consulta) trata os blobs como texto não confiável, nunca como HTML. O arquivo é só o nome de um script do próprio site (`/_astro/x.js`), ou `inline`, `externo` ou `promise`. No máximo 5 erros distintos por visita, com as repetições somadas.
- **Do `web-vitals` saem só** o nome, o valor, a nota e o tipo de navegação: nunca `id`, `entries` nem `navigationURL`. O build de atribuição não entra.
- **`ClientRouter` (limitação aceita pelo dono, 03/11/2026):** o site navega sem recarregar. O CLS e o INP de uma visita com navegações suaves ficam todos na página da carga dura, **em todos os navegadores**: a opção `reportSoftNavs` do `web-vitals`, que separaria as soft navigations no Chromium 151+, não é ligada.
- **CLS e INP por ocultação, não por visita:** o `web-vitals` reporta de novo o CLS e o INP a cada vez que a página fica oculta e o valor mudou (o visitante troca de aba, volta e interage). Sem o `id` (que não é enviado), as consultas não juntam os dois: cada ponto é uma amostra do valor naquela ocultação, e as visitas longas pesam um pouco mais.

**Rota** (`apps/web/src/pages/api/rum.ts`, lógica em `apps/web/src/lib/rum.ts`). O beacon não entra nas métricas de back (`request`/`outra`): o middleware pula a medição para `/api/rum`. A ordem:

1. `RUM_ENABLED` diferente de `true` → 404 (a rota não existe).
2. Método diferente de `POST` → 405.
3. `Origin` diferente da origem do site, ou ausente → 403.
4. Corpo acima de 8 KB (pelo `content-length` ou contando o que chega) → 413.
5. Limite por IP (binding `RUM_LIMITER`, 20 beacons por 60 s): acima → 429. O IP (`cf-connecting-ip`) é só a chave, em memória, e nunca vai para o ponto. **Sem o binding, a rota recusa tudo (503, falha fechada)**: ligar `RUM_ENABLED` exige o `RUM_LIMITER` junto. Só o E2E local aceita sem ele, com `RUM_ALLOW_NO_LIMIT=true` (`apps/web/playwright.config.ts`). Com o binding presente mas falhando numa chamada, segue (como a métrica que falha).
6. JSON inválido ou envelope fora do esquema (chave a mais, versão, nenhum evento ou mais de 24) → 400.
7. Senão, um ponto por evento válido, e 204. Um beacon vale no máximo o que um cliente de verdade manda: um evento por chave (a métrica; a página e o tipo de mídia; a página da long task; um `idle`; a página, a mensagem e o arquivo do erro), o último vencendo, e até 5 erros. Vinte e quatro eventos iguais viram um ponto só. **Esquema fechado:** evento com chave a mais ou a menos, tipo desconhecido, página fora da lista ou valor fora do domínio (negativo, não finito, acima do teto) é descartado.

**Binding de rate limiting** (dado conferido pelo dono em 03/11/2026 em https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/, "Last updated Oct 21, 2026", comentário na #161): bloco `ratelimits` no `wrangler.jsonc` (`name`, `namespace_id` com um inteiro positivo em string, único na conta, e `simple: { limit, period }`, `period` só 10 ou 60 s); em runtime, `const { success } = await env.RUM_LIMITER.limit({ key })`. O limite vale por local da Cloudflare e é eventualmente consistente: é um freio contra abuso, não uma cota exata. Exige wrangler 4.36.0 ou mais novo. A página não diz se o binding existe no plano Workers Free: se o deploy recusar, o RUM sobe sem ele e com `RUM_ENABLED=false`.

### Nada sensível

- Nunca e-mail do Access, IP, cookie, cabeçalho, chave de objeto do R2, título ou conteúdo.
- **Ambiente (#515, épico #511).** O site beta grava nos mesmos datasets da produção, então todo ponto do site leva o ambiente como último blob, sem mudar a posição dos outros. Ele vem do host da requisição, mas vira só um de dois valores fixos (`beta` em `*-gabi-archive.beduinigor.workers.dev`, `production` em qualquer outro host; `siteEnvOf` em `apps/web/src/lib/site-env.ts`): o host bruto nunca vai para o ponto, e um `Host` forjado só alterna entre os dois valores.
- O site não grava o caminho exato, só o tipo de página. O admin não grava a chave nem o nome do catálogo, só a operação.
- O RUM não grava cookie, `localStorage`, identificador da visita nem o caminho exato, e o IP só é a chave do limite de taxa.
- Os testes provam cada caso: `apps/web/tests/unit/metrics.test.ts`, `apps/web/tests/unit/rum.test.ts`, `apps/admin/tests/unit/metrics.test.ts` e o E2E `apps/web/tests/e2e/rum.spec.ts`.

### Falha não derruba nada

O `writeDataPoint` é síncrono e não é aguardado. Um erro do WAE é engolido (`recordSafely`). Um handler que lança grava status 500, e o erro segue para quem chamou. As métricas do admin rodam **depois** do Access (`_middleware.ts`).

### Duas cópias do contrato mínimo (#213)

`DataPoint`, `MetricsDataset` e `recordSafely` existem em `apps/web/src/lib/metrics.ts` e em `apps/admin/functions/lib/metrics.ts`, de propósito. A regra de dependência entre apps (`npm run -s agent:quality`) impede um app de importar do outro, e as duas saídas foram descartadas:

- **Pôr no `@gabi/catalog`:** o pacote é o banco de mídia (ADR 010); métricas do Worker e das Functions não são catálogo, e o `src/` dele não conhece `cloudflare:`.
- **Pacote novo (`@gabi/metrics`):** um workspace, um `package.json`, entradas no lockfile e na regra de dependência para três declarações de ~20 linhas, que só mudam junto com o esquema deste ADR.

As cópias ficam iguais: cada arquivo aponta para o outro, e mudar uma é mudar a outra no mesmo PR. Se o contrato crescer (outra função comum além do `recordSafely`), o pacote próprio volta à mesa.

### Orçamento de pontos por dia

A conta é a mesma da trama (100.000 pontos gravados por dia no plano gratuito). **Teto do gabi: 25.000 por dia (25% da conta)** (decisão da coordenação, 28/10/2026).

O site ainda não lançou. Os números abaixo são **estimativa**, não medição:

| Fonte | Conta | Pontos/dia |
| :--- | :--- | ---: |
| `request` (SSR) | 2.000 visitas × ~3 requisições SSR por visita | ~6.000 |
| `admin` | Algumas dezenas de operações por dia | < 100 |
| `gabi_rum` | 2.000 visitas × ~8 pontos (4 `vital`, `longtask`, `media`, `idle` na home) × 10% de amostragem | ~1.600 |
| **Total** | | **~7.700 (cerca de 31% do teto do gabi)** |

**Somado à trama** (~14.100 por dia, ADR 011 dela): ~21.800 de 100.000 por dia na conta.

**Volume vindo de fora:** depois do lançamento, qualquer um gera requisições (bots, scanners, 404 em rajada). Isso é limitado pela amostragem: `outra` e qualquer resposta 404 ficam no máximo em 10%, e o resto segue `GABI_METRICS_SAMPLE`, que pode baixar sem mudar o código. No RUM, quem manda beacons forjados direto para `/api/rum` passa pelo limite por IP (20 por 60 s; cada beacon vale no máximo 4 `vital`, 1 `idle`, 5 `error`, um `longtask` por página e um `media` por página e tipo, até 24 eventos) e pela checagem de `Origin`, que um script fora do navegador consegue forjar: o limite por IP é o freio de verdade. Nada no código impõe o teto de 25.000. Ele é um alvo de orçamento, conferido nas consultas. Uma rajada grande ainda pode gastar a cota da conta, que é dividida com a trama (`docs/security/threat-model.md`).

**Revisão:** com duas semanas de dados reais depois do lançamento, refazer esta tabela e ajustar `GABI_METRICS_SAMPLE` e a amostragem do RUM.

## Implantação

- **O código entra no lote, o binding não**, como na trama. Não foi confirmado que os tokens de deploy (o do admin é "só Cloudflare Pages: Edit") publicam com o binding, e um deploy quebrado derrubaria o lote inteiro. Sem o binding, as métricas ficam desligadas.
  - *Atualização (#341):* o token de deploy do admin é o mesmo do site, com Cloudflare Pages: Edit + Workers Scripts: Edit (resposta do dono de 12/11/2026).
- **Depois da publicação e do deploy conferido**, o binding entra no `env.production` do site e no `wrangler.toml` do admin, num deploy separado e acompanhado: #186, feito em 03/11/2026. No admin, o binding no topo do `wrangler.toml` vale também para os deploys de preview do Pages; se isso misturar dados, ele vai para um ambiente próprio.
- **RUM (#161):** o código entra sem os bindings e sem `RUM_ENABLED` em produção, então nada coleta. Ligar é uma issue `ready-for-human`: `GABI_RUM` (`analytics_engine_datasets`), `RUM_LIMITER` (`ratelimits`, com um `namespace_id` próprio) e `RUM_ENABLED`/`RUM_SAMPLE` no `env.production`, num deploy acompanhado.
- **O dataset aparece sozinho na primeira gravação.** Não é preciso criar recurso na Cloudflare.
- **Ler as métricas** (painel, consultas SQL) exige um token com Account Analytics: Read. Fica numa issue do épico, como na trama.

## Consequências

- Cada requisição SSR e cada operação do admin passam a custar um data point.
- Mudar o esquema (blobs, doubles, eventos) muda este ADR e os testes no mesmo PR.
- O RUM tem código (#161), mas fica desligado até o dono ligar `RUM_ENABLED` e os bindings `GABI_RUM` e `RUM_LIMITER` no `env.production`.
- O site passa a depender do pacote `web-vitals` (6.2.3, fixado; versão maior nova volta ao dono).
