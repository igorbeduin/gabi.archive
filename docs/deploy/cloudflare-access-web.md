# Site público, beta e URLs de versão — Cloudflare Access

Topologia de deploy e variáveis: [`README.md`](./README.md).

O portfólio (`apps/web`, Worker `gabi-archive`, ADR 011) foi lançado em **27/11/2026**, ainda sem o domínio próprio (#97): a produção (`https://gabi-archive.beduinigor.workers.dev`) é pública. O beta e as URLs de versão do mesmo Worker continuam atrás de um app do **Cloudflare Access**, igual ao painel (ver [`cloudflare-access-admin.md`](./cloudflare-access-admin.md)). O app nunca é apagado, porque é ele que fecha o beta e as URLs de versão (invariante 2, [ADR 018](../architecture/018-ambiente-beta-e-promocao.md)).

**Desde a virada para a conta da Gabi (#684, [ADR 020](../architecture/020-conta-e-dominio-da-gabi.md)):** a produção é `https://s2gabbriela.com` (e o `gabi-archive.s2gabbriela.workers.dev` do mesmo Worker), pública. O beta e as URLs de versão, `*-gabi-archive.s2gabbriela.workers.dev`, ficam atrás do app `gabi-archive` do team `s2gabbriela`, criado em 11/12/2026 (#679). O endereço antigo, `gabi-archive.beduinigor.workers.dev`, responde 301 para o domínio (#682), e o app `gabi-archive` do team antigo continua de pé, cobrindo as URLs de versão da conta antiga.

**Estado (27/11/2026, #521):** app `gabi-archive` ativo; o destino que ficou é o curinga `*-gabi-archive.beduinigor.workers.dev` (o beta e as URLs de versão; o hostname de produção saiu em 27/11/2026, #521). Login **só pelo Google** e autenticação instantânea desde 11/11/2026 (#334): abrir o beta leva direto para `accounts.google.com`. Entram as contas da policy `Igor + Gabi`. Até 11/11/2026 o único provedor era o login "Cloudflare", que só aceita membros da conta Cloudflare, e por isso a Gabi não conseguia entrar.

O site não tem código de autenticação: sem Pages Functions, sem variável de senha. Até 20/10/2026 havia um gate de senha próprio (`CFP_PASSWORD`), removido no #43 porque abria o site sem aviso quando a variável faltava.

## Configurar (dashboard)

Pré-requisito: Zero Trust com plano ativo (o **Free** basta; ativado em 20/10/2026) e o IdP **Google** em **Integrations → Identity providers**, configurado em 11/11/2026 (seções 2 e 3 de [`cloudflare-access-admin.md`](./cloudflare-access-admin.md)). O provedor "Cloudflare" continua existindo na organização, mas nenhum app do gabi.archive o usa.

1. Zero Trust → **Access controls → Applications → Add → Self-hosted**.
2. Nome: `gabi-archive`. Hostname: `*-gabi-archive.s2gabbriela.workers.dev` (preview URLs do Worker: as URLs de versão `<versão>-gabi-archive…` e o alias do beta, `beta-gabi-archive.s2gabbriela.workers.dev`; ADR 018, D7). Os hostnames de produção (`s2gabbriela.com` e `gabi-archive.s2gabbriela.workers.dev`) **não** entram: a produção é pública (invariante 2).
3. Identity providers: desligar "Accept all", escolher **só Google** e ligar **Instant authentication**. Com um provedor só não existe tela de escolha, e uma landing page própria não adiantaria: o Access fica na frente do Worker, então nenhuma página do beta ou de uma URL de versão aparece antes do login.
4. Policy reutilizável **`Igor + Gabi`** (Allow, regra *Emails*: `beduinigor@gmail.com` e o e-mail da Gabi). Quem entrar nessa policy também precisa estar na lista de usuários de teste do app OAuth do Google, que está em modo Testing (seção 2 de [`cloudflare-access-admin.md`](./cloudflare-access-admin.md)). Sem isso, o Google barra a pessoa antes do Access.
5. Session duration: 24 horas (ou 1 semana, se preferir menos logins).

## Conferir

| Teste | Esperado |
| :--- | :--- |
| Aba anônima em `https://s2gabbriela.com/` (produção) | Abre sem login (público desde 27/11/2026) |
| Beta do site (`https://beta-gabi-archive.s2gabbriela.workers.dev/`, alias `beta`, ADR 018) | Pede login: passa por `s2gabbriela.cloudflareaccess.com` e cai direto em `accounts.google.com` |
| URL de versão do Worker (`https://<8 primeiros do id da versão>-gabi-archive.s2gabbriela.workers.dev/`) | Pede login, como o beta |
| Admin (`https://admin.s2gabbriela.com/admin` e `https://s2gabbriela-admin.pages.dev/admin`, app próprio, [`cloudflare-access-admin.md`](./cloudflare-access-admin.md)) | Pede login |
| Conta Google fora da allowlist, no beta ou no admin | Bloqueada (pelo Google, se não for usuário de teste do app OAuth, ou pelo Access) |
| `npm run preview` / E2E locais | Sem login (Access só existe na Cloudflare) |

Conferido de fora, sem login, em 27/11/2026 (#521): na produção, `/`, `/en`, `/archive`, `/trabalhos`, `/branding`, `/about`, `/contato` e `/robots.txt` deram 200; o beta, uma URL de versão e o admin deram 302 para o Access.

## No lançamento (feito em 27/11/2026)

**Feito em 27/11/2026**, por ordem do dono, sem esperar o domínio próprio (#521, item 1): saiu **só** o hostname de produção (`gabi-archive.beduinigor.workers.dev`) dos destinos do app `gabi-archive`. O app não foi apagado e o curinga `*-gabi-archive.beduinigor.workers.dev` ficou, então o beta e as URLs de versão continuam atrás do Access (invariante 2, [ADR 018](../architecture/018-ambiente-beta-e-promocao.md)). O app do admin não mudou. A tabela "Conferir" acima foi refeita depois disso.

Quando entrar o domínio próprio (#97), ele também fica **fora** do app: não o ponha nos destinos. **Não apague o app** nem tire o curinga.
