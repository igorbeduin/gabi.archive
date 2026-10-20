# Site público pré-lançamento — Cloudflare Access

Até o lançamento, o portfólio (`apps/web`, projeto Pages `gabi-archive`) fica atrás de um app do **Cloudflare Access**, igual ao painel (ver [`cloudflare-access-admin.md`](./cloudflare-access-admin.md)). No lançamento o app é removido e o site fica público.

O site não tem código de autenticação: sem Pages Functions, sem variável de senha. Até 20/10/2026 havia um gate de senha próprio (`CFP_PASSWORD`), removido no #43 porque abria o site sem aviso quando a variável faltava.

## Configurar (dashboard)

Pré-requisito: o IdP Google do Zero Trust, o mesmo do admin. Se ele ainda não estiver salvo em **Integrations → Identity providers**, siga antes as seções 2 e 3 de [`cloudflare-access-admin.md`](./cloudflare-access-admin.md).

1. Zero Trust → **Access controls → Applications → Add → Self-hosted**.
2. Nome: `gabi-archive`. Hostnames:
   - `gabi-archive.pages.dev`
   - `*.gabi-archive.pages.dev` (previews; preview fora do app fica aberto)
3. Identity providers: **Google**. Ligar **Instant authentication**.
4. Policy **Allow**, regra *Emails*: `beduinigor@gmail.com` (a mesma allowlist do admin) e o e-mail da Gabi quando ele estiver disponível.
5. Session duration: 24 horas (ou 1 semana, se preferir menos logins).

## Conferir

| Teste | Esperado |
| :--- | :--- |
| Aba anônima em `https://gabi-archive.pages.dev/` | Redireciona para o login Google |
| Conta Google fora da allowlist | Bloqueada |
| URL de preview `https://<hash>.gabi-archive.pages.dev/` | Também pede login |
| `npm run preview` / E2E locais | Sem login (Access só existe na Cloudflare) |

## No lançamento

Zero Trust → Applications → `gabi-archive` → **Delete**. O site fica público na hora, sem redeploy. Atualize esta página dizendo que o site foi lançado.
