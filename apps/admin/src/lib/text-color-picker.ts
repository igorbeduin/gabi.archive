import { parseHexColorInput } from '@gabi/catalog';
import {
  averageLuminance,
  type Background,
  columnLuminances,
  contrastReport,
  coverSourceRect,
  relativeRect,
  rgbToHex,
  sourcePixelAt,
} from './text-color-contrast';

/**
 * Seletor de cor da fonte no hover (#764): a prévia grande com a mídia de hover e o título na cor
 * escolhida, o contraste medido contra a região atrás do título (região viva educada) e o
 * conta-gotas (a `EyeDropper` API onde existe; o clique na prévia, lido num canvas, em todo
 * navegador). Tudo é montado pelo DOM, sem HTML cru. O valor continua sendo o do campo hex: o
 * conta-gotas só escreve nele e dispara o `input` de sempre, que valida e guarda (#720).
 */

const SAMPLE_SIZE = 16;

type Media = HTMLImageElement | HTMLVideoElement;
type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

const HINT_PICK = 'Clique na prévia para pegar a cor de um ponto da imagem.';
const HINT_PICK_SCREEN = `${HINT_PICK} O conta-gotas pega uma cor de qualquer ponto da tela.`;
const HINT_TAINTED =
  'Clique na prévia indisponível: a mídia não liberou a leitura dos pixels. O contraste também não é medido.';

function mediaSize(media: Media): { width: number; height: number } {
  return media instanceof HTMLVideoElement
    ? { width: media.videoWidth, height: media.videoHeight }
    : { width: media.naturalWidth, height: media.naturalHeight };
}

/** A variante estável `?cors=1` (#40): a cópia sem CORS de um `<img>` comum fica no cache. */
function corsVariant(url: string): string {
  try {
    const parsed = new URL(url, window.location.href);
    parsed.searchParams.set('cors', '1');
    return parsed.href;
  } catch {
    return url;
  }
}

/** Prazo de cada tentativa de carga da mídia: passadas as três, o contraste fica indisponível. */
export const MEDIA_LOAD_TIMEOUT_MS = 8000;
/** Espera do anúncio do contraste (#764): arrastar o seletor não enche o leitor de tela. */
export const ANNOUNCE_DELAY_MS = 450;

/** Solta a mídia: um `<video>` ou `<img>` sem `src` para o download (o `renderDialog` não os deixa soltos). */
function release(media: Media): void {
  media.removeAttribute('src');
  if (media instanceof HTMLVideoElement) {
    media.load();
  }
}

function createMedia(video: boolean, cors: boolean): Media {
  const media = document.createElement(video ? 'video' : 'img');
  if (cors) {
    media.crossOrigin = 'anonymous';
  }
  media.className = 'color-picker__media';
  media.setAttribute('aria-hidden', 'true');
  if (media instanceof HTMLVideoElement) {
    media.muted = true;
    media.playsInline = true;
    media.preload = 'auto';
  } else {
    media.alt = '';
  }
  return media;
}

/**
 * Carrega a mídia fora da página e só a põe na prévia com o primeiro quadro pronto: uma tentativa
 * que falha não passa pelo `bindBrokenImageFallback` do modal (que a trocaria por "Falha ao
 * carregar"). `cors` pede a leitura dos pixels; `signal` (novo render ou modal fechado) e o prazo da tentativa soltam o download.
 */
function loadInto(
  stage: HTMLElement,
  url: string,
  video: boolean,
  cors: boolean,
  signal: AbortSignal
): Promise<Media> {
  const media = createMedia(video, cors);
  return new Promise((resolve, reject) => {
    // Prazo por tentativa: numa rede lenta, a mídia de uma tentativa que demora não some por causa
    // do tempo gasto nas anteriores.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', fail);
      media.removeEventListener('error', fail);
    };
    function fail() {
      stop();
      release(media);
      reject(new Error('mídia de hover não carregou'));
    }
    if (signal.aborted) {
      fail();
      return;
    }
    signal.addEventListener('abort', fail, { once: true });
    media.addEventListener(
      video ? 'loadeddata' : 'load',
      () => {
        stop();
        stage.prepend(media);
        resolve(media);
      },
      { once: true }
    );
    media.addEventListener('error', fail, { once: true });
    timer = setTimeout(fail, MEDIA_LOAD_TIMEOUT_MS);
    media.src = url;
  });
}

