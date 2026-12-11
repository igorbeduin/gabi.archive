/**
 * Carrega uma mídia do R2 para ler pixels num `<canvas>` sem "tainted canvas".
 *
 * O bucket (no r2.dev de antes e no domínio da mídia, ADR 020) só manda CORS quando a
 * requisição traz `Origin`; uma cópia sem CORS no cache do navegador (de um `<img>` comum)
 * quebra o `crossOrigin` depois (#40, `docs/deploy/media-database.md`). Tenta a URL normal e, se
 * falhar, a variante estável `?cors=1`, lembrando a falha para a sessão.
 * Usado pela exportação da prancheta (#36).
 */

import { hoverSrcCandidates, rememberHoverCorsFallback } from './hover-background-media';

function loadOne(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`cors-image: failed to load ${url}`));
    img.src = url;
  });
}

const cache = new Map<string, Promise<HTMLImageElement>>();

/**
 * Uma carga por `src` na sessão (pré-carregar antes do toque deixa o
 * compartilhar do celular dentro da janela de gesto do usuário, #36). Falha
 * não fica no cache.
 */
export function loadCorsImage(src: string): Promise<HTMLImageElement> {
  let pending = cache.get(src);
  if (!pending) {
    pending = loadUncached(src);
    cache.set(src, pending);
    pending.catch(() => cache.delete(src));
  }
  return pending;
}

async function loadUncached(src: string): Promise<HTMLImageElement> {
  const candidates = hoverSrcCandidates(src);
  let lastError: unknown;
  for (let index = 0; index < candidates.length; index += 1) {
    const url = candidates[index];
    if (!url) {
      continue;
    }
    try {
      return await loadOne(url);
    } catch (error) {
      lastError = error;
      if (index === 0 && candidates.length > 1) {
        rememberHoverCorsFallback(src);
      }
    }
  }
  // Mídia de conteúdo só existe no R2 (#48): não há fallback local.
  throw lastError instanceof Error ? lastError : new Error(`cors-image: failed to load ${src}`);
}
