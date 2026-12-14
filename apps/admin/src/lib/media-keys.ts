import { slugify } from '@gabi/catalog';

/**
 * Extensão do nome do arquivo → extensão da key. Toda extensão daqui tem de estar na tabela da rota
 * de upload (`functions/lib/media-types.ts`, #207): o teste `media-types.test.ts` confere.
 */
export const FILE_EXT_ALIASES: Readonly<Record<string, string>> = {
  jpeg: 'jpg',
  jpg: 'jpg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
  gif: 'gif',
  mp4: 'mp4',
  webm: 'webm',
  mp3: 'mp3',
  ogg: 'ogg',
  oga: 'ogg',
};

export function extFromFile(file: File): string {
  const fromName = file.name.split('.').pop()?.toLowerCase() || '';
  // `Object.hasOwn`, não `in`: um nome `x.constructor` não pode casar com o que o objeto herda.
  if (Object.hasOwn(FILE_EXT_ALIASES, fromName)) {
    return FILE_EXT_ALIASES[fromName];
  }
  const mime = file.type;
  if (mime.includes('jpeg')) {
    return 'jpg';
  }
  if (mime.includes('png')) {
    return 'png';
  }
  if (mime.includes('webp')) {
    return 'webp';
  }
  if (mime.includes('avif')) {
    return 'avif';
  }
  if (mime.includes('gif')) {
    return 'gif';
  }
  if (mime.includes('mp4')) {
    return 'mp4';
  }
  if (mime.includes('webm')) {
    return 'webm';
  }
  return 'jpg';
}

export function musicExtFromFile(file: File): 'mp3' | 'ogg' | null {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'mp3' || file.type === 'audio/mpeg') {
    return 'mp3';
  }
  if (ext === 'ogg' || ext === 'oga' || file.type === 'audio/ogg') {
    return 'ogg';
  }
  return null;
}

/** Segundos, pelo decodificador do próprio navegador. `undefined` se ele não lê o arquivo. */
export function readAudioDuration(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';
    const done = (value: number | undefined) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    audio.onloadedmetadata = () =>
      done(Number.isFinite(audio.duration) ? Math.round(audio.duration * 10) / 10 : undefined);
    audio.onerror = () => done(undefined);
    audio.src = url;
  });
}

/** Imagem fixa do Acervo e das Colagens. Outro formato (GIF, HEIC, SVG…) é recusado aqui (#207). */
export function archiveExtFromFile(file: File): 'jpg' | 'png' | 'webp' | 'avif' {
  const ext = extFromFile(file);
  if (ext === 'png' || ext === 'webp' || ext === 'avif' || ext === 'jpg') {
    // O fallback do `extFromFile` é `jpg`: só vale se o tipo também for de JPEG (ou desconhecido).
    if (ext !== 'jpg' || !file.type || file.type === 'image/jpeg') {
      return ext;
    }
  }
  throw new Error('Formato não aceito: use JPG, PNG, WebP ou AVIF.');
}

/**
 * Key versionada sem extensão para imagens paradas (`archive/<id>-<stamp>`): o
 * fallback e os derivados saem do mesmo radical.
 */
export function versionedObjectStem(
  prefix: 'archive' | 'colagens' | 'showcase',
  id: string
): string {
  return `${prefix}/${slugify(id)}-${Date.now().toString(36)}`;
}

export function versionedObjectKey(
  prefix: 'archive' | 'hover' | 'showcase',
  id: string,
  file: File
): string {
  const stamp = Date.now().toString(36);
  const safeId = slugify(id);
  return `${prefix}/${safeId}-${stamp}.${extFromFile(file)}`;
}

/**
 * Vídeo do Acervo (#814): MP4 ou WebM, pela extensão do nome ou pelo tipo, e nunca com um tipo de
 * outro grupo (um `x.mp4` que o navegador diz ser imagem não passa). `null` = não é vídeo.
 */
export function archiveVideoExtFromFile(file: File): 'mp4' | 'webm' | null {
  const ext = extFromFile(file);
  if (ext !== 'mp4' && ext !== 'webm') {
    return null;
  }
  const type = file.type.split(';')[0].trim().toLowerCase();
  return type === '' || type === 'application/octet-stream' || type.startsWith('video/')
    ? ext
    : null;
}

/** Largura e altura de um vídeo, pelos metadados que o navegador lê; 1920 × 1080 se não lê. */
export function readVideoSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const width = video.videoWidth || 1920;
      const height = video.videoHeight || 1080;
      URL.revokeObjectURL(url);
      resolve({ width, height });
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ width: 1920, height: 1080 });
    };
    video.src = url;
  });
}

export function readImageSize(file: File): Promise<{ width: number; height: number }> {
  if (file.type.startsWith('video/')) {
    return readVideoSize(file);
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || 1;
      const height = img.naturalHeight || 1;
      URL.revokeObjectURL(url);
      resolve({ width, height });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível ler o arquivo de imagem.'));
    };
    img.src = url;
  });
}

export function mediaTypeFromFile(file: File): 'image' | 'video' | 'gif' {
  if (file.type.startsWith('video/')) {
    return 'video';
  }
  if (file.type === 'image/gif' || extFromFile(file) === 'gif') {
    return 'gif';
  }
  return 'image';
}
