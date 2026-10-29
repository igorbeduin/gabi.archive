/**
 * `test` dos E2E do site (#191): a mídia que o navegador pede à URL pública do R2 (`*.r2.dev`) é
 * respondida aqui, com arquivos locais pequenos, sem rede. Assim a suíte não depende da velocidade
 * nem da disponibilidade do R2 (em 29/10/2026, o `r2.dev` lento fez a página de Colagens passar dos
 * 30 s esperando o `load`).
 *
 * Só os testes com a tag `@r2-media` (que medem a mídia real: luminância, pixels do PNG, imagens do
 * Acervo) falam com o R2 de verdade. O banco que o SSR lê no servidor não passa por aqui.
 *
 * Imagens recebem um PNG 8×8 (ou um GIF 1×1), áudio recebe o `silence.mp3`, e o resto dá 404: os
 * JSON pedidos pelo navegador (o manifesto do player de música, por exemplo; quem testa o player
 * tem o próprio mock) e os vídeos, que não seguram o `load`.
 *
 * O host é o da URL pública do bucket (`DEFAULT_R2_MEDIA_BASE`, `packages/catalog/src/resolve-url.ts`).
 * Se o bucket ganhar um domínio próprio (#97), este padrão tem de mudar junto, senão a mídia volta
 * a vir da rede.
 *
 * Toda spec do site importa `test` e `expect` daqui, nunca de `@playwright/test` direto.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type BrowserContext, test as base, type Route } from '@playwright/test';

export * from '@playwright/test';

/** Qualquer host `*.r2.dev`: a URL pública do bucket de mídia (ADR 010). */
export const R2_PUBLIC = /^https:\/\/[^/]+\.r2\.dev\//;

const readFixture = (name: string) => readFileSync(join(import.meta.dirname, name));
const PNG = readFixture('r2-image.png');
const GIF = readFixture('r2-image.gif');
const MP3 = readFixture('silence.mp3');

/** O arquivo local que responde por um caminho do bucket, pela extensão; o resto dá 404. */
function localMedia(url: string): { status: number; contentType: string; body: Buffer } {
  const ext = new URL(url).pathname.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'gif') {
    return { status: 200, contentType: 'image/gif', body: GIF };
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'avif'].includes(ext)) {
    return { status: 200, contentType: 'image/png', body: PNG };
  }
  if (['mp3', 'm4a', 'wav', 'ogg'].includes(ext)) {
    return { status: 200, contentType: 'audio/mpeg', body: MP3 };
  }
  return { status: 404, contentType: 'text/plain', body: Buffer.from('fixture local (#191)') };
}

/** Responde a mídia do R2 com o arquivo local, no contexto inteiro (abas e popups também). */
export async function serveR2Locally(context: BrowserContext): Promise<void> {
  await context.route(R2_PUBLIC, (route: Route) =>
    route.fulfill(localMedia(route.request().url()))
  );
}

export const test = base.extend({
  context: async ({ context }, use, testInfo) => {
    if (!testInfo.tags.includes('@r2-media')) {
      await serveR2Locally(context);
    }
    await use(context);
  },
});
