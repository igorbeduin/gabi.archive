# Site público pré-lançamento — Cloudflare Access

Topologia de deploy e variáveis: [`README.md`](./README.md).

Até o lançamento, o portfólio (`apps/web`, Worker `gabi-archive`, ADR 011) fica atrás de um app do **Cloudflare Access**, igual ao painel (ver [`cloudflare-access-admin.md`](./cloudflare-access-admin.md)). No lançamento só o hostname de produção sai do app e o site fica público; o app nunca é apagado, porque o beta e as URLs de versão continuam atrás dele (invariante 2, [ADR 018](../architecture/018-ambiente-beta-e-promocao.md)).

**Estado (11/11/2026, #334):** app `gabi-archive` ativo, com login **só pelo Google** e autenticação instantânea: abrir o site leva direto para `accounts.google.com`. Entram as contas da policy `Igor + Gabi`. Até 11/11/2026 o único provedor era o login "Cloudflare", que só aceita membros da conta Cloudflare, e por isso a Gabi não conseguia entrar.

O site não tem código de autenticação: sem Pages Functions, sem variável de senha. Até 20/10/2026 havia um gate de senha próprio (`CFP_PASSWORD`), removido no #43 porque abria o site sem aviso quando a variável faltava.

## Configurar (dashboard)

Pré-requisito: Zero Trust com plano ativo (o **Free** basta; ativado em 20/10/2026) e o IdP **Google** em **Integrations → Identity providers**, configurado em 11/11/2026 (seções 2 e 3 de [`cloudflare-access-admin.md`](./cloudflare-access-admin.md)). O provedor "Cloudflare" continua existindo na organização, mas nenhum app do gabi.archive o usa.

1. Zero Trust → **Access controls → Applications → Add → Self-hosted**.
2. Nome: `gabi-archive`. Hostnames:
   - `gabi-archive.beduinigor.workers.dev` (Worker, ADR 011)
   - `*-gabi-archive.beduinigor.workers.dev` (preview URLs do Worker: as URLs de versão `<versão>-gabi-archive…` e o alias do beta, `beta-gabi-archive.beduinigor.workers.dev`; ADR 018, D7)
3. Identity providers: desligar "Accept all", escolher **só Google** e ligar **Instant authentication**. Com um provedor só não existe tela de escolha, e uma landing page própria não adiantaria: o Access fica na frente do Worker, então nenhuma página do site aparece antes do login.
4. Policy reutilizável **`Igor + Gabi`** (Allow, regra *Emails*: `beduinigor@gmail.com` e o e-mail da Gabi). Quem entrar nessa policy também precisa estar na lista de usuários de teste do app OAuth do Google, que está em modo Testing (seção 2 de [`cloudflare-access-admin.md`](./cloudflare-access-admin.md)). Sem isso, o Google barra a pessoa antes do Access.
5. Session duration: 24 horas (ou 1 semana, se preferir menos logins).

## Conferir

| Teste | Esperado |
| :--- | :--- |
| Aba anônima em `https://gabi-archive.beduinigor.workers.dev/` | Passa por `gabi-archive.cloudflareaccess.com` e cai direto em `accounts.google.com` |
| Conta Google fora da allowlist | Bloqueada (pelo Google, se não for usuário de teste do app OAuth, ou pelo Access) |
| Beta do site (`https://beta-gabi-archive.beduinigor.workers.dev/`, alias `beta`, ADR 018) | Também pede login, antes e depois do lançamento |
| URL de versão do Worker (`https://<8 primeiros do id da versão>-gabi-archive.beduinigor.workers.dev/`) | Também pede login, antes e depois do lançamento |
| `npm run preview` / E2E locais | Sem login (Access só existe na Cloudflare) |

## No lançamento

**Não apague o app** (invariante 2, [ADR 018](../architecture/018-ambiente-beta-e-promocao.md)): tire **só** o hostname de produção (`gabi-archive.beduinigor.workers.dev`, ou o domínio próprio da #97) dos destinos; o curinga `*-gabi-archive.beduinigor.workers.dev` fica, e com ele o beta e as URLs de versão continuam atrás do Access. Depois, refaça a tabela "Conferir": a produção abre sem login, e o beta e uma URL de versão continuam pedindo. Passos na #521. Atualize esta página dizendo que o site foi lançado.
