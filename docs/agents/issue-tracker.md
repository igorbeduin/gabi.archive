# Issue tracker: GitHub

Issues e o trabalho a fazer deste repo vivem nas **GitHub Issues** de `igorbeduin/gabi.archive`. Use o `gh` CLI para todas as operações. Inferir o repo com `git remote -v` (`gh` faz isso sozinho dentro do clone).

Quadro: GitHub Project **gabi.archive** (Projects v2, número 1). Ver "Project board" abaixo.

**`gh` 2.63 e Projects classic.** Duas chamadas do `gh` 2.63 falham porque consultam a API de Projects (classic), que o GitHub desligou:

- `gh issue create --project …` → crie a issue sem a flag e rode `gh project item-add 1 --owner igorbeduin --url <url-da-issue>`.
- `gh issue view N --comments` → use `gh issue view N --json title,body,labels,comments --jq '.title, .body, (.comments[].body)'`.

Com um `gh` mais novo, que não consulta Projects classic, as formas diretas voltam a funcionar. Atualizar o `gh` é tarefa humana.

## Regra: issues autocontidas

Uma issue `ready-for-agent` precisa permitir que um agente sem nenhum contexto de conversa a execute: problema, aceite, decisões já tomadas, dependências/bloqueios, arquivos e referências (com caminho), e o que **não** fazer. Decisão tomada numa conversa (escopo, abordagem, valores) vai para a issue — corpo ou comentário — no mesmo momento. Regras gerais do projeto ficam no `AGENTS.md`, não repetidas em cada issue.

## O que conta como trabalho vivo

- Issues **abertas**
- PRs **abertos**

Se `gh issue list --state open` e `gh pr list --state open` estiverem vazios, **não há backlog**. Não criar trabalho a partir de `PROJECT_HUB.md` nem de `docs/history/milestones-archive.md`.

## Convenções

- **Criar**: `gh issue create --title "..." --body "..." --label needs-triage` e depois `gh project item-add` (acima). Body em heredoc.
- **Ler**: `gh issue view NUMERO --json title,body,labels,comments` (ver o aviso do `gh` 2.63 acima)
- **Listar abertas**: `gh issue list --state open --json number,title,body,labels --jq '[.[] | {number, title, labels: [.labels[].name]}]'`
- **Próxima tarefa para agente**: `gh issue list --state open --label ready-for-agent --search "-label:on-hold"`
- **PRs abertos**: `gh pr list --state open`
- **Comentar**: `gh issue comment NUMERO --body "..."`
- **Label**: `gh issue edit NUMERO --add-label "..."` / `--remove-label "..."`
- **Fechar**: `gh issue close NUMERO --comment "..."`

Labels de triagem e de tipo: ver `docs/agents/triage-labels.md`.

## Quando uma skill diz "publish to the issue tracker"

Criar uma GitHub issue (não escrever TODO em markdown).

## Quando uma skill diz "fetch the relevant ticket"

`gh issue view NUMERO --json title,body,labels,comments`.

## Pull requests

**PRs as a request surface: no.** PRs externos não entram na fila de triagem como pedidos de feature.

PRs são a forma de entregar trabalho:

