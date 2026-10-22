# Domain docs

Como consumir a documentação de domínio deste repo.

## Antes de explorar, ler

- `CONTEXT.md` na raiz (glossário e visão do produto)
- ADRs em `docs/architecture/` que toquem a área do trabalho
- `docs/agents/issue-tracker.md` se a pergunta for "o que fazer agora"

Se `CONTEXT.md` não existir, não inventar um; avisar. Os ADRs **já existem** neste repo — não sugerir criá-los do zero nem movê-los para `docs/adr/`.

## Layout deste repo (single-context, paths reais)

```text
/
├── CONTEXT.md
├── AGENTS.md
├── PROJECT_HUB.md          ← índice; não é backlog
├── docs/
│   ├── agents/             ← tracker, labels, estas regras
│   ├── architecture/       ← ADRs 001–012 (não é docs/adr/)
│   ├── specs/              ← specs históricas por milestone
│   ├── history/            ← backlog antigo congelado
│   ├── deploy/
│   └── performance/
├── apps/web/
├── apps/admin/
└── packages/
```

Não usar o layout-exemplo do Matt (`docs/adr/`, `CONTEXT-MAP.md`) neste repositório.

## Vocabulário

Ao nomear um conceito em issue, PR, hipótese ou teste, use o termo de `CONTEXT.md`. Não trocar Showcase por "página de projeto" nem Archive por "galeria" se o glossário já fixou o termo.

## Conflito com ADR

Se a saída contradisser um ADR, dizer explicitamente: "Contradiz o ADR NNN, mas vale reabrir porque…". Não sobrescrever em silêncio.
