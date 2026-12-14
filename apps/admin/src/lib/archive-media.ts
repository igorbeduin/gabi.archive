import type { ArchiveImage, ArchiveItem } from '@gabi/catalog';
import { archiveExtFromFile, archiveVideoExtFromFile, versionedObjectStem } from './media-keys';
import { type StillUploadDeps, uploadStill } from './still-upload';

/** Os tipos que os campos de arquivo do Acervo aceitam (#814): as imagens paradas e os vídeos. */
export const ARCHIVE_FILE_ACCEPT =
  'image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm';

/** A mídia que a peça grava: a principal ou uma auxiliar, sem as cópias menores (#696). */
export type ArchiveMedia = Omit<ArchiveImage, 'copies'>;

export interface ArchiveMediaDeps extends StillUploadDeps {
  /** Largura e altura do arquivo (no navegador, `readImageSize` / `readVideoSize`). */
  readSize: (file: File, kind: 'image' | 'video') => Promise<{ width: number; height: number }>;
}

/**
 * Envia a principal ou uma auxiliar do Acervo e devolve o que a peça grava, mais as chaves que
 * subiram (para o janitor apagar se a peça não for salva).
 *
 * - **Imagem** (#41, #417): key sem extensão (`archive/<id>-<carimbo>`), fallback em `<key>.<ext>`
 *   e o WebP que o navegador conseguir; `ext` e `formats` com o que subiu de fato.
 * - **Vídeo** (#814): como no Showcase, a key é o próprio objeto, com a extensão
 *   (`archive/<id>-<carimbo>.mp4`); sem `ext`, `formats` nem cópias. Largura e altura vêm dos
 *   metadados do vídeo.
 *
 * Outro formato é recusado antes de subir, com a mensagem do Acervo.
 */
export async function uploadArchiveMedia(
  file: File,
  id: string,
  deps: ArchiveMediaDeps
): Promise<{ media: ArchiveMedia; uploaded: string }> {
  const stem = versionedObjectStem('archive', id);
  const videoExt = archiveVideoExtFromFile(file);
  if (videoExt) {
    const key = `${stem}.${videoExt}`;
    const size = await deps.readSize(file, 'video');
    await deps.upload(file, key);
    return { media: { key, width: size.width, height: size.height }, uploaded: key };
  }
  let ext: ReturnType<typeof archiveExtFromFile>;
  try {
    ext = archiveExtFromFile(file);
  } catch {
    throw new Error('Formato não aceito: use JPG, PNG, WebP, AVIF, MP4 ou WebM.');
  }
  const size = await deps.readSize(file, 'image');
  const formats = await uploadStill(file, stem, ext, deps);
  return {
    media: { key: stem, width: size.width, height: size.height, ext, formats },
    uploaded: `${stem}.${ext}`,
  };
}

/**
 * Troca o arquivo da peça pela mídia enviada: imagem ou vídeo, nunca os campos de um no outro (o
 * esquema recusa `ext` e `formats` num vídeo, #814). As cópias menores eram do arquivo anterior
 * (#696): saem do documento, e o janitor as apaga no save, com ele.
 */
export function applyArchiveMedia(item: ArchiveItem, media: ArchiveMedia): void {
  item.key = media.key;
  item.width = media.width;
  item.height = media.height;
  if (media.ext) {
    item.ext = media.ext;
  } else {
    delete item.ext;
  }
  if (media.formats) {
    item.formats = media.formats;
  } else {
    delete item.formats;
  }
  delete item.copies;
}