- Branch a partir de `main`, Conventional Commits, um PR por unidade lógica.
- Body do PR liga a issue com `Fixes #N` (ou `Refs #N` se não fechar).
- PR sem issue só é aceitável para o trabalho já em voo (ex.: PR #4) ou chore trivial (typo).
- GitHub compartilha numeração entre issues e PRs. `#42` pode ser os dois: tentar `gh pr view 42` e cair para `gh issue view 42`.

## Fluxo de entrega

As regras de execução (worktree a partir de `origin/main`, um PR por issue, prova por teste, review por outro agente, merge) estão no `AGENTS.md`, em "Como executar uma issue". O caminho completo de uma issue:

1. **Triagem** — nasce `needs-triage` + tipo; o dono decide e ela vira `ready-for-agent`, `ready-for-human`, `needs-info`, `on-hold` ou `wontfix` (`triage-labels.md`). Decisões vão para a issue na hora.
2. **Branch** — `fix/N-…`, `feat/N-…`, `docs/N-…` a partir de `origin/main`, num worktree.
3. **PR** — em português, "Por quê / O que muda / Validação", `Closes #N`. O "Validação" diz qual teste prova o comportamento.
4. **Review por outro agente** — sem contexto da implementação, lendo issue, `AGENTS.md` e diff. Achados corrigidos na mesma branch; os descartados, justificados num comentário do PR. Correção de achado bloqueante passa por uma segunda rodada.
5. **CI verde** — `quality` e `e2e` (abaixo).
6. **Merge** — squash, feito pelo próprio agente quando 4 e 5 estão ok (decisão do usuário, 21/10/2026). Nenhum humano precisa aprovar.
7. **Deploy** — o push na `main` dispara o CI de novo e, se `quality` e `e2e` passarem, o deploy do que mudou (`docs/deploy/README.md`). Confira esse run: o trabalho só termina com a `main` verde.

Achado fora do escopo durante o trabalho vira issue nova (`needs-triage`, com contexto completo), não um "aproveito e corrijo".

## CI

`.github/workflows/ci.yml` roda em todo PR para a `main` e em todo push na `main`:

| Job | Quando | O que faz |
| :--- | :--- | :--- |
| `quality` | PR e push | `npm ci`, `lint`, `typecheck`, `npm test` (unit de todos os workspaces), `catalogs:check` (= `db:check` na fixture), `build:web`, `build:admin` |
| `e2e` | PR e push | Playwright do site (só Chromium) contra o build, e Playwright do admin |
| `changes` | só push | Filtro de caminhos que decide quais deploys rodam |
| `deploy-web` / `deploy-admin` | só push, depois de `quality` + `e2e` | `deploy-web.yml` (Worker) e `deploy-admin.yml` (Pages) |

**O que bloqueia o merge:** `quality` e `e2e` verdes no último commit do PR. Isso é **convenção**, não trava do GitHub: branch protection em repositório privado exige plano pago (ver `AGENTS.md`, "O que não tocar"). A única trava técnica é o hook local `.githooks/pre-push`, que impede push direto na `main`. Por isso o agente confere `gh pr checks` antes de qualquer merge.

E2E instáveis conhecidos estão no `AGENTS.md` ("Armadilhas conhecidas"): rode isolado antes de concluir que quebrou; se for instável de verdade, rode o job de novo, não ignore.

## Project board

Status do quadro **gabi.archive**: **Todo / In Progress / Done**. Não há coluna "In review": PR aberto conta como **In Progress**.

O que já é automático (workflows padrão do Projects v2, todos ligados):

| Evento | Efeito |
| :--- | :--- |
| Issue adicionada ao quadro | Status **Todo** |
| Issue ou PR fechado / PR mergeado | Status **Done** |
| Sub-issue de uma issue do quadro | Entra no quadro sozinha |
| Status mudado para Done no quadro | Fecha a issue ("Auto-close issue") |

O que é manual:

- **Adicionar a issue ao quadro** depois de criar (`gh project item-add`, aviso do `gh` 2.63 acima). Sem isso ela fica fora do quadro.
- **Mover para In Progress** ao começar uma issue (opcional para agentes; o PR aberto com `Closes #N` já aparece ligado à issue):

  ```bash
  gh project item-edit --project-id <id> --id <item-id> --field-id <status-field-id> --single-select-option-id <in-progress-id>
  ```

  Os ids saem de `gh project field-list 1 --owner igorbeduin --format json` e `gh project item-list 1 --owner igorbeduin --format json`.

Labels (`ready-*`, `on-hold`) são a fonte da fila do agente; o quadro é a visão do dono. Se os dois discordarem, valem as labels.

## Hierarquia (quando o trabalho for maior que um ticket)

- **Parent / sub-issue**: `gh issue create --title "..." --parent NUMERO_PAI` ou `gh issue edit PAI --add-sub-issue FILHO`
- **Bloqueio**: `gh issue edit FILHO --add-blocked-by BLOQUEADOR` (o filho só está livre quando o bloqueador fecha)
- Não usar task lists em markdown como substituto se sub-issues estiverem disponíveis.

## O que não fazer

- Não reabrir itens do `docs/history/milestones-archive.md` como issues, a menos que o dono peça explicitamente.
- Não manter um segundo backlog em `PROJECT_HUB.md`.
