# Cópia do bucket para a conta da Gabi (#681)

Roteiro do `npm run db:bucket-copy`, que copia o bucket de mídia `gabi-archive-media` da conta antiga (`370d5c101aea1e534bbffe2ef0c7850c`) para o bucket de mesmo nome na conta da Gabi (`a33275b2ad5d7e84c10312721f51919d`, #679). O épico é a #676. A cópia roda duas vezes: no ensaio (#683) e na virada (#684).

**Só o dono roda**, no terminal dele, com um token por conta. O agente não roda nenhum subcomando, nem a simulação: todos falam com a API da Cloudflare com os tokens das duas contas.

## O que garante que a cópia está certa

Os campos da API de objetos do R2 foram **lidos pelo agente** em 11/12/2026, numa exceção temporária da regra de fontes externas (`docs/agents/issue-tracker.md`, "Exceção temporária: #681"), nas páginas https://developers.cloudflare.com/api/r2/objects/methods/list/ e https://developers.cloudflare.com/api/r2/objects/methods/get/, e, por extensão do dono no mesmo dia (#829), na https://developers.cloudflare.com/api/r2/objects/methods/put/ (Upload Object). A versão em Markdown das três (`index.md` no mesmo caminho) se diz da versão "2027-04-01.air" e cita como origem o host `docs.cf-api-docs.workers.dev`. A Upload Object não lista cabeçalho de Cache-Control no PUT: o `cf-r2-cache-control` que a cópia mandava passou sem erro e sem efeito (o verify do ensaio da #683 achou os 404 objetos sem `cacheControl`). A cópia manda agora o `Cache-Control` padrão, o mesmo que o `wrangler r2 object put` do projeto (wrangler 4.151.3, `putRemoteObject`) manda para esse endpoint; quem prova que ficou certo é, de novo, o `verify`. Por isso a prova da cópia não depende dessa leitura. Ela vem do próprio resultado:

| Salvaguarda | O que pega |
| :--- | :--- |
| **Backup local do bucket inteiro** antes de qualquer escrita, com `manifest.json` e `SHA256SUMS` | Sempre há uma cópia fora das duas contas. O `sha256sum -c` confere o backup sem este código. |
| A lista é lida por dois caminhos de paginação (`cursor` e `start_after`), que têm de dar o mesmo resultado; página cheia sem `is_truncated` seguida de mais objetos é erro | Paginação lida errado, ou lista cortada sem aviso. |
| Todo objeto da lista tem de trazer `contentType` e `cacheControl`, senão o backup para antes de baixar | A API não devolver os metadados na lista: sem eles, o `verify` não teria com o que comparar. |
| Cada download é conferido pelo tamanho, pelo md5 quando o etag é um md5 simples, e pelos cabeçalhos `Content-Type` e `Cache-Control` do Get Object quando vêm | Download corrompido ou pela metade; lista e objeto discordando. |
| A origem é listada de novo no fim do backup | Alguém salvou no painel durante o backup. |
| A cópia confere cada arquivo do backup (sha256) antes de enviar | Backup alterado no disco. |
| A cópia recusa metadado que não sabe gravar, antes de gravar qualquer coisa | Perda silenciosa de metadado (só `contentType` e `cacheControl` são copiados). |
| A cópia recusa quando o destino é o próprio bucket de origem, e o `--push` exige `--to=<conta>/<bucket>` igual ao destino do ambiente | Conta ou bucket trocados no ambiente. |
| Com `--push`, a cópia recusa regravar um objeto que o destino gravou depois do início do backup (salvo `--allow-overwrite-newer`) | Backup velho por cima de edição feita no painel novo depois dele. |
| O backup só fica dentro do repositório em `packages/catalog/.bucket-backup/` (fora do git) | 540 MB de mídia indo parar num commit. |
| Sem `--push`, nada é gravado. Nada é apagado, nunca, em nenhum dos dois lados | Invariante 3. |
| O `verify` baixa cada objeto do destino e compara sha256, tamanho e metadados (da lista e dos cabeçalhos do Get Object) com o backup; falta ou sobra também é erro | Qualquer diferença entre o destino e a origem. |
| Com `R2_SRC_*`, o `verify` confere que a origem não mudou desde o backup, inclusive só nos metadados | Edição feita depois do backup, que a cópia final perderia. |
| Com `--public-base`, o `verify` confere a URL pública: status, `Content-Type`, `Cache-Control` e CORS | Bucket sem política de CORS, domínio da mídia mal ligado. |

Uma conferência a mais, independente do código: a contagem de objetos e o tamanho do relatório têm de bater com os da página do bucket no painel da Cloudflare (R2 → `gabi-archive-media` → Metrics), nas duas contas.

## Tokens

Dois **Account API tokens**, um em cada conta, criados pelo dono no painel de cada conta (caminho e nomes vistos no painel em 11/12/2026; podem mudar): **Settings → Access management → Account API tokens → Create token → Start from scratch**, escopo **Entire Account**:

- **Origem (conta antiga):** permissão **Workers R2 Storage**, nível **Read**. Só lê.
- **Destino (conta da Gabi):** permissão **Workers R2 Storage**, nível **Edit**.
- **Token expiration:** para o dia (Custom). **Um par novo a cada execução** (o ensaio, a virada), revogado no fim dela: o par do ensaio não serve para a virada.
- **Client IP Address Filtering** (opcional): o IP atual da máquina do dono, para um token vazado não servir de outro lugar.

Sem cofre: o token vive só aquele dia, então vai do painel direto para o `read -rs` abaixo e é revogado no fim.

**Token preso ao bucket não serve** (ensaio da #683, 11/12/2026, #827). O token criado pela página do R2 ("Object Read only", "Apply to specific buckets only" = `gabi-archive-media`) levou 403 `[10000] Authentication error` no List Objects, embora o `tokens/verify` da conta o desse como `active`. O mesmo List Objects respondeu 200 com os tokens de conta acima, nas duas contas. A referência da API do List Objects (lida pelo agente em 11/12/2026, exceção da #681) lista as permissões por bucket entre as aceitas, mas não foi o que aconteceu. Chaves S3 presas ao bucket seriam a outra saída, com outro cliente; usar ou não na virada é decisão do dono na #684.

**O risco do token de conta.** O do destino alcança, enquanto vale, tudo o que a edição do R2 alcança na conta da Gabi: buckets, objetos e a configuração deles. O que for mudado nesse tempo continua depois da revogação. O da origem só lê, mas lê todos os buckets da conta antiga. Qualquer programa que rode no terminal com o token exportado o recebe, inclusive as dependências que o `npm run db:bucket-copy` carrega. O script nunca apaga (`packages/catalog/tests/remote-write-flag.test.ts`) e só grava com `--push` e `--to=<conta>/<bucket>` iguais ao destino do ambiente. O resto se limita assim:

- um terminal novo, só para a cópia, fechado no fim;
- o token do destino só entra no passo 3 (o `backup` lê só a origem);
- expiração para o dia e revogação no fim;
- no fim, a lista de buckets da conta da Gabi e as Settings do `gabi-archive-media` (acesso público, CORS, regras de ciclo de vida) sem mudança inesperada.

Os valores entram no terminal sem aparecer na tela nem no histórico. Nunca no `.env`, em issue, chat ou log.

```bash
export R2_SRC_ACCOUNT_ID=370d5c101aea1e534bbffe2ef0c7850c R2_SRC_BUCKET=gabi-archive-media
export R2_DST_ACCOUNT_ID=a33275b2ad5d7e84c10312721f51919d R2_DST_BUCKET=gabi-archive-media
read -rs -p 'Token da origem: ' R2_SRC_TOKEN && export R2_SRC_TOKEN && echo
```

E antes do primeiro `copy` (o passo 3 do ensaio e da virada), o do destino:

```bash
read -rs -p 'Token do destino: ' R2_DST_TOKEN && export R2_DST_TOKEN && echo
```

O script nunca lê o `CLOUDFLARE_API_TOKEN`: cada lado usa só o token dele. Ao terminar, tire os tokens do terminal, para nenhum programa aberto depois nele (uma sessão de agente, por exemplo) herdá-los:

```bash
unset R2_SRC_TOKEN R2_DST_TOKEN
```

## Ensaio (#683)

1. **Backup.** `npm run db:bucket-copy -- backup`. Cria `packages/catalog/.bucket-backup/gabi-archive-media-<data>/` (fora do git) e imprime o caminho absoluto no fim. Uns 540 MB. Use esse caminho absoluto no `--from` dos passos seguintes: um caminho relativo é lido a partir de `packages/catalog`, não da raiz. Rode do checkout principal e deixe o caminho padrão: um `--out` em outro checkout do repositório passaria pela checagem e poderia ir parar num commit de lá.
2. **Confira o backup sem o script:** `(cd <pasta do backup> && sha256sum -c --quiet SHA256SUMS)`, que não imprime nada e sai com 0 quando está tudo certo. Compare `objectCount` e `totalBytes` do `manifest.json` com o painel da conta antiga.
3. **Simulação.** `npm run db:bucket-copy -- copy --from=<pasta>`. Mostra o que falta, o que mudou, o que é igual e o que sobra, e não grava nada. No primeiro ensaio, tudo falta.
4. **Cópia.** `npm run db:bucket-copy -- copy --from=<pasta> --push --to=a33275b2ad5d7e84c10312721f51919d/gabi-archive-media`. Grava o que falta ou mudou e roda o `verify` sozinho. Tem de terminar com `CÓPIA CONFERIDA` e código de saída 0. O relatório fica em `verify-<data>.json`, na pasta do backup.
5. **URL pública**, depois de ligar `media.s2gabbriela.com` ao bucket novo (#97), com a política de CORS do `media-database.md`: `npm run db:bucket-copy -- verify --from=<pasta> --public-base=https://media.s2gabbriela.com`.
6. Cole o resumo do relatório (o texto de `CÓPIA CONFERIDA` até o fim, sem os tokens) num comentário da #683.

**Queda de conexão.** Cada chamada à API (lista, download e PUT) tenta de novo até 3 vezes quando a rede falha (conexão cortada, tempo esgotado, 429 ou 5xx; o teto cresce com o tamanho do objeto, ~1 min nos pequenos e ~17 min no vídeo), com um aviso `tentando de novo (2/3)` na tela (#828). Um 403, um 404 ou bytes que não batem param na hora, sem nova tentativa. Se ainda assim parar por rede, rode o mesmo comando de novo: o `backup` recomeça do zero numa pasta nova, e o `copy --push` grava só o que ainda falta ou mudou. A conferência da URL pública (`--public-base`) não tenta de novo: se cair, rode o `verify` de novo, que só lê.

O teste do painel no ensaio (subir e apagar uma mídia, #683) grava só no bucket novo. Se alguma mídia de teste ficar lá, o `verify` da virada a mostra em "Sobram". Ela sai pelo painel, não por este script, que nunca apaga.

## Virada (#684)

1. A Gabi para de editar e nenhuma aba do painel antigo tem alteração pendente.
2. **Backup novo**, numa pasta nova: `npm run db:bucket-copy -- backup`.
3. `npm run db:bucket-copy -- copy --from=<pasta nova> --push --to=a33275b2ad5d7e84c10312721f51919d/gabi-archive-media`. Só envia o que mudou desde o ensaio, e termina com o `verify`.
4. O `verify` desse passo já roda com `R2_SRC_*` no ambiente, então confere também que a origem não mudou desde o backup. Tem de terminar com `CÓPIA CONFERIDA`, sem sobras nem mudanças na origem.
5. Siga a #684 (secrets, merge do #820, promoção). Depois do domínio, rode o passo 5 do ensaio de novo.

**Depois da virada, o `copy --push` nunca mais roda contra o bucket novo.** Ele é dono do conteúdo desde então: a Gabi edita lá, e um `verify` que acusa diferenças só diz que ela editou. O script recusa regravar o que o destino gravou depois do backup, mas a regra vale por si.

Guarde a pasta do backup da virada até a #685 fechar: é a cópia do bucket fora das duas contas.

## Se algo der errado

- **Erro no backup:** nada foi gravado em lugar nenhum. Leia a mensagem: download que não bate, origem que mudou no meio (alguém salvou) ou chave que não vira caminho. Rode o backup de novo numa pasta nova.
- **`copy` recusa metadado:** algum objeto da origem tem metadado além de `contentType` e `cacheControl`. Nada foi gravado. Abra uma issue com a lista: a cópia precisa aprender a gravar esse campo antes.
- **`verify` acusa `storage_class`:** a classe de armazenamento vem da configuração do bucket de destino, e recopiar não a muda. Confira a classe padrão do bucket novo no painel (tem de ser Standard).
- **Backup para com "Content-Type do Get Object" ou "Cache-Control do Get Object" em todo objeto, com o mesmo valor** (por exemplo `application/octet-stream` ou `no-store`): o cabeçalho é da API, não do objeto. Nada foi gravado. Abra uma issue com a mensagem, sem forçar nada: a conferência pelos cabeçalhos precisa mudar antes.
- **Backup para com "sem contentType ou cacheControl":** algum objeto da origem não tem um dos dois (ou a API não os devolveu na lista). Nada foi baixado. Abra uma issue com a lista antes de seguir.
- **`verify` com diferenças, antes da virada:** o `copy --push` com o mesmo backup recusa regravar o que ele próprio gravou (o destino gravou depois do início do backup). Faça um backup novo e rode o `copy --push` com ele, ou, se ninguém editou no painel novo, rode de novo com `--allow-overwrite-newer`. Se a mesma diferença voltar (o mesmo metadado perdido em todo objeto, por exemplo), pare e abra uma issue: a gravação pela API não está fazendo o que o script espera. Depois da virada, não: veja o aviso no fim da seção "Virada".
- **Voltar atrás:** a origem nunca é alterada. Enquanto a Gabi não editar no painel novo, basta não seguir com a virada (#684, "Voltar atrás").
