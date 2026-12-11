// O Acervo real nos `@r2-media` do Acervo (#821), pelo `catalog-server.mjs`, só enquanto o projeto
// `r2-archive` do `playwright.config.ts` (em série, depois de todos os outros) o liga. Esses testes
// baixam a mídia do bucket real, e o fixture do git é só de teste (ADR 010, #348): as chaves dele
// deixam de existir no bucket a cada curadoria da Gabi no admin (em 11/12/2026, 43 das 49 davam
// 404). Com a troca ligada, o servidor do fixture serve o `archive.manifest.json` do próprio bucket
// de onde a página baixa a mídia, e as peças na página são sempre as que existem lá.

import { DEFAULT_R2_MEDIA_BASE } from '../../../../../packages/catalog/src/resolve-url.ts';

/** `GET` liga o Acervo real (`?on=1`) ou, sem `on`, volta ao fixture. */
export const LIVE_ARCHIVE_PATH = '/__e2e/live-archive';

/**
 * O manifesto do Acervo no bucket que a página usa (a base padrão da mídia, a mesma que o build dos
 * E2E resolve). O servidor do fixture roda no Node puro, que lê o `.ts` do catálogo pelo caminho
 * relativo, como no `media-copies.mjs`.
 */
export const LIVE_ARCHIVE_URL = `${DEFAULT_R2_MEDIA_BASE}/catalogs/archive.manifest.json`;

/**
 * Prazo para baixar o manifesto real (o `r2.dev` às vezes demora). Bem abaixo dos 30 s do teste: o
 * servidor do fixture responde o 502 com o motivo antes de o `beforeEach` estourar.
 */
const FETCH_TIMEOUT_MS = 10_000;

/**
 * Baixa o manifesto real do Acervo e confere o formato mínimo (o schema completo é do SSR, que
 * responde 503 se o documento não passar). Lança erro se o bucket não responde ou o JSON não tem
 * cara de manifesto do Acervo.
 */
export async function fetchLiveArchive() {
  // Sem seguir redirecionamento: o servidor do fixture só fala com o bucket.
  const response = await fetch(LIVE_ARCHIVE_URL, {
    redirect: 'error',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`manifesto real do Acervo respondeu ${response.status}`);
  }
  const manifest = await response.json();
  if (archiveKeys(manifest).length === 0) {
    throw new Error('manifesto real do Acervo sem peças');
  }
  return manifest;
}

/**
 * As chaves das peças na ordem do manifesto, sem a extensão (a mesma conta do `ArchiveItem`, que
 * tira a extensão das chaves anteriores ao #41). Lança erro se o manifesto não é do Acervo.
 */
export function archiveKeys(manifest) {
  if (
    manifest?.catalog !== 'archive' ||
    !Array.isArray(manifest.order) ||
    typeof manifest.items !== 'object' ||
    manifest.items === null
  ) {
    throw new Error('o documento não é um manifesto do Acervo');
  }
  return manifest.order.map((id) => {
    const key = manifest.items[id]?.key;
    if (typeof key !== 'string') {
      throw new Error(`peça ${id} sem chave no manifesto do Acervo`);
    }
    return key.replace(/\.[^/.]+$/, '');
  });
}
