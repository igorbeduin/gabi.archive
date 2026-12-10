import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isolatedGitEnv } from '../../../scripts/test-support/repo-files.ts';
import { parseShowcaseCase, ShowcaseMediaItemSchema } from '../src/index';

/** #374 — `fullWidth` é obsoleto: aceito nos documentos antigos do R2, nunca acrescentado. */

const base = { title: 'Langart', slug: 'langart', category: 'branding' } as const;

describe('fullWidth aposentado (#374)', () => {
  it('um case antigo com fullWidth: false continua válido', () => {
    const parsed = parseShowcaseCase({
      ...base,
      media: [{ type: 'image', src: 'showcase/langart-01.jpg', fullWidth: false }],
    });
    expect(parsed.media).toHaveLength(1);
  });

  it('a leitura não acrescenta fullWidth a uma mídia que não o tem', () => {
    const item = ShowcaseMediaItemSchema.parse({ type: 'video', src: 'showcase/langart-02.mp4' });
    expect(item).not.toHaveProperty('fullWidth');
  });
});

/**
 * Teto do teste que roda o `git grep` no repositório: com a máquina carregada, os 5 s padrão do
 * Vitest ficam no limite (#746). Mesma convenção do `CLI_TIMEOUT` do pacote.
 */
const GIT_TIMEOUT = 30_000;

/**
 * Guarda da #478: código de produção não volta a ler nem a gravar `fullWidth`, e o fixture do banco
 * (`packages/catalog/db/`) não volta a trazê-lo. Só os schemas que aceitam o documento antigo citam
 * o campo; os testes (`*.test.*`) ficam de fora porque exercitam o documento antigo de propósito.
 */
describe('fullWidth fora do código de produção (#478)', () => {
  const ROOT = join(import.meta.dirname, '..', '..', '..');
  const SCANNED = [
    'apps/*/src',
    'apps/*/functions',
    'apps/*/scripts',
    'packages/*/src',
    'packages/*/scripts',
    'scripts',
    'packages/catalog/db',
  ];
  /** `caminho:linha sem recuo` das únicas citações permitidas: aceitar e ignorar. */
  const ALLOWED = [
    'packages/catalog/src/ingest/types.ts:fullWidth: z.boolean().optional(),',
    'packages/catalog/src/schemas.ts:fullWidth: z.boolean().optional(),',
  ];

  /**
   * As citações em `root`, também nos arquivos novos ainda não rastreados (`--untracked`, #754):
   * no modo local a CI roda antes do commit.
   */
  function citations(root = ROOT, env?: NodeJS.ProcessEnv): string[] {
    const args = ['grep', '--untracked', '--no-color', '-n', '-I', '-F', 'fullWidth', '--'];
    args.push(...SCANNED.map((dir) => `:(glob)${dir}/**`), ':(glob,exclude)**/*.test.*');
    try {
      return execFileSync('git', args, { cwd: root, env, encoding: 'utf8' })
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [path, , ...content] = line.split(':');
          return `${path}:${content.join(':').trim()}`;
        });
    } catch (error) {
      // `git grep` sai com 1 quando não acha nada; qualquer outra saída é erro de verdade.
      if ((error as { status?: number }).status === 1) {
        return [];
      }
      throw error;
    }
  }

  it('vê a citação num arquivo novo ainda não rastreado (#754)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'full-width-754-'));
    try {
      const env = isolatedGitEnv();
      execFileSync('git', ['init', '-q'], { cwd: dir, env, stdio: 'ignore' });
      mkdirSync(join(dir, 'packages/catalog/src'), { recursive: true });
      writeFileSync(join(dir, 'packages/catalog/src/novo.ts'), 'export const fullWidth = true;\n');
      expect(citations(dir, env)).toEqual([
        'packages/catalog/src/novo.ts:export const fullWidth = true;',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('só os schemas citam o campo, para aceitar e ignorar o documento antigo', {
    timeout: GIT_TIMEOUT,
  }, () => {
    const found = citations();
    expect(found.filter((hit) => !ALLOWED.includes(hit))).toEqual([]);
    // A varredura não é vazia por engano: as duas linhas permitidas aparecem nela.
    expect([...found].sort()).toEqual(ALLOWED);
  });
});
