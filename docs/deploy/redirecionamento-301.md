# Redirecionamento 301 do `workers.dev` antigo (#682)

Depois da virada para a conta da Gabi (#676), o endereço público antigo, `https://gabi-archive.beduinigor.workers.dev`, passa a responder **301** para o domínio novo, `https://s2gabbriela.com`, com o mesmo caminho e a mesma query. Assim não quebram os links compartilhados nem o que o Google indexou (#97).

**Quem publica: só o dono, na #684.** Nenhum script do `package.json`, workflow, roteiro nem o CI publica este Worker.

## O que é

| Item | Valor |
| :--- | :--- |
| Código | [`apps/redirect/src/redirect.ts`](../../apps/redirect/src/redirect.ts) (o 301), [`apps/redirect/src/index.ts`](../../apps/redirect/src/index.ts) (o handler) e o destino, `SITE_PRODUCTION_ORIGIN` de [`packages/catalog/src/cloudflare-account.ts`](../../packages/catalog/src/cloudflare-account.ts) |
| Config | [`apps/redirect/wrangler.jsonc`](../../apps/redirect/wrangler.jsonc), separada da do site (`apps/web/wrangler.jsonc`) |
| Worker | `gabi-archive`, o mesmo nome do site **na conta antiga** (`370d5c101aea1e534bbffe2ef0c7850c`, fixa na config) |
| URLs | `workers_dev: true` (o host antigo continua no ar, com o 301); `preview_urls: false` (sem o alias `beta` nem URLs de versão) |
| Bindings | Nenhum: não lê o R2 nem grava métricas |
| Resposta | `301` para qualquer método (HEAD e POST inclusive), sem corpo, com `Location: https://s2gabbriela.com<caminho><query>` e `Cache-Control: max-age=3600`. Se a requisição já chegou a `s2gabbriela.com` (o Worker publicado na conta errada), `500` com `Cache-Control: no-store`, em vez de um laço de 301 |
| Testes | [`apps/redirect/tests/redirect.test.ts`](../../apps/redirect/tests/redirect.test.ts) (`npm test -w @gabi/redirect`) |

O destino (`TARGET_ORIGIN`) é o `SITE_PRODUCTION_ORIGIN` do módulo dos valores da conta, embutido no bundle quando o Worker é publicado, nunca lido da requisição; o teste reprova o host antigo e qualquer `workers.dev`. O `Location` é a constante seguida do caminho e da query como chegaram: o acento codificado (`%C3%A9`) segue igual, e um caminho como `//evil.com` ou `/%2F%2Fevil.com` vira `https://s2gabbriela.com//evil.com`, um caminho do domínio novo, nunca outro host. O `Cache-Control` de uma hora existe porque um navegador guarda um 301 sem ele por tempo indeterminado: com ele, uma publicação errada some dos visitantes em até uma hora depois da volta atrás.

**Cuidado com o nome.** Publicar esta config substitui o site de produção da conta antiga pelo 301. Por isso: sempre com `--config apps/redirect/wrangler.jsonc`, a partir da raiz do repositório, e só na virada. Rodar o `wrangler deploy` dentro de `apps/redirect` usa a mesma config e tem o mesmo efeito.

## Antes de publicar

1. A virada da #684 já fez, nesta ordem, os passos anteriores: os secrets `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` do GitHub trocados pelos da conta nova, a #687 mergeada e a versão promovida na conta nova. Antes disso, o CI e o `/promover` ainda falam com o `gabi-archive` da conta antiga, e uma promoção tiraria o 301 do ar sem aviso.
2. O domínio novo já serve o site: `curl -sI https://s2gabbriela.com/` responde `200`. Sem isso, o 301 leva a um endereço fora do ar.
3. Um worktree limpo da `main`, com `npm ci` (exit 0), **sem `.env` nem `.env.local`** na raiz nem em `apps/redirect`: o `wrangler` lê esses arquivos sozinho, e um `CLOUDFLARE_ACCOUNT_ID` ou um token dali trocaria a conta de destino. Confira com `ls -a .env .env.local apps/redirect/.env apps/redirect/.env.local`, que tem de responder que nenhum existe. Os comandos abaixo usam o `wrangler` local (`./node_modules/.bin/wrangler`), nunca `npx`.
4. O login do `wrangler` com acesso à conta antiga, e o ambiente sem token de outro lugar e com a conta antiga explícita. Todos os comandos abaixo começam com:

   ```bash
   env -u CLOUDFLARE_API_TOKEN -u CF_API_TOKEN -u CLOUDFLARE_API_KEY -u CF_API_KEY -u CLOUDFLARE_EMAIL -u CF_EMAIL -u CLOUDFLARE_ENV CLOUDFLARE_ACCOUNT_ID=370d5c101aea1e534bbffe2ef0c7850c ./node_modules/.bin/wrangler …
   ```

   (abaixo, abreviado como `wrangler`). `wrangler whoami` deve listar a conta `370d5c101aea1e534bbffe2ef0c7850c`.

## Publicar (#684)

1. **Anote a versão do site em produção na conta antiga** (o alvo da volta atrás), sem mudar nada:

   ```bash
   wrangler deployments status --config apps/redirect/wrangler.jsonc
   ```

   Guarde o id da versão em 100% e registre-o no comentário da #684 antes do passo 3.

2. **Confira sem publicar:**

   ```bash
   wrangler deploy --dry-run --config apps/redirect/wrangler.jsonc
   ```

   A saída tem de dizer `No bindings found.` (sem R2, sem Analytics Engine, sem rate limit) e um envio por volta de 1 KiB (0,90 KiB no dry-run da #682).

3. **Publique:**

   ```bash
   wrangler deploy --config apps/redirect/wrangler.jsonc --message "301 para s2gabbriela.com (#684)"
   ```

   Leia o que o `wrangler` perguntar antes de confirmar. Ele aplica junto o `workers_dev: true` e o `preview_urls: false`. Anote o id da versão nova na #684.

## Conferir com curl

```bash
OLD=https://gabi-archive.beduinigor.workers.dev
# Raiz: 301 para a raiz do domínio novo.
curl -sI "$OLD/" | grep -iE '^(HTTP|location|cache-control)'
# Esperado: HTTP/2 301, location: https://s2gabbriela.com/, cache-control: max-age=3600

# Caminho e query preservados.
curl -sI "$OLD/en/about?x=1" | grep -i '^location'
# Esperado: location: https://s2gabbriela.com/en/about?x=1

# Acento codificado preservado.
curl -sI "$OLD/trabalhos/caf%C3%A9" | grep -i '^location'
# Esperado: location: https://s2gabbriela.com/trabalhos/caf%C3%A9

# //host continua no domínio novo (o --path-as-is impede o curl de mexer no caminho).
curl -sI --path-as-is "$OLD//evil.com" | grep -i '^location'
# Esperado: location: https://s2gabbriela.com//evil.com

# HEAD e a cadeia até o site: 301 e depois 200.
curl -sIL "$OLD/en/about" | grep -i '^HTTP'
```

Se algum `location` sair diferente, volte atrás (abaixo) e registre o que viu na #684.

## Voltar atrás

O site antigo volta com a versão anotada no passo 1 (código, assets e bindings da versão):

```bash
wrangler rollback <id anotado no passo 1> --config apps/redirect/wrangler.jsonc --message "volta do 301 (#684)"
```

- **Sempre com o id.** Sem ele, o `wrangler rollback` volta para a versão enviada antes da última, que pode ser um beta que nunca foi produção (README, "Rollback sempre por id").
- O `--config` só serve para apontar o nome `gabi-archive` e a conta antiga: o rollback não envia o código do 301.
- `workers_dev` e `preview_urls` ficam fora da versão: depois da volta, o host antigo continua no ar, e o alias `beta` e as URLs de versão continuam desligados. Depois da virada o beta e as versões moram na conta nova e não precisam voltar na antiga. **Não rode o `wrangler triggers deploy` do `apps/web` contra a conta antiga:** depois da #687, a config dele tem as rotas do domínio novo e nenhuma conta fixa.
- A volta só sobe um site que funciona enquanto os recursos da conta antiga existirem (o bucket e as métricas que a versão antiga usa). Depois da limpeza da #685, ela sobe um site quebrado.
- Quem recebeu o 301 nesse meio-tempo pode tê-lo em cache por até uma hora (`Cache-Control`).

## O que não fazer

- **Não apague o app `gabi-archive` do Access antigo** nem tire o curinga `*-gabi-archive.beduinigor.workers.dev`: as versões antigas do Worker seguem atrás dele até a #685 (invariante 2).
- Não ponha esta config em script do `package.json`, workflow ou roteiro: o teste `apps/redirect/tests/redirect.test.ts` reprova a referência a ela nos `package.json` da raiz e dos apps, nos workflows, nas configs do site e do admin e no `promote.mjs`.
- Não troque o `account_id` desta config pela conta nova na troca de conta (#687): o 301 fica na antiga ([`valores-da-conta.md`](./valores-da-conta.md)).
