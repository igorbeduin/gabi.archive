# E2E (Playwright) na nuvem do Claude Code

Como rodar os E2E localmente numa execução do agente na nuvem do Claude Code (#145). Fora da nuvem (máquina do usuário, CI) nada disto se aplica: rode `npm run test:e2e` / `npm run test:e2e:admin` normalmente.

## O que o ambiente oferece (conferido em 27/10/2026)

| Item | Na nuvem |
| :--- | :--- |
| Navegador | Chromium pré-instalado em `/opt/pw-browsers` (`PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`, `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`). Atalho estável: `/opt/pw-browsers/chromium` (Chrome for Testing 153, revisão `chromium-1243`). Só Chromium: sem Firefox nem WebKit. |
| Versão fixada no projeto | `@playwright/test` 1.62.1 (`package-lock.json`), que procura `chromium-1234` e não o acha: `browserType.launch: Executable doesn't exist`. |
| `npx playwright install chromium` | **Não funciona:** o proxy da nuvem recusa `cdn.playwright.dev` e `playwright.download.prss.microsoft.com` (403). |
| R2 público (`pub-….r2.dev`) | **Inacessível:** o proxy recusa o host e o `workerd` do `astro preview` nem usa o proxy (falha de DNS). Sem contorno, o `webServer` do site não sobe (`DbUnavailableError: cannot read "site.json"`). |

Se `/opt/pw-browsers/chromium` não existir (o ambiente mudou), confira `ls /opt/pw-browsers` e ajuste o caminho; se não houver Chromium nenhum, os E2E não rodam nesta execução: diga isso no PR e dependa dos passos de E2E do job `quality` do CI.

## Estratégia

1. **Navegador:** uma config local e temporária que só troca o executável do Chromium, `apps/<app>/playwright.cloud.config.ts`. Está no `.gitignore`: **não versione**. Rode só o projeto `chromium` (o mesmo do CI); `Mobile Chrome` também usa Chromium e é opcional.
2. **Banco do site:** o build aponta o catálogo para o fixture `packages/catalog/db/`, servido por um servidor estático local (`PUBLIC_MEDIA_MANIFEST_BASE`). Desde a #191, o CI faz o mesmo no passo `E2E build do site` do `quality`, e o Playwright sobe esse servidor sozinho (`apps/web/tests/e2e/fixtures/catalog-server.mjs`, porta 4399). A mídia continua apontando para o R2, mas o navegador não chega a pedi-la: o `test` das specs do site (`apps/web/tests/e2e/fixtures/test.ts`, #191) responde a mídia do `r2.dev` com arquivos locais pequenos. Toda spec do site importa `test` e `expect` de `./fixtures/test`, nunca de `@playwright/test` (`apps/web/tests/unit/e2e-r2-fixture.test.ts` barra).
3. **Admin:** os E2E já usam o fixture (`apps/admin/tests/e2e/fixtures/catalog-mock.ts`, que intercepta manifestos e `showcase/<slug>.json`), sem rede externa.
4. **Testes que medem a mídia real do R2** (pixels do PNG da colagem, imagens do Acervo) têm a tag `@r2-media`: só eles pedem a mídia ao R2 de verdade, e ficam de fora na nuvem com `E2E_R2_MEDIA=0`. Não com o `--grep-invert @r2-media` da linha de comando: o Playwright não o aplica aos projetos de dependência e de `teardown`, e o `r2-archive` é um deles (#821); a variável põe o filtro na config, que vale para todos. Só esses: na nuvem, qualquer outra falha é falha. Eles continuam rodando no CI. Teste novo que dependa da mídia real do R2 ganha a mesma tag (`test('…', { tag: '@r2-media' }, …)`). E não supõe que as chaves do fixture do git existem no bucket: o fixture é só de teste, e a curadoria da Gabi muda o bucket. Os `@r2-media` do Acervo leem o manifesto real pelo servidor do fixture (`live-archive.mjs`, #821); os das Colagens ainda supõem as chaves do fixture (#822).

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

Rode **cada bloco a partir da raiz do worktree** (os `cd` ficam em subshell). Não precisa de `env -u …`: a config local herda os `webServer` da versionada, que sobem com `--ignore-lock` e ficam em primeiro plano mesmo dentro de um agente (#501, ver `AGENTS.md`).

**Admin** (não depende de build):

```bash
(cd apps/admin && npx playwright test -c playwright.cloud.config.ts; echo "exit=$?")
```

**Site:** faça o build apontando o banco para o fixture e rode sem os `@r2-media`. O Playwright sobe sozinho o servidor do fixture em `http://localhost:4399/catalogs/` (`apps/web/tests/e2e/fixtures/catalog-server.mjs`, no `webServer`, #191):

```bash
PUBLIC_MEDIA_MANIFEST_BASE=http://localhost:4399/catalogs npm run build:web; echo "exit=$?"
(cd apps/web && E2E_R2_MEDIA=0 PLAYWRIGHT_HTML_OPEN=never npx playwright test -c playwright.cloud.config.ts --project=chromium; echo "exit=$?")
```

O `PLAYWRIGHT_HTML_OPEN=never` é obrigatório: o site usa o reporter `html`, que fora do CI abre um servidor e trava o comando quando algum teste falha, e o `exit=` nunca aparece.

Cuidados:

- O `dist/` desse build aponta para `localhost:4399`: serve só para os E2E. Ele não chega à produção (#193): um `wrangler deploy` direto dele vai para o Worker `gabi-archive-local`, não para o `gabi-archive`; o `upload:beta` e o `deploy:emergencia` o recusam; e um build de produção com essa base falha já na config. Para outra validação (ex.: o `npm run build:web` do "antes de concluir"), faça o build de novo sem a variável.
- Para encerrar um servidor de fundo, mate o processo pelo PID, não com `pkill -f` cujo padrão aparece na própria linha de comando (derruba o shell).
- O `npm run typecheck` (`astro check`) enxerga as `playwright.cloud.config.ts` enquanto elas existem (o Biome não: estão no `.gitignore`). Elas passam no typecheck, mas apague-as antes da validação final se quiser o estado idêntico ao do CI.
- Anote no PR as contagens (`N passed`) e o `exit=0` de cada suíte, e diga que os `@r2-media` ficaram para o CI.

Resultado de referência (27/10/2026): admin 59 passed; site (`chromium`) 181 passed com 8 `@r2-media` de fora. Depois da #191, o site tem mais 4 testes (`r2-offline.spec.ts`), 1 deles `@r2-media`.
