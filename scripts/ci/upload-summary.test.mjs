import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BETA_URL, lastUpload, summaryMarkdown, uploadFacts } from './upload-summary.mjs';

// Resumo do job "Deploy web (beta)" (#518): só o id da versão e a URL do beta saem da saída do
// wrangler, conferidos por formato.
const SHA = `abc1234${'0'.repeat(33)}`;
const ID = '0d6ee8ef-1234-4abc-8def-0123456789ab';
const upload = (fields) =>
  JSON.stringify({ type: 'version-upload', version: 1, worker_name: 'gabi-archive', ...fields });
const output = (...lines) =>
  [JSON.stringify({ type: 'wrangler-session', version: 1 }), ...lines].join('\n');

describe('resumo do upload do beta', () => {
  it('lê o id e a URL do alias do último evento version-upload', () => {
    const text = output(
      upload({ version_id: '11111111-1111-4111-8111-111111111111', preview_alias_url: BETA_URL }),
      'linha que não é JSON',
      upload({ version_id: ID, preview_alias_url: BETA_URL })
    );
    assert.equal(lastUpload(text).version_id, ID);
    const facts = uploadFacts(text);
    assert.deepEqual(facts, { versionId: ID, aliasUrl: BETA_URL, problems: [] });
    const markdown = summaryMarkdown(facts, SHA);
    assert.match(markdown, new RegExp(`- Versão: \`${ID}\``));
    assert.match(markdown, /- Beta: https:\/\/beta-gabi-archive\.beduinigor\.workers\.dev\n/);
    assert.match(markdown, new RegExp(`- Commit: \`${SHA}\``));
    assert.match(markdown, /- Produção: sem mudança/);
    assert.doesNotMatch(markdown, /Atenção/);
  });

  it('sem o evento, com id ou URL fora do formato: diz o que faltou, sem copiar a saída', () => {
    assert.deepEqual(uploadFacts('').problems, [
      'a saída do wrangler não tem o evento `version-upload`',
    ]);
    const odd = uploadFacts(
      output(
        upload({
          version_id: 'x](https://example.invalid)',
          preview_alias_url: 'https://beta.example.invalid',
        })
      )
    );
    assert.equal(odd.versionId, null);
    assert.equal(odd.aliasUrl, null);
    assert.equal(odd.problems.length, 2);
    const markdown = summaryMarkdown(odd, 'não é sha');
    assert.match(markdown, /- Versão: não lida/);
    assert.match(markdown, /- Beta: não lido/);
    assert.match(markdown, /- Commit: \(sha inválido\)/);
    assert.doesNotMatch(markdown, /example\.invalid/);
    assert.match(markdown, /o alias beta não andou\?/);
  });
});
