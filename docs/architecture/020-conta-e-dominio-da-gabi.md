# ADR 020: conta Cloudflare e domínio da Gabi

**Status:** proposta, vale com o merge do dono na virada (#684) · Issue: #687 · Épico: #676 · Atualiza: ADR 016 (invariante 2, Atualização de 11/12/2026), ADR 018 (hosts do beta e da produção), ADR 010 (URL pública do bucket), ADR 011 (endereço do site), ADR 009 (projeto Pages do admin), ADR 015 (hosts do `siteEnvOf`) · Relacionadas: #678, #679, #681, #682, #683, #97, #521, #818

## Contexto

Até aqui, o site, o painel e o bucket moravam na conta Cloudflare do dono (`370d5c101aea1e534bbffe2ef0c7850c`), com o site em `gabi-archive.beduinigor.workers.dev`, o painel em `gabi-archive-admin.pages.dev` e a mídia no `r2.dev` do bucket. Em 01/12/2026 o dono decidiu, no chat, que a Gabi passa a ser titular da conta e do domínio, e que ele mantém acesso total como Super Administrator, com o próprio login (#676).

A Gabi criou a conta, registrou `s2gabbriela.com` e ativou o R2 (#678). Em 11/12/2026, na call com ela, o dono preparou a conta (#679, comentário com os valores): bucket `gabi-archive-media` com o domínio `media.s2gabbriela.com`, `workers.dev` `s2gabbriela`, team do Access `s2gabbriela`, provedor Google, policy "Igor + Gabi", os apps do Access do site e do painel e o projeto Pages `s2gabbriela-admin`. No mesmo dia o dono escolheu os endereços: site na raiz do domínio, `www` redirecionando para a raiz, painel em `admin.s2gabbriela.com`.

## Opções Consideradas

1. **Manter o `workers.dev` e o `pages.dev` como endereços oficiais** na conta nova. Simples, mas repete o problema do lançamento (#97): canonical e compartilhamento num endereço de desenvolvimento, sem Cache API no site e com o `r2.dev` limitado na mídia.
2. **Domínio próprio para site, painel e mídia** (escolhida). O site anuncia `https://s2gabbriela.com`, o painel atende em `admin.s2gabbriela.com` e a mídia sai de `media.s2gabbriela.com`.
3. **Domínio só no site**, painel e mídia nos endereços da Cloudflare. Menos passos, mas deixa a mídia no `r2.dev`, que a Cloudflare não recomenda para produção (ADR 010, #97).

## Decisão

Os valores da conta (módulo `packages/catalog/src/cloudflare-account.ts`, #680) passam a ser:

| Valor | Antes | Agora |
| :--- | :--- | :--- |
| Account ID | `370d5c101aea1e534bbffe2ef0c7850c` | `a33275b2ad5d7e84c10312721f51919d` |
| `workers.dev` | `beduinigor.workers.dev` | `s2gabbriela.workers.dev` |
| Site, produção | `gabi-archive.beduinigor.workers.dev` | `s2gabbriela.com` (e o `gabi-archive.s2gabbriela.workers.dev` do mesmo Worker) |
| Beta e URLs de versão | `*-gabi-archive.beduinigor.workers.dev` | `*-gabi-archive.s2gabbriela.workers.dev` |
| Admin, produção | `gabi-archive-admin.pages.dev` | `admin.s2gabbriela.com` (e `s2gabbriela-admin.pages.dev`) |
| Admin beta e previews | `*.gabi-archive-admin.pages.dev` | `*.s2gabbriela-admin.pages.dev` |
| Team do Access | `gabi-archive.cloudflareaccess.com` | `s2gabbriela.cloudflareaccess.com` |
| Mídia | `pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev` | `media.s2gabbriela.com` |

- **Host anunciado.** O `DEFAULT_SITE_ORIGIN` passa a ser `https://s2gabbriela.com`, e com ele o `PUBLIC_MEDIA_BASE_URL` muda junto para `https://media.s2gabbriela.com` (comentário da #656 na #97: a amostra de luminância do hover exige a mesma origem).
- **Domínio do Worker na config.** O `env.production` do `apps/web/wrangler.jsonc` ganha a rota `s2gabbriela.com` com `custom_domain`. Como o `preview_urls`, ela só vale no `wrangler triggers deploy --env production` do dono, não no `versions upload` do beta (#521).
- **`www`.** Redireciona para a raiz por uma regra da zona, não pelo Worker.
- **Ambiente pelo host.** O beta do site continua sendo `<prefixo>-` + o host do Worker no `workers.dev` (`site-env.ts`); o domínio próprio e o próprio `workers.dev` são produção. No admin, o beta é qualquer subdomínio do host do Pages (`admin-env.ts`); o `admin.s2gabbriela.com` e o host do Pages são produção.
- **Origens recusadas como canonical.** O `site-origin.ts` recusa o beta e as URLs de versão, o `admin.s2gabbriela.com` e o host do Pages com os subdomínios.
- **Endereço antigo.** O `gabi-archive.beduinigor.workers.dev` passa a responder 301 para o domínio novo, com o mesmo caminho, pelo Worker da #682 publicado na conta antiga.
- **Login.** O provedor Google do team novo usa, por enquanto, o cliente OAuth do projeto Google do dono; mover para uma conta Google da Gabi é a #818.

## Consequências

- O merge só acontece na virada (#684), com os secrets `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` do GitHub já trocados pelo dono: antes disso, o CI da `main` publicaria na conta antiga com valores da conta nova.
- Antes de ligar o `admin.s2gabbriela.com` ao Pages, o dono acrescenta o hostname ao app `gabi-archive-admin` do Access (invariante 1). O domínio do site fica fora do Access, como a produção desde 27/11/2026 (invariante 2).
- O site de produção também responde no `gabi-archive.s2gabbriela.workers.dev`. Ele anuncia o domínio no canonical, então o Google indexa o domínio; um redirecionamento desse host fica para depois, se for preciso.
- A mídia sai do `r2.dev`. O acesso público `r2.dev` do bucket novo nunca foi ligado.
- O bucket da conta nova precisa da cópia verificada da #681 antes da virada: o R2 continua a única fonte do conteúdo.
- O `CLOUDFLARE_ACCOUNT_ID` de um `.env` local passa à frente do módulo nos CLIs do catálogo (`packages/catalog/scripts/lib/r2.ts`): na virada, o dono atualiza o `.env` dele, senão um `--push` vai para a conta antiga. Do mesmo jeito, um `PUBLIC_MEDIA_BASE_URL` antigo num `.env` do `apps/web` faria o site local e os E2E buscarem a mídia no `r2.dev` antigo.
- Os datasets do Analytics Engine (ADR 015) passam a ser gravados na conta da Gabi: o painel do Grafana precisa de um datasource com um token de leitura dela (`observability/README.md`).
- Documentação e guardas citam os hosts novos. O histórico (`docs/history/`, ADRs anteriores e specs) fica como está.
