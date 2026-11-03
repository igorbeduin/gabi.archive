# ADR 015: Observabilidade no Workers Analytics Engine (back agora, front depois)

**Status:** proposta (28/10/2026), **pendente de aprovação do dono na publicação**; o binding entra depois da publicação (ver "Implantação") · Issue: #160 (épico de observabilidade) · Relacionadas: ADR 011 (SSR na borda lendo o R2), ADR 009 (admin e Access), ADR 010 (banco de mídia no R2) · Irmã: [ADR 011 da trama](https://github.com/igorbeduin/trama/blob/main/docs/architecture/011-observabilidade.md) (igorbeduin/trama#85)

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
- **`gabi_rum`**: o front do site, por uma rota própria `/api/rum`. Fica só decidido aqui; **a implementação vem numa issue do épico**.
- **Binding opcional:** sem ele (dev, E2E, `astro preview`), as métricas ficam desligadas. Os tipos estão em `apps/web/src/env.d.ts` e no `env` do `apps/admin/functions/_middleware.ts`.

### Esquema (`gabi_backend`)

`indexes[0]` é o índice do data point (um só, até 96 bytes); `blobs[0]` é sempre o tipo do evento.

| Evento | Quem grava | `indexes` | `blobs` | `doubles` |
| :--- | :--- | :--- | :--- | :--- |
| `request` | Middleware do site, requisição SSR amostrada (`apps/web/src/middleware.ts`, `apps/web/src/lib/metrics.ts`) | tipo de página | `request`, tipo de página, método (`GET`/`HEAD`/`POST`/`OUTRO`) | status, duração até o fim do corpo (ms), leituras do R2, bytes lidos do R2, tempo das leituras de documento (ms), tempo do índice `db.json` (ms), peso (`1/taxa`) |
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

### Esquema (`gabi_rum`, a implementar)

O RUM do site: uma rota `/api/rum` recebe as métricas de navegação do próprio site (o mesmo formato que a trama definir no RUM dela), com **amostragem configurável por variável de ambiente, começando em 10%**. Sem script de terceiro.

### Nada sensível

- Nunca e-mail do Access, IP, cookie, cabeçalho, chave de objeto do R2, título ou conteúdo.
- O site não grava o caminho exato, só o tipo de página. O admin não grava a chave nem o nome do catálogo, só a operação.
- Os testes provam cada caso: `apps/web/tests/unit/metrics.test.ts` e `apps/admin/tests/unit/metrics.test.ts`.

### Falha não derruba nada

O `writeDataPoint` é síncrono e não é aguardado. Um erro do WAE é engolido (`recordSafely`). Um handler que lança grava status 500, e o erro segue para quem chamou. As métricas do admin rodam **depois** do Access (`_middleware.ts`).

### Orçamento de pontos por dia

A conta é a mesma da trama (100.000 pontos gravados por dia no plano gratuito). **Teto do gabi: 25.000 por dia (25% da conta)** (decisão da coordenação, 28/10/2026).

O site ainda não lançou. Os números abaixo são **estimativa**, não medição:

| Fonte | Conta | Pontos/dia |
| :--- | :--- | ---: |
| `request` (SSR) | 2.000 visitas × ~3 requisições SSR por visita | ~6.000 |
| `admin` | Algumas dezenas de operações por dia | < 100 |
| `gabi_rum` (quando existir) | 2.000 visitas × ~3 pontos × 10% de amostragem | ~600 |
| **Total** | | **~6.700 (cerca de 27% do teto do gabi)** |

**Somado à trama** (~14.100 por dia, ADR 011 dela): ~20.800 de 100.000 por dia na conta.

**Volume vindo de fora:** depois do lançamento, qualquer um gera requisições (bots, scanners, 404 em rajada). Isso é limitado pela amostragem: `outra` e qualquer resposta 404 ficam no máximo em 10%, e o resto segue `GABI_METRICS_SAMPLE`, que pode baixar sem mudar o código. Nada no código impõe o teto de 25.000. Ele é um alvo de orçamento, conferido nas consultas. Uma rajada grande ainda pode gastar a cota da conta, que é dividida com a trama (`docs/security/threat-model.md`).

**Revisão:** com duas semanas de dados reais depois do lançamento, refazer esta tabela e ajustar `GABI_METRICS_SAMPLE` e a amostragem do RUM.

## Implantação

- **O código entra no lote, o binding não**, como na trama. Não foi confirmado que os tokens de deploy (o do admin é "só Cloudflare Pages: Edit") publicam com o binding, e um deploy quebrado derrubaria o lote inteiro. Sem o binding, as métricas ficam desligadas.
- **Depois da publicação e do deploy conferido**, o binding entra no `env.production` do site e no `wrangler.toml` do admin, num deploy separado e acompanhado: #186, feito em 03/11/2026. No admin, o binding no topo do `wrangler.toml` vale também para os deploys de preview do Pages; se isso misturar dados, ele vai para um ambiente próprio.
- **O dataset aparece sozinho na primeira gravação.** Não é preciso criar recurso na Cloudflare.
- **Ler as métricas** (painel, consultas SQL) exige um token com Account Analytics: Read. Fica numa issue do épico, como na trama.

## Consequências

- Cada requisição SSR e cada operação do admin passam a custar um data point.
- Mudar o esquema (blobs, doubles, eventos) muda este ADR e os testes no mesmo PR.
- O front (RUM) tem decisão, mas não implementação: até a issue dele, só o back é medido.
