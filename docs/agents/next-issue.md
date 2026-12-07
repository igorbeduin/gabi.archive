# Próxima issue do agente (`npm run agent:next-issue`)

Script que escolhe, de forma determinística, a próxima issue que o agente autônomo pega (#102). A regra está no ADR 012 e o modelo de fila em [`triage-labels.md`](./triage-labels.md); aqui fica como usar.

```bash
npm run -s agent:next-issue                   # lê o GitHub pela REST (gh api repos/…), só leitura; -s = só o JSON
npm run -s agent:next-issue -- --dump fila.json  # também salva o snapshot lido
npm run -s agent:next-issue -- --input fila.json # roda sobre um snapshot (depurar uma escolha)
# o snapshot é { mode, loteBranch, issues } (ou a lista antiga, sem lote); o --input confia nele: só para depurar, nunca para a escolha real
```

Precisa do `gh` autenticado com leitura do repositório. Repositório: `GITHUB_REPOSITORY` ou o do remote `origin` do git (não usa `gh repo view`). Só REST, porque na nuvem do Claude Code o GraphQL responde 403 (#124). Para ler o JSON em outro programa use `npm run -s` (sem `-s` o npm imprime o cabeçalho do script antes) ou `node scripts/agent/next-issue.mjs`.

## Saída

```json
{
  "next": 102,
  "order": [{ "number": 102, "effectivePriority": "P2", "ownPriority": "P2", "unblocks": 2, "reason": "1º: …" }],
  "skipped": [{ "number": 103, "reason": "bloqueada por #102" }],
  "locked": [],
  "cycles": []
}
```

- `next`: a issue a pegar, ou `null` se nada está pronto.
- `order`: todas as prontas, na ordem, com o motivo da posição (prioridade efetiva e de onde veio, quantas destrava, prioridade própria).
- `skipped`: as da fila do agente que ficaram de fora e por quê (label `on-hold`/`needs-info`/`agent-blocked`, sub-issues abertas, bloqueio, ciclo). Issues sem `ready-for-agent` nem aparecem. No bloqueio, o motivo lista primeiro as bloqueadoras com número, na ordem, e depois as inacessíveis (que o token não enxerga) numa contagem: `bloqueada por #3, bloqueadora inacessível` ou `bloqueada por #3, 2 bloqueadoras inacessíveis` (#221, mesmo texto da trama#155).
- **Modo local (#751):** com o modo `local` e o checkout numa branch `lote/AAAA-MM-DD`, uma bloqueadora entregue no lote ([`triage-labels.md`](./triage-labels.md), "Bloqueadora entregue no lote") conta como resolvida: o item ganha `deliveredBlockers` e o motivo, `; bloqueadora entregue no lote: #N`. Rode no worktree do lote; fora dele, nada é liberado.
- `locked`: issues com `agent-wip` (uma execução em andamento) **ou** com PR aberto que as fecha (`(?i)\b(closes|fixes|resolves) #N\b` no corpo do PR, #136). Lista de números, como na trama (igorbeduin/trama#14): o motivo é derivado por quem consome. Ficam fora da `order`. A rotina (#103) retoma uma issue travada antes de pedir outra; uma `locked` só por PR (sem `agent-wip`) ela só retoma se o PR é do agente (tem `<!-- agent-run -->` ou `<!-- agent-review:`), senão é de quem abriu o PR. Qualquer menção literal no corpo do PR trava a issue (mesmo citada em texto ou bloco de código); para destravar, edite o corpo do PR.
- Quem consome: a rotina `/work-next-issue` (`.claude/commands/work-next-issue.md`).
- `cycles`: ciclos de "blocked by" entre issues abertas. A rotina (#103) aplica `needs-triage` e comenta.

## Como o grafo precisa estar registrado

O script só enxerga relações **nativas** do GitHub: dependências ("Mark as blocked by" na issue, ou `POST /repos/{owner}/{repo}/issues/{n}/dependencies/blocked_by` com o **id** da bloqueadora) e sub-issues ("Add sub-issue"). Uma lista de tarefas no corpo ("- [ ] #70") ou "Relacionada a #N" **não** conta: uma issue-mãe escrita só assim aparece como escolhível.

## Código

- `scripts/agent/select.mjs` — núcleo puro (grafo → ordem), testado em `scripts/agent/select.test.mjs` (`npm run test:agent`, também roda no `npm test`).
- `scripts/agent/collect.mjs` — modo do agente (`fetchMode`) e entregas no lote (`annotateLoteDeliveries`: lê os comentários só das bloqueadoras com `agent-delivered`, #751); coleta pela REST (`GET …/issues?state=open`, sem os PRs; `GET …/pulls?state=open` para saber que issues os PRs abertos fecham (campo `pullRequests` de cada issue); `…/issues/{n}/sub_issues` e `…/issues/{n}/dependencies/blocked_by` só quando o resumo da listagem diz que a issue tem alguma). Todas as listas são paginadas (100 por página). Bloqueadora de outro repositório bloqueia, mas não entra no grafo local. Testado com respostas simuladas em `scripts/agent/collect.test.mjs`.
- `scripts/agent/next-issue.mjs` — descobre o repositório, chama a coleta e imprime o JSON.
