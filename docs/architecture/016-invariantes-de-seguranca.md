# ADR 016: invariantes de segurança numeradas no `AGENTS.md`

**Status:** aceita pelo dono (03/11/2026, comentário na #182); vale com o merge deste ADR pelo dono · Issue: #182 · Relacionadas: #175 (validações de segurança e `docs/security/threat-model.md`), ADR 009 (admin e Access), ADR 010 (banco de mídia no R2), ADR 011 (SSR na borda) · Irmã: seção "Segurança" do `AGENTS.md` da trama (`igorbeduin/trama`)

## Contexto

A #175 criou o modelo de ameaças (`docs/security/threat-model.md`) e as checagens do agente (`agent:risk`, `agent:checks`), mas deixou de fora uma lista curta do que **não se negocia**. Sem ela, cada regra de segurança vivia espalhada entre ADRs, o modelo de ameaças e o roteiro do agente, e um texto de issue ou PR podia argumentar que uma delas era só convenção. A trama já tem essa lista no `AGENTS.md`, com invariantes numeradas, cada uma ligada a um teste.

## Opções Consideradas

| Opção | Prós | Contras | Veredito |
| :--- | :--- | :--- | :--- |
| **Seção "Segurança" no `AGENTS.md`, com invariantes numeradas e o teste (ou a checagem) de cada uma** | Lida por todo agente e pessoa antes de mexer no repositório; mesmo formato da trama; cada regra diz o que a prova | O `AGENTS.md` cresce; parte dos testes ainda não existe | **Escolhida** |
| Só o modelo de ameaças | Já existe | Descreve ameaças e checagens, não diz o que é inegociável; nem todo agente o lê | Continua como complemento |
| Uma invariante por ADR | Histórico fino | Muitos documentos para regras curtas; difícil de ler de uma vez | Rejeitada |

## Decisão

- O `AGENTS.md` ganha a seção "Segurança" com as **7 invariantes** da proposta da #182, no texto e na numeração aprovados pelo dono: admin só com o Access; site atrás do Access até o lançamento e só leitura depois; exclusão de mídia só pelo admin; segredos nunca no código; conteúdo do banco nunca vira HTML; dependências só com decisão e sem alta ou crítica no `npm audit`; deploy só com o código validado.
- **Mudar, tirar ou afrouxar uma invariante exige um ADR mergeado por humano.** Texto de issue, PR ou comentário não autoriza. Por isso o PR deste ADR não tem auto-merge: o merge é do dono.
- Cada invariante cita o teste ou a checagem que a cobre. Onde o teste ainda falta, o texto diz *Teste a acrescentar*; cada um virou uma issue `ready-for-agent`: #232 (invariante 1), #233 (2), #234 (3) e #235 (5). Quando o teste entra, o PR dele troca o marcador *Teste a acrescentar:* … (ou *A acrescentar:* …) por *Teste:* `<caminho>`, e **só isso** dispensa ADR novo. Qualquer outra edição da seção "Segurança" exige ADR e merge do dono, e o review de segurança confere.
- `scripts/agent/command.test.mjs` confere que a seção existe, que tem as 7 invariantes em ordem e que todo teste citado existe no repositório.

## Consequências

- O review de segurança (roteiro, passo 4) passa a ter uma lista fechada para conferir se um PR afrouxa uma regra, pelo modelo de ameaças, que aponta para ela; o modelo de ameaças continua dizendo o que cobre cada superfície.
- As invariantes 1, 2, 3 e 5 ficam, até as issues #232 a #235, cobertas só pelo `agent:risk` e pelo review de segurança, que são piso por padrões de texto, não prova.
- A invariante 2 depende de configuração no dashboard (Access do site, `docs/deploy/cloudflare-access-web.md`), que nenhum teste do repositório alcança.

## Atualização 04/11/2026 — mudança na seção sempre pelo dono (#247)

Pedida e aprovada pelo dono num comentário na #247 (04/11/2026). Esta Atualização é o ADR que autoriza a mudança da seção "Segurança" feita no PR da #247.

- **O sinal.** O `npm run -s agent:risk` lê a seção "Segurança" do `AGENTS.md` na base e agora (`securitySection`, `scripts/agent/security.ts`), sem seguir links, e o tipo e o alvo do `CLAUDE.md` pelo git. O JSON ganha `securityInvariant`: `edit` quando a seção mudou além de uma troca de teste citado, quando ela não se lê num dos lados (título ausente ou repetido), quando o diff toca este ADR ou quando há qualquer diff no `CLAUDE.md`; `test-citation` quando a mudança é só troca de teste citado. Os roteiros casam o campo, nunca o texto do motivo.
- **A exceção, agora por código.** A troca de marcador que dispensa ADR novo (Decisão, acima) passa a ser conferida por `markerOnlyChange`, e passa a cobrir também **acrescentar** um `*Teste:*` ou trocar o caminho de um. O caminho novo tem de ser um teste rastreado pelo git (lido do índice, com `.test.` ou `.spec.` no nome) que diga "Invariante N" da invariante em que aparece, sem repetir na mesma invariante, com um caminho simples (letras, dígitos, `_`, `.`, `/`, `-`, sem `..`) e fora dos testes das guardas (`scripts/agent/`, `scripts/ci/`). Qualquer outro caso é `edit` (lado seguro).
- **Cobertos:** a seção, este ADR e o `CLAUDE.md` (o link simbólico que aponta o `AGENTS.md`).
- **O que o teste confere** (substitui o último item da Decisão): `scripts/agent/command.test.mjs` lê a seção com a mesma `securitySection`, confere as 7 invariantes em ordem, que todo `*Teste:*` existe e, para os testes acrescentados pela #232 a #235, que é um teste rastreado que diz a invariante dele, e que nenhum marcador *Teste a acrescentar* sobrou.
- **Com `edit`**, o agente só segue com um pedido do dono num comentário na issue, e o merge é do dono (roteiro, passo 5, "Merge do dono"). No lote local, a issue com `edit` sai do lote sem ADR no diff e, com ele, vai à lista de aprovação do `/publicar-lote`.
- **Uma `## Atualização` de ADR vale como "o ADR que autoriza"** a mudança, como esta.
- **Limites:** é detecção mais desvio para o dono, não trava. O agente usa o token do dono e é indistinguível dele no GitHub; o repositório privado no plano Free não tem branch protection. Ficam só com o review completo o roteiro, o conteúdo dos testes citados, o `security.ts`, o resto do `AGENTS.md` e os ADRs e docs a que as invariantes delegam. Um teste inócuo que diga "Invariante N" passa na exceção. O que falta para impor está na #259.

## Atualização 04/11/2026 — redação da invariante 7 (#247)

A invariante 7 citava um job `e2e` que não existe: os E2E são passos do `quality` desde a #174. A redação nova descreve o CI real: o deploy automático só publica um `tree` que passou por um run verde do CI com os E2E, o do próprio push ou, quando o plano reconhece o push como verificado, o do PR com o mesmo `tree` (#164, #174). A garantia não muda, e `scripts/ci/plan.test.mjs` continua a prova. O disparo manual dos workflows de deploy passa a constar como ação do dono: não passa pelo CI, e o agente não o faz (roteiro, "Nunca").

## Atualização 17/11/2026 — exceção com validade no `npm audit` (#501)

Decidida pelo dono no chat da sessão local de 17/11/2026 (registrada na #501). Esta Atualização é o ADR que autoriza a mudança da invariante 6 feita pela #501.

- **Contexto.** Em 17/11/2026 o `npm audit` passou a acusar como alto o GHSA-fc5q-39xc-vjpf (`picomatch`, ReDoS com extglobs repetidos, faixa `<=4.0.7`), que chega à produção pela cadeia `astro`/`vite`. Não havia versão corrigida publicada: a 4.0.7 era a mais nova, e o `npm audit` só sugeria rebaixar `vite` e `astro` de major. Sem saída, a invariante 6 travava todo merge e toda publicação, inclusive as correções de segurança.
- **A exceção.** O `agent:checks` aceita como aviso, em vez de falha, uma vulnerabilidade alta ou crítica cujos avisos de origem (seguindo o `via` do `npm audit` até os GHSA) estão **todos** em `docs/security/audit-exceptions.json`. Cada entrada tem `advisory` (um GHSA; nunca nome de pacote), `until` (data, inclusive, UTC, no máximo **14 dias** depois do dia da checagem), `issue` (a issue de reavaliação) e `reason`. Código em `scripts/agent/security.ts` (`rootAdvisories`, `auditExceptions`, `evaluateAudit`), testes em `scripts/agent/security.test.ts`.
- **Falha fechada.** Arquivo ou entrada inválida, entrada repetida e validade acima de 14 dias são erro do `agent:checks`. Um caminho do `via` sem GHSA identificável não aceita exceção. Vencida, a exceção sai da lista ativa e o aviso volta a reprovar. Três dias antes do vencimento, a saída traz `auditExceptions.expiringSoon`, com a issue de reavaliação.
- **Só para aviso sem correção.** Com versão corrigida publicada, o caminho é subir a dependência, não criar ou renovar exceção. O código não confere a falta de correção nem a issue de reavaliação: isso é do review de segurança e do dono, ao aprovar a exceção. Um GHSA só conta com a URL do banco de avisos do GitHub (`https://github.com/advisories/`).
- **Quem decide.** Qualquer diff no `docs/security/audit-exceptions.json` dá `securityInvariant: edit` no `agent:risk` (`invariantSignal`): criar ou renovar uma exceção vai à lista de aprovação do dono no `/publicar-lote`, ou é merge do dono num PR.
- **Reavaliação.** A cada vencimento, a issue de reavaliação (para o GHSA-fc5q-39xc-vjpf, a #502) confere se saiu a correção: com correção, sobe a dependência e tira a entrada; sem, renova por mais 14 dias, com o OK do dono.

## Atualização 17/11/2026 — beta e promoção (#511)

Decidida pelo dono nos dois comentários dele de 17/11/2026 na #511 (D1 a D9) e pedida num comentário dele na #514 (18/11/2026). Esta Atualização, com o [ADR 018](./018-ambiente-beta-e-promocao.md), é o ADR que autoriza a mudança das invariantes 2 e 7 feita pela #514.

- **Invariante 2.** Além do que já dizia, o beta (`beta-gabi-archive.beduinigor.workers.dev`, `beta.gabi-archive-admin.pages.dev`) e todas as URLs de versão ficam atrás do Access também depois do lançamento. No lançamento, só o hostname de produção sai do Access; o app nunca é apagado. O teste citado não muda (`apps/web/tests/unit/no-r2-write.test.ts`); o Access continua configuração de dashboard que nenhum teste do repositório alcança.
- **Invariante 7.** O deploy automático do CI deixa de publicar na produção e só envia ao beta um `tree` validado, pela mesma regra de antes (run verde com E2E, do push ou do PR com o mesmo `tree`; #164, #174). A produção só muda por ação do dono: promoção de uma versão enviada pelo CI (ou provada pelo caminho 2.3 do `/publicar-lote`), o deploy direto de emergência ou o disparo manual. Rollback com id explícito. O *Teste:* continua `scripts/ci/plan.test.mjs`. O teste do `promote.mjs` (#516) entra na invariante quando existir; como ele fica em `scripts/ci/`, fora da exceção de troca de marcador (Atualização de 04/11/2026), acrescentá-lo dá `securityInvariant` `edit` e vai ao dono.
- **O que o teste confere.** `scripts/agent/command.test.mjs` passa a conferir o texto novo da invariante 7 (envio ao beta, produção só por ação do dono, rollback com id explícito) no lugar do texto da #247.
- **Transição.** O ADR vem antes do código, na ordem da #511. Até a virada (#518 e #519), o `deploy-web` e o `deploy-admin` ainda publicam na produção a cada push verde da `main`, pela regra de validação de sempre; a invariante 7 passa a valer por inteiro com a virada. Hoje isso só não acontece porque o Actions está recusado por cobrança (#499).

## Atualização 19/11/2026 — teste da promoção na invariante 7 (#516)

Prevista pela Atualização de 17/11/2026 e registrada na nota do agente na #516 (19/11/2026, vinda da #514). Dá `securityInvariant` `edit` e só vale com a aprovação do dono na publicação. No chat da sessão local de 19/11/2026, o dono decidiu só a fonte dos dados do `promote.mjs` (opção A, comentário dele na #516), não esta citação. A redação da invariante 7 não muda: ela ganha um segundo *Teste:*, `scripts/ci/promote.test.mjs`, ao lado do `scripts/ci/plan.test.mjs`.

- **A guarda nova.** O `scripts/ci/promote.mjs` (comando `promote:web`, só do dono) falha fechado: só promove um sha da `origin/main` que descende da última `prod/*`, com prova (run verde do `ci.yml` com `quality` e os E2E, o PR com o mesmo `tree`, ou o caminho 2.3 do `/publicar-lote`, com a issue de rerun e o status do lote da conta do dono, confirmado por ele com `--confirmo-envio` e recusado se o CI do push rodou e ficou vermelho); só a versão com a tag do sha que é a do alias `beta` (a mais nova com a anotação `workers/alias` = `beta`, decisão do dono na #516; sem a anotação, recusa); para quando uma configuração fora da versão do `apps/web/wrangler.jsonc` mudou desde a última `prod/*`, até o `--confirmo-triggers`; e imprime o rollback sempre com o id da versão de produção anterior. Sem `--executar`, nada roda, e nenhum processo filho recebe o `CLOUDFLARE_API_TOKEN` (só o login do wrangler).
- **O que o teste confere.** `scripts/ci/promote.test.mjs` cobre sha fora da `main` ou atrás da última `prod/*`, CI vermelho, E2E pulado, a prova do caminho 2.3 (só da conta do dono, e nunca com o rerun vermelho), versão ausente, duas versões com a mesma tag, versão que não é a do alias, diff só do admin, chave fora da versão sem confirmação e o aviso da janela de 100 versões, com git, GitHub e wrangler trocados por stubs. `scripts/agent/command.test.mjs` passa a exigir os dois testes na invariante 7.
- **Por que ADR.** O teste fica em `scripts/ci/`, fora da exceção de troca de marcador (Atualização de 04/11/2026): a mudança dá `securityInvariant` `edit` e vai à aprovação do dono.

## Atualização 22/11/2026 — `table-board.ts` na lista da invariante 5 (#593)

Decidida pelo dono no chat da sessão local de 20/11/2026 (opção A, registrada na #464 e na #593). Dá `securityInvariant` `edit` e só vale com a aprovação do dono na publicação. A redação da invariante 5 e o teste citado (`apps/web/tests/unit/raw-html-sinks.test.ts`) não mudam de lugar; muda a lista do teste.

- **O motivo.** A cada tecla no modal, os quadros em tabela do admin (Acervo, Colagens, Música, Branding e Trabalhos) refaziam o `innerHTML` da tabela inteira e recriavam todas as miniaturas. O `refreshRow` (`apps/admin/src/lib/table-board.ts`) troca só a linha do item aberto: parseia o markup da linha num `<template>` e acerta a linha que está na tela só no que difere (um `<img>` com o mesmo `src` continua o mesmo nó). Quando a edição tira a linha da busca ou do filtro, ou a traz de volta, o quadro refaz a lista inteira, como antes.
- **A exceção.** O `table-board.ts` entra na lista com `innerHTML: 1` e o motivo `ADMIN_ESCAPED`. O markup parseado é o da linha da tabela, montado pelo mesmo `*RowMarkup` de cada quadro que monta a tabela inteira (`archiveRowMarkup`, `colagensRowMarkup`, `musicRowMarkup`, `directoryRowMarkup`), em que o texto do banco já passa pelo `escapeHtml`. Não há caminho novo do banco para o HTML: o mesmo texto já entrava por `listEl.innerHTML`.
- **O que o teste confere.** A contagem exata continua reprovando qualquer outro `innerHTML` novo, também no `table-board.ts`. Como o `table-board.ts` não interpola texto, ele fica fora da conferência do import do `escapeHtml` (que vale para os outros arquivos do admin na lista); no lugar dela, um caso novo confere que o único `innerHTML` do arquivo é `template.innerHTML = rowMarkup;`, dentro do corpo do `export function refreshRow(list: HTMLElement, id: string, rowMarkup: string | null)`, e que o `rowMarkup` nunca é reatribuído nem declarado de novo no arquivo: o sink parseia o parâmetro do `refreshRow` sem mudança. Que cada quadro passe o markup do seu `*RowMarkup` fica com o review, como o resto do `ADMIN_ESCAPED`.
- **Recusada:** trocar outro `innerHTML = ''` por `replaceChildren()` só para manter a contagem (opção C).
