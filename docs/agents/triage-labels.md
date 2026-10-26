# Triage labels

As skills e os agentes falam em cinco papéis. Este arquivo mapeia o papel para a label real do repo.

Papel `needs-triage` → label `needs-triage` — maintainer ainda precisa avaliar
Papel `needs-info` → label `needs-info` — falta informação
Papel `ready-for-agent` → label `ready-for-agent` — especificado, um agente pode executar sozinho
Papel `ready-for-human` → label `ready-for-human` — exige implementação ou decisão humana
Papel `wontfix` → label `wontfix` — não será feito
Papel `on-hold` → label `on-hold` — adiada de propósito; **não pegar** até a label sair (a issue diz o motivo e o que a destrava)

Labels de tipo (além da triagem): `bug`, `feat`, `chore`, `docs`, `content`.

Uma issue nova nasce com `needs-triage` + um tipo. Só entra na fila do agente depois de `ready-for-agent`.

**Fila do agente:** issues abertas com `ready-for-agent` e **sem** `on-hold` (`gh issue list --label ready-for-agent --search "-label:on-hold -label:needs-info -label:agent-blocked"`). Uma issue em `on-hold` perde a label `ready-*`; ao destravar, volta para `ready-for-agent` ou `ready-for-human`.

## Prioridade

`P0` crítico (produção quebrada ou dado em risco) · `P1` alta · `P2` normal · `P3` baixa. **Sem label `P*` vale `P2`.** A prioridade só ordena a fila; quem decide o que pode ser pego são as labels de triagem e o grafo (abaixo). Classificar as issues é decisão humana: o agente não aplica `P*` por conta própria, exceto na issue que ele mesmo abre (bug achado no caminho → `P2`, inclusive falha do CI da `main` depois de um merge seu).

## Labels do agente autônomo (#100)

- `agent-wip` — **trava**: uma execução do agente está com essa issue (ou o PR dela) em andamento. Outra execução não pega a issue. Ao terminar o trabalho na issue (merge, `needs-info`, `agent-blocked`), a execução remove a label **por último**, depois do relatório; ao deixar o trabalho para a próxima execução retomar, mantém a label.
- `agent-blocked` — o agente fez **3 execuções sem avanço** na issue. Sai da fila até um humano olhar; o último comentário do agente diz o motivo.

**Quando roda:** de hora em hora, por agendamento, e também quando uma issue fica pronta (workflow `Agent wake`). Ver [`agent-wake.md`](./agent-wake.md).

**De volta à fila:** quando um humano responde a pergunta de uma issue `needs-info` (ou resolve o motivo de `agent-blocked`), ele registra a resposta na issue e troca a label de volta para `ready-for-agent`.

## A fila e o grafo de issues

**Pode ser escolhida:** issue aberta com `ready-for-agent` e **sem** `on-hold`, `needs-info` nem `agent-blocked`. Com `agent-wip` ou com **PR aberto que a fecha** (`Closes #N` / `Fixes #N` / `Resolves #N` no corpo do PR) ela fica travada (`locked`), fora da ordem (#136, mesma regra da trama): o trabalho já é de alguém. O agente só retoma uma travada só por PR se o PR é dele (tem comentário `<!-- agent-run -->` ou `<!-- agent-review:`).

A ordem entre elas vem do grafo nativo do GitHub (decisão de 21/10/2026, ADR 012):

| Relação no GitHub | Significado | Efeito na fila |
| :--- | :--- | :--- |
| **"Blocked by"** (dependência) | Precedência obrigatória | Só fica pronta quando todas as que a bloqueiam estão fechadas |
| **Sub-issue** | Decomposição do trabalho | O pai **nunca** é escolhido enquanto tiver filhas abertas |
| "Relacionada a #N" (texto) | Contexto | Nenhum |

Entre as prontas, a ordem é calculada por script (`npm run agent:next-issue`, ver [`next-issue.md`](./next-issue.md)), não por julgamento: prioridade efetiva (a maior entre a issue e tudo o que depende dela, transitivamente) → quantas issues ela destrava → prioridade própria → número da issue.

