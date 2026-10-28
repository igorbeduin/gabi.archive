import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * `npm run dev:all` (#119): sobe portfólio e painel juntos, e um Ctrl+C
 * encerra os dois sem deixar processo escutando nas portas. Sobe dois
 * `astro dev` de verdade, por isso fica fora do `npm test` (e do CI):
 * rode com `npm run test:dev-all`.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORTS = { web: 4321, admin: 4322 };
const START_TIMEOUT = 90_000;
const STOP_TIMEOUT = 15_000;

/** Dentro de um agente o `astro dev` vira daemon em background (AGENTS.md). */
const env = { ...process.env };
for (const name of [
  'AI_AGENT',
  'CLAUDECODE',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_AGENT_SDK_VERSION',
]) {
  delete env[name];
}

const listening = (port) =>
  new Promise((resolve) => {
    const socket = createConnection({ port, host: 'localhost' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });

const waitFor = async (check, timeout, what) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.fail(`tempo esgotado: ${what}`);
};

describe('npm run dev:all (#119)', () => {
  it('starts web and admin, and Ctrl+C stops both', {
    // Subida das duas portas num prazo só; descida: o npm sair + cada porta liberar.
    timeout: START_TIMEOUT + 3 * STOP_TIMEOUT + 5_000,
  }, async () => {
    for (const [name, port] of Object.entries(PORTS)) {
      assert.equal(
        await listening(port),
        false,
        `porta ${port} (${name}) já está em uso: libere antes`
      );
    }
    // Grupo de processos próprio: o Ctrl+C do terminal manda SIGINT ao grupo inteiro.
    const child = spawn('npm', ['run', 'dev:all'], {
      cwd: ROOT,
      env,
      detached: true,
      stdio: 'pipe',
    });
    // Ctrl+C no próprio teste: o grupo destacado não recebe o SIGINT do terminal.
    const kill = () => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // O grupo já terminou.
      }
    };
    const interrupted = () => {
      kill();
      process.exit(130);
    };
    process.once('exit', kill);
    process.once('SIGINT', interrupted);
    process.once('SIGTERM', interrupted);
    let output = '';
    child.stdout.on('data', (d) => {
      output += d;
    });
    child.stderr.on('data', (d) => {
      output += d;
    });
    let ended = null;
    const exited = new Promise((resolve) =>
      child.once('exit', (code, signal) => {
        ended = { code, signal };
        resolve(ended);
      })
    );
    try {
      const startBy = Date.now() + START_TIMEOUT;
      for (const [name, port] of Object.entries(PORTS)) {
        await waitFor(
          () => {
            // Sem o script (ou com erro), o npm sai logo: falha já, sem esperar o tempo todo.
            assert.equal(ended, null, `dev:all saiu antes de subir ${name}:\n${output}`);
            return listening(port);
          },
          startBy - Date.now(),
          `${name} em localhost:${port}\n${output}`
        );
      }
      // Saída prefixada pelo concurrently.
      assert.match(output, /\[web\]/);
      assert.match(output, /\[admin\]/);

      process.kill(-child.pid, 'SIGINT');
      await Promise.race([
        exited,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('dev:all não terminou após o SIGINT')), STOP_TIMEOUT)
        ),
      ]);
      for (const [name, port] of Object.entries(PORTS)) {
        await waitFor(
          async () => !(await listening(port)),
          STOP_TIMEOUT,
          `${name} liberar a porta ${port}`
        );
      }
    } finally {
      kill();
      process.off('exit', kill);
      process.off('SIGINT', interrupted);
      process.off('SIGTERM', interrupted);
    }
  });
});
