# Senha no site (Cloudflare Pages Functions)

Proteção simples por **uma senha compartilhada** (você + Gabi), sem Zero Trust nem login por e-mail.

Baseado em [cloudflare-pages-auth](https://github.com/Charca/cloudflare-pages-auth) (MIT) — pasta `functions/` na raiz do repo.

## Como funciona

- Toda visita passa por `functions/_middleware.ts`.
- Sem cookie válido → tela de senha.
- Senha correta → cookie HttpOnly por 7 dias.
- Se **`CFP_PASSWORD` não estiver definida**, o site fica **aberto** (útil em dev local sem Wrangler).

## Segredos locais (dois arquivos)

| Arquivo | Git | Conteúdo |
|---------|-----|----------|
| **`.dev.vars`** | ignorado | Só `CFP_PASSWORD` — usado pelo `wrangler pages dev` |
| **`.env`** | ignorado | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` — CLI/deploy |

Copie `.dev.vars.example` → `.dev.vars` e `.env.example` → `.env`.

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

`npm run preview` (Astro) **não** roda Functions.

1. Preencha **`.dev.vars`** com `CFP_PASSWORD=...`
2. Workspace **Projects**: **Run and Debug** → **Pages: dev com senha + Browser** (`Projects/.vscode/launch.json`)

Ou:

```bash
npm run build
npm run pages:dev
```

Abra `http://localhost:8788` — digite a **mesma** senha do `.dev.vars` no formulário (o arquivo não faz login automático).

## 3. Remover a senha no lançamento público

Apague `CFP_PASSWORD` no dashboard ou faça redeploy sem ela.

## 4. Fail closed (recomendado)

**Settings → Functions → Fail closed** no projeto Pages.

## Segurança

Tranca de cortesia antes do lançamento. Não coloque tokens de API em `.dev.vars`; o Wrangler injeta só esse arquivo no worker local do Pages dev.
