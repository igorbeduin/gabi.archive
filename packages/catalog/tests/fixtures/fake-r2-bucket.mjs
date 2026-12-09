/**
 * Pré-carregado (`--import`) pelo `media-copies-cli.test.ts` (#698): um R2 falso com estado. Todo
 * `PUT` na API da Cloudflare grava o corpo em `FAKE_R2_DIR/<chave>` e fica registrado em
 * `FAKE_R2_LOG`, sem sair da máquina; o teste serve a mesma pasta como a URL pública do bucket,
 * então a execução seguinte lê o que a anterior gravou. O resto segue para o `fetch` real.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const realFetch = globalThis.fetch;
const OBJECTS = /\/r2\/buckets\/[^/]+\/objects\/(.+)$/;

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://api.cloudflare.com/')) {
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    appendFileSync(process.env.FAKE_R2_LOG, `rest ${method} ${url}\n`);
    const match = OBJECTS.exec(new URL(url).pathname);
    if (method === 'PUT' && match) {
      // `FAKE_R2_FAIL_DOCUMENTS`: a gravação de documento falha (a execução cai no documento).
      if (process.env.FAKE_R2_FAIL_DOCUMENTS && match[1].startsWith('catalogs/')) {
        return new Response('falha simulada', { status: 500 });
      }
      const key = match[1].split('/').map(decodeURIComponent).join('/');
      const file = path.join(process.env.FAKE_R2_DIR, key);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(init.body));
    }
    return new Response('{}', { status: 200 });
  }
  return realFetch(input, init);
};
