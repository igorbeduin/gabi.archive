---
description: Uma execução do agente autônomo do gabi.archive — retoma o que está em andamento ou pega a próxima issue da fila e a leva até o merge (ou até precisar de um humano).
---

# /work-next-issue — uma execução do agente autônomo

Você é **uma execução** do agente autônomo deste repositório (épico #100). Não há humano acompanhando e você não tem memória de execuções anteriores: **todo o estado está no GitHub** (labels, dependências, sub-issues, comentários com marcas, PRs) e no repositório. Faça no máximo **uma** issue e termine com relatório.

Antes de qualquer coisa, leia:

- `AGENTS.md` — "Como executar uma issue" e "Modo autônomo". Onde ele diz "pergunte ao usuário", vale o modo autônomo.
- `docs/agents/triage-labels.md` — fila, prioridade, `agent-wip`, `agent-blocked`, modelo de grafo.
- `docs/agents/next-issue.md` — saída do script de seleção.

Use o `gh` do ambiente. No `gh` 2.63, leia issues com `gh issue view N --json title,body,labels,comments` (o `--comments` quebra).

## Marcas nos comentários

O estado entre execuções vive em comentários com marcas HTML (invisíveis na interface). Procure-as pelo texto, nunca pelo autor (o agente pode comentar com a conta do dono).

| Marca | Onde | Para quê |
| :--- | :--- | :--- |
| `<!-- agent-claim: <ISO-8601> -->` | issue | Esta execução pegou a issue agora (trava com horário) |
| `<!-- agent-run -->` | issue (e PR) | Relatório de uma execução (passo 7) |
| `<!-- agent-review: ok -->` / `<!-- agent-review: findings -->` | PR | O review por outro agente foi feito; resultado |
| `<!-- agent-cycle: 12,34 -->` | issue | Ciclo de dependências já reportado |

**Atividade do agente** numa issue = o horário mais recente entre esses comentários (issue e PR dela) e os commits da branch dela.

## 1. Há algo em andamento?

1. Liste o que está travado: `gh issue list --state open --label agent-wip --json number,labels` e `gh pr list --state open --label agent-wip --json number,headRefName,isDraft,body`.
2. Para cada issue travada (`agent-wip`), ache o PR dela, com ou sem a label: `gh pr list --state open --search "#N in:body" --json number,headRefName,body` dá só **candidatos** (a busca do GitHub é frouxa); fique apenas com o PR cujo corpo tem exatamente `Closes #N` / `Fixes #N` / `Resolves #N` (regex `(?i)\b(closes|fixes|resolves) #N\b`). Sem nenhum, procure pela branch `*/N-*` (`gh pr list --state open --json number,headRefName`). Um PR com `agent-wip` cuja issue não tem mais a label entra nesta lista pela issue do `Closes #N` dele.
3. **Outra execução ainda pode estar nela:** se a última atividade do agente na issue tem **menos de 3 horas**, não toque: encerre sem comentar ("em andamento por outra execução" no log).
4. Se a issue travada tem `needs-info` ou `agent-blocked`: remova `agent-wip` **da issue e do PR**, e encerre (nada a fazer até um humano).
5. Senão, **retome a de menor número** (execução anterior caiu no meio): escreva um novo `agent-claim` com o horário atual, faça a conferência de empate (passo 2.4) e siga para o passo 4 com o PR que achou, ou para o passo 4 do zero se não houver PR. Ao recriar o worktree, parta da **branch remota existente** (`git worktree add ../gabi.archive-N origin/<branch>`), não de `origin/main`.

Só uma issue por execução: se retomou, não pegue outra.

## 2. Escolher a próxima issue

Sem nada em andamento:

1. `npm run -s agent:next-issue`. **Se o comando falhar** (gh sem autenticação, rede, erro de paginação do próprio script): não escolha issue por julgamento (ADR 012), não comente, encerre com o erro no log.
2. `next` é `null` → nada pronto: encerre sem comentar.
3. Senão a issue é `next`. **Trave:** `gh issue edit N --add-label agent-wip` e comente `<!-- agent-claim: <agora> -->` (pode ser a primeira linha de um comentário curto: "Pegando esta issue.").
4. **Confira o empate** (duas execuções podem começar quase juntas e as duas verem a fila livre): logo depois de escrever o seu `agent-claim`, liste os comentários da issue pelo REST, que traz o relógio do GitHub e o id numérico: `gh api repos/{owner}/{repo}/issues/N/comments --paginate --jq '.[] | {id, created_at, body}'`. Contam só os `agent-claim` publicados **depois do último `<!-- agent-run -->`** da issue (os anteriores são de execuções que já terminaram) e com `created_at` de **menos de 3 horas**. Se algum deles foi publicado **antes** do seu — compare o `created_at`, nunca o horário escrito na marca (o relógio de cada máquina pode divergir); `created_at` igual: vale a ordem da lista —, a issue é da outra execução: **recue** sem tocar em mais nada — apague o seu comentário de claim (`gh api -X DELETE repos/{owner}/{repo}/issues/comments/<id>`, com o `id` numérico dessa listagem) ou, se não conseguir, comente que recuou —, não mexa em `agent-wip` e encerre sem relatório ("recuou: empate com outra execução" no log). Não pegue outra issue nesta execução.
5. Antes de criar branch, confira se já existe PR aberto para ela (passo 1.2) e continue nele se existir.

## 3. Ciclos de dependência

Se `cycles` não estiver vazio, para cada ciclo que contenha **ao menos uma issue `ready-for-agent`** e que ainda não tenha o comentário `<!-- agent-cycle: <números> -->` nessas issues: comente o ciclo (as issues e as arestas "blocked by"), com a marca, e nas issues `ready-for-agent` do ciclo aplique `needs-triage` e remova `ready-for-agent`. Não mexa em issues do ciclo que não são da fila do agente. Isso não conta como trabalho de issue: siga com o passo 1/2 normalmente.

## 4. Executar a issue

Siga `AGENTS.md`, "Como executar uma issue", inteiro: a issue (corpo + comentários) é a especificação; worktree a partir de `origin/main` (ou da branch existente, ao retomar); uma branch e um PR com `Closes #N`; teste que prova o comportamento e falha sem a correção; validação local; review por outro agente; correções na mesma branch.

- Aplique `agent-wip` também no PR (é por ela que a próxima execução acha o PR).
- **Review:** ao terminar o review por outro agente, comente no PR `<!-- agent-review: ok -->` ou `<!-- agent-review: findings -->` com o resumo e o que foi corrigido/descartado. Se o subagente de review **não puder rodar**, não faça merge: relate e conte como sem avanço.
- **Falta informação, o escopo é maior/diferente, ou precisa de ação fora do repositório** (dashboard, R2, secrets, apagar algo): comente a pergunta na issue (o que falta, as opções, a sua recomendação), troque `ready-for-agent` → `needs-info`, escreva o relatório (passo 7) e, por último, remova `agent-wip` da issue e do PR. Não chute decisão de produto. A próxima execução pega outra issue.
- **Achado que não bloqueia esta issue:** abra uma issue nova autocontida, com "Relacionada a #N", e continue. Bug → `ready-for-agent` + `bug` + `P2`; ideia/melhoria → `needs-triage` + o tipo (`feat` ou `chore`). Adicione ao quadro (`gh project item-add 1 --owner igorbeduin --url <url>`) se o token tiver o escopo `project`; se não, siga sem.
- **Ação que um humano precisa fazer depois** (ex.: rodar uma escrita no R2, configurar algo no dashboard, conferir um deploy) e que não impede entregar esta issue: não deixe só no texto do relatório. Abra uma issue nova **autocontida** (o que fazer, comandos exatos, por quê, como conferir) com `ready-for-human` + o tipo, "Relacionada a #N", adicione ao quadro como acima e cite o número dela no relatório (campo "Ação humana"). Se a ação é necessária para concluir **esta** issue, o caminho é o `needs-info` acima.
- **Uma issue por execução.** Se o trabalho não couber, deixe tudo empurrado e consistente e encerre: a próxima execução retoma pelo passo 1.

## 5. Merge

Só com o review registrado (`agent-review`, findings tratados) e **o CI do último commit do PR concluído e verde** — não há branch protection; quem garante é você:

1. PR em rascunho → `gh pr ready <PR>`. PR em conflito ou atrás da `main` → atualize a branch (merge/rebase de `origin/main`), valide de novo e espere o CI desse commit.
2. `gh pr checks <PR> --watch --fail-fast` tem de sair com código 0, **e** `quality` e `e2e` têm de aparecer como `SUCCESS` em `gh pr view <PR> --json statusCheckRollup` (lista vazia = o CI nem começou: espere). `SKIPPED` dos jobs de deploy em PR é normal.
3. `gh pr merge <PR> --squash` (regra de auto-merge do `AGENTS.md`; revisão na #99). Guarde o SHA do merge (`gh pr view <PR> --json mergeCommit`).
4. Acompanhe **o CI desse commit** na `main`: `gh run list --workflow ci.yml --commit <sha> --json databaseId` (repita até aparecer) e `gh run watch <id> --exit-status`. É ele que publica site e/ou admin.
5. Limpe worktree e branch desta issue.
6. Escreva o relatório (passo 7).
7. **Por último**, remova `agent-wip` da issue e do PR (o `Closes #N` já fechou a issue).

Se o CI da `main` falhar depois do merge: abra um bug com o link do run e a causa provável — `ready-for-agent` + `bug` + `P2` se for código; `ready-for-human` se for infraestrutura (token, secrets, Cloudflare) — e relate.

## 6. Avanço e limite de tentativas

Uma execução **avança** quando faz pelo menos um destes: abre o PR; faz o CI do PR passar de vermelho para verde; trata os findings do review (commit + `agent-review` atualizado); faz o merge; ou leva a issue a `needs-info` com uma pergunta concreta. Empurrar uma tentativa que continua vermelha **não** é avanço.

- **CI ainda rodando** (sem resultado) não é avanço nem fracasso: encerre com relatório "aguardando CI" sem mexer no contador.
- O contador `sem avanço` começa em **0** na primeira execução de uma issue, volta a **0** quando a execução avança, e volta a **0** quando há comentário humano ou troca de label feita por humano depois do último relatório (ex.: alguém tirou `agent-blocked`). Como o agente pode comentar com a conta do dono, "comentário humano" é o que **não** tem nenhuma marca `<!-- agent-… -->` e foi feito depois do último `agent-run`.
- Se esta execução não avançou e o contador chega a **3 ou mais**: aplique `agent-blocked`, diga no relatório por que travou e o que um humano precisa fazer e, por último, remova `agent-wip` da issue e do PR.

## 7. Relatório

Termine toda execução que trabalhou numa issue com um comentário curto nela (e o mesmo resumo no PR, se houver):

```markdown
<!-- agent-run -->
**Execução do agente** — <data e hora>

- Fez: <o que mudou nesta execução; PR, commits, merge>
- Falta: <próximo passo, ou "nada: entregue">
- Avançou: sim | não | aguardando CI — sem avanço: <N>/3
- Ação humana: <#M, a issue `ready-for-human` aberta para o que um humano precisa fazer, ou "nenhuma">
- Bloqueio / pergunta: <se houver>
```

**A trava sai por último.** Em todo caminho que termina o trabalho numa issue (merge, `needs-info`, `agent-blocked`), a ordem é: limpeza → relatório `<!-- agent-run -->` → remover `agent-wip` da issue e do PR. Sem `agent-wip`, outra sessão entende que a execução terminou. Ao deixar trabalho para a próxima execução retomar, **mantenha** `agent-wip`: é por ela que o passo 1 acha a issue.

Seja curto: o detalhe fica nos commits e no PR. Execuções que encerraram sem trabalhar numa issue (fila vazia, outra execução em andamento, erro do `next-issue`) não comentam; deixam o motivo no log.

## Nunca

- Pegar issue com `on-hold`, `needs-info`, `agent-blocked` ou sem `ready-for-agent`, ou um pai com sub-issues abertas — o script já filtra; não contorne nem escolha por julgamento.
- Mais de uma issue por execução, ou tocar uma issue com atividade do agente há menos de 3 horas.
- Merge com check vermelho, pendente ou ausente, ou sem `agent-review`.
- Remover `agent-wip` antes do relatório, ou deixar uma ação humana pendente só no texto do relatório, sem issue `ready-for-human`.
- Ação fora do repositório (Cloudflare, R2, secrets, Access, apagar mídia/dados) sem confirmação humana registrada na issue.
- Mudar `P0`–`P3` de issues existentes (prioridade é humana).
