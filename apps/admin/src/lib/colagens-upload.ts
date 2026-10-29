import type { ImageFormat } from '@gabi/catalog';
import { archiveExtFromFile, versionedObjectStem } from './media-keys';
import { type StillUploadDeps, uploadStill } from './still-upload';

/**
 * Upload de uma peça das Colagens pelo admin (#196), como o Acervo: a chave é o stem
 * (`colagens/<id>-<stamp>`, sem extensão), o fallback vai em `<stem>.<ext>` e o WebP que o
 * navegador conseguir gerar em `<stem>.webp`. O item grava os `formats` que existem de fato, e o
 * site serve o WebP no `<picture>` (`colagensFormatsOf`). O AVIF continua com o ingest.
 */
export async function uploadColagensPiece(
  file: File,
  id: string,
  deps: StillUploadDeps
): Promise<{ key: string; ext: ReturnType<typeof archiveExtFromFile>; formats: ImageFormat[] }> {
  const stem = versionedObjectStem('colagens', id);
  const ext = archiveExtFromFile(file);
  const formats = await uploadStill(file, stem, ext, deps);
  return { key: stem, ext, formats };
}
