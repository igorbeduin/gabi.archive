# Próxima issue do agente (`npm run agent:next-issue`)

Script que escolhe, de forma determinística, a próxima issue que o agente autônomo pega (#102). A regra está no ADR 012 e o modelo de fila em [`triage-labels.md`](./triage-labels.md); aqui fica como usar.

```bash
npm run agent:next-issue                      # lê o GitHub (gh api graphql), só leitura
npm run agent:next-issue -- --dump fila.json  # também salva o snapshot lido
npm run agent:next-issue -- --input fila.json # roda sobre um snapshot (depurar uma escolha)
```

Precisa do `gh` autenticado com leitura do repositório. Repositório: `GITHUB_REPOSITORY` ou o do clone atual.

## Saída

```json
{
  "next": 102,
  "order": [{ "number": 102, "effectivePriority": "P2", "ownPriority": "P2", "unblocks": 2, "reason": "1º: …" }],
  "skipped": [{ "number": 103, "reason": "bloqueada por #102" }],
  "cycles": []
}
```

- `next`: a issue a pegar, ou `null` se nada está pronto.
- `order`: todas as prontas, na ordem, com o motivo da posição (prioridade efetiva e de onde veio, quantas destrava, prioridade própria).
- `skipped`: as da fila do agente que ficaram de fora e por quê (label `on-hold`/`needs-info`/`agent-blocked`, sub-issues abertas, bloqueio, ciclo). Issues sem `ready-for-agent` nem aparecem.
- `cycles`: ciclos de "blocked by" entre issues abertas. A rotina (#103) aplica `needs-triage` e comenta.

## Como o grafo precisa estar registrado

O script só enxerga relações **nativas** do GitHub: dependências ("Mark as blocked by" na issue, ou `POST /repos/{owner}/{repo}/issues/{n}/dependencies/blocked_by` com o **id** da bloqueadora) e sub-issues ("Add sub-issue"). Uma lista de tarefas no corpo ("- [ ] #70") ou "Relacionada a #N" **não** conta: uma issue-mãe escrita só assim aparece como escolhível.

## Código

- `scripts/agent/select.mjs` — núcleo puro (grafo → ordem), testado em `scripts/agent/select.test.mjs` (`npm run test:agent`, também roda no `npm test`).
- `scripts/agent/next-issue.mjs` — coleta via GraphQL (paginada) e imprime o JSON.
