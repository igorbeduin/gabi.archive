# Senha no site público (Cloudflare Pages Functions)

Proteção simples por **uma senha compartilhada** (você + Gabi), sem Zero Trust nem login por e-mail.

Vale **somente para o portfólio pré-lançamento** (`apps/web`, projeto Pages `gabi-archive`). O painel admin **não** usa `CFP_PASSWORD` — ver [Access + Google](./cloudflare-access-admin.md).

Baseado em [cloudflare-pages-auth](https://github.com/Charca/cloudflare-pages-auth) (MIT) — pasta `apps/web/functions/`.

## Como funciona

- Toda visita ao site público passa por `apps/web/functions/_middleware.ts`.
- Sem cookie válido → tela de senha.
- Senha correta → cookie HttpOnly por 7 dias.
- Se **`CFP_PASSWORD` não estiver definida**, o site fica **aberto** (útil em `astro dev` / `astro preview`).

## Segredos locais (dois arquivos)

| Arquivo | Git | Conteúdo |
|---------|-----|----------|
| **`apps/web/.dev.vars`** | ignorado | Só `CFP_PASSWORD` — usado pelo `wrangler pages dev` |
| **`.env`** (raiz ou `apps/web`) | ignorado | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` — CLI/deploy |

Copie `.dev.vars.example` → `apps/web/.dev.vars` e `.env.example` → `.env`.

## 1. Definir a senha na Cloudflare (produção)

**Workers & Pages → gabi-archive → Settings → Environment variables**

| Nome | Valor | Ambiente |
|------|--------|----------|
| `CFP_PASSWORD` | senha compartilhada | **Production** (e Preview se quiser) |

Alternativa CLI:

```bash
npx wrangler pages secret put CFP_PASSWORD --project-name=gabi-archive
```

## 2. Testar localmente

`npm run preview` / `npm run preview -w @gabi/web` **não** roda Functions.

1. Preencha **`apps/web/.dev.vars`** com `CFP_PASSWORD=...`
2. Workspace **Projects**: **Run and Debug** → **Pages: dev com senha + Browser** (se o launch ainda apontar para a raiz antiga, ajuste o cwd para `apps/web`)

Ou, na raiz do monorepo:

```bash
npm run pages:build
npm run pages:dev
```

Abra `http://localhost:8788` — digite a **mesma** senha do `.dev.vars` no formulário (o arquivo não faz login automático).

## 3. Remover a senha no lançamento público

Apague `CFP_PASSWORD` no dashboard do projeto **gabi-archive** ou faça redeploy sem ela. Isso não afeta o admin.

## 4. Fail closed (recomendado)

**Settings → Functions → Fail closed** no projeto Pages **gabi-archive**.

## Segurança

Tranca de cortesia antes do lançamento. Não coloque tokens de API em `.dev.vars`; o Wrangler injeta só esse arquivo no worker local do Pages dev.
