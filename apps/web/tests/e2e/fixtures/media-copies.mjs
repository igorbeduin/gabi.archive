// Cópias menores (#696) nos manifestos servidos aos E2E: o fixture do git não as tem, e as chaves não
// existem no R2. Só a `media-copies.spec.ts` liga, pelo `catalog-server.mjs`.

/** Caminho do servidor de fixture que liga (`?on=1`) e desliga a troca. */
export const MEDIA_COPIES_PATH = '/__media-copies';

/** As larguras das cópias de cada peça; a que não é menor que a peça fica de fora no site. */
export const COPY_WIDTHS = { archive: [320, 480, 800], colagens: [120, 200, 360, 720] };

/** A chave da cópia, no nome da imagem (`isCopyKeyOf`): `<key sem extensão>-<largura>w-<versão>.webp`. */
export function copyKey(imageKey, width) {
  return `${imageKey.replace(/\.[a-z0-9]{2,5}$/i, '')}-${width}w-e2e.webp`;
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