/** A mídia legível (com CORS, depois `?cors=1`) ou, sem CORS, só para ver; `null` se nada carregar. */
async function loadMedia(
  stage: HTMLElement,
  url: string,
  video: boolean,
  signal: AbortSignal
): Promise<{ media: Media; cors: boolean } | null> {
  for (const [src, cors] of [
    [url, true],
    [corsVariant(url), true],
    [url, false],
  ] as const) {
    if (signal.aborted) {
      return null;
    }
    try {
      return { media: await loadInto(stage, src, video, cors, signal), cors };
    } catch {
      // Próxima tentativa.
    }
  }
  return null;
}

/** Lê os pixels de uma área da mídia num canvas pequeno; `null` se o canvas ficar contaminado. */
function pixelReader(): (
  media: Media,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  size: number
) => Uint8ClampedArray | null {
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_SIZE;
  canvas.height = SAMPLE_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return (media, sx, sy, sw, sh, size) => {
    if (!ctx) {
      return null;
    }
    try {
      ctx.clearRect(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
      ctx.drawImage(media, sx, sy, sw, sh, 0, 0, size, size);
      return ctx.getImageData(0, 0, size, size).data;
    } catch {
      return null;
    }
  };
}

function eyeDropper(): EyeDropperCtor | null {
  const ctor = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;
  return typeof ctor === 'function' ? ctor : null;
}

/** O render anterior de cada modal: o seguinte o cancela (carga, observador e anúncio). */
const renders = new WeakMap<ParentNode, AbortController>();

type Parts = {
  picker: HTMLElement;
  stage: HTMLElement;
  state: HTMLElement;
  sample: HTMLElement;
  status: HTMLElement;
  live: HTMLElement;
  hex: HTMLInputElement;
  hint: HTMLElement;
  button: HTMLButtonElement;
};

function findParts(root: ParentNode): Parts | null {
  const picker = root.querySelector<HTMLElement>('[data-color-picker]');
  const parts = {
    picker,
    stage: picker?.querySelector<HTMLElement>('[data-color-stage]'),
    state: picker?.querySelector<HTMLElement>('[data-stage-state]'),
    sample: picker?.querySelector<HTMLElement>('[data-text-sample]'),
    status: picker?.querySelector<HTMLElement>('[data-contrast]'),
    live: picker?.querySelector<HTMLElement>('[data-contrast-live]'),
    hex: picker?.querySelector<HTMLInputElement>('[data-field="text-color"]'),
    hint: picker?.querySelector<HTMLElement>('[data-pick-hint]'),
    button: picker?.querySelector<HTMLButtonElement>('[data-action="eyedropper"]'),
  };
  return Object.values(parts).every(Boolean) ? (parts as Parts) : null;
}

/** A amostra mostra o Título PT atual (vazio: o slug), como a lista do site. */
function followTitle(root: ParentNode, sample: HTMLElement, signal: AbortSignal): void {
  const title = root.querySelector<HTMLInputElement>('[data-field="title"]');
  const slug = root.querySelector<HTMLInputElement>('[data-field="slug"]');
  title?.addEventListener(
    'input',
    () => {
      sample.textContent = title.value || slug?.value || '';
    },
    { signal }
  );
}

/** Mede de novo quando a prévia ou o título mudam de tamanho (largura da janela, título novo). */
function observeSize(parts: Parts, measure: () => void, signal: AbortSignal): void {
  if (typeof ResizeObserver !== 'function') {
    return;
  }
  const observer = new ResizeObserver(() => measure());
  observer.observe(parts.stage);
  observer.observe(parts.sample);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
}

/** A dica do conta-gotas: o clique na prévia (e a `EyeDropper`, onde existe) ou por que não há. */
function pickHint(readable: boolean, dropper: boolean): string {
  if (!readable) {
    return HINT_TAINTED;
  }
  return dropper ? HINT_PICK_SCREEN : HINT_PICK;
}

/**
 * Fim da carga: `false` quando um render novo já trocou o modal (a mídia é solta); senão a mídia
 * fica presa ao render (solta no próximo) ou, sem mídia, a prévia diz "Falha ao carregar". O
 * `state` (escondido da tela, fora da prévia, sem região viva) diz ao leitor de tela o que a prévia
 * mostra, porque a mídia e a amostra são `aria-hidden`.
 */
function adopt(
  { stage, state }: Pick<Parts, 'stage' | 'state'>,
  loaded: { media: Media } | null,
  signal: AbortSignal
): boolean {
  if (signal.aborted) {
    if (loaded) {
      release(loaded.media);
    }
    return false;
  }
  if (loaded) {
    signal.addEventListener('abort', () => release(loaded.media), { once: true });
    state.textContent = 'Prévia: fundo de hover carregado.';
    return true;
  }
  // As três tentativas falharam (ou passaram do prazo): o aviso de sempre no lugar do fundo cinza.
  state.textContent = 'Prévia: falha ao carregar o fundo de hover.';
  const empty = document.createElement('div');
  empty.className = 'board__media-empty';
  empty.setAttribute('aria-hidden', 'true');
  empty.textContent = 'Falha ao carregar';
  stage.prepend(empty);
  return true;
}

/** Modal fechado ou esvaziado: cancela o render (carga, observador e anúncio) e solta a mídia. */
export function unbindTextColorPicker(root: ParentNode): void {
  renders.get(root)?.abort();
  renders.delete(root);
}

/** Liga o seletor do modal recém-desenhado (cada `renderDialog` chama de novo). */
export function bindTextColorPicker(root: ParentNode): void {
  unbindTextColorPicker(root);
  const parts = findParts(root);
  if (!parts) {
    return;
  }
  const controller = new AbortController();
  renders.set(root, controller);
  const { signal } = controller;
  const { picker, stage, sample, status, live, hex, hint, button } = parts;
  const read = pixelReader();
  let media: Media | null = null;
  let readable = false;
  let loading = Boolean(stage.dataset.mediaUrl);
  let lastColor: string | null = parseHexColorInput(hex.value) ?? null;
  let announceTimer: ReturnType<typeof setTimeout> | undefined;
  signal.addEventListener('abort', () => clearTimeout(announceTimer), { once: true });

  /**
   * Luminância atrás do título, a média e a de cada coluna da amostra (#766); `null` sem mídia ou
   * com o canvas contaminado.
   */
  const sampleBackground = (): Background | null => {
    if (!media) {
      return null;
    }
    const box = stage.getBoundingClientRect();
    const rect = relativeRect(box, sample.getBoundingClientRect());
    const { sx, sy, sw, sh } = coverSourceRect(mediaSize(media), box, rect);
    const data = read(media, sx, sy, sw, sh, SAMPLE_SIZE);
    const average = data ? averageLuminance(data) : null;
    return data && average !== null
      ? { average, columns: columnLuminances(data, SAMPLE_SIZE) }
      : null;
  };

  /** O texto visível muda na hora; a região viva, só quando `announce` e depois da espera. */
  const update = (announce = false) => {
    const report = loading
      ? { text: 'Medindo o contraste…', passes: true }
      : contrastReport(lastColor, readable ? sampleBackground() : null);
    status.textContent = report.text;
    status.classList.toggle('is-low', !report.passes);
    if (announce) {
      clearTimeout(announceTimer);
      announceTimer = setTimeout(() => {
        live.textContent = report.text;
      }, ANNOUNCE_DELAY_MS);
    }
  };

  const apply = (value: string) => {
    const color = parseHexColorInput(value);
    if (!color) {
      return;
    }
    hex.value = color;
    hex.dispatchEvent(new Event('input', { bubbles: true }));
  };

  picker.addEventListener('input', (event) => {
    const field = event.target;
    if (field instanceof HTMLInputElement && field.dataset.field?.startsWith('text-color')) {
      const color = parseHexColorInput(field.value);
      if (color !== undefined && color !== lastColor) {
        lastColor = color;
        update(true);
      }
    }
  });

  stage.addEventListener('click', (event) => {
    if (!media || !readable) {
      return;
    }
    const box = stage.getBoundingClientRect();
    const point = { x: event.clientX - box.left, y: event.clientY - box.top };
    const { sx, sy } = sourcePixelAt(mediaSize(media), box, point);
    const data = read(media, sx, sy, 1, 1, 1);
    if (data) {
      apply(rgbToHex(data[0] ?? 0, data[1] ?? 0, data[2] ?? 0));
    }
  });

  const Dropper = eyeDropper();
  button.addEventListener('click', () => {
    if (Dropper) {
      new Dropper()
        .open()
        .then((result) => apply(result.sRGBHex))
        .catch(() => {
          // Esc ou clique fora: nada muda.
        });
    }
  });

  followTitle(root, sample, signal);
  observeSize(parts, () => update(), signal);
  update();
  const url = stage.dataset.mediaUrl;
  if (!url) {
    return;
  }
  void loadMedia(stage, url, stage.dataset.mediaKind === 'video', signal).then((loaded) => {
    if (!adopt(parts, loaded, signal)) {
      return;
    }
    loading = false;
    media = loaded?.media ?? null;
    readable = Boolean(loaded?.cors) && sampleBackground() !== null;
    stage.classList.toggle('is-pickable', readable);
    button.hidden = !media || !Dropper;
    hint.hidden = !media;
    hint.textContent = pickHint(readable, Boolean(Dropper));
    update();
  });
}
