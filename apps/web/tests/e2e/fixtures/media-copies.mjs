// Cópias menores (#696) nos manifestos servidos aos E2E, pelo `catalog-server.mjs`, só enquanto o
// projeto `media-copies` do `playwright.config.ts` (em série, antes dos outros) as liga. O fixture do
// git não as tem (e não deve ter: as chaves não existem no R2).

import { copyKeyOf } from '../../../../../packages/catalog/src/schemas.ts';

/** `GET` liga as cópias (`?on=1`) ou, sem `on`, volta ao fixture. */
export const MEDIA_COPIES_PATH = '/__e2e/media-copies';

/** As larguras das cópias de cada peça; a que não é menor que a peça fica de fora no site. */
export const COPY_WIDTHS = { archive: [320, 480, 800], colagens: [120, 200, 360, 720] };

/**
 * A chave da cópia, pelo mesmo construtor do catálogo (`copyKeyOf`), que só monta o que o esquema
 * aceita. O servidor do fixture roda no Node puro, que lê o `.ts` do catálogo (remoção de tipos do
 * Node 24, `.node-version`) pelo caminho relativo, como o Playwright lê na spec.
 */
export function copyKey(imageKey, width) {
  return copyKeyOf(imageKey, width, 'e2e');
}

/** Toda URL de cópia que o fixture serve. */
export const COPY_URL = /-\d+w-e2e\.webp$/;

/** O manifesto do Acervo ou das colagens com as cópias em todas as peças e no fundo antigo (#34). */
export function withMediaCopies(manifest) {
  const { catalog, background } = manifest;
  // Fora de ordem de propósito: quem ordena é o site.
  const withCopies = (item) => ({
    ...item,
    copies: [...COPY_WIDTHS[catalog]]
      .reverse()
      .map((width) => ({ width, key: copyKey(item.key, width) })),
  });
  const items = Object.fromEntries(
    Object.entries(manifest.items).map(([id, item]) => [id, withCopies(item)])
  );
  return {
    ...manifest,
    items,
    ...(background ? { background: withCopies(background) } : {}),
  };
}
