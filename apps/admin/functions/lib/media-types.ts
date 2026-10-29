/**
 * O que a rota de upload aceita (#207): por extensão da key, os tipos que o navegador manda e o
 * teto de tamanho. O servidor grava o `contentType` daqui, nunca o do cliente: o bucket é público,
 * e um `colagens/x.png` gravado como `text/html` seria servido como HTML no domínio do bucket. O
 * admin usa a mesma tabela antes de enviar (`uploadMedia`), para recusar cedo e com a mensagem certa.
 *
 * Medição de 29/10/2026 (HEAD nos 234 objetos que o banco público referencia): o maior arquivo é
 * um PNG de 14,3 MB; o maior áudio, 2,6 MB; não há vídeo nem GIF. O teto de áudio e vídeo (50 MB)
 * fica longe do limite de corpo da Cloudflare (100 MB, com o multipart junto) e da memória do
 * Worker, que guarda o corpo do `formData()`. Toda extensão que o admin gera (`FILE_EXT_ALIASES`
 * e `musicExtFromFile`, em `src/lib/media-keys.ts`) tem de estar aqui.
 */
const MB = 1024 * 1024;
const IMAGE_MAX = 25 * MB;
const AV_MAX = 50 * MB;

export type MediaType = {
  contentType: string;
  /** Tipos exatos aceitos, ou o prefixo (`audio/`, `video/`) para áudio e vídeo. */
  accepts: readonly string[];
  maxBytes: number;
};

/**
 * Um `Map`, não um objeto: a busca não pode enxergar o que um objeto herda (`.constructor`,
 * `.__proto__`), senão uma key `x.constructor` passaria sem tipo.
 */
export const MEDIA_TYPES: ReadonlyMap<string, MediaType> = new Map([
  ['jpg', { contentType: 'image/jpeg', accepts: ['image/jpeg'], maxBytes: IMAGE_MAX }],
  ['png', { contentType: 'image/png', accepts: ['image/png'], maxBytes: IMAGE_MAX }],
  ['webp', { contentType: 'image/webp', accepts: ['image/webp'], maxBytes: IMAGE_MAX }],
  ['avif', { contentType: 'image/avif', accepts: ['image/avif'], maxBytes: IMAGE_MAX }],
  ['gif', { contentType: 'image/gif', accepts: ['image/gif'], maxBytes: IMAGE_MAX }],
  // Áudio e vídeo: qualquer subtipo do mesmo grupo (`audio/x-mpeg`…); o gravado é o da tabela.
  ['mp4', { contentType: 'video/mp4', accepts: ['video/'], maxBytes: AV_MAX }],
  ['webm', { contentType: 'video/webm', accepts: ['video/'], maxBytes: AV_MAX }],
  ['mp3', { contentType: 'audio/mpeg', accepts: ['audio/'], maxBytes: AV_MAX }],
  // O Firefox identifica `.ogg` como `video/ogg`.
  [
    'ogg',
    {
      contentType: 'audio/ogg',
      accepts: ['audio/', 'application/ogg', 'video/ogg'],
      maxBytes: AV_MAX,
    },
  ],
]);

/** O maior teto da tabela: o pré-filtro por `content-length` da rota usa este, com folga. */
export const MAX_UPLOAD_BYTES = Math.max(...[...MEDIA_TYPES.values()].map((m) => m.maxBytes));

/** A extensão da key (`<prefixo>/<nome>.<ext>`), ou `null` sem extensão (um stem não é objeto). */
export function keyExtension(key: string): string | null {
  const name = key.split('/').pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : null;
}

function accepted(media: MediaType, type: string): boolean {
  return media.accepts.some((rule) => (rule.endsWith('/') ? type.startsWith(rule) : type === rule));
}

/**
 * O tipo a gravar, ou o motivo da recusa. Um tipo desconhecido é aceito (alguns sistemas não mandam
 * o do mp3, e o multipart o envia como `application/octet-stream`): o servidor grava o tipo da
 * tabela de qualquer jeito. Um tipo conhecido que não bate com a extensão é recusado.
 */
export function checkMediaUpload(
  key: string,
  file: { type: string; size: number }
): { contentType: string } | { error: string } {
  const ext = keyExtension(key);
  if (!ext) {
    return { error: 'Chave sem extensão.' };
  }
  const media = MEDIA_TYPES.get(ext);
  if (!media) {
    return { error: `Extensão .${ext} não aceita.` };
  }
  const type = file.type.split(';')[0].trim().toLowerCase();
  const unknown = type === '' || type === 'application/octet-stream';
  if (!unknown && !accepted(media, type)) {
    return { error: `Arquivo ${type} não pode ser enviado como .${ext}.` };
  }
  if (file.size > media.maxBytes) {
    return { error: `Arquivo maior que ${Math.round(media.maxBytes / MB)} MB para .${ext}.` };
  }
  return { contentType: media.contentType };
}
