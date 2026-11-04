/**
 * Pré-carregado (`--import`) pelo `remote-write-flag.test.ts` (#234): toda
 * chamada à API da Cloudflare fica registrada em `FAKE_R2_LOG` e responde 200
 * sem sair da máquina. O resto (o "R2" HTTP local do teste) segue para o
 * `fetch` real.
 */
import { appendFileSync } from 'node:fs';

const realFetch = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://api.cloudflare.com/')) {
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    appendFileSync(process.env.FAKE_R2_LOG, `rest ${method} ${url}\n`);
    return new Response('{}', { status: 200 });
  }
  return realFetch(input, init);
};
