# Como o agente autônomo é acordado

O agente autônomo (#100) roda numa **tarefa agendada na nuvem do Claude Code**. Cada disparo é uma execução de `/work-next-issue` (`.claude/commands/work-next-issue.md`): no máximo uma issue, até o merge ou até precisar de humano. Há dois gatilhos (decisão de 22/10/2026, #104):

| Gatilho | Onde vive | Quando dispara |
| :--- | :--- | :--- |
| **Agendamento** | Na tarefa, na nuvem do Claude Code | De hora em hora. É a reserva: retoma trabalho em andamento e pega o que os outros gatilhos perderam. |
| **Label** | `.github/workflows/agent-wake.yml` (#118) | Quando uma issue fica pronta: a label `ready-for-agent` é aplicada, ou `on-hold`, `needs-info` ou `agent-blocked` sai de uma issue que tem `ready-for-agent`. |

As tarefas na nuvem só aceitam gatilhos do GitHub para pull request e release, não para issues. Por isso o workflow chama o endpoint de API da tarefa (`POST <fire url>`, docs do Claude Code, "Automate work with scheduled tasks" → "Trigger a scheduled task"), com o corpo `{"text": "issue #N ficou pronta"}`. A execução recebe esse texto só como contexto: quem decide a issue continua sendo `npm run agent:next-issue`, então acordar por uma issue não garante que seja ela a pega.

## O workflow

- `permissions: {}`, sem checkout: o job só faz a chamada HTTP. A lógica fica no passo `Fire` do YAML e é testada em `scripts/agent/wake.test.mjs` (roda no `npm test`).
- **Filtro no job** (`if:`): só as mudanças acima criam run. Outras labels (`P2`, `bug`, `agent-wip`…) não sobem runner nem cancelam um disparo pendente.
- **Debounce:** espera 30 s antes de chamar, com `concurrency` por issue e `cancel-in-progress`. Várias mudanças relevantes na mesma issue em 30 s resultam num disparo só.
- **Secrets** (do repositório, criados na #104): `CLAUDE_AGENT_FIRE_URL` e `CLAUDE_AGENT_FIRE_TOKEN`. Sem algum deles o job termina com sucesso e um aviso (`::warning::`) e o agente não é acordado. URL e token nunca vão para o repositório.
- Se a API recusar (token revogado, limite estourado), o job falha com a resposta no log, para ficar visível na aba Actions. A execução agendada continua de reserva.

## Como pausar

- **Tudo:** desligue a tarefa na nuvem do Claude Code. Se o workflow passar a falhar ao chamar uma tarefa desligada, apague também o secret `CLAUDE_AGENT_FIRE_TOKEN`.
- **Só o gatilho por label:** apague o secret `CLAUDE_AGENT_FIRE_TOKEN` (ou desative o workflow `Agent wake` na aba Actions). O agendamento de hora em hora continua.
- **Uma issue:** `on-hold` tira a issue da fila sem mexer nos gatilhos.

## Limite

A API aceita no máximo **30 disparos por hora** por tarefa. O debounce cuida das rajadas numa issue; uma triagem em massa (muitas issues viram `ready-for-agent` de uma vez) pode estourar o limite. Não tem problema: cada execução pega uma issue só, e o agendamento de hora em hora segue drenando a fila.
