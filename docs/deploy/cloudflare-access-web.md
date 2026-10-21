# Site público pré-lançamento — Cloudflare Access

Topologia de deploy e variáveis: [`README.md`](./README.md).

Até o lançamento, o portfólio (`apps/web`, Worker `gabi-archive`, ADR 011) fica atrás de um app do **Cloudflare Access**, igual ao painel (ver [`cloudflare-access-admin.md`](./cloudflare-access-admin.md)). No lançamento o app é removido e o site fica público.

**Estado (20/10/2026):** app `gabi-archive` criado e ativo; o site, os previews e todas as rotas respondem 302 para o login.

O site não tem código de autenticação: sem Pages Functions, sem variável de senha. Até 20/10/2026 havia um gate de senha próprio (`CFP_PASSWORD`), removido no #43 porque abria o site sem aviso quando a variável faltava.

## Configurar (dashboard)

Pré-requisito: Zero Trust com plano ativo (o **Free** basta; ativado em 20/10/2026). O único provedor de login configurado hoje é o **código de uso único por e-mail** ("Cloudflare" / one-time PIN): quem está na allowlist recebe o código no e-mail. Para usar Google, configure antes o IdP em **Integrations → Identity providers** (seções 2 e 3 de [`cloudflare-access-admin.md`](./cloudflare-access-admin.md)).

1. Zero Trust → **Access controls → Applications → Add → Self-hosted**.
2. Nome: `gabi-archive`. Hostnames:
   - `gabi-archive.beduinigor.workers.dev` (Worker, ADR 011)
   - `*-gabi-archive.beduinigor.workers.dev` (preview URLs do Worker)
   - `gabi-archive.pages.dev` e `*.gabi-archive.pages.dev` enquanto o projeto Pages antigo existir
3. Identity providers: desligar "Accept all" e escolher o provedor (hoje só o código por e-mail). Ligar **Instant authentication**.
4. Policy reutilizável **`Igor + Gabi`** (Allow, regra *Emails*: `beduinigor@gmail.com` e o e-mail da Gabi).
5. Session duration: 24 horas (ou 1 semana, se preferir menos logins).

## Conferir

| Teste | Esperado |
| :--- | :--- |
| Aba anônima em `https://gabi-archive.beduinigor.workers.dev/` | Redireciona para `gabi-archive.cloudflareaccess.com` (pede o e-mail e envia o código) |
| E-mail fora da allowlist | Não recebe código / bloqueado |
| Preview URL do Worker (`https://<versão>-gabi-archive.beduinigor.workers.dev/`) | Também pede login |
| `npm run preview` / E2E locais | Sem login (Access só existe na Cloudflare) |

## No lançamento

Zero Trust → Applications → `gabi-archive` → **Delete**. O site fica público na hora, sem redeploy. Atualize esta página dizendo que o site foi lançado.
