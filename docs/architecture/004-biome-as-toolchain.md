# ADR 004: Biome como Linter e Formatador

> Registrado retroativamente na auditoria de 02/08/2026. A decisão foi tomada e implementada durante a Milestone 3 (tarefa 3.0), mas nunca havia sido documentada.

## Contexto

A Milestone 3 do projeto trata de qualidade e testes. Antes de escrever qualquer teste, era preciso decidir como padronizar o código: o repositório tem uma mistura de arquivos `.astro`, `.ts`, `.js`, `.json` e `.scss`, escritos parte por humano e parte por agentes, e sem um formatador comum o diff de cada commit fica poluído por mudanças de estilo.

A configuração histórica padrão do ecossistema JavaScript é ESLint (lint) + Prettier (formatação), duas ferramentas separadas, com plugins separados para Astro e TypeScript, e um custo recorrente de manutenção de configuração — incluindo a necessidade de mediar conflitos entre as regras de estilo do ESLint e as do Prettier.

## Opções Consideradas

| Opção | Prós | Contras |
| :--- | :--- | :--- |
| **ESLint + Prettier** | Padrão de mercado; ecossistema de plugins enorme; suporte oficial a Astro via `eslint-plugin-astro`. | Duas ferramentas, dois arquivos de config, dois passos de CI; precisa de `eslint-config-prettier` para desarmar regras conflitantes; lento em projetos grandes. |
| **Biome** | Uma única ferramenta para lint e formatação; um único arquivo de config; escrita em Rust, ordens de magnitude mais rápida; `organizeImports` embutido. | Ecossistema de regras menor que o do ESLint; suporte a `.astro` limitado ao bloco de script (o template não é analisado); regras de a11y bem mais rasas. |
| **Nenhuma ferramenta** | Zero configuração. | Inviável num projeto com múltiplos autores (humano + agentes). |

## Decisão

Adotar **Biome 2.5.6** como ferramenta única de lint e formatação, com configuração em `biome.json` na raiz do repositório.

Parâmetros efetivamente adotados:

- Indentação com **espaços, largura 2**; linha de até **100** colunas.
- JavaScript/TypeScript: **aspas simples**, ponto e vírgula sempre, vírgula final no estilo `es5`.
- JSON: sem vírgula final.
- Linter no preset `recommended`, com dois ajustes deliberados:
  - `a11y/noSvgWithoutTitle` **desligada** — os SVGs do projeto são decorativos (o ícone de flor do menu), e o nome acessível vem do `aria-label` do botão que os contém, não de um `<title>` interno.
  - `style/useBlockStatements` **como erro** — proíbe `if (x) return;` sem chaves.
- Em arquivos `.astro`, `noUnusedImports` e `noUnusedVariables` ficam desligadas, porque o Biome não enxerga o uso de um componente dentro do template e acusaria falso positivo em todo import de componente.
- `vcs.useIgnoreFile: true` — o `.gitignore` é a fonte única de verdade sobre o que ignorar.

Scripts expostos no `package.json`: `lint` (`biome check .`), `lint:fix` (`biome check --write .`) e `format` (`biome format --write .`).

## Consequências

- O lint **não cobre o template dos arquivos `.astro`**, apenas o bloco `<script>`. Erros de marcação e de acessibilidade no HTML dos componentes não são detectados automaticamente — a revisão continua sendo humana (Milestone 6) ou via testes E2E.
- Como o Biome não substitui a checagem de tipos, o projeto precisa de um passo separado para isso: `npm run typecheck` (`astro check`), adicionado na auditoria de 02/08/2026.
- Sair do Biome no futuro custa reescrever a configuração inteira, já que `biome.json` não tem equivalência direta com `.eslintrc` + `.prettierrc`.
- O `biome.json` atual usa o campo `linter.recommended`, que a versão 2.5.6 já sinaliza como descontinuado em favor de `preset`. A migração (`biome migrate`) foi deixada em aberto na auditoria por ser mudança de configuração com potencial de alterar o conjunto de regras ativas. Resolvido depois na auditoria; histórico em `docs/history/milestones-archive.md`.
