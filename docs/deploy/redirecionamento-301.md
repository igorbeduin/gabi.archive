# Redirecionamento 301 do `workers.dev` antigo (#682)

Depois da virada para a conta da Gabi (#676), o endereço público antigo, `https://gabi-archive.beduinigor.workers.dev`, passa a responder **301** para o domínio novo, `https://s2gabbriela.com`, com o mesmo caminho e a mesma query. Assim não quebram os links compartilhados nem o que o Google indexou (#97).

**Quem publica: só o dono, na #684.** Nenhum script do `package.json`, workflow, roteiro nem o CI publica este Worker.

## O que é

| Item | Valor |
| :--- | :--- |
| Código | [`apps/redirect/src/redirect.ts`](../../apps/redirect/src/redirect.ts) (o 301) e [`apps/redirect/src/index.ts`](../../apps/redirect/src/index.ts) (o handler) |
| Config | [`apps/redirect/wrangler.jsonc`](../../apps/redirect/wrangler.jsonc), separada da do site (`apps/web/wrangler.jsonc`) |
| Worker | `gabi-archive`, o mesmo nome do site **na conta antiga** (`370d5c101aea1e534bbffe2ef0c7850c`, fixa na config) |
| URLs | `workers_dev: true` (o host antigo continua no ar, com o 301); `preview_urls: false` (sem o alias `beta` nem URLs de versão) |
| Bindings | Nenhum: não lê o R2 nem grava métricas |
| Resposta | `301` para qualquer método (HEAD e POST inclusive), sem corpo, com `Location: https://s2gabbriela.com<caminho><query>` e `Cache-Control: max-age=3600` |
| Testes | [`apps/redirect/tests/redirect.test.ts`](../../apps/redirect/tests/redirect.test.ts) (`npm test -w @gabi/redirect`) |

O destino é uma constante no código (`TARGET_ORIGIN`), nunca lido da requisição. O `Location` é a constante seguida do caminho e da query como chegaram: o acento codificado (`%C3%A9`) segue igual, e um caminho como `//evil.com` ou `/%2F%2Fevil.com` vira `https://s2gabbriela.com//evil.com`, um caminho do domínio novo, nunca outro host. O `Cache-Control` de uma hora existe porque um navegador guarda um 301 sem ele por tempo indeterminado: com ele, uma publicação errada some dos visitantes em até uma hora depois da volta atrás.

**Cuidado com o nome.** Publicar esta config substitui o site de produção da conta antiga pelo 301. Por isso: sempre com `--config apps/redirect/wrangler.jsonc`, a partir da raiz do repositório, e só na virada. Rodar o `wrangler deploy` dentro de `apps/redirect` usa a mesma config e tem o mesmo efeito.

## Antes de publicar

1. O domínio novo já serve o site: `curl -sI https://s2gabbriela.com/` responde `200` (a virada da #684). Sem isso, o 301 leva a um endereço fora do ar.
2. Um worktree limpo da `main`, com `npm ci` (exit 0). Os comandos abaixo usam o `wrangler` local (`./node_modules/.bin/wrangler`), nunca `npx`.
3. O login do `wrangler` com acesso à conta antiga, e o ambiente sem token nem conta de outro lugar, que trocariam a conta de destino. Todos os comandos abaixo começam com:

   ```bash
   env -u CLOUDFLARE_API_TOKEN -u CF_API_TOKEN -u CLOUDFLARE_API_KEY -u CF_API_KEY -u CLOUDFLARE_EMAIL -u CF_EMAIL -u CLOUDFLARE_ACCOUNT_ID ./node_modules/.bin/wrangler …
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

   A saída tem de dizer `No bindings found.` (sem R2, sem Analytics Engine, sem rate limit) e um envio de menos de 1 KiB.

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
- `workers_dev` e `preview_urls` ficam fora da versão: depois da volta, o host antigo continua no ar, e o alias `beta` e as URLs de versão continuam desligados. Se forem necessários de novo na conta antiga, é o `wrangler triggers deploy --env production` em `apps/web` (README, "Chaves fora da versão").
- Quem recebeu o 301 nesse meio-tempo pode tê-lo em cache por até uma hora (`Cache-Control`).

## O que não fazer

- **Não apague o app `gabi-archive` do Access antigo** nem tire o curinga `*-gabi-archive.beduinigor.workers.dev`: as versões antigas do Worker seguem atrás dele até a #685 (invariante 2).
- Não ponha esta config em script do `package.json`, workflow ou roteiro: o teste `apps/redirect/tests/redirect.test.ts` reprova a referência a ela nos `package.json` da raiz e dos apps, nos workflows, nas configs do site e do admin e no `promote.mjs`.
- Não troque o `account_id` desta config pela conta nova na troca de conta (#687): o 301 fica na antiga ([`valores-da-conta.md`](./valores-da-conta.md)).
