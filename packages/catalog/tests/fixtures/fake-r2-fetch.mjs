/**
 * Pré-carregado (`--import`) pelo `remote-write-flag.test.ts` (#234): toda escrita na API da
 * Cloudflare (PUT, DELETE…) fica registrada em `FAKE_R2_LOG`, e nada sai da máquina. As respostas
 * vêm de um R2 em memória (`memory-r2.ts`), para que um CLI que também lê pela API (a cópia do
 * bucket, #681) siga até o fim; as leituras (GET) não entram no registro, que é só das escritas.
 * O resto (o "R2" HTTP local do teste) segue para o `fetch` real.
 */
import { appendFileSync } from 'node:fs';
import { createMemoryR2 } from './memory-r2.ts';

const realFetch = globalThis.fetch;
const memory = createMemoryR2();

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://api.cloudflare.com/')) {
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      appendFileSync(process.env.FAKE_R2_LOG, `rest ${method} ${url}\n`);
    }
    return memory.fetch(input, init);
  }
  return realFetch(input, init);
};
