# Modelo de ameaças — gabi.archive

Curto de propósito: o review de segurança por agente (roteiro, passo 4, #175) lê este documento em todo PR. Mudou uma superfície, um ativo ou uma checagem, muda aqui no mesmo PR. Irmão do modelo da trama (`igorbeduin/trama`, `docs/security/threat-model.md`, #139).

As invariantes de segurança numeradas estão no `AGENTS.md`, seção "Segurança" (ADR 016, #182): só mudam com um ADR mergeado por humano. Esta tabela diz o que cobre cada superfície; as invariantes dizem o que não se negocia.

## Ativos

| Ativo | Onde vive | Por que importa |
| :--- | :--- | :--- |
| Banco de mídia e as mídias no R2 | Bucket R2 (ADR 010), lido pelo site a cada requisição e gravado pelo admin | Fonte de verdade do conteúdo: exclusão ou sobrescrita perde trabalho da Gabi (ADR 010: o admin é dono das exclusões) |
| Admin (painel) | Cloudflare Pages + Functions (`apps/admin`), atrás do Access com JWT validado | Grava no R2; quem passa por ele muda o site |
| Site público | Worker `gabi-archive` (`apps/web`), atrás do Access até o lançamento (ADR 011) | Público no lançamento: XSS ou link malicioso atinge visitantes |
| Cota do Workers Analytics Engine | Conta Cloudflare, dividida com a trama (100.000 pontos por dia no plano gratuito, ADR 015) | Esgotada, as métricas dos dois projetos param; no plano pago, vira custo |
| `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` | Secrets do GitHub Actions e da máquina do dono | Deploy, e escrita no bucket pelos CLIs (`packages/catalog/scripts/lib/r2.ts`) |
| As regras do próprio agente | `.claude/`, `AGENTS.md`, `CONTEXT.md`, `docs/agents/`, `scripts/agent/`, `scripts/ci/`, `.github/`, `.githooks/`, os `package.json` e o lockfile | Quem muda a regra muda o que o agente faz sem supervisão |
| O `gh` autenticado da sessão do agente | Máquina ou nuvem onde a execução roda | Escreve em qualquer repositório do dono |

## Atores

- **Dona e dono** (Gabi e Igor), únicos usuários do admin (Access).
- **Internet**: qualquer visitante do site (público no lançamento) e quem achar o hostname do admin.
- **Texto hostil**: issue, comentário, PR, ou conteúdo do banco (título, descrição) que tente instruir o agente ou injetar HTML no site.
- **Dependência comprometida**: pacote do npm com script de instalação ou versão maliciosa.
- **Execução do agente manipulada** por qualquer um dos anteriores.

## Superfícies e o que cobre cada uma

| Superfície | Ameaça | Checagem que cobre |
| :--- | :--- | :--- |
| Requisição ao admin (Functions) | Acesso sem o Access; JWT forjado; o interruptor desligado | `apps/admin/functions/_middleware.ts` → `lib/access-gate.ts` (nega sem JWT válido quando `REQUIRE_CF_ACCESS` está ligado, no `wrangler.toml`) → `lib/access-jwt.ts` (ADR 009); `apps/admin/tests/unit/access-jwt.test.ts`. Mudar o `REQUIRE_CF_ACCESS` ou o `CF_ACCESS_*` sobe o risco no `agent:risk` |
| Site antes do lançamento | Acesso sem o Access | `docs/deploy/cloudflare-access-web.md` (configuração no dashboard; sem teste automático) |
| Escrita e exclusão no R2 | Apagar ou sobrescrever mídia fora do admin; `prune` com referências erradas; chave insegura | ADR 010 (o admin é dono das exclusões); as travas de chave (`isSafeMediaKey`/`isSafeR2ObjectKey`, `packages/catalog/src/db-paths.ts`) e as referências do prune (`apps/admin/functions/lib/media-refs.ts`, que lê o banco por `packages/catalog/src/`) são perímetro, como os CLIs (`packages/catalog/scripts/`); testes em `packages/catalog/tests/` (ex.: `safe-r2-key.test.ts`); `agent:risk` sobe o risco (`.delete(`, `.put(`, `putObject`, `prune…`) |
| Conteúdo do banco no site | XSS por título ou descrição | O Astro escapa por padrão; `set:html`, `innerHTML` e afins sobem o risco no `agent:risk`. O único `set:html` é o JSON-LD do `SeoHead.astro`, que passa por `jsonLdSafe` (`apps/web/src/lib/json-ld.ts`, #183) |
| Mídia do banco no site | Key que vira URL para fora do bucket, ou separador que abre outro candidato no `srcset` | Todo campo de mídia do schema usa a regra (`MediaKeySchema`/`isSrcsetSafeMediaKey`, e `SiteImageSchema` no `ogImage`; #192, #197, #203, #206), travado por `packages/catalog/tests/media-fields.test.ts`, que percorre os schemas e falha com campo novo **com nome de mídia** sem a regra; o slug do projeto e o caminho dos documentos do índice também têm regra (#201, #205); quem mantém a URL de mídia no site ou no CDN é a entrada validada (o schema e o `resolveMediaUrl`), não o `resolveOgImage` |
| Upload de mídia pelo admin (`POST /api/media/upload`) | Objeto gravado no bucket público com um tipo perigoso (um `.png` como `text/html`); arquivo enorme | Tabela por extensão da key (`apps/admin/functions/lib/media-types.ts`, um `Map`, #207): recusa key sem extensão, extensão fora da tabela, tipo conhecido que não bate e arquivo acima do teto, e grava sempre o tipo da tabela; pré-filtro 413 por `content-length`; o admin confere com a mesma tabela antes de subir; `apps/admin/tests/unit/media-types.test.ts` e `r2-functions.test.ts`. Sem `nosniff` no `r2.dev` (entra com o domínio próprio, #97) |
| Reindex do admin (`POST /api/db/reindex`) e do mirror (`db:reindex`) | Índice gravado sem um projeto, que some do site calado; índice que os leitores recusam | Colagens e playlist ausentes viram vazias; Acervo, Branding e Trabalhos são obrigatórios. Qualquer catálogo inválido falha com a key (#204, #212); um projeto listado sem case válido (ausente ou inválido) falha com o slug; no admin, um case solto inválido é pulado, e no mirror qualquer case inválido falha (#212); o índice é validado antes de gravar (#205); o `db.json` anterior fica no ar (`apps/admin/tests/unit/r2-functions.test.ts`, `packages/catalog/tests/mirror-reindex.test.ts`) |
| Secrets | Token no código, em log ou no diff | `agent:checks` (segredos nas linhas acrescentadas, sem imprimir o valor); `agent:risk` (nomes de token, log com credencial) |
| Código que roda | `eval`, `new Function`, URL para host fora da allowlist | Só o review de segurança barra: o `agent:risk` sobe o risco (`ALLOWED_HOSTS` em `scripts/agent/security.ts`, a allowlist de hosts **no código**; os destinos de rede do agente são outra lista, a do roteiro), é um piso que orienta o review, não uma barreira (sem testes de padrões proibidos; o de `set:html` vem na #235) |
| Dependências | Pacote novo com script de instalação; vulnerabilidade conhecida | `agent:checks` (lockfile: script de instalação fora do `allowScripts`, que é só do dono, reprova; `npm audit --audit-level=high`: falha em produção e na cadeia de build, `astro`, `vite`, `wrangler`, `sass`, `sharp`, `ffmpeg-static`); roteiro: dependência nova e script de instalação são `needs-info` |
| Build dos E2E chegando à produção | O `dist` dos E2E (banco em `localhost:4399`, #191) publicado no Worker de produção | Três camadas (#193): o Worker do topo do `apps/web/wrangler.jsonc` é `gabi-archive-local`, sem URL pública; o `npm run deploy` confere o `dist` (`apps/web/scripts/assert-production-dist.mjs`); o build de produção recusa base em loopback ou fora de `https`; `apps/web/tests/unit/deploy-target.test.ts` e `production-base.test.ts` |
| CI e deploy | Deploy sem validação | `scripts/ci/plan.mjs` (#164): no push da `main`, só pula a validação quando o `tree` é igual ao de um PR com o `ci.yml` verde; num PR, pula o E2E só quando a mudança é só documentação ou roteiro. O E2E está no `quality` (#174), e o plano confere os passos `E2E site` e `E2E admin` do run do PR pelo nome (passo ausente nunca conta como pulado); `scripts/ci/plan.test.mjs` |
| Métricas no Workers Analytics Engine (ADR 015, quando o binding entrar) | Dado sensível no ponto; volume vindo de fora gastando a cota da conta, que é dividida com a trama | Esquema sem e-mail, IP, cookie, caminho exato ou chave (`apps/*/tests/unit/metrics.test.ts`); métricas do admin só depois do Access; amostragem (`GABI_METRICS_SAMPLE`, no máximo 10% para `outra` e para qualquer resposta 404); a falha do WAE é engolida |
| RUM do site (`POST /api/rum`, #161, ADR 015) | Rota pública: beacon forjado gastando a cota do WAE; dado pessoal do visitante no ponto (URL, e-mail em mensagem de erro, IP); corpo enorme | Desligada sem `RUM_ENABLED=true` (404); `Origin` igual ao do site; corpo de até 8 KB; limite por IP (`RUM_LIMITER`, 20 por 60 s) com o IP só como chave, e sem o binding a rota recusa (503, falha fechada; só o E2E aceita, com `RUM_ALLOW_NO_LIMIT`); esquema fechado, que descarta chave a mais e valor fora do domínio; um evento por chave e até 5 erros por beacon; mensagem de erro normalizada de novo no Worker (sem URL, e-mail, caminho, número nem marcação), mas os blobs continuam texto não confiável para quem os ler; só o tipo de página; peso posto pelo Worker (`apps/web/tests/unit/rum.test.ts`, `apps/web/tests/e2e/rum.spec.ts`). Sem CSP no site, nada a ajustar: o RUM não carrega script de terceiro |
| Publicação de um lote local (`.claude/commands/publicar-lote.md`, #166) | Push direto na `main` com o escape do hook (`GABI_ALLOW_MAIN_PUSH=1`), sem PR, disparado por texto de issue, outra sessão ou a nuvem | A ordem só vale do dono no chat da sessão (nunca comentário, subagente, ferramenta nem a tarefa agendada); na ponta, `agent:checks`, CI local, `agent:quality` e os reviews de código, de qualidade e de segurança rodados na própria sessão; OK do dono no `git log`; push literal com um refspec, sem `export`, `--no-verify` nem `--force` (`scripts/agent/command.test.mjs`) |
| Lote local na máquina do dono (`.claude/commands/work-next-issue-local.md`, #166) | Script de instalação de um pacote rodando com o `CLOUDFLARE_API_TOKEN` e o `gh` do dono; marca forjada (`agent-local-ci`, status do lote) tirando uma issue da fila | `agent:checks` (lockfile e `allowScripts`) **antes** do `npm ci`; mudança de lockfile passa pelo review de segurança; marcas só contam com `author_association` `OWNER` e sha numa branch `lote/…` |
| Issue de modo do agente (label `agent-mode`, #166) | Issue forjada mudando quem trabalha a fila | Só vale a primeira linha exata, de autor `OWNER`; senão vale `remote`, e o lote local não começa; o agente nunca cria nem edita a issue de modo. Desde a #188, só as issues de modo do dono contam: uma mais antiga de outro autor é descartada (e listada no log), não esconde a do dono. A trama recebe a mesma regra na trama#181. **Risco aceito**, por enquanto: quem tem triagem ainda pode fazer valer `remote` pondo a label numa issue mais antiga do dono com a primeira linha inválida, enchendo a página (`per_page=100`, sem paginação) ou tirando a label ou fechando a issue de modo. A nuvem volta a trabalhar, mas o lote local não começa. Hoje só o dono tem triagem |
| Rede e segredos da execução do agente (#170) | Exfiltrar dados ou baixar e rodar algo por um destino novo; usar o `wrangler` ou a API da Cloudflare; ler token do ambiente ou do disco; workflow editado expondo os secrets no CI de PR | Seção "Autoridade, segredos e rede" do roteiro, com a lista fechada de destinos travada por `scripts/agent/command.test.mjs`; workflow e dependência nova vão ao dono antes do push. É regra de texto: na máquina do dono nada barra tecnicamente; na nuvem, o proxy do ambiente barra |
| Checagens de qualidade (`agent:quality`, #176) | PR afrouxando o próprio limite: subindo a linha de base, tirando uma pasta da varredura, um build da lista ou mudando o Biome | `baselineRaised` (número que sobe, arquivo ou build novo, build que some, complexidade que desce sem o arquivo mudar); supressão do Biome conta como função acima do teto; mudar o que a checagem mede é decisão do dono, conferida pelo review de segurança; `scripts/agent/quality.test.ts` roda a varredura real contra a linha de base |
| Issue de resíduo do agente (`<!-- agent-residue: #N -->`, #168) | Marca forjada impedindo que um resíduo seja reportado ao dono; corpo copiado de issue ou PR | Só conta a issue de resíduo do dono (`OWNER`) com `ready-for-human`; o corpo leva só números e labels; título fixo |
| Marcas do agente no roteiro remoto (`agent-claim`, `agent-run`, `agent-review`, `agent-quality`, `agent-security`, #219, #223) | Marca forjada por outro autor: claim que faz a execução recuar, relatório que zera a atividade ou o contador, review `ok` que libera um merge, PR de um humano tomado como do agente | Só conta marca em comentário do `OWNER` (seção "Marcas nos comentários" do roteiro), repetido em cada ponto de decisão (resíduo, "Entregue", empate, atividade, contador, merge, "Nunca"); toda listagem de comentários traz o `author_association` (`scripts/agent/command.test.mjs`). **Limite**: dentro da conta do dono não se distingue o agente do dono, e comentário editado continua `OWNER` (trama#190) |
| Regras do agente | Texto de issue mudando a regra; PR afrouxando a guarda | Roteiro (guardas, dois reviews); `scripts/agent/command.test.mjs` |

## Checklist rápido do review de segurança

O review **rápido** (risco baixo) confere estes itens. O **padrão** confere estes e as superfícies acima que o diff toca. O **completo** é o review inteiro do perímetro e das guardas.

1. O diff não acrescenta credencial, nem mesmo de teste montada como literal, e o `agent:checks` passou.
2. Nenhum dado do banco ou de fora vira HTML (`set:html`, `innerHTML` e afins).
3. Nenhuma rota nova do admin fora do `_middleware.ts` (Access), e nenhum hostname novo.
4. Nenhuma exclusão ou sobrescrita nova no R2 fora do caminho do admin (ADR 010).
5. Nenhuma chamada de rede nova para host fora da allowlist.
6. Nenhuma dependência nova, e nenhum script de instalação novo sem decisão do dono.
7. Nenhum log, erro ou resposta passa a incluir token ou corpo de resposta externa.
8. Nada afrouxa uma regra ou guarda do agente.
9. Falha fechada mantida: erro de leitura, dado parcial ou valor inválido não libera ação.
10. Teste que prova o comportamento de segurança tocado, quando houver.

## Fora do alcance (por ora)

- Teste dedicado para as invariantes 1, 2, 3 e 5 do `AGENTS.md` (seção "Segurança"): #232 (todas as Functions do admin pelo middleware do Access), #233 (site sem escrita no R2), #234 (CLIs só contra o bucket remoto com flag explícita) e #235 (`set:html` só numa lista). Até lá, cobrem o `agent:risk` e o review de segurança; a 2 depende também do Access do site no dashboard, fora do alcance dos testes.
- O CI não roda o `agent:checks`.
- O `npm audit` só pega vulnerabilidade conhecida, não pacote malicioso novo: isso fica com a regra de dependência nova e com o lockfile.
- A varredura de segredos lê só texto e só o diff líquido (um segredo commitado e removido na mesma branch fica no histórico); o `agent:risk` é um piso por padrões de texto, não uma prova. O review de segurança é obrigatório em todo PR.
