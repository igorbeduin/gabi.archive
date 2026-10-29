// Checagens de qualidade, desempenho e arquitetura de toda execução (#176, irmã da trama#140),
// locais: regras de dependência entre pacotes, orçamento dos builds (`BUNDLE_DIRS`, depois do
// `npm run build:web` e do `npm run build:admin`) e a catraca de complexidade (Biome). Irmãs das de
// segurança (`npm run -s agent:checks`, #175).
//
//   npm run build:web && npm run build:admin && npm run -s agent:quality   # base: desde que a branch saiu da main
//
// `--base HEAD` só compara com o último commit: não serve para a publicação de um lote (a linha de
// base tem de ser comparada com a da `main`).
//
// Imprime JSON com o resultado de cada checagem e sai com 1 se alguma falhou. Sem um dos builds, sem
// relatório do Biome ou com ele cortado, falha fechada. A linha de base só desce: subir é do dono.
// Também roda o `build-storybook` do web (#185), num diretório temporário: o CI do GitHub não roda.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readAtBase, readChanges, resolveBase } from './diff-source.ts';
import {
  addCounts,
  type Baseline,
  BUNDLE_DIRS,
  baselineRaised,
  bundleSizes,
  checkArchitecture,
  checkBundle,
  checkComplexity,
  qualityVerdict,
  staleBaseline,
  suppressedComplexity,
} from './quality.ts';
import { biomeComplexity, repoSources } from './quality-scan.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const BASELINE = 'scripts/agent/quality-baseline.json';

/** `git` saiu com 0 (só para perguntas de sim ou não, como `cat-file -e`). */
function gitOk(args: string[]): boolean {
  try {
    execFileSync('git', args, { cwd: ROOT, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * O `build-storybook` do web saiu com 0. Na falha, o JSON (que pode ir para uma issue) leva só o
 * código; a saída vai para o stderr local, porque pode trazer caminho ou valor do ambiente.
 */
function storybookBuild(): string[] {
  const out = mkdtempSync(join(tmpdir(), 'gabi-storybook-'));
  try {
    execFileSync('npm', ['run', 'build-storybook', '-w', '@gabi/web', '--', '--output-dir', out], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
      timeout: 15 * 60 * 1000,
    });
    return [];
  } catch (error) {
    const failure = error as {
      status?: number | null;
      stdout?: Buffer;
      stderr?: Buffer;
      message?: string;
    };
    process.stderr.write(
      `${failure.stdout ?? ''}${failure.stderr ?? ''}${failure.message ?? ''}\n`
    );
    return [`build-storybook falhou (código ${failure.status ?? 'nenhum'}): saída no stderr local`];
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

try {
  const base = resolveBase(process.argv);
  const baseline = JSON.parse(readFileSync(join(ROOT, BASELINE), 'utf8')) as Baseline;
  // Sem o arquivo na base (antes da #176), não há o que comparar; qualquer outro erro do git falha.
  const atBase = gitOk(['cat-file', '-e', `${base}:${BASELINE}`]);
  const before = atBase ? readAtBase(base, BASELINE, ROOT) : null;
  if (atBase && before === null) {
    throw new Error(`não li ${BASELINE} em ${base}: falha fechada`);
  }
  const sources = repoSources(ROOT);
  const counts = addCounts(biomeComplexity(ROOT), suppressedComplexity(sources));
  // Os arquivos que o diff mudou: complexidade que desceu num arquivo intocado veio da medição.
  const changed = new Set(readChanges(base, ROOT).files.map((file) => file.path));
  const sizes = Object.fromEntries(
    BUNDLE_DIRS.map(({ dir, css }) => [dir, bundleSizes(join(ROOT, dir), { css })])
  );
  const result = {
    architecture: checkArchitecture(sources),
    bundle: checkBundle(sizes, baseline),
    complexity: checkComplexity(counts, baseline),
    staleBaseline: staleBaseline(counts, baseline),
    baselineRaised: baselineRaised(
      before ? (JSON.parse(before) as Baseline) : null,
      baseline,
      changed
    ),
    storybook: storybookBuild(),
  };
  const ok = qualityVerdict(result);
  process.stdout.write(`${JSON.stringify({ ok, base, ...result }, null, 2)}\n`);
  process.exit(ok ? 0 : 1);
} catch (error) {
  process.stderr.write(
    `agent:quality: ${error instanceof Error ? error.message : String(error)}\n`
  );
  process.exit(1);
}
