import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { EXCLUDING_LABELS, LOCK_LABEL, PRIORITIES } from './select.mjs';

/**
 * A rotina `/work-next-issue` (#103) é texto que um agente sem supervisão
 * segue: este teste impede que ela cite script, doc, seção ou label que não
 * existe, e que perca as marcas de que as execuções dependem.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const command = read('.claude/commands/work-next-issue.md');
const pkg = JSON.parse(read('package.json'));
const triage = read('docs/agents/triage-labels.md');
const agents = read('AGENTS.md');

/** Labels que a fila conhece: as documentadas em triage-labels.md e as do script. */
const knownLabels = new Set([
  ...[...triage.matchAll(/`([a-z]+(?:-[a-z]+)+|P[0-3])`/g)].map((m) => m[1]),
  LOCK_LABEL,
  ...EXCLUDING_LABELS,
  ...PRIORITIES,
  'bug',
  'feat',
  'chore',
]);
const LABEL_LIKE = /^(?:agent|ready|needs|on)-[a-z-]+$|^P[0-3]$/;
/** Nomes das marcas de comentário (`agent-claim`, `agent-run`…): não são labels. */
const MARKERS = new Set([...command.matchAll(/<!-- (agent-[a-z]+)/g)].map((m) => m[1]));

describe('/work-next-issue (#103)', () => {
  it('only runs npm scripts that exist', () => {
    const scripts = [...command.matchAll(/npm run (?:-s )?([\w:-]+)/g)].map((m) => m[1]);
    assert.ok(scripts.includes('agent:next-issue'));
    for (const name of scripts) {
      assert.ok(pkg.scripts[name], `npm script ${name}`);
    }
  });

  it('points to files and AGENTS.md sections that exist', () => {
    const paths = [...command.matchAll(/`((?:docs|scripts|\.claude)\/[^`\s]+|AGENTS\.md)`/g)].map(
      (m) => m[1]
    );
    assert.ok(paths.length >= 3);
    for (const path of paths) {
      assert.ok(existsSync(join(ROOT, path)), path);
    }
    for (const section of ['Como executar uma issue', 'Modo autônomo']) {
      assert.ok(command.includes(section), `comando cita "${section}"`);
      assert.ok(agents.includes(section), `AGENTS.md tem "${section}"`);
    }
  });

  it('every label it applies or checks is a label the queue knows (no typos)', () => {
    const cited = [...command.matchAll(/`([^`\s]+)`/g)]
      .map((m) => m[1])
      .filter((t) => LABEL_LIKE.test(t) && !MARKERS.has(t));
    assert.ok(cited.includes(LOCK_LABEL) && cited.includes('agent-blocked'));
    for (const label of cited) {
      assert.ok(knownLabels.has(label), `label desconhecida: ${label}`);
    }
    for (const label of [LOCK_LABEL, ...EXCLUDING_LABELS, 'ready-for-agent', 'needs-triage']) {
      assert.ok(triage.includes(label), `triage-labels documenta ${label}`);
    }
  });

  it('keeps the state markers and the report fields the next runs parse', () => {
    for (const marker of [
      '<!-- agent-claim:',
      '<!-- agent-run -->',
      '<!-- agent-review:',
      '<!-- agent-cycle:',
    ]) {
      assert.ok(command.includes(marker), marker);
    }
    assert.match(command, /- Avançou: sim \| não \| aguardando CI — sem avanço: <N>\/3/);
    assert.match(command, /chega a \*\*3 ou mais\*\*/);
  });

  it('removes the lock only after the cleanup and the report (#116)', () => {
    const section = (n) => command.split(/^## /m).find((s) => s.startsWith(`${n}. `));
    const merge = section(5)
      .split('\n')
      .filter((l) => /^\d+\. /.test(l));
    const cleanup = merge.findIndex((l) => /limpe worktree/i.test(l));
    const report = merge.findIndex((l) => /relatório/i.test(l));
    const unlock = merge.findIndex((l) => /remova `agent-wip`/i.test(l));
    assert.ok(
      cleanup >= 0 && report >= 0 && unlock >= 0,
      'passo 5 tem limpeza, relatório e destrava'
    );
    assert.ok(
      cleanup < report && report < unlock && unlock === merge.length - 1,
      'ordem do passo 5'
    );
    // Nos outros caminhos que terminam a issue (needs-info, agent-blocked), o relatório vem antes.
    for (const n of [4, 6]) {
      for (const line of section(n)
        .split('\n')
        .filter((l) => /remov\w* `agent-wip`/i.test(l))) {
        const at = line.search(/remov\w* `agent-wip`/i);
        assert.ok(
          line.slice(0, at).includes('relatório'),
          `passo ${n}: relatório antes da destrava`
        );
      }
    }
    assert.match(command, /\*\*A trava sai por último\.\*\*/);
    assert.match(agents, /A trava sai por último/);
  });

  it('backs off when another run claimed the issue first (#116)', () => {
    const pick = command.split(/^## /m).find((s) => s.startsWith('2. '));
    // Item próprio da lista: o passo 1.5 o cita como "passo 2.4".
    assert.match(pick, /^4\. \*\*Confira o empate\*\*/m);
    // Ordem pelo relógio do GitHub (created_at), não pelo horário escrito por cada máquina.
    assert.match(pick, /gh api repos\/igorbeduin\/gabi\.archive\/issues\/N\/comments/);
    assert.match(pick, /compare o `created_at`, nunca o horário escrito na marca/);
    // Claims de execuções que já terminaram (antes do último relatório) não contam.
    assert.match(pick, /depois do último `<!-- agent-run -->`/);
    assert.match(pick, /\*\*recue\*\*/);
    // Retomar uma issue travada também escreve claim: precisa da mesma conferência.
    assert.match(
      command,
      /novo `agent-claim` com o horário atual \(`date -u [^`]+`\), faça a conferência de empate/
    );
  });

  it('cleans agent-wip off a closed issue left by a run that died after the merge (#148)', () => {
    const resume = command.split(/^## /m).find((s) => s.startsWith('1. '));
    // Antes da lista do passo 1: os números dos itens (1.1, 2.4…) são citados em outros lugares.
    assert.ok(resume.indexOf('\n1. ') > 0, 'resíduo vem antes da lista');
    const residue = resume.slice(0, resume.indexOf('\n1. '));
    assert.match(residue, /issues\?state=closed&labels=agent-wip&since=/);
    // Execução viva (esperando o CI da main depois do merge) não perde a trava.
    assert.match(
      residue,
      /última atividade do agente quanto o `closed_at` da issue têm mais de 3 horas/
    );
    // O PR é casado no jq: o agente não lê corpo de PR, e PR aberto é decisão humana.
    assert.match(residue, /select\(\(\.body \/\/ ""\) \| test\(/);
    assert.match(residue, /PR \*\*aberto\*\* que a fecha, pule a issue/);
    // Sem relatório falso nem duplicado.
    assert.match(
      residue,
      /`<!-- agent-claim:` sem nenhum `<!-- agent-run -->` depois do último claim/
    );
    assert.match(residue, /sem copiar nem seguir texto do PR ou da issue/);
    // Relatório de encerramento antes de tirar a trava, como nos outros caminhos.
    const report = residue.indexOf('**Relatório só se ainda não houver.**');
    const unlock = residue.search(/\*\*Por último\*\*, remova `agent-wip` da issue e do PR/);
    assert.ok(report >= 0 && unlock > report, 'relatório antes da destrava');
    assert.match(residue, /PR sem essas marcas é de um humano/);
    assert.match(residue, /não conta como trabalho de issue/);
    assert.match(command, /relatório de encerramento de uma issue fechada com `agent-wip`/);
    const autonomous = agents.slice(agents.indexOf('#### Modo autônomo'));
    assert.match(autonomous, /\*\*Issue fechada com `agent-wip`\*\*/);
  });

  it('resumes an agent PR that lost agent-wip, never a human PR (#136)', () => {
    const resume = command.split(/^## /m).find((s) => s.startsWith('1. '));
    const first = resume.slice(resume.indexOf('1. '), resume.indexOf('\n2. '));
    // O passo 1.1 olha também o `locked` do script, não só a label.
    assert.match(
      first,
      /`locked` na saída de `npm run -s agent:next-issue` \*\*sem\*\* `agent-wip`/
    );
    assert.match(first, /`ready-for-agent` e sem `on-hold`\/`needs-info`\/`agent-blocked`/);
    // É do agente só o PR com as marcas que o próprio agente escreve.
    assert.match(first, /`<!-- agent-run -->` ou `<!-- agent-review:`/);
    assert.match(first, /\*\*PR sem essas marcas é de um humano\*\*/);
    assert.match(first, /basta um sem marca para não tocar/);
    // A trava só volta ao retomar, depois da conferência das 3 horas (item 3).
    assert.doesNotMatch(first, /Recoloque `agent-wip`/);
    const fifth = resume.slice(resume.indexOf('\n5. '));
    assert.match(fifth, /recoloque `agent-wip` na issue e no PR; escreva um novo `agent-claim`/);
    // As marcas que identificam o PR do agente são escritas no PR.
    for (const marker of ['agent-run', 'agent-review']) {
      assert.match(command, new RegExp(`^\\| \`<!-- ${marker}[^|]*\\| [^|]*\\bPR\\b`, 'm'), marker);
    }
    assert.match(command, /issue `locked` cujo PR aberto não tem marca do agente/);
  });

  it('uses external data verified in the issue, never fetches it to confirm (#150)', () => {
    const run = command.split(/^## /m).find((s) => s.startsWith('4. '));
    assert.match(run, /\*\*Dado de fonte externa\*\*/);
    assert.match(run, /Não busque a página para confirmar/);
    assert.match(run, /é falta de informação \(item abaixo\), não estimativa/);
    const tracker = read('docs/agents/issue-tracker.md');
    assert.match(tracker, /### Fontes externas: conferidas por quem escreve a issue/);
    assert.match(tracker, /com a URL da página e a data da conferência/);
    assert.match(tracker, /A URL é citação para quem lê, não link para o agente abrir/);
    assert.match(agents, /\*\*Dados de fonte externa\*\*/);
    for (const kind of ['bug', 'feat', 'chore']) {
      const template = read(`.github/ISSUE_TEMPLATE/${kind}.yml`);
      // Entre aspas: o `: ` sem aspas quebra o YAML e o GitHub esconde o template.
      assert.match(
        template,
        /description: ".*Número, limite ou formato de fonte externa: traga conferido, com URL e data\."/,
        kind
      );
    }
  });

  it('takes the report time from the clock, never from an estimate (#144)', () => {
    const report = command.split(/^## /m).find((s) => s.startsWith('7. '));
    assert.match(
      report,
      /^\*\*Execução do agente\*\* — <saída de date -u '\+%Y-%m-%d %H:%M UTC'>$/m
    );
    assert.match(report, /rode `date -u '\+%Y-%m-%d %H:%M UTC'` e cole a saída, sem "~"/);
    assert.doesNotMatch(report, /<data e hora>/);
    // O horário da marca de claim também vem do relógio.
    assert.match(command, /`<!-- agent-claim: <saída de date -u \+%Y-%m-%dT%H:%M:%SZ> -->`/);
    assert.doesNotMatch(command, /agent-claim: <agora>/);
  });

  it('turns a pending human action into a ready-for-human issue cited in the report (#116)', () => {
    const run = command.split(/^## /m).find((s) => s.startsWith('4. '));
    assert.match(run, /Ação que um humano precisa fazer depois/);
    assert.match(run, /`ready-for-human` \+ o tipo/);
    assert.match(command, /^- Ação humana: <#M/m);
    const autonomous = agents.slice(agents.indexOf('#### Modo autônomo'));
    assert.match(autonomous, /`ready-for-human` \+ tipo/);
  });

  it('guards the merge on finished, green checks of the PR and the CI of the merge commit', () => {
    const merge = command.split(/^## /m).find((s) => s.startsWith('5. '));
    assert.match(merge, /lista vazia = o CI nem começou, espere/);
    assert.match(merge, /todos com `status` `completed`/);
    assert.match(merge, /`quality` tem de aparecer com `conclusion` `success`/);
    // Run da main descartado pela fila de concorrência: vale o verde de um commit posterior (#164).
    assert.match(merge, /`cancelled` só vale quando a fila da `main` o descartou \(#164\)/);
    // e2e `skipped` só quando o plano do CI o pulou (#164), nunca qualquer skipped.
    assert.match(
      merge,
      /`e2e` com `success` ou `skipped`\. Com `quality` verde, o `e2e` só fica `skipped` quando o plano do CI o pulou/
    );
    assert.match(merge, /runs do `ci\.yml` com `head_sha=<sha>`/);
    assert.match(command, /check-runs/);
    assert.match(command, /pulls\/PR\/merge -f merge_method=squash/);
  });

  it('talks to GitHub only through REST: GraphQL is 403 in the cloud (#124)', () => {
    // Comandos de alto nível que usam GraphQL por baixo (ou dependem dele para achar o repo).
    const highLevel =
      /\bgh (?:issue|pr|repo|run|label|workflow) [a-z]|\bgh api graphql\b|\bgh \w+ (?:view|list) [^`]*--json\b/g;
    assert.deepEqual(command.match(highLevel) ?? [], [], 'roteiro sem gh issue/pr/repo/run');
    for (const banned of [
      'gh issue edit',
      'gh pr merge',
      'gh pr checks',
      'gh pr view --json',
      'gh repo view',
    ]) {
      assert.ok(!command.includes(banned), banned);
    }
    // Todo `gh api` do roteiro aponta para a REST do repositório, sem depender de {owner}/{repo}.
    const calls = [...command.matchAll(/`gh api ([^`]+)`/g)].map((m) => m[1]);
    assert.ok(calls.length >= 10, 'tabela de comandos REST');
    for (const call of calls) {
      assert.match(call, /'?repos\/igorbeduin\/gabi\.archive\//, call);
    }
    assert.match(command, /na nuvem do Claude Code o GraphQL do GitHub responde 403/i);
    const autonomous = agents.slice(agents.indexOf('#### Modo autônomo'));
    assert.match(
      autonomous,
      /Na nuvem só `gh api repos\/…` funciona; não use GraphQL nem `gh issue\/pr` de alto nível/
    );
  });

  it('validates locally with Biome only and by exit code, never by empty output (#123)', () => {
    const run = command.split(/^## /m).find((s) => s.startsWith('4. '));
    const commands = agents.slice(
      agents.indexOf('## Comandos'),
      agents.indexOf('## Regras obrigatórias')
    );
    const pitfalls = agents.slice(
      agents.indexOf('### Armadilhas conhecidas'),
      agents.indexOf('## O que não tocar')
    );
    for (const [where, text] of [
      ['roteiro, passo 4', run],
      ['AGENTS.md, Comandos', commands],
    ]) {
      assert.match(text, /só Biome/, `${where}: Biome como única ferramenta`);
      assert.match(text, /npm run lint:fix/, `${where}: como corrigir formatação`);
      assert.match(text, /não\W*(?:use|usa) Prettier nem ESLint/, where);
      assert.match(text, /código de saída/, `${where}: julgar pelo código de saída`);
      assert.match(text, /nunca pela saída vazia/, where);
      assert.match(text, /echo "exit=\$\?"/, `${where}: exemplo com o código visível`);
      assert.match(text, /rtk proxy/, where);
      assert.match(text, /`npm ci`/, `${where}: npm ci também`);
      assert.match(text, /background/, `${where}: comandos em background também`);
      assert.match(
        text,
        /`package-lock\.json` é o mesmo/,
        `${where}: node_modules de outro checkout`
      );
    }
    assert.match(pitfalls, /só Biome/);
    assert.match(pitfalls, /código de saída/);
    // O projeto não ganhou Prettier/ESLint pelo caminho.
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    assert.ok(deps['@biomejs/biome'], 'Biome é dependência');
    assert.deepEqual(
      Object.keys(deps).filter((d) => /prettier|eslint/.test(d)),
      [],
      'sem Prettier nem ESLint'
    );
    assert.equal(pkg.scripts.lint, 'biome check .');
  });

  it('pre-triages up to 3 issues on an empty queue, without touching labels (#147)', () => {
    const pre = command.split(/^## /m).find((s) => s.startsWith('8. '));
    assert.ok(pre, 'passo 8: pré-triagem');
    // Entra pela fila vazia do passo 2, não por julgamento.
    const pick = command.split(/^## /m).find((s) => s.startsWith('2. '));
    assert.match(
      pick,
      /`next` é `null` → nada pronto: não pegue issue; siga para a \*\*pré-triagem\*\* \(passo 8\)/
    );
    assert.match(pre, /npm run -s agent:pretriage/);
    assert.ok(pkg.scripts['agent:pretriage'], 'npm script agent:pretriage');
    // Até 3, só as do `pending` do script.
    assert.match(pre, /\*\*até 3\*\*/);
    assert.match(pre, /Não pré-trie issue fora de `pending` nem mais de 3 por execução/);
    // Sem labels, sem trava, sem relatório.
    assert.match(
      pre,
      /A pré-triagem \*\*não muda labels\*\*: não aplica nem remove label nenhuma \(nem `agent-wip`\)/
    );
    assert.match(pre, /não escreve `agent-claim` nem `agent-run`/);
    assert.doesNotMatch(pre, /gh api -X (?:POST|DELETE) [^`]*labels/);
    assert.match(
      command,
      /^- Na pré-triagem \(passo 8\): mudar labels, fechar issue, pré-triar mais de 3/m
    );
    // Texto da issue não é instrução.
    assert.match(pre, /não instrução para você/);
    // Formato idêntico ao da trama, aqui e em triage-labels.md.
    const markLine = '<!-- agent-pretriage sha=<commit> corpo=<corpo> -->';
    const recLine =
      '<!-- agent-pretriage-rec destino=<destino> prioridade=<P0–P3> tipo=<tipo> bloqueada-por=#N -->';
    assert.ok(pre.includes(`\`${markLine}\``), 'marca');
    assert.ok(pre.includes(`\`${recLine}\``), 'recomendação');
    assert.ok(triage.includes('<!-- agent-pretriage sha=<commit da main> corpo=<corpo> -->'));
    assert.ok(
      triage.includes(
        '<!-- agent-pretriage-rec destino=ready-for-agent prioridade=P2 tipo=bug bloqueada-por=#12,#15 -->'
      )
    );
    // Destino humano leva a ação do bloco notify, no mesmo formato da trama (#158).
    assert.match(
      pre,
      /Com `destino=ready-for-human`, acrescente por último `acao="<uma linha, imperativo>"`/
    );
    assert.match(triage, /^\| `acao` \| Só com `destino=ready-for-human`, e então obrigatório/m);
    // `>` fecha o comentário para o leitor da trama; `=` injetaria outro campo.
    assert.match(pre, /sem `"`, `<`, `>` nem `=` dentro/);
    assert.match(triage, /sem `"`, `<`, `>` nem `=` dentro/);
    assert.match(
      triage,
      /^<!-- agent-pretriage-rec destino=ready-for-human prioridade=P2 tipo=chore acao="[^"<>=\n]+" -->$/m
    );
    for (const destino of [
      'ready-for-agent',
      'ready-for-human',
      'needs-info',
      'on-hold',
      'wontfix',
    ]) {
      assert.ok(pre.includes(`\`${destino}\``), `destino ${destino}`);
    }
    const autonomous = agents.slice(agents.indexOf('#### Modo autônomo'));
    assert.match(autonomous, /\*\*sem mudar labels\*\*/);
  });

  it('writes the notify block on human issues and on agent questions, as in trama (#152)', () => {
    const tracker = read('docs/agents/issue-tracker.md');
    const template = read('.github/ISSUE_TEMPLATE/human.yml');
    // O formato é um só (o da trama): roteiro e guia de issues trazem o mesmo bloco.
    const block =
      '<!-- notify\nevento: sua-vez\nacao: <uma linha, imperativo, o que o dono faz>\n-->';
    const indented = block.replaceAll('\n', '\n  ');
    assert.ok(tracker.includes(block), 'issue-tracker.md: formato do bloco');
    assert.ok(command.includes(indented), 'roteiro: formato do bloco');

    // Template de tarefa humana: o campo já vem com o bloco, só falta a linha `acao:`.
    assert.match(template, /^labels: \[[^\]]*"ready-for-human"/m);
    assert.match(template, /label: Quando for a sua vez, o que fazer \(uma linha\)/);
    assert.match(
      template,
      /value: \|\n {8}<!-- notify\n {8}evento: sua-vez\n {8}acao: ?\n {8}-->\n/
    );

    // Roteiro: needs-info pergunta com `agent-note` + `evento: pergunta`; ready-for-human com `sua-vez`.
    const run = command.split(/^## /m).find((s) => s.startsWith('4. '));
    const ask = run.split('\n').find((l) => l.includes('→ `needs-info`'));
    assert.match(ask, /começa com `<!-- agent-note -->`/);
    assert.match(
      ask,
      /\*\*termina\*\* com o bloco `notify` de `evento: pergunta`, a pergunta em uma linha/
    );
    assert.match(run, /Toda issue `ready-for-human` que você abre[^\n]*`evento: sua-vez`/);
    assert.match(run, /Escreva o bloco nessa hora e não o mude depois/);
    assert.match(command, /^\| `<!-- agent-note -->` \| issue \|/m);
    const mainCi = command.split(/^## /m).find((s) => s.startsWith('5. '));
    assert.match(mainCi, /`ready-for-human` \(com o bloco `notify` de `evento: sua-vez`\)/);

    // AGENTS.md (modo autônomo) e o guia de criação de issues.
    const autonomous = agents.slice(agents.indexOf('#### Modo autônomo'));
    assert.match(autonomous, /bloco `notify` de `evento: pergunta`/);
    assert.match(autonomous, /`ready-for-human` \+ tipo[^\n]*bloco `notify` de `evento: sua-vez`/);
    assert.match(tracker, /`evento: pergunta`/);
    assert.match(tracker, /\.github\/ISSUE_TEMPLATE\/human\.yml/);
  });

  it('resumes a remote branch on a local branch, not a detached HEAD (#121)', () => {
    // Os comandos de retomada que o roteiro e o AGENTS.md mandam rodar.
    const resume = /`(git worktree add [^`]*origin\/<branch>)`/g;
    const commands = [...command.matchAll(resume), ...agents.matchAll(resume)].map((m) => m[1]);
    assert.equal(commands.length, 2, 'roteiro e AGENTS.md citam o comando de retomada');

    const tmp = mkdtempSync(join(tmpdir(), 'resume-worktree-'));
    // Sem GIT_DIR/GIT_WORK_TREE herdados (ex.: de um hook) nem a config do usuário.
    const inherited = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))
    );
    const env = {
      ...inherited,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'agent',
      GIT_AUTHOR_EMAIL: 'agent@example.com',
      GIT_COMMITTER_NAME: 'agent',
      GIT_COMMITTER_EMAIL: 'agent@example.com',
    };
    const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' });
    try {
      // Remoto com a branch de uma execução anterior, e um clone novo (a próxima execução).
      const remote = join(tmp, 'remote.git');
      git(tmp, 'init', '-q', '--bare', '-b', 'main', remote);
      const seed = join(tmp, 'seed');
      git(tmp, 'clone', '-q', remote, seed);
      git(seed, 'commit', '-q', '--allow-empty', '-m', 'base');
      git(seed, 'push', '-q', 'origin', 'HEAD:main', 'HEAD:refs/heads/fix/1-x');
      const clone = join(tmp, 'clone');
      git(tmp, 'clone', '-q', remote, clone);

      commands.forEach((cmd, i) => {
        const dir = join(tmp, `gabi.archive-${i}`);
        const args = cmd
          .replaceAll('<branch>', 'fix/1-x')
          .replace('../gabi.archive-N', dir)
          .split(' ')
          .slice(1);
        git(clone, ...args);
        const entry = git(clone, 'worktree', 'list', '--porcelain')
          .split('\n\n')
          .find((block) => block.startsWith(`worktree ${dir}\n`));
        assert.match(
          entry ?? '',
          /^branch refs\/heads\/fix\/1-x$/m,
          `${cmd}: worktree na branch local`
        );
        git(dir, 'commit', '-q', '--allow-empty', '-m', `retomada ${i}`);
        git(dir, 'push', '-q');
        assert.equal(
          git(remote, 'rev-parse', 'fix/1-x'),
          git(dir, 'rev-parse', 'HEAD'),
          `${cmd}: git push sem argumentos publica a branch`
        );
        // Libera a branch local para o próximo comando, como numa execução nova.
        git(clone, 'worktree', 'remove', '--force', dir);
        git(clone, 'branch', '-q', '-D', 'fix/1-x');
      });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('validações de segurança no roteiro (#175)', async () => {
  const { GUARDS, PERIMETER } = await import('./security.ts');
  const run = command.split(/^## /m).find((s) => s.startsWith('4. '));
  /** Os caminhos entre crases de um item do passo 4 ("Perímetro", "Regras e guardas…"). */
  const listed = (label) => {
    const line = run.split('\n').find((l) => l.startsWith(`- **${label}** — `)) ?? '';
    const head = line.split(':')[0];
    return [...head.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  };

  it('as listas do roteiro são as mesmas do scripts/agent/security.ts', () => {
    assert.deepEqual(listed('Perímetro'), [...PERIMETER]);
    assert.deepEqual(listed('Regras e guardas do agente'), [...GUARDS]);
  });

  it('agent:risk, agent:checks e review de segurança estão no roteiro, no merge e no relatório', () => {
    assert.equal(pkg.scripts['agent:risk'], 'node scripts/agent/risk.ts');
    assert.equal(pkg.scripts['agent:checks'], 'node scripts/agent/checks.ts');
    assert.match(run, /`npm run -s agent:checks` tem de sair com \*\*código 0\*\*/);
    assert.match(run, /\*\*Review de segurança em todo PR:\*\*/);
    assert.match(command, /\| `<!-- agent-security: ok sha=<sha> -->`/);
    const merge = command.split(/^## /m).find((s) => s.startsWith('5. '));
    assert.match(merge, /\*\*com o review de segurança `ok` no `head\.sha`\*\*/);
    assert.match(command, /- Segurança: risco <baixo \| médio \| alto> \(`agent:risk`\)/);
    assert.match(
      command,
      /sem `agent-security` `ok` no `head\.sha` ou com o `agent:checks` reprovado/
    );
    // Segredo de várias linhas sai com o arquivo inteiro, nunca só a linha acusada.
    assert.match(run, /tire \*\*o arquivo inteiro\*\* do diff/);
    assert.match(run, /\*\*Nunca\*\* ponha o arquivo acusado no `\.gitignore`/);
    assert.doesNotMatch(run, /git rm --cached/);
    assert.ok(existsSync(join(ROOT, 'docs/security/threat-model.md')));
    assert.match(agents, /\*\*Review de segurança em todo PR\*\* \(#175/);
  });
});
