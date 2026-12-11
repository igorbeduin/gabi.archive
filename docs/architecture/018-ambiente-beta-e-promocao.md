# ADR 018: ambiente beta e promoção

**Status:** aceita pelo dono (17/11/2026, decisões D1 a D9 nos dois comentários dele na #511; pedido de seguir num comentário dele na #514, 18/11/2026); vale com o merge deste ADR pelo dono · Issue: #514 · Épico: #511 · Relacionadas: ADR 009 (admin e Access), ADR 010 (banco de mídia no R2), ADR 011 (SSR na borda), ADR 016 (invariantes de segurança; Atualização de 17/11/2026), #499 (Actions recusado por cobrança), #512 (Access nas URLs de versão), #520 (primeira promoção e ensaio de rollback), #521 (Access no lançamento), #97 (domínio próprio no lançamento)

> **Atualizado pelo [ADR 020](./020-conta-e-dominio-da-gabi.md) (11/12/2026):** os hosts mudam com a conta da Gabi. Produção do site em `s2gabbriela.com`, beta e versões em `*-gabi-archive.s2gabbriela.workers.dev`, projeto Pages `s2gabbriela-admin` (produção também em `admin.s2gabbriela.com`). O fluxo de beta e promoção não muda.

## Contexto

Hoje todo push verde na `main` publica direto na produção: o `deploy-web` roda `wrangler deploy` no Worker `gabi-archive` (`https://gabi-archive.beduinigor.workers.dev`), e o `deploy-admin` roda `wrangler pages deploy --branch=main` no Pages `gabi-archive-admin` ([`docs/deploy/README.md`](../deploy/README.md)). O dono quer um site beta ao lado, e a produção só muda por decisão dele. O desenho saiu de um conselho de agentes independentes com revisor (17/11/2026), registrado na #511; as decisões D1 a D9 são do dono, nos dois comentários dele de 17/11/2026 na mesma issue.

## Opções Consideradas

| Opção | Prós | Contras | Veredito |
| :--- | :--- | :--- | :--- |
| **Versões do Worker de produção, com alias `beta`** | A produção recebe exatamente o artefato que o beta serviu (código, assets, bindings), sem rebuild; a `main` continua a única branch de integração, e o `Closes #N` continua fechando a issue; a promoção local gasta 0 minuto de Actions | O beta usa os bindings de produção; sem Workers Logs nem `wrangler tail` no beta; `versions upload` não aplica as configurações fora da versão | **Escolhida (D1)** |
| Workers Previews no mesmo Worker | Beta isolado, com bindings, métricas e logs próprios; a doc da Cloudflare (página "compare workflows", a conferir) os indica para ambientes isolados | A promoção vira rebuild (mesmo tree, não o mesmo artefato); pede um teste antes | Plano B |
| Worker separado `gabi-archive-beta` | Beta isolado, com bindings, métricas e logs próprios | A promoção vira rebuild; precisa de hostname novo no Access antes do primeiro deploy | Plano B |
| Duas branches longas (`beta` → `main`) | A separação fica visível no git | Um PR para branch que não é a padrão não fecha issue pelo `Closes #N` (o commit só fecha ao chegar na `main`, isto é, na promoção), então a fila (`select.mjs`) voltaria a pegar issue já mergeada no beta; cada promoção roda o CI inteiro de novo e faz rebuild; muda pre-push, `/publicar-lote`, `plan.mjs` e a trama | Rejeitada |

## Decisão

- **O CI só envia ao beta.** O CI envia ao beta (`wrangler versions upload --preview-alias beta --tag <sha curto> --message <sha>`, com o mesmo `build:production` e a mesma conferência do `assert-production-dist.mjs`) só tree que passou por CI verde com E2E, ou o caminho 2.3 do `/publicar-lote` (Actions recusado, #499). O beta fica em `https://beta-gabi-archive.beduinigor.workers.dev`. O upload não muda nenhum tráfego de produção.
- **A produção muda só por promoção do dono** (`wrangler versions deploy <id>@100%`) de uma versão enviada assim, pelo comando local `promote:web` (padrão, 0 minuto de Actions, funciona com o Actions parado) ou pelo `promote.yml` (`workflow_dispatch`, só o dono dispara), os dois com o mesmo `promote.mjs` (D4). A promoção confere pela REST o sha na `main`, o CI verde com os E2E (ou a prova do caminho 2.3) e que a versão resolvida pela tag é a do alias `beta`. A prova do caminho 2.3 é declarativa: o `promote.mjs` a mostra e o dono confirma que foi ele quem enviou a versão; com o Actions de volta, promover só depois do rerun verde. O agente nunca promove.
- **Rollback sempre com id de versão explícito** (a produção anterior, lida da última tag `prod/*`). Nunca `wrangler rollback` sem id: ele volta para a versão enviada antes da última, que neste modelo pode ser um beta que nunca foi produção.
- **Admin (D2).** Admin beta no preview do Pages (`--branch=beta`, `beta.gabi-archive-admin.pages.dev`), com "Ver no site" abrindo o beta. O admin de produção (`--branch=main`) só muda na promoção, com o mesmo sha, e a promoção tem um caminho só do admin: uma correção que mexe só no admin não gera versão nova do site e mesmo assim pode ser promovida. Na promoção do admin, o caminho local faz rebuild do sha na máquina do dono; o `promote.yml` faz o build no Actions.
- **Bucket (D3).** O mesmo `gabi-archive-media` para beta e produção. O admin beta escreve no bucket de produção e mostra um aviso disso (#517). Mudança de formato do banco é **expand/contract**, também para o admin beta: primeiro promove-se um site que lê os dois formatos, só depois o admin passa a escrever o novo, e migrações com `--push` só depois da promoção. Um admin beta nunca escreve um formato que o site de produção não lê.
- **Registro de produção (D5).** Tag `prod/<data>-<n>`, imutável por convenção (o agente nunca cria, move nem apaga tag `prod/*`), + comentário "em produção (<sha>)" nas issues, sem label nova. Issue fechada = está no beta.
- **Deploy direto de emergência (D6).** Fica, só do dono, como exceção da invariante 7, junto com o disparo manual (o `workflow_dispatch` dos workflows de deploy, que hoje publicam na produção; depois da virada, o do `promote.yml`). Limites: só o dono o roda, com o login do wrangler, num worktree limpo da `main`, por um script explícito (`build:production` + `assert-production-dist.mjs` + `wrangler deploy --message <sha>`); depois, o dono grava a tag `prod/*` do sha e o comentário nas issues, como numa promoção. O agente nunca promove, faz rollback nem roda o deploy de emergência. O `wrangler deploy` também aplica as configurações fora da versão e põe a versão nova em 100%; o alias `beta` continua na versão em que estava até o próximo upload.
- **Quem abre o beta (D7).** Só Igor + Gabi, pela mesma policy do Access, nos curingas `*-gabi-archive.beduinigor.workers.dev` e `*.gabi-archive-admin.pages.dev` (login conferido em 18/11/2026, #512).
- **Métricas (D8).** Marcam o ambiente: um blob `beta`|`production`, derivado do host da requisição, no fim dos blobs do RUM e das métricas, sem mexer nas posições que o Grafana lê (#515); em produção antes do primeiro upload, com os painéis do Grafana na #529.
- **Selo (D9).** Um selo "BETA" discreto no site beta, só quando o host é o do beta (#515).
- As invariantes 2 e 7 do `AGENTS.md` mudam para cobrir o beta e a promoção ([ADR 016](./016-invariantes-de-seguranca.md), Atualização de 17/11/2026).

## Consequências

- O beta usa os bindings de produção (R2, só leitura; `GABI_RUM`, `GABI_BACKEND` e o `RUM_LIMITER`) e não tem Workers Logs nem `wrangler tail`.
- `versions upload` não aplica `workers_dev`, `preview_urls`, rotas, domínio nem cron; isso só sai por `wrangler triggers deploy` (ou `wrangler deploy`), passo do dono: uma vez na virada e sempre que essas chaves mudarem, inclusive quando entrar o domínio próprio (#97).
- `wrangler secret put` falha com beta à frente (a última versão enviada não está em produção). O site não tem segredos hoje; segredo novo só por `wrangler versions secret put` + promoção.
- Proibido editar vars, bindings ou segredos do Worker `gabi-archive` pelo dashboard: isso cria versão fora do registro de promoção.
- A Cloudflare só deixa voltar para as 100 versões mais recentes; o `promote.mjs` avisa quando o alvo de rollback estiver perto de sair dessa janela.
- No lançamento, o app do Access do site não é apagado: só o hostname de produção sai do Access, e o beta e as URLs de versão continuam atrás dele (invariante 2).
- O beta é build de produção: canonical e OG apontam para o domínio de produção (`site` do `astro.config.mjs`). Inofensivo, porque o beta fica atrás do Access.
- **Gatilhos para trocar para o plano B** (Workers Previews ou Worker separado): o beta precisar de logs (`wrangler tail` e Workers Logs não mostram tráfego de URL de versão), métricas ou vars separadas; o alias `beta` não andar a cada upload; o Access não cobrir o alias; o site ganhar Durable Objects (URLs de versão não existem para eles).
- **Transição.** Este ADR vem antes do código, na ordem da #511. Até a virada (#518 e #519), o `deploy-web` ainda roda `wrangler deploy` e o `deploy-admin` ainda publica com `--branch=main` a cada push verde; os scripts e o `promote.mjs` são da #516, e o workflow, os roteiros, as guardas e as docs de deploy, da #518.
