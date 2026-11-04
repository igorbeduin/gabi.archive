import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// #211: o `actions/checkout` grava o `GITHUB_TOKEN` no `.git/config` por padrão
// (`persist-credentials: true`), onde o `npm ci` e o código do PR o leem. Nenhum passo depois do
// checkout usa git autenticado (o plano do CI usa o `GH_TOKEN` da env), então todo checkout dos
// workflows desliga a credencial persistida.
const WORKFLOWS = join(dirname(fileURLToPath(import.meta.url)), '../../.github/workflows');
const files = readdirSync(WORKFLOWS).filter((name) => /\.ya?ml$/.test(name));

/** Cada passo `uses: actions/checkout@…` com o bloco `with:` que vem logo depois dele. */
const checkouts = (text) =>
  [...text.matchAll(/^( *)- uses: actions\/checkout@\S+\n((?:\1 {2}.*\n)*)/gm)].map((m) => m[2]);

describe('checkout sem credencial persistida (#211)', () => {
  it('há workflows com checkout', () => {
    const total = files.reduce(
      (sum, name) => sum + checkouts(readFileSync(join(WORKFLOWS, name), 'utf8')).length,
      0
    );
    assert.ok(total >= 3, `checkouts achados: ${total}`);
  });

  for (const name of files) {
    it(`${name}: todo actions/checkout tem persist-credentials: false`, () => {
      const text = readFileSync(join(WORKFLOWS, name), 'utf8');
      assert.equal(
        (text.match(/actions\/checkout@/g) ?? []).length,
        checkouts(text).length,
        'checkout em formato que o teste não reconhece'
      );
      for (const block of checkouts(text)) {
        assert.match(block, /^ +with:\n(?: +.*\n)*? +persist-credentials: false$/m, block);
      }
    });
  }
});
