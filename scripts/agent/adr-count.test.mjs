import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * As docs de entrada citam o intervalo dos ADRs ("ADRs 001 a 015") e ficaram
 * para trás a cada ADR novo (#216). Este teste trava o intervalo citado no
 * número de ADRs que existe de fato em `docs/architecture/`.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** Arquivos que citam o intervalo dos ADRs. Cada um precisa citá-lo ao menos uma vez. */
const CITING_FILES = ['AGENTS.md', 'README.md', 'PROJECT_HUB.md', 'docs/agents/domain.md'];

/** "ADRs 001–015", "ADRs 001 a 015" ou "ADRs 001-015". */
const RANGE = /ADRs (\d{3}) *(?:–|-| a ) *(\d{3})/g;

const adrNumbers = readdirSync(join(ROOT, 'docs/architecture'))
  .map((name) => /^(\d{3})-.+\.md$/.exec(name)?.[1])
  .filter(Boolean)
  .map(Number)
  .sort((a, b) => a - b);

const pad = (n) => String(n).padStart(3, '0');

describe('contagem de ADRs nas docs (#216)', () => {
  it('os ADRs são numerados de 001 em diante, sem buraco nem repetição', () => {
    assert.ok(adrNumbers.length > 0, 'nenhum ADR em docs/architecture/');
    assert.deepEqual(
      adrNumbers,
      adrNumbers.map((_, i) => i + 1)
    );
  });

  const last = pad(adrNumbers.at(-1));

  for (const file of CITING_FILES) {
    it(`${file} cita o intervalo 001 a ${last}`, () => {
      const ranges = [...readFileSync(join(ROOT, file), 'utf8').matchAll(RANGE)].map(
        (m) => `${m[1]}-${m[2]}`
      );
      assert.ok(ranges.length > 0, `${file} não cita o intervalo dos ADRs`);
      for (const range of ranges) {
        assert.equal(range, `001-${last}`, `${file} cita ADRs ${range}`);
      }
    });
  }
});
