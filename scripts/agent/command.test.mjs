import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { EXCLUDING_LABELS, LOCK_LABEL } from './select.mjs';

/**
 * A rotina `/work-next-issue` (#103) é texto: este teste impede que ela cite
 * script, doc ou label que não existe mais (renomeado, apagado).
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const command = readFileSync(join(ROOT, '.claude/commands/work-next-issue.md'), 'utf8');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const triage = readFileSync(join(ROOT, 'docs/agents/triage-labels.md'), 'utf8');

describe('/work-next-issue (#103)', () => {
  it('only runs npm scripts that exist', () => {
    const scripts = [...command.matchAll(/npm run -s ([\w:-]+)/g)].map((m) => m[1]);
    assert.ok(scripts.includes('agent:next-issue'));
    for (const name of scripts) {
      assert.ok(pkg.scripts[name], `npm script ${name}`);
    }
  });

  it('points to docs and files that exist', () => {
    const paths = [...command.matchAll(/`((?:docs|scripts)\/[^`\s]+|AGENTS\.md)`/g)].map(
      (m) => m[1]
    );
    assert.ok(paths.length >= 3);
    for (const path of paths) {
      assert.ok(existsSync(join(ROOT, path)), path);
    }
  });

  it('uses the labels the queue documents and the selection script knows', () => {
    for (const label of [LOCK_LABEL, ...EXCLUDING_LABELS, 'ready-for-agent', 'needs-triage']) {
      assert.ok(command.includes(`\`${label}\``), `comando cita ${label}`);
      assert.ok(triage.includes(label), `triage-labels documenta ${label}`);
    }
  });

  it('ends every run with the agent-run report marker and the 3-run limit', () => {
    assert.ok(command.includes('<!-- agent-run -->'));
    assert.match(command, /sem avanço: <N>\/3/);
    assert.match(command, /\*\*3\*\*/);
  });
});
