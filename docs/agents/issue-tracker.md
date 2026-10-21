# Issue tracker: GitHub

Issues e o trabalho a fazer deste repo vivem nas **GitHub Issues** de `igorbeduin/gabi.archive`. Use o `gh` CLI para todas as operações. Inferir o repo com `git remote -v` (`gh` faz isso sozinho dentro do clone).

Quadro: GitHub Project **gabi.archive** (Projects v2). Com `gh` 2.63, `gh issue create --project` falha (API de Projects classic): crie a issue sem a flag e rode `gh project item-add 1 --owner igorbeduin --url <url-da-issue>`.

## Regra: issues autocontidas

Uma issue `ready-for-agent` precisa permitir que um agente sem nenhum contexto de conversa a execute: problema, aceite, decisões já tomadas, dependências/bloqueios, arquivos e referências (com caminho), e o que **não** fazer. Decisão tomada numa conversa (escopo, abordagem, valores) vai para a issue — corpo ou comentário — no mesmo momento. Regras gerais do projeto ficam no `AGENTS.md`, não repetidas em cada issue.

## O que conta como trabalho vivo

- Issues **abertas**
- PRs **abertos**

Se `gh issue list --state open` e `gh pr list --state open` estiverem vazios, **não há backlog**. Não criar trabalho a partir de `PROJECT_HUB.md` nem de `docs/history/milestones-archive.md`.

## Convenções

- **Criar**: `gh issue create --title "..." --body "..." --label needs-triage` e depois `gh project item-add` (acima). Body em heredoc.
- **Ler**: `gh issue view NUMERO --comments`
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

`gh issue view NUMERO --comments`.

## Pull requests

**PRs as a request surface: no.** PRs externos não entram na fila de triagem como pedidos de feature.

PRs são a forma de entregar trabalho:

- Branch a partir de `main`, Conventional Commits, um PR por unidade lógica.
- Body do PR liga a issue com `Fixes #N` (ou `Refs #N` se não fechar).
- PR sem issue só é aceitável para o trabalho já em voo (ex.: PR #4) ou chore trivial (typo).
- GitHub compartilha numeração entre issues e PRs. `#42` pode ser os dois: tentar `gh pr view 42` e cair para `gh issue view 42`.

## Hierarquia (quando o trabalho for maior que um ticket)

- **Parent / sub-issue**: `gh issue create --title "..." --parent NUMERO_PAI` ou `gh issue edit PAI --add-sub-issue FILHO`
- **Bloqueio**: `gh issue edit FILHO --add-blocked-by BLOQUEADOR` (o filho só está livre quando o bloqueador fecha)
- Não usar task lists em markdown como substituto se sub-issues estiverem disponíveis.

## O que não fazer

- Não reabrir itens do `docs/history/milestones-archive.md` como issues, a menos que o dono peça explicitamente.
- Não manter um segundo backlog em `PROJECT_HUB.md`.
