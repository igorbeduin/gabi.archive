# E2E (Playwright) na nuvem do Claude Code

Como rodar os E2E localmente numa execução do agente na nuvem do Claude Code (#145). Fora da nuvem (máquina do usuário, CI) nada disto se aplica: rode `npm run test:e2e` / `npm run test:e2e:admin` normalmente.

## O que o ambiente oferece (conferido em 27/10/2026)

| Item | Na nuvem |
| :--- | :--- |
| Navegador | Chromium pré-instalado em `/opt/pw-browsers` (`PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`, `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`). Atalho estável: `/opt/pw-browsers/chromium` (Chrome for Testing 153, revisão `chromium-1243`). Só Chromium: sem Firefox nem WebKit. |
| Versão fixada no projeto | `@playwright/test` 1.62.1 (`package-lock.json`), que procura `chromium-1234` e não o acha: `browserType.launch: Executable doesn't exist`. |
| `npx playwright install chromium` | **Não funciona:** o proxy da nuvem recusa `cdn.playwright.dev` e `playwright.download.prss.microsoft.com` (403). |
| R2 público (`pub-….r2.dev`) | **Inacessível:** o proxy recusa o host e o `workerd` do `astro preview` nem usa o proxy (falha de DNS). Sem contorno, o `webServer` do site não sobe (`DbUnavailableError: cannot read "site.json"`). |

Se `/opt/pw-browsers/chromium` não existir (o ambiente mudou), confira `ls /opt/pw-browsers` e ajuste o caminho; se não houver Chromium nenhum, os E2E não rodam nesta execução: diga isso no PR e dependa do job `e2e` do CI.

## Estratégia

1. **Navegador:** uma config local e temporária que só troca o executável do Chromium, `apps/<app>/playwright.cloud.config.ts`. Está no `.gitignore`: **não versione**. Rode só o projeto `chromium` (o mesmo do CI); `Mobile Chrome` também usa Chromium e é opcional.
2. **Banco do site:** o build aponta o catálogo para o fixture `packages/catalog/db/`, servido por um servidor estático local (`PUBLIC_MEDIA_MANIFEST_BASE`). A mídia continua apontando para o R2 e não carrega.
3. **Admin:** os E2E já usam o fixture (`apps/admin/tests/e2e/fixtures/catalog-mock.ts`, que intercepta manifestos e `showcase/<slug>.json`), sem rede externa.
4. **Testes que medem a mídia real do R2** (luminância do hover, pixels do PNG da colagem, imagens do Acervo) têm a tag `@r2-media` e ficam de fora na nuvem com `--grep-invert @r2-media`. Só esses: na nuvem, qualquer outra falha é falha. Eles continuam rodando no CI. Teste novo que dependa da mídia real do R2 ganha a mesma tag (`test('…', { tag: '@r2-media' }, …)`).

## Receita

Crie a config nos dois apps (a mesma nos dois):

```bash
for app in web admin; do
cat > apps/$app/playwright.cloud.config.ts <<'EOF'
import base from './playwright.config';

export default {
  ...base,
  use: { ...base.use, launchOptions: { executablePath: '/opt/pw-browsers/chromium' } },
};
EOF
done
```

Rode **cada bloco a partir da raiz do worktree** (os `cd` ficam em subshell). O `env -u …` é o de sempre para `astro dev`/`astro preview` dentro de um agente (ver `AGENTS.md`). Defina uma vez, no mesmo comando de cada bloco (variáveis de shell não passam de uma chamada para outra):

```bash
NOAGENT='env -u AI_AGENT -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u CLAUDE_AGENT_SDK_VERSION'
SCRATCH=<diretório de rascunho da sessão>   # fora do repositório
```

**Admin** (não depende de build):

```bash
(cd apps/admin && $NOAGENT npx playwright test -c playwright.cloud.config.ts; echo "exit=$?"; npx astro dev stop)
```

**Site:** sirva o fixture em `http://localhost:4399/catalogs/` (num processo em background que fica de pé durante os testes), faça o build apontando para ele e rode sem os `@r2-media`:

```bash
mkdir -p "$SCRATCH/catalog-fixture" && ln -sfn "$PWD/packages/catalog/db" "$SCRATCH/catalog-fixture/catalogs"
npx http-server "$SCRATCH/catalog-fixture" -p 4399 -s --cors   # em background
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:4399/catalogs/db.json   # 200
PUBLIC_MEDIA_MANIFEST_BASE=http://localhost:4399/catalogs npm run build:web; echo "exit=$?"
(cd apps/web && PLAYWRIGHT_HTML_OPEN=never $NOAGENT npx playwright test -c playwright.cloud.config.ts --project=chromium --grep-invert @r2-media; echo "exit=$?")
```

O `http-server` vem instalado globalmente na nuvem. O `PLAYWRIGHT_HTML_OPEN=never` é obrigatório: o site usa o reporter `html`, que fora do CI abre um servidor e trava o comando quando algum teste falha, e o `exit=` nunca aparece.

Cuidados:

- O `dist/` desse build aponta para `localhost:4399`: serve só para os E2E. Para outra validação (ex.: o `npm run build:web` do "antes de concluir"), faça o build de novo sem a variável.
- Para encerrar o `http-server`, mate o processo pelo PID do background, não com `pkill -f` cujo padrão aparece na própria linha de comando (derruba o shell).
- O `npm run typecheck` (`astro check`) enxerga as `playwright.cloud.config.ts` enquanto elas existem (o Biome não: estão no `.gitignore`). Elas passam no typecheck, mas apague-as antes da validação final se quiser o estado idêntico ao do CI.
- Anote no PR as contagens (`N passed`) e o `exit=0` de cada suíte, e diga que os `@r2-media` ficaram para o CI.

Resultado de referência (27/10/2026): admin 59 passed; site (`chromium`) 181 passed com 8 `@r2-media` de fora.
