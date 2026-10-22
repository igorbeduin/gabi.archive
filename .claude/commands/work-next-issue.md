---
description: Uma execução do agente autônomo do gabi.archive — retoma o que está em andamento ou pega a próxima issue da fila e a leva até o merge (ou até precisar de um humano).
---

# /work-next-issue — uma execução do agente autônomo

Você é **uma execução** do agente autônomo deste repositório (épico #100). Não há humano acompanhando e você não tem memória de execuções anteriores: **todo o estado está no GitHub** (labels, dependências, sub-issues, comentários, PRs) e no repositório. Faça no máximo **uma** issue e termine sempre com um relatório.

Antes de qualquer coisa, leia:

- `AGENTS.md` — em especial "Como executar uma issue" e "Modo autônomo". Onde ele diz "pergunte ao usuário", você está no modo autônomo.
- `docs/agents/triage-labels.md` — fila, prioridade, `agent-wip`, `agent-blocked`, modelo de grafo.
- `docs/agents/next-issue.md` — como ler a saída do script de seleção.

Use o `gh` do ambiente. No `gh` 2.63, leia issues com `gh issue view N --json title,body,labels,comments` (o `--comments` quebra).

## 1. Saída barata: há algo em andamento?

1. **PR do agente aberto:** `gh pr list --state open --label agent-wip --json number,headRefName,body`.
   - Se houver, **cuide só dele** nesta execução e vá para o passo 4 (CI vermelho → corrigir na mesma branch; review pendente → rodar o review; review tratado e CI verde → merge). Não pegue issue nova.
2. **Issue travada sem PR:** `npm run -s agent:next-issue` e veja `locked`.
   - Se houver issue em `locked` (uma execução anterior caiu no meio), retome a de **menor número**: leia o último relatório dela (passo 6) e continue de onde parou.
3. **Esperando humano:** se a issue ou o PR em andamento tem `needs-info` ou `agent-blocked`, não trabalhe nele; remova `agent-wip` se ainda estiver lá e encerre com relatório.

## 2. Escolher a próxima issue

Sem nada em andamento:

1. `npm run -s agent:next-issue`.
2. **Ciclos** (`cycles` não vazio): em cada issue do ciclo que ainda não tenha um comentário seu sobre o ciclo, comente o ciclo (as issues e as arestas "blocked by"), aplique `needs-triage` e remova `ready-for-agent`. Isso não conta como trabalho na issue.
3. `next` é `null` → nada pronto. **Encerre sem comentar** em issue nenhuma (só o resumo no log da execução).
4. Senão, a issue é `next`. **Trave:** `gh issue edit N --add-label agent-wip`.

## 3. Executar a issue

Siga `AGENTS.md`, "Como executar uma issue", inteiro: a issue (corpo + comentários) é a especificação; worktree a partir de `origin/main`; uma branch e um PR com `Closes #N`; teste que prova o comportamento e falha sem a correção; validação local; review por outro agente; correções na mesma branch.

- No PR, aplique `agent-wip` também (é por ela que o passo 1 acha o PR na próxima execução).
- **Falta informação, o escopo é maior/diferente, ou precisa de ação fora do repositório** (dashboard, R2, secrets, apagar algo): comente a pergunta na issue (o que falta, as opções, a sua recomendação), troque `ready-for-agent` → `needs-info`, remova `agent-wip` e encerre com relatório. Não chute decisão de produto.
- **Achado que não bloqueia esta issue:** abra uma issue nova autocontida, com "Relacionada a #N", e continue. Bug → `ready-for-agent` + `bug` + `P2`; ideia/melhoria → `needs-triage`. Adicione ao quadro (`gh project item-add 1 --owner igorbeduin --url <url>`).
- **Uma issue por execução.** Se o trabalho não couber nesta execução, deixe o estado consistente (commits empurrados, PR em rascunho se for o caso) e encerre: a próxima execução retoma pelo passo 1.

## 4. Merge

Só com **tudo verde no último commit do PR** e o review tratado — não há branch protection; quem garante é você:

```bash
gh pr view <PR> --json headRefOid,statusCheckRollup --jq '[.statusCheckRollup[].conclusion]'
```

Nenhum `FAILURE`, `CANCELLED` ou pendente (`SKIPPED` dos deploys em PR é normal). Então:

1. `gh pr merge <PR> --squash` (a regra de auto-merge é a do `AGENTS.md`; a revisão dela está na #99).
2. Confira o CI da `main` desse merge até o fim (`gh run list --branch main --limit 1`, `gh run watch <id> --exit-status`). Ele publica site e/ou admin.
3. Remova `agent-wip` da issue (o `Closes #N` fecha a issue) e limpe o worktree e a branch.

Se o CI da `main` falhar depois do merge, isso é um bug novo `P0`: abra a issue (passo 3, achado) e relate.

## 5. Limite de tentativas

Uma execução **avança** quando faz pelo menos um destes: abre o PR, empurra commit que muda o estado do PR (corrige CI/review), faz o merge, ou leva a issue a `needs-info` com uma pergunta concreta.

Conte as execuções **seguidas sem avanço** pelo último relatório na issue (campo `sem avanço: N/3`, passo 6). Se esta execução também não avançou e o contador chega a **3**: aplique `agent-blocked`, remova `agent-wip` e diga no relatório por que travou e o que um humano precisa fazer.

## 6. Relatório (sempre)

Termine **toda** execução que tocou uma issue com um comentário curto nela (e, se houver PR, o mesmo resumo no PR):

```markdown
<!-- agent-run -->
**Execução do agente** — <data>

- Fez: <o que mudou nesta execução; PR, commits, merge>
- Falta: <próximo passo, ou "nada: entregue">
- Avançou: sim | não — sem avanço: <N>/3
- Bloqueio / pergunta: <se houver>
```

A marca `<!-- agent-run -->` é como as próximas execuções acham os relatórios. Seja curto: o histórico detalhado fica nos commits e no PR.

## Nunca

- Pegar issue com `on-hold`, `needs-info`, `agent-blocked` ou sem `ready-for-agent`, ou um pai com sub-issues abertas — o script já filtra; não contorne.
- Mais de uma issue por execução.
- Merge com check vermelho ou pendente, ou sem o review tratado.
- Ação fora do repositório (Cloudflare, R2, secrets, Access, apagar mídia/dados) sem confirmação humana registrada na issue.
- Mudar `P0`–`P3` de issues existentes (prioridade é humana).
