import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  originalSrc,
  showOriginal,
  showsCopy,
} from '../../src/components/pages-content/Colagens/colagens-original';

/** A peça do `/colagens` troca a cópia menor pelo original (#696). */

const ORIGINAL_AVIF = 'https://m.test/ceu.avif';
const decode = vi.fn(async function decodeStub(this: HTMLImageElement) {
  // O navegador escolhe a primeira fonte do `<picture>` de fora da página.
  const chosen = this.parentElement?.querySelector('source')?.getAttribute('srcset') ?? this.src;
  Object.defineProperty(this, 'currentSrc', { value: chosen });
});

function piece(withCopies = true): { el: HTMLElement; img: HTMLImageElement } {
  const el = document.createElement('div');
  const copies = withCopies
    ? '<source data-copies type="image/webp" sizes="10vw" srcset="https://m.test/ceu-120.webp 120w">'
    : '';
  el.innerHTML = `<picture>${copies}<source srcset="${ORIGINAL_AVIF}" type="image/avif"><img src="https://m.test/ceu.png" alt=""></picture>`;
  const img = el.querySelector('img') as HTMLImageElement;
  Object.defineProperty(img, 'currentSrc', {
    value: withCopies ? 'https://m.test/ceu-120.webp' : ORIGINAL_AVIF,
    configurable: true,
  });
  return { el, img };
}

beforeEach(() => {
  Object.defineProperty(HTMLImageElement.prototype, 'decode', {
    value: decode,
    configurable: true,
  });
});

afterEach(() => {
  decode.mockClear();
});

describe('originalSrc', () => {
  it('nunca é a cópia: com ela na tela, é o arquivo inteiro do `<img>`', () => {
    const { img } = piece();
    expect(showsCopy(img)).toBe(true);
    expect(originalSrc(img)).toBe('https://m.test/ceu.png');
  });

  it('sem cópias, é o que o navegador já mostra, como antes', () => {
    const { img } = piece(false);
    expect(showsCopy(img)).toBe(false);
    expect(originalSrc(img)).toBe(ORIGINAL_AVIF);
  });

  it('depois da troca, é o original escolhido, mesmo com o currentSrc ainda na cópia', async () => {
    const { el, img } = piece();
    await showOriginal(el);
    expect(img.currentSrc).toBe('https://m.test/ceu-120.webp');
    expect(originalSrc(img)).toBe(ORIGINAL_AVIF);
  });
});

describe('showOriginal', () => {
  it('só tira as cópias depois de decodificar o original, e o picture fica sem elas', async () => {
    const { el, img } = piece();
    let release = () => {};
    decode.mockImplementationOnce(async function pending(this: HTMLImageElement) {
      Object.defineProperty(this, 'currentSrc', { value: ORIGINAL_AVIF });
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    });
    const swap = showOriginal(el);
    expect(showsCopy(img)).toBe(true);
    // Agarrar de novo enquanto baixa não pede outra vez.
    expect(await showOriginal(el)).toBeUndefined();
    expect(decode).toHaveBeenCalledTimes(1);
    release();
    expect(await swap).toBe(ORIGINAL_AVIF);
    expect(showsCopy(img)).toBe(false);
    expect(el.querySelector('picture')?.innerHTML).toBe(
      piece(false)
        .el.querySelector('picture')
        ?.innerHTML.replace('alt=""', `alt="" data-original="${ORIGINAL_AVIF}"`)
    );
  });

  it('se o original falha, a cópia fica e a próxima vez tenta de novo', async () => {
    const { el, img } = piece();
    decode.mockRejectedValueOnce(new Error('404'));
    expect(await showOriginal(el)).toBeUndefined();
    expect(showsCopy(img)).toBe(true);
    expect(await showOriginal(el)).toBe(ORIGINAL_AVIF);
  });

  it('peça sem cópias: nada a trocar nem a baixar', async () => {
    expect(await showOriginal(piece(false).el)).toBeUndefined();
    expect(decode).not.toHaveBeenCalled();
  });
});
